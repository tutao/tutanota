import o, { spy } from "@tutao/otest"
import { arrayEquals, assertNotNull, hexToUint8Array, neverNull, noOp, utf8Uint8ArrayToString } from "../../../../src/platform-kit/utils"
import { CryptoFacade } from "../../../../src/platform-kit/base/base-crypto/CryptoFacade.js"
import {
	CryptoProtocolVersion,
	EncryptionAuthStatus,
	EncryptionKeyVerificationState,
	PresentableKeyVerificationState,
} from "../../../../src/platform-kit/app-env"
import { asCryptoProtoocolVersion, BucketPermissionType } from "../../../../src/platform-kit/base/base-crypto/Constants.js"
import { elementIdPart, elementIdToId, getListId, idToElementId, isSameId, listIdPart, NULL_ENTITY, TypeModel } from "../../../../src/platform-kit/meta"
import { RestClient, restError } from "../../../../src/platform-kit/rest-client"
import { HttpMethod } from "../../../../src/platform-kit/rest-client/types"
import { EntityClient } from "../../../../src/platform-kit/network/EntityClient.js"
import {
	Aes,
	Aes256Key,
	AesCbcFacade,
	AesKey,
	cryptoUtils,
	CryptoWrapper,
	KeyEncryption,
	keyToUint8Array,
	KeyVersion,
	kyberPrivateKeyToBytes,
	kyberPublicKeyToBytes,
	PQKeyPairs,
	pqKeyPairsToPublicKeys,
	PQPublicKeys,
	PublicKeyIdentifierType,
	random,
	RsaPublicKey,
	rsaPublicKeyToHex,
	SymmetricCipherFacade,
	SymmetricCipherUtils,
	Versioned,
	X25519,
	X25519KeyPair,
	X25519PublicKey,
} from "../../../../src/platform-kit/crypto"
import { IServiceExecutor } from "../../../../src/platform-kit/network/ServiceRequest.js"
import { instance, matchers, object, verify, when } from "testdouble"
import { UserFacade } from "../../../../src/platform-kit/base/facades/UserFacade.js"
import { SessionKeyNotFoundError } from "../../../../src/platform-kit/crypto/error"
import { WASMKyberFacade } from "../../../../src/platform-kit/base/base-crypto/KyberFacade.js"
import { PQFacade } from "../../../../src/platform-kit/base/base-crypto/PQFacade.js"
import { encodePQMessage, PQBucketKeyEncapsulation } from "../../../../src/platform-kit/base/base-crypto/PQMessage.js"
import { clientInitializedTypeModelResolver, createTestEntity, instancePipelineFromTypeModelResolver } from "../../TestUtils.js"
import { RSA_TEST_KEYPAIR } from "../../api/worker/facades/RsaPqPerformanceTest.js"
import { DefaultEntityRestCache } from "../../../../src/applications/common/api/worker/rest/DefaultEntityRestCache.js"
import { AsymmetricCryptoFacade } from "../../../../src/platform-kit/base/base-crypto/AsymmetricCryptoFacade.js"
import { VerifiedPublicEncryptionKey } from "../../../../src/platform-kit/base/facades/lazy/KeyVerificationFacade"
import { KeyLoaderFacade } from "../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
import PublicEncryptionKeyProvider from "../../../../src/platform-kit/base/base-crypto/PublicEncryptionKeyProvider.js"
import { KeyRotationFacade } from "../../../../src/platform-kit/base/base-crypto/KeyRotationFacade.js"
import { EncryptedParsedInstance, EntityAdapter, InstancePipeline, TypeModelResolver } from "../../../../src/platform-kit/instance-pipeline"
import { KeyVerificationMismatchError } from "../../../../src/platform-kit/network/error/KeyVerificationMismatchError"
import { loadLibOQSWASM } from "../../crypto/WebAssemblyTestUtils"
import { createMailAddress, FileTypeRef, Mail, MailAddressTypeRef, MailDetailsBlobTypeRef, MailTypeRef } from "@tutao/entities/tutanota"
import {
	AccountingInfoTypeRef,
	BucketKey,
	BucketKeyTypeRef,
	BucketPermissionTypeRef,
	BucketTypeRef,
	createBucket,
	createBucketKey,
	createInstanceSessionKey,
	createTypeInfo,
	CustomerAccountTerminationRequestTypeRef,
	Group,
	GroupKeysRefTypeRef,
	GroupMembershipTypeRef,
	GroupTypeRef,
	InstanceSessionKey,
	InstanceSessionKeyTypeRef,
	KeyPair,
	KeyPairTypeRef,
	PermissionTypeRef,
	TypeInfoTypeRef,
	UpdatePermissionKeyData,
	UpdatePermissionKeyService_POST,
	User,
	UserTypeRef,
} from "@tutao/entities/sys"
import { InstanceSessionKeysCache } from "../../../../src/platform-kit/base/base-crypto/persistence/InstanceSessionKeysCache.js"
import { ProcessingState } from "../../../../src/entities/tutanota/Utils"
import { GroupType, PermissionType } from "../../../../src/entities/sys/Utils"
import { CacheManager } from "../../../../src/platform-kit/base/base-crypto/persistence/CacheManager"
import { InstanceDirection, ParsedValue } from "../../../../src/platform-kit/instance-pipeline/ParsedValue"
import { changeInstanceDirection } from "../../instance-pipeline/InstancePipelineTestUtils"
import { InstanceKeyProviderMaker } from "../../../../src/platform-kit/base/base-crypto/InstanceKeyProviderMaker"
import { AeadFacade } from "@tutao/crypto/aead-facade"
import { SymmetricKeyDeriver } from "@tutao/crypto/symmetric-key-deriver"

const { anything, argThat } = matchers

const kyberFacade = new WASMKyberFacade(random, await loadLibOQSWASM())
const symmetricCipherUtils = new SymmetricCipherUtils(random)
const symmetricCipherFacade = new SymmetricCipherFacade(
	new AesCbcFacade(),
	new AeadFacade(symmetricCipherUtils),
	new SymmetricKeyDeriver(),
	symmetricCipherUtils,
)
const aes = new Aes(symmetricCipherFacade)
const keyEncryption = new KeyEncryption(symmetricCipherFacade, aes)
const x25519 = new X25519(random)
const cryptoWrapper = new CryptoWrapper(symmetricCipherUtils, aes, keyEncryption, x25519)
const pqFacade: PQFacade = new PQFacade(kyberFacade, cryptoWrapper, x25519)
let publicEncryptionKeyProvider: PublicEncryptionKeyProvider

/**
 * Helper to have all the mocked items available in the test case.
 */
type TestUser = {
	user: User
	name: string
	userGroup: Group
	mailGroup: Group
	adminGroup: Group
	userGroupKey: AesKey
	mailGroupKey: AesKey
	adminGroupKey: AesKey
}

const senderAddress = "hello@tutao.de"

o.spec("CryptoFacadeTest", function () {
	let restClient: RestClient

	let instancePipeline: InstancePipeline

	let serviceExecutor: IServiceExecutor
	let entityClient: EntityClient
	let crypto: CryptoFacade
	let userFacade: UserFacade
	let keyLoaderFacade: KeyLoaderFacade
	let cache: DefaultEntityRestCache
	let asymmetricCryptoFacade: AsymmetricCryptoFacade
	let keyRotationFacade: KeyRotationFacade
	let typeModelResolver: TypeModelResolver
	let instanceSessionKeysCache: InstanceSessionKeysCache
	let instanceKeyProviderMaker: InstanceKeyProviderMaker

	async function prepareBucketKeyInstance(
		bucketEncMailSessionKey: Uint8Array<ArrayBuffer>,
		fileSessionKeys: Array<AesKey>,
		bk: AesKey,
		pubEncBucketKey: Uint8Array<ArrayBuffer>,
		recipientUser: TestUser,
		mail: Mail,
		senderPubEccKey: Versioned<X25519PublicKey> | undefined,
		recipientKeyVersion: NumberString,
		protocolVersion: CryptoProtocolVersion,
		asymmetricCryptoFacade: AsymmetricCryptoFacade,
	) {
		const MailTypeModel = await typeModelResolver.resolveClientTypeReference(MailTypeRef)

		const mailInstanceSessionKey = createTestEntity(InstanceSessionKeyTypeRef, {
			typeInfo: createTestEntity(TypeInfoTypeRef, {
				application: MailTypeModel.app,
				typeId: String(MailTypeModel.id),
			}),
			symEncSessionKey: bucketEncMailSessionKey,
			instanceList: "mailListId",
			instanceId: "mailId",
		})
		const FileTypeModel = await typeModelResolver.resolveClientTypeReference(FileTypeRef)
		const bucketEncSessionKeys = fileSessionKeys.map((fileSessionKey, index) => {
			return createTestEntity(InstanceSessionKeyTypeRef, {
				typeInfo: createTestEntity(TypeInfoTypeRef, {
					application: FileTypeModel.app,
					typeId: String(FileTypeModel.id),
				}),
				symEncSessionKey: keyEncryption.encryptKey(bk, fileSessionKey),
				instanceList: "fileListId",
				instanceId: "fileId" + (index + 1),
			})
		})
		bucketEncSessionKeys.push(mailInstanceSessionKey)

		const bucketKey = createTestEntity(BucketKeyTypeRef, {
			pubEncBucketKey,
			keyGroup: elementIdToId(recipientUser.userGroup._id),
			bucketEncSessionKeys: bucketEncSessionKeys,
			recipientKeyVersion,
			senderKeyVersion: senderPubEccKey != null ? senderPubEccKey.version.toString() : "0",
			protocolVersion,
		})

		when(
			asymmetricCryptoFacade.loadKeyPairAndDecryptSymKey(
				assertNotNull(bucketKey.keyGroup),
				cryptoUtils.parseKeyVersion(bucketKey.recipientKeyVersion),
				asCryptoProtoocolVersion(bucketKey.protocolVersion),
				pubEncBucketKey,
				anything(),
			),
		).thenResolve({ decryptedAesKey: bk, senderIdentityPubKey: senderPubEccKey?.object ?? null })

		mail.bucketKey = bucketKey
	}

	o.before(function () {
		restClient = object()
		when(restClient.request(anything(), anything(), anything())).thenResolve(undefined)
		userFacade = object()
		cache = object()
	})

	o.beforeEach(function () {
		serviceExecutor = object()
		entityClient = object()
		asymmetricCryptoFacade = object()
		publicEncryptionKeyProvider = object()
		keyLoaderFacade = object()
		keyRotationFacade = object()
		typeModelResolver = clientInitializedTypeModelResolver()
		instancePipeline = instancePipelineFromTypeModelResolver(random, symmetricCipherFacade, typeModelResolver)
		instanceSessionKeysCache = object()
		instanceKeyProviderMaker = object()

		crypto = new CryptoFacade(
			userFacade,
			entityClient,
			restClient,
			serviceExecutor,
			instancePipeline,
			async () => cache as unknown as CacheManager,
			keyLoaderFacade,
			asymmetricCryptoFacade,
			publicEncryptionKeyProvider,
			instanceSessionKeysCache,
			cryptoWrapper,
			() => keyRotationFacade,
			typeModelResolver,
			async () => {
				noOp()
			},
			instanceKeyProviderMaker,
			symmetricCipherUtils,
			aes,
			keyEncryption,
		)
	})

	o.spec("instance was made unencrypted", function () {
		o.beforeEach(function () {
			typeModelResolver = object()

			when(typeModelResolver.resolveServerTypeReference(AccountingInfoTypeRef)).thenResolve({
				associations: {},
				encrypted: false,
				values: {},
			})
			instancePipeline = instancePipelineFromTypeModelResolver(random, symmetricCipherFacade, typeModelResolver)

			crypto = new CryptoFacade(
				userFacade,
				entityClient,
				restClient,
				serviceExecutor,
				instancePipeline,
				async () => cache as unknown as CacheManager,
				keyLoaderFacade,
				asymmetricCryptoFacade,
				publicEncryptionKeyProvider,
				instanceSessionKeysCache,
				cryptoWrapper,
				() => keyRotationFacade,
				typeModelResolver,
				async () => {
					noOp()
				},
				instanceKeyProviderMaker,
				symmetricCipherUtils,
				aes,
				keyEncryption,
			)
		})
		o("resolve session key: AccountingInfo no _ownerEncSessionKey", async function () {
			const accountingInfo = createTestEntity(AccountingInfoTypeRef)

			o(await crypto.resolveSessionKey(accountingInfo)).equals(null)
		})

		o("resolve session key: AccountingInfo", async function () {
			const user = createTestUser("Bob", entityClient)
			configureLoggedInUser(user, userFacade, keyLoaderFacade)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const accountingInfo = createTestEntity(AccountingInfoTypeRef, {
				_ownerEncSessionKey: keyEncryption.encryptKey(user.adminGroupKey, sk),
				_ownerGroup: elementIdToId(user.adminGroup._id),
				_ownerKeyVersion: user.adminGroup.groupKeyVersion,
				bucketKey: null,
			})

			o(await crypto.resolveSessionKey(accountingInfo)).deepEquals(sk)
		})
	})

	o("resolve session key: unencrypted instance", async function () {
		const customerAccountTerminationRequest = createTestEntity(CustomerAccountTerminationRequestTypeRef)

		o(await crypto.resolveSessionKey(customerAccountTerminationRequest)).equals(null)
	})

	o("resolve session key: _ownerEncSessionKey instance.", async function () {
		const recipientUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientUser, userFacade, keyLoaderFacade)
		const sk = symmetricCipherUtils.aes256RandomKey()
		const mail = createTestEntity(MailTypeRef, {
			_ownerEncSessionKey: recipientUser.mailGroupKey ? keyEncryption.encryptKey(recipientUser.mailGroupKey, sk) : null,
			_ownerGroup: elementIdToId(recipientUser.mailGroup._id),
			_ownerKeyVersion: recipientUser.mailGroup.groupKeyVersion,
			bucketKey: null,
		})
		const sessionKey: AesKey = neverNull(await crypto.resolveSessionKey(mail))
		verify(instanceSessionKeysCache.delete(mail), { times: 1 })
		o(sessionKey).deepEquals(sk)
	})

	o("resolve session key: _ownerEncSessionKey instance, fetches correct version.", async function () {
		const recipientUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientUser, userFacade, keyLoaderFacade)

		const sk = symmetricCipherUtils.aes256RandomKey()
		const groupKey_v1 = symmetricCipherUtils.aes256RandomKey()
		when(keyLoaderFacade.loadSymGroupKey(elementIdToId(recipientUser.mailGroup._id), 1, null)).thenResolve(groupKey_v1)

		const mail = createTestEntity(MailTypeRef, {
			_ownerGroup: elementIdToId(recipientUser.mailGroup._id),
			_ownerEncSessionKey: keyEncryption.encryptKey(groupKey_v1, sk),
			_ownerKeyVersion: "1",
		})
		const sessionKey: AesKey = neverNull(await crypto.resolveSessionKey(mail))
		o(sessionKey).deepEquals(sk)
	})

	const protocolVersion = CryptoProtocolVersion.TUTA_CRYPT
	o("resolve session key: rsa public key decryption of session key.", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const recipientUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientUser, userFacade, keyLoaderFacade)

		let confidential = true
		let sk = symmetricCipherUtils.aes256RandomKey()
		let bk = symmetricCipherUtils.aes256RandomKey()
		let privateKey = RSA_TEST_KEYPAIR.privateKey
		let publicKey = RSA_TEST_KEYPAIR.publicKey
		const keyPair = createTestEntity(KeyPairTypeRef, {
			_id: "keyPairId",
			symEncPrivRsaKey: keyEncryption.encryptRsaKey(recipientUser.userGroupKey, privateKey),
			pubRsaKey: hexToUint8Array(rsaPublicKeyToHex(RSA_TEST_KEYPAIR.publicKey)),
		})
		recipientUser.userGroup.currentKeys = keyPair

		const mail = createTestEntity(MailTypeRef, {
			confidential,
			_ownerGroup: elementIdToId(recipientUser.mailGroup._id),
			_permissions: "permissionListId",
		})

		const bucket = createTestEntity(BucketTypeRef, {
			bucketPermissions: "bucketPermissionListId",
		})
		const permission = createTestEntity(PermissionTypeRef, {
			_id: ["permissionListId", "permissionId"],
			_ownerGroup: elementIdToId(recipientUser.userGroup._id),
			bucketEncSessionKey: keyEncryption.encryptKey(bk, sk),
			bucket,
			type: PermissionType.Public,
		})
		const pubEncBucketKey = object<Uint8Array<ArrayBuffer>>()
		const bucketPermission = createTestEntity(BucketPermissionTypeRef, {
			_id: ["bucketPermissionListId", "bucketPermissionId"],
			_ownerGroup: elementIdToId(recipientUser.userGroup._id),
			type: BucketPermissionType.Public,
			group: elementIdToId(recipientUser.userGroup._id),
			pubEncBucketKey,
			protocolVersion: protocolVersion,
			pubKeyVersion: "0",
		})

		when(
			asymmetricCryptoFacade.loadKeyPairAndDecryptSymKey(
				assertNotNull(bucketPermission.group),
				cryptoUtils.parseKeyVersion(bucketPermission.pubKeyVersion!),
				protocolVersion,
				pubEncBucketKey,
				anything(),
			),
		).thenResolve({ decryptedAesKey: bk, senderIdentityPubKey: null })
		when(entityClient.loadAll(BucketPermissionTypeRef, getListId(bucketPermission))).thenResolve([bucketPermission])
		when(entityClient.loadAll(PermissionTypeRef, getListId(permission))).thenResolve([permission])
		when(
			serviceExecutor.execute(
				UpdatePermissionKeyService_POST,
				argThat((p: UpdatePermissionKeyData) => {
					return isSameId(p.permission, permission._id) && isSameId(p.bucketPermission, bucketPermission._id)
				}),
				null,
			),
		).thenResolve(NULL_ENTITY)

		const sessionKey = neverNull(await crypto.resolveSessionKey(mail))

		o(sessionKey).deepEquals(sk)
	})

	o("resolve session key: pq public key decryption of session key.", async function () {
		o.timeout(500) // in CI or with debugging it can take a while

		const recipientTestUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientTestUser, userFacade, keyLoaderFacade)

		let pqKeyPairs = await pqFacade.generateKeyPairs()

		const senderIdentityKeyPair = x25519.generateX25519KeyPair()

		// configure test mail
		let sk = symmetricCipherUtils.aes256RandomKey()
		let bk = symmetricCipherUtils.aes256RandomKey()

		const mail = createTestEntity(MailTypeRef, {
			_permissions: "permissionListId",
			_ownerGroup: elementIdToId(recipientTestUser.mailGroup._id),
			confidential: true,
		})
		const bucket = createBucket({
			bucketPermissions: "bucketPermissionListId",
		})
		const permission = createTestEntity(PermissionTypeRef, {
			_format: "",
			listElementApplication: null,
			listElementTypeId: null,
			ops: null,
			symEncSessionKey: null,
			symKeyVersion: null,
			_id: ["permissionListId", "permissionId"],
			_ownerGroup: elementIdToId(recipientTestUser.mailGroup._id),
			bucketEncSessionKey: keyEncryption.encryptKey(bk, sk),
			bucket,
			type: PermissionType.Public,
			_ownerEncSessionKey: null,
			_ownerKeyVersion: null,
			_permissions: "p_id",
			group: null,
		})
		const pubEncBucketKey = await pqFacade.encapsulateAndEncode(
			senderIdentityKeyPair,
			x25519.generateX25519KeyPair(),
			pqKeyPairsToPublicKeys(pqKeyPairs),
			keyToUint8Array(bk),
		)
		const protocolVersion = CryptoProtocolVersion.RSA
		const bucketPermission = createTestEntity(BucketPermissionTypeRef, {
			_id: ["bucketPermissionListId", "bucketPermissionId"],
			_format: "",
			_permissions: "",
			_ownerGroup: elementIdToId(recipientTestUser.mailGroup._id),
			type: BucketPermissionType.Public,
			group: elementIdToId(recipientTestUser.userGroup._id),
			pubEncBucketKey,
			senderKeyVersion: "0",
			ownerEncBucketKey: null,
			ownerKeyVersion: null,
			protocolVersion,
			pubKeyVersion: "0",
			symEncBucketKey: null,
			symKeyVersion: null,
		})

		when(
			asymmetricCryptoFacade.loadKeyPairAndDecryptSymKey(
				assertNotNull(bucketPermission.group),
				cryptoUtils.parseKeyVersion(bucketPermission.pubKeyVersion!),
				protocolVersion,
				pubEncBucketKey,
				anything(),
			),
		).thenResolve({ decryptedAesKey: bk, senderIdentityPubKey: senderIdentityKeyPair.publicKey })

		when(userFacade.createAuthHeaders()).thenReturn({})
		when(restClient.request(anything(), HttpMethod.PATCH, anything())).thenResolve(undefined)
		when(entityClient.loadAll(BucketPermissionTypeRef, getListId(bucketPermission))).thenResolve([bucketPermission])
		when(entityClient.loadAll(PermissionTypeRef, getListId(permission))).thenResolve([permission])

		const sessionKey = neverNull(await crypto.resolveSessionKey(mail))

		o(sessionKey).deepEquals(sk)
	})

	o("resolve session key: pq public key decryption of session key, fetches correct recipient key version", async function () {
		o.timeout(500) // in CI or with debugging it can take a while

		const recipientTestUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientTestUser, userFacade, keyLoaderFacade)

		const pqKeyPairs_v1 = await pqFacade.generateKeyPairs()

		const senderIdentityKeyPair = x25519.generateX25519KeyPair()

		// configure test mail
		const sk = symmetricCipherUtils.aes256RandomKey()
		const bk = symmetricCipherUtils.aes256RandomKey()

		const mail = createTestEntity(MailTypeRef, {
			_ownerGroup: elementIdToId(recipientTestUser.mailGroup._id),
			confidential: true,
			_permissions: "permissionListId",
		})
		const bucket = createBucket({
			bucketPermissions: "bucketPermissionListId",
		})
		const permission = createTestEntity(PermissionTypeRef, {
			_format: "",
			listElementApplication: null,
			listElementTypeId: null,
			ops: null,
			symEncSessionKey: null,
			symKeyVersion: null,
			_id: ["permissionListId", "permissionId"],
			_ownerGroup: elementIdToId(recipientTestUser.mailGroup._id),
			bucketEncSessionKey: keyEncryption.encryptKey(bk, sk),
			bucket,
			type: PermissionType.Public,
			_ownerEncSessionKey: null,
			_ownerKeyVersion: null,
			_permissions: "p_id",
			group: null,
		})
		const pubEncBucketKey = await pqFacade.encapsulateAndEncode(
			senderIdentityKeyPair,
			x25519.generateX25519KeyPair(),
			pqKeyPairsToPublicKeys(pqKeyPairs_v1),
			keyToUint8Array(bk),
		)
		const protocolVersion = CryptoProtocolVersion.RSA
		const bucketPermission = createTestEntity(BucketPermissionTypeRef, {
			_id: ["bucketPermissionListId", "bucketPermissionId"],
			_format: "",
			_permissions: "",
			_ownerGroup: elementIdToId(recipientTestUser.mailGroup._id),
			type: BucketPermissionType.Public,
			group: elementIdToId(recipientTestUser.userGroup._id),
			pubEncBucketKey,
			senderKeyVersion: "0",
			ownerEncBucketKey: null,
			ownerKeyVersion: null,
			protocolVersion: "0",
			pubKeyVersion: "1",
			symEncBucketKey: null,
			symKeyVersion: null,
		})

		when(
			asymmetricCryptoFacade.loadKeyPairAndDecryptSymKey(
				assertNotNull(bucketPermission.group),
				cryptoUtils.parseKeyVersion(bucketPermission.pubKeyVersion!),
				protocolVersion,
				pubEncBucketKey,
				anything(),
			),
		).thenResolve({ decryptedAesKey: bk, senderIdentityPubKey: senderIdentityKeyPair.publicKey })
		when(userFacade.createAuthHeaders()).thenReturn({})
		when(restClient.request(anything(), HttpMethod.PATCH, anything())).thenResolve(undefined)
		when(entityClient.loadAll(BucketPermissionTypeRef, getListId(bucketPermission))).thenResolve([bucketPermission])
		when(entityClient.loadAll(PermissionTypeRef, getListId(permission))).thenResolve([permission])

		const sessionKey = neverNull(await crypto.resolveSessionKey(mail))

		o(sessionKey).deepEquals(sk)
	})

	o("resolve session key: pq public key decryption of session key using bucketKey", async function () {
		o.timeout(500) // in CI or with debugging it can take a while

		let confidential = true

		const recipientTestUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientTestUser, userFacade, keyLoaderFacade)

		const pqKeyPairs_v1 = await pqFacade.generateKeyPairs()

		const senderIdentityKeyPair = x25519.generateX25519KeyPair()

		// configure test mail
		const sk = symmetricCipherUtils.aes256RandomKey()
		const bk = symmetricCipherUtils.aes256RandomKey()

		let mail = createTestEntity(MailTypeRef, {
			_id: ["mailListId", "mailId"],
			_ownerGroup: elementIdToId(recipientTestUser.mailGroup._id),
			confidential,
			mailDetails: ["mailDetailsArchiveId", "mailDetailsId"],
			sender: createTestEntity(MailAddressTypeRef, {
				address: senderAddress,
				name: "sender name",
			}),
		})

		const bucketEncMailSessionKey = keyEncryption.encryptKey(bk, sk)
		const pubEncBucketKey = await pqFacade.encapsulateAndEncode(
			senderIdentityKeyPair,
			x25519.generateX25519KeyPair(),
			pqKeyPairsToPublicKeys(pqKeyPairs_v1),
			keyToUint8Array(bk),
		)

		const senderKeyVersion = 1
		await prepareBucketKeyInstance(
			bucketEncMailSessionKey,
			[],
			bk,
			pubEncBucketKey,
			recipientTestUser,
			mail,
			{
				object: senderIdentityKeyPair.publicKey,
				version: senderKeyVersion,
			},
			"1",
			protocolVersion,
			asymmetricCryptoFacade,
		)

		when(asymmetricCryptoFacade.decryptSymKeyWithAnyKeyPair(pqKeyPairs_v1, protocolVersion, pubEncBucketKey)).thenResolve({
			decryptedAesKey: bk,
			senderIdentityPubKey: senderIdentityKeyPair.publicKey,
		})
		when(userFacade.createAuthHeaders()).thenReturn({})
		when(restClient.request(anything(), HttpMethod.PATCH, anything())).thenResolve(undefined)
		when(
			asymmetricCryptoFacade.authenticateSender(
				{
					identifier: senderAddress,
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				},
				senderIdentityKeyPair.publicKey,
				senderKeyVersion,
			),
		).thenResolve({
			authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
			verificationState: PresentableKeyVerificationState.SECURE,
		})

		const sessionKey = neverNull(await crypto.resolveSessionKey(mail))

		verify(instanceSessionKeysCache.put(mail, anything()), { times: 1 })
		o(sessionKey).deepEquals(sk)
	})

	o("enforceSessionKeyUpdateIfNeeded: _ownerEncSessionKey already defined", async function () {
		const files = [createTestEntity(FileTypeRef, { _ownerEncSessionKey: new Uint8Array() })]
		const mail = createTestEntity(MailTypeRef, { bucketKey: null })

		await crypto.enforceSessionKeyUpdateIfNeeded(mail, files)

		verify(crypto.postUpdateSessionKeysService(anything()), { times: 0 })
		verify(cache.deleteFromCacheIfExists(anything(), anything(), anything()), { times: 0 })
	})

	o("enforceSessionKeyUpdateIfNeeded: _ownerEncSessionKey missing", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const files = [
			createTestEntity(FileTypeRef, { _id: ["listId", "1"], _ownerEncSessionKey: new Uint8Array() }),
			createTestEntity(FileTypeRef, { _id: ["listId", "2"], _ownerEncSessionKey: null }),
		]

		const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest()
		const bucketKey = assertNotNull(testData.mail.bucketKey)

		when(
			asymmetricCryptoFacade.authenticateSender(
				{
					identifier: senderAddress,
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				},
				testData.senderIdentityKeyPair.publicKey,
				anything(),
			),
		).thenResolve({
			authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
			verificationState: PresentableKeyVerificationState.SECURE,
		})

		await crypto.enforceSessionKeyUpdateIfNeeded(testData.mail, files)
		verify(crypto.postUpdateSessionKeysService(anything()), { times: 1 })
		verify(cache.deleteFromCacheIfExists(FileTypeRef, "listId", "2"))
	})

	o("encryptBucketKeyForInternalRecipient with existing PQKeys for sender and recipient", async function () {
		let recipientMailAddress = "bob@tutanota.com"
		let senderGroupKey = symmetricCipherUtils.aes256RandomKey()
		let bk = symmetricCipherUtils.aes256RandomKey()

		const recipientKeyPairs = await pqFacade.generateKeyPairs()

		const recipientKeyPair = createTestEntity(KeyPairTypeRef, {
			_id: "recipientKeyPairId",
			pubEccKey: recipientKeyPairs.x25519KeyPair.publicKey,
			symEncPrivEccKey: null,
			pubKyberKey: kyberPublicKeyToBytes(recipientKeyPairs.kyberKeyPair.publicKey),
			symEncPrivKyberKey: null,
			pubRsaKey: null,
			symEncPrivRsaKey: null,
			signature: null,
		})

		const senderKeyPairs = await pqFacade.generateKeyPairs()

		const senderKeyPair = createTestEntity(KeyPairTypeRef, {
			_id: "senderKeyPairId",
			pubRsaKey: null,
			symEncPrivRsaKey: null,
			pubEccKey: senderKeyPairs.x25519KeyPair.publicKey,
			symEncPrivEccKey: aes.aesEncrypt(senderGroupKey, senderKeyPairs.x25519KeyPair.privateKey),
			pubKyberKey: kyberPublicKeyToBytes(senderKeyPairs.kyberKeyPair.publicKey),
			symEncPrivKyberKey: aes.aesEncrypt(senderGroupKey, kyberPrivateKeyToBytes(senderKeyPairs.kyberKeyPair.privateKey)),
			signature: null,
		})

		const senderUserGroup = createTestEntity(GroupTypeRef, {
			_format: "",
			_ownerGroup: "",
			_permissions: "",
			admin: "admin1",
			adminGroupEncGKey: null,
			adminGroupKeyVersion: null,
			archives: [],
			customer: "customer1",
			enabled: false,
			external: false,
			groupInfo: ["", ""],
			invitations: "",
			members: "",
			storageCounter: "counter1",
			type: "",
			user: "user1",
			_id: idToElementId("userGroupId"),
			currentKeys: senderKeyPair,
			groupKeyVersion: "0",
			formerGroupKeys: createTestEntity(GroupKeysRefTypeRef),
			pubAdminGroupEncGKey: null,
			identityKeyPair: null,
		})

		const notFoundRecipients = []
		const keyVerificationMismatchRecipients = []
		const pqEncapsulation: PQBucketKeyEncapsulation = {
			kyberCipherText: new Uint8Array([1]),
			kekEncBucketKey: new Uint8Array([2]),
		}

		const encodedPqMessage: Uint8Array<ArrayBuffer> = encodePQMessage({
			senderIdentityPubKey: senderKeyPair.pubEccKey!,
			ephemeralPubKey: senderKeyPair.pubEccKey!,
			encapsulation: pqEncapsulation,
		})

		const recipientPublicKeys: Versioned<PQPublicKeys> = {
			version: 0,
			object: new PQPublicKeys(recipientKeyPair.pubEccKey!, {
				raw: recipientKeyPair.pubKyberKey!,
			}),
		}
		const loadedPublicKey: VerifiedPublicEncryptionKey = {
			publicEncryptionKey: recipientPublicKeys,
			verificationState: EncryptionKeyVerificationState.NO_ENTRY,
		}
		when(publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey(anything())).thenResolve(loadedPublicKey)
		when(asymmetricCryptoFacade.asymEncryptSymKey(bk, recipientPublicKeys, elementIdToId(senderUserGroup._id))).thenResolve({
			recipientKeyVersion: recipientPublicKeys.version,
			senderKeyVersion: cryptoUtils.parseKeyVersion(senderUserGroup.groupKeyVersion),
			pubEncSymKeyBytes: encodedPqMessage,
			cryptoProtocolVersion: CryptoProtocolVersion.TUTA_CRYPT,
		})

		const pubEncRecipientKeyData = assertNotNull(
			await crypto.encryptBucketKeyForInternalRecipientMailAddress(
				elementIdToId(senderUserGroup._id),
				bk,
				recipientMailAddress,
				notFoundRecipients,
				keyVerificationMismatchRecipients,
			),
		).pubEncRecipientKeyData!

		o(pubEncRecipientKeyData.recipientKeyVersion).equals("0")
		o(pubEncRecipientKeyData.protocolVersion).equals(CryptoProtocolVersion.TUTA_CRYPT)
		o(pubEncRecipientKeyData.recipientIdentifier).equals(recipientMailAddress)
		o(pubEncRecipientKeyData.recipientIdentifierType).equals(PublicKeyIdentifierType.MAIL_ADDRESS)
		o(pubEncRecipientKeyData.pubEncSymKey).deepEquals(encodedPqMessage)
		verify(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: recipientMailAddress,
			}),
			{ times: 1 },
		)
	})

	o("encryptBucketKeyForInternalRecipient with recipient group identifier", async function () {
		const recipientGroupId = "someRecipientGroupid"
		const recipientPubKeyIdentifier = { identifier: recipientGroupId, identifierType: PublicKeyIdentifierType.GROUP_ID }
		const senderGroupKey = symmetricCipherUtils.aes256RandomKey()
		const bk = symmetricCipherUtils.aes256RandomKey()

		const recipientKeyPairs = await pqFacade.generateKeyPairs()

		const recipientKeyPair = createTestEntity(KeyPairTypeRef, {
			_id: "recipientKeyPairId",
			pubEccKey: recipientKeyPairs.x25519KeyPair.publicKey,
			symEncPrivEccKey: null,
			pubKyberKey: kyberPublicKeyToBytes(recipientKeyPairs.kyberKeyPair.publicKey),
			symEncPrivKyberKey: null,
			pubRsaKey: null,
			symEncPrivRsaKey: null,
			signature: null,
		})

		const senderKeyPairs = await pqFacade.generateKeyPairs()

		const senderKeyPair = createTestEntity(KeyPairTypeRef, {
			_id: "senderKeyPairId",
			pubRsaKey: null,
			symEncPrivRsaKey: null,
			pubEccKey: senderKeyPairs.x25519KeyPair.publicKey,
			symEncPrivEccKey: aes.aesEncrypt(senderGroupKey, senderKeyPairs.x25519KeyPair.privateKey),
			pubKyberKey: kyberPublicKeyToBytes(senderKeyPairs.kyberKeyPair.publicKey),
			symEncPrivKyberKey: aes.aesEncrypt(senderGroupKey, kyberPrivateKeyToBytes(senderKeyPairs.kyberKeyPair.privateKey)),
			signature: null,
		})

		const senderUserGroup = createTestEntity(GroupTypeRef, {
			_format: "",
			_ownerGroup: "",
			_permissions: "",
			admin: "admin1",
			adminGroupEncGKey: null,
			adminGroupKeyVersion: null,
			archives: [],
			customer: "customer1",
			enabled: false,
			external: false,
			groupInfo: ["", ""],
			invitations: "",
			members: "",
			storageCounter: "counter1",
			type: "",
			user: "user1",
			_id: idToElementId("userGroupId"),
			currentKeys: senderKeyPair,
			groupKeyVersion: "0",
			formerGroupKeys: createTestEntity(GroupKeysRefTypeRef),
			pubAdminGroupEncGKey: null,
			identityKeyPair: null,
		})

		const notFoundRecipients = []
		const keyVerificationMismatchRecipients = []
		const pqEncapsulation: PQBucketKeyEncapsulation = {
			kyberCipherText: new Uint8Array([1]),
			kekEncBucketKey: new Uint8Array([2]),
		}

		const encodedPqMessage: Uint8Array<ArrayBuffer> = encodePQMessage({
			senderIdentityPubKey: senderKeyPair.pubEccKey!,
			ephemeralPubKey: senderKeyPair.pubEccKey!,
			encapsulation: pqEncapsulation,
		})

		const recipientPublicKeys: Versioned<PQPublicKeys> = {
			version: 0,
			object: new PQPublicKeys(recipientKeyPair.pubEccKey!, {
				raw: recipientKeyPair.pubKyberKey!,
			}),
		}
		const loadedPublicKey: VerifiedPublicEncryptionKey = {
			publicEncryptionKey: recipientPublicKeys,
			verificationState: EncryptionKeyVerificationState.NO_ENTRY,
		}
		when(publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey(anything())).thenResolve(loadedPublicKey)
		when(asymmetricCryptoFacade.asymEncryptSymKey(bk, recipientPublicKeys, elementIdToId(senderUserGroup._id))).thenResolve({
			recipientKeyVersion: recipientPublicKeys.version,
			senderKeyVersion: cryptoUtils.parseKeyVersion(senderUserGroup.groupKeyVersion),
			pubEncSymKeyBytes: encodedPqMessage,
			cryptoProtocolVersion: CryptoProtocolVersion.TUTA_CRYPT,
		})

		const pubEncRecipientKeyData = assertNotNull(
			await crypto.encryptBucketKeyForInternalRecipient(
				elementIdToId(senderUserGroup._id),
				bk,
				recipientPubKeyIdentifier,
				notFoundRecipients,
				keyVerificationMismatchRecipients,
			),
		).pubEncRecipientKeyData!

		o(pubEncRecipientKeyData.recipientKeyVersion).equals("0")
		o(pubEncRecipientKeyData.protocolVersion).equals(CryptoProtocolVersion.TUTA_CRYPT)
		o(pubEncRecipientKeyData.recipientIdentifier).equals(recipientPubKeyIdentifier.identifier)
		o(pubEncRecipientKeyData.recipientIdentifierType).equals(recipientPubKeyIdentifier.identifierType)
		o(pubEncRecipientKeyData.pubEncSymKey).deepEquals(encodedPqMessage)
		verify(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.GROUP_ID,
				identifier: recipientGroupId,
			}),
			{ times: 1 },
		)
	})

	o("encryptBucketKeyForInternalRecipient with existing PQKeys for sender", async () => {
		let recipientMailAddress = "bob@tutanota.com"
		let bk = symmetricCipherUtils.aes256RandomKey()

		let senderMailAddress = "alice@tutanota.com"

		const senderKeyPair: KeyPair = object()

		const senderUserGroup = createTestEntity(GroupTypeRef, {
			_id: idToElementId("userGroupId"),
			currentKeys: senderKeyPair,
			groupKeyVersion: "0",
			_permissions: "",
			admin: null,
			adminGroupEncGKey: null,
			adminGroupKeyVersion: null,
			archives: [],
			customer: null,
			enabled: false,
			external: false,
			groupInfo: ["", ""],
			invitations: "",
			members: "",
			storageCounter: null,
			type: "",
			user: null,
			formerGroupKeys: createTestEntity(GroupKeysRefTypeRef),
			pubAdminGroupEncGKey: null,
			identityKeyPair: null,
		})

		const notFoundRecipients = []
		const keyVerificationMismatchRecipients = []

		const recipientPublicKeys: Versioned<RsaPublicKey> = {
			version: 0,
			object: object(),
		}
		const loadedRecipientPublicKey: VerifiedPublicEncryptionKey = {
			publicEncryptionKey: recipientPublicKeys,
			verificationState: EncryptionKeyVerificationState.NO_ENTRY,
		}
		when(publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey(anything())).thenResolve(loadedRecipientPublicKey)

		const senderPublicKeys: Versioned<PQPublicKeys> = {
			version: 0,
			object: object(),
		}
		const loadedSenderPublicKey: VerifiedPublicEncryptionKey = {
			publicEncryptionKey: senderPublicKeys,
			verificationState: EncryptionKeyVerificationState.NO_ENTRY,
		}

		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: senderMailAddress,
			}),
		).thenResolve(loadedSenderPublicKey)

		const pubEncBucketKey = object<Uint8Array<ArrayBuffer>>()
		when(asymmetricCryptoFacade.asymEncryptSymKey(bk, recipientPublicKeys, elementIdToId(senderUserGroup._id))).thenResolve({
			recipientKeyVersion: recipientPublicKeys.version,
			senderKeyVersion: cryptoUtils.parseKeyVersion(senderUserGroup.groupKeyVersion),
			pubEncSymKeyBytes: pubEncBucketKey,
			cryptoProtocolVersion: CryptoProtocolVersion.RSA,
		})

		const pubEncRecipientKeyData = assertNotNull(
			await crypto.encryptBucketKeyForInternalRecipientMailAddress(
				elementIdToId(senderUserGroup._id),
				bk,
				recipientMailAddress,
				notFoundRecipients,
				keyVerificationMismatchRecipients,
			),
		).pubEncRecipientKeyData!

		o(pubEncRecipientKeyData.recipientKeyVersion).equals("0")
		o(pubEncRecipientKeyData.protocolVersion).equals(CryptoProtocolVersion.RSA)
		o(pubEncRecipientKeyData.recipientIdentifier).equals(recipientMailAddress)
		o(pubEncRecipientKeyData.recipientIdentifierType).equals(PublicKeyIdentifierType.MAIL_ADDRESS)
		o(pubEncRecipientKeyData.pubEncSymKey).deepEquals(pubEncBucketKey)
		verify(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: recipientMailAddress,
			}),
			{ times: 1 },
		)
	})

	o("encryptBucketKeyForInternalRecipient for non-existing recipients", async function () {
		let notFoundRecipientMailAddress = "notfound@tutanota.com"
		let bk = symmetricCipherUtils.aes256RandomKey()

		const notFoundRecipients: string[] = []
		const keyVerificationMismatchRecipients: string[] = []

		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: notFoundRecipientMailAddress,
			}),
		).thenReject(new restError.NotFoundError(""))

		await crypto.encryptBucketKeyForInternalRecipientMailAddress(
			"senderGroupId",
			bk,
			notFoundRecipientMailAddress,
			notFoundRecipients,
			keyVerificationMismatchRecipients,
		)

		o(notFoundRecipients).deepEquals(["notfound@tutanota.com"])
		o(keyVerificationMismatchRecipients).deepEquals([])
		verify(userFacade.getUser(), { times: 0 })
	})

	o("encryptBucketKeyForInternalRecipient with non-existing recipients", async function () {
		let notFoundRecipient1MailAddress = "notfound1@tutanota.com"
		let notFoundRecipient2MailAddress = "notfound2@tutanota.com"
		const validRecipientMailAddress = "alice@tuta.com"

		let bk = symmetricCipherUtils.aes256RandomKey()

		const notFoundRecipients: string[] = []
		const mismatchRecipients: string[] = []

		const recipientPublicKey: Versioned<PQPublicKeys> = {
			version: 0,
			object: instance(PQPublicKeys),
		}
		const loadedRecipientPublicKey: VerifiedPublicEncryptionKey = {
			publicEncryptionKey: recipientPublicKey,
			verificationState: EncryptionKeyVerificationState.NO_ENTRY,
		}
		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: validRecipientMailAddress,
			}),
		).thenResolve(loadedRecipientPublicKey)

		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: notFoundRecipient1MailAddress,
			}),
		).thenReject(new restError.NotFoundError(""))
		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: notFoundRecipient2MailAddress,
			}),
		).thenReject(new restError.NotFoundError(""))

		await crypto.encryptBucketKeyForInternalRecipientMailAddress("senderGroupId", bk, notFoundRecipient1MailAddress, notFoundRecipients, mismatchRecipients)

		await crypto.encryptBucketKeyForInternalRecipientMailAddress("senderGroupId", bk, validRecipientMailAddress, notFoundRecipients, mismatchRecipients)

		await crypto.encryptBucketKeyForInternalRecipientMailAddress("senderGroupId", bk, notFoundRecipient2MailAddress, notFoundRecipients, mismatchRecipients)

		o(notFoundRecipients).deepEquals([notFoundRecipient1MailAddress, notFoundRecipient2MailAddress])
		o(mismatchRecipients).deepEquals([])

		verify(userFacade.getUser(), { times: 0 })
	})

	o("encryptBucketKeyForInternalRecipient for verification-failing recipients", async function () {
		let mismatchRecipient1MailAddress = "mismatch1@tutanota.com"
		let mismatchRecipient2MailAddress = "mismatch2@tutanota.com"
		const validRecipientMailAddress = "alice@tuta.com"

		let bk = symmetricCipherUtils.aes256RandomKey()

		const notFoundRecipients: string[] = []
		const mismatchRecipients: string[] = []

		const recipientPublicKey: Versioned<PQPublicKeys> = {
			version: 0,
			object: instance(PQPublicKeys),
		}
		const loadedRecipientPublicKey: VerifiedPublicEncryptionKey = {
			publicEncryptionKey: recipientPublicKey,
			verificationState: EncryptionKeyVerificationState.NO_ENTRY,
		}
		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: validRecipientMailAddress,
			}),
		).thenResolve(loadedRecipientPublicKey)

		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: mismatchRecipient1MailAddress,
			}),
		).thenReject(new KeyVerificationMismatchError(""))
		when(
			publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: mismatchRecipient2MailAddress,
			}),
		).thenReject(new KeyVerificationMismatchError(""))

		await crypto.encryptBucketKeyForInternalRecipientMailAddress("senderGroupId", bk, mismatchRecipient1MailAddress, notFoundRecipients, mismatchRecipients)
		await crypto.encryptBucketKeyForInternalRecipientMailAddress("senderGroupId", bk, validRecipientMailAddress, notFoundRecipients, mismatchRecipients)
		await crypto.encryptBucketKeyForInternalRecipientMailAddress("senderGroupId", bk, mismatchRecipient2MailAddress, notFoundRecipients, mismatchRecipients)

		o(notFoundRecipients).deepEquals([])
		o(mismatchRecipients).deepEquals([mismatchRecipient1MailAddress, mismatchRecipient2MailAddress])
		verify(userFacade.getUser(), { times: 0 })
	})

	o("authenticateSender | sender is authenticated for correct SenderIdentityKey", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest()

		const senderKeyVersion = "0"
		when(
			asymmetricCryptoFacade.authenticateSender(
				{
					identifier: senderAddress,
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				},
				testData.senderIdentityKeyPair.publicKey,
				cryptoUtils.parseKeyVersion(senderKeyVersion),
			),
		).thenResolve({
			authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
			verificationState: PresentableKeyVerificationState.SECURE,
		})

		const sessionKey: AesKey = neverNull(await crypto.resolveSessionKey(testData.mail))

		o(sessionKey).deepEquals(testData.sk)

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
		const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
		o(updatedInstanceSessionKeys.length).equals(testData.mail.bucketKey!.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = updatedInstanceSessionKeys.find((instanceSessionKey) =>
			isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.mail._id),
		)
		verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })
		const actualAutStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, neverNull(mailInstanceSessionKey).encryptionAuthStatus!))
		o(actualAutStatus).deepEquals(EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED)
	})

	o("authenticateSender | sender is authenticated for correct SenderIdentityKey from system@tutanota.de", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest([], false)

		const senderKeyVersion = "0"
		const senderIdentifier = "system@tutanota.de"
		when(
			asymmetricCryptoFacade.authenticateSender(
				{
					identifier: senderIdentifier,
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				},
				testData.senderIdentityKeyPair.publicKey,
				cryptoUtils.parseKeyVersion(senderKeyVersion),
			),
		).thenResolve({
			authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
			verificationState: PresentableKeyVerificationState.SECURE,
		})

		const sessionKey: AesKey = neverNull(await crypto.resolveSessionKey(testData.mail))

		o(sessionKey).deepEquals(testData.sk)

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
		const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
		o(updatedInstanceSessionKeys.length).equals(testData.mail.bucketKey!.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = assertNotNull(
			updatedInstanceSessionKeys.find((instanceSessionKey) =>
				isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.mail._id),
			),
		)
		verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

		const actualAutStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, mailInstanceSessionKey.encryptionAuthStatus!))
		o(actualAutStatus).deepEquals(EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED)
	})

	o("authenticateSender | sender is not authenticated for incorrect SenderIdentityKey", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest()

		const senderKeyVersion = "0"
		when(
			asymmetricCryptoFacade.authenticateSender(
				{
					identifier: senderAddress,
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				},
				testData.senderIdentityKeyPair.publicKey,
				cryptoUtils.parseKeyVersion(senderKeyVersion),
			),
		).thenResolve({
			authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_FAILED,
			verificationState: PresentableKeyVerificationState.ALERT,
		})

		const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))

		o(sessionKey).deepEquals(testData.sk)

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
		const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
		o(updatedInstanceSessionKeys.length).equals(testData.mail.bucketKey!.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = updatedInstanceSessionKeys.find((instanceSessionKey) =>
			isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.mail._id),
		)
		verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

		const actualAutStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, neverNull(mailInstanceSessionKey).encryptionAuthStatus!))
		o(actualAutStatus).deepEquals(EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_FAILED)
	})

	o("authenticateSender | no authentication needed for sender with RSAKeypair", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest()

		const sessionKey = assertNotNull(await crypto.resolveSessionKey(testData.mail))
		o(sessionKey).deepEquals(testData.sk)

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
		const instanceSessionKeys = resolvedSessionKeys.instanceSessionKeys as Array<InstanceSessionKey>
		o(instanceSessionKeys.length).equals(testData.mail.bucketKey!.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = instanceSessionKeys.find((instanceSessionKey) =>
			isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.mail._id),
		)
		verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

		const actualAuthStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, assertNotNull(mailInstanceSessionKey).encryptionAuthStatus!))
		o(actualAuthStatus).deepEquals(EncryptionAuthStatus.RSA_NO_AUTHENTICATION)
	})

	o("authenticateSender | RSA was used despite recipient having tutacrypt", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest()

		when(keyLoaderFacade.loadCurrentKeyPair(anything(), anything())).thenResolve({
			version: 1,
			object: new PQKeyPairs(object(), object()),
		})

		when(keyRotationFacade.getGroupIdsThatPerformedKeyRotations()).thenResolve([])

		const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))
		o(sessionKey).deepEquals(testData.sk)

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
		const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
		o(updatedInstanceSessionKeys.length).equals(testData.mail.bucketKey!.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = updatedInstanceSessionKeys.find((instanceSessionKey) =>
			isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.mail._id),
		)
		verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

		const actualAutStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, neverNull(mailInstanceSessionKey).encryptionAuthStatus!))
		o(actualAutStatus).deepEquals(EncryptionAuthStatus.RSA_DESPITE_TUTACRYPT)
	})

	o("authenticateSender | RSA was used right after a key rotation", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest()

		when(keyLoaderFacade.loadCurrentKeyPair(anything(), anything())).thenResolve({
			version: 1,
			object: new PQKeyPairs(object(), object()),
		})

		when(keyRotationFacade.getGroupIdsThatPerformedKeyRotations()).thenResolve([testData.userGroupId])

		const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))
		const bucketKey = assertNotNull(testData.mail.bucketKey)
		o(sessionKey).deepEquals(testData.sk)

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
		const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
		o(updatedInstanceSessionKeys.length).equals(bucketKey.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = updatedInstanceSessionKeys.find((instanceSessionKey) =>
			isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.mail._id),
		)
		verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

		const actualAutStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, neverNull(mailInstanceSessionKey).encryptionAuthStatus!))
		o(actualAutStatus).deepEquals(EncryptionAuthStatus.RSA_NO_AUTHENTICATION)
	})

	o("authenticateSender | no authentication needed for secure external recipient", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const file1SessionKey = symmetricCipherUtils.aes256RandomKey()
		const file2SessionKey = symmetricCipherUtils.aes256RandomKey()
		const testData = await prepareConfidentialMailToExternalRecipient([file1SessionKey, file2SessionKey])

		const mailSessionKey = neverNull(await crypto.resolveSessionKey(testData.entityAdapter))
		o(mailSessionKey).deepEquals(testData.sk)

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.entityAdapter))
		const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
		o(updatedInstanceSessionKeys.length).equals(testData.bucketKey.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = updatedInstanceSessionKeys.find((instanceSessionKey) =>
			isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.entityAdapter._id),
		)
		verify(instanceSessionKeysCache.put(testData.entityAdapter, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

		const actualAutStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, neverNull(mailInstanceSessionKey).encryptionAuthStatus!))
		o(actualAutStatus).deepEquals(EncryptionAuthStatus.AES_NO_AUTHENTICATION)
	})

	o("authenticateSender | no authentication needed for secure external sender", async function () {
		//o.timeout(500) // in CI or with debugging, it can take a while
		const testData = await prepareConfidentialReplyFromExternalUser()
		const externalUser = testData.externalUser

		const mailSessionKey = neverNull(await crypto.resolveSessionKey(testData.entityAdapter))
		o(mailSessionKey).deepEquals(testData.sk)

		const mailCaptor = matchers.captor()
		const userCaptor = matchers.captor()
		verify(
			keyLoaderFacade.loadSymGroupKey(
				elementIdToId(externalUser.userGroup._id),
				cryptoUtils.parseKeyVersion(externalUser.mailGroup.adminGroupKeyVersion!),
				userCaptor.capture(),
			),
		)
		verify(keyLoaderFacade.loadSymGroupKey(elementIdToId(externalUser.mailGroup._id), testData.recipientKeyVersion, mailCaptor.capture()))
		o(userCaptor.value.version).equals(cryptoUtils.parseKeyVersion(externalUser.userGroup.groupKeyVersion))
		o(mailCaptor.value.version).equals(cryptoUtils.parseKeyVersion(externalUser.mailGroup.groupKeyVersion))

		const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.entityAdapter))
		const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
		o(updatedInstanceSessionKeys.length).equals(testData.bucketKey.bucketEncSessionKeys.length)
		const mailInstanceSessionKey = updatedInstanceSessionKeys.find((instanceSessionKey) =>
			isSameId([instanceSessionKey.instanceList, instanceSessionKey.instanceId], testData.entityAdapter._id),
		)
		verify(instanceSessionKeysCache.put(testData.entityAdapter, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

		const actualAutStatus = utf8Uint8ArrayToString(aes.aesDecrypt(testData.sk, neverNull(mailInstanceSessionKey).encryptionAuthStatus!))
		o(actualAutStatus).deepEquals(EncryptionAuthStatus.AES_NO_AUTHENTICATION)
	})
	o("resolve session key: rsa public key decryption of session key using BucketKey aggregated type", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest()
		const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))

		o(sessionKey).deepEquals(testData.sk)
	})

	o(
		"resolve session key: rsa public key decryption of mail session key using BucketKey aggregated type - already decoded/decrypted Mail referencing MailDetailsDraft",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while
			const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest()

			// do not use testdouble here because it's hard to not break the function itself and then verify invocations
			const decryptAndMapToInstance = (instancePipeline.cryptoMapper.decryptParsedInstance = spy(instancePipeline.cryptoMapper.decryptParsedInstance))

			const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))
			o(decryptAndMapToInstance.invocations.length).equals(0)

			o(sessionKey).deepEquals(testData.sk)
		},
	)

	o("resolve session key: rsa public key decryption of session key using BucketKey aggregated type - Mail referencing MailDetailsBlob", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest()

		const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))

		o(sessionKey).deepEquals(testData.sk)
	})

	o(
		"resolve session key: rsa public key decryption of session key using BucketKey aggregated type - Mail referencing MailDetailsBlob with attachments",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while
			const file1SessionKey = symmetricCipherUtils.aes256RandomKey()
			const file2SessionKey = symmetricCipherUtils.aes256RandomKey()
			const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest([file1SessionKey, file2SessionKey])

			const mailSessionKey = assertNotNull(await crypto.resolveSessionKey(testData.mail))
			o(mailSessionKey).deepEquals(testData.sk)

			const bucketKey = assertNotNull(testData.mail.bucketKey)

			o(bucketKey.bucketEncSessionKeys.length).equals(3) //mail, file1, file2
			const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
			verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })

			const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
			o(updatedInstanceSessionKeys.length).equals(bucketKey.bucketEncSessionKeys.length)
			for (const isk of bucketKey.bucketEncSessionKeys) {
				const expectedSessionKey = keyEncryption.decryptKey(testData.bk, isk.symEncSessionKey)
				o(
					updatedInstanceSessionKeys.some((updatedKey) => {
						let updatedSessionKey = keyEncryption.decryptKey(testData.mailGroupKey, updatedKey.symEncSessionKey)
						return (
							updatedKey.instanceId === isk.instanceId &&
							updatedKey.instanceList === isk.instanceList &&
							updatedKey.typeInfo.application === isk.typeInfo.application &&
							updatedKey.typeInfo.typeId === isk.typeInfo.typeId &&
							arrayEquals(updatedSessionKey.bits, expectedSessionKey.bits)
						)
					}),
				).equals(true)
			}
		},
	)

	o(
		"resolve session key: rsa public key decryption of session key using BucketKey aggregated type uses the InstanceSessionKeys on cache if there is an entry for tne instance in the cache",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while
			const file1SessionKey = symmetricCipherUtils.aes256RandomKey()
			const file2SessionKey = symmetricCipherUtils.aes256RandomKey()
			const testData = await prepareRsaPubEncBucketKeyResolveSessionKeyTest([file1SessionKey, file2SessionKey])

			const mailSessionKey = assertNotNull(await crypto.resolveSessionKey(testData.mail))
			o(mailSessionKey).deepEquals(testData.sk)

			const bucketKey = assertNotNull(testData.mail.bucketKey)

			o(bucketKey.bucketEncSessionKeys.length).equals(3) //mail, file1, file2

			const mailInstanceOwnerKeyVersion = "0"
			const cachedInstanceSessionKeys: Array<InstanceSessionKey> = [
				createInstanceSessionKey({
					typeInfo: createTypeInfo({
						application: MailTypeRef.app,
						typeId: MailTypeRef.typeId.toString(),
					}),
					symEncSessionKey: keyEncryption.encryptKey(testData.mailGroupKey, testData.sk),
					instanceList: listIdPart(testData.mail._id),
					instanceId: elementIdPart(testData.mail._id),
					encryptionAuthStatus: null,
					symKeyVersion: mailInstanceOwnerKeyVersion,
					keyVerificationState: null,
				}),
				createInstanceSessionKey({
					typeInfo: createTypeInfo({
						application: FileTypeRef.app,
						typeId: FileTypeRef.typeId.toString(),
					}),
					symEncSessionKey: keyEncryption.encryptKey(testData.mailGroupKey, file1SessionKey),
					instanceList: "fileListId",
					instanceId: "fileId1",
					encryptionAuthStatus: null,
					symKeyVersion: "0",
					keyVerificationState: null,
				}),
				createInstanceSessionKey({
					typeInfo: createTypeInfo({
						application: MailTypeRef.app,
						typeId: MailTypeRef.typeId.toString(),
					}),
					symEncSessionKey: keyEncryption.encryptKey(testData.mailGroupKey, testData.sk),
					instanceList: "fileListId",
					instanceId: "fileId2",
					encryptionAuthStatus: null,
					symKeyVersion: "0",
					keyVerificationState: null,
				}),
			]

			// when there is a value from cache, it should be used
			when(instanceSessionKeysCache.get(testData.mail)).thenReturn(cachedInstanceSessionKeys)
			const resolvedSessionKeysFromCache = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
			o(keyEncryption.decryptKey(testData.mailGroupKey, assertNotNull(testData.mail._ownerEncSessionKey))).deepEquals(testData.sk)
			o(testData.mail._ownerKeyVersion).equals(mailInstanceOwnerKeyVersion)
			o(new Set(resolvedSessionKeysFromCache.instanceSessionKeys)).deepEquals(new Set(cachedInstanceSessionKeys))
			o(resolvedSessionKeysFromCache.resolvedSessionKeyForInstance).deepEquals(testData.sk)
			// verify that we did not override the cache
			verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeysFromCache.instanceSessionKeys), { times: 0 })

			// we obtain the same result if we remove the value from cache
			when(instanceSessionKeysCache.get(testData.mail)).thenReturn(null)
			const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
			o(keyEncryption.decryptKey(testData.mailGroupKey, assertNotNull(testData.mail._ownerEncSessionKey))).deepEquals(testData.sk)
			o(testData.mail._ownerKeyVersion).equals(mailInstanceOwnerKeyVersion)
			o(new Set(resolvedSessionKeys.instanceSessionKeys)).deepEquals(new Set(cachedInstanceSessionKeys))
			o(resolvedSessionKeys.resolvedSessionKeyForInstance).deepEquals(testData.sk)
			// verify that we put the result in cache
			verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })
		},
	)

	// ------------

	o("resolve session key: pq public key decryption of mail session key using BucketKey aggregated type - Mail", async function () {
		o.timeout(500) // in CI or with debugging it can take a while
		const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest()

		when(
			asymmetricCryptoFacade.authenticateSender(
				{
					identifier: senderAddress,
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				},
				anything(),
				anything(),
			),
		).thenResolve({
			authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
			verificationState: PresentableKeyVerificationState.SECURE,
		})

		const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))

		o(sessionKey).deepEquals(testData.sk)
	})

	o(
		"resolve session key: pq public key decryption of mail session key using BucketKey aggregated type - already decoded/decrypted Mail referencing MailDetailsDraft",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while

			const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest()

			when(
				asymmetricCryptoFacade.authenticateSender(
					{
						identifier: senderAddress,
						identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
					},
					anything(),
					anything(),
				),
			).thenResolve({
				authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
				verificationState: PresentableKeyVerificationState.SECURE,
			})

			// do not use testdouble here because it's hard to not break the function itself and then verify invocations
			const decryptAndMapToInstance = (instancePipeline.cryptoMapper.decryptParsedInstance = spy(instancePipeline.cryptoMapper.decryptParsedInstance))

			const sessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))
			o(decryptAndMapToInstance.invocations.length).equals(0)

			o(sessionKey).deepEquals(testData.sk)
		},
	)

	o(
		"resolve session key: pq public key decryption of session key using BucketKey aggregated type - Mail referencing MailDetailsBlob with attachments",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while
			const file1SessionKey = symmetricCipherUtils.aes256RandomKey()
			const file2SessionKey = symmetricCipherUtils.aes256RandomKey()
			const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest([file1SessionKey, file2SessionKey])

			when(
				asymmetricCryptoFacade.authenticateSender(
					{
						identifier: senderAddress,
						identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
					},
					anything(),
					anything(),
				),
			).thenResolve({
				authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
				verificationState: PresentableKeyVerificationState.SECURE,
			})

			const mailSessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))
			const bucketKey = assertNotNull(testData.mail.bucketKey)
			o(mailSessionKey).deepEquals(testData.sk)

			o(bucketKey.bucketEncSessionKeys.length).equals(3) //mail, file1, file2
			const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
			verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })
			const updatedInstanceSessionKeys = resolvedSessionKeys.instanceSessionKeys
			o(updatedInstanceSessionKeys.length).equals(bucketKey.bucketEncSessionKeys.length)
			for (const isk of bucketKey.bucketEncSessionKeys) {
				const expectedSessionKey = keyEncryption.decryptKey(testData.bk, isk.symEncSessionKey)
				if (
					!updatedInstanceSessionKeys.some((updatedKey) => {
						const updatedSessionKey = keyEncryption.decryptKey(testData.mailGroupKey, updatedKey.symEncSessionKey)
						return (
							updatedKey.instanceId === isk.instanceId &&
							updatedKey.instanceList === isk.instanceList &&
							updatedKey.typeInfo.application === isk.typeInfo.application &&
							updatedKey.typeInfo.typeId === isk.typeInfo.typeId &&
							arrayEquals(updatedSessionKey.bits, expectedSessionKey.bits)
						)
					})
				) {
					console.log("===============================")
					updatedInstanceSessionKeys.some((updatedKey) => {
						const updatedSessionKey = keyEncryption.decryptKey(testData.mailGroupKey, updatedKey.symEncSessionKey)
						console.log(">>>>>>>>>>>>>>>>>>>>>>>")
						console.log("1 ", updatedKey.instanceId, isk.instanceId)
						console.log("2 ", updatedKey.instanceList, isk.instanceList)
						console.log("3 ", updatedKey.typeInfo.application, isk.typeInfo.application)
						console.log("4 ", updatedKey.typeInfo.typeId, isk.typeInfo.typeId)
						console.log("5 ", updatedSessionKey, expectedSessionKey)
					})
				}

				o(
					updatedInstanceSessionKeys.some((updatedKey) => {
						const updatedSessionKey = keyEncryption.decryptKey(testData.mailGroupKey, updatedKey.symEncSessionKey)
						return (
							updatedKey.instanceId === isk.instanceId &&
							updatedKey.instanceList === isk.instanceList &&
							updatedKey.typeInfo.application === isk.typeInfo.application &&
							updatedKey.typeInfo.typeId === isk.typeInfo.typeId &&
							arrayEquals(updatedSessionKey.bits, expectedSessionKey.bits)
						)
					}),
				).equals(true)
			}
		},
	)

	o(
		"resolve session key: pq public key decryption of session key using BucketKey aggregated type uses the InstanceSessionKeys on cache if there is an entry for tne instance in the cache",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while
			const file1SessionKey = symmetricCipherUtils.aes256RandomKey()
			const file2SessionKey = symmetricCipherUtils.aes256RandomKey()
			const testData = await preparePqPubEncBucketKeyResolveSessionKeyTest([file1SessionKey, file2SessionKey])

			when(
				asymmetricCryptoFacade.authenticateSender(
					{
						identifier: senderAddress,
						identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
					},
					anything(),
					anything(),
				),
			).thenResolve({
				authStatus: EncryptionAuthStatus.TUTACRYPT_AUTHENTICATION_SUCCEEDED,
				verificationState: PresentableKeyVerificationState.SECURE,
			})

			const mailSessionKey = neverNull(await crypto.resolveSessionKey(testData.mail))
			const bucketKey = assertNotNull(testData.mail.bucketKey)
			o(mailSessionKey).deepEquals(testData.sk)

			const mailInstanceOwnerKeyVersion = "0"
			const cachedInstanceSessionKeys: Array<InstanceSessionKey> = [
				createInstanceSessionKey({
					typeInfo: createTypeInfo({
						application: MailTypeRef.app,
						typeId: MailTypeRef.typeId.toString(),
					}),
					symEncSessionKey: keyEncryption.encryptKey(testData.mailGroupKey, testData.sk),
					instanceList: listIdPart(testData.mail._id),
					instanceId: elementIdPart(testData.mail._id),
					encryptionAuthStatus: null,
					symKeyVersion: mailInstanceOwnerKeyVersion,
					keyVerificationState: null,
				}),
				createInstanceSessionKey({
					typeInfo: createTypeInfo({
						application: FileTypeRef.app,
						typeId: FileTypeRef.typeId.toString(),
					}),
					symEncSessionKey: keyEncryption.encryptKey(testData.mailGroupKey, file1SessionKey),
					instanceList: "fileListId",
					instanceId: "fileId1",
					encryptionAuthStatus: null,
					symKeyVersion: "0",
					keyVerificationState: null,
				}),
				createInstanceSessionKey({
					typeInfo: createTypeInfo({
						application: MailTypeRef.app,
						typeId: MailTypeRef.typeId.toString(),
					}),
					symEncSessionKey: keyEncryption.encryptKey(testData.mailGroupKey, testData.sk),
					instanceList: "fileListId",
					instanceId: "fileId2",
					encryptionAuthStatus: null,
					symKeyVersion: "0",
					keyVerificationState: null,
				}),
			]

			// when there is a value from cache, it should be used
			when(instanceSessionKeysCache.get(testData.mail)).thenReturn(cachedInstanceSessionKeys)
			const resolvedSessionKeysFromCache = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
			o(keyEncryption.decryptKey(testData.mailGroupKey, assertNotNull(testData.mail._ownerEncSessionKey))).deepEquals(testData.sk)
			o(testData.mail._ownerKeyVersion).equals(mailInstanceOwnerKeyVersion)
			o(new Set(resolvedSessionKeysFromCache.instanceSessionKeys)).deepEquals(new Set(cachedInstanceSessionKeys))
			const updatedInstanceSessionKeys = resolvedSessionKeysFromCache.instanceSessionKeys
			o(updatedInstanceSessionKeys.length).equals(bucketKey.bucketEncSessionKeys.length)
			// verify that we did not override the cache
			verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeysFromCache.instanceSessionKeys), { times: 0 })

			// we obtain the same result if we remove the value from cache
			when(instanceSessionKeysCache.get(testData.mail)).thenReturn(null)
			const resolvedSessionKeys = assertNotNull(await crypto.resolveWithBucketKey(testData.mail))
			o(keyEncryption.decryptKey(testData.mailGroupKey, assertNotNull(testData.mail._ownerEncSessionKey))).deepEquals(testData.sk)
			o(testData.mail._ownerKeyVersion).equals(mailInstanceOwnerKeyVersion)
			o(new Set(resolvedSessionKeys.instanceSessionKeys)).deepEquals(new Set(cachedInstanceSessionKeys))
			o(resolvedSessionKeys.resolvedSessionKeyForInstance).deepEquals(testData.sk)
			// verify that we put the result in cache
			verify(instanceSessionKeysCache.put(testData.mail, resolvedSessionKeys.instanceSessionKeys), { times: 1 })
		},
	)

	o(
		"resolve session key: external user key decryption of session key using BucketKey aggregated type encrypted with MailGroupKey - Mail referencing MailDetailsBlob with attachments",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while
			const file1SessionKey = symmetricCipherUtils.aes256RandomKey()
			const file2SessionKey = symmetricCipherUtils.aes256RandomKey()
			const testData = await prepareConfidentialMailToExternalRecipient([file1SessionKey, file2SessionKey])

			const mailSessionKey = neverNull(await crypto.resolveSessionKey(testData.entityAdapter))
			o(mailSessionKey).deepEquals(testData.sk)
		},
	)

	o(
		"resolve session key: external user key decryption of session key using BucketKey aggregated type encrypted with UserGroupKey - Mail referencing MailDetailsBlob with attachments",
		async function () {
			o.timeout(500) // in CI or with debugging it can take a while
			const file1SessionKey = symmetricCipherUtils.aes256RandomKey()
			const file2SessionKey = symmetricCipherUtils.aes256RandomKey()
			const testData = await prepareConfidentialMailToExternalRecipient([file1SessionKey, file2SessionKey], true)

			const mailSessionKey = neverNull(await crypto.resolveSessionKey(testData.entityAdapter))

			o(mailSessionKey).deepEquals(testData.sk)
		},
	)

	o("resolve session key: MailDetailsBlob", async function () {
		const gk = symmetricCipherUtils.aes256RandomKey()
		const sk = symmetricCipherUtils.aes256RandomKey()
		const ownerGroup = "mailGroupId"
		when(keyLoaderFacade.getCurrentSymGroupKey(ownerGroup)).thenResolve({ object: gk, version: 0 })
		when(userFacade.hasGroup(ownerGroup)).thenReturn(true)
		when(userFacade.isFullyLoggedIn()).thenReturn(true)

		const mailDetailsBlob = createTestEntity(MailDetailsBlobTypeRef, {
			_id: ["mailDetailsArchiveId", "mailDetailsId"],
			_ownerGroup: ownerGroup,
			_ownerEncSessionKey: keyEncryption.encryptKey(gk, sk),
		})
		when(keyLoaderFacade.loadSymGroupKey(ownerGroup, 0, null)).thenResolve(gk)

		const mailDetailsBlobSessionKey = neverNull(await crypto.resolveSessionKey(mailDetailsBlob))
		o(mailDetailsBlobSessionKey).deepEquals(sk)
	})

	o("resolve session key: MailDetailsBlob - session key not found", async function () {
		const mailDetailsBlob = createTestEntity(MailDetailsBlobTypeRef, {
			_id: ["mailDetailsArchiveId", "mailDetailsId"],
			_permissions: "permissionListId",
		})
		when(entityClient.loadAll(PermissionTypeRef, "permissionListId")).thenResolve([])

		try {
			await crypto.resolveSessionKey(mailDetailsBlob)
			o(true).equals(false) // let the test fails if there is no exception
		} catch (error) {
			o(error.constructor).equals(SessionKeyNotFoundError)
		}
	})

	/**
	 * Prepares the environment to test receiving rsa asymmetric encrypted emails that have been sent with the simplified permission system.
	 *  - Creates key pair for the recipient user
	 *  - Creates group, bucket and session keys
	 *  - Creates mail literal and encrypts all encrypted attributes of the mail
	 *  - Create BucketKey object on the mail
	 *
	 * @param fileSessionKeys List of session keys for the attachments. When the list is empty there are no attachments
	 */
	async function prepareRsaPubEncBucketKeyResolveSessionKeyTest(fileSessionKeys: Array<Aes256Key> = []): Promise<{
		mail: Mail
		sk: Aes256Key
		bk: Aes256Key
		mailGroupKey: AesKey
		userGroupId: Id
	}> {
		// configure test user
		const recipientUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientUser, userFacade, keyLoaderFacade)

		let privateKey = RSA_TEST_KEYPAIR.privateKey
		let publicKey = RSA_TEST_KEYPAIR.publicKey
		const keyPair = createTestEntity(KeyPairTypeRef, {
			_id: "keyPairId",
			symEncPrivRsaKey: keyEncryption.encryptRsaKey(recipientUser.userGroupKey, privateKey),
			pubRsaKey: hexToUint8Array(rsaPublicKeyToHex(publicKey)),
		})
		recipientUser.userGroup.currentKeys = keyPair

		let sk = symmetricCipherUtils.aes256RandomKey()
		let bk = symmetricCipherUtils.aes256RandomKey()

		const mail = createTestEntity(MailTypeRef, {
			_id: ["mailListId", "mailId"],
			_permissions: "permissionListId",
			_ownerGroup: elementIdToId(recipientUser.mailGroup._id),
			confidential: true,
			subject: "oh no is this a subject",
		})

		const pubEncBucketKey = new Uint8Array([1, 2, 3, 4])
		const bucketEncMailSessionKey = keyEncryption.encryptKey(bk, sk)

		const mailInstanceSessionKey = createInstanceSessionKey({
			typeInfo: createTypeInfo({
				application: MailTypeRef.app,
				typeId: MailTypeRef.typeId.toString(),
			}),
			symEncSessionKey: bucketEncMailSessionKey,
			instanceList: listIdPart(mail._id),
			instanceId: elementIdPart(mail._id),
			encryptionAuthStatus: null,
			symKeyVersion: "0",
			keyVerificationState: null,
		})
		const FileTypeModel = await typeModelResolver.resolveClientTypeReference(FileTypeRef)
		const bucketEncSessionKeys = fileSessionKeys.map((fileSessionKey, index) => {
			return createInstanceSessionKey({
				typeInfo: createTypeInfo({
					application: FileTypeModel.app,
					typeId: String(FileTypeModel.id),
				}),
				symEncSessionKey: keyEncryption.encryptKey(bk, fileSessionKey),
				symKeyVersion: "0",
				instanceList: "fileListId",
				instanceId: "fileId" + (index + 1),
				encryptionAuthStatus: null,
				keyVerificationState: null,
			})
		})
		bucketEncSessionKeys.push(mailInstanceSessionKey)

		const protocolVersion = CryptoProtocolVersion.RSA
		const bucketKey = createBucketKey({
			pubEncBucketKey,
			keyGroup: elementIdToId(recipientUser.userGroup._id),
			bucketEncSessionKeys: bucketEncSessionKeys,
			groupEncBucketKey: null,
			protocolVersion,
			senderKeyVersion: null,
			recipientKeyVersion: "0",
		})
		when(keyLoaderFacade.loadCurrentKeyPair(elementIdToId(recipientUser.userGroup._id), anything())).thenResolve({
			object: RSA_TEST_KEYPAIR,
			version: 0,
		})

		when(
			asymmetricCryptoFacade.loadKeyPairAndDecryptSymKey(
				assertNotNull(bucketKey.keyGroup),
				cryptoUtils.parseKeyVersion(bucketKey.recipientKeyVersion),
				asCryptoProtoocolVersion(bucketKey.protocolVersion),
				pubEncBucketKey,
				anything(),
			),
		).thenResolve({ decryptedAesKey: bk, senderIdentityPubKey: null })

		mail.bucketKey = bucketKey
		return {
			mail,
			sk,
			bk,
			mailGroupKey: recipientUser.mailGroupKey,
			userGroupId: elementIdToId(recipientUser.userGroup._id),
		}
	}

	/**
	 * Prepares the environment to test receiving pq asymmetric encrypted emails that have been sent with the simplified permission system.
	 *  - Creates key pair for the recipient user
	 *  - Creates group, bucket and session keys
	 *  - Creates mail literal and encrypts all encrypted attributes of the mail
	 *  - Create BucketKey object on the mail
	 *
	 * @param fileSessionKeys List of session keys for the attachments. When the list is empty there are no attachments
	 */
	async function preparePqPubEncBucketKeyResolveSessionKeyTest(
		fileSessionKeys: Array<AesKey> = [],
		confidential: boolean = true,
	): Promise<{
		mail: Mail
		sk: AesKey
		bk: AesKey
		mailGroupKey: AesKey
		senderIdentityKeyPair: X25519KeyPair
	}> {
		// create test user
		const recipientUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(recipientUser, userFacade, keyLoaderFacade)

		let pqKeyPairs = await pqFacade.generateKeyPairs()

		const recipientKeyPair = createTestEntity(KeyPairTypeRef, {
			_id: "keyPairId",
			pubEccKey: pqKeyPairs.x25519KeyPair.publicKey,
			symEncPrivEccKey: aes.aesEncrypt(recipientUser.userGroupKey, pqKeyPairs.x25519KeyPair.privateKey),
			pubKyberKey: kyberPublicKeyToBytes(pqKeyPairs.kyberKeyPair.publicKey),
			symEncPrivKyberKey: aes.aesEncrypt(recipientUser.userGroupKey, kyberPrivateKeyToBytes(pqKeyPairs.kyberKeyPair.privateKey)),
			pubRsaKey: null,
			symEncPrivRsaKey: null,
			signature: null,
		})

		recipientUser.userGroup.currentKeys = recipientKeyPair

		const senderIdentityKeyPair = x25519.generateX25519KeyPair()

		let sk = symmetricCipherUtils.aes256RandomKey()
		let bk = symmetricCipherUtils.aes256RandomKey()

		const mail = createTestEntity(MailTypeRef, {
			confidential,
			_ownerGroup: elementIdToId(recipientUser.mailGroup._id),
			_ownerEncSessionKey: null, // enforce asymmetric crypto to resolve session key
			_id: ["mailListId", "mailId"],
			_permissions: "permissionListId",
			sender: createTestEntity(MailAddressTypeRef, {
				address: senderAddress,
				name: "sender name",
			}),
		})

		const pubEncBucketKey = await pqFacade.encapsulateAndEncode(
			senderIdentityKeyPair,
			x25519.generateX25519KeyPair(),
			pqKeyPairsToPublicKeys(pqKeyPairs),
			keyToUint8Array(bk),
		)

		const bucketEncMailSessionKey = keyEncryption.encryptKey(bk, sk)
		await prepareBucketKeyInstance(
			bucketEncMailSessionKey,
			fileSessionKeys,
			bk,
			pubEncBucketKey,
			recipientUser,
			mail,
			undefined,
			"0",
			CryptoProtocolVersion.TUTA_CRYPT,
			asymmetricCryptoFacade,
		)

		when(asymmetricCryptoFacade.decryptSymKeyWithAnyKeyPair(pqKeyPairs, CryptoProtocolVersion.TUTA_CRYPT, pubEncBucketKey)).thenResolve({
			decryptedAesKey: bk,
			senderIdentityPubKey: senderIdentityKeyPair.publicKey,
		})

		when(
			asymmetricCryptoFacade.loadKeyPairAndDecryptSymKey(
				assertNotNull(mail.bucketKey?.keyGroup),
				cryptoUtils.parseKeyVersion(assertNotNull(mail.bucketKey?.recipientKeyVersion)),
				asCryptoProtoocolVersion(assertNotNull(mail.bucketKey?.protocolVersion)),
				pubEncBucketKey,
				anything(),
			),
		).thenResolve({ decryptedAesKey: bk, senderIdentityPubKey: senderIdentityKeyPair.publicKey })

		return {
			mail,
			sk,
			bk,
			mailGroupKey: recipientUser.mailGroupKey,
			senderIdentityKeyPair,
		}
	}

	/**
	 * Prepares the environment to test receiving symmetric encrypted emails (mails sent from internal to external user) that have been sent with the simplified permission system.
	 *  - Creates group, bucket and session keys
	 *  - Creates mail literal and encrypts all encrypted attributes of the mail
	 *  - Create BucketKey object on the mail
	 *
	 * @param fileSessionKeys List of session keys for the attachments. When the list is empty there are no attachments
	 * @param externalUserGroupEncBucketKey for legacy external user group to encrypt bucket key
	 */
	async function prepareConfidentialMailToExternalRecipient(
		fileSessionKeys: Array<AesKey> = [],
		externalUserGroupEncBucketKey = false,
	): Promise<{
		entityAdapter: EntityAdapter
		bucketKey: BucketKey
		sk: AesKey
		bk: AesKey
		MailTypeModel: TypeModel
	}> {
		// create user
		const externalUser = createTestUser("Bob", entityClient)
		configureLoggedInUser(externalUser, userFacade, keyLoaderFacade)

		// create test mail
		let confidential = true
		let sk = symmetricCipherUtils.aes256RandomKey()
		let bk = symmetricCipherUtils.aes256RandomKey()

		const enncryptedMailInstance = await createEncryptedMailInstance(null, sk, confidential, elementIdToId(externalUser.mailGroup._id))

		const groupKeyToEncryptBucketKey = externalUserGroupEncBucketKey ? externalUser.userGroupKey : externalUser.mailGroupKey
		const groupEncBucketKey = keyEncryption.encryptKey(groupKeyToEncryptBucketKey, bk)
		const bucketEncMailSessionKey = keyEncryption.encryptKey(bk, sk)

		const MailTypeModel = await typeModelResolver.resolveServerTypeReference(MailTypeRef)

		const mailInstanceSessionKey = createTestEntity(InstanceSessionKeyTypeRef, {
			typeInfo: createTestEntity(TypeInfoTypeRef, {
				application: MailTypeModel.app,
				typeId: String(MailTypeModel.id),
			}),
			symEncSessionKey: bucketEncMailSessionKey,
			instanceList: "mailListId",
			instanceId: "mailId",
		})
		const FileTypeModel = await typeModelResolver.resolveServerTypeReference(FileTypeRef)
		const bucketEncSessionKeys = fileSessionKeys.map((fileSessionKey, index) => {
			return createTestEntity(InstanceSessionKeyTypeRef, {
				typeInfo: createTestEntity(TypeInfoTypeRef, {
					application: FileTypeModel.app,
					typeId: String(FileTypeModel.id),
				}),
				symEncSessionKey: keyEncryption.encryptKey(bk, fileSessionKey),
				instanceList: "fileListId",
				instanceId: "fileId" + (index + 1),
			})
		})
		bucketEncSessionKeys.push(mailInstanceSessionKey)

		const bucketKey = createTestEntity(BucketKeyTypeRef, {
			pubEncBucketKey: null,
			keyGroup: externalUserGroupEncBucketKey ? elementIdToId(externalUser.userGroup._id) : null,
			groupEncBucketKey: groupEncBucketKey,
			bucketEncSessionKeys: bucketEncSessionKeys,
		})

		const bucketKeyUntypedInstance = await instancePipeline.mapAndEncryptToParsedInstance(BucketKeyTypeRef, bucketKey, null)
		enncryptedMailInstance.addAttributeByName("bucketKey", ParsedValue.fromNestedItems([bucketKeyUntypedInstance]))
		changeInstanceDirection(enncryptedMailInstance, InstanceDirection.IncomingFromServer)

		return {
			entityAdapter: await EntityAdapter.fromEncryptedParsedInstance(enncryptedMailInstance, instancePipeline.modelMapper, instancePipeline.cryptoMapper),
			bucketKey,
			sk,
			bk,
			MailTypeModel,
		}
	}

	/**
	 * Prepares the environment to test receiving symmetric encrypted emails from an external sender(mails sent from external to internal user) that have been sent with the simplified permission system.
	 *  - Creates group, bucket and session keys
	 *  - Creates mail literal and encrypts all encrypted attributes of the mail
	 *  - Create BucketKey object on the mail
	 *
	 * @param fileSessionKeys List of session keys for the attachments. When the list is empty there are no attachments
	 */
	async function prepareConfidentialReplyFromExternalUser(): Promise<{
		entityAdapter: EntityAdapter
		bucketKey: BucketKey
		sk: AesKey
		bk: AesKey
		MailTypeModel: TypeModel
		internalUser: TestUser
		externalUser: TestUser
		recipientKeyVersion: KeyVersion
	}> {
		// Setup test users and groups
		const internalUser = createTestUser("Alice", entityClient)
		const externalUser = createTestUser("Bob", entityClient)

		// Setup relationship between internal and external user
		externalUser.userGroup.admin = elementIdToId(internalUser.userGroup._id)
		externalUser.userGroup.adminGroupEncGKey = keyEncryption.encryptKey(internalUser.userGroupKey, externalUser.userGroupKey)
		externalUser.userGroup.adminGroupKeyVersion = "0"
		externalUser.mailGroup.admin = elementIdToId(externalUser.userGroup._id)
		externalUser.mailGroup.adminGroupEncGKey = keyEncryption.encryptKey(externalUser.userGroupKey, externalUser.mailGroupKey)
		externalUser.mailGroup.adminGroupKeyVersion = "4"
		const recipientKeyVersion = "5"
		externalUser.userGroup.groupKeyVersion = "7"
		externalUser.mailGroup.groupKeyVersion = "8"

		configureLoggedInUser(internalUser, userFacade, keyLoaderFacade)

		when(
			keyLoaderFacade.loadSymGroupKey(elementIdToId(externalUser.mailGroup._id), cryptoUtils.parseKeyVersion(recipientKeyVersion), anything()),
		).thenResolve(externalUser.mailGroupKey)
		when(
			keyLoaderFacade.loadSymGroupKey(
				elementIdToId(externalUser.userGroup._id),
				cryptoUtils.parseKeyVersion(externalUser.mailGroup.adminGroupKeyVersion),
				anything(),
			),
		).thenResolve(externalUser.userGroupKey)

		// setup test mail (confidential reply from external)
		let confidential = true
		let sk = symmetricCipherUtils.aes256RandomKey()
		let bk = symmetricCipherUtils.aes256RandomKey()
		const encryptedMailInstance = await createEncryptedMailInstance(null, sk, confidential, elementIdToId(internalUser.mailGroup._id))

		const keyGroup = externalUser.mailGroup._id
		const groupEncBucketKey = keyEncryption.encryptKey(externalUser.mailGroupKey, bk)
		const bucketEncMailSessionKey = keyEncryption.encryptKey(bk, sk)

		const MailTypeModel = await typeModelResolver.resolveServerTypeReference(MailTypeRef)
		const mailInstanceSessionKey = createTestEntity(InstanceSessionKeyTypeRef, {
			typeInfo: createTestEntity(TypeInfoTypeRef, {
				application: MailTypeModel.app,
				typeId: String(MailTypeModel.id),
			}),
			symEncSessionKey: bucketEncMailSessionKey,
			instanceList: "mailListId",
			instanceId: "mailId",
		})

		const bucketEncSessionKeys = new Array<InstanceSessionKey>()
		bucketEncSessionKeys.push(mailInstanceSessionKey)

		const bucketKey = createTestEntity(BucketKeyTypeRef, {
			pubEncBucketKey: null,
			keyGroup: elementIdToId(keyGroup),
			groupEncBucketKey: groupEncBucketKey,
			recipientKeyVersion,
			bucketEncSessionKeys: bucketEncSessionKeys,
			protocolVersion: CryptoProtocolVersion.SYMMETRIC_ENCRYPTION,
			senderKeyVersion: null,
		})

		const encryptedBuckeyKeyInstance = await instancePipeline.mapAndEncryptToParsedInstance(BucketKeyTypeRef, bucketKey, null)
		encryptedMailInstance.addAttributeByName("bucketKey", ParsedValue.fromNestedItems([encryptedBuckeyKeyInstance]))
		changeInstanceDirection(encryptedMailInstance, InstanceDirection.IncomingFromServer)

		const entityAdapter = await EntityAdapter.fromEncryptedParsedInstance(
			encryptedMailInstance,
			instancePipeline.modelMapper,
			instancePipeline.cryptoMapper,
		)

		return {
			entityAdapter: entityAdapter,
			bucketKey,
			sk,
			bk,
			MailTypeModel,
			internalUser,
			externalUser,
			recipientKeyVersion: cryptoUtils.parseKeyVersion(recipientKeyVersion),
		}
	}

	async function createEncryptedMailInstance(
		ownerGroupKey: AesKey | null,
		sessionKey: AesKey,
		confidential: boolean,
		ownerGroupId: string,
	): Promise<EncryptedParsedInstance> {
		const mail = createTestEntity(MailTypeRef, {
			_format: "0",
			_ownerGroup: ownerGroupId,
			_ownerEncSessionKey: ownerGroupKey ? keyEncryption.encryptKey(ownerGroupKey, sessionKey) : null,
			_permissions: "permissionListId",
			_id: ["mailListId", "mailId"],
			receivedDate: new Date(1470039025474),
			state: "0",
			unread: true,
			subject: "any subject",
			replyType: "0",
			confidential: confidential,
			sender: createMailAddress({
				address: senderAddress,
				name: "any sender",
				contact: null,
			}),
			bucketKey: null,
			authStatus: null,
			listUnsubscribe: false,
			method: "0",
			phishingStatus: "0",
			recipientCount: "0",
			differentEnvelopeSender: null,
			movedTime: null,
			encryptionAuthStatus: null,
			_ownerKeyVersion: null,

			attachments: [],
			conversationEntry: ["entryListId", "entryId"],
			firstRecipient: null,
			mailDetails: null,
			mailDetailsDraft: null,
			sets: [],
			processingState: ProcessingState.INBOX_RULE_APPLIED,
			clientSpamClassifierResult: null,
			processNeeded: false,
			sendAt: null,
			serverClassificationData: "0,10",
		})

		return await instancePipeline.mapAndEncryptToParsedInstance(MailTypeRef, mail, sessionKey)
	}
})

export function createTestUser(name: string, entityClient: EntityClient): TestUser {
	const userGroupKey = symmetricCipherUtils.aes256RandomKey()
	const mailGroupKey = symmetricCipherUtils.aes256RandomKey()
	const adminGroupKey = symmetricCipherUtils.aes256RandomKey()

	const userGroup = createTestEntity(GroupTypeRef, {
		_id: idToElementId("userGroup" + name),
		type: GroupType.User,
		currentKeys: null,
		groupKeyVersion: "0",
	})

	const mailGroup = createTestEntity(GroupTypeRef, {
		_id: idToElementId("mailGroup" + name),
		type: GroupType.Mail,
		currentKeys: null,
		groupKeyVersion: "0",
	})

	const adminGroup = createTestEntity(GroupTypeRef, {
		_id: idToElementId("adminGroup" + name),
		type: GroupType.Admin,
		currentKeys: null,
		groupKeyVersion: "0",
	})

	const userGroupMembership = createTestEntity(GroupMembershipTypeRef, {
		group: elementIdToId(userGroup._id),
	})
	const mailGroupMembership = createTestEntity(GroupMembershipTypeRef, {
		group: elementIdToId(mailGroup._id),
	})
	const adminGroupMembership = createTestEntity(GroupMembershipTypeRef, {
		group: elementIdToId(adminGroup._id),
	})

	const user = createTestEntity(UserTypeRef, {
		userGroup: userGroupMembership,
		memberships: [mailGroupMembership, adminGroupMembership],
	})

	when(entityClient.load(GroupTypeRef, userGroup._id)).thenResolve(userGroup)
	when(entityClient.load(GroupTypeRef, mailGroup._id)).thenResolve(mailGroup)
	when(entityClient.load(GroupTypeRef, adminGroup._id)).thenResolve(adminGroup)
	return {
		user,
		userGroup,
		mailGroup,
		adminGroup,
		userGroupKey,
		mailGroupKey,
		adminGroupKey,
		name,
	}
}

/**
 * Helper function to mock the user facade so that the given test user is considered as logged-in user.
 */
export function configureLoggedInUser(testUser: TestUser, userFacade: UserFacade, keyLoaderFacade: KeyLoaderFacade) {
	const userGroupId = elementIdToId(testUser.userGroup._id)
	const mailGroupId = elementIdToId(testUser.mailGroup._id)
	const adminGroupId: string = elementIdToId(testUser.adminGroup._id)

	when(userFacade.getLoggedInUser()).thenReturn(testUser.user)
	when(keyLoaderFacade.getCurrentSymGroupKey(mailGroupId)).thenResolve({
		object: testUser.mailGroupKey,
		version: 0,
	})
	when(keyLoaderFacade.getCurrentSymGroupKey(userGroupId)).thenResolve({
		object: testUser.userGroupKey,
		version: 0,
	})
	when(keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)).thenResolve({
		object: testUser.adminGroupKey,
		version: 0,
	})
	when(userFacade.hasGroup(userGroupId)).thenReturn(true)
	when(userFacade.hasGroup(mailGroupId)).thenReturn(true)
	when(userFacade.hasGroup(adminGroupId)).thenReturn(true)
	when(userFacade.getCurrentUserGroupKey()).thenReturn({ object: testUser.userGroupKey, version: 0 })
	when(userFacade.isLeader()).thenReturn(true)
	when(userFacade.isFullyLoggedIn()).thenReturn(true)
	when(keyLoaderFacade.loadSymGroupKey(mailGroupId, 0, null)).thenResolve(testUser.mailGroupKey)
	when(keyLoaderFacade.loadSymGroupKey(userGroupId, 0, null)).thenResolve(testUser.userGroupKey)
	when(keyLoaderFacade.loadSymGroupKey(adminGroupId, 0, null)).thenResolve(testUser.adminGroupKey)
}
