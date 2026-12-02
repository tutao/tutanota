import o, { assertThrows, mockAttribute, spy } from "@tutao/otest"
import {
	KeyRotationFacade,
	KeyRotationRolloutAction,
	MultiAdminGroupKeyAdminActionPath,
	PendingKeyRotation,
} from "../../../../../src/platform-kit/base/base-crypto/KeyRotationFacade.js"
import { EntityClient } from "../../../../../src/platform-kit/network/EntityClient.js"
import { instance, matchers, object, verify, when } from "testdouble"
import { createTestEntity } from "../../../TestUtils.js"
import {
	Aes256Key,
	AesKey,
	bitArrayToUint8Array,
	createAuthVerifier,
	cryptoUtils,
	Ed25519PrivateKey,
	KyberPrivateKey,
	MacTag,
	PQKeyPairs,
	PQPublicKeys,
	PublicKeyIdentifierType,
	random,
	RsaPublicKey,
	SymmetricCipherUtils,
	Versioned,
	VersionedAes256Key,
	VersionedEncryptedKey,
	VersionedKey,
} from "../../../../../src/platform-kit/crypto"
import { KeyLoaderFacade, toEncryptedKeyPairs } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
import type { PQFacade } from "../../../../../src/platform-kit/base/base-crypto/PQFacade.js"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest.js"
import {
	AdminSymKeyAuthenticationParams,
	brandKeyMac,
	KeyAuthenticationFacade,
	PubDistKeyAuthenticationParams,
	SystemMapKind,
} from "../../../../../src/platform-kit/network/KeyAuthenticationFacade"
import {
	CryptoProtocolVersion,
	EncryptionKeyVerificationState,
	GroupKeyRotationType,
	RolloutType,
	SessionType,
	ShareCapability,
	TutanotaError,
} from "../../../../../src/platform-kit/app-env"

import { CryptoFacade, RecipientKeyData } from "../../../../../src/platform-kit/base/base-crypto/CryptoFacade.js"
import { assertNotNull, concat, findAllAndRemove, lazyAsync, lazyMemoized } from "../../../../../src/platform-kit/utils"
import { RecoverCodeFacade } from "../../../../../src/platform-kit/base/facades/lazy/RecoverCodeFacade.js"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade.js"
import { ShareFacade } from "../../../../../src/platform-kit/base/facades/lazy/ShareFacade.js"
import { GroupManagementFacade } from "../../../../../src/platform-kit/base/facades/lazy/GroupManagementFacade.js"
import { RecipientsNotFoundError } from "../../../../../src/platform-kit/network/error/RecipientsNotFoundError.js"
import * as restError from "../../../../../src/platform-kit/rest-client/error"
import { AsymmetricCryptoFacade, PubEncSymKey } from "../../../../../src/platform-kit/base/base-crypto/AsymmetricCryptoFacade.js"
import { CryptoError } from "../../../../../src/platform-kit/crypto/error"
import PublicEncryptionKeyProvider from "../../../../../src/platform-kit/base/base-crypto/PublicEncryptionKeyProvider.js"
import { PublicKeySignatureFacade } from "../../../../../src/platform-kit/base/base-crypto/PublicKeySignatureFacade"
import { AdminKeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/AdminKeyLoaderFacade"
import { VerifiedPublicEncryptionKey } from "../../../../../src/platform-kit/base/facades/lazy/KeyVerificationFacade"
import { KeyVerificationMismatchError } from "../../../../../src/platform-kit/network/error/KeyVerificationMismatchError"
import { GroupInvitationPostData } from "@tutao/entities/tutanota"
import {
	AdminGroupKeyRotationGetOutTypeRef,
	AdminGroupKeyRotationPostIn,
	AdminGroupKeyRotationPutIn,
	AdminGroupKeyRotationService_GET,
	AdminGroupKeyRotationService_POST,
	AdminGroupKeyRotationService_PUT,
	createKeyPair,
	createPubEncKeyData,
	Customer,
	CustomerTypeRef,
	Group,
	GroupInfo,
	GroupInfoTypeRef,
	GroupKeyRotationData,
	GroupKeyRotationPostIn,
	GroupKeyRotationService_POST,
	GroupKeyUpdatesRefTypeRef,
	GroupMembershipTypeRef,
	GroupMemberTypeRef,
	GroupTypeRef,
	IdentityKeyPairTypeRef,
	KeyMac,
	KeyMacTypeRef,
	KeyPair,
	KeyPairTypeRef,
	KeyRotation,
	KeyRotationsRefTypeRef,
	KeyRotationTypeRef,
	PubDistributionKeyTypeRef,
	PubEncKeyDataTypeRef,
	PublicKeySignatureTypeRef,
	RecoverCodeData,
	SentGroupInvitationTypeRef,
	User,
	UserAuthenticationTypeRef,
	UserGroupKeyRotationData,
	UserGroupKeyRotationService_POST,
	UserGroupRoot,
	UserGroupRootTypeRef,
	UserTypeRef,
} from "@tutao/entities/sys"
import { PublicKeySignatureType } from "../../../../../src/platform-kit/base/base-crypto/Constants.js"
import { ServiceExecutor } from "../../../../../src/platform-kit/network/ServiceExecutor"
import { AccountType, GroupType } from "../../../../../src/entities/sys/Utils"
import { CryptoWrapper } from "../../../../../src/platform-kit/crypto/instance-pipeline-crypto/CryptoWrapper"
import { EncryptedPqKeyPairs } from "../../../../../src/platform-kit/crypto/encryption/EncryptedKeyPairs"
import { _aes128RandomKey } from "../../../crypto/AesTest"
import { elementIdToId, idToElementId } from "../../../../../src/platform-kit/meta"
import { InstanceKeyFacade } from "../../../../../src/platform-kit/base/base-crypto/InstanceKeyFacade"
import { CacheManager } from "../../../../../src/platform-kit/base/base-crypto/persistence/CacheManager"
import { Singletons } from "../../../../../src/platform-kit/singletons/singleton"

const { anything } = matchers

const PW_KEY: Aes256Key = new Aes256Key(new Array(8).fill(0))

const CURRENT_USER_GROUP_KEY: VersionedKey = {
	object: new Aes256Key(new Array(8).fill(1)),
	version: 0,
}

const CURRENT_ADMIN_GROUP_KEY: VersionedKey = {
	object: new Aes256Key(new Array(8).fill(2)),
	version: 0,
}

const NEW_USER_GROUP_KEY: VersionedAes256Key = {
	object: new Aes256Key(new Array(8).fill(3)),
	version: 1,
}
const NEW_ADMIN_GROUP_KEY: VersionedAes256Key = {
	object: new Aes256Key(new Array(8).fill(4)),
	version: 1,
}

const RECOVER_CODE: Aes256Key = new Aes256Key(new Array(8).fill(5))
const RECOVER_CODE_VERIFIER = new Uint8Array([9])
const AUTH_VERIFIER = createAuthVerifier(PW_KEY)
const DISTRIBUTION_KEY = new Aes256Key(new Array(8).fill(6))

const CURRENT_USER_AREA_GROUP_KEY: VersionedKey = {
	object: new Aes256Key(new Array(8).fill(7)),
	version: 0,
}

const NEW_GROUP_KEY: VersionedAes256Key = {
	object: new Aes256Key(new Array(8).fill(8)),
	version: 1,
}
const MEMBER1_BUCKET_KEY: Aes256Key = new Aes256Key(new Array(8).fill(9))
const MEMBER1_SESSION_KEY: Aes256Key = new Aes256Key(new Array(8).fill(10))

const OTHER_MEMBER_USER_GROUP_KEY: VersionedKey = {
	object: new Aes256Key(new Array(8).fill(11)),
	version: 0,
}

const MEMBER1_SESSION_KEY_ENC_NEW_USER_AREA_GROUP_KEY = new Uint8Array(MEMBER1_SESSION_KEY.bits.concat(NEW_GROUP_KEY.object.bits))
const MEMBER1_BUCKET_KEY_ENC_MEMBER1_SESSION_KEY = new Uint8Array(MEMBER1_BUCKET_KEY.bits.concat(MEMBER1_SESSION_KEY.bits))
const DISTRIBUTION_KEY_ENC_NEW_USER_GROUP_KEY = new Uint8Array(DISTRIBUTION_KEY.bits.concat(NEW_USER_GROUP_KEY.object.bits))
const CURRENT_ADMIN_GROUP_ENC_CURRENT_USER_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(CURRENT_ADMIN_GROUP_KEY.object.bits.concat(CURRENT_USER_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0,
}
const CURRENT_ADMIN_GROUP_ENC_CURRENT_ADMIN_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(CURRENT_ADMIN_GROUP_KEY.object.bits.concat(CURRENT_ADMIN_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0,
}
const PW_ENC_CURRENT_USER_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(PW_KEY.bits.concat(CURRENT_USER_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0, // dummy
}
const NEW_ADMIN_GROUP_ENC_NEW_USER_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(NEW_ADMIN_GROUP_KEY.object.bits.concat(NEW_USER_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 1,
}

const PUB_ADMIN_ENC_NEW_USER_GROUP_KEY: Uint8Array<ArrayBuffer> = new Uint8Array([123])

const NEW_ADMIN_GROUP_ENC_NEW_ADMIN_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(NEW_ADMIN_GROUP_KEY.object.bits.concat(NEW_ADMIN_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 1,
}
const NEW_USER_GROUP_ENC_NEW_ADMIN_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(NEW_USER_GROUP_KEY.object.bits.concat(NEW_ADMIN_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 1,
}
const NEW_ADMIN_GROUP_ENC_CURRENT_ADMIN_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(NEW_ADMIN_GROUP_KEY.object.bits.concat(CURRENT_ADMIN_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 1,
}

const NEW_USER_GROUP_ENC_CURRENT_USER_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(NEW_USER_GROUP_KEY.object.bits.concat(CURRENT_USER_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 1,
}
const PW_ENC_NEW_USER_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(PW_KEY.bits.concat(NEW_USER_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0, // dummy
}
const NEW_USER_GROUP_ENC_RECOVER_CODE_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(NEW_USER_GROUP_KEY.object.bits.concat(RECOVER_CODE.bits)),
	encryptingKeyVersion: 1,
}
const RECOVER_CODE_ENC_NEW_USER_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(RECOVER_CODE.bits.concat(NEW_USER_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0, // dummy
}

const NEW_USER_AREA_GROUP_ENC_CURRENT_USER_AREA_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(NEW_GROUP_KEY.object.bits.concat(CURRENT_USER_AREA_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 1,
}

const CURRENT_ADMIN_GROUP_ENC_NEW_USER_AREA_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(CURRENT_ADMIN_GROUP_KEY.object.bits.concat(NEW_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0,
}

const CURRENT_USER_GROUP_ENC_NEW_USER_AREA_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(CURRENT_USER_GROUP_KEY.object.bits.concat(NEW_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0,
}

const OTHER_USER_GROUP_ENC_NEW_SHARED_GROUP_KEY: VersionedEncryptedKey = {
	key: new Uint8Array(OTHER_MEMBER_USER_GROUP_KEY.object.bits.concat(NEW_GROUP_KEY.object.bits)),
	encryptingKeyVersion: 0,
}

const NEW_USER_GROUP_KEY_TAG = new Uint8Array([124]) as MacTag

const userId = "userId"
const userGroupId = "userGroupId"
const adminGroupId = "adminGroupId"
const someGroupId = "someGroup"
const usersCustomerGroupId = "usersCustomerGroupId"
const groupInfoElementId = "groupInfo"
const recoverCodeId = "recoverCodeId"
const keyRotationsListId = "keyRotationsListId"
const invitationsListId = "invitationsListId"
const groupKeyUpdatesListId = "groupKeyUpdatesListId"
let keyVersionAfterRotation = "1"

function prepareRecoverData(recoverCodeFacade: RecoverCodeFacade) {
	const recoverData = {
		hexCode: "hexCode",
		recoverCodeEncUserGroupKey: NEW_USER_GROUP_ENC_RECOVER_CODE_KEY.key,
		userKeyVersion: NEW_USER_GROUP_ENC_RECOVER_CODE_KEY.encryptingKeyVersion,
		userEncRecoverCode: RECOVER_CODE_ENC_NEW_USER_GROUP_KEY.key,
		recoveryCodeVerifier: RECOVER_CODE_VERIFIER,
	}
	when(recoverCodeFacade.getRawRecoverCode(PW_KEY)).thenResolve(RECOVER_CODE)
	when(recoverCodeFacade.encryptRecoveryCode(RECOVER_CODE, NEW_USER_GROUP_KEY)).thenReturn(recoverData)
}

function verifyRecoverCodeData(userGroupKeyData: UserGroupKeyRotationData) {
	const recoverCodeData: RecoverCodeData = assertNotNull(userGroupKeyData.recoverCodeData)
	o(recoverCodeData.recoveryCodeVerifier).deepEquals(RECOVER_CODE_VERIFIER)
	o(recoverCodeData.userKeyVersion).equals(String(NEW_USER_GROUP_ENC_RECOVER_CODE_KEY.encryptingKeyVersion))
	o(recoverCodeData.userEncRecoveryCode).deepEquals(RECOVER_CODE_ENC_NEW_USER_GROUP_KEY.key)
	o(recoverCodeData.recoveryCodeEncUserGroupKey).deepEquals(NEW_USER_GROUP_ENC_RECOVER_CODE_KEY.key)
}

function prepareUserKeyRotation(
	mocks: {
		serviceExecutor: IServiceExecutor
		cryptoWrapper: CryptoWrapper
		entityClient: EntityClient
		asymmetricCryptoFacade: AsymmetricCryptoFacade
		keyAuthenticationFacade: KeyAuthenticationFacade
		publicEncryptionKeyProvider: PublicEncryptionKeyProvider
	},
	keyRotationFacade: KeyRotationFacade,
	userGroup: Group,
): {
	adminPubKyberKeyBytes: Uint8Array<ArrayBuffer>
	adminPubEccKeyBytes: Uint8Array<ArrayBuffer>
	adminPublicKey: Versioned<PQPublicKeys>
	pendingKeyRotations: PendingKeyRotation
} {
	const newAdminPubKeyTag = object<MacTag>()

	const adminPubEccKeyBytes = new Uint8Array([0, 9, 9])
	const adminPubKyberKeyBytes = new Uint8Array([8, 8, 8])

	const pendingKeyRotations = {
		adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
			_id: [keyRotationsListId, userGroupId],
			targetKeyVersion: String(cryptoUtils.parseKeyVersion(userGroup.groupKeyVersion) + 1),
			groupKeyRotationType: GroupKeyRotationType.User,
			distEncAdminGroupSymKey: null,
			adminPubKeyMac: createTestEntity(KeyMacTypeRef, {
				tag: newAdminPubKeyTag,
				taggedKeyVersion: "1",
				taggingGroup: "userGroup",
				taggingKeyVersion: "0",
			}),
		}),
		teamOrCustomerGroupKeyRotations: [],
		userAreaGroupsKeyRotations: [],
	}

	when(
		mocks.keyAuthenticationFacade.computeTag(
			matchers.argThat((params) => {
				return params.tagType === SystemMapKind.NEW_ADMIN_PUB_KEY_TAG
			}),
		),
	).thenReturn(newAdminPubKeyTag)

	when(
		mocks.keyAuthenticationFacade.computeTag(
			matchers.argThat((params) => {
				return params.tagType === SystemMapKind.USER_GROUP_KEY_TAG
			}),
		),
	).thenReturn(NEW_USER_GROUP_KEY_TAG)

	// public key service request to get the admin keys

	const newUserGroupKeyTag = object<Uint8Array<ArrayBuffer>>()
	when(mocks.cryptoWrapper.hmacSha256(anything(), newUserGroupKeyTag)).thenReturn(NEW_USER_GROUP_KEY_TAG)

	const adminPublicKey: Versioned<PQPublicKeys> = {
		version: 1, // admin is rotated
		object: new PQPublicKeys(adminPubEccKeyBytes, { raw: adminPubKyberKeyBytes }),
	}
	const loadedAdminPublicKey: VerifiedPublicEncryptionKey = {
		publicEncryptionKey: adminPublicKey,
		verificationState: EncryptionKeyVerificationState.NO_ENTRY,
	}

	when(mocks.publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey(matchers.anything())).thenResolve(loadedAdminPublicKey)
	const customer = createTestEntity(CustomerTypeRef, { adminGroup: "adminGroupId" })

	when(mocks.entityClient.load(CustomerTypeRef, matchers.anything())).thenResolve(customer)
	when(mocks.asymmetricCryptoFacade.tutaCryptEncryptSymKey(matchers.anything(), matchers.anything(), matchers.anything())).thenResolve({
		pubEncSymKeyBytes: PUB_ADMIN_ENC_NEW_USER_GROUP_KEY,
		cryptoProtocolVersion: CryptoProtocolVersion.TUTA_CRYPT,
		senderKeyVersion: 1,
		recipientKeyVersion: 1,
	})

	return { adminPubKyberKeyBytes, adminPubEccKeyBytes, adminPublicKey, pendingKeyRotations }
}

function prepareMultiAdminUserKeyRotation(
	mocks: {
		serviceExecutor: IServiceExecutor
		cryptoWrapper: CryptoWrapper
		entityClient: EntityClient
		asymmetricCryptoFacade: AsymmetricCryptoFacade
		keyLoaderFacade: KeyLoaderFacade
	},
	keyRotationFacade: KeyRotationFacade,
	userGroup: Group,
) {
	const pubEncNewAdminGroupKey = new Uint8Array([9, 9, 9, 9])

	const userEncNewAdminGroupKeyHash = object<Uint8Array<ArrayBuffer>>()

	const userEncAdminSymKeyHash = createTestEntity(KeyMacTypeRef, {
		tag: userEncNewAdminGroupKeyHash,
		taggedKeyVersion: String(NEW_ADMIN_GROUP_KEY.version),
		taggingGroup: userGroupId,
		taggingKeyVersion: String(CURRENT_USER_GROUP_KEY.version),
	})
	const distEncAdminGroupSymKey = createPubEncKeyData({
		recipientIdentifierType: PublicKeyIdentifierType.KEY_ROTATION_ID,
		recipientIdentifier: userGroupId,
		recipientKeyVersion: "0",
		protocolVersion: CryptoProtocolVersion.TUTA_CRYPT,
		pubEncSymKey: pubEncNewAdminGroupKey,
		senderIdentifier: elementIdToId(userGroup._id),
		senderIdentifierType: PublicKeyIdentifierType.GROUP_ID,
		senderKeyVersion: "1",
		symKeyMac: userEncAdminSymKeyHash,
	})

	const encryptedAdminDistKeyPair = createKeyPair({
		pubEccKey: object(),
		symEncPrivEccKey: object(),
		pubKyberKey: object(),
		symEncPrivKyberKey: object(),
		pubRsaKey: null,
		symEncPrivRsaKey: null,
		signature: null,
	})
	const adminDistPqKeyPair = object<PQKeyPairs>()
	const adminGroupDistributionKeyPairKey = object<Aes256Key>()

	const userGroupKeyRotation = createTestEntity(KeyRotationTypeRef, {
		_id: [keyRotationsListId, userGroupId],
		targetKeyVersion: String(cryptoUtils.parseKeyVersion(userGroup.groupKeyVersion) + 1),
		groupKeyRotationType: GroupKeyRotationType.User,
		distEncAdminGroupSymKey,
		adminDistKeyPair: encryptedAdminDistKeyPair,
		adminPubKeyMac: null,
	})
	const pendingKeyRotations = {
		adminOrUserGroupKeyRotation: userGroupKeyRotation,
		teamOrCustomerGroupKeyRotations: [],
		userAreaGroupsKeyRotations: [],
	}

	when(mocks.keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)).thenResolve(CURRENT_ADMIN_GROUP_KEY)

	when(mocks.cryptoWrapper.decryptKeyPair(adminGroupDistributionKeyPairKey, toEncryptedKeyPairs(encryptedAdminDistKeyPair))).thenReturn(adminDistPqKeyPair)
	when(mocks.asymmetricCryptoFacade.decryptSymKeyWithKeyPairAndAuthenticate(adminDistPqKeyPair, distEncAdminGroupSymKey, anything())).thenResolve({
		decryptedAesKey: NEW_ADMIN_GROUP_KEY.object,
	})

	const newAdminGroupHashData = concat(Uint8Array.from([0, NEW_ADMIN_GROUP_KEY.version]), Uint8Array.from(NEW_ADMIN_GROUP_KEY.object.bits))
	const newAdminGroupSymKeyHash = object<Uint8Array<ArrayBuffer>>()
	when(mocks.cryptoWrapper.sha256Hash(newAdminGroupHashData)).thenReturn(newAdminGroupSymKeyHash)
	// public key service request to get the admin keys

	const targetUserGroupKeyAuthKey = object<Aes256Key>()

	when(mocks.cryptoWrapper.deriveKeyWithHkdf(matchers.anything())).thenReturn(adminGroupDistributionKeyPairKey, targetUserGroupKeyAuthKey)

	when(mocks.cryptoWrapper.aesDecrypt(targetUserGroupKeyAuthKey, userEncAdminSymKeyHash.tag)).thenReturn(newAdminGroupSymKeyHash)

	when(mocks.cryptoWrapper.encryptKeyWithVersionedKey(NEW_ADMIN_GROUP_KEY, NEW_USER_GROUP_KEY.object)).thenReturn(NEW_ADMIN_GROUP_ENC_NEW_USER_GROUP_KEY)
	when(mocks.cryptoWrapper.encryptKeyWithVersionedKey(NEW_USER_GROUP_KEY, NEW_ADMIN_GROUP_KEY.object)).thenReturn(NEW_USER_GROUP_ENC_NEW_ADMIN_GROUP_KEY)

	return pendingKeyRotations
}

o.spec("KeyRotationFacade", function () {
	let entityClient: EntityClient
	let keyRotationFacade: KeyRotationFacade
	let keyLoaderFacadeMock: KeyLoaderFacade
	let pqFacadeMock: PQFacade
	let serviceExecutorMock: IServiceExecutor
	let userFacade: UserFacade
	let recoverCodeFacade: RecoverCodeFacade
	let cryptoFacade: CryptoFacade
	let shareFacade: ShareFacade
	let groupManagementFacade: GroupManagementFacade
	let asymmetricCryptoFacade: AsymmetricCryptoFacade
	let keyAuthenticationFacade: KeyAuthenticationFacade
	let publicEncryptionKeyProvider: PublicEncryptionKeyProvider
	let publicKeySignatureFacade: PublicKeySignatureFacade
	let adminKeyLoader: AdminKeyLoaderFacade
	let instanceKeyFacade: InstanceKeyFacade
	let cacheManager: CacheManager

	let user: User
	let cryptoWrapperMock: CryptoWrapper
	let userEncAdminKey: Uint8Array<ArrayBuffer>
	const groupId = someGroupId
	let group: Group
	let groupInfo: GroupInfo
	let groupKeyVersion0: AesKey
	let customer: Customer

	o.beforeEach(async () => {
		entityClient = instance(EntityClient)
		keyLoaderFacadeMock = object()
		pqFacadeMock = object()
		serviceExecutorMock = instance(ServiceExecutor)
		cryptoWrapperMock = object()
		userEncAdminKey = object()
		recoverCodeFacade = object()
		const recoverCodeFacadeAsync: lazyAsync<RecoverCodeFacade> = lazyMemoized(async () => recoverCodeFacade)
		userFacade = object()
		cryptoFacade = object()
		shareFacade = object()
		groupManagementFacade = object()
		asymmetricCryptoFacade = object()
		keyAuthenticationFacade = object()
		publicEncryptionKeyProvider = object()
		groupKeyVersion0 = new Aes256Key(new Array(8).fill(12))
		publicKeySignatureFacade = object()
		adminKeyLoader = object()
		instanceKeyFacade = object()
		cacheManager = object()
		keyRotationFacade = new KeyRotationFacade(
			entityClient,
			keyLoaderFacadeMock,
			pqFacadeMock,
			serviceExecutorMock,
			cryptoWrapperMock,
			recoverCodeFacadeAsync,
			userFacade,
			cryptoFacade,
			async () => shareFacade,
			async () => groupManagementFacade,
			asymmetricCryptoFacade,
			keyAuthenticationFacade,
			publicEncryptionKeyProvider,
			publicKeySignatureFacade,
			adminKeyLoader,
			instanceKeyFacade,
			async () => cacheManager,
		)
		user = await makeUser(userId, { key: userEncAdminKey, encryptingKeyVersion: 0 })
		const customerId = "customerId"
		customer = createTestEntity(CustomerTypeRef, {
			_id: idToElementId(customerId),
			userGroups: "userGroupsList",
		})
		const groupData = makeGroupWithMembership(groupId, user)
		group = groupData.group
		groupInfo = groupData.groupInfo

		when(userFacade.getUser()).thenReturn(user)
		when(userFacade.getUserGroupId()).thenReturn(userGroupId)
		when(entityClient.load(GroupTypeRef, idToElementId(groupId))).thenResolve(group)
		when(keyLoaderFacadeMock.getCurrentSymGroupKey(groupId)).thenResolve({ version: 0, object: groupKeyVersion0 })
		when(entityClient.load(UserGroupRootTypeRef, anything())).thenResolve(
			await makeUserGroupRoot(keyRotationsListId, invitationsListId, groupKeyUpdatesListId),
		)
		when(keyLoaderFacadeMock.getCurrentSymUserGroupKey()).thenReturn(CURRENT_USER_GROUP_KEY)
		when(keyLoaderFacadeMock.getCurrentSymGroupKey(adminGroupId)).thenResolve(CURRENT_ADMIN_GROUP_KEY)
		when(keyLoaderFacadeMock.getCurrentSymGroupKey(groupId)).thenResolve(CURRENT_USER_AREA_GROUP_KEY)
		when(entityClient.load(CustomerTypeRef, idToElementId(customerId))).thenResolve(customer)
		when(entityClient.loadAll(GroupInfoTypeRef, customer.userGroups)).thenResolve([])
	})

	o.spec("loadPendingKeyRotations", function () {
		o("When a key rotation for a user area group exists on the server, the pending key rotation is saved in the facade.", async function () {
			when(entityClient.loadAll(KeyRotationTypeRef, anything())).thenResolve(makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId))

			const pendingKeyRotations = await keyRotationFacade.loadPendingKeyRotations(user)

			o(pendingKeyRotations.userAreaGroupsKeyRotations.length).equals(1)
			o(pendingKeyRotations.adminOrUserGroupKeyRotation).equals(null)
		})

		o.spec("When a key rotation for a group that is not yet supported exists on the server, nothing is saved in the facade", function () {
			o("Team", async function () {
				when(entityClient.loadAll(KeyRotationTypeRef, anything())).thenResolve(makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Team, groupId))

				const pendingKeyRotations = await keyRotationFacade.loadPendingKeyRotations(user)

				o(pendingKeyRotations.userAreaGroupsKeyRotations.length).equals(0)
				o(pendingKeyRotations.adminOrUserGroupKeyRotation).equals(null)
			})

			o("Customer", async function () {
				when(entityClient.loadAll(KeyRotationTypeRef, anything())).thenResolve(
					makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Customer, groupId),
				)

				const pendingKeyRotations = await keyRotationFacade.loadPendingKeyRotations(user)

				o(pendingKeyRotations.userAreaGroupsKeyRotations.length).equals(0)
				o(pendingKeyRotations.adminOrUserGroupKeyRotation).equals(null)
			})
		})
	})

	o.spec("processPendingKeyRotation", function () {
		o.spec("User area group key rotation", function () {
			o("Rotated group does not have a key pair", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
				}

				const { userEncNewGroupKey, newGroupKeyEncPreviousGroupKey } = prepareKeyMocks(cryptoWrapperMock)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]
				o(update.keyPair).equals(null)
				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				o(update.adminGroupEncGroupKey).deepEquals(null)
				o(update.adminGroupKeyVersion).equals(null)
				o(update.groupEncPreviousGroupKey).deepEquals(newGroupKeyEncPreviousGroupKey.key)
				o(update.groupMembershipUpdateData.length).equals(1)
				o(update.groupMembershipUpdateData[0].userId).equals(userId)
				o(update.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(userEncNewGroupKey.key)
				o(update.groupMembershipUpdateData[0].userKeyVersion).equals("0")
			})
			o("Rotated group does not have adminEncKey", async function () {
				group.adminGroupEncGKey = null
				when(adminKeyLoader.hasAdminEncGKey(group)).thenReturn(false)
				group.adminGroupKeyVersion = null
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
				}

				const { userEncNewGroupKey, newGroupKeyEncPreviousGroupKey } = prepareKeyMocks(cryptoWrapperMock)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]
				o(update.keyPair).equals(null)
				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				o(update.adminGroupEncGroupKey).equals(null)
				o(update.adminGroupKeyVersion).equals(null)
				o(update.groupEncPreviousGroupKey).deepEquals(newGroupKeyEncPreviousGroupKey.key)
				o(update.groupMembershipUpdateData.length).equals(1)
				o(update.groupMembershipUpdateData[0].userId).equals(userId)
				o(update.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(userEncNewGroupKey.key)
				o(update.groupMembershipUpdateData[0].userKeyVersion).equals("0")
			})

			o("Rotated group has key pair and adminEncGroupKey", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
				}

				group.currentKeys = createTestEntity(KeyPairTypeRef)

				const { userEncNewGroupKey, newGroupKeyEncPreviousGroupKey, newKey } = prepareKeyMocks(cryptoWrapperMock)
				const generated = mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, newKey.object)
				const generatedKeyPair = generated.get(newKey.object)!

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]

				const sentKeyPairs = createKeyPair({
					pubEccKey: generatedKeyPair.encodedx25519PublicKey,
					symEncPrivEccKey: generatedKeyPair.encryptedEccPrivKey,
					pubKyberKey: generatedKeyPair.encodedKyberPublicKey,
					symEncPrivKyberKey: generatedKeyPair.encryptedKyberPrivKey,
					pubRsaKey: null,
					symEncPrivRsaKey: null,
					signature: null,
				})
				o(update.keyPair).deepEquals(sentKeyPairs)
				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				o(update.adminGroupEncGroupKey).deepEquals(null)
				o(update.adminGroupKeyVersion).equals(null)
				o(update.groupEncPreviousGroupKey).deepEquals(newGroupKeyEncPreviousGroupKey.key)
				o(update.groupMembershipUpdateData.length).equals(1)
				o(update.groupMembershipUpdateData[0].userId).equals(userId)
				o(update.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(userEncNewGroupKey.key)
				o(update.groupMembershipUpdateData[0].userKeyVersion).equals("0")

				const groupIds = await keyRotationFacade.getGroupIdsThatPerformedKeyRotations()
				o(groupIds).deepEquals([groupId])
			})

			o.spec("Rotated group is a shared group", function () {
				o("Rotated group has pending invitations", async function () {
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: null,
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
					}

					prepareKeyMocks(cryptoWrapperMock)

					const invitationId: IdTuple = [invitationsListId, "invitationElementId"]
					const inviteeMailAddress = "inviteeMailAddress"
					const capability = ShareCapability.Invite
					when(entityClient.loadAll(SentGroupInvitationTypeRef, group.invitations)).thenResolve([
						createTestEntity(SentGroupInvitationTypeRef, {
							receivedInvitation: invitationId,
							inviteeMailAddress: inviteeMailAddress,
							capability: capability,
						}),
					])

					const groupInvitationPostDataMock = object<GroupInvitationPostData>()
					when(shareFacade.prepareGroupInvitation(anything(), groupInfo, [inviteeMailAddress], capability)).thenResolve(groupInvitationPostDataMock)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

					const captor = matchers.captor()
					verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
					verify(shareFacade.sendGroupInvitationRequest(groupInvitationPostDataMock))
					const sentData: GroupKeyRotationPostIn = captor.value
					o(sentData.groupKeyUpdates.length).equals(1)
					const update = sentData.groupKeyUpdates[0]
					o(update.group).equals(groupId)
					o(update.groupKeyVersion).equals("1")
					o(update.groupKeyUpdatesForMembers).deepEquals([])
				})

				o("Rotated group has pending invitations, where no re-invite is possible because recipient is not found", async function () {
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: null,
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
					}

					prepareKeyMocks(cryptoWrapperMock)

					const invitationId: IdTuple = [invitationsListId, "invitationElementId"]
					const inviteeMailAddress = "inviteeMailAddress"
					const capability = ShareCapability.Invite
					when(entityClient.loadAll(SentGroupInvitationTypeRef, group.invitations)).thenResolve([
						createTestEntity(SentGroupInvitationTypeRef, {
							receivedInvitation: invitationId,
							inviteeMailAddress: inviteeMailAddress,
							capability: capability,
						}),
					])

					when(shareFacade.prepareGroupInvitation(anything(), groupInfo, [inviteeMailAddress], capability)).thenReject(
						new RecipientsNotFoundError([inviteeMailAddress].join("\n")),
					)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

					const captor = matchers.captor()
					verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
					verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
					const sentData: GroupKeyRotationPostIn = captor.value
					o(sentData.groupKeyUpdates.length).equals(1)
					const update = sentData.groupKeyUpdates[0]
					o(update.group).equals(groupId)
					o(update.groupKeyVersion).equals("1")
					o(update.groupKeyUpdatesForMembers).deepEquals([])
				})
				o("Rotated group has pending invitations, where no re-invite is possible because key verification fails", async function () {
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: null,
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
					}

					prepareKeyMocks(cryptoWrapperMock)

					const invitationId: IdTuple = [invitationsListId, "invitationElementId"]
					const inviteeMailAddress = "inviteeMailAddress"
					const capability = ShareCapability.Invite
					when(entityClient.loadAll(SentGroupInvitationTypeRef, group.invitations)).thenResolve([
						createTestEntity(SentGroupInvitationTypeRef, {
							receivedInvitation: invitationId,
							inviteeMailAddress: inviteeMailAddress,
							capability: capability,
						}),
					])

					when(shareFacade.prepareGroupInvitation(anything(), groupInfo, [inviteeMailAddress], capability)).thenReject(
						new KeyVerificationMismatchError("", [inviteeMailAddress]),
					)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

					const captor = matchers.captor()
					verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
					verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
					const sentData: GroupKeyRotationPostIn = captor.value
					o(sentData.groupKeyUpdates.length).equals(1)
					const update = sentData.groupKeyUpdates[0]
					o(update.group).equals(groupId)
					o(update.groupKeyVersion).equals("1")
					o(update.groupKeyUpdatesForMembers).deepEquals([])
				})

				o("Rotated group has other members", async function () {
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: null,
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
					}

					prepareKeyMocks(cryptoWrapperMock)

					const memberUserId = "memberUserId"
					const memberUserGroupInfoId: IdTuple = ["memberUGIListId", "memberUGIElementId"]
					const memberMailAddress = "member@tuta.com"

					when(entityClient.loadAll(GroupMemberTypeRef, group.members)).thenResolve([
						createTestEntity(GroupMemberTypeRef, {
							group: groupId,
							user: userId,
						}),
						createTestEntity(GroupMemberTypeRef, {
							group: groupId,
							user: memberUserId,
							userGroupInfo: memberUserGroupInfoId,
						}),
					])
					when(entityClient.loadMultiple(GroupInfoTypeRef, memberUserGroupInfoId[0], [memberUserGroupInfoId[1]])).thenResolve([
						createTestEntity(GroupInfoTypeRef, {
							_id: memberUserGroupInfoId,
							mailAddress: memberMailAddress,
						}),
					])
					const recipientKeyVersion = "0"
					const pubEncBucketKeyMock = object<Uint8Array<ArrayBuffer>>()
					const protocolVersion = CryptoProtocolVersion.TUTA_CRYPT
					when(cryptoFacade.encryptBucketKeyForInternalRecipientMailAddress(userGroupId, anything(), memberMailAddress, [], [])).thenResolve(
						new RecipientKeyData(
							createTestEntity(PubEncKeyDataTypeRef, {
								protocolVersion,
								senderKeyVersion: user.userGroup.groupKeyVersion,
								recipientIdentifier: memberMailAddress,
								recipientIdentifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
								recipientKeyVersion,
								pubEncSymKey: pubEncBucketKeyMock,
								senderIdentifier: userGroupId,
								senderIdentifierType: PublicKeyIdentifierType.GROUP_ID,
								symKeyMac: null,
							}),
							null,
						),
					)
					when(cryptoWrapperMock.aes256RandomKey()).thenReturn(NEW_GROUP_KEY.object, MEMBER1_BUCKET_KEY, MEMBER1_SESSION_KEY)
					when(cryptoWrapperMock.encryptKey(MEMBER1_BUCKET_KEY, MEMBER1_SESSION_KEY)).thenReturn(MEMBER1_BUCKET_KEY_ENC_MEMBER1_SESSION_KEY)
					when(cryptoWrapperMock.encryptBytes(MEMBER1_SESSION_KEY, bitArrayToUint8Array(NEW_GROUP_KEY.object.bits))).thenReturn(
						MEMBER1_SESSION_KEY_ENC_NEW_USER_AREA_GROUP_KEY,
					)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

					const captor = matchers.captor()
					verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
					verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
					const sentData: GroupKeyRotationPostIn = captor.value
					o(sentData.groupKeyUpdates.length).equals(1)
					const update = sentData.groupKeyUpdates[0]
					o(update.group).equals(groupId)
					o(update.groupKeyVersion).equals("1")

					o(update.groupKeyUpdatesForMembers.length).deepEquals(1)
					const groupKeyUpdateData = update.groupKeyUpdatesForMembers[0]
					o(groupKeyUpdateData.sessionKeyEncGroupKeyVersion).equals("1")
					o(groupKeyUpdateData.sessionKeyEncGroupKey).deepEquals(MEMBER1_SESSION_KEY_ENC_NEW_USER_AREA_GROUP_KEY)
					o(groupKeyUpdateData.bucketKeyEncSessionKey).deepEquals(MEMBER1_BUCKET_KEY_ENC_MEMBER1_SESSION_KEY)
					const pubEncBucketKeyData = groupKeyUpdateData.pubEncBucketKeyData
					o(pubEncBucketKeyData.pubEncSymKey).deepEquals(pubEncBucketKeyMock)
					o(pubEncBucketKeyData.protocolVersion).deepEquals(protocolVersion)
					o(pubEncBucketKeyData.senderKeyVersion).deepEquals(user.userGroup.groupKeyVersion)
					o(pubEncBucketKeyData.recipientKeyVersion).deepEquals(recipientKeyVersion)
					o(pubEncBucketKeyData.recipientIdentifier).deepEquals(memberMailAddress)
					o(pubEncBucketKeyData.recipientIdentifierType).deepEquals(PublicKeyIdentifierType.MAIL_ADDRESS)
				})

				o("Rotated group has deactivated members", async function () {
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: null,
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
					}

					prepareKeyMocks(cryptoWrapperMock)

					const memberUserId = "memberUserId"
					const memberUserGroupInfoId: IdTuple = ["memberUGIListId", "memberUGIElementId"]
					const memberMailAddress = "member@tuta.com"

					const sameUserMember = createTestEntity(GroupMemberTypeRef, {
						group: groupId,
						user: userId,
					})
					when(entityClient.loadAll(GroupMemberTypeRef, group.members)).thenResolve(
						[
							sameUserMember,
							createTestEntity(GroupMemberTypeRef, {
								group: groupId,
								user: memberUserId,
								userGroupInfo: memberUserGroupInfoId,
							}),
						],
						[sameUserMember], // second call after removing a member that we cannot udapte the keys for
					)
					when(entityClient.loadMultiple(GroupInfoTypeRef, memberUserGroupInfoId[0], [memberUserGroupInfoId[1]])).thenResolve([
						createTestEntity(GroupInfoTypeRef, {
							_id: memberUserGroupInfoId,
							mailAddress: memberMailAddress,
						}),
					])
					when(cryptoFacade.encryptBucketKeyForInternalRecipientMailAddress(userGroupId, anything(), memberMailAddress, [], [])).thenDo(
						(senderUserGroupId: Id, bucketKey: AesKey, recipientMailAddress: string, notFoundRecipients: Array<string>) => {
							notFoundRecipients.push(memberMailAddress)
							return null
						},
					)
					when(cryptoWrapperMock.aes256RandomKey()).thenReturn(NEW_GROUP_KEY.object, MEMBER1_BUCKET_KEY, MEMBER1_SESSION_KEY)
					when(cryptoWrapperMock.encryptKey(MEMBER1_BUCKET_KEY, MEMBER1_SESSION_KEY)).thenReturn(MEMBER1_BUCKET_KEY_ENC_MEMBER1_SESSION_KEY)
					when(cryptoWrapperMock.encryptBytes(MEMBER1_SESSION_KEY, bitArrayToUint8Array(NEW_GROUP_KEY.object.bits))).thenReturn(
						MEMBER1_SESSION_KEY_ENC_NEW_USER_AREA_GROUP_KEY,
					)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

					const captor = matchers.captor()
					verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
					verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
					const sentData: GroupKeyRotationPostIn = captor.value
					o(sentData.groupKeyUpdates.length).equals(1)
					const update = sentData.groupKeyUpdates[0]
					o(update.group).equals(groupId)
					o(update.groupKeyVersion).equals("1")

					o(update.groupKeyUpdatesForMembers).deepEquals([])
				})
			})

			o("Key rotation for multiple groups are executed in one request", async function () {
				const secondGroupId = "groupId-2"
				makeGroupWithMembership(secondGroupId, user)
				when(keyLoaderFacadeMock.getCurrentSymGroupKey(secondGroupId)).thenResolve(CURRENT_USER_AREA_GROUP_KEY)

				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: [
						createTestEntity(KeyRotationTypeRef, {
							groupKeyRotationType: GroupKeyRotationType.UserArea,
							_id: [keyRotationsListId, groupId],
							targetKeyVersion: "1",
						}),
						createTestEntity(KeyRotationTypeRef, {
							groupKeyRotationType: GroupKeyRotationType.UserArea,
							_id: [keyRotationsListId, secondGroupId],
							targetKeyVersion: "1",
						}),
					],
				}

				prepareKeyMocks(cryptoWrapperMock)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(2)
				const update = sentData.groupKeyUpdates[0]
				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				const secondUpdate = sentData.groupKeyUpdates[1]
				o(secondUpdate.group).equals(secondGroupId)
				o(secondUpdate.groupKeyVersion).equals("1")

				const groupIds = await keyRotationFacade.getGroupIdsThatPerformedKeyRotations()
				o(groupIds.sort()).deepEquals([groupId, secondGroupId].sort())
			})

			o("Rotate group user area group of non admin", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
				}

				// remove admin group membership
				findAllAndRemove(user.memberships, (m) => m.groupType === GroupType.Admin)

				const { userEncNewGroupKey, newGroupKeyEncPreviousGroupKey } = prepareKeyMocks(cryptoWrapperMock)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]
				o(update.keyPair).equals(null)
				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				o(update.adminGroupEncGroupKey).deepEquals(null)
				o(update.adminGroupKeyVersion).equals(null)
				o(update.groupEncPreviousGroupKey).deepEquals(newGroupKeyEncPreviousGroupKey.key)
				o(update.groupMembershipUpdateData.length).equals(1)
				o(update.groupMembershipUpdateData[0].userId).equals(userId)
				o(update.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(userEncNewGroupKey.key)
				o(update.groupMembershipUpdateData[0].userKeyVersion).equals("0")
			})
		})

		o.spec("Admin group key rotation", function () {
			let userGroup: Group
			let adminGroup: Group
			let generatedKeyPairs: Map<AesKey, MockedKeyPairs>
			o.beforeEach(function () {
				userGroup = makeGroupWithMembership(userGroupId, user).group
				userGroup.adminGroupEncGKey = CURRENT_ADMIN_GROUP_ENC_CURRENT_USER_GROUP_KEY.key
				userGroup.adminGroupKeyVersion = String(CURRENT_ADMIN_GROUP_ENC_CURRENT_USER_GROUP_KEY.encryptingKeyVersion)
				userGroup.type = GroupType.User
				userGroup.currentKeys = object()
				adminGroup = makeGroupWithMembership(adminGroupId, user).group
				adminGroup.adminGroupEncGKey = CURRENT_ADMIN_GROUP_ENC_CURRENT_ADMIN_GROUP_KEY.key
				adminGroup.adminGroupKeyVersion = String(CURRENT_ADMIN_GROUP_ENC_CURRENT_ADMIN_GROUP_KEY.encryptingKeyVersion)
				adminGroup.type = GroupType.Admin
				adminGroup.currentKeys = object()
				prepareRecoverData(recoverCodeFacade)
				when(adminKeyLoader.hasAdminEncGKey(userGroup)).thenReturn(true)
				when(adminKeyLoader.hasAdminEncGKey(adminGroup)).thenReturn(true)
				when(userFacade.deriveUserDistKey(userGroupId, NEW_USER_GROUP_KEY.version, PW_KEY)).thenReturn(DISTRIBUTION_KEY)
				const encryptingKeyCaptor = matchers.captor()
				const keyCaptor = matchers.captor()
				when(cryptoWrapperMock.encryptKey(DISTRIBUTION_KEY, NEW_USER_GROUP_KEY.object)).thenReturn(DISTRIBUTION_KEY_ENC_NEW_USER_GROUP_KEY)
				when(cryptoWrapperMock.encryptKeyWithVersionedKey(encryptingKeyCaptor.capture(), keyCaptor.capture())).thenDo((_) => ({
					encryptingKeyVersion: encryptingKeyCaptor.value.version,
					key: new Uint8Array(encryptingKeyCaptor.value.object.bits.concat(keyCaptor.value.bits)),
				}))
				when(cryptoWrapperMock.aes256RandomKey()).thenReturn(NEW_ADMIN_GROUP_KEY.object, NEW_USER_GROUP_KEY.object)

				generatedKeyPairs = mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, NEW_ADMIN_GROUP_KEY.object, NEW_USER_GROUP_KEY.object)
			})

			o("Successful rotation", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
						_id: [keyRotationsListId, adminGroupId],
						targetKeyVersion: String(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1),
						groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationSingleUserAccount,
					}),
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: [],
				}
				const generatedAdminKeyPairs = generatedKeyPairs.get(NEW_ADMIN_GROUP_KEY.object)!
				when(publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(anything(), anything())).thenReturn(generatedAdminKeyPairs.decodedPublicKey)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)

				verify(
					serviceExecutorMock.execute(
						AdminGroupKeyRotationService_POST,
						matchers.argThat((arg) => {
							const userGroupKeyData: UserGroupKeyRotationData = arg.userGroupKeyData
							const adminGroupKeyData: GroupKeyRotationData = arg.adminGroupKeyData
							verifyRecoverCodeData(userGroupKeyData)

							o(userGroupKeyData.adminGroupKeyVersion).deepEquals(String(NEW_ADMIN_GROUP_ENC_NEW_USER_GROUP_KEY.encryptingKeyVersion))
							verifyUserGroupKeyDataExceptAdminKey(userGroupKeyData, generatedKeyPairs)

							o(adminGroupKeyData.groupMembershipUpdateData.length).equals(1)
							o(adminGroupKeyData.groupMembershipUpdateData[0].userId).deepEquals(userId)
							o(adminGroupKeyData.groupMembershipUpdateData[0].userKeyVersion).deepEquals(
								String(NEW_USER_GROUP_ENC_NEW_ADMIN_GROUP_KEY.encryptingKeyVersion),
							)
							o(adminGroupKeyData.adminGroupKeyVersion).deepEquals(String(NEW_ADMIN_GROUP_KEY.version))
							o(adminGroupKeyData.groupKeyVersion).deepEquals(assertNotNull(adminGroupKeyData.adminGroupKeyVersion))
							o(adminGroupKeyData.group).deepEquals(adminGroupId)
							o(adminGroupKeyData.adminGroupEncGroupKey).deepEquals(NEW_ADMIN_GROUP_ENC_NEW_ADMIN_GROUP_KEY.key)
							o(adminGroupKeyData.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(NEW_USER_GROUP_ENC_NEW_ADMIN_GROUP_KEY.key)
							o(adminGroupKeyData.groupEncPreviousGroupKey).deepEquals(NEW_ADMIN_GROUP_ENC_CURRENT_ADMIN_GROUP_KEY.key)
							const mockedAdminKeyPairs = generatedKeyPairs.get(NEW_ADMIN_GROUP_KEY.object)!
							verifyKeyPair(adminGroupKeyData.keyPair, mockedAdminKeyPairs)
							return true
						}),
						null,
					),
				)
				verify(serviceExecutorMock.execute(AdminGroupKeyRotationService_PUT, anything(), null), { times: 0 })

				verify(userFacade.setNewUserGroupKey(NEW_USER_GROUP_KEY))

				const groupIds = await keyRotationFacade.getGroupIdsThatPerformedKeyRotations()
				o(groupIds).deepEquals([userGroupId])
			})

			o("Successful rotation - no recover code", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
						_id: [keyRotationsListId, adminGroupId],
						targetKeyVersion: String(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1),
						groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationSingleUserAccount,
					}),
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: [],
				}

				assertNotNull(user.auth).recoverCode = null

				const generatedAdminKeyPairs = generatedKeyPairs.get(NEW_ADMIN_GROUP_KEY.object)!
				when(publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(anything(), anything())).thenReturn(generatedAdminKeyPairs.decodedPublicKey)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)

				verify(
					serviceExecutorMock.execute(
						AdminGroupKeyRotationService_POST,
						matchers.argThat((arg) => {
							const userGroupKeyData: UserGroupKeyRotationData = arg.userGroupKeyData
							const adminGroupKeyData: GroupKeyRotationData = arg.adminGroupKeyData
							o(userGroupKeyData.recoverCodeData).equals(null)
							o(userGroupKeyData.userGroupKeyVersion).deepEquals(String(NEW_USER_GROUP_KEY.version))
							o(adminGroupKeyData.groupKeyVersion).deepEquals(assertNotNull(adminGroupKeyData.adminGroupKeyVersion))
							return true
						}),
						null,
					),
				)
				verify(recoverCodeFacade.getRawRecoverCode(matchers.anything()), { times: 0 })
				verify(recoverCodeFacade.encryptRecoveryCode(anything(), anything()), { times: 0 })
			})

			o("Successful rotation with multiple users - sends new key tag", async function () {
				const newAdminGroupKeyVersion = cryptoUtils.checkKeyVersionConstraints(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1)
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
						_id: [keyRotationsListId, adminGroupId],
						targetKeyVersion: String(newAdminGroupKeyVersion),
						groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationMultipleUserAccount,
					}),
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: [],
				}

				const adminUserGroupInfo = createTestEntity(GroupInfoTypeRef, { group: userGroupId })
				const additionalUserGroupId = "additionalUserGroupId"
				const additionalUserGroupInfo = createTestEntity(GroupInfoTypeRef, { group: additionalUserGroupId })
				when(entityClient.loadAll(GroupInfoTypeRef, customer.userGroups)).thenResolve([adminUserGroupInfo, additionalUserGroupInfo])
				when(keyLoaderFacadeMock.getCurrentSymGroupKey(groupId)).thenResolve({
					version: 0,
					object: groupKeyVersion0,
				})
				let additionalUserGroupKey: VersionedKey = { version: 0, object: groupKeyVersion0 }
				when(keyLoaderFacadeMock.getCurrentSymGroupKey(additionalUserGroupId)).thenResolve(additionalUserGroupKey)
				const macTag = object<MacTag>()
				when(keyAuthenticationFacade.computeTag(anything())).thenReturn(macTag)
				when(adminKeyLoader.getCurrentGroupKeyViaAdminEncGKey(additionalUserGroupInfo.group)).thenResolve(additionalUserGroupKey)

				const generatedAdminKeyPairs = generatedKeyPairs.get(NEW_ADMIN_GROUP_KEY.object)!
				when(publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(anything(), anything())).thenReturn(generatedAdminKeyPairs.decodedPublicKey)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)

				verify(
					serviceExecutorMock.execute(
						AdminGroupKeyRotationService_POST,
						matchers.argThat((arg: AdminGroupKeyRotationPostIn) => {
							o(arg.adminPubKeyMacList).notEquals(null)
							o(arg.adminPubKeyMacList.length).equals(1)
							const adminPubKeyMac: KeyMac = arg.adminPubKeyMacList[0]
							o(adminPubKeyMac.taggingGroup).equals(additionalUserGroupId)
							o(adminPubKeyMac.taggedKeyVersion).equals("1")
							o(adminPubKeyMac.tag).equals(macTag)
							o(adminPubKeyMac.taggingKeyVersion).equals(String(additionalUserGroupKey.version))
							return true
						}),
						null,
					),
				)
				verify(serviceExecutorMock.execute(AdminGroupKeyRotationService_PUT, anything(), null), { times: 0 })

				verify(cryptoWrapperMock.kyberPublicKeyToBytes(generatedAdminKeyPairs.decodedKeyPairs.kyberKeyPair.publicKey))
				verify(
					keyAuthenticationFacade.computeTag({
						tagType: SystemMapKind.NEW_ADMIN_PUB_KEY_TAG,
						sourceOfTrust: { receivingUserGroupKey: additionalUserGroupKey.object },
						untrustedKey: {
							newAdminPubKey: generatedAdminKeyPairs.decodedPublicKey.object,
						},
						bindingData: {
							userGroupId: additionalUserGroupId,
							adminGroupId,
							currentReceivingUserGroupKeyVersion: additionalUserGroupKey.version,
							newAdminGroupKeyVersion,
						},
					}),
				)
			})

			o.spec("AdminGroupKeyRotationMultipleAdminAccount", function () {
				o("the distribution key pair is generated and uploaded", async function () {
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
							_id: [keyRotationsListId, adminGroupId],
							targetKeyVersion: String(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1),
							groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationMultipleAdminAccount,
						}),
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: [],
					}

					const adminDistKeyPairDistributionKey = object<Aes256Key>()
					when(cryptoWrapperMock.deriveKeyWithHkdf(anything())).thenReturn(adminDistKeyPairDistributionKey)

					const mockedDistKeyPair = mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, adminDistKeyPairDistributionKey).get(
						adminDistKeyPairDistributionKey,
					)!

					when(publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(anything(), anything())).thenReturn(mockedDistKeyPair.decodedPublicKey)

					const distKeyTag = object<MacTag>()
					when(
						keyAuthenticationFacade.computeTag(
							matchers.argThat((params: PubDistKeyAuthenticationParams) => {
								o(params.tagType).equals(SystemMapKind.PUB_DIST_KEY_TAG)
								o(params.untrustedKey.distPubKey.x25519PublicKey).equals(mockedDistKeyPair.decodedPublicKey.object.x25519PublicKey)
								o(params.untrustedKey.distPubKey.kyberPublicKey.raw).equals(mockedDistKeyPair.decodedPublicKey.object.kyberPublicKey.raw)
								return true
							}),
						),
					).thenReturn(distKeyTag)

					const distributionKeys = []
					const userGroupIdsMissingDistributionKeys = ["missing"]
					when(serviceExecutorMock.execute(AdminGroupKeyRotationService_GET, anything(), null)).thenResolve(
						createTestEntity(AdminGroupKeyRotationGetOutTypeRef, {
							distributionKeys,
							userGroupIdsMissingDistributionKeys,
						}),
					)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)

					verify(
						serviceExecutorMock.execute(
							AdminGroupKeyRotationService_PUT,
							matchers.argThat((arg: AdminGroupKeyRotationPutIn) => {
								o(arg.distKeyMac.taggedKeyVersion).equals("0")
								o(arg.distKeyMac.taggingKeyVersion).equals(CURRENT_ADMIN_GROUP_KEY.version.toString())
								o(arg.distKeyMac.taggingGroup).equals(adminGroupId)
								o(arg.distKeyMac.tag).deepEquals(distKeyTag)

								o(arg.adminDistKeyPair.pubRsaKey).equals(null)
								o(arg.adminDistKeyPair.symEncPrivRsaKey).equals(null)
								o(arg.adminDistKeyPair.pubEccKey).deepEquals(mockedDistKeyPair.encodedx25519PublicKey)
								o(arg.adminDistKeyPair.symEncPrivEccKey).deepEquals(mockedDistKeyPair.encryptedEccPrivKey!)
								o(arg.adminDistKeyPair.pubKyberKey).deepEquals(mockedDistKeyPair.encodedKyberPublicKey)
								o(arg.adminDistKeyPair.symEncPrivKyberKey).deepEquals(mockedDistKeyPair.encryptedKyberPrivKey!)
								return true
							}),
							null,
						),
					)
					const keyDerivationCaptor = matchers.captor()
					verify(cryptoWrapperMock.deriveKeyWithHkdf(keyDerivationCaptor.capture()))

					const values = keyDerivationCaptor.values!
					o(values.length).equals(1)
					o(values[0]).deepEquals({
						salt: `adminGroup: ${adminGroupId}, userGroup: ${userGroupId}, currentUserGroupKeyVersion: ${CURRENT_USER_GROUP_KEY.version}, currentAdminGroupKeyVersion: ${CURRENT_ADMIN_GROUP_KEY.version}`,
						key: PW_KEY,
						context: "adminGroupDistributionKeyPairEncryptionKey",
					})
				})

				o("does not upload a distribution key pair if there is already one", async function () {
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
							_id: [keyRotationsListId, adminGroupId],
							targetKeyVersion: String(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1),
							groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationMultipleAdminAccount,
							distKeyMac: createTestEntity(KeyMacTypeRef),
							adminDistKeyPair: createTestEntity(KeyPairTypeRef),
							adminPubKeyMac: null,
						}),
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: [],
					}

					const distributionKeys = [createTestEntity(PubDistributionKeyTypeRef, { userGroupId })]
					const userGroupIdsMissingDistributionKeys = ["missing"]
					when(serviceExecutorMock.execute(AdminGroupKeyRotationService_GET, anything(), null)).thenResolve(
						createTestEntity(AdminGroupKeyRotationGetOutTypeRef, {
							distributionKeys,
							userGroupIdsMissingDistributionKeys,
						}),
					)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)

					verify(serviceExecutorMock.execute(AdminGroupKeyRotationService_PUT, anything(), null), { times: 0 })
				})

				o("distributes new admin group key to other admins", async function () {
					const targetAdminKeyVersion = String(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1)
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
							_id: [keyRotationsListId, adminGroupId],
							targetKeyVersion: targetAdminKeyVersion,
							groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationMultipleAdminAccount,
							distKeyMac: createTestEntity(KeyMacTypeRef),
							adminDistKeyPair: createTestEntity(KeyPairTypeRef),
							adminPubKeyMac: null,
						}),
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: [],
					}

					const otherAdmin = "otherAdmin"
					const distributionKeys = [
						createTestEntity(PubDistributionKeyTypeRef, { userGroupId: otherAdmin, pubKeyMac: object() }),
						createTestEntity(PubDistributionKeyTypeRef, {
							userGroupId: user.userGroup.group,
							pubKeyMac: object(),
						}),
					]
					const userGroupIdsMissingDistributionKeys = []
					when(serviceExecutorMock.execute(AdminGroupKeyRotationService_GET, anything(), null)).thenResolve(
						createTestEntity(AdminGroupKeyRotationGetOutTypeRef, {
							distributionKeys,
							userGroupIdsMissingDistributionKeys,
						}),
					)

					const encryptedAdminGroupKeyForThisAdmin = object<PubEncSymKey>()
					encryptedAdminGroupKeyForThisAdmin.pubEncSymKeyBytes = object<Uint8Array<ArrayBuffer>>()
					when(asymmetricCryptoFacade.tutaCryptEncryptSymKey(anything(), anything(), anything())).thenResolve(encryptedAdminGroupKeyForThisAdmin)

					const currentAdminGroupKey: VersionedKey = {
						object: object<AesKey>(),
						version: 12,
					}
					when(keyLoaderFacadeMock.getCurrentSymGroupKey(anything())).thenResolve(currentAdminGroupKey)

					const otherAdminUserGroupKey: VersionedKey = {
						object: object<AesKey>(),
						version: 12,
					}

					const macTag = object<MacTag>()
					when(
						keyAuthenticationFacade.computeTag(
							matchers.argThat((params: AdminSymKeyAuthenticationParams) => {
								o(params.tagType).equals(SystemMapKind.ADMIN_SYM_KEY_TAG)
								o(params.untrustedKey.newAdminGroupKey).deepEquals(NEW_ADMIN_GROUP_KEY.object)
								o(params.bindingData.adminGroupId).equals(adminGroupId)
								o(params.bindingData.userGroupId).equals(otherAdmin)
								o(params.sourceOfTrust.currentReceivingUserGroupKey).deepEquals(otherAdminUserGroupKey.object)
								o(params.bindingData.newAdminGroupKeyVersion).equals(NEW_ADMIN_GROUP_KEY.version)
								return true
							}),
						),
					).thenReturn(macTag)

					when(adminKeyLoader.getCurrentGroupKeyViaAdminEncGKey(otherAdmin)).thenResolve(otherAdminUserGroupKey)

					const distributionPublicKey: Versioned<PQPublicKeys> = object()
					distributionPublicKey.object = object<PQPublicKeys>()
					when(publicEncryptionKeyProvider.convertFromPubDistributionKey(anything())).thenReturn(distributionPublicKey)

					const generatedAdminKeyPairs = generatedKeyPairs.get(NEW_ADMIN_GROUP_KEY.object)!
					when(publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(anything(), anything())).thenReturn(generatedAdminKeyPairs.decodedPublicKey)

					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)

					verify(
						serviceExecutorMock.execute(
							AdminGroupKeyRotationService_POST,
							matchers.argThat((arg: AdminGroupKeyRotationPostIn) => {
								// verify that for admin performing rotation we make sure the new membership
								// was encrypted with the new admingroupkey AND for its usergroupid

								o(arg.adminGroupKeyData.groupMembershipUpdateData.length).equals(1)
								o(arg.adminGroupKeyData.groupMembershipUpdateData[0].userId).equals(userId)
								o(arg.adminGroupKeyData.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(
									new Uint8Array(NEW_USER_GROUP_KEY.object.bits.concat(NEW_ADMIN_GROUP_KEY.object.bits)),
								)

								o(arg.distribution.length).equals(1) // this checks that we don't distribute to ourselves
								const distributionElement = arg.distribution[0]
								o(distributionElement.userGroupId).equals(otherAdmin) // this checks that we don't distribute to ourselves
								const distEncAdminGroupKey = distributionElement.distEncAdminGroupKey
								o(distEncAdminGroupKey.pubEncSymKey).equals(encryptedAdminGroupKeyForThisAdmin.pubEncSymKeyBytes)
								o(distEncAdminGroupKey.symKeyMac!.taggingGroup).equals(adminGroupId)
								o(distEncAdminGroupKey.symKeyMac!.taggedKeyVersion).equals(targetAdminKeyVersion)
								o(distEncAdminGroupKey.symKeyMac!.taggingKeyVersion).equals(String(currentAdminGroupKey.version))
								o(distEncAdminGroupKey.symKeyMac!.tag).equals(macTag)

								return true
							}),
							null,
						),
					)
					verify(userFacade.setNewUserGroupKey(NEW_USER_GROUP_KEY))

					const groupIds = await keyRotationFacade.getGroupIdsThatPerformedKeyRotations()
					o(groupIds).deepEquals([userGroupId])
				})

				o("should abort key rotation if one of the hashes has been encrypted with an unvalid key", async function () {
					const targetAdminKeyVersion = String(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1)
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
							_id: [keyRotationsListId, adminGroupId],
							targetKeyVersion: targetAdminKeyVersion,
							groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationMultipleAdminAccount,
							distKeyMac: createTestEntity(KeyMacTypeRef),
							adminDistKeyPair: createTestEntity(KeyPairTypeRef),
							adminPubKeyMac: null,
						}),
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: [],
					}

					const otherAdmin = "otherAdmin"
					const distributionKeys = [createTestEntity(PubDistributionKeyTypeRef, { userGroupId: otherAdmin })]
					const userGroupIdsMissingDistributionKeys = [user.userGroup.group]
					when(serviceExecutorMock.execute(AdminGroupKeyRotationService_GET, anything(), null)).thenResolve(
						createTestEntity(AdminGroupKeyRotationGetOutTypeRef, {
							distributionKeys,
							userGroupIdsMissingDistributionKeys,
						}),
					)

					const currentAdminGroupKey: VersionedKey = {
						object: object<AesKey>(),
						version: 12,
					}
					const generatedAdminKeyPairs = generatedKeyPairs.get(NEW_ADMIN_GROUP_KEY.object)!
					when(publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(anything(), anything())).thenReturn(generatedAdminKeyPairs.decodedPublicKey)

					when(keyLoaderFacadeMock.getCurrentSymGroupKey(anything())).thenResolve(currentAdminGroupKey)
					when(cryptoWrapperMock.aesDecrypt(anything(), anything())).thenThrow(new CryptoError("unable to decrypt"))
					await assertThrows(CryptoError, async () => await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY))
				})

				o("should abort key rotation if one of the hashes of the public distribution key doesn't match", async function () {
					const targetAdminKeyVersion = String(cryptoUtils.parseKeyVersion(adminGroup.groupKeyVersion) + 1)
					let distKeyMac = brandKeyMac(createTestEntity(KeyMacTypeRef))
					const pendingKeyRotations = {
						adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
							_id: [keyRotationsListId, adminGroupId],
							targetKeyVersion: targetAdminKeyVersion,
							groupKeyRotationType: GroupKeyRotationType.AdminGroupKeyRotationMultipleAdminAccount,
							distKeyMac,
							adminDistKeyPair: createTestEntity(KeyPairTypeRef),
							adminPubKeyMac: null,
						}),
						teamOrCustomerGroupKeyRotations: [],
						userAreaGroupsKeyRotations: [],
					}

					const otherAdmin = "otherAdmin"
					const distributionKeys = [
						createTestEntity(PubDistributionKeyTypeRef, {
							userGroupId: otherAdmin,
							pubKeyMac: object(),
						}),
					]
					const userGroupIdsMissingDistributionKeys = [user.userGroup.group]
					when(serviceExecutorMock.execute(AdminGroupKeyRotationService_GET, anything(), null)).thenResolve(
						createTestEntity(AdminGroupKeyRotationGetOutTypeRef, {
							distributionKeys,
							userGroupIdsMissingDistributionKeys,
						}),
					)

					when(keyLoaderFacadeMock.getCurrentSymGroupKey(anything())).thenResolve(CURRENT_ADMIN_GROUP_KEY)

					// mock return of client computed hash when reproducing the encrypted one given by the server rotations

					const otherAdminUserGroupKey: VersionedKey = {
						object: object<AesKey>(),
						version: 0,
					}
					when(adminKeyLoader.getCurrentGroupKeyViaAdminEncGKey(otherAdmin)).thenResolve(otherAdminUserGroupKey)

					// noinspection JSVoidFunctionReturnValueUsed
					when(keyAuthenticationFacade.verifyTag(anything(), anything())).thenThrow(new CryptoError("test error"))
					const encryptedAdminGroupKeyForThisAdmin = object<PubEncSymKey>()

					encryptedAdminGroupKeyForThisAdmin.pubEncSymKeyBytes = object<Uint8Array<ArrayBuffer>>()
					when(asymmetricCryptoFacade.tutaCryptEncryptSymKey(anything(), anything(), anything())).thenResolve(encryptedAdminGroupKeyForThisAdmin)

					const generatedAdminKeyPairs = generatedKeyPairs.get(NEW_ADMIN_GROUP_KEY.object)!
					when(publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(anything(), anything())).thenReturn(generatedAdminKeyPairs.decodedPublicKey)

					const distributionPublicKey: Versioned<PQPublicKeys> = object()
					distributionPublicKey.object = object<PQPublicKeys>()
					when(publicEncryptionKeyProvider.convertFromPubDistributionKey(anything())).thenReturn(distributionPublicKey)

					await assertThrows(TutanotaError, async () => await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY))
				})
			})

			o.spec("shouldAdminWaitCreateOrDistribute", function () {
				o("should wait for the others admins", function () {
					const missingDistributionKeys = ["stillMissingAnotherAdmin"]
					const distributionKeys = [
						// I have my distribution key
						createTestEntity(PubDistributionKeyTypeRef, { userGroupId: user.userGroup.group }),
						// and another too
						createTestEntity(PubDistributionKeyTypeRef, { userGroupId: "otherAdmin" }),
					]
					const nextPathOfAction = keyRotationFacade.decideMultiAdminGroupKeyRotationNextPathOfAction(missingDistributionKeys, user, distributionKeys)

					o(nextPathOfAction).equals(MultiAdminGroupKeyAdminActionPath.WAIT_FOR_OTHER_ADMINS)
				})

				o("should create their distribution keys", function () {
					const missingDistributionKeys = [user.userGroup.group, "someOtherAdminToo"]
					const distributionKeys = []
					const nextPathOfAction = keyRotationFacade.decideMultiAdminGroupKeyRotationNextPathOfAction(missingDistributionKeys, user, distributionKeys)

					o(nextPathOfAction).equals(MultiAdminGroupKeyAdminActionPath.CREATE_DISTRIBUTION_KEYS)
				})

				o("should perform the admin group key rotation", function () {
					const missingDistributionKeys = [user.userGroup.group]
					const distributionKeys = [createTestEntity(PubDistributionKeyTypeRef, { userGroupId: "otherAdmin" })]
					const nextPathOfAction = keyRotationFacade.decideMultiAdminGroupKeyRotationNextPathOfAction(missingDistributionKeys, user, distributionKeys)

					o(nextPathOfAction).equals(MultiAdminGroupKeyAdminActionPath.PERFORM_KEY_ROTATION)
				})
			})
		})

		o.spec("User group key rotation", function () {
			let userGroup: Group
			let generatedKeyPairs: Map<AesKey, MockedKeyPairs>

			o.beforeEach(function () {
				userGroup = makeGroupWithMembership(userGroupId, user).group
				userGroup.pubAdminGroupEncGKey = null
				userGroup.adminGroupEncGKey = CURRENT_ADMIN_GROUP_ENC_CURRENT_USER_GROUP_KEY.key
				userGroup.adminGroupKeyVersion = String(CURRENT_ADMIN_GROUP_ENC_CURRENT_USER_GROUP_KEY.encryptingKeyVersion)
				userGroup.type = GroupType.User
				userGroup.currentKeys = object()
				prepareRecoverData(recoverCodeFacade)

				when(adminKeyLoader.hasAdminEncGKey(userGroup)).thenReturn(true)
				when(userFacade.deriveUserDistKey(userGroupId, NEW_USER_GROUP_KEY.version, PW_KEY)).thenReturn(DISTRIBUTION_KEY)
				const encryptingKeyCaptor = matchers.captor()
				const keyCaptor = matchers.captor()
				when(cryptoWrapperMock.aes256RandomKey()).thenReturn(NEW_USER_GROUP_KEY.object)
				when(cryptoWrapperMock.encryptKeyWithVersionedKey(encryptingKeyCaptor.capture(), keyCaptor.capture())).thenDo((_) => ({
					encryptingKeyVersion: encryptingKeyCaptor.value.version,
					key: new Uint8Array(encryptingKeyCaptor.value.object.bits.concat(keyCaptor.value.bits)),
				}))
				when(cryptoWrapperMock.encryptKey(DISTRIBUTION_KEY, NEW_USER_GROUP_KEY.object)).thenReturn(DISTRIBUTION_KEY_ENC_NEW_USER_GROUP_KEY)
				generatedKeyPairs = mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, NEW_USER_GROUP_KEY.object)
			})

			o("Successful user group key rotation", async function () {
				const adminPubKey = prepareUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyAuthenticationFacade: keyAuthenticationFacade,
						publicEncryptionKeyProvider: publicEncryptionKeyProvider,
					},
					keyRotationFacade,
					userGroup,
				)

				await keyRotationFacade.processPendingKeyRotation(adminPubKey.pendingKeyRotations, user, PW_KEY)

				verify(
					serviceExecutorMock.execute(
						UserGroupKeyRotationService_POST,
						matchers.argThat((arg) => {
							const userGroupKeyData: UserGroupKeyRotationData = arg.userGroupKeyData
							verifyRecoverCodeData(userGroupKeyData)

							o(userGroupKeyData.adminGroupEncUserGroupKey).equals(null)
							o(userGroupKeyData.adminGroupKeyVersion).deepEquals(String(NEW_ADMIN_GROUP_ENC_NEW_USER_GROUP_KEY.encryptingKeyVersion))
							const pubAdminGroupEncUserGroupKey = userGroupKeyData.pubAdminGroupEncUserGroupKey
							o(pubAdminGroupEncUserGroupKey).notEquals(null)
							o(pubAdminGroupEncUserGroupKey?.pubEncSymKey).equals(PUB_ADMIN_ENC_NEW_USER_GROUP_KEY)
							const symKeyMac = pubAdminGroupEncUserGroupKey?.symKeyMac
							o(symKeyMac).notEquals(null)
							o(symKeyMac?.taggedKeyVersion).equals(String(NEW_USER_GROUP_KEY.version))
							o(symKeyMac?.taggingKeyVersion).equals(String(CURRENT_USER_GROUP_KEY.version))
							o(symKeyMac?.taggingGroup).equals(userGroupId)
							o(symKeyMac?.tag).equals(NEW_USER_GROUP_KEY_TAG)

							verifyUserGroupKeyDataExceptAdminKey(userGroupKeyData, generatedKeyPairs)
							o(userGroupKeyData.keyPair.signature).equals(null)
							return true
						}),
						null,
					),
				)
				verify(userFacade.setNewUserGroupKey(NEW_USER_GROUP_KEY))

				// noinspection JSVoidFunctionReturnValueUsed
				verify(
					keyAuthenticationFacade.verifyTag(
						{
							tagType: SystemMapKind.NEW_ADMIN_PUB_KEY_TAG,
							sourceOfTrust: { receivingUserGroupKey: CURRENT_USER_GROUP_KEY.object },
							untrustedKey: {
								newAdminPubKey: adminPubKey.adminPublicKey.object,
							},
							bindingData: {
								userGroupId,
								adminGroupId,
								newAdminGroupKeyVersion: NEW_ADMIN_GROUP_KEY.version,
								currentReceivingUserGroupKeyVersion: CURRENT_USER_GROUP_KEY.version,
							},
						},
						anything(),
					),
				)

				const groupIds = await keyRotationFacade.getGroupIdsThatPerformedKeyRotations()
				o(groupIds).deepEquals([userGroupId])
			})

			o("Successful user group key rotation - identity key exists", async function () {
				let privateIdentityKey = [1, 1, 1]
				userGroup.identityKeyPair = createTestEntity(IdentityKeyPairTypeRef, { privateEd25519Key: object() })
				let decryptedPrivateIdentityKey: Versioned<Ed25519PrivateKey> = {
					object: privateIdentityKey,
					version: 0,
				}
				when(keyLoaderFacadeMock.decryptPrivateIdentityKey(userGroup)).thenResolve(decryptedPrivateIdentityKey)
				const prepared = prepareUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyAuthenticationFacade: keyAuthenticationFacade,
						publicEncryptionKeyProvider: publicEncryptionKeyProvider,
					},
					keyRotationFacade,
					userGroup,
				)

				const identityKeyVersion = 0
				const expectedSignature = createTestEntity(PublicKeySignatureTypeRef, {
					signatureType: PublicKeySignatureType.TutaCrypt,
					signature: object(),
					publicKeyVersion: keyVersionAfterRotation,
					signingKeyVersion: identityKeyVersion.toString(),
				})
				when(
					publicKeySignatureFacade.signPublicKey(
						{
							object: generatedKeyPairs.get(NEW_USER_GROUP_KEY.object)!.decodedKeyPairs,
							version: cryptoUtils.parseKeyVersion(keyVersionAfterRotation),
						},
						decryptedPrivateIdentityKey,
					),
				).thenResolve(expectedSignature)

				await keyRotationFacade.processPendingKeyRotation(prepared.pendingKeyRotations, user, PW_KEY)

				verify(
					serviceExecutorMock.execute(
						UserGroupKeyRotationService_POST,
						matchers.argThat((arg) => {
							const userGroupKeyData: UserGroupKeyRotationData = arg.userGroupKeyData
							const signature = userGroupKeyData.keyPair?.signature
							o(signature).deepEquals(expectedSignature)
							return true
						}),
						null,
					),
				)
			})

			o("Successful rotation - no recover code", async function () {
				const prepared = prepareUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyAuthenticationFacade: keyAuthenticationFacade,
						publicEncryptionKeyProvider: publicEncryptionKeyProvider,
					},
					keyRotationFacade,
					userGroup,
				)

				assertNotNull(user.auth).recoverCode = null

				await keyRotationFacade.processPendingKeyRotation(prepared.pendingKeyRotations, user, PW_KEY)

				verify(
					serviceExecutorMock.execute(
						UserGroupKeyRotationService_POST,
						matchers.argThat((arg) => {
							const userGroupKeyData: UserGroupKeyRotationData = arg.userGroupKeyData
							o(userGroupKeyData.recoverCodeData).equals(null)
							o(userGroupKeyData.userGroupKeyVersion).deepEquals(String(NEW_USER_GROUP_KEY.version))
							return true
						}),
						null,
					),
				)
				verify(recoverCodeFacade.getRawRecoverCode(matchers.anything()), { times: 0 })
				verify(recoverCodeFacade.encryptRecoveryCode(anything(), anything()), { times: 0 })
			})

			o("Fails if admin public key mac tag does not match", async function () {
				const prepared = prepareUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyAuthenticationFacade: keyAuthenticationFacade,
						publicEncryptionKeyProvider: publicEncryptionKeyProvider,
					},
					keyRotationFacade,
					userGroup,
				)
				// noinspection JSVoidFunctionReturnValueUsed
				when(keyAuthenticationFacade.verifyTag(anything(), anything())).thenThrow(new CryptoError("test error"))
				await assertThrows(Error, async () => keyRotationFacade.processPendingKeyRotation(prepared.pendingKeyRotations, user, PW_KEY))
			})

			o("Fails if there is no key hash", async function () {
				prepareUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyAuthenticationFacade: keyAuthenticationFacade,
						publicEncryptionKeyProvider: publicEncryptionKeyProvider,
					},
					keyRotationFacade,
					userGroup,
				)

				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: createTestEntity(KeyRotationTypeRef, {
						_id: [keyRotationsListId, userGroupId],
						targetKeyVersion: String(cryptoUtils.parseKeyVersion(userGroup.groupKeyVersion) + 1),
						groupKeyRotationType: GroupKeyRotationType.User,
						adminPubKeyMac: null, // we set it to null so values are null and will make our code throw
					}),
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: [],
				}

				await assertThrows(Error, async function () {
					await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)
				})
			})

			o("Fails if admin is not quantum safe", async function () {
				const prepared = prepareUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyAuthenticationFacade: keyAuthenticationFacade,
						publicEncryptionKeyProvider: publicEncryptionKeyProvider,
					},
					keyRotationFacade,
					userGroup,
				)

				const rsaPublicKey = instance(RsaPublicKey)

				when(publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey(matchers.anything())).thenResolve({
					publicEncryptionKey: {
						version: 1,
						object: rsaPublicKey,
					},
					verificationState: EncryptionKeyVerificationState.NO_ENTRY,
				})

				await assertThrows(Error, async function () {
					await keyRotationFacade.processPendingKeyRotation(prepared.pendingKeyRotations, user, PW_KEY)
				})
			})
		})

		o.spec("User group key rotation - multiple admin", function () {
			let userGroup: Group
			let generatedKeyPairs: Map<AesKey, MockedKeyPairs>
			let adminGroup: Group

			o.beforeEach(function () {
				userGroup = makeGroupWithMembership(userGroupId, user).group
				userGroup.adminGroupEncGKey = CURRENT_ADMIN_GROUP_ENC_CURRENT_USER_GROUP_KEY.key
				userGroup.adminGroupKeyVersion = String(CURRENT_ADMIN_GROUP_ENC_CURRENT_USER_GROUP_KEY.encryptingKeyVersion)
				userGroup.type = GroupType.User
				userGroup.currentKeys = object()
				adminGroup = makeGroupWithMembership(adminGroupId, user).group
				adminGroup.adminGroupEncGKey = CURRENT_ADMIN_GROUP_ENC_CURRENT_ADMIN_GROUP_KEY.key
				adminGroup.adminGroupKeyVersion = String(CURRENT_ADMIN_GROUP_ENC_CURRENT_ADMIN_GROUP_KEY.encryptingKeyVersion)
				adminGroup.type = GroupType.Admin
				adminGroup.currentKeys = object()

				prepareRecoverData(recoverCodeFacade)

				when(adminKeyLoader.hasAdminEncGKey(userGroup)).thenReturn(true)
				when(userFacade.deriveUserDistKey(userGroupId, NEW_USER_GROUP_KEY.version, PW_KEY)).thenReturn(DISTRIBUTION_KEY)

				const encryptingKeyCaptor = matchers.captor()
				const keyCaptor = matchers.captor()
				when(cryptoWrapperMock.aes256RandomKey()).thenReturn(NEW_USER_GROUP_KEY.object)
				when(cryptoWrapperMock.encryptKeyWithVersionedKey(encryptingKeyCaptor.capture(), keyCaptor.capture())).thenDo((_) => ({
					encryptingKeyVersion: encryptingKeyCaptor.value.version,
					key: new Uint8Array(encryptingKeyCaptor.value.object.bits.concat(keyCaptor.value.bits)),
				}))

				when(cryptoWrapperMock.encryptKey(DISTRIBUTION_KEY, NEW_USER_GROUP_KEY.object)).thenReturn(DISTRIBUTION_KEY_ENC_NEW_USER_GROUP_KEY)

				generatedKeyPairs = mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, NEW_USER_GROUP_KEY.object)
			})

			o("Successful rotation - user group key rotation as admin", async function () {
				const pendingKeyRotations = prepareMultiAdminUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyLoaderFacade: keyLoaderFacadeMock,
					},
					keyRotationFacade,
					userGroup,
				)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY)

				verify(
					serviceExecutorMock.execute(
						UserGroupKeyRotationService_POST,
						matchers.argThat((arg) => {
							const userGroupKeyData: UserGroupKeyRotationData = arg.userGroupKeyData
							verifyRecoverCodeData(userGroupKeyData)
							o(userGroupKeyData.adminGroupEncUserGroupKey).deepEquals(NEW_ADMIN_GROUP_ENC_NEW_USER_GROUP_KEY.key)
							o(userGroupKeyData.adminGroupKeyVersion).deepEquals(String(NEW_ADMIN_GROUP_KEY.version))
							o(userGroupKeyData.pubAdminGroupEncUserGroupKey).equals(null)
							o(userGroupKeyData.userGroupEncAdminGroupKey).deepEquals(NEW_USER_GROUP_ENC_NEW_ADMIN_GROUP_KEY.key)
							o(userGroupKeyData.userGroupKeyVersion).deepEquals(String(NEW_USER_GROUP_KEY.version))
							verifyUserGroupKeyDataExceptAdminKey(userGroupKeyData, generatedKeyPairs)
							return true
						}),
						null,
					),
				)

				const kdfCaptor = matchers.captor()
				verify(cryptoWrapperMock.deriveKeyWithHkdf(kdfCaptor.capture()))
				const values = kdfCaptor.values!
				o(values.length).equals(1)
				o(values[0]).deepEquals({
					salt: `adminGroup: ${adminGroupId}, userGroup: ${userGroupId}, currentUserGroupKeyVersion: ${CURRENT_USER_GROUP_KEY.version}, currentAdminGroupKeyVersion: ${CURRENT_ADMIN_GROUP_KEY.version}`,
					key: PW_KEY,
					context: "adminGroupDistributionKeyPairEncryptionKey",
				})

				// noinspection JSVoidFunctionReturnValueUsed
				verify(
					keyAuthenticationFacade.verifyTag(
						{
							tagType: SystemMapKind.ADMIN_SYM_KEY_TAG,
							sourceOfTrust: { currentReceivingUserGroupKey: CURRENT_USER_GROUP_KEY.object },
							untrustedKey: { newAdminGroupKey: NEW_ADMIN_GROUP_KEY.object },
							bindingData: {
								adminGroupId,
								userGroupId,
								newAdminGroupKeyVersion: NEW_ADMIN_GROUP_KEY.version,
								currentReceivingUserGroupKeyVersion: CURRENT_USER_GROUP_KEY.version,
							},
						},
						anything(),
					),
				)
			})

			o("fails if admin sym key mac tag does not match", async function () {
				const pendingKeyRotations = prepareMultiAdminUserKeyRotation(
					{
						serviceExecutor: serviceExecutorMock,
						cryptoWrapper: cryptoWrapperMock,
						entityClient: entityClient,
						asymmetricCryptoFacade: asymmetricCryptoFacade,
						keyLoaderFacade: keyLoaderFacadeMock,
					},
					keyRotationFacade,
					userGroup,
				)

				// noinspection JSVoidFunctionReturnValueUsed
				when(keyAuthenticationFacade.verifyTag(anything(), anything())).thenThrow(new CryptoError("test error"))
				await assertThrows(Error, async () => keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, PW_KEY))
			})
		})

		o.spec("Ignore currently unsupported cases", function () {
			o("If the user group key is not quantum-safe yet, the user area group key rotations are ignored", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: [],
					userAreaGroupsKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, groupId),
				}

				prepareKeyMocks(cryptoWrapperMock)
				// make admin group key at 128-bit key
				const insecureUserGroupKey: VersionedKey = {
					object: _aes128RandomKey(),
					version: 0,
				}
				when(keyLoaderFacadeMock.getCurrentSymUserGroupKey()).thenReturn(insecureUserGroupKey)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				verify(serviceExecutorMock.execute(anything(), anything(), null), { times: 0 })
			})
		})

		o.spec("Key rotation for customer or team group", function () {
			o("Successful rotation, single member group", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Customer, groupId),
					userAreaGroupsKeyRotations: [],
				}

				group.currentKeys = createTestEntity(KeyPairTypeRef)

				const { userEncNewGroupKey, newGroupKeyEncPreviousGroupKey, newKey, adminEncNewGroupKey } = prepareKeyMocks(cryptoWrapperMock)
				const generated = mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, newKey.object)
				const generatedKeyPairs = generated.get(newKey.object)!

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]

				const sentKeyPairs = createKeyPair({
					pubEccKey: generatedKeyPairs.encodedx25519PublicKey,
					symEncPrivEccKey: generatedKeyPairs.encryptedEccPrivKey,
					pubKyberKey: generatedKeyPairs.encodedKyberPublicKey,
					symEncPrivKyberKey: generatedKeyPairs.encryptedKyberPrivKey,
					pubRsaKey: null,
					symEncPrivRsaKey: null,
					signature: null,
				})
				o(update.keyPair).deepEquals(sentKeyPairs)
				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				o(update.adminGroupEncGroupKey).deepEquals(adminEncNewGroupKey.key)
				o(update.adminGroupKeyVersion).equals("0")
				o(update.groupEncPreviousGroupKey).deepEquals(newGroupKeyEncPreviousGroupKey.key)
				o(update.groupMembershipUpdateData.length).equals(1)
				o(update.groupMembershipUpdateData[0].userId).equals(userId)
				o(update.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(userEncNewGroupKey.key)
				o(update.groupMembershipUpdateData[0].userKeyVersion).equals("0")
			})
			o("Successful rotation, single member group - identity key exists", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Team, groupId),
					userAreaGroupsKeyRotations: [],
				}

				group.currentKeys = createTestEntity(KeyPairTypeRef)
				const privateIdentityKey = [1, 2, 3]
				group.identityKeyPair = createTestEntity(IdentityKeyPairTypeRef, { privateEd25519Key: new Uint8Array(privateIdentityKey) })
				let decryptedPrivateIdentityKey: Versioned<Ed25519PrivateKey> = {
					object: privateIdentityKey,
					version: 0,
				}
				when(keyLoaderFacadeMock.decryptPrivateIdentityKey(group)).thenResolve(decryptedPrivateIdentityKey)

				const { newKey } = prepareKeyMocks(cryptoWrapperMock)
				const generated = mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, newKey.object)
				const generatedKeyPairs = generated.get(newKey.object)!
				const identityKeyVersion = 0
				const expectedSignature = createTestEntity(PublicKeySignatureTypeRef, {
					signatureType: PublicKeySignatureType.TutaCrypt,
					signature: object(),
					publicKeyVersion: keyVersionAfterRotation,
					signingKeyVersion: identityKeyVersion.toString(),
				})
				when(
					publicKeySignatureFacade.signPublicKey(
						{
							object: generatedKeyPairs.decodedKeyPairs,
							version: cryptoUtils.parseKeyVersion(keyVersionAfterRotation),
						},
						decryptedPrivateIdentityKey,
					),
				).thenResolve(expectedSignature)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))

				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]

				o(update.keyPair?.signature).deepEquals(expectedSignature)
			})

			o("Successful rotation, multiple member group", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Customer, groupId),
					userAreaGroupsKeyRotations: [],
				}

				const memberUserId = "memberUserId"
				const memberUser = createTestEntity(UserTypeRef, {
					_id: idToElementId(memberUserId),
					userGroup: createTestEntity(GroupMembershipTypeRef, {
						group: groupId,
						groupKeyVersion: "0",
					}),
				})
				when(entityClient.load(UserTypeRef, idToElementId(memberUserId))).thenResolve(memberUser)
				when(entityClient.loadAll(GroupMemberTypeRef, group.members)).thenResolve([
					createTestEntity(GroupMemberTypeRef, {
						group: groupId,
						user: userId,
					}),
					createTestEntity(GroupMemberTypeRef, {
						group: groupId,
						user: memberUserId,
					}),
				])

				const { userEncNewGroupKey, newGroupKeyEncPreviousGroupKey, adminEncNewGroupKey } = prepareKeyMocks(cryptoWrapperMock)
				const otherMemberEncNewGroupKey = mockPrepareKeyForOtherMembers(memberUser, adminKeyLoader, cryptoWrapperMock)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]

				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				o(update.adminGroupEncGroupKey).deepEquals(adminEncNewGroupKey.key)
				o(update.adminGroupKeyVersion).equals("0")
				o(update.groupEncPreviousGroupKey).deepEquals(newGroupKeyEncPreviousGroupKey.key)
				o(update.groupMembershipUpdateData.length).equals(2)
				o(update.groupMembershipUpdateData[0].userId).equals(userId)
				o(update.groupMembershipUpdateData[0].userEncGroupKey).deepEquals(userEncNewGroupKey.key)
				o(update.groupMembershipUpdateData[0].userKeyVersion).equals("0")
				o(update.groupMembershipUpdateData[1].userId).equals(memberUserId)
				o(update.groupMembershipUpdateData[1].userEncGroupKey).deepEquals(otherMemberEncNewGroupKey.key)
				o(update.groupMembershipUpdateData[1].userKeyVersion).equals("0")
			})
			o("If the user is not an admin, the group key rotations are ignored", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Customer, groupId),
					userAreaGroupsKeyRotations: [],
				}

				// remove admin group membership
				findAllAndRemove(user.memberships, (m) => m.groupType === GroupType.Admin)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				verify(serviceExecutorMock.execute(anything(), anything(), null), { times: 0 })
			})

			o("If the admin group key is not quantum-safe yet, the group key rotations are ignored", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Customer, groupId),
					userAreaGroupsKeyRotations: [],
				}

				prepareKeyMocks(cryptoWrapperMock)
				// make admin group key a 128-bit key
				const insecureAdminGroupKey: VersionedKey = {
					object: _aes128RandomKey(),
					version: 0,
				}
				when(keyLoaderFacadeMock.getCurrentSymGroupKey(adminGroupId)).thenResolve(insecureAdminGroupKey)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				verify(serviceExecutorMock.execute(anything(), anything(), null), { times: 0 })
			})

			o("When the group has no members, the rotation is still handled but no membership update is created", async function () {
				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Team, groupId),
					userAreaGroupsKeyRotations: [],
				}

				//no group membership
				when(entityClient.loadAll(GroupMemberTypeRef, group.members)).thenResolve([])

				//we cannot resolve the group key via the membership
				when(keyLoaderFacadeMock.getCurrentSymGroupKey(groupId)).thenReject(Error(`No group with groupId ${groupId} found!`))
				//but via adminEncGroupKey
				when(adminKeyLoader.getGroupKeyViaAdminEncGKey(groupId, 0)).thenResolve(CURRENT_USER_AREA_GROUP_KEY.object)

				const { newGroupKeyEncPreviousGroupKey, adminEncNewGroupKey } = prepareKeyMocks(cryptoWrapperMock)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(1)
				const update = sentData.groupKeyUpdates[0]

				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				o(update.adminGroupEncGroupKey).deepEquals(adminEncNewGroupKey.key)
				o(update.adminGroupKeyVersion).equals("0")
				o(update.groupEncPreviousGroupKey).deepEquals(newGroupKeyEncPreviousGroupKey.key)
				o(update.groupMembershipUpdateData.length).equals(0)
			})
			o("Updates for multiple groups are executed in one request", async function () {
				const secondGroupId = "groupId-2"
				const thirdGroupId = "groupId-3"
				makeGroupWithMembership(secondGroupId, user)
				makeGroupWithMembership(thirdGroupId, user)
				when(keyLoaderFacadeMock.getCurrentSymGroupKey(secondGroupId)).thenResolve(CURRENT_USER_AREA_GROUP_KEY)
				when(keyLoaderFacadeMock.getCurrentSymGroupKey(thirdGroupId)).thenResolve(CURRENT_USER_AREA_GROUP_KEY)

				const pendingKeyRotations = {
					adminOrUserGroupKeyRotation: null,
					teamOrCustomerGroupKeyRotations: makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Team, groupId).concat(
						makeKeyRotation(keyRotationsListId, GroupKeyRotationType.Customer, secondGroupId).concat(
							makeKeyRotation(keyRotationsListId, GroupKeyRotationType.UserArea, thirdGroupId),
						),
					),
					userAreaGroupsKeyRotations: [],
				}

				group.currentKeys = createTestEntity(KeyPairTypeRef)

				//no group membership
				when(entityClient.loadAll(GroupMemberTypeRef, group.members)).thenResolve([])

				const { newKey } = prepareKeyMocks(cryptoWrapperMock)
				mockGenerateKeyPairs(pqFacadeMock, cryptoWrapperMock, newKey.object)

				await keyRotationFacade.processPendingKeyRotation(pendingKeyRotations, user, null)

				const captor = matchers.captor()
				verify(serviceExecutorMock.execute(GroupKeyRotationService_POST, captor.capture(), null))
				verify(shareFacade.sendGroupInvitationRequest(anything()), { times: 0 })
				const sentData: GroupKeyRotationPostIn = captor.value
				o(sentData.groupKeyUpdates.length).equals(3)
				const update = sentData.groupKeyUpdates[0]
				o(update.group).equals(groupId)
				o(update.groupKeyVersion).equals("1")
				const secondUpdate = sentData.groupKeyUpdates[1]
				o(secondUpdate.group).equals(secondGroupId)
				o(secondUpdate.groupKeyVersion).equals("1")
				const thirdUpdate = sentData.groupKeyUpdates[2]
				o(thirdUpdate.group).equals(thirdGroupId)
				o(thirdUpdate.groupKeyVersion).equals("1")

				const groupIds = await keyRotationFacade.getGroupIdsThatPerformedKeyRotations()
				o(groupIds.sort()).deepEquals([groupId, secondGroupId, thirdGroupId].sort())
			})
		})
		o.spec("processPendingKeyRotationsAndUpdates error handling", function () {
			o("loadPendingKeyRotations LockedError is caught", async function () {
				const terror = new restError.LockedError("test error")
				when(entityClient.load(UserGroupRootTypeRef, anything())).thenReject(terror)
				const log = (console.log = spy(console.log))
				await keyRotationFacade.loadAndProcessPendingKeyRotations(object(), null)
				//make sure we do not throw
				//make sure we log the error to console
				o(log.callCount).equals(1)
				o(log.args[1]).equals(terror)
			})
			o("loadPendingKeyRotations other Errors are thrown", async function () {
				const terror = new Error("test error")
				when(entityClient.load(UserGroupRootTypeRef, anything())).thenReject(terror)
				await assertThrows(Error, async () => keyRotationFacade.loadAndProcessPendingKeyRotations(object(), null))
			})

			o("processPendingKeyRotation LockedError is caught", async function () {
				//ignore errors from  previous function calls
				mockAttribute(keyRotationFacade, keyRotationFacade.loadPendingKeyRotations, () => {})
				//make processPendingKeyRotations throw
				const terror = new restError.LockedError("test error")
				mockAttribute(keyRotationFacade, keyRotationFacade.processPendingKeyRotation, () => {
					throw terror
				})
				const log = (console.log = spy(console.log))
				await keyRotationFacade.loadAndProcessPendingKeyRotations(object(), null)
				//make sure we do not throw
				//make sure we log the error to console
				o(log.callCount).equals(1)
				o(log.args[1]).equals(terror)
			})
			o("processPendingKeyRotation other errors are thrown", async function () {
				//ignore errors from  previous function calls
				mockAttribute(keyRotationFacade, keyRotationFacade.loadPendingKeyRotations, () => {})
				//make processPendingKeyRotations throw
				const terror = new Error("test error")
				mockAttribute(keyRotationFacade, keyRotationFacade.processPendingKeyRotation, () => {
					throw terror
				})
				await assertThrows(Error, async () => keyRotationFacade.loadAndProcessPendingKeyRotations(object(), null))
			})

			o("processPendingKeyRotation LockedError is caught", async function () {
				//ignore errors from previous function calls
				mockAttribute(keyRotationFacade, keyRotationFacade.loadPendingKeyRotations, () => {})
				const terror = new restError.LockedError("test error")
				mockAttribute(keyRotationFacade, keyRotationFacade.processPendingKeyRotation, () => {
					throw terror
				})

				const log = (console.log = spy(console.log))

				await keyRotationFacade.loadAndProcessPendingKeyRotations(object(), null)
				//make sure we do not throw
				//make sure we log the error to console
				o(log.callCount).equals(1)
				o(log.args[1]).equals(terror)
			})
			o("processPendingKeyRotation other errors are thrown", async function () {
				//ignore errors from previous function calls
				mockAttribute(keyRotationFacade, keyRotationFacade.loadPendingKeyRotations, () => {})
				const terror = new Error("test error")
				mockAttribute(keyRotationFacade, keyRotationFacade.processPendingKeyRotation, () => {
					throw terror
				})

				await assertThrows(Error, async () => keyRotationFacade.loadAndProcessPendingKeyRotations(object(), null))
			})
		})

		o.spec("KeyRotationRolloutAction", function () {
			let symmetricCipherUtils: SymmetricCipherUtils

			o.beforeEach(() => {
				symmetricCipherUtils = new SymmetricCipherUtils(random)
			})

			o("Execute key rotations and delete the passphrase key afterwards", async function () {
				const keyRotationFacadeMock: KeyRotationFacade = object()
				const userFacadeMock: UserFacade = object()
				const user: User = object()
				when(userFacadeMock.getUser()).thenReturn(user)

				const rolloutType = RolloutType.AdminOrUserGroupKeyRotation
				const passphraseKey: Aes256Key = symmetricCipherUtils.aes256RandomKey()

				const rolloutAction = new KeyRotationRolloutAction(
					Singletons.envProvider,
					keyRotationFacadeMock,
					userFacadeMock,
					rolloutType,
					passphraseKey,
					true,
					SessionType.Persistent,
				)
				await rolloutAction.execute()
				verify(keyRotationFacadeMock.loadAndProcessPendingKeyRotations(user, passphraseKey), { times: 1 })
			})

			o("If we are an external user, do not execute", async function () {
				const keyRotationFacadeMock: KeyRotationFacade = object()
				const userFacadeMock: UserFacade = object()
				const user: User = object()
				user.accountType = AccountType.EXTERNAL

				when(userFacadeMock.getUser()).thenReturn(user)

				const rolloutType = RolloutType.AdminOrUserGroupKeyRotation
				const passphraseKey: Aes256Key = symmetricCipherUtils.aes256RandomKey()

				const rolloutAction = new KeyRotationRolloutAction(
					Singletons.envProvider,
					keyRotationFacadeMock,
					userFacadeMock,
					rolloutType,
					passphraseKey,
					true,
					SessionType.Login,
				)
				await rolloutAction.execute()

				verify(keyRotationFacadeMock.loadAndProcessPendingKeyRotations(matchers.anything(), matchers.anything()), { times: 0 })
			})
			o("If we have not migrated to argon2, do not execute", async function () {
				const keyRotationFacadeMock: KeyRotationFacade = object()
				const userFacadeMock: UserFacade = object()
				const user: User = object()
				when(userFacadeMock.getUser()).thenReturn(user)

				const rolloutType = RolloutType.AdminOrUserGroupKeyRotation
				const passphraseKey: Aes256Key = symmetricCipherUtils.aes256RandomKey()

				const rolloutAction = new KeyRotationRolloutAction(
					Singletons.envProvider,
					keyRotationFacadeMock,
					userFacadeMock,
					rolloutType,
					passphraseKey,
					false,
					SessionType.Persistent,
				)
				await rolloutAction.execute()

				verify(keyRotationFacadeMock.loadAndProcessPendingKeyRotations(matchers.anything(), matchers.anything()), { times: 0 })
			})
			o("If we have a temporary session, do not execute", async function () {
				const keyRotationFacadeMock: KeyRotationFacade = object()
				const userFacadeMock: UserFacade = object()
				const user: User = object()
				when(userFacadeMock.getUser()).thenReturn(user)

				const rolloutType = RolloutType.AdminOrUserGroupKeyRotation
				const passphraseKey: Aes256Key = symmetricCipherUtils.aes256RandomKey()

				const rolloutAction = new KeyRotationRolloutAction(
					Singletons.envProvider,
					keyRotationFacadeMock,
					userFacadeMock,
					rolloutType,
					passphraseKey,
					true,
					SessionType.Temporary,
				)
				await rolloutAction.execute()

				verify(keyRotationFacadeMock.loadAndProcessPendingKeyRotations(matchers.anything(), matchers.anything()), { times: 0 })
			})
		})
	})

	function makeGroupWithMembership(groupId: Id, user: User): { group: Group; groupInfo: GroupInfo } {
		const group = createTestEntity(GroupTypeRef, {
			_id: idToElementId(groupId),
			adminGroupKeyVersion: "0",
			groupInfo: ["listId", groupInfoElementId],
			// we need this to be a non-empty byte array
			adminGroupEncGKey: new Uint8Array(1),
			pubAdminGroupEncGKey: null,
			groupKeyVersion: "0",
			invitations: invitationsListId,
			admin: adminGroupId,
			members: "membersListId",
		})
		const groupInfo = createTestEntity(GroupInfoTypeRef, {
			_id: group.groupInfo,
			group: groupId,
		})

		when(adminKeyLoader.hasAdminEncGKey(group)).thenReturn(true)
		when(entityClient.load(GroupInfoTypeRef, group.groupInfo)).thenResolve(groupInfo)
		when(entityClient.load(GroupTypeRef, idToElementId(groupId))).thenResolve(group)
		when(entityClient.loadAll(SentGroupInvitationTypeRef, group.invitations)).thenResolve([])
		const member = createTestEntity(GroupMemberTypeRef, {
			group: groupId,
			user: elementIdToId(user._id),
		})
		user.memberships.push(
			createTestEntity(GroupMembershipTypeRef, {
				group: groupId,
				groupKeyVersion: "0",
			}),
		)
		when(entityClient.loadAll(GroupMemberTypeRef, group.members)).thenResolve([member])
		return { group, groupInfo }
	}
})

async function makeUser(userId: Id, userEncAdminKey: VersionedEncryptedKey): Promise<User> {
	return createTestEntity(UserTypeRef, {
		_id: idToElementId(userId),
		userGroup: createTestEntity(GroupMembershipTypeRef, {
			groupKeyVersion: "0",
			symKeyVersion: String(PW_ENC_CURRENT_USER_GROUP_KEY.encryptingKeyVersion),
			symEncGKey: PW_ENC_CURRENT_USER_GROUP_KEY.key,
			groupType: GroupType.User,
			group: userGroupId,
		}),
		auth: createTestEntity(UserAuthenticationTypeRef, { recoverCode: recoverCodeId }),
		memberships: [
			createTestEntity(GroupMembershipTypeRef, {
				groupType: GroupType.Admin,
				groupKeyVersion: "0",
				symKeyVersion: String(userEncAdminKey.encryptingKeyVersion),
				symEncGKey: userEncAdminKey.key,
				group: adminGroupId,
			}),
			createTestEntity(GroupMembershipTypeRef, {
				group: someGroupId,
			}),
			createTestEntity(GroupMembershipTypeRef, {
				groupType: GroupType.Customer,
				group: usersCustomerGroupId,
			}),
		],
		customer: "customerId",
	})
}

function makeKeyRotation(keyRotationsList: Id, groupType: string, groupId: Id): Array<KeyRotation> {
	return [
		createTestEntity(KeyRotationTypeRef, {
			_id: [keyRotationsList, groupId],
			groupKeyRotationType: groupType,
			targetKeyVersion: keyVersionAfterRotation,
		}),
	]
}

async function makeUserGroupRoot(keyRotationsList: Id, invitations: Id, groupKeyUpdatesList: Id): Promise<UserGroupRoot> {
	return createTestEntity(UserGroupRootTypeRef, {
		keyRotations: createTestEntity(KeyRotationsRefTypeRef, {
			list: keyRotationsList,
		}),
		invitations,
		groupKeyUpdates: createTestEntity(GroupKeyUpdatesRefTypeRef, {
			list: groupKeyUpdatesList,
		}),
	})
}

function prepareKeyMocks(cryptoWrapperMock: CryptoWrapper) {
	when(cryptoWrapperMock.aes256RandomKey()).thenReturn(NEW_GROUP_KEY.object)

	const encryptingKeyCaptor = matchers.captor()
	const keyCaptor = matchers.captor()
	when(cryptoWrapperMock.encryptKeyWithVersionedKey(encryptingKeyCaptor.capture(), keyCaptor.capture())).thenDo((_) => ({
		encryptingKeyVersion: encryptingKeyCaptor.value.version,
		key: new Uint8Array(encryptingKeyCaptor.value.object.bits.concat(keyCaptor.value.bits)),
	}))

	return {
		userEncNewGroupKey: CURRENT_USER_GROUP_ENC_NEW_USER_AREA_GROUP_KEY,
		newGroupKeyEncPreviousGroupKey: NEW_USER_AREA_GROUP_ENC_CURRENT_USER_AREA_GROUP_KEY,
		newKey: NEW_GROUP_KEY,
		adminEncNewGroupKey: CURRENT_ADMIN_GROUP_ENC_NEW_USER_AREA_GROUP_KEY,
		currentAdminGroupKey: CURRENT_ADMIN_GROUP_KEY,
	}
}

function mockPrepareKeyForOtherMembers(user: User, adminKeyLoader: AdminKeyLoaderFacade, cryptoWrapperMock: CryptoWrapper) {
	when(adminKeyLoader.getGroupKeyViaAdminEncGKey(user.userGroup.group, cryptoUtils.parseKeyVersion(user.userGroup.groupKeyVersion))).thenResolve(
		OTHER_MEMBER_USER_GROUP_KEY.object,
	)
	// when(cryptoWrapperMock.encryptKey(OTHER_MEMBER_USER_GROUP_KEY.object, newGroupKey.object))
	const encryptingKeyCaptor = matchers.captor()
	const keyCaptor = matchers.captor()
	when(cryptoWrapperMock.encryptKey(encryptingKeyCaptor.capture(), keyCaptor.capture())).thenDo(
		(_) => new Uint8Array(encryptingKeyCaptor.value.bits.concat(keyCaptor.value.bits)),
	)
	return OTHER_USER_GROUP_ENC_NEW_SHARED_GROUP_KEY
}

type MockedKeyPairs = {
	decodedKeyPairs: PQKeyPairs
	decodedPublicKey: Versioned<PQPublicKeys>
	encryptedEccPrivKey: Uint8Array<ArrayBuffer>
	encryptedKyberPrivKey: Uint8Array<ArrayBuffer>
	encryptedPqKeyPairs: EncryptedPqKeyPairs
	encodedKyberPublicKey: Uint8Array<ArrayBuffer> // encoded as stored in the db
	encodedx25519PublicKey: Uint8Array<ArrayBuffer> // encoded as stored in the db
}

function mockGenerateKeyPairs(pqFacadeMock: PQFacade, cryptoWrapperMock: CryptoWrapper, ...newKeys: AesKey[]): Map<AesKey, MockedKeyPairs> {
	const results = new Map<AesKey, MockedKeyPairs>()
	for (const newKey of newKeys) {
		const newKeyPairs: PQKeyPairs = new PQKeyPairs(
			{
				publicKey: object<Uint8Array<ArrayBuffer>>(),
				privateKey: object<Uint8Array<ArrayBuffer>>(),
			},
			{
				publicKey: { raw: object<Uint8Array<ArrayBuffer>>() },
				privateKey: object<KyberPrivateKey>(),
			},
		)

		const encodedKyberPublicKey = object<Uint8Array<ArrayBuffer>>()
		const encodedx25519PublicKey = newKeyPairs.x25519KeyPair.publicKey // encoded and decoded ecc public keys are the same.

		const encryptedEccPrivKey: Uint8Array<ArrayBuffer> = object()
		when(cryptoWrapperMock.encryptX25519Key(newKey, newKeyPairs.x25519KeyPair.privateKey)).thenReturn(encryptedEccPrivKey)
		const encryptedKyberPrivKey: Uint8Array<ArrayBuffer> = object()
		when(cryptoWrapperMock.encryptKyberKey(newKey, newKeyPairs.kyberKeyPair.privateKey)).thenReturn(encryptedKyberPrivKey)
		when(cryptoWrapperMock.kyberPublicKeyToBytes(newKeyPairs.kyberKeyPair.publicKey)).thenReturn(encodedKyberPublicKey)

		const publicKey: Versioned<PQPublicKeys> = object()
		const pqPublicKey: PQPublicKeys = new PQPublicKeys(object(), object())
		publicKey.version = 1
		publicKey.object = pqPublicKey

		const encryptedPqKeyPairs: EncryptedPqKeyPairs = new EncryptedPqKeyPairs(
			newKeyPairs.x25519KeyPair.publicKey,
			newKeyPairs.kyberKeyPair.publicKey.raw,
			encryptedEccPrivKey,
			encryptedKyberPrivKey,
			null,
		)

		results.set(newKey, {
			decodedPublicKey: publicKey,
			decodedKeyPairs: newKeyPairs,
			encryptedEccPrivKey,
			encryptedKyberPrivKey,
			encryptedPqKeyPairs,
			encodedKyberPublicKey,
			encodedx25519PublicKey,
		})
		when(
			cryptoWrapperMock.decryptKeyPair(
				newKey,
				matchers.argThat((arg: EncryptedPqKeyPairs) => {
					return (
						arg.symEncPrivEccKey === encryptedEccPrivKey &&
						arg.symEncPrivKyberKey === encryptedKyberPrivKey &&
						arg.pubKyberKey === encodedKyberPublicKey &&
						arg.pubEccKey === encodedx25519PublicKey
					)
				}),
			),
		).thenReturn(newKeyPairs)
	}
	// we need to pass the first result separately because thenResolve's signature requires it
	const [first, ...rest] = Array.from(results.values())
	when(pqFacadeMock.generateKeyPairs()).thenResolve(first.decodedKeyPairs, ...rest.map((result) => result.decodedKeyPairs))

	return results
}

function verifyKeyPair(keyPair: KeyPair | null | undefined, mockedKeyPairs: MockedKeyPairs) {
	o(keyPair).notEquals(null)
	o(keyPair?.symEncPrivEccKey).deepEquals(mockedKeyPairs.encryptedEccPrivKey)
	o(keyPair?.pubEccKey).deepEquals(mockedKeyPairs.encodedx25519PublicKey)
	o(keyPair?.symEncPrivKyberKey).deepEquals(mockedKeyPairs.encryptedKyberPrivKey)
	o(keyPair?.pubKyberKey).deepEquals(mockedKeyPairs.encodedKyberPublicKey)
	o(keyPair?.symEncPrivRsaKey).equals(null)
	o(keyPair?.pubRsaKey).equals(null)
}

function verifyUserGroupKeyDataExceptAdminKey(userGroupKeyData: UserGroupKeyRotationData, generatedKeyPairs: Map<AesKey, MockedKeyPairs>) {
	o(userGroupKeyData.userGroupKeyVersion).deepEquals(String(NEW_USER_GROUP_KEY.version))
	o(userGroupKeyData.group).deepEquals(userGroupId)
	o(userGroupKeyData.authVerifier).deepEquals(AUTH_VERIFIER)
	o(userGroupKeyData.distributionKeyEncUserGroupKey).deepEquals(DISTRIBUTION_KEY_ENC_NEW_USER_GROUP_KEY)
	verifyKeyPair(userGroupKeyData.keyPair, generatedKeyPairs.get(NEW_USER_GROUP_KEY.object)!)
	o(userGroupKeyData.passphraseEncUserGroupKey).deepEquals(PW_ENC_NEW_USER_GROUP_KEY.key)
	o(userGroupKeyData.userGroupEncPreviousGroupKey).deepEquals(NEW_USER_GROUP_ENC_CURRENT_USER_GROUP_KEY.key)
}
