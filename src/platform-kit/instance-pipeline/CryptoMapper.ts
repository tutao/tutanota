import {
	AssociationReprType,
	AssociationTypeEnum,
	AttributeId,
	AttributeModel,
	AttributeName,
	CardinalityEnum,
	ClientTypeModel,
	elementIdToId,
	Entity,
	getAssociationRepresentationType,
	getIdType,
	IdType,
	isSameTypeRef,
	ModelValue,
	PersistentEntity,
	ServerTypeModel,
	TypeModel,
	TypeRef,
	ValueTypeEnum,
} from "@tutao/meta"
import {
	assert,
	assertNotNull,
	base64ToUint8Array,
	deepEqual,
	DeepEquals,
	isNotNull,
	lazy,
	Nullable,
	stringToUtf8Uint8Array,
	utf8Uint8ArrayToString,
} from "@tutao/utils"
import { CryptoError, SessionKeyNotFoundError } from "@tutao/crypto/error"
import {
	AeadSubKeys,
	AesKey,
	AsymmetricKeyPair,
	InstanceDecryptor,
	InstanceKeyProvider,
	KdfNonce,
	KeyVersion,
	OwnerKeyProvider,
	PartialSubKeyInfo,
	PartialSubKeyInfoAeadWithInstanceKey,
	PartialSubKeyInfoWithSessionKey,
	SessionKeyProvider,
	SubKeyFactory,
	SubKeyInfo,
	SubKeyInfoAeadWithInstanceKeyFromGroupKey,
	SubKeyProvider,
	SymmetricCipherFacade,
	SymmetricCipherVersion,
	SymmetricEncryptionScheme,
	validateKdfNonceLength,
	Versioned,
	VersionedKey,
} from "@tutao/crypto"
import { EntityAdapter } from "./EntityAdapter.js"
import { AlarmNotificationTypeRef, User, WebsocketLeaderStatus } from "@tutao/entities/sys"
import { ModelMapper } from "./ModelMapper"
import { InstanceDirection, ParsedValue } from "./ParsedValue"
import { EntityUtils } from "./EntityUtils"
import { EnvProvider, ProgrammingError } from "@tutao/app-env"
import { isNull } from "@tutao/lang-api"
import { AggregatePath, AssociationPath, InstancePath, RootPath, ValuePath } from "./EncryptionContextPath"
import { ValueAssociatedData } from "./ValueAssociatedData"
import { InstanceTypeId, makeKeyDerivationContext } from "./InstanceTypeContext"

export interface SymmetricGroupKeyLoader {
	loadSymGroupKey(groupId: Id, requestedVersion: KeyVersion, currentGroupKey: Nullable<VersionedKey>): Promise<AesKey>
	getCurrentSymGroupKey(groupId: Id): Promise<VersionedKey>
	loadCurrentKeyPair(groupId: Id, currentGroupKey: Nullable<VersionedKey>): Promise<Versioned<AsymmetricKeyPair>>
	loadSymUserGroupKey(requestedVersion: KeyVersion): Promise<AesKey>
}

export interface InstanceKeyProviderMakerInterface {
	makeInstanceKeyProvider(instance: PersistentEntity): Promise<Nullable<InstanceKeyProvider>>
}

export abstract class LoggedInUserProvider {
	/**
	 * @return The map which contains authentication data for the logged-in user.
	 */
	abstract createAuthHeaders(): Dict

	abstract isFullyLoggedIn(): boolean

	abstract getLoggedInUser(): User

	abstract getCurrentUserGroupKey(): VersionedKey

	abstract setLeaderStatus(data: WebsocketLeaderStatus): void

	abstract getDefaultSymmetricEncryptionScheme(): SymmetricEncryptionScheme

	abstract hasGroup(groupId: Id): boolean

	getUserGroupId(): Id {
		return this.getLoggedInUser().userGroup.group
	}

	getAllGroupIds(): Id[] {
		let groups = this.getLoggedInUser().memberships.map((membership) => membership.group)
		groups.push(this.getLoggedInUser().userGroup.group)
		return groups
	}
}

export class CryptoMapper {
	constructor(
		private readonly symmetricCipherFacade: SymmetricCipherFacade,
		private readonly symGroupKeyLoader: lazy<SymmetricGroupKeyLoader>,
		private readonly modelMapper: ModelMapper,
		private readonly userProvider: Nullable<LoggedInUserProvider>,
	) {}

	makeOwnerKeyProvider(groupId: Nullable<Id>): Nullable<OwnerKeyProvider> {
		if (isNotNull(groupId) && this.userProvider !== null && this.userProvider.hasGroup(groupId)) {
			return (groupKeyVersion: KeyVersion): Promise<AesKey> => this.symGroupKeyLoader().loadSymGroupKey(groupId, groupKeyVersion, null)
		}
		return null
	}

	public async decryptParsedInstance(
		encryptedInstance: EncryptedParsedInstance,
		sessionKeyProvider: Nullable<SessionKeyProvider>,
		kdfNonce: Nullable<KdfNonce>,
		ownerKeyProvider: Nullable<OwnerKeyProvider>,
		instanceKeyProvider: Nullable<InstanceKeyProvider>,
		instanceTypeId: InstanceTypeId = encryptedInstance.getInstanceTypeId(),
		instancePath: InstancePath = new RootPath(instanceTypeId.app),
	): Promise<DecryptedParsedInstance> {
		const keyDerivationContext = makeKeyDerivationContext(instanceTypeId)
		const instanceDecryptor = this.symmetricCipherFacade.getInstanceDecryptor(
			keyDerivationContext,
			sessionKeyProvider,
			kdfNonce,
			ownerKeyProvider,
			instanceKeyProvider,
		)

		// Ensure the _ownerEncSessionKey is written for bucket key encrypted instances before copying it over into the decrypted instance
		const entityAdapter = await EntityAdapter.fromEncryptedParsedInstance(encryptedInstance, this.modelMapper, this)
		if (isNull(entityAdapter._ownerEncSessionKey) && isNotNull(entityAdapter.bucketKey)) {
			await instanceDecryptor.forceResolveSessionKey()
		}

		return this.decryptParsedInstanceInternal(encryptedInstance, instanceDecryptor, instancePath)
	}

	private async decryptParsedInstanceInternal(
		encryptedInstance: EncryptedParsedInstance,
		instanceDecryptor: InstanceDecryptor,
		instancePath: InstancePath,
	): Promise<DecryptedParsedInstance> {
		const serverTypeModel = encryptedInstance.ensureIncoming()
		const decrypted: DecryptedParsedInstance = DecryptedParsedInstance.incomingFromServer(serverTypeModel)

		if (isNotNull(serverTypeModel.targetTypeId) && !instancePath.hasBeenCutOff) {
			const keyDerivationContext = makeKeyDerivationContext({
				app: serverTypeModel.app,
				id: assertNotNull(serverTypeModel.targetTypeId),
				name: `[transfer aggregate of ${serverTypeModel.name}]`,
			})
			instanceDecryptor = await instanceDecryptor.updateForTransferAggregatedType(keyDerivationContext)
		}

		for (const valueModel of Object.values(serverTypeModel.values)) {
			const { id: valueId, name: valueName } = valueModel
			const encryptedValue = encryptedInstance.getAttributeById(valueId)

			if (valueModel.name === "_id") {
				decrypted.addId(encryptedValue)
				continue
			}

			try {
				const valuePath = ValuePath.fromInstancePath(instancePath, valueModel)
				let decryptedValue = await this.decryptValue(valueModel, encryptedValue, instanceDecryptor, valuePath)
				decryptedValue = CryptoMapper.rewriteEmptyEndValueInRepeatRuleToNull(decrypted.getTypeRef(), decryptedValue, valueModel)
				decrypted.addAttributeById(valueId, decryptedValue)
			} catch (e) {
				const defaultValue = EntityUtils.valueToDefault(valueModel.type).asString()
				const base64EncodedDefaultValue: DecryptedParsedValue = ParsedValue.fromString(defaultValue)
				decrypted.addAttributeById(valueId, base64EncodedDefaultValue)

				if (e instanceof SessionKeyNotFoundError) {
					const skAttrId = AttributeModel.getAttributeId(serverTypeModel, "_ownerEncSessionKey")
					if (isNotNull(skAttrId)) {
						decrypted.addErrorByAttributeId(skAttrId, "Probably temporary SessionKeyNotFound")
					}
				} else {
					decrypted.addErrorByAttributeId(valueModel.id, JSON.stringify(e))
					console.error("error when decrypting value on type:", `[${serverTypeModel.app},${serverTypeModel.name}]`, "valueName:", valueName, e)
				}
			}
		}

		for (const associationModel of Object.values(serverTypeModel.associations)) {
			const associationId = associationModel.id
			const associationType = getAssociationRepresentationType(associationModel.type)

			switch (associationType) {
				case AssociationReprType.Aggregation: {
					const encryptedAggregates = encryptedInstance.getAttributeById(associationId).asNestedObjList()
					const decryptedAggregates = await this.decryptAggregateAssociation(
						encryptedAggregates,
						instanceDecryptor,
						AssociationPath.fromInstancePath(instancePath, associationModel),
					)
					decrypted.addAttributeById(associationId, ParsedValue.fromNestedItems(decryptedAggregates))

					if (this.containErrors(decryptedAggregates)) {
						// we must propagate up to the top level of the instance that there is an error somewhere in an aggregated type.
						// this indicates to the caller whether decryption succeeded.
						// e.g. in order to decide whether an instance should be cached or not.
						decrypted.addErrorByAttributeId(associationModel.id, "Aggregated type decrypted with errors")
					}
					break
				}

				case AssociationReprType.SingleId: {
					const idList = encryptedInstance.getAttributeById(associationId).asIdList()
					decrypted.addAttributeById(associationId, ParsedValue.fromIdList(idList))
					break
				}

				case AssociationReprType.IdTuple: {
					const idList = encryptedInstance.getAttributeById(associationId).asIdTupleList()
					decrypted.addAttributeById(associationId, ParsedValue.fromIdTupleList(idList))
					break
				}
			}
		}

		return decrypted
	}

	/**
	 * Returns true if at least one of the instances contains _errors at the top level.
	 * Useful for ATs.
	 */
	public containErrors(instances: DecryptedParsedInstance[]): boolean {
		return instances.some((instance) => instance.hasError())
	}

	/**
	 * Returns an array of the decrypted aggregates, each of which may contain decryption errors.
	 * The caller is responsible for handling the _errors property on each aggregate if it is set.
	 */
	public async decryptAggregateAssociation(
		encryptedInstanceValues: Array<EncryptedParsedInstance>,
		instanceDecryptor: InstanceDecryptor,
		associationPath: AssociationPath,
	): Promise<Array<DecryptedParsedInstance>> {
		const decryptedAggregates = new Array<DecryptedParsedInstance>()
		for (const encryptedAggregate of encryptedInstanceValues) {
			const entityAdapter = await EntityAdapter.fromEncryptedParsedInstance(encryptedAggregate, this.modelMapper, this)
			const decryptedAggregate = await this.decryptParsedInstanceInternal(
				encryptedAggregate,
				instanceDecryptor,
				AggregatePath.fromAssociationPath(associationPath, elementIdToId(entityAdapter._id)),
			)
			decryptedAggregates.push(decryptedAggregate)
		}
		return decryptedAggregates
	}

	public async encryptParsedInstance(
		parsedInstance: DecryptedParsedInstance,
		subKeyFactory: Nullable<SubKeyFactory>,
		instancePath: InstancePath = new RootPath(parsedInstance.typeModel.app),
		ownerKey: Nullable<VersionedKey> = null,
	): Promise<EncryptedParsedInstance> {
		const clientTypeModel = parsedInstance.ensureOutgoing()
		const subKeyProvider = this.makeNullableSubKeyProvider(subKeyFactory, clientTypeModel, instancePath, parsedInstance, ownerKey)

		const encryptedInstance = EncryptedParsedInstance.outgoingToServer(clientTypeModel)

		for (const valueModel of Object.values(clientTypeModel.values)) {
			const valueId = valueModel.id
			const unencryptedValue = parsedInstance.getAttributeById(valueId)

			if (valueModel.name === "_id") {
				encryptedInstance.addId(unencryptedValue)
			} else if (valueModel.encrypted) {
				const valuePath = ValuePath.fromInstancePath(instancePath, valueModel)
				const decryptedValue = this.encryptValue(valueModel, unencryptedValue, subKeyProvider, valuePath)
				encryptedInstance.addAttributeById(valueId, decryptedValue)
			} else {
				const unencryptedValueAsIs: EncryptedParsedValue = unencryptedValue.isNull()
					? ParsedValue.fromNull()
					: ParsedValue.fromString(unencryptedValue.asString())
				encryptedInstance.addAttributeById(valueId, unencryptedValueAsIs)
			}
		}

		for (const associationModel of Object.values(clientTypeModel.associations)) {
			const associationId = associationModel.id
			switch (getAssociationRepresentationType(associationModel.type)) {
				case AssociationReprType.Aggregation: {
					const associationPath = AssociationPath.fromInstancePath(instancePath, associationModel)
					const unencryptedAggregates = parsedInstance.getAttributeById(associationId).asNestedObjList()
					const encryptedAggregates = await this.encryptAggregateAssociation(unencryptedAggregates, subKeyProvider, associationPath, ownerKey)
					encryptedInstance.addAttributeById(associationId, ParsedValue.fromNestedItems(encryptedAggregates))
					break
				}

				case AssociationReprType.SingleId: {
					const idListAsIs = parsedInstance.getAttributeById(associationId).asIdList()
					encryptedInstance.addAttributeById(associationId, ParsedValue.fromIdList(idListAsIs))
					break
				}

				case AssociationReprType.IdTuple: {
					const idListAsIs = parsedInstance.getAttributeById(associationId).asIdTupleList()
					encryptedInstance.addAttributeById(associationId, ParsedValue.fromIdTupleList(idListAsIs))
					break
				}
			}
		}

		return encryptedInstance
	}

	public static rewriteEmptyEndValueInRepeatRuleToNull(
		typeRef: TypeRef<Entity>,
		decryptedValue: DecryptedParsedValue,
		valueModel: ModelValue,
	): DecryptedParsedValue {
		// tutanota::CalendarRepeatRule::endValue for repeating calendar events
		const isEndValueOnCalendarRepeatRule = isSameTypeRef(new TypeRef("tutanota", 926), typeRef) && valueModel.id === 930
		// sys::RepeatRule::endValue for repeating alarms
		const isEndValueOnSysRepeatRule = isSameTypeRef(new TypeRef("sys", 1557), typeRef) && valueModel.id === 1561

		if ((isEndValueOnCalendarRepeatRule || isEndValueOnSysRepeatRule) && decryptedValue.isString() && Number.isNaN(parseFloat(decryptedValue.asString()))) {
			// if ((isEndValueOnCalendarRepeatRule || isEndValueOnSysRepeatRule) && decryptedValue.isString() && decryptedValue.asString() === "") {
			// Before a7b986e30a51fdd07f7d465d122721431fe81e6f
			// number fields were set to empty string which does not satisfy valid ValueType.Number,
			// since this field is encrypted, we have reset it to correct value on client side and make
			// update request to server
			// Until then, we just fall back to null.
			return ParsedValue.fromNull()
		}
		return decryptedValue
	}

	private makeNullableSubKeyProvider(
		subKeyFactory: Nullable<SubKeyFactory>,
		clientTypeModel: ClientTypeModel,
		instancePath: InstancePath,
		parsedInstance: DecryptedParsedInstance,
		ownerKey: Nullable<VersionedKey>,
	): Nullable<SubKeyProvider> {
		if (subKeyFactory instanceof SubKeyProvider) {
			if (isNotNull(clientTypeModel.targetTypeId) && !instancePath.hasBeenCutOff) {
				return this.makeSubKeyProviderForTransferAggregatedType(subKeyFactory, clientTypeModel, parsedInstance, ownerKey)
			} else {
				return subKeyFactory
			}
		} else if (subKeyFactory instanceof SubKeyInfo) {
			return this.symmetricCipherFacade.getSubKeyProvider(subKeyFactory, makeKeyDerivationContext(clientTypeModel))
		} else if (isNull(subKeyFactory)) {
			return null
		} else {
			throw new ProgrammingError("unknown SubKeyFactory")
		}
	}

	private makeSubKeyProviderForTransferAggregatedType(
		subKeyProvider: SubKeyProvider,
		clientTypeModel: ClientTypeModel,
		parsedInstance: DecryptedParsedInstance,
		ownerKey: Nullable<VersionedKey>,
	): Nullable<SubKeyProvider> {
		const partialSubKeyInfo = subKeyProvider.subKeyInfo
		if (!(partialSubKeyInfo instanceof PartialSubKeyInfo)) {
			// We implemented transfer aggregated types with the assumption that they only get used within data transfer types.
			// If using them within other types lead you here, think about if this really makes sense for your use case.
			// If it makes sense, adapt this method to not only handle PartialSubKeyInfo.
			throw new ProgrammingError("expected partial sub-key info")
		}

		let newSubKeyInfo: SubKeyInfo

		if (partialSubKeyInfo instanceof PartialSubKeyInfoWithSessionKey) {
			const parsedValueOwnerEncSessionKey = parsedInstance.getAttributeByNameIfPresentOrNull("_ownerEncSessionKey")
			if (isNull(parsedValueOwnerEncSessionKey) || parsedValueOwnerEncSessionKey.isNull()) {
				return null
			}
			const ownerEncSessionKey = parsedValueOwnerEncSessionKey.asByteArray()
			newSubKeyInfo = partialSubKeyInfo.complete(ownerEncSessionKey)
		} else if (partialSubKeyInfo instanceof PartialSubKeyInfoAeadWithInstanceKey) {
			const parsedValueKdfNonce = parsedInstance.getAttributeByNameIfPresentOrNull("_kdfNonce")
			if (isNull(parsedValueKdfNonce) || parsedValueKdfNonce.isNull()) {
				return null
			}
			if (isNull(ownerKey)) {
				throw new ProgrammingError("The session key cannot be decrypted without the owner group key.")
			}
			const kdfNonce = validateKdfNonceLength(parsedValueKdfNonce.asByteArray())
			newSubKeyInfo = new SubKeyInfoAeadWithInstanceKeyFromGroupKey(ownerKey, kdfNonce)
		} else {
			throw new ProgrammingError("Unexpected cipher version: " + partialSubKeyInfo.cipherVersion)
		}

		return this.symmetricCipherFacade.getSubKeyProvider(
			newSubKeyInfo,
			makeKeyDerivationContext({
				app: clientTypeModel.app,
				id: assertNotNull(clientTypeModel.targetTypeId),
				name: `[transfer aggregate of ${clientTypeModel.name}]`,
			}),
		)
	}

	private async encryptAggregateAssociation(
		aggregateValues: Array<DecryptedParsedInstance>,
		subKeyProvider: Nullable<SubKeyProvider>,
		associationPath: AssociationPath,
		ownerKey: Nullable<VersionedKey> = null,
	): Promise<Array<EncryptedParsedInstance>> {
		let encryptedAggregates = new Array<EncryptedParsedInstance>()
		for (const aggregate of aggregateValues) {
			const aggregateId = aggregate.getAttributeByName("_id").asId()
			encryptedAggregates.push(
				await this.encryptParsedInstance(aggregate, subKeyProvider, AggregatePath.fromAssociationPath(associationPath, aggregateId), ownerKey),
			)
		}

		return encryptedAggregates
	}

	async decryptValue(
		valueType: ModelValue,
		encParsedValue: EncryptedParsedValue,
		instanceDecryptor: InstanceDecryptor,
		valuePath: ValuePath,
	): Promise<DecryptedParsedValue> {
		if (encParsedValue.isNull()) {
			return ParsedValue.fromNull()
		}
		const value = encParsedValue.asString()

		if (!valueType.encrypted) {
			return ParsedValue.fromString(value)
		} else if (valueType.cardinality === CardinalityEnum.ZeroOrOne && value === "") {
			// Might happen if cardinality was changed from ZeroOrOne -> One -> ZeroOrOne
			console.warn(`Found an encrypted attribute (${valueType.id}:${valueType.name}) with a Cardinality.ZeroOrOne and an empty value`)
			return ParsedValue.fromNull()
		}

		if (valueType.cardinality === CardinalityEnum.One && value === "") {
			return EntityUtils.valueToDefault(valueType.type)
		}
		const ciphertext = base64ToUint8Array(value)
		const valueDecryptor = await instanceDecryptor.getValueDecryptor(ciphertext, new ValueAssociatedData(valuePath))
		const decryptedBytes = await valueDecryptor.getValue()

		switch (valueType.type) {
			case ValueTypeEnum.String:
			case ValueTypeEnum.Number:
			case ValueTypeEnum.Date:
			case ValueTypeEnum.Boolean:
			case ValueTypeEnum.GeneratedId:
			case ValueTypeEnum.CustomId:
				return ParsedValue.fromString(utf8Uint8ArrayToString(decryptedBytes))
			case ValueTypeEnum.Bytes:
				return ParsedValue.fromByteArray(decryptedBytes)
			case ValueTypeEnum.CompressedString:
				return ParsedValue.fromString(EntityUtils.decompressString(decryptedBytes))
		}
	}

	encryptValue(valueType: ModelValue, value: DecryptedParsedValue, subKeyProvider: Nullable<SubKeyProvider>, valuePath: ValuePath): EncryptedParsedValue {
		if (value.isNull()) {
			return ParsedValue.fromNull()
		}

		let bytes = valueType.type === ValueTypeEnum.Bytes ? value.asByteArray() : stringToUtf8Uint8Array(value.asString())
		if (valueType.type === ValueTypeEnum.CompressedString) {
			bytes = EntityUtils.compressString(value.asString())
		}
		// we want to throw the error late in case we cannot derive the subkeys to handle types gracefully
		// that do not have any actual encrypted values set
		if (isNull(subKeyProvider)) {
			throw new CryptoError(`Encrypting ${valueType.name} requires keys!`)
		}
		const subKeys = subKeyProvider.getSubKeys()
		let encryptedBytes: Uint8Array<ArrayBuffer>
		if (subKeys.cipherVersion === SymmetricCipherVersion.AesCbcThenHmac) {
			encryptedBytes = this.symmetricCipherFacade.encryptBytes(subKeys, bytes)
		} else {
			const valueAssociatedData = new ValueAssociatedData(valuePath)
			if (subKeys instanceof AeadSubKeys) {
				encryptedBytes = this.symmetricCipherFacade.encryptBytesWithAead(subKeys, bytes, valueAssociatedData)
			} else {
				throw new ProgrammingError("invalid subkeys")
			}
		}

		return ParsedValue.fromByteArray(encryptedBytes)
	}
}

export type EncryptedParsedValue = ParsedValue<EncryptedParsedInstance>

export class EncryptedParsedInstance implements DeepEquals {
	private constructor(
		private readonly typeModel: TypeModel,
		private readonly direction: InstanceDirection,
		private readonly parsedInstance: Map<AttributeId, EncryptedParsedValue> = new Map(),
	) {}

	public getTypeRef(): TypeRef<Entity> {
		return new TypeRef(this.typeModel.app, this.typeModel.id)
	}

	public getInstanceTypeId(): InstanceTypeId {
		return {
			app: this.typeModel.app,
			id: this.typeModel.id,
			name: this.typeModel.name,
		} satisfies InstanceTypeId
	}

	public static incomingFromServer(typeModel: ServerTypeModel): EncryptedParsedInstance {
		return new EncryptedParsedInstance(typeModel, InstanceDirection.IncomingFromServer)
	}

	public static outgoingToServer(typeModel: ClientTypeModel): EncryptedParsedInstance {
		return new EncryptedParsedInstance(typeModel, InstanceDirection.OutgoingToServer)
	}

	ensureOutgoing(): ClientTypeModel {
		assert(this.direction === InstanceDirection.OutgoingToServer, "Expected encryptedInstance to be originated from client")
		return this.typeModel as ClientTypeModel
	}

	ensureIncoming(): ServerTypeModel {
		assert(this.direction === InstanceDirection.IncomingFromServer, "Expected encryptedInstance to be originated from server")
		return this.typeModel as ServerTypeModel
	}

	public getAttributeByNameOrNull(attributeName: AttributeName): Nullable<EncryptedParsedValue> {
		const attrId = AttributeModel.getAttributeId(this.typeModel, attributeName)
		if (isNotNull(attrId)) {
			const value = this.parsedInstance.get(attrId)
			return assertNotNull(value, `Attribute ${attributeName} not found in instance`)
		}
		return null
	}
	public getAttributeByName(name: AttributeName): EncryptedParsedValue {
		return assertNotNull(this.getAttributeByNameOrNull(name))
	}

	public getAttributeByIdOrNull(attrId: AttributeId): Nullable<EncryptedParsedValue> {
		return this.parsedInstance.get(attrId) ?? null
	}

	public getAttributeById(attrId: AttributeId): EncryptedParsedValue {
		return assertNotNull(
			this.getAttributeByIdOrNull(attrId),
			`Attribute Id ${attrId} not found on instance of type ${this.typeModel.app}/${this.typeModel.name}`,
		)
	}

	public addAttributeById(attributeId: AttributeId, parsedValue: EncryptedParsedValue): this {
		assert(
			isNotNull(this.typeModel.values[attributeId]) || isNotNull(this.typeModel.associations[attributeId]),
			`Cannot add non-existent attributeId: ${attributeId} to instance of type: ${this.typeModel.app}/${this.typeModel.name}`,
		)

		this.parsedInstance.set(attributeId, parsedValue)
		return this
	}

	public addAttributeByName(attributeName: AttributeName, parsedValue: EncryptedParsedValue): this {
		const attributeId = assertNotNull(AttributeModel.getAttributeId(this.typeModel, attributeName), `Attribute ${attributeName} not found`)
		return this.addAttributeById(attributeId, parsedValue)
	}

	public addId(parsedValue: DecryptedParsedValue): this {
		if (parsedValue.isNull()) {
			// _id can be null when creating new instances of generateId, as they are generated on server
			return this.addAttributeByName("_id", ParsedValue.fromNull())
		}
		switch (getIdType(this.typeModel.type)) {
			case IdType.SingleId:
				return this.addAttributeByName("_id", ParsedValue.fromId(parsedValue.asId()))
			case IdType.IdTuple:
				return this.addAttributeByName("_id", ParsedValue.fromIdTuple(parsedValue.asIdTuple()))
		}
	}

	/**
	 * This method is needed to artificially change the InstanceDirection on for AlarmNotifications. Otherwise the
	 * TypeMapper will throw expecting the wrong direction.
	 */
	public changeDirectionForEncryptedAlarmNotification(): EncryptedParsedInstance {
		assert(
			isSameTypeRef(new TypeRef(this.typeModel.app, this.typeModel.id), AlarmNotificationTypeRef),
			"This method is intended to make DesktopAlarmNotification storage work",
		)
		return this._makeOutgoingEncryptedAlarmNotification()
	}

	private _makeOutgoingEncryptedAlarmNotification(): EncryptedParsedInstance {
		// note: it is intentionally that we disregard this.instanceDirection and make it Incoming,
		// so that typeMapper can convert it into serverJson
		const alwaysOutgoing = new EncryptedParsedInstance(this.typeModel, InstanceDirection.OutgoingToServer, this.parsedInstance)
		for (const assoc of Object.values(this.typeModel.associations)) {
			if (assoc.type === AssociationTypeEnum.Aggregation) {
				const aggregations = alwaysOutgoing
					.getAttributeById(assoc.id)
					.asNestedObjList()
					.map((agg) => agg._makeOutgoingEncryptedAlarmNotification())
				alwaysOutgoing.addAttributeById(assoc.id, ParsedValue.fromNestedItems(aggregations))
			}
		}
		return alwaysOutgoing
	}

	deepEquals(other: this): boolean {
		return (
			this.direction === other.direction && isSameTypeRef(this.getTypeRef(), other.getTypeRef()) && deepEqual(this.parsedInstance, other.parsedInstance)
		)
	}
}

export type DecryptedParsedValue = ParsedValue<DecryptedParsedInstance>

export class DecryptedParsedInstance implements DeepEquals {
	private constructor(
		private readonly direction: InstanceDirection,
		readonly typeModel: TypeModel,

		private readonly parsedInstance: Map<AttributeId, DecryptedParsedValue> = new Map(),
		private readonly _errors: Record<AttributeId, string> = {},
	) {}

	public getTypeRef(): TypeRef<Entity> {
		return new TypeRef<Entity>(this.typeModel.app, this.typeModel.id)
	}

	public static incomingFromServer(typeModel: ServerTypeModel): DecryptedParsedInstance {
		return new DecryptedParsedInstance(InstanceDirection.IncomingFromServer, typeModel)
	}

	public static outgoingToServer(typeModel: ClientTypeModel): DecryptedParsedInstance {
		return new DecryptedParsedInstance(InstanceDirection.OutgoingToServer, typeModel)
	}

	public ensureIncoming(): ServerTypeModel {
		assert(this.direction === InstanceDirection.IncomingFromServer, `Expected instance to be incoming as DecryptedParsedInstance`)
		return this.typeModel as ServerTypeModel
	}

	public ensureOutgoing(): ClientTypeModel {
		assert(this.direction === InstanceDirection.OutgoingToServer, `Expected instance to be outgoing as EncryptedParsedInstance`)
		return this.typeModel as ClientTypeModel
	}

	public addAttributeById(attributeId: AttributeId, parsedValue: ParsedValue<DecryptedParsedInstance>): this {
		assert(
			isNotNull(this.typeModel.values[attributeId]) || isNotNull(this.typeModel.associations[attributeId]),
			`Cannot add non-existent attributeId: ${attributeId} to instance of type: ${this.typeModel.app}/${this.typeModel.name}`,
		)

		this.parsedInstance.set(attributeId, parsedValue)
		return this
	}

	public addId(parsedValue: EncryptedParsedValue): this {
		const attributeId = assertNotNull(AttributeModel.getAttributeId(this.typeModel, "_id"))
		switch (getIdType(this.typeModel.type)) {
			case IdType.IdTuple:
				return this.addAttributeById(attributeId, ParsedValue.fromIdTuple(parsedValue.asIdTuple()))

			case IdType.SingleId:
				return this.addAttributeById(attributeId, ParsedValue.fromId(parsedValue.asId()))
		}
	}

	getAttributeByIdOrNull(attributeId: number): Nullable<DecryptedParsedValue> {
		return this.parsedInstance.get(attributeId) ?? null
	}

	public getAttributeById(attributeId: AttributeId): DecryptedParsedValue {
		return assertNotNull(this.getAttributeByIdOrNull(attributeId), `Not found: ${attributeId} on ${this.typeModel.app}/${this.typeModel.name}`)
	}

	public getAttributeByNameIfPresentOrNull(attributeName: AttributeName): Nullable<DecryptedParsedValue> {
		const attributeId = AttributeModel.getAttributeId(this.typeModel, attributeName)
		if (isNull(attributeId)) return null
		return this.getAttributeByIdOrNull(attributeId)
	}

	public getAttributeByName(attributeName: AttributeName): DecryptedParsedValue {
		const attributeId = assertNotNull(
			AttributeModel.getAttributeId(this.typeModel, attributeName),
			`Attribute: ${attributeName} not found in: ${this.typeModel.app}/${this.typeModel.name}`,
		)
		return this.getAttributeById(attributeId)
	}

	public addErrorByAttributeNameForTesting(attributeName: AttributeName, errorValue: string): this {
		assert(EnvProvider.isTest(), "This method is intended for testing. Use addErrorByAttributeId instead.")
		const attributeId = assertNotNull(AttributeModel.getAttributeId(this.typeModel, attributeName))
		return this.addErrorByAttributeId(attributeId, errorValue)
	}
	public addErrorByAttributeId(attributeId: AttributeId, errorValue: string): this {
		this._errors[attributeId] = errorValue
		return this
	}

	public hasError(attributeName: Nullable<AttributeName> = null): boolean {
		if (isNull(attributeName)) {
			return Object.keys(this._errors).length > 0
		} else {
			const attributeId = AttributeModel.getAttributeId(this.typeModel, attributeName)
			return isNotNull(attributeId) && isNotNull(this._errors[attributeId])
		}
	}

	public getErrors(): Record<AttributeId, string> {
		return this._errors
	}

	clone(): DecryptedParsedInstance {
		return new DecryptedParsedInstance(this.direction, this.typeModel, this.parsedInstance, this._errors)
	}

	deepEquals(other: this): boolean {
		return (
			this.direction === other.direction && isSameTypeRef(this.getTypeRef(), other.getTypeRef()) && deepEqual(this.parsedInstance, other.parsedInstance)
		)
	}
}
