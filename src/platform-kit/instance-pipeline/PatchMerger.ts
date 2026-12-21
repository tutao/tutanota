import {
	AssociationReprType,
	Entity,
	getAssociationRepresentationType,
	isSameId,
	isSameSingleId,
	isSameTypeRef,
	PersistentEntity,
	ServerTypeModel,
	TypeRef,
} from "@tutao/meta"
import { ParsedValue } from "./ParsedValue"
import { assertNotNull, deepEqual, isEmpty, isNotNull, lazy, lazyMemoized, Nullable } from "@tutao/utils"
import {
	AesKey,
	InstanceDecryptor,
	InstanceKeyProvider,
	OwnerKeyProvider,
	SessionKeyProvider,
	SymmetricCipherFacade,
	validateKdfNonceLength,
	VersionedEncryptedKey,
} from "@tutao/crypto"
import { CryptoError, SessionKeyNotFoundError } from "@tutao/crypto/error"
import { PatchOperationType } from "./PatchGenerator.js"
import { TypeModelResolver } from "./EntityFunctions"
import { Patch, UserTypeRef } from "@tutao/entities/sys"
import { EntityUpdateData } from "./utils/EntityUpdateUtils"
import { IncomingServerJson } from "./TypeMapper"
import { isNull } from "@tutao/lang-api"
import { AssociationPath, ValuePath } from "./EncryptionContextPath"
import { InstanceTypeId, makeKeyDerivationContext } from "./InstanceTypeContext"
import { EntityAdapter } from "./EntityAdapter"
import { DecryptedParsedInstance, DecryptedParsedValue, EncryptedParsedValue } from "./CryptoMapper"
import { InstancePipeline } from "./InstancePipeline"
import { PatchOperationError } from "./PatchOperationError"

export interface OwnerEncSessionKeyProvider {
	(instanceElementId: Id, entity: Entity): Promise<VersionedEncryptedKey>
}

export interface SessionAndInstanceKeyResolver {
	/**
	 * Returns the session key for the provided type/instance:
	 * * null, if the instance is unencrypted
	 * * the decrypted _ownerEncSessionKey, if it is available
	 * * the public decrypted session key, otherwise
	 *
	 * @param instance The unencrypted (client-side) instance or encrypted (server-side) object literal
	 */
	resolveSessionKey(instance: Entity): Promise<Nullable<AesKey>>

	resolveSessionKeyWithOwnerKey(ownerKeyProvider: Nullable<AesKey>, migratedEntity: Entity): Promise<Nullable<AesKey>>

	resolveSessionKeyWithOwnerKeyProvider(ownerKeyProvider: Nullable<OwnerKeyProvider>, migratedEntity: Entity): Promise<Nullable<AesKey>>

	/**
	 * Returns the session key for the provided service response:
	 * * null, if the instance is unencrypted
	 * * the decrypted _ownerPublicEncSessionKey, if it is available
	 * @param instance The unencrypted (client-side) or encrypted (server-side) instance
	 *
	 */
	resolveServiceSessionKey(instance: EntityAdapter): Promise<Nullable<AesKey>>

	/**
	 * Return an instance key provider if possible and needed for the instance.
	 * Needed if the instance is encrypted with instance keys, and we cannot get the ownerGroupKey.
	 * @param instance
	 */
	makeInstanceKeyProvider(instance: PersistentEntity): Promise<Nullable<InstanceKeyProvider>>
}

/*
 * Note:
 * This is a subset of interface `CacheStorage`.
 *
 * In the next iteration:
 * we should extract the cacheStorage and/or offlineStorage into a separate package and reuse the ` CacheStorage ` interface
 */
export interface GetOrPutInstance {
	getParsed(typeRef: TypeRef<Entity>, listId: Nullable<Id>, id: Id): Promise<Nullable<DecryptedParsedInstance>>

	put(typeRef: TypeRef<Entity>, instance: DecryptedParsedInstance): Promise<void>
}

type PathResult = {
	instanceToChange: DecryptedParsedInstance
	attributeId: number
	typeModel: ServerTypeModel
}

// read from the offline db according to the list and element id on the entityUpdate
// decrypt encrypted fields using the OwnerEncSessionKey on the entry from the offline db
// apply patch operations using a similar logic from the server
// update the instance in the offline db
export class PatchMerger {
	private networkDebugging: boolean = false

	constructor(
		private readonly cacheStorage: GetOrPutInstance,
		public readonly instancePipeline: InstancePipeline,
		private readonly typeModelResolver: TypeModelResolver,
		private readonly sessionKeyResolver: lazy<SessionAndInstanceKeyResolver>,
		private readonly symmetricCipherFacade: SymmetricCipherFacade,
	) {}

	public enableNetworkDebugging(): void {
		this.networkDebugging = true
	}

	// visible for testing
	public async getPatchedInstanceParsed(
		instanceType: TypeRef<Entity>,
		listId: Nullable<Id>,
		elementId: Id,
		patches: Array<Patch>,
	): Promise<Nullable<DecryptedParsedInstance>> {
		const parsedInstance = await this.cacheStorage.getParsed(instanceType, listId, elementId)
		if (isNotNull(parsedInstance)) {
			const typeModel = await this.typeModelResolver.resolveServerTypeReference(instanceType)

			const instance = await this.instancePipeline.modelMapper.mapToInstance(parsedInstance)
			const sessionKeyProvider: SessionKeyProvider = lazyMemoized(async (): Promise<AesKey> => {
				const sessionKey = await this.sessionKeyResolver().resolveSessionKey(instance)
				if (isNull(sessionKey)) {
					throw new SessionKeyNotFoundError("session key not found")
				}
				return sessionKey
			})
			const ownerGroup = instance._ownerGroup ?? null
			const kdfNonce = validateKdfNonceLength(instance._kdfNonce ?? null)
			const instanceTypeId: InstanceTypeId = {
				app: instanceType.app,
				id: instanceType.typeId,
				name: instanceType.typeId.toString(),
			}
			const ownerKeyProvider = this.instancePipeline.cryptoMapper.makeOwnerKeyProvider(ownerGroup)

			const keyDerivationContext = makeKeyDerivationContext(instanceTypeId)
			const instanceDecryptor = this.symmetricCipherFacade.getInstanceDecryptor(
				keyDerivationContext,
				sessionKeyProvider,
				kdfNonce,
				ownerKeyProvider,
				null,
			)
			// We need to preserve the order of patches, so no promiseMap here
			for (const patch of patches) {
				const appliedSuccessfully = await this.applySinglePatch(parsedInstance, typeModel, patch, instanceDecryptor)
				if (!appliedSuccessfully) {
					return null
				}
			}
			return parsedInstance
		}
		return null
	}

	public async patchAndStoreInstance(entityUpdate: EntityUpdateData): Promise<Nullable<DecryptedParsedInstance>> {
		const { typeRef, instanceListId, instanceId, patches } = entityUpdate

		try {
			const patchAppliedInstance = await this.getPatchedInstanceParsed(typeRef, instanceListId, instanceId, assertNotNull(patches))
			if (isNull(patchAppliedInstance) || patchAppliedInstance.hasError()) {
				return null
			}
			await this.cacheStorage.put(typeRef, patchAppliedInstance)
			return patchAppliedInstance
		} catch (e) {
			// returning null leads to reloading from the server, this fixes the broken entity in the offline storage
			return null
		}
	}

	private async applySinglePatch(
		parsedInstance: DecryptedParsedInstance,
		typeModel: ServerTypeModel,
		patch: Patch,
		instanceDecryptor: InstanceDecryptor,
	): Promise<boolean> {
		try {
			const pathList: Array<string> = patch.attributePath.split("/")
			const pathResult: Nullable<PathResult> = await this.traversePath(parsedInstance, typeModel, pathList)
			if (isNull(pathResult)) {
				return false
			}

			switch (patch.patchOperation) {
				// REMOVE_ITEM is only allowed in associations. Patch value will always be Array<Id> or Array<IdTuple> which will not need decryption
				case PatchOperationType.REMOVE_ITEM: {
					const association = assertNotNull(pathResult.typeModel.associations[pathResult.attributeId], "Remove Item is only allowed in associations")
					switch (getAssociationRepresentationType(association.type)) {
						case AssociationReprType.IdTuple: {
							await this.applyPatchOperation(
								patch.patchOperation,
								pathResult,
								ParsedValue.fromIdTupleList(JSON.parse(assertNotNull(patch.value))),
							)
							break
						}
						case AssociationReprType.SingleId:
						case AssociationReprType.Aggregation: {
							await this.applyPatchOperation(patch.patchOperation, pathResult, ParsedValue.fromIdList(JSON.parse(assertNotNull(patch.value))))
						}
					}

					break
				}

				// In ADD_ITEM and REPLACE patch value can be anything and might need decryption
				case PatchOperationType.REPLACE:
				case PatchOperationType.ADD_ITEM: {
					const encryptedParsedValue = await this.parseValueOnPatch(pathResult, patch.value)
					const attributePath: string = this.removeNetworkDebuggingSymbolsIfNeeded(patch.attributePath)
					const value = await this.decryptValueOnPatch(pathResult, encryptedParsedValue, instanceDecryptor, attributePath)
					await this.applyPatchOperation(patch.patchOperation, pathResult, value)
					break
				}
			}
			return true
		} catch (e) {
			throw new PatchOperationError(e)
		}
	}

	private removeNetworkDebuggingSymbolsIfNeeded(path: string): string {
		if (!this.networkDebugging) {
			return path
		}
		return path
			.split("/")
			.map((pathItem) => pathItem.split(":")[0])
			.join("/")
	}

	private async applyPatchOperation(
		patchOperation: Values<PatchOperationType>,
		pathResult: PathResult,
		valueInPatchPayload: DecryptedParsedValue,
	): Promise<void> {
		const { attributeId, instanceToChange, typeModel } = pathResult
		const isValue = isNotNull(typeModel.values[attributeId])
		const isAssociation = isNotNull(typeModel.associations[attributeId])
		const associationReprType = isAssociation ? getAssociationRepresentationType(typeModel.associations[attributeId].type) : null

		switch (patchOperation) {
			case PatchOperationType.ADD_ITEM: {
				if (isValue) {
					throw new PatchOperationError(
						"AddItem operation is supported for associations only, but the operation was called on value with id " + attributeId,
					)
				}
				const associationArray = instanceToChange.getAttributeById(attributeId).asArray()
				const valuesToAdd = valueInPatchPayload.asArray()
				const commonAssociationItems = instanceToChange
					.getAttributeById(attributeId)
					.asArray()
					.filter((association) => {
						return valuesToAdd.some((patchItem) => PatchMerger.isSameDecryptedParsedValue(association, patchItem))
					})

				// We fetch the latest state of the user immediately in LoginFacade#initSession, but we still receive
				// patches from the server for the group memberships of the user. This is fine, so we don't want to log it
				if (!isEmpty(commonAssociationItems) && !isSameTypeRef(UserTypeRef, new TypeRef(typeModel.app, typeModel.id))) {
					console.log(
						`PatchMerger attempted to add an already existing item to an association. Common items: ${JSON.stringify(commonAssociationItems)}`,
					)
				}
				const newAssociationValue = associationArray.concat(valuesToAdd)
				const distinctAggregates = this.distinctAssociations(newAssociationValue)
				if (associationReprType === AssociationReprType.Aggregation) {
					const hasAggregationsWithCommonIdsButDifferentValues = associationArray.some((aggregate) => {
						const aggregateId = aggregate.asNestedObj().getAttributeByName("_id").asId()
						return valuesToAdd.some((addedIem) => {
							const addedItemId = addedIem.asNestedObj().getAttributeByName("_id").asId()
							return isSameSingleId(aggregateId, addedItemId) && !PatchMerger.isSameDecryptedParsedValue(addedIem, aggregate)
						})
					})
					if (hasAggregationsWithCommonIdsButDifferentValues) {
						throw new PatchOperationError(
							`PatchMerger attempted to add an existing aggregate with different values. \
							existing items: ${JSON.stringify(associationArray)}, \
							values attempted to be added: ${JSON.stringify(valuesToAdd)}`,
						)
					}

					instanceToChange.addAttributeById(attributeId, ParsedValue.fromNestedItems(distinctAggregates.map((assoc) => assoc.asNestedObj())))
				} else if (associationReprType === AssociationReprType.IdTuple) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromIdTupleList(distinctAggregates.map((assoc) => assoc.asIdTuple())))
				} else if (associationReprType === AssociationReprType.SingleId) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromIdList(distinctAggregates.map((assoc) => assoc.asId())))
				}
				break
			}
			case PatchOperationType.REMOVE_ITEM: {
				if (isValue) {
					throw new PatchOperationError(
						"AddItem operation is supported for associations only, but the operation was called on value with id " + attributeId,
					)
				}
				const associationArray = instanceToChange.getAttributeById(attributeId).asArray()
				const idsToRemove = valueInPatchPayload.asArray()
				const remainingAssociations = associationArray.filter((currentAssociationId) => {
					const currentAggregationId =
						associationReprType === AssociationReprType.Aggregation
							? currentAssociationId.asNestedObj().getAttributeByName("_id").asAnyEntityId()
							: currentAssociationId.asAnyEntityId()
					return !idsToRemove.some((removingAggregationId) => isSameId(currentAggregationId, removingAggregationId.asAnyEntityId()))
				})
				const uniqueAssociations = this.distinctAssociations(remainingAssociations)

				if (associationReprType === AssociationReprType.Aggregation) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromNestedItems(uniqueAssociations.map((item) => item.asNestedObj())))
				} else if (associationReprType === AssociationReprType.IdTuple) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromIdTupleList(uniqueAssociations.map((item) => item.asIdTuple())))
				} else if (associationReprType === AssociationReprType.SingleId) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromIdList(uniqueAssociations.map((item) => item.asId())))
				}
				break
			}
			case PatchOperationType.REPLACE: {
				if (isValue) {
					const newValue: DecryptedParsedValue = valueInPatchPayload.isNull()
						? ParsedValue.fromNull()
						: ParsedValue.fromString(valueInPatchPayload.asString())
					instanceToChange.addAttributeById(attributeId, newValue)
				} else if (associationReprType === AssociationReprType.Aggregation) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromNestedItems(valueInPatchPayload.asNestedObjList()))
				} else if (associationReprType === AssociationReprType.IdTuple) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromIdTupleList(valueInPatchPayload.asIdTupleList()))
				} else if (associationReprType === AssociationReprType.SingleId) {
					instanceToChange.addAttributeById(attributeId, ParsedValue.fromIdList(valueInPatchPayload.asIdList()))
				}
				break
			}
		}
	}

	private async parseValueOnPatch(pathResult: PathResult, value: Nullable<string>): Promise<EncryptedParsedValue> {
		const { typeModel, attributeId } = pathResult

		const isValue = isNotNull(typeModel.values[attributeId])
		if (isValue) {
			return isNotNull(value) ? ParsedValue.fromString(value) : ParsedValue.fromNull()
		}

		const associationValue = assertNotNull(value, "Patch for association will not be null")
		switch (getAssociationRepresentationType(typeModel.associations[attributeId].type)) {
			case AssociationReprType.Aggregation: {
				const assocModel = typeModel.associations[attributeId]
				const aggregateTypeRef = new TypeRef<any>(assocModel.dependency ?? typeModel.app, assocModel.refTypeId)
				const aggregatedModel = await this.typeModelResolver.resolveServerTypeReference(aggregateTypeRef)
				const encryptedAggregates = IncomingServerJson.expectMultipleInstance(associationValue, aggregatedModel).map((incomingJson) =>
					this.instancePipeline.typeMapper.parseServerJson(incomingJson),
				)
				return ParsedValue.fromNestedItems(await Promise.all(encryptedAggregates))
			}
			case AssociationReprType.IdTuple: {
				const idTupleList = JSON.parse(associationValue) as Array<IdTuple>
				return ParsedValue.fromIdTupleList(idTupleList)
			}
			case AssociationReprType.SingleId: {
				const idList = JSON.parse(associationValue) as Array<Id>
				return ParsedValue.fromIdList(idList)
			}
		}
	}

	private async decryptValueOnPatch(
		pathResult: PathResult,
		valueInPatchPayload: EncryptedParsedValue,
		instanceDecryptor: InstanceDecryptor,
		attributePatchPath: string,
	): Promise<DecryptedParsedValue> {
		const { typeModel, attributeId } = pathResult
		const isValue = isNotNull(typeModel.values[attributeId])

		if (isValue) {
			const encryptedValueInfo = typeModel.values[attributeId]
			return this.instancePipeline.cryptoMapper.decryptValue(
				encryptedValueInfo,
				valueInPatchPayload,
				instanceDecryptor,
				ValuePath.fromPatchPath(typeModel.app, attributePatchPath),
			)
		}

		const associationReprType = getAssociationRepresentationType(typeModel.associations[attributeId].type)
		switch (associationReprType) {
			case AssociationReprType.Aggregation: {
				const decryptedAggregates = await this.instancePipeline.cryptoMapper.decryptAggregateAssociation(
					valueInPatchPayload.asNestedObjList(),
					instanceDecryptor,
					AssociationPath.fromPatchPath(typeModel.app, attributePatchPath),
				)
				if (this.instancePipeline.cryptoMapper.containErrors(decryptedAggregates)) {
					// we do not want to apply a patch that failed decryption
					throw new CryptoError("Failed to decrypt aggregate on patch")
				}
				return ParsedValue.fromNestedItems(decryptedAggregates)
			}
			case AssociationReprType.IdTuple:
				return ParsedValue.fromIdTupleList(valueInPatchPayload.asIdTupleList())
			case AssociationReprType.SingleId:
				return ParsedValue.fromIdList(valueInPatchPayload.asIdList())
		}
	}

	private distinctAssociations(associationArray: Array<DecryptedParsedValue>): Array<DecryptedParsedValue> {
		return associationArray.reduce((acc: Array<DecryptedParsedValue>, current) => {
			const isAlreadyEncountered = acc.some((item) => PatchMerger.isSameDecryptedParsedValue(item, current))
			if (!isAlreadyEncountered) acc.push(current)
			return acc
		}, [])
	}

	private async traversePath(parsedInstance: DecryptedParsedInstance, serverTypeModel: ServerTypeModel, path: Array<string>): Promise<Nullable<PathResult>> {
		const pathItem = path.shift() ?? null
		if (isNull(pathItem)) {
			throw new PatchOperationError("Invalid attributePath, expected non-empty attributePath")
		}
		try {
			const attributeId = Number.parseInt(pathItem.split(":")[0])
			const attributeIdsInServerTypeModel = Object.keys(serverTypeModel.values).concat(Object.keys(serverTypeModel.associations))

			if (!attributeIdsInServerTypeModel.some((attribute) => attribute === attributeId.toString())) {
				// this would mean server sent an attribute id not in the current activated server schema
				// this should not happen, and returning null would trigger a reload from the server
				return null
			}

			if (path.length === 0) {
				return {
					attributeId: attributeId,
					instanceToChange: parsedInstance,
					typeModel: serverTypeModel,
				} satisfies PathResult
			}

			const modelAssociation = serverTypeModel.associations[attributeId]
			const associationReprTime = getAssociationRepresentationType(modelAssociation.type)
			if (associationReprTime !== AssociationReprType.Aggregation) {
				throw new PatchOperationError("Expected the attribute id " + attributeId + " to be an aggregate on the type: " + serverTypeModel.name)
			}

			const appName = modelAssociation.dependency ?? serverTypeModel.app
			const aggregationTypeModel = await this.typeModelResolver.resolveServerTypeReference(new TypeRef(appName, modelAssociation.refTypeId))

			const maybeAggregateIdPathItem = path.shift() ?? null
			const aggregateArray = parsedInstance.getAttributeById(attributeId).asNestedObjList()
			const aggregatedEntity = assertNotNull(
				aggregateArray.find((entity) => {
					return isSameSingleId(maybeAggregateIdPathItem, entity.getAttributeByName("_id").asId())
				}),
			)
			return this.traversePath(aggregatedEntity, aggregationTypeModel, path)
		} catch (e) {
			throw new PatchOperationError("An error occurred while traversing path " + path + e.message)
		}
	}

	private static isSameDecryptedParsedValue(first: DecryptedParsedValue, second: DecryptedParsedValue): boolean {
		return deepEqual(first, second)
	}
}
