import o from "@tutao/otest"
import td, { instance, matchers, object, when } from "testdouble"

import { RestClient, restError } from "../../../src/platform-kit/rest-client"
import { HttpMethod } from "../../../src/platform-kit/rest-client/types"
import {
	Aes,
	Aes128Key,
	AesCbcFacade,
	AesKey,
	AesKeyLength,
	Bcrypt,
	createAuthVerifier,
	CryptoWrapper,
	getKeyLengthInBytes,
	KeyEncryption,
	keyToUint8Array,
	random,
	sha256Hash,
	SymmetricCipherFacade,
	SymmetricCipherUtils,
	X25519,
} from "../../../src/platform-kit/crypto"
import { AsyncLoginStateOptions, LoginFacade, LoginFailReason, LoginListener, ResumeSessionState } from "../../../src/platform-kit/base/facades/LoginFacade"
import { IServiceExecutor } from "../../../src/platform-kit/network/ServiceRequest"
import { EntityClient } from "../../../src/platform-kit/network/EntityClient"
import { CryptoFacade } from "../../../src/platform-kit/base/base-crypto/CryptoFacade"
import { UserFacade } from "../../../src/platform-kit/base/facades/UserFacade"
import { defer, DeferredObject, uint8ArrayToBase64 } from "../../../src/platform-kit/utils"
import { RolloutType, EnvProviderSingleton, TutanotaConstants } from "../../../src/platform-kit/app-env"
import { SessionType } from "../../../src/platform-kit/app-env/SessionType"
import { EventBusClient } from "../../../src/app-kit/local-store/event/EventBusClient.js"
import { BlobAccessTokenFacade } from "../../../src/platform-kit/network/BlobAccessTokenFacade.js"
import { EntropyFacade } from "../../../src/platform-kit/base/facades/EntropyFacade.js"
import { DatabaseKeyFactory } from "../../../src/platform-kit/base/base-crypto/DatabaseKeyFactory.js"
import { clientInitializedTypeModelResolver, createTestEntity, instancePipelineFromTypeModelResolver } from "../TestUtils.js"
import { KeyRotationFacade, KeyRotationRolloutAction } from "../../../src/platform-kit/base/base-crypto/KeyRotationFacade.js"
import { InstancePipeline, TypeModelResolver } from "../../../src/platform-kit/instance-pipeline"
import { CacheManagementFacade } from "../../../src/applications/common/api/worker/facades/lazy/CacheManagementFacade.js"
import { RolloutFacade } from "../../../src/platform-kit/base/facades/RolloutFacade"
import { ConnectMode } from "../../../src/platform-kit/network/Constants"
import { Argon2idFacade } from "../../../src/platform-kit/base/base-crypto/WasmArgon2idFacade"
import { Credentials, CredentialType } from "../../../src/platform-kit/network/types"
import { TutanotaPropertiesTypeRef } from "@tutao/entities/tutanota"
import {
	ChangeKdfService_POST,
	createSaltReturn,
	CreateSessionReturnTypeRef,
	GroupInfoTypeRef,
	GroupMembershipTypeRef,
	SaltReturnTypeRef,
	SaltService_GET,
	SessionService_POST,
	SessionTypeRef,
	User,
	UserExternalAuthInfoTypeRef,
	UserTypeRef,
} from "@tutao/entities/sys"
import { DEFAULT_KDF_TYPE, KdfType } from "../../../src/platform-kit/base/base-crypto/Constants.js"
import { AccountType } from "../../../src/entities/sys/Utils"
import { CacheStorageLateInitializer, EphemeralStorageArgs, OfflineStorageArgs } from "../../../src/platform-kit/base/facades/CacheStorageLateInitializer"
import { DefaultLoginListener } from "../../../src/applications/common/api/worker/utils/DefaultLoginListener"
import { CacheMode, DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS } from "../../../src/platform-kit/instance-pipeline/RestClientOptions"
import { idToElementId } from "../../../src/platform-kit/meta"
import { uint8ArrayTo256Key } from "@tutao/crypto/symmetric-cipher-utils"
import { InstanceKeyFacade } from "../../../src/platform-kit/base/base-crypto/InstanceKeyFacade"
import { InstanceKeySharingRolloutAction } from "../../../src/platform-kit/base/base-crypto/InstanceKeySharingRolloutAction"
import { AeadFacade } from "@tutao/crypto/aead-facade"
import { SymmetricKeyDeriver } from "@tutao/crypto/symmetric-key-deriver"
import { TsIterator } from "../../../src/lang-api/common"

const { anything, argThat } = matchers

const PASSWORD_KEY = uint8ArrayTo256Key(new Uint8Array(Array(getKeyLengthInBytes(AesKeyLength.Aes256)).keys()))

/** Verify using testdouble, but register as an ospec assertion */
export function verify(demonstration: any, config?: td.VerificationConfig) {
	function check(demonstration) {
		try {
			td.verify(demonstration, config)
			return {
				pass: true,
				message: "Successful verification",
			}
		} catch (e) {
			return {
				pass: false,
				message: e.toString(),
			}
		}
	}

	o(demonstration).satisfies(check)
}

const SALT = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])

async function makeUser(
	userId: Id,
	keyEncryption: KeyEncryption,
	kdfVersion: KdfType = DEFAULT_KDF_TYPE,
	userPassphraseKey: AesKey = PASSWORD_KEY,
): Promise<User> {
	const groupKey = keyEncryption.encryptKey(userPassphraseKey, new Aes128Key([3229306880, 2716953871, 4072167920, 3901332676]))

	return createTestEntity(UserTypeRef, {
		_id: idToElementId(userId),
		verifier: sha256Hash(createAuthVerifier(userPassphraseKey)),
		userGroup: createTestEntity(GroupMembershipTypeRef, {
			group: "groupId",
			symEncGKey: groupKey,
			groupInfo: ["groupInfoListId", "groupInfoElId"],
		}),
		kdfVersion,
		externalAuthInfo: createTestEntity(UserExternalAuthInfoTypeRef, {
			latestSaltHash: SALT,
		}),
	})
}

async function createSessionJson(userId: string, accessKey: AesKey, instancePipeline: InstancePipeline, symmetricCipherUtils: SymmetricCipherUtils) {
	const session = createTestEntity(SessionTypeRef, {
		user: userId,
		accessKey: keyToUint8Array(accessKey),
	})
	const encryptedInstance = await instancePipeline.mapAndEncrypt(SessionTypeRef, session, symmetricCipherUtils.aes256RandomKey())
	return encryptedInstance.getJsonRepresentation()
}

o.spec("LoginFacadeTest", function () {
	let facade: LoginFacade
	let serviceExecutor: IServiceExecutor
	let restClientMock: RestClient
	let entityClientMock: EntityClient
	let loginListener: LoginListener
	let instancePipeline: InstancePipeline
	let cryptoFacadeMock: CryptoFacade
	let cacheStorageInitializerMock: CacheStorageLateInitializer
	let eventBusClientMock: EventBusClient
	let usingOfflineStorage: boolean
	let userFacade: UserFacade
	let entropyFacade: EntropyFacade
	let blobAccessTokenFacade: BlobAccessTokenFacade
	let databaseKeyFactoryMock: DatabaseKeyFactory
	let argon2idFacade: Argon2idFacade
	let cacheManagmentFacadeMock: CacheManagementFacade
	let typeModelResolver: TypeModelResolver
	let rolloutFacade: RolloutFacade
	let symmetricCipherUtils: SymmetricCipherUtils
	let keyEncryption: KeyEncryption
	let cryptoWrapper: CryptoWrapper

	const login = "born.slippy@tuta.io"

	o.beforeEach(function () {
		serviceExecutor = object()
		when(serviceExecutor.execute(SaltService_GET, anything(), null), { ignoreExtraArgs: true }).thenResolve(
			createTestEntity(SaltReturnTypeRef, { salt: SALT, kdfVersion: DEFAULT_KDF_TYPE }),
		)

		restClientMock = instance(RestClient)
		entityClientMock = instance(EntityClient)
		when(entityClientMock.loadRoot(TutanotaPropertiesTypeRef, anything())).thenResolve(createTestEntity(TutanotaPropertiesTypeRef))

		typeModelResolver = clientInitializedTypeModelResolver()
		symmetricCipherUtils = new SymmetricCipherUtils(random)
		const symmetricCipherFacade = new SymmetricCipherFacade(
			new AesCbcFacade(),
			new AeadFacade(symmetricCipherUtils),
			new SymmetricKeyDeriver(),
			symmetricCipherUtils,
		)
		instancePipeline = instancePipelineFromTypeModelResolver(random, symmetricCipherFacade, typeModelResolver)
		cryptoFacadeMock = object()
		usingOfflineStorage = false
		cacheStorageInitializerMock = object()
		when(cacheStorageInitializerMock.initialize(matchers.isA(OfflineStorageArgs))).thenDo(async () => {
			return {
				isPersistent: usingOfflineStorage,
				isNewOfflineDb: false,
			}
		})
		when(cacheStorageInitializerMock.initialize(matchers.isA(EphemeralStorageArgs))).thenResolve({
			isPersistent: false,
			isNewOfflineDb: false,
		})
		userFacade = object()
		loginListener = new DefaultLoginListener(() => eventBusClientMock, object(), userFacade)
		entropyFacade = object()
		blobAccessTokenFacade = object()
		databaseKeyFactoryMock = object()
		argon2idFacade = object()
		when(argon2idFacade.generateKeyFromPassphrase(anything(), anything())).thenResolve(PASSWORD_KEY)
		cacheManagmentFacadeMock = object()
		rolloutFacade = object()
		const aes = new Aes(symmetricCipherFacade)
		keyEncryption = new KeyEncryption(symmetricCipherFacade, aes)
		cryptoWrapper = new CryptoWrapper(symmetricCipherUtils, aes, keyEncryption, new X25519(random))

		facade = new LoginFacade(
			restClientMock,
			entityClientMock,
			loginListener,
			instancePipeline,
			cryptoFacadeMock,
			instance(KeyRotationFacade),
			instance(InstanceKeyFacade),
			cacheStorageInitializerMock,
			serviceExecutor,
			userFacade,
			blobAccessTokenFacade,
			entropyFacade,
			databaseKeyFactoryMock,
			argon2idFacade,
			entityClientMock,
			async (error: Error) => {},
			async () => cacheManagmentFacadeMock,
			typeModelResolver,
			rolloutFacade,
			object(),
			object(),
			keyEncryption,
			cryptoWrapper,
			symmetricCipherUtils,
			random,
			new Bcrypt(random),
			EnvProviderSingleton.envProvider,
		)

		eventBusClientMock = instance(EventBusClient)

		when(rolloutFacade.getScheduledRolloutTypes()).thenResolve(TsIterator.fromIterable([]))
	})

	o.spec("Creating new sessions", function () {
		o.spec("initializing cache storage", function () {
			const dbKey = new Uint8Array([1, 2, 3, 4, 1, 2, 3, 4])
			const passphrase = "hunter2"
			const userId = "userId"
			const accessToken = "accessToken"

			o.beforeEach(async function () {
				when(serviceExecutor.execute(SessionService_POST, anything(), null), { ignoreExtraArgs: true }).thenResolve(
					createTestEntity(CreateSessionReturnTypeRef, {
						user: userId,
						accessToken: accessToken,
						challenges: [],
					}),
				)
				when(
					entityClientMock.load(UserTypeRef, idToElementId(userId), { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly }),
				).thenReturn(makeUser(userId, keyEncryption))
			})

			o.test("When a database key is provided and session is persistent it is passed to the local-store storage initializer", async function () {
				await facade.createSession(login, passphrase, "client", SessionType.Persistent, dbKey)
				const expectedStorageArgs = new OfflineStorageArgs(userId, dbKey, false)
				verify(cacheStorageInitializerMock.initialize(expectedStorageArgs))
				verify(databaseKeyFactoryMock.generateKey(), { times: 0 })
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			})
			o.test("When no database key is provided and session is persistent, a key is generated and we attempt local-store db init", async function () {
				const databaseKey = Uint8Array.from([1, 2, 3, 4])
				when(databaseKeyFactoryMock.generateKey()).thenResolve(databaseKey)
				await facade.createSession(login, passphrase, "client", SessionType.Persistent, null)
				const expectedStorageArgs = new OfflineStorageArgs(userId, databaseKey, true)
				verify(cacheStorageInitializerMock.initialize(expectedStorageArgs))
				verify(databaseKeyFactoryMock.generateKey(), { times: 1 })
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			})
			o.test("When no database key is provided and session is Login, nothing is passed to the local-store storage initialzier", async function () {
				await facade.createSession(login, passphrase, "client", SessionType.Login, null)
				verify(cacheStorageInitializerMock.initialize(new EphemeralStorageArgs(userId)))
				verify(databaseKeyFactoryMock.generateKey(), { times: 0 })
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			})
			o.test("When no database key is provided and session is persistent, valid credentials are returned", async () => {
				const result = await facade.createSession(login, passphrase, "client", SessionType.Persistent, null)
				const credentials = result.credentials
				o(credentials.encryptedPassphraseKey).notEquals(null) // TODO: Verify the value (maybe via size?)
				o(credentials.login).equals(login)
				o(credentials.userId).equals(userId)
				o(credentials.encryptedPassword?.length).notEquals(null) // TODO: Verify the value (maybe via size?)
				o(credentials.encryptedPassword).notEquals(null)
				o(credentials.type).equals(CredentialType.Internal)
				o(credentials.accessToken).equals(accessToken)
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			})

			o.spec("Rollouts are configured", function () {
				o.test("AdminOrUserGroupKeyRotation rollout is configured", async function () {
					when(rolloutFacade.getScheduledRolloutTypes()).thenResolve(TsIterator.fromIterable([RolloutType.AdminOrUserGroupKeyRotation]))

					await facade.createSession(login, passphrase, "client", SessionType.Persistent, null)
					verify(
						rolloutFacade.configureRollout(
							RolloutType.AdminOrUserGroupKeyRotation,
							argThat((arg) => arg instanceof KeyRotationRolloutAction),
						),
					)
					verify(eventBusClientMock.connect(ConnectMode.Initial))
				})

				o.test("OtherGroupKeyRotation rollout is configured", async function () {
					when(rolloutFacade.getScheduledRolloutTypes()).thenResolve(TsIterator.fromIterable([RolloutType.OtherGroupKeyRotation]))

					await facade.createSession(login, passphrase, "client", SessionType.Persistent, null)
					verify(
						rolloutFacade.configureRollout(
							RolloutType.OtherGroupKeyRotation,
							argThat((arg) => arg instanceof KeyRotationRolloutAction),
						),
					)
					verify(eventBusClientMock.connect(ConnectMode.Initial))
				})
				o.test("InstanceKeySharing rollout is configured", async function () {
					when(rolloutFacade.getScheduledRolloutTypes()).thenResolve(TsIterator.fromIterable([RolloutType.InstanceKeySharing]))

					await facade.createSession(login, passphrase, "client", SessionType.Persistent, null)
					verify(
						rolloutFacade.configureRollout(
							RolloutType.InstanceKeySharing,
							argThat((arg) => arg instanceof InstanceKeySharingRolloutAction),
						),
					)
					verify(eventBusClientMock.connect(ConnectMode.Initial))
				})
			})
		})
	})

	o.spec("Resuming existing sessions", function () {
		o.spec("initializing cache storage", function () {
			const dbKey = new Uint8Array([1, 2, 3, 4, 1, 2, 3, 4])
			const passphrase = "hunter2"
			const userId = "userId"
			const accessKey = new Aes128Key([3229306880, 2716953871, 4072167920, 3901332677])
			const accessToken = "accessToken"

			let credentials: Credentials
			let user: User

			o.beforeEach(async function () {
				user = await makeUser(userId, keyEncryption)

				credentials = {
					/**
					 * Identifier which we use for logging in.
					 * Email address used to log in for internal users, userId for external users.
					 * */
					login: login,

					/** Session#accessKey encrypted password. Is set when session is persisted. */
					encryptedPassword: uint8ArrayToBase64(cryptoWrapper.encryptString(accessKey, passphrase)), // We can't call encryptString in the top level of spec because `random` isn't initialized yet
					encryptedPassphraseKey: null,
					accessToken,
					userId,
					type: CredentialType.Internal,
				}

				when(entityClientMock.load(UserTypeRef, idToElementId(userId))).thenResolve(user)
				when(
					entityClientMock.load(UserTypeRef, idToElementId(userId), { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly }),
				).thenResolve(user)

				// The call to /sys/session/...
				when(
					restClientMock.request(
						matchers.argThat((path) => typeof path === "string" && path.startsWith("/rest/sys/session/")),
						HttpMethod.GET,
						anything(),
					),
				).thenResolve(createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils))
			})

			o.test("When resuming a session and there is a database key, it is passed to local-store storage initialization", async function () {
				usingOfflineStorage = true
				await facade.resumeSession(credentials, null, dbKey)
				const expectedStorageArgs = new OfflineStorageArgs(userId, dbKey, false)
				verify(cacheStorageInitializerMock.initialize(expectedStorageArgs))
			})

			o.test("When resuming a session and there is no database key, nothing is passed to local-store storage initialization", async function () {
				usingOfflineStorage = true
				await facade.resumeSession(credentials, null, null)
				verify(cacheStorageInitializerMock.initialize(new EphemeralStorageArgs(userId)))
			})

			o.test("when resuming a session and the local-store initialization has created a new database, we do synchronous login", async function () {
				usingOfflineStorage = true
				user.accountType = AccountType.PAID
				const expectedStorageArgs = new OfflineStorageArgs(userId, dbKey, false)
				when(cacheStorageInitializerMock.initialize(expectedStorageArgs)).thenResolve({
					isPersistent: true,
					isNewOfflineDb: true,
				})

				await facade.resumeSession(credentials, null, dbKey)

				o(facade.asyncLoginState).deepEquals({ state: AsyncLoginStateOptions.Idle, failure: null })(
					"Synchronous login occured, so once resume returns we have already logged in",
				)
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			})

			o.test("when resuming a session and the local-store initialization has an existing database, we do async login", async function () {
				usingOfflineStorage = true
				user.accountType = AccountType.PAID

				when(cacheStorageInitializerMock.initialize(new OfflineStorageArgs(userId, dbKey, false))).thenResolve({
					isPersistent: true,
					isNewOfflineDb: false,
				})

				await facade.resumeSession(credentials, null, dbKey)

				o(facade.asyncLoginState).deepEquals({ state: AsyncLoginStateOptions.Running, failure: null })("Async login occurred so it is still running")
			})

			o.test("when resuming a session and a notAuthenticatedError is thrown, the error is propagated to the main thread", async function () {
				usingOfflineStorage = true
				when(
					restClientMock.request(
						matchers.argThat((path) => path.startsWith("/rest/sys/session/")),
						HttpMethod.GET,
						anything(),
					),
				).thenReject(new restError.NotAuthenticatedError("not your cheese"))

				const res = await facade.resumeSession(
					credentials,
					{
						salt: SALT,
						kdfType: DEFAULT_KDF_TYPE,
					},
					dbKey,
				)
				await res.asyncResumeCompleted
				verify(loginListener.onLoginFailure(LoginFailReason.SessionExpired))
			})

			o.test("when resuming a session with credentials that don't have encryptedPassphraseKey it is assigned", async () => {
				usingOfflineStorage = true
				await facade.resumeSession(credentials, null, null)

				verify(
					loginListener.onFullLoginSuccess(
						SessionType.Persistent,
						anything(),
						argThat((credentials: Credentials) => credentials.encryptedPassphraseKey != null),
					),
				)
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			})
		})

		o.spec("account type combinations", function () {
			let credentials: Credentials
			const dbKey = new Uint8Array([1, 2, 3, 4, 1, 2, 3, 4])
			const passphrase = "hunter2"
			const userId = "userId"
			const accessKey = new Aes128Key([3229306880, 2716953871, 4072167920, 3901332677])
			const accessToken = "accessToken"

			let user: User
			let calls: string[]
			let fullLoginDeferred: DeferredObject<void>

			o.beforeEach(async function () {
				user = await makeUser(userId, keyEncryption)
				credentials = {
					/**
					 * Identifier which we use for logging in.
					 * Email address used to log in for internal users, userId for external users.
					 * */
					login: login,

					/** Session#accessKey encrypted password. Is set when session is persisted. */
					encryptedPassword: uint8ArrayToBase64(cryptoWrapper.encryptString(accessKey, passphrase)), // We can't call encryptString in the top level of spec because `random` isn't initialized yet
					accessToken,
					userId,
					type: "internal",
				} as Credentials

				when(entityClientMock.load(UserTypeRef, idToElementId(userId))).thenResolve(user)
				when(
					entityClientMock.load(UserTypeRef, idToElementId(userId), { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly }),
				).thenResolve(user)

				calls = []
				// .thenReturn(sessionServiceDefer)
				when(userFacade.setUser(anything())).thenDo(() => {
					calls.push("setUser")
				})
				when(userFacade.isPartiallyLoggedIn()).thenDo(() => calls.includes("setUser"))

				fullLoginDeferred = defer()
				when(eventBusClientMock.connect(matchers.anything())).thenDo(() => fullLoginDeferred.resolve())
			})

			o("When using local-store as a free user and with stable connection, async login", async function () {
				usingOfflineStorage = true
				user.accountType = AccountType.FREE
				await testSuccessfulAsyncLogin()
			})

			o("When using local-store as a free user with unstable connection, local-store is given to free users", async function () {
				usingOfflineStorage = true
				user.accountType = AccountType.FREE
				await testConnectionFailingAsyncLogin()
			})

			o("When using local-store as premium user with stable connection, async login", async function () {
				usingOfflineStorage = true
				user.accountType = AccountType.PAID
				await testSuccessfulAsyncLogin()
			})

			o("When using local-store as premium user with unstable connection, async login with later retry", async function () {
				usingOfflineStorage = true
				user.accountType = AccountType.PAID
				await testConnectionFailingAsyncLogin()
			})

			o("When not using local-store as free user with connection, sync login", async function () {
				usingOfflineStorage = false
				user.accountType = AccountType.FREE
				await testSuccessfulSyncLogin()
			})

			o("When not using local-store as free user with unstable connection, sync login with connection error", async function () {
				usingOfflineStorage = false
				user.accountType = AccountType.FREE
				await testConnectionFailingSyncLogin()
			})

			o("When not using local-store as premium user with stable connection, sync login", async function () {
				usingOfflineStorage = false
				user.accountType = AccountType.PAID
				await testSuccessfulSyncLogin()
			})
			o("When not using local-store as premium with unstable connection, sync login with connection error", async function () {
				usingOfflineStorage = false
				user.accountType = AccountType.PAID
				await testConnectionFailingSyncLogin()
			})

			async function testSuccessfulSyncLogin() {
				when(restClientMock.request(anything(), HttpMethod.GET, anything())).thenDo(async () => {
					calls.push("sessionService")
					return await createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils)
				})

				await facade
					.resumeSession(
						credentials,
						user.salt == null
							? null
							: {
									salt: user.salt,
									kdfType: DEFAULT_KDF_TYPE,
								},
						dbKey,
					)
					.finally(() => {
						calls.push("return")
					})
				o(calls).deepEquals(["sessionService", "setUser", "return"])
			}

			async function testConnectionFailingSyncLogin() {
				when(restClientMock.request(anything(), HttpMethod.GET, anything())).thenDo(async () => {
					calls.push("sessionService")
					throw new restError.ConnectionError("Oopsie 3")
				})

				await o(() =>
					facade.resumeSession(
						credentials,
						{
							salt: user.salt!,
							kdfType: DEFAULT_KDF_TYPE,
						},
						dbKey,
					),
				).asyncThrows(restError.ConnectionError)
				o(calls).deepEquals(["sessionService"])
			}

			async function testSuccessfulAsyncLogin() {
				when(restClientMock.request(anything(), HttpMethod.GET, anything())).thenDo(async () => {
					calls.push("sessionService")
					return createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils)
				})

				const deferred: DeferredObject<void> = defer()
				when(eventBusClientMock.connect(matchers.anything())).thenDo(() => deferred.resolve())

				const result = await facade.resumeSession(
					credentials,
					{
						salt: user.salt!,
						kdfType: DEFAULT_KDF_TYPE,
					},
					dbKey,
				)

				o(result.state).equals(ResumeSessionState.Success)

				await deferred.promise

				// we would love to prove that part of the login is done async but without injecting some asyncExecutor it's a bit tricky to do
				// we assume to have setUser twice, once using caching entity client and once using non caching entity client.
				o(calls).deepEquals(["setUser", "sessionService", "setUser"])

				// just wait for the async login to not bleed into other test cases or to not randomly fail
				await fullLoginDeferred.promise
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			}

			async function testConnectionFailingAsyncLogin() {
				const connectionError = new restError.ConnectionError("Oopsie 2")
				when(restClientMock.request(anything(), HttpMethod.GET, anything())).thenDo(async () => {
					calls.push("sessionService")
					throw connectionError
				})

				const result = await facade.resumeSession(
					credentials,
					{
						salt: user.salt!,
						kdfType: DEFAULT_KDF_TYPE,
					},
					dbKey,
				)

				// wait for async resume session
				await result.asyncResumeCompleted

				console.log("after resolve " + calls.toString())

				o(result.state).equals(ResumeSessionState.Success)
				o(calls).deepEquals(["setUser", "sessionService"])

				// Did not finish login
				verify(userFacade.unlockUserGroupKey(anything()), { times: 0 })
			}
		})

		o.spec("async login", function () {
			let credentials: Credentials
			const dbKey = new Uint8Array([1, 2, 3, 4, 1, 2, 3, 4])
			const passphrase = "hunter2"
			const userId = "userId"
			const accessKey = new Aes128Key([3229306880, 2716953871, 4072167920, 3901332677])
			const accessToken = "accessToken"
			let calls: string[]
			let fullLoginDeferred: DeferredObject<void>

			let user: User

			o.beforeEach(async function () {
				user = await makeUser(userId, keyEncryption)
				usingOfflineStorage = true
				user.accountType = AccountType.PAID

				credentials = {
					/**
					 * Identifier which we use for logging in.
					 * Email address used to log in for internal users, userId for external users.
					 * */
					login: login,

					/** Session#accessKey encrypted password. Is set when session is persisted. */
					encryptedPassword: uint8ArrayToBase64(cryptoWrapper.encryptString(accessKey, passphrase)), // We can't call encryptString in the top level of spec because `random` isn't initialized yet
					accessToken,
					userId,
					type: "internal",
				} as Credentials

				when(entityClientMock.load(UserTypeRef, idToElementId(userId))).thenResolve(user)
				when(
					entityClientMock.load(UserTypeRef, idToElementId(userId), { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly }),
				).thenResolve(user)

				calls = []
				// .thenReturn(sessionServiceDefer)
				when(userFacade.setUser(anything())).thenDo(() => {
					calls.push("setUser")
				})
				when(userFacade.isPartiallyLoggedIn()).thenDo(() => calls.includes("setUser"))

				fullLoginDeferred = defer()
				when(eventBusClientMock.connect(matchers.anything())).thenDo(() => fullLoginDeferred.resolve())
			})

			o("When successfully logged in, userFacade is initialised", async function () {
				const groupInfo = createTestEntity(GroupInfoTypeRef)
				when(entityClientMock.load(GroupInfoTypeRef, user.userGroup.groupInfo)).thenResolve(groupInfo)
				when(restClientMock.request(matchers.contains("sys/session"), HttpMethod.GET, anything())).thenResolve(
					await createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils),
				)

				const result = await facade.resumeSession(
					credentials,
					{
						salt: user.salt!,
						kdfType: DEFAULT_KDF_TYPE,
					},
					dbKey,
				)

				await result.asyncResumeCompleted

				verify(userFacade.setAccessToken("accessToken"))
				verify(userFacade.unlockUserGroupKey(matchers.anything()))
			})

			o("when retrying failed login, userFacade is initialized", async function () {
				const groupInfo = createTestEntity(GroupInfoTypeRef)
				when(entityClientMock.load(GroupInfoTypeRef, user.userGroup.groupInfo)).thenResolve(groupInfo)
				const connectionError = new restError.ConnectionError("test")
				when(userFacade.isFullyLoggedIn()).thenReturn(false)

				when(restClientMock.request(matchers.contains("sys/session"), HttpMethod.GET, anything())).thenReturn(
					Promise.reject(connectionError),
					Promise.resolve(createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils)),
				)

				const result = await facade.resumeSession(
					credentials,
					{
						salt: user.salt!,
						kdfType: DEFAULT_KDF_TYPE,
					},
					dbKey,
				)

				verify(userFacade.setAccessToken("accessToken"))
				verify(userFacade.unlockUserGroupKey(matchers.anything()), { times: 0 })
				verify(eventBusClientMock.connect(ConnectMode.Initial), { times: 0 })

				await result.asyncResumeCompleted

				await facade.retryAsyncLogin()

				await fullLoginDeferred.promise

				verify(userFacade.setAccessToken("accessToken"))
				verify(userFacade.unlockUserGroupKey(matchers.anything()))
			})

			o("when partial login listener fails, async resume is not started and session is reset", async function () {
				const groupInfo = createTestEntity(GroupInfoTypeRef)
				when(entityClientMock.load(GroupInfoTypeRef, user.userGroup.groupInfo)).thenResolve(groupInfo)
				td.replace(loginListener, "onPartialLoginSuccess", async () => {
					throw new Error("partial login failed")
				})

				await o(() => facade.resumeSession(credentials, null, dbKey)).asyncThrows(Error)

				o(facade.asyncLoginState).deepEquals({ state: AsyncLoginStateOptions.Idle, failure: null })
				verify(userFacade.reset())
				verify(restClientMock.request(matchers.contains("sys/session"), HttpMethod.GET, anything()), { times: 0 })
			})

			o("resetSession resets asyncLoginState to Idle", async function () {
				facade.asyncLoginState = {
					state: AsyncLoginStateOptions.Failed,
					failure: { credentials, cacheInfo: { isPersistent: true, isNewOfflineDb: false, databaseKey: dbKey } },
				}

				await facade.resetSession()

				o(facade.asyncLoginState).deepEquals({ state: AsyncLoginStateOptions.Idle, failure: null })
				verify(userFacade.reset())
			})
		})

		o.spec("async login bcrypt", function () {
			let credentials: Credentials
			const dbKey = new Uint8Array([1, 2, 3, 4, 1, 2, 3, 4])
			const passphrase = "hunter2"
			const userId = "userId"
			const accessKey = new Aes128Key([3229306880, 2716953871, 4072167920, 3901332677])
			const accessToken = "accessToken"
			let calls: string[]
			let fullLoginDeferred: DeferredObject<void>

			let user: User

			o.beforeEach(async function () {
				const passphraseKeyData = { kdfType: KdfType.Bcrypt, passphrase, salt: SALT }
				const userPassphraseKey = await facade.deriveUserPassphraseKey(passphraseKeyData)
				user = await makeUser(userId, keyEncryption, KdfType.Bcrypt, userPassphraseKey)
				user.salt = SALT
				usingOfflineStorage = true
				user.accountType = AccountType.PAID

				credentials = {
					/**
					 * Identifier which we use for logging in.
					 * Email address used to log in for internal users, userId for external users.
					 * */
					login: login,

					/** Session#accessKey encrypted password. Is set when session is persisted. */
					encryptedPassword: uint8ArrayToBase64(cryptoWrapper.encryptString(accessKey, passphrase)), // We can't call encryptString in the top level of spec because `random` isn't initialized yet
					accessToken,
					userId,
					type: "internal",
				} as Credentials

				when(entityClientMock.load(UserTypeRef, idToElementId(userId))).thenResolve(user)
				when(
					entityClientMock.load(UserTypeRef, idToElementId(userId), { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly }),
				).thenResolve(user)

				when(serviceExecutor.execute(SaltService_GET, anything(), null), { ignoreExtraArgs: true }).thenResolve(
					createSaltReturn({ salt: SALT, kdfVersion: KdfType.Bcrypt }),
				)

				calls = []
				// .thenReturn(sessionServiceDefer)
				when(userFacade.setUser(anything())).thenDo(() => {
					calls.push("setUser")
				})
				when(userFacade.isPartiallyLoggedIn()).thenDo(() => calls.includes("setUser"))

				fullLoginDeferred = defer()
				when(eventBusClientMock.connect(matchers.anything())).thenDo(() => fullLoginDeferred.resolve())
			})

			o("When successfully logged in, userFacade is initialised", async function () {
				const groupInfo = createTestEntity(GroupInfoTypeRef)
				when(entityClientMock.load(GroupInfoTypeRef, user.userGroup.groupInfo)).thenResolve(groupInfo)
				when(restClientMock.request(matchers.contains("sys/session"), HttpMethod.GET, anything())).thenReturn(
					createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils),
				)

				await facade.resumeSession(credentials, null, dbKey)

				await fullLoginDeferred.promise

				verify(userFacade.setAccessToken("accessToken"))
				verify(userFacade.unlockUserGroupKey(matchers.anything()))
			})
		})

		o.spec("external sessions", function () {
			const passphrase = "hunter2"
			const userId = "userId"
			const accessKey = new Aes128Key([3229306880, 2716953871, 4072167920, 3901332677])
			const accessToken = "accessToken"

			let user: User
			let credentials: Credentials

			o.beforeEach(async function () {
				credentials = {
					/**
					 * Identifier which we use for logging in.
					 * Email address used to log in for internal users, userId for external users.
					 * */
					login: userId,

					/** Session#accessKey encrypted password. Is set when session is persisted. */
					encryptedPassword: uint8ArrayToBase64(cryptoWrapper.encryptString(accessKey, passphrase)), // We can't call encryptString in the top level of spec because `random` isn't initialized yet
					accessToken,
					userId,
					type: "internal",
				} as Credentials

				user = await makeUser(userId, keyEncryption)
				user.externalAuthInfo = createTestEntity(UserExternalAuthInfoTypeRef, {
					latestSaltHash: sha256Hash(SALT),
				})

				when(entityClientMock.load(UserTypeRef, idToElementId(userId))).thenResolve(user)
				when(
					entityClientMock.load(UserTypeRef, idToElementId(userId), { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly }),
				).thenResolve(user)

				when(restClientMock.request(matchers.contains("sys/session"), HttpMethod.GET, anything())).thenReturn(
					createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils),
				)
			})

			o("when the salt is not outdated, login works", async function () {
				const result = await facade.resumeSession(
					credentials,
					{
						salt: SALT,
						kdfType: DEFAULT_KDF_TYPE,
					},
					null,
				)

				o(result.state).equals(ResumeSessionState.Success)
				verify(eventBusClientMock.connect(ConnectMode.Initial))
			})

			o("when the salt is outdated, AccessExpiredError is thrown", async function () {
				user.externalAuthInfo!.latestSaltHash = new Uint8Array([1, 2, 3])

				await o(() =>
					facade.resumeSession(
						credentials,
						{
							salt: SALT,
							kdfType: DEFAULT_KDF_TYPE,
						},
						null,
					),
				).asyncThrows(restError.AccessExpiredError)
				verify(restClientMock.request(matchers.contains("sys/session"), HttpMethod.DELETE, anything()), { times: 0 })
			})

			o("when the password is outdated, NotAuthenticatedError is thrown", async function () {
				user.verifier = new Uint8Array([1, 2, 3])
				when(restClientMock.request(matchers.contains("sys/session"), HttpMethod.DELETE, anything())).thenResolve(null)

				await o(() =>
					facade.resumeSession(
						credentials,
						{
							salt: SALT,
							kdfType: DEFAULT_KDF_TYPE,
						},
						null,
					),
				).asyncThrows(restError.NotAuthenticatedError)
				verify(restClientMock.request(matchers.contains("sys/session"), HttpMethod.DELETE, anything()))
			})
		})

		o.spec("external sessions bcrypt", function () {
			const passphrase = "hunter2"
			const userId = "userId"
			const accessKey = new Aes128Key([3229306880, 2716953871, 4072167920, 3901332677])
			const accessToken = "accessToken"

			let user: User
			let credentials: Credentials

			o.beforeEach(async function () {
				credentials = {
					/**
					 * Identifier which we use for logging in.
					 * Email address used to log in for internal users, userId for external users.
					 * */
					login: userId,

					/** Session#accessKey encrypted password. Is set when session is persisted. */
					encryptedPassword: uint8ArrayToBase64(cryptoWrapper.encryptString(accessKey, passphrase)), // We can't call encryptString in the top level of spec because `random` isn't initialized yet
					accessToken,
					userId,
					type: "internal",
				} as Credentials

				const passphraseKeyData = { kdfType: KdfType.Bcrypt, passphrase, salt: SALT }
				const userPassphraseKey = await facade.deriveUserPassphraseKey(passphraseKeyData)
				user = await makeUser(userId, keyEncryption, KdfType.Bcrypt, userPassphraseKey)
				user.externalAuthInfo = createTestEntity(UserExternalAuthInfoTypeRef, {
					latestSaltHash: sha256Hash(SALT),
				})

				when(entityClientMock.load(UserTypeRef, idToElementId(userId))).thenResolve(user)
				when(
					entityClientMock.load(UserTypeRef, idToElementId(userId), { ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly }),
				).thenResolve(user)

				when(restClientMock.request(matchers.contains("sys/session"), HttpMethod.GET, anything())).thenReturn(
					createSessionJson(userId, accessKey, instancePipeline, symmetricCipherUtils),
				)
			})

			o("when the salt is not outdated, login works", async function () {
				const result = await facade.resumeSession(
					credentials,
					{
						salt: SALT,
						kdfType: KdfType.Bcrypt,
					},
					null,
				)

				o(result.state).equals(ResumeSessionState.Success)
			})
		})
	})

	o.spec("Migrating the KDF", function () {
		o("When the migration is enabled, a new key is derived from the same password with Argon2", async function () {
			const user = await makeUser("userId", keyEncryption, KdfType.Bcrypt)
			user.salt = SALT

			when(userFacade.getCurrentUserGroupKey()).thenReturn({ object: new Aes128Key([1, 2, 3, 4]), version: 0 })
			;(TutanotaConstants.Const.EXECUTE_KDF_MIGRATION satisfies boolean) = true
			await facade.migrateKdfType(KdfType.Argon2id, "hunter2", user)

			verify(
				argon2idFacade.generateKeyFromPassphrase(
					"hunter2",
					argThat((arg) => {
						return arg !== SALT
					}),
				),
			)
			verify(
				serviceExecutor.execute(
					ChangeKdfService_POST,
					argThat(({ kdfVersion, oldVerifier, pwEncUserGroupKey, salt, verifier }) => {
						return kdfVersion === KdfType.Argon2id
					}),
					null,
				),
			)
			verify(cacheManagmentFacadeMock.reloadUser())
		})
		o.afterEach(() => {
			;(TutanotaConstants.Const.EXECUTE_KDF_MIGRATION satisfies boolean) = false
		})
	})
})
