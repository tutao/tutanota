import o, { assertThrows } from "@tutao/otest"
import { KeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
import { matchers, object, verify, when } from "testdouble"
import { composeRestClientOptionsToGetAllPermissions, InstanceKeyFacade } from "../../../../../src/platform-kit/base/base-crypto/InstanceKeyFacade"
import {
	createFormerInstanceKeyData,
	FormerInstanceKeyData,
	Group,
	GroupInfo,
	GroupInfoTypeRef,
	GroupTypeRef,
	InstanceKeyInstanceData,
	InstanceKeysRefTypeRef,
	InstanceKeyTypeRef,
	Permission,
	PermissionTypeRef,
	PubEncKeyData,
	User,
} from "@tutao/entities/sys"
import { createTestEntity } from "../../../TestUtils"
import {
	AssociationTypeEnum,
	CardinalityEnum,
	GENERATED_MAX_ID,
	idToElementId,
	ModelAssociation,
	ModelValue,
	PersistentEntity,
	stringifyId,
	ValueTypeEnum,
} from "../../../../../src/platform-kit/meta"
import {
	Aes256Key,
	AesKey,
	CryptoWrapper,
	KdfNonce,
	PublicKeyIdentifier,
	PublicKeyIdentifierType,
	random,
	SymmetricCipherUtils,
	KeyVersion,
	VersionedAes256Key,
	VersionedEncryptedKey,
	VersionedKey,
} from "../../../../../src/platform-kit/crypto"
import { TypeModelResolver } from "../../../../../src/platform-kit/instance-pipeline"
import { EntityClient } from "../../../../../src/platform-kit/network/EntityClient"
import { CryptoFacade, RecipientKeyData } from "../../../../../src/platform-kit/base/base-crypto/CryptoFacade"
import { ProgrammingError, SessionType } from "../../../../../src/platform-kit/app-env"
import { assertNotNull, Nullable } from "../../../../../src/platform-kit/utils"
import { GroupType } from "../../../../../src/entities/sys/Utils"
import { AdminKeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/AdminKeyLoaderFacade"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade"
import { InstanceKeySharingRolloutAction } from "../../../../../src/platform-kit/base/base-crypto/InstanceKeySharingRolloutAction"
import { Singletons } from "../../../../../src/platform-kit/singletons/singleton"

const { anything } = matchers

o.spec("InstanceKeyFacadeTest", function () {
	let adminKeyLoaderFacade: AdminKeyLoaderFacade
	let keyLoaderFacade: KeyLoaderFacade
	let cryptoFacade: CryptoFacade
	let typeModelResolver: TypeModelResolver
	let entityClient: EntityClient
	let cryptoWrapper: CryptoWrapper
	let serviceExecutor: IServiceExecutor

	let instanceKeyFacade: InstanceKeyFacade

	let instanceGroupId: Id
	let instanceGroup: Group
	let instance: PersistentEntity
	let currentInstanceGroupKey: VersionedKey
	let versionedDerivedInstanceKey: VersionedAes256Key
	let currentDerivedInstanceKeyInVersion1: VersionedAes256Key
	let olderVersionDerivedInstanceKey: Aes256Key
	let instancePermissionsId: Id
	let derivedInstanceKey: VersionedAes256Key
	let symmetricCipherUtils: SymmetricCipherUtils

	let deriveInstanceKeyMethod: (groupKey: VersionedKey, kdfNonce: KdfNonce) => VersionedAes256Key

	o.beforeEach(async function () {
		keyLoaderFacade = object()
		cryptoFacade = object()
		typeModelResolver = object()
		entityClient = object()
		cryptoWrapper = object()
		serviceExecutor = object()
		adminKeyLoaderFacade = object()
		symmetricCipherUtils = new SymmetricCipherUtils(random)
		instanceKeyFacade = new InstanceKeyFacade(
			adminKeyLoaderFacade,
			keyLoaderFacade,
			cryptoFacade,
			typeModelResolver,
			entityClient,
			cryptoWrapper,
			serviceExecutor,
			symmetricCipherUtils,
		)
		instanceGroupId = "instanceGroupId"
		instancePermissionsId = "instancePermissionsId"
		currentInstanceGroupKey = { object: object(), version: 0 }
		instance = createTestEntity(GroupInfoTypeRef, {
			_kdfNonce: symmetricCipherUtils.generateKdfNonce(),
			_ownerGroup: instanceGroupId,
			_permissions: instancePermissionsId,
			_formerInstanceKeys: createTestEntity(InstanceKeysRefTypeRef, { list: "listid" }),
		})
		versionedDerivedInstanceKey = { object: object(), version: 0 }
		currentDerivedInstanceKeyInVersion1 = { object: object(), version: 1 }
		olderVersionDerivedInstanceKey = object()
		const modelAssociation: ModelAssociation = {
			cardinality: CardinalityEnum.ZeroOrOne,
			dependency: null,
			final: false,
			id: 0,
			refTypeId: 0,
			transferredAttributeId: null,
			type: AssociationTypeEnum.Aggregation,
			name: "_formerInstanceKeys",
		}
		const modelValue: ModelValue = {
			cardinality: CardinalityEnum.ZeroOrOne,
			encrypted: false,
			final: false,
			id: 0,
			name: "_kdfNonce",
			transferredAttributeId: null,
			type: ValueTypeEnum.Bytes,
		}
		when(typeModelResolver.resolveClientTypeReference(instance._type)).thenResolve({
			associations: { 12341: modelAssociation },
			values: { 98768: modelValue },
		})
		when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(instanceGroupId)).thenResolve(currentInstanceGroupKey)
		when(entityClient.loadRange(InstanceKeyTypeRef, anything(), GENERATED_MAX_ID, 1, true)).thenResolve([])
		deriveInstanceKeyMethod = instanceKeyFacade.deriveInstanceKey
		instanceKeyFacade.deriveInstanceKey = (groupKey: VersionedKey, _: KdfNonce) => {
			if (groupKey.version === currentInstanceGroupKey.version) {
				if (groupKey.version === 0) {
					return versionedDerivedInstanceKey
				} else if (groupKey.version === 1) {
					return currentDerivedInstanceKeyInVersion1
				} else {
					throw new Error("not implemented in test")
				}
			} else {
				return { version: groupKey.version, object: olderVersionDerivedInstanceKey }
			}
		}
	})
	o.afterEach(function () {
		instanceKeyFacade.deriveInstanceKey = deriveInstanceKeyMethod
	})

	o.spec("getCurrentInstanceKey", function () {
		o.test("success", async function () {
			const instanceKey = await instanceKeyFacade.getCurrentInstanceKey(instance)
			o.check(instanceKey).deepEquals(versionedDerivedInstanceKey)
			verify(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(assertNotNull(instance._ownerGroup)))
		})

		o.test("success - kdfNonce must be created", async function () {
			instance._kdfNonce = null
			when(entityClient.ensureKdfNonce(anything())).thenResolve(symmetricCipherUtils.generateKdfNonce())
			const instanceKey = await instanceKeyFacade.getCurrentInstanceKey(instance)
			o.check(instanceKey).deepEquals(versionedDerivedInstanceKey)
			verify(entityClient.ensureKdfNonce(anything()), { times: 1 })
		})
	})

	o.spec("getInstanceKey with version", function () {
		o.test("success", async function () {
			currentInstanceGroupKey.version = 1
			const version = 0
			const instanceKey = await instanceKeyFacade.getInstanceKey(instance, version)
			o.check(instanceKey).deepEquals({ version, object: olderVersionDerivedInstanceKey })
			verify(adminKeyLoaderFacade.getGroupKeyViaAdminEncGKey(assertNotNull(instance._ownerGroup), version))
		})
	})

	o.spec("prepareInstanceKeysForSharedInstance", function () {
		let instancePermissions: Permission[]
		let sessionKey: AesKey

		o.beforeEach(function () {
			instancePermissions = []
			instanceGroup = createTestEntity(GroupTypeRef, { groupKeyVersion: currentInstanceGroupKey.version.toString(), _id: idToElementId(instanceGroupId) })
			when(entityClient.load(GroupTypeRef, idToElementId(instanceGroupId))).thenResolve(instanceGroup)
			when(
				entityClient.loadAll(PermissionTypeRef, assertNotNull(instance._permissions), null, composeRestClientOptionsToGetAllPermissions(instance)),
			).thenResolve(instancePermissions)
			sessionKey = object()
			when(cryptoFacade.resolveSessionKey(instance)).thenResolve(sessionKey)
		})

		o.test("fails if owner group is missing", async function () {
			instance._ownerGroup = null
			const e = await assertThrows(ProgrammingError, async () => await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance))
			o.check(e.message).equals("owner group missing for instance.")
		})

		o.test("fails if permission is missing", async function () {
			instance._permissions = null
			const e = await assertThrows(ProgrammingError, async () => await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance))
			o.check(e.message).equals("permissions missing for instance.")
		})

		o.test("fails if type is not shared", async function () {
			const notSharedInstance = createTestEntity(GroupTypeRef)
			when(typeModelResolver.resolveClientTypeReference(notSharedInstance._type)).thenResolve({
				associations: {},
			})
			const e = await assertThrows(ProgrammingError, async () => await instanceKeyFacade.prepareInstanceKeysForSharedInstance(notSharedInstance))
			o.check(e.message).equals("instance is of type that is not shared.")
		})

		o.spec("symmetric group key", function () {
			o.spec("share internal", function () {
				o.test("success", async function () {
					let permissionOwnerGroup = createTestEntity(GroupTypeRef)
					const { currentPermissionOwnerGroupKey, symEncSessionKey, symEncInstanceKey } = prepareMocks(
						permissionOwnerGroup,
						versionedDerivedInstanceKey,
					)
					when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(stringifyId(permissionOwnerGroup._id))).thenResolve(
						currentPermissionOwnerGroupKey,
					)

					const instanceKeyInstanceData = await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance)
					checkInstanceKeyData(
						instanceKeyInstanceData,
						symEncSessionKey,
						symEncInstanceKey.key,
						symEncInstanceKey.encryptingKeyVersion,
						versionedDerivedInstanceKey.version,
					)
				})

				o.test("success former instance keys", async function () {
					const formerInstanceGroupKey: AesKey = object()
					const instanceGroupKey: VersionedKey = { object: object(), version: 1 }
					instanceGroup.groupKeyVersion = instanceGroupKey.version.toString()
					const formerInstanceKey: VersionedAes256Key = { object: object(), version: 0 }
					const instanceKey: VersionedAes256Key = { object: object(), version: instanceGroupKey.version }
					const successorEncInstanceKey: VersionedEncryptedKey = { key: object(), encryptingKeyVersion: instanceKey.version }
					when(cryptoWrapper.encryptKeyWithVersionedKey(instanceKey, anything())).thenReturn(successorEncInstanceKey)
					when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(instanceGroupId)).thenResolve(instanceGroupKey)
					when(adminKeyLoaderFacade.getGroupKeyViaAdminEncGKey(assertNotNull(instance._ownerGroup), 0)).thenResolve(formerInstanceGroupKey)
					deriveInstanceKeyMethod = instanceKeyFacade.deriveInstanceKey
					instanceKeyFacade.deriveInstanceKey = (groupKey: VersionedKey) => {
						if (groupKey.version === 1) {
							return instanceKey
						} else {
							return formerInstanceKey
						}
					}
					let permissionOwnerGroup = createTestEntity(GroupTypeRef)
					const { currentPermissionOwnerGroupKey, symEncSessionKey, symEncInstanceKey } = prepareMocks(permissionOwnerGroup, instanceKey)
					when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(stringifyId(permissionOwnerGroup._id))).thenResolve(
						currentPermissionOwnerGroupKey,
					)

					const instanceKeyInstanceData = await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance)

					const expectedFormerInstanceKeys = [
						createFormerInstanceKeyData({
							instanceKeyVersion: String(formerInstanceKey.version),
							symEncInstanceKey: successorEncInstanceKey.key,
							symKeyVersion: String(successorEncInstanceKey.encryptingKeyVersion),
						}),
					]
					checkInstanceKeyData(
						instanceKeyInstanceData,
						symEncSessionKey,
						symEncInstanceKey.key,
						symEncInstanceKey.encryptingKeyVersion,
						instanceKey.version,
						expectedFormerInstanceKeys,
					)

					instanceKeyFacade.deriveInstanceKey = deriveInstanceKeyMethod
				})

				o.test("success former instance keys are only created if not there yet", async function () {
					instanceGroup.groupKeyVersion = "1"
					const formerInstanceKeys = [
						createTestEntity(InstanceKeyTypeRef, {
							symEncInstanceKey: object(),
							symKeyVersion: instanceGroup.groupKeyVersion,
						}),
					]
					currentInstanceGroupKey = { object: object(), version: 1 }
					when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(assertNotNull(instance._ownerGroup))).thenResolve(currentInstanceGroupKey)
					const formerInstanceKeyList = (instance as GroupInfo)._formerInstanceKeys?.list
					when(entityClient.loadRange(InstanceKeyTypeRef, assertNotNull(formerInstanceKeyList), GENERATED_MAX_ID, 1, true)).thenResolve(
						formerInstanceKeys,
					)

					let permissionOwnerGroup = createTestEntity(GroupTypeRef)

					const { currentPermissionOwnerGroupKey } = prepareMocks(permissionOwnerGroup, currentDerivedInstanceKeyInVersion1)
					when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(stringifyId(permissionOwnerGroup._id))).thenResolve(
						currentPermissionOwnerGroupKey,
					)

					const instanceKeyInstanceData = await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance)

					o.check(instanceKeyInstanceData.formerInstanceKeys.length).equals(0)
				})
			})
		})

		o.spec("share external", function () {
			o.test("success external user group", async function () {
				let externalUserGroup = createTestEntity(GroupTypeRef)
				externalUserGroup.external = true
				externalUserGroup.type = GroupType.User
				when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(stringifyId(externalUserGroup._id))).thenReject(new Error("ERROR"))
				const { currentPermissionOwnerGroupKey, symEncSessionKey, symEncInstanceKey } = prepareMocks(externalUserGroup, versionedDerivedInstanceKey)
				when(keyLoaderFacade.getCurrentExternalUserGroupKey(stringifyId(externalUserGroup._id))).thenResolve(currentPermissionOwnerGroupKey)

				const instanceKeyInstanceData = await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance)
				checkInstanceKeyData(
					instanceKeyInstanceData,
					symEncSessionKey,
					symEncInstanceKey.key,
					symEncInstanceKey.encryptingKeyVersion,
					versionedDerivedInstanceKey.version,
				)
			})

			o.test("success external mail group", async function () {
				let externalMailGroup = createTestEntity(GroupTypeRef)
				externalMailGroup.external = true
				externalMailGroup.type = GroupType.Mail
				const adminId = "adminId"
				externalMailGroup.admin = adminId

				when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(stringifyId(externalMailGroup._id))).thenReject(new Error("ERROR"))
				const { currentPermissionOwnerGroupKey, symEncSessionKey, symEncInstanceKey } = prepareMocks(externalMailGroup, versionedDerivedInstanceKey)
				when(keyLoaderFacade.getCurrentExternalGroupKeys(stringifyId(externalMailGroup._id), adminId)).thenResolve({
					currentExternalUserGroupKey: object(),
					currentExternalMailGroupKey: currentPermissionOwnerGroupKey,
				})

				const instanceKeyInstanceData = await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance)
				checkInstanceKeyData(
					instanceKeyInstanceData,
					symEncSessionKey,
					symEncInstanceKey.key,
					symEncInstanceKey.encryptingKeyVersion,
					versionedDerivedInstanceKey.version,
				)
			})
		})

		function prepareMocks(permissionOwnerGroup: Group, instanceKey: VersionedAes256Key) {
			const permission = createTestEntity(PermissionTypeRef, { _id: [instancePermissionsId, stringifyId(permissionOwnerGroup._id)] })
			instancePermissions.push(permission)

			const currentPermissionOwnerGroupKey: VersionedKey = { object: object(), version: 3 }
			const symEncSessionKey: Uint8Array<ArrayBuffer> = object()
			const symEncInstanceKey: VersionedEncryptedKey = {
				key: object(),
				encryptingKeyVersion: currentPermissionOwnerGroupKey.version,
			}
			when(entityClient.load(GroupTypeRef, permissionOwnerGroup._id)).thenResolve(permissionOwnerGroup)
			when(cryptoWrapper.encryptKeyWithVersionedKey(currentPermissionOwnerGroupKey, instanceKey.object)).thenReturn(symEncInstanceKey)
			when(cryptoWrapper.encryptKey(currentPermissionOwnerGroupKey.object, sessionKey)).thenReturn(symEncSessionKey)
			return { currentPermissionOwnerGroupKey, symEncSessionKey, symEncInstanceKey }
		}

		o.spec("asymmetricEncryption", function () {
			const bucketEncInstanceKey: Uint8Array<ArrayBuffer> = object()
			const pubEncRecipientKeyData: PubEncKeyData = object()
			const permissionOwnerGroupId = "permissionOwnerGroupId"

			o.beforeEach(function () {
				instance = createTestEntity(GroupInfoTypeRef, {
					_kdfNonce: symmetricCipherUtils.generateKdfNonce(),
					_ownerGroup: instanceGroupId,
					_permissions: instancePermissionsId,
				})

				const permission = createTestEntity(PermissionTypeRef, {
					_id: [instancePermissionsId, permissionOwnerGroupId],
					_ownerGroup: permissionOwnerGroupId,
				})
				const fakePermissionOwnerGroup = { external: false } // hack as normally the instance type would be different and this code path not reachable. so we use this to break out
				when(entityClient.load(GroupTypeRef, idToElementId(permissionOwnerGroupId))).thenResolve(fakePermissionOwnerGroup)
				instancePermissions.push(permission)

				when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(permissionOwnerGroupId)).thenReject(new Error("should not be called"))
				when(cryptoWrapper.encryptKey(anything(), versionedDerivedInstanceKey.object)).thenReturn(bucketEncInstanceKey)
				when(
					cryptoFacade.encryptBucketKeyForInternalRecipient(
						assertNotNull(instance._ownerGroup),
						anything(),
						{ identifier: permissionOwnerGroupId, identifierType: PublicKeyIdentifierType.GROUP_ID },
						[],
						[],
					),
				).thenResolve(new RecipientKeyData(pubEncRecipientKeyData, null))
			})
			o.test("accountingInfo success", async function () {
				const instanceKeyInstanceData = await instanceKeyFacade.prepareInstanceKeysForSharedInstance(instance)
				checkInstanceKeyData(instanceKeyInstanceData, null, bucketEncInstanceKey, null, versionedDerivedInstanceKey.version, [], pubEncRecipientKeyData)
				const recipientIdentifier: PublicKeyIdentifier = { identifier: permissionOwnerGroupId, identifierType: PublicKeyIdentifierType.GROUP_ID }
				verify(cryptoFacade.encryptBucketKeyForInternalRecipient(instanceGroupId, anything(), recipientIdentifier, [], []), { times: 1 }) // make sure we really used the asymmetric code path
			})
		})
	})

	function checkInstanceKeyData(
		instanceKeyInstanceData: InstanceKeyInstanceData,
		expectedSymEncSessionKey: Nullable<Uint8Array<ArrayBuffer>>,
		expectedSymEncInstanceKey: Uint8Array<ArrayBuffer>,
		expectedSymKeyVersion: Nullable<KeyVersion>,
		expectedInstanceKeyVersion: KeyVersion,
		expectedFormerInstanceKeys: FormerInstanceKeyData[] = [],
		expectedPubEncKeyData: Nullable<PubEncKeyData> = null,
	) {
		const sharedInstanceReferenceData = instanceKeyInstanceData.sharedInstanceReferenceData
		o.check(sharedInstanceReferenceData.instanceElementId).equals(instance._id[1])
		o.check(sharedInstanceReferenceData.instanceListId).equals(instance._id[0])
		o.check(instanceKeyInstanceData.formerInstanceKeys.length).equals(expectedFormerInstanceKeys.length)
		o.check(instanceKeyInstanceData.formerInstanceKeys).deepEquals(expectedFormerInstanceKeys)
		o.check(sharedInstanceReferenceData.typeInfo.application).equals(instance._type.app)
		o.check(sharedInstanceReferenceData.typeInfo.typeId).equals(instance._type.typeId.toString())
		const permissionDataList = instanceKeyInstanceData.permissionData
		o.check(permissionDataList.length).equals(1)
		const permissionData = permissionDataList[0]
		o.check(permissionData.symEncSessionKey).deepEquals(expectedSymEncSessionKey)
		o.check(permissionData.symEncInstanceKey).deepEquals(expectedSymEncInstanceKey)
		o.check(permissionData.symKeyVersion).equals(expectedSymKeyVersion != null ? expectedSymKeyVersion.toString() : null)
		o.check(permissionData.instanceKeyVersion).equals(expectedInstanceKeyVersion.toString())
		o.check(permissionData.pubEncKeyData).deepEquals(expectedPubEncKeyData)
	}
})
o.spec("InstanceKeySharingRolloutAction", function () {
	o("Execute instance key sharing", async function () {
		const instanceKeyFacadeMock: InstanceKeyFacade = object()
		const userFacadeMock: UserFacade = object()
		const user: User = object()
		when(userFacadeMock.getUser()).thenReturn(user)

		const rolloutAction = new InstanceKeySharingRolloutAction(Singletons.envProvider, instanceKeyFacadeMock, userFacadeMock, SessionType.Persistent)
		await rolloutAction.execute()
		verify(instanceKeyFacadeMock.loadAndProcessPendingInstanceKeySharing(user), { times: 1 })
	})
})
