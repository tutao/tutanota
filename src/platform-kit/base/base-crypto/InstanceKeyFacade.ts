import {
	elementIdPart,
	Entity,
	GENERATED_MAX_ID,
	getTypeString,
	idToElementId,
	isSameTypeRef,
	ITypeInfo,
	PersistentEntity,
	stringifyId,
	TypeRef,
} from "@tutao/meta"
import {
	AesKey,
	cryptoUtils,
	CryptoWrapper,
	deriveInstanceKey,
	KdfNonce,
	PublicKeyIdentifier,
	PublicKeyIdentifierType,
	SymmetricCipherUtils,
	KeyVersion,
	VersionedAes256Key,
	VersionedKey,
} from "@tutao/crypto"
import { KeyLoaderFacade } from "./KeyLoaderFacade"
import { GroupKeyRotationType, ProgrammingError } from "@tutao/app-env"
import { TypeModelResolver } from "@tutao/instance-pipeline"
import {
	createFormerInstanceKeyData,
	createInstanceKeyInstanceData,
	createInstanceKeyPermissionData,
	createInstanceKeyPermissionServiceGetIn,
	createInstanceKeyPermissionServicePostIn,
	createInstanceReferenceData,
	createTypeInfo,
	FormerInstanceKeyData,
	GroupInfoTypeRef,
	GroupTypeRef,
	InstanceKey,
	InstanceKeyInstanceData,
	InstanceKeyPermissionData,
	InstanceKeyPermissionService_GET,
	InstanceKeyPermissionService_POST,
	InstanceKeysRef,
	InstanceKeyTypeRef,
	InstanceReferenceData,
	KeyRotationTypeRef,
	Permission,
	PermissionTypeRef,
	User,
	UserGroupRootTypeRef,
} from "@tutao/entities/sys"
import { assertNotNull, groupBy, isEmpty, isNotNull, isNull, Nullable } from "@tutao/utils"
import { EntityClient } from "../../network/EntityClient"
import { GroupType } from "../../../entities/sys/Utils"
import { CryptoFacade } from "./CryptoFacade"
import { AdminKeyLoaderFacade } from "./AdminKeyLoaderFacade"
import { IServiceExecutor } from "../../network/ServiceRequest"
import { DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, EntityRestClientLoadOptions } from "../../instance-pipeline/RestClientOptions"

const formerInstanceKeysProperty = "_formerInstanceKeys"

export class InstanceKeyFacade {
	constructor(
		private readonly adminKeyLoaderFacade: AdminKeyLoaderFacade,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly cryptoFacade: CryptoFacade,
		private readonly typeModelResolver: TypeModelResolver,
		private readonly entityClient: EntityClient,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly symmetricCipherUtils: SymmetricCipherUtils,
	) {}

	async loadAndProcessPendingInstanceKeySharing(user: User): Promise<void> {
		const pendingInstanceKeySharing = await this.loadPendingInstanceKeySharing(user)
		await this.processPendingInstanceKeySharing(pendingInstanceKeySharing)
	}

	async getCurrentInstanceKey(instance: PersistentEntity): Promise<VersionedAes256Key> {
		return this.getInstanceKeyImpl(instance, null)
	}

	async getInstanceKey(instance: PersistentEntity, version: KeyVersion): Promise<VersionedAes256Key> {
		return this.getInstanceKeyImpl(instance, version)
	}

	private async getInstanceKeyImpl(instance: PersistentEntity, version: Nullable<KeyVersion>): Promise<VersionedAes256Key> {
		if (isNull(instance._ownerGroup)) {
			throw new ProgrammingError("owner group missing for instance.")
		}
		// we may have to create the kdfNonce here if we are sharing an old instance that has not been updated in a while
		const kdfNonce = await this.entityClient.ensureKdfNonce(instance)

		let groupKey: VersionedKey
		if (isNull(version)) {
			//also works for non-admin
			groupKey = await this.adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(instance._ownerGroup)
		} else {
			groupKey = { object: await this.adminKeyLoaderFacade.getGroupKeyViaAdminEncGKey(instance._ownerGroup, version), version }
		}
		return this.deriveInstanceKey(groupKey, kdfNonce)
	}

	deriveInstanceKey(groupKey: VersionedKey, kdfNonce: KdfNonce): VersionedAes256Key {
		return deriveInstanceKey(groupKey, kdfNonce)
	}

	async confirmAndPostInstanceKeysForSharedInstances(instances: PersistentEntity[]): Promise<void> {
		if (isEmpty(instances)) return
		const instanceReferenceDataList = instances.map((instance) => this.getInstanceReferenceData(instance))
		const confirmedInstancesToMigrate = await this.confirmInstancesForInstanceKeySharing(instanceReferenceDataList)
		//Filter for instances that actually need migration
		const instancesToMigrate = instances.filter((instance) =>
			confirmedInstancesToMigrate.some((confirmedInstance) => {
				const instanceReferenceData = this.getInstanceReferenceData(instance)
				return (
					instanceReferenceData.instanceElementId === confirmedInstance.instanceElementId &&
					instanceReferenceData.instanceListId === confirmedInstance.instanceListId &&
					instanceReferenceData.typeInfo.application === confirmedInstance.typeInfo.application &&
					instanceReferenceData.typeInfo.typeId === confirmedInstance.typeInfo.typeId
				)
			}),
		)
		await this.migrateConfirmedInstances(instancesToMigrate, null)
	}

	async executeInstanceKeySharing(instanceKeySharingType: GroupKeyRotationType): Promise<void> {
		if (
			instanceKeySharingType !== GroupKeyRotationType.InstanceKeySharingAfterCustomerGroupRotation &&
			instanceKeySharingType !== GroupKeyRotationType.InstanceKeySharingAfterInternalMailGroupRotation
		) {
			throw new ProgrammingError("invalid type for instance key sharing")
		}
		console.log(`InstanceKeyFacade: execute instance key sharing of groupKeyRotationType: ${instanceKeySharingType}`)
		const instancesToMigrateReferenceData = await this.requestInstancesForInstanceKeySharing(instanceKeySharingType)
		const groupedReferenceData = groupBy(instancesToMigrateReferenceData, (referenceData) => {
			const groupingKey = [referenceData.typeInfo.application, referenceData.typeInfo.typeId]
			if (isNotNull(referenceData.instanceListId)) {
				groupingKey.push(referenceData.instanceListId)
			}
			return groupingKey.join("/")
		})
		const instancesForMigration: PersistentEntity[] = []
		for (const [_, instanceReferenceDataList] of groupedReferenceData) {
			const firstInstanceReferenceData = instanceReferenceDataList[0]
			const instances = await this.entityClient.loadMultiple(
				typeInfoModelToTypeRef(firstInstanceReferenceData.typeInfo) as TypeRef<PersistentEntity>,
				firstInstanceReferenceData.instanceListId,
				instanceReferenceDataList.map((ird) => ird.instanceElementId),
			)
			instancesForMigration.push(...instances)
		}
		return await this.migrateConfirmedInstances(instancesForMigration, instanceKeySharingType)
	}

	private async requestInstancesForInstanceKeySharing(instanceKeySharingType: GroupKeyRotationType): Promise<InstanceReferenceData[]> {
		return (
			await this.serviceExecutor.execute(
				InstanceKeyPermissionService_GET,
				createInstanceKeyPermissionServiceGetIn({
					potentialInstancesToMigrate: [],
					keyRotationType: instanceKeySharingType,
				}),
				null,
			)
		).confirmedInstancesToMigrate
	}

	private async confirmInstancesForInstanceKeySharing(instanceReferenceDataList: InstanceReferenceData[]): Promise<InstanceReferenceData[]> {
		if (isEmpty(instanceReferenceDataList)) return []
		return (
			await this.serviceExecutor.execute(
				InstanceKeyPermissionService_GET,
				createInstanceKeyPermissionServiceGetIn({
					potentialInstancesToMigrate: instanceReferenceDataList,
					keyRotationType: null,
				}),
				null,
			)
		).confirmedInstancesToMigrate
	}

	private async migrateConfirmedInstances(instancesToMigrate: PersistentEntity[], instanceKeySharingType: Nullable<GroupKeyRotationType>): Promise<void> {
		const instanceKeyDataPerInstanceList: InstanceKeyInstanceData[] = []
		for (const instance of instancesToMigrate) {
			const instanceKeyInstanceData = await this.prepareInstanceKeysForSharedInstance(instance)
			instanceKeyDataPerInstanceList.push(instanceKeyInstanceData)
		}
		if (instanceKeyDataPerInstanceList.length > 0) {
			await this.serviceExecutor.execute(
				InstanceKeyPermissionService_POST,
				createInstanceKeyPermissionServicePostIn({
					permissionDataPerInstance: instanceKeyDataPerInstanceList,
					keyRotationType: instanceKeySharingType,
				}),
				null,
			)
		}
	}

	private getInstanceReferenceData(instance: PersistentEntity): InstanceReferenceData {
		let instanceListId: Nullable<Id> = null
		let instanceElementId: Id
		if (instance._id instanceof Array) {
			instanceListId = instance._id[0]
			instanceElementId = instance._id[1]
		} else {
			instanceElementId = instance._id
		}
		const application = instance._type.app
		const typeId = instance._type.typeId.toString()
		const typeInfo = createTypeInfo({ application, typeId })
		return createInstanceReferenceData({ instanceElementId, instanceListId, typeInfo })
	}

	/**
	 * @VisibleForTesting
	 */
	async prepareInstanceKeysForSharedInstance(instance: PersistentEntity): Promise<InstanceKeyInstanceData> {
		const sharedInstanceReferenceData = this.getInstanceReferenceData(instance)

		const permissionData: InstanceKeyPermissionData[] = []
		const formerInstanceKeys: FormerInstanceKeyData[] = []

		const instanceKeyInstanceData = createInstanceKeyInstanceData({
			sharedInstanceReferenceData,
			formerInstanceKeys,
			permissionData,
		})

		const clientTypeModel = await this.typeModelResolver.resolveClientTypeReference(instance._type)
		if (!Object.values(clientTypeModel.associations).some((a) => a.name === formerInstanceKeysProperty)) {
			throw new ProgrammingError("instance is of type that is not shared.")
		}
		if (isNull(instance._ownerGroup)) {
			throw new ProgrammingError("owner group missing for instance.")
		}
		if (isNull(instance._permissions)) {
			throw new ProgrammingError("permissions missing for instance.")
		}
		const ownerGroup = await this.entityClient.load(GroupTypeRef, idToElementId(instance._ownerGroup))
		const currentInstanceKey = await this.getCurrentInstanceKey(instance)
		const currentGroupKeyVersion = cryptoUtils.parseKeyVersion(ownerGroup.groupKeyVersion)

		const numberOfExistingFormerInstanceKeys = await this.getNumberOfExistingInstanceKeys(instance)
		await this.addFormerInstanceKeys(currentInstanceKey, currentGroupKeyVersion, instance, formerInstanceKeys, numberOfExistingFormerInstanceKeys)
		// we need to set permissionParentInstanceReference so that the server can authorize our request and return ALL permissions
		// instead of a filtered list that only contains permissions owned by groups we are a member of
		const opts = composeRestClientOptionsToGetAllPermissions(instance)
		const permissions = await this.entityClient.loadAll(PermissionTypeRef, instance._permissions, null, opts)

		for (const permission of permissions) {
			if (isNotNull(permission.instanceKeyVersion) && cryptoUtils.parseKeyVersion(permission.instanceKeyVersion) === currentGroupKeyVersion) {
				continue //there's nothing to do
			}
			const permissionOwnerGroupId = permission._ownerGroup ?? elementIdPart(permission._id)
			let permissionOwnerGroupKey: Nullable<VersionedKey> = null
			// we just try getting the symmetric key:
			// 1. a) regular group membership
			// 1. b) via adminEncGKey
			// 2. as the internal user to which an external user or mail group info belongs
			// if we still do not have the symmetric group key we fall back to asymmetric encryption
			try {
				//also works as non-admin
				permissionOwnerGroupKey = await this.adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(permissionOwnerGroupId)
			} catch (e) {
				try {
					permissionOwnerGroupKey = await this.tryGettingPermissionOwnerGroupKeyForExternalGroupInfo(instance._type, permissionOwnerGroupId)
				} catch (e) {
					console.log(`[${this.constructor.name}] failed to get the permission owner group key for owner group ${permissionOwnerGroupId}`)
					continue
				}
			}
			const sessionKey = await this.cryptoFacade.resolveSessionKey(instance)
			if (isNotNull(permissionOwnerGroupKey)) {
				await this.addSymmetricPermissionData(permissionOwnerGroupKey, currentInstanceKey, instance, permission, permissionData, sessionKey)
			} else {
				await this.addAsymmetricPermissionData(instance._ownerGroup, currentInstanceKey, permissionOwnerGroupId, permission, permissionData, sessionKey)
			}
		}
		return instanceKeyInstanceData
	}

	private async getNumberOfExistingInstanceKeys(instance: PersistentEntity): Promise<number> {
		// @ts-ignore
		const formerInstanceKeysRef: Nullable<InstanceKeysRef> = (instance[formerInstanceKeysProperty] as InstanceKeysRef) ?? null
		let numberOfExistingFormerInstanceKeys = 0
		if (isNotNull(formerInstanceKeysRef)) {
			const listOfLastFormerKey: InstanceKey[] = await this.entityClient.loadRange(
				InstanceKeyTypeRef,
				formerInstanceKeysRef.list,
				GENERATED_MAX_ID,
				1,
				true,
			)
			// symKeyVersion = instanceKeyVersion + 1; versions start with 0
			numberOfExistingFormerInstanceKeys = listOfLastFormerKey.length === 0 ? 0 : cryptoUtils.parseKeyVersion(listOfLastFormerKey[0].symKeyVersion)
		}
		return numberOfExistingFormerInstanceKeys
	}

	private async addAsymmetricPermissionData(
		instanceOwnerGroupId: Id, // used as sender group. must have a key pair
		currentInstanceKey: VersionedAes256Key,
		permissionOwnerGroupId: Id,
		permission: Permission,
		permissionData: InstanceKeyPermissionData[],
		sessionKey: Nullable<AesKey>,
	): Promise<void> {
		const bucketKey = this.cryptoWrapper.aes256RandomKey()
		const bucketEncInstanceKey = this.cryptoWrapper.encryptKey(bucketKey, currentInstanceKey.object)
		const bucketEncSessionKey = isNull(sessionKey) ? null : this.cryptoWrapper.encryptKey(bucketKey, sessionKey)

		const recipientIdentifier: PublicKeyIdentifier = { identifier: permissionOwnerGroupId, identifierType: PublicKeyIdentifierType.GROUP_ID }
		const recipientKeyData = await this.cryptoFacade.encryptBucketKeyForInternalRecipient(
			instanceOwnerGroupId,
			bucketKey,
			recipientIdentifier,
			[], // errors will be handled if recipientKeyData is null
			[],
		)
		if (isNotNull(recipientKeyData) && isNotNull(recipientKeyData.pubEncRecipientKeyData)) {
			permissionData.push(
				createInstanceKeyPermissionData({
					instanceKeyVersion: String(currentInstanceKey.version),
					symEncInstanceKey: bucketEncInstanceKey,
					symKeyVersion: null,
					pubEncKeyData: recipientKeyData.pubEncRecipientKeyData,
					sharingPermission: permission._id,
					symEncSessionKey: bucketEncSessionKey,
				}),
			)
		} else {
			throw new ProgrammingError(`could not encrypt for recipient ${recipientIdentifier.identifier}`)
		}
	}

	private async addSymmetricPermissionData(
		permissionOwnerGroupKey: VersionedKey,
		currentInstanceKey: VersionedAes256Key,
		instance: PersistentEntity,
		permission: Permission,
		permissionData: InstanceKeyPermissionData[],
		sessionKey: Nullable<AesKey>,
	): Promise<void> {
		const symEncInstanceKey = this.cryptoWrapper.encryptKeyWithVersionedKey(permissionOwnerGroupKey, currentInstanceKey.object)
		// at some point we will only use instance keys
		const symEncSessionKey = isNull(sessionKey) ? null : this.cryptoWrapper.encryptKey(permissionOwnerGroupKey.object, sessionKey)
		permissionData.push(
			createInstanceKeyPermissionData({
				instanceKeyVersion: String(currentInstanceKey.version),
				symEncInstanceKey: symEncInstanceKey.key,
				symKeyVersion: String(symEncInstanceKey.encryptingKeyVersion),
				pubEncKeyData: null,
				sharingPermission: permission._id,
				symEncSessionKey,
			}),
		)
	}

	private async tryGettingPermissionOwnerGroupKeyForExternalGroupInfo<T extends Entity>(
		instanceTypeRef: TypeRef<T>,
		permissionOwnerGroupId: string,
	): Promise<Nullable<VersionedKey>> {
		if (isSameTypeRef(GroupInfoTypeRef, instanceTypeRef)) {
			const permissionOwnerGroup = await this.entityClient.load(GroupTypeRef, idToElementId(permissionOwnerGroupId))
			if (permissionOwnerGroup.external) {
				if (permissionOwnerGroup.type === GroupType.User) {
					return this.keyLoaderFacade.getCurrentExternalUserGroupKey(permissionOwnerGroupId)
				} else if (permissionOwnerGroup.type === GroupType.Mail) {
					return (await this.keyLoaderFacade.getCurrentExternalGroupKeys(permissionOwnerGroupId, assertNotNull(permissionOwnerGroup.admin)))
						.currentExternalMailGroupKey
				}
			}
		}
		return null
	}

	private async addFormerInstanceKeys(
		currentInstanceKey: VersionedAes256Key,
		currentGroupKeyVersion: KeyVersion,
		instance: PersistentEntity,
		formerInstanceKeys: FormerInstanceKeyData[],
		numberOfExistingFormerInstanceKeys: number,
	): Promise<void> {
		if (currentInstanceKey.version !== currentGroupKeyVersion) {
			throw new ProgrammingError("inconsistent key versions")
		}
		let succeedingInstanceKey = currentInstanceKey
		for (let i = currentGroupKeyVersion - 1; i >= numberOfExistingFormerInstanceKeys; i--) {
			const instanceKey = await this.getInstanceKey(instance, cryptoUtils.checkKeyVersionConstraints(i))
			const successorEncInstanceKey = this.cryptoWrapper.encryptKeyWithVersionedKey(succeedingInstanceKey, instanceKey.object)
			formerInstanceKeys.push(
				createFormerInstanceKeyData({
					instanceKeyVersion: String(instanceKey.version),
					symEncInstanceKey: successorEncInstanceKey.key,
					symKeyVersion: String(successorEncInstanceKey.encryptingKeyVersion),
				}),
			)
			succeedingInstanceKey = instanceKey
		}
	}

	private async loadPendingInstanceKeySharing(user: User): Promise<GroupKeyRotationType[]> {
		const userGroupRoot = await this.entityClient.load(UserGroupRootTypeRef, idToElementId(user.userGroup.group))
		return (await this.entityClient.loadAll(KeyRotationTypeRef, userGroupRoot.keyRotations.list))
			.filter((kr) =>
				[
					GroupKeyRotationType.InstanceKeySharingAfterCustomerGroupRotation,
					GroupKeyRotationType.InstanceKeySharingAfterInternalMailGroupRotation,
				].includes(kr.groupKeyRotationType as GroupKeyRotationType),
			)
			.map((keyRotation) => keyRotation.groupKeyRotationType as GroupKeyRotationType)
	}

	private async processPendingInstanceKeySharing(pendingInstanceKeySharing: GroupKeyRotationType[]): Promise<void> {
		for (const instanceKeySharingType of pendingInstanceKeySharing) {
			await this.executeInstanceKeySharing(instanceKeySharingType)
		}
	}
}

/**
 *
 * @VisibleForTesting
 */
export function composeRestClientOptionsToGetAllPermissions(instance: PersistentEntity): EntityRestClientLoadOptions {
	const opts = { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS }
	if (isNull(opts.queryParams)) {
		opts.queryParams = {}
	}
	opts.queryParams = { ...opts.queryParams, permissionParentInstanceReference: `${getTypeString(instance._type)}/${stringifyId(instance._id)}` }
	return opts
}

function typeInfoModelToTypeRef<T extends Entity>(typeInfo: ITypeInfo): TypeRef<T> {
	return new TypeRef(typeInfo.application, Number(typeInfo.typeId))
}
