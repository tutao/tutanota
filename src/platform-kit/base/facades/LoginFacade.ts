import {
	arrayEquals,
	assertNotNull,
	base64ToBase64Ext,
	base64ToBase64Url,
	base64ToUint8Array,
	base64UrlToBase64,
	defer,
	DeferredObject,
	hexToUint8Array,
	isNotNull,
	lazyAsync,
	neverNull,
	Nullable,
	ofClass,
	uint8ArrayToBase64,
	utf8Uint8ArrayToString,
} from "@tutao/utils"
import { elementIdToId, GENERATED_ID_BYTES_LENGTH, idToElementId, isSameId, isSameSingleId, NullEntity } from "@tutao/meta"
import { CancelledError, DeactivationReason, EnvProvider, ProgrammingError, RolloutType, SessionType, TutanotaConstants } from "@tutao/app-env"
import { RestClient } from "@tutao/rest-client"
import { HttpMethod, MediaType } from "../../rest-client/types"
import { EntityClient } from "../../network/EntityClient"
import {
	Aes256Key,
	AesKey,
	base64ToKey,
	Bcrypt,
	createAuthVerifier,
	createAuthVerifierAsBase64Url,
	CryptoWrapper,
	KeyEncryption,
	KeyLength,
	keyToUint8Array,
	Randomizer,
	sha256Hash,
	SymmetricCipherUtils,
	SymmetricEncryptionScheme,
	TotpSecret,
	TotpVerifier,
	uint8ArrayTo256Key,
	uint8ArrayToKey,
	VersionedKey,
} from "@tutao/crypto"
import { CryptoFacade } from "../base-crypto/CryptoFacade"
import { IServiceExecutor } from "../../network/ServiceRequest"
import { UserFacade } from "./UserFacade"
import { EntropyFacade } from "./EntropyFacade.js"
import { BlobAccessTokenFacade } from "../../network/BlobAccessTokenFacade.js"
import { ApplicationTypesFacade, InstancePipeline, LoggedInUserProvider } from "@tutao/instance-pipeline"
import { KeyRotationFacade, KeyRotationRolloutAction } from "../base-crypto/KeyRotationFacade.js"
import { RolloutFacade } from "./RolloutFacade"
import { Argon2idFacade } from "../base-crypto/WasmArgon2idFacade"
import {
	Challenge,
	createChangeKdfPostIn,
	createChangePasswordPostIn,
	createCreateSessionData,
	createDeleteCustomerData,
	createResetFactorsDeleteData,
	createSaltData,
	createSecondFactorAuthDeleteData,
	createSecondFactorAuthGetData,
	CreateSessionReturn,
	createTakeOverDeletedAddressData,
	createVerifierTokenServiceIn,
	GroupInfo,
	GroupInfoTypeRef,
	RecoverCodeTypeRef,
	SecondFactorAuthData,
	SessionTypeRef,
	SurveyData,
	User,
	UserTypeRef,
	WebsocketLeaderStatus,
} from "../../../entities/sys/TypeRefs"
import { EntityMigrator, EntityRestClient } from "../../network/EntityRestClient"
import { Credentials, CredentialType } from "../../network/types"
import { asKdfType, DEFAULT_KDF_TYPE, ExternalUserKeyDeriver, KdfType } from "../base-crypto/Constants"
import { TypeModelResolver } from "../../instance-pipeline/EntityFunctions"
import {
	ChangeKdfService_POST,
	ChangePasswordService_POST,
	CustomerService_DELETE,
	ResetFactorsService_DELETE,
	SaltService_GET,
	SecondFactorAuthService_DELETE,
	SecondFactorAuthService_GET,
	SecondFactorAuthService_POST,
	SessionService_POST,
	TakeOverDeletedAddressService_POST,
	VerifierTokenService_POST,
} from "@tutao/entities/sys"
import { TutanotaPropertiesTypeRef } from "@tutao/entities/tutanota"
import {
	AccessExpiredError,
	ConnectionError,
	LockedError,
	LoginIncompleteError,
	NotAuthenticatedError,
	NotFoundError,
	SessionExpiredError,
} from "@tutao/rest-client/error"
import { SessionTypeProvider } from "./SessionTypeProvider"
import { CacheStorageLateInitializer, EphemeralStorageArgs, OfflineStorageArgs } from "./CacheStorageLateInitializer"
import { CacheManager } from "../base-crypto/persistence/CacheManager"
import {
	CacheMode,
	DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
	DEFAULT_EXTRA_SERVICE_PARAMS,
	DEFAULT_REST_CLIENT_OPTIONS,
} from "../../instance-pipeline/RestClientOptions"
import { EntityUtils } from "../../instance-pipeline/EntityUtils"
import { IncomingServerJson } from "../../instance-pipeline/TypeMapper"
import { isNull } from "@tutao/lang-api"
import { DatabaseKeyFactory } from "../base-crypto/DatabaseKeyFactory"
import { InstanceKeyFacade } from "../base-crypto/InstanceKeyFacade"
import { InstanceKeySharingRolloutAction } from "../base-crypto/InstanceKeySharingRolloutAction"

EnvProvider.assertWorkerOrNode()

export type NewSessionData = {
	user: User
	userGroupInfo: GroupInfo
	sessionId: IdTuple
	credentials: Credentials
	databaseKey: Nullable<Uint8Array<ArrayBuffer>>
}

export type CacheInfo = {
	isPersistent: boolean
	isNewOfflineDb: boolean
	databaseKey: Nullable<Uint8Array<ArrayBuffer>>
}

interface ResumeSessionResultData {
	user: User
	userGroupInfo: GroupInfo
	sessionId: IdTuple
}

export const enum ResumeSessionState {
	Success,
	Failure,
	OfflineNotAvailableForFree,
}

export type InitCacheOptions = {
	userId: Id
	databaseKey: Nullable<Uint8Array<ArrayBuffer>>
	forceNewDatabase: boolean
}

export type ResumeSessionResult = {
	state: ResumeSessionState
	asyncResumeCompleted: Nullable<Promise<void>>
	data: Nullable<ResumeSessionResultData>
}

export enum AsyncLoginStateOptions {
	Idle,
	Running,
	Failed,
}

export type CredentialAndCacheInfo = {
	credentials: Credentials
	cacheInfo: CacheInfo
}
export type AsyncLoginState = {
	state: AsyncLoginStateOptions
	failure: Nullable<CredentialAndCacheInfo>
}

/**
 * All attributes that are required to derive the passphrase key.
 */
export type PassphraseKeyData = {
	kdfType: KdfType
	salt: Uint8Array<ArrayBuffer>
	passphrase: string
}

export const enum LoginFailReason {
	SessionExpired,
	Error,
}

export interface LoginListener {
	/**
	 * Partial login reached (offline or online login), user can be accessed but network requests might fail.
	 */
	onPartialLoginSuccess(sessionType: SessionType, cacheInfo: CacheInfo, credentials: Credentials): Promise<void>

	/**
	 * Full login reached: any network requests can be made
	 */
	onFullLoginSuccess(sessionType: SessionType, cacheInfo: CacheInfo, credentials: Credentials): Promise<void>

	/**
	 * call when the login fails for invalid session or other reasons
	 */
	onLoginFailure(reason: LoginFailReason): Promise<void>

	/**
	 * Shows a dialog with possibility to use second factor and with a message that the login can be approved from another client.
	 */
	onSecondFactorChallenge(sessionId: IdTuple, challenges: ReadonlyArray<Challenge>, mailAddress: Nullable<string>): Promise<void>

	onResetSession(): void
}

export type PassphraseAndKey = {
	newEncryptedPassphrase: Base64
	newEncryptedPassphraseKey: Uint8Array<ArrayBuffer>
}

export class LoginFacade implements SessionTypeProvider {
	/** On platforms with offline cache we do the actual login asynchronously and we can retry it. This is the state of such async login. */
	asyncLoginState: AsyncLoginState = { state: AsyncLoginStateOptions.Idle, failure: null }
	/**
	 * Used for cancelling second factor and to not mix different attempts
	 */
	private loginRequestSessionId: Nullable<IdTuple> = null
	/**
	 * Used for cancelling second factor immediately
	 */
	private loggingInPromiseWrapper: Nullable<DeferredObject<void>> = null
	/** Keep track of the session type of the last partial/full log in */
	private lastLoginSessionType: Nullable<SessionType> = null

	constructor(
		private readonly restClient: RestClient,
		private readonly entityClient: EntityClient,
		private readonly loginListener: LoginListener,
		private readonly instancePipeline: InstancePipeline,
		private readonly cryptoFacade: CryptoFacade,
		private readonly keyRotationFacade: KeyRotationFacade,
		private readonly instanceKeyFacade: InstanceKeyFacade,
		/**
		 *  Only needed so that we can initialize the offline storage after login.
		 *  This is necessary because we don't know if we'll be persistent or not until the user tries to log in
		 *  Once the credential handling has been changed to *always* save in desktop, then this should become obsolete
		 */
		private readonly cacheInitializer: CacheStorageLateInitializer,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly userFacade: UserFacade,
		private readonly blobAccessTokenFacade: BlobAccessTokenFacade,
		private readonly entropyFacade: EntropyFacade,
		private readonly databaseKeyFactory: DatabaseKeyFactory,
		private readonly argon2idFacade: Argon2idFacade,
		private readonly noncachingEntityClient: EntityClient,
		private readonly sendError: (error: Error) => Promise<void>,
		private readonly cacheManagementFacade: lazyAsync<CacheManager>,
		private readonly typeModelResolver: TypeModelResolver,
		private readonly rolloutFacade: RolloutFacade,
		private readonly applicationTypesFacade: ApplicationTypesFacade,
		private readonly entityMigrator: EntityMigrator,
		private readonly keyEncryption: KeyEncryption,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly symmetricCipherUtils: SymmetricCipherUtils,
		private readonly random: Randomizer,
		private readonly bcrypt: Bcrypt,
		private readonly envProvider: EnvProvider,
	) {}

	async resetSession(): Promise<void> {
		this.loginListener.onResetSession()
		this.asyncLoginState = { state: AsyncLoginStateOptions.Idle, failure: null }
		await this.deInitCache()
		this.userFacade.reset()
	}

	/**
	 * Create session and log in. Changes internal state to refer to the logged-in user.
	 * if createSessionOnly == true, the app will not continue to initialize app-specific state
	 * after the session is created + stored and will also not create a persistent offline DB,
	 * but still store the database key with the credentials so the offline DB can be created when the
	 * credentials are first used.
	 */
	async createSession(
		mailAddress: string,
		passphrase: string,
		clientIdentifier: string,
		sessionType: SessionType,
		databaseKey: Nullable<Uint8Array<ArrayBuffer>>,
		createSessionOnly: boolean = false,
	): Promise<NewSessionData> {
		if (this.userFacade.isPartiallyLoggedIn()) {
			// do not reset here because the event bus client needs to be kept if the same user is logged in as before
			console.log("session already exists, reuse data")
			// check if it is the same user in _initSession()
		}

		const { userPassphraseKey, kdfType } = await this.loadUserPassphraseKey(mailAddress, passphrase)
		// the verifier is always sent as url parameter, so it must be url encoded
		const authVerifier = createAuthVerifierAsBase64Url(userPassphraseKey)
		const createSessionData = createCreateSessionData({
			accessKey: null,
			authToken: null,
			authVerifier,
			clientIdentifier,
			mailAddress: mailAddress.toLowerCase().trim(),
			recoverCodeVerifier: null,
			user: null,
		})

		let accessKey: Nullable<AesKey> = null

		if (sessionType === SessionType.Persistent) {
			accessKey = this.cryptoWrapper.aes256RandomKey()
			createSessionData.accessKey = keyToUint8Array(accessKey)
		}
		const createSessionReturn = await this.serviceExecutor.execute(SessionService_POST, createSessionData, null)
		const sessionData = await this.waitUntilSecondFactorApprovedOrCancelled(createSessionReturn, mailAddress)

		const forceNewDatabase = sessionType === SessionType.Persistent && isNull(databaseKey)
		if (forceNewDatabase) {
			console.log("generating new database key for persistent session")
			databaseKey = await this.databaseKeyFactory.generateKey()
		}

		const cacheInfo = await this.initCache({
			userId: sessionData.userId,
			// don't create a persistent storage just yet if we're just storing credentials after signup
			databaseKey: createSessionOnly ? null : databaseKey,
			forceNewDatabase,
		})
		const { user, userGroupInfo, accessToken } = await this.initSession(sessionData.userId, sessionData.accessToken, userPassphraseKey)

		const modernKdfType = this.isModernKdfType(kdfType)
		if (!modernKdfType) {
			await this.migrateKdfType(KdfType.Argon2id, passphrase, user)
		}

		const credentials = {
			login: mailAddress,
			accessToken,
			encryptedPassword:
				sessionType === SessionType.Persistent ? uint8ArrayToBase64(this.cryptoWrapper.encryptString(neverNull(accessKey), passphrase)) : null,
			encryptedPassphraseKey: sessionType === SessionType.Persistent ? this.cryptoWrapper.encryptKey(neverNull(accessKey), userPassphraseKey) : null,
			userId: sessionData.userId,
			type: CredentialType.Internal,
		}

		if (!createSessionOnly) {
			this.triggerPartialLoginSuccess(sessionType, cacheInfo, credentials).finally(() =>
				this.triggerFullLoginSuccess(sessionType, cacheInfo, credentials),
			)
		}

		await this.initializeKeyRotationRollouts(userPassphraseKey, modernKdfType, sessionType)

		return {
			user,
			userGroupInfo,
			sessionId: sessionData.sessionId,
			credentials,
			databaseKey,
		}
	}

	/**
	 * Ensure that the user is using a modern KDF type, migrating if not.
	 * @param targetKdfType the current KDF type
	 * @param passphrase either the plaintext passphrase or the encrypted passphrase with the access token necessary to decrypt it
	 * @param user the user we are updating
	 */
	public async migrateKdfType(targetKdfType: KdfType, passphrase: string, user: User): Promise<void> {
		if (!TutanotaConstants.Const.EXECUTE_KDF_MIGRATION) {
			// Migration is not yet enabled on this version.
			return
		}
		const currentPassphraseKeyData = {
			passphrase,
			kdfType: asKdfType(user.kdfVersion),
			salt: assertNotNull(user.salt, `current salt for user ${user._id} not found`),
		}

		const currentUserPassphraseKey = await this.deriveUserPassphraseKey(currentPassphraseKeyData)
		const currentAuthVerifier = createAuthVerifier(currentUserPassphraseKey)

		const newPassphraseKeyData = {
			passphrase,
			kdfType: targetKdfType,
			salt: this.bcrypt.generateRandomSalt(),
		}
		const newUserPassphraseKey = await this.deriveUserPassphraseKey(newPassphraseKeyData)

		const currentUserGroupKey = this.userFacade.getCurrentUserGroupKey()
		const pwEncUserGroupKey = this.cryptoWrapper.encryptKey(newUserPassphraseKey, currentUserGroupKey.object)
		const newAuthVerifier = createAuthVerifier(newUserPassphraseKey)

		const changeKdfPostIn = createChangeKdfPostIn({
			kdfVersion: newPassphraseKeyData.kdfType,
			salt: newPassphraseKeyData.salt,
			pwEncUserGroupKey,
			verifier: newAuthVerifier,
			oldVerifier: currentAuthVerifier,
			userGroupKeyVersion: String(currentUserGroupKey.version),
		})
		console.log("Migrate KDF from:", user.kdfVersion, "to", targetKdfType)
		await this.serviceExecutor.execute(ChangeKdfService_POST, changeKdfPostIn, null)
		// We reload the user because we experienced a race condition
		// were we do not process the User update after doing the argon2 migration from the web client.´
		// In order do not rework the entity processing and its initialization for new clients we
		// replace the cached instances after doing the migration
		await (await this.cacheManagementFacade()).reloadUser()
		this.userFacade.setUserDistKey(currentUserGroupKey.version, newUserPassphraseKey)
	}

	/**
	 * Create external (temporary mailbox for passphrase-protected emails) session and log in.
	 * Changes internal state to refer to the logged-in user.
	 */
	async createExternalSession(
		userId: Id,
		passphrase: string,
		salt: Uint8Array<ArrayBuffer>,
		kdfType: KdfType,
		clientIdentifier: string,
		persistentSession: boolean,
	): Promise<NewSessionData> {
		if (this.userFacade.isPartiallyLoggedIn()) {
			throw new Error("user already logged in")
		}

		const userPassphraseKey = await this.deriveUserPassphraseKey({ kdfType, passphrase, salt })
		// the verifier is always sent as url parameter, so it must be url encoded
		const authVerifier = createAuthVerifierAsBase64Url(userPassphraseKey)
		const authToken = base64ToBase64Url(uint8ArrayToBase64(sha256Hash(salt)))
		const sessionData = createCreateSessionData({
			accessKey: null,
			authToken,
			authVerifier,
			clientIdentifier,
			mailAddress: null,
			recoverCodeVerifier: null,
			user: userId,
		})
		let accessKey: Nullable<Aes256Key> = null

		if (persistentSession) {
			accessKey = this.cryptoWrapper.aes256RandomKey()
			sessionData.accessKey = keyToUint8Array(accessKey)
		}

		const createSessionReturn = await this.serviceExecutor.execute(SessionService_POST, sessionData, null)

		let sessionId = [this.getSessionListId(createSessionReturn.accessToken), this.getSessionElementId(createSessionReturn.accessToken)] as const
		const cacheInfo = await this.initCache({
			userId,
			databaseKey: null,
			forceNewDatabase: true,
		})
		const { user, userGroupInfo, accessToken } = await this.initSession(createSessionReturn.user, createSessionReturn.accessToken, userPassphraseKey)
		const credentials = {
			login: userId,
			accessToken,
			encryptedPassword: isNotNull(accessKey) ? uint8ArrayToBase64(this.cryptoWrapper.encryptString(accessKey, passphrase)) : null,
			encryptedPassphraseKey: isNotNull(accessKey) ? this.cryptoWrapper.encryptKey(accessKey, userPassphraseKey) : null,
			userId,
			type: CredentialType.External,
		}
		this.triggerPartialLoginSuccess(SessionType.Login, cacheInfo, credentials).finally(() =>
			this.triggerFullLoginSuccess(SessionType.Login, cacheInfo, credentials),
		)

		return {
			user,
			userGroupInfo,
			sessionId,
			credentials: credentials,
			databaseKey: null,
		}
	}

	/**
	 * Derive a key given a KDF type, passphrase, and salt
	 */
	async deriveUserPassphraseKey({ kdfType, passphrase, salt }: PassphraseKeyData): Promise<AesKey> {
		switch (kdfType) {
			case KdfType.Bcrypt: {
				return this.bcrypt.generateKeyFromPassphrase(passphrase, salt, KeyLength.b128)
			}
			case KdfType.Argon2id: {
				return this.argon2idFacade.generateKeyFromPassphrase(passphrase, salt)
			}
		}
	}

	/** Cancels 2FA process. */
	async cancelCreateSession(sessionId: IdTuple): Promise<void> {
		if (isNull(this.loginRequestSessionId) || !isSameId(this.loginRequestSessionId, sessionId)) {
			throw new Error("Trying to cancel session creation but the state is invalid")
		}

		const secondFactorAuthDeleteData = createSecondFactorAuthDeleteData({
			session: sessionId,
		})
		await this.serviceExecutor
			.execute(SecondFactorAuthService_DELETE, secondFactorAuthDeleteData, null)
			.catch(
				ofClass(NotFoundError, (e) => {
					// This can happen during some odd behavior in browser where main loop would be blocked by webauthn (hello, FF) and then we would try to
					// cancel too late. No harm here anyway if the session is already gone.
					console.warn("Tried to cancel second factor but it was not there anymore", e)
				}),
			)
			.catch(
				ofClass(LockedError, (e) => {
					// Might happen if we trigger cancel and confirm at the same time.
					console.warn("Tried to cancel second factor but it is currently locked", e)
				}),
			)
		this.loginRequestSessionId = null
		this.loggingInPromiseWrapper?.reject(new CancelledError("login cancelled"))
	}

	/** Finishes 2FA process either using second factor or approving session on another client. */
	async authenticateWithSecondFactor(data: SecondFactorAuthData, host: Nullable<string>): Promise<void> {
		await this.serviceExecutor.execute(SecondFactorAuthService_POST, data, { ...DEFAULT_EXTRA_SERVICE_PARAMS, baseUrl: host })
	}

	/**
	 * Resumes previously created session (using persisted credentials).
	 * @param credentials the saved credentials to use
	 * @param externalUserKeyDeriver information for deriving a key (if external user)
	 * @param databaseKey key to unlock the local database (if enabled)
	 */
	async resumeSession(
		credentials: Credentials,
		externalUserKeyDeriver: Nullable<ExternalUserKeyDeriver>,
		databaseKey: Nullable<Uint8Array<ArrayBuffer>>,
	): Promise<ResumeSessionResult> {
		if (isNotNull(this.userFacade.getUser())) {
			throw new ProgrammingError(
				`Trying to resume the session for user ${credentials.userId} while already logged in for ${this.userFacade.getUser()?._id}`,
			)
		}
		if (this.asyncLoginState.state !== AsyncLoginStateOptions.Idle) {
			throw new ProgrammingError(`Trying to resume the session for user ${credentials.userId} while the asyncLoginState is ${this.asyncLoginState.state}`)
		}
		this.userFacade.setAccessToken(credentials.accessToken)
		// important: any exit point from here on should deinit the cache if the login hasn't succeeded
		const cacheInfo = await this.initCache({
			userId: credentials.userId,
			databaseKey,
			forceNewDatabase: false,
		})
		const sessionId = this.getSessionId(credentials)
		try {
			// using offline, have connection      -> async login
			// using offline, no connection        -> async login w/ later retry
			// no offline, have connection         -> sync login
			// no offline, no connection           -> sync login, fail with connection error

			// If a user enables offline storage for the first time, after already having saved credentials
			// then upon their next login, they won't have an offline database available, meaning we have to do
			// synchronous login in order to load all the necessary keys and such
			// the next time they log in they will be able to do asynchronous login
			if (cacheInfo?.isPersistent && !cacheInfo.isNewOfflineDb) {
				const user = await this.entityClient.load(UserTypeRef, idToElementId(credentials.userId))
				this.userFacade.setUser(user)

				// Before offline login was enabled (in 3.96.4) we didn't use cache for the login process, only afterward.
				// This could lead to a situation where we never loaded or saved user groupInfo but would try to use it now.
				let userGroupInfo: GroupInfo
				try {
					userGroupInfo = await this.entityClient.load(GroupInfoTypeRef, user.userGroup.groupInfo)
				} catch (e) {
					console.log("Could not do start login, groupInfo is not cached, falling back to sync login")
					if (e instanceof LoginIncompleteError) {
						// await before return to catch the errors here
						return await this.finishResumeSession(credentials, externalUserKeyDeriver, cacheInfo)
					} else {
						// noinspection ExceptionCaughtLocallyJS: we want to make sure we go throw the same exit point
						throw e
					}
				}

				const data = {
					user,
					userGroupInfo,
					sessionId,
				}

				await this.triggerPartialLoginSuccess(SessionType.Persistent, cacheInfo, credentials)
				// Start full login async only after partial login succeeds so a partial login failure
				// cannot race with resetSession() and leave userFacade populated.
				const asyncResumeSession = this.asyncResumeSession(credentials, cacheInfo)
				return { state: ResumeSessionState.Success, data, asyncResumeCompleted: this.envProvider.isTest() ? asyncResumeSession : null }
			} else {
				return await this.finishResumeSession(credentials, externalUserKeyDeriver, cacheInfo)
			}
		} catch (e) {
			// If we initialized the cache, but then we couldn't authenticate, we should de-initialize
			// the cache again because we will initialize it for the next attempt.
			// It might be also called in initSession but the error can be thrown even before that (e.g. if the db is empty for some reason), so we reset
			// the session here as well, otherwise we might try to open the DB twice.
			await this.resetSession()
			await this.applicationTypesFacade.invalidateApplicationTypes()
			throw e
		}
	}

	public async getSessionType(): Promise<Nullable<SessionType>> {
		// Consider the information invalid if we do not have an active session
		if (!this.userFacade.isPartiallyLoggedIn()) {
			return null
		}

		return this.lastLoginSessionType
	}

	/**
	 * We use the accessToken that should be deleted for authentication. Therefore it can be invoked while logged in or logged out.
	 *
	 * @param pushIdentifier identifier associated with this device, if any, to delete PushIdentifier on the server
	 */
	async deleteSession(accessToken: Base64Url, pushIdentifier: Nullable<string> = null): Promise<void> {
		const typeModel = await this.typeModelResolver.resolveServerTypeReference(SessionTypeRef)
		let path = EntityUtils.typeModelToRestPath(typeModel) + "/" + this.getSessionListId(accessToken) + "/" + this.getSessionElementId(accessToken)
		const sessionTypeModel = await this.typeModelResolver.resolveClientTypeReference(SessionTypeRef)

		const headers = {
			accessToken: neverNull(accessToken),
			v: String(sessionTypeModel.version),
		}
		const queryParams: Dict = isNull(pushIdentifier) ? {} : { pushIdentifier }
		return this.restClient
			.request(path, HttpMethod.DELETE, {
				...DEFAULT_REST_CLIENT_OPTIONS,
				headers,
				responseType: MediaType.Json,
				queryParams,
			})
			.catch(
				ofClass(NotAuthenticatedError, () => {
					console.log("authentication failed => session is already closed")
				}),
			)
			.catch(
				ofClass(NotFoundError, () => {
					console.log("authentication failed => session instance is already deleted")
				}),
			)
	}

	/**
	 * Change password and/or KDF type for the current user. This will cause all other sessions to be closed.
	 * @return New password encrypted with accessKey if this is a persistent session or {@code null}  if it's an ephemeral one.
	 */
	async changePassword(
		currentPasswordKeyData: PassphraseKeyData,
		newPasswordKeyDataTemplate: Omit<PassphraseKeyData, "salt">,
	): Promise<Nullable<PassphraseAndKey>> {
		const currentUserPassphraseKey = await this.deriveUserPassphraseKey(currentPasswordKeyData)
		const currentAuthVerifier = createAuthVerifier(currentUserPassphraseKey)
		const newPasswordKeyData = { ...newPasswordKeyDataTemplate, salt: this.bcrypt.generateRandomSalt() }

		const newUserPassphraseKey = await this.deriveUserPassphraseKey(newPasswordKeyData)
		const currentUserGroupKey = this.userFacade.getCurrentUserGroupKey()
		const pwEncUserGroupKey = this.cryptoWrapper.encryptKey(newUserPassphraseKey, currentUserGroupKey.object)
		const authVerifier = createAuthVerifier(newUserPassphraseKey)
		const changePasswordPostIn = createChangePasswordPostIn({
			code: null,
			kdfVersion: newPasswordKeyDataTemplate.kdfType,
			oldVerifier: currentAuthVerifier,
			pwEncUserGroupKey: pwEncUserGroupKey,
			recoverCodeVerifier: null,
			salt: newPasswordKeyData.salt,
			verifier: authVerifier,
			userGroupKeyVersion: String(currentUserGroupKey.version),
		})

		await this.serviceExecutor.execute(ChangePasswordService_POST, changePasswordPostIn, null)

		this.userFacade.setUserDistKey(currentUserGroupKey.version, newUserPassphraseKey)
		const accessToken = assertNotNull(this.userFacade.getAccessToken())
		const sessionData = await this.loadSessionData(accessToken)
		if (isNotNull(sessionData.accessKey)) {
			// if we have an accessKey, this means we are storing the encrypted password locally, in which case we need to store the new one
			const newEncryptedPassphrase = uint8ArrayToBase64(this.cryptoWrapper.encryptString(sessionData.accessKey, newPasswordKeyDataTemplate.passphrase))
			const newEncryptedPassphraseKey = this.cryptoWrapper.encryptKey(sessionData.accessKey, newUserPassphraseKey)
			return { newEncryptedPassphrase, newEncryptedPassphraseKey }
		} else {
			return null
		}
	}

	async deleteAccount(password: string, takeover: string, surveyData: Nullable<SurveyData> = null): Promise<void> {
		const userSalt = assertNotNull(this.userFacade.getLoggedInUser().salt)

		const passphraseKeyData = {
			kdfType: asKdfType(this.userFacade.getLoggedInUser().kdfVersion),
			passphrase: password,
			salt: userSalt,
		}
		const passwordKey = await this.deriveUserPassphraseKey(passphraseKeyData)
		const deleteCustomerData = createDeleteCustomerData({
			authVerifier: createAuthVerifier(passwordKey),
			reason: DeactivationReason.UserRequest.toString(),
			formattedReason: null,
			takeoverMailAddress: null,
			undelete: false,
			customer: neverNull(neverNull(this.userFacade.getLoggedInUser()).customer),
			surveyData: surveyData,
			abuseDeactivationInfos: [],
		})

		if (takeover !== "") {
			deleteCustomerData.takeoverMailAddress = takeover
		} else {
			deleteCustomerData.takeoverMailAddress = null
		}
		await this.serviceExecutor.execute(CustomerService_DELETE, deleteCustomerData, null)
	}

	/** Changes user password to another one using recoverCode instead of the old password. */
	async recoverLogin(mailAddress: string, recoverCode: string, newPassword: string, clientIdentifier: string): Promise<void> {
		const recoverCodeKey = uint8ArrayTo256Key(hexToUint8Array(recoverCode))
		const recoverCodeVerifier = createAuthVerifier(recoverCodeKey)
		const recoverCodeVerifierBase64 = base64ToBase64Url(uint8ArrayToBase64(recoverCodeVerifier))
		const sessionData = createCreateSessionData({
			accessKey: null,
			authToken: null,
			authVerifier: null,
			clientIdentifier: clientIdentifier,
			mailAddress: mailAddress.toLowerCase().trim(),
			recoverCodeVerifier: recoverCodeVerifierBase64,
			user: null,
		})
		// we need a separate entity rest client because to avoid caching of the user instance which is updated on password change.
		// the web socket is not connected because we don't do a normal login, and therefore we would not get any user update events.
		// we can not use permanentLogin=false with initSession because caching would be enabled,
		// and therefore we would not be able to read the updated user.
		// additionally, we do not want to use initSession() to keep the LoginFacade stateless (except second factor handling)
		// because we do not want to have any race conditions when logging in normally after resetting the password.
		const tempAuthDataProvider = new (class extends LoggedInUserProvider {
			createAuthHeaders(): Dict {
				return {}
			}

			isFullyLoggedIn(): boolean {
				return false
			}

			getLoggedInUser(): User {
				throw new Error("No LoggedIn User to return")
			}

			getCurrentUserGroupKey(): VersionedKey {
				throw new Error("No loggedInUser to get userGroupKey")
			}

			setLeaderStatus(data: WebsocketLeaderStatus): void {
				throw new Error("No loggedInUser to update leader status")
			}

			getDefaultSymmetricEncryptionScheme(): SymmetricEncryptionScheme {
				throw new Error("No loggedInUser to have an encryption scheme")
			}

			hasGroup(groupId: Id): boolean {
				throw new Error("No loggedInUser to have groups")
			}
		})()
		const lazyCrypto = (): CryptoFacade => this.cryptoFacade
		const eventRestClient = new EntityRestClient(
			tempAuthDataProvider,
			this.restClient,
			lazyCrypto,
			this.instancePipeline,
			this.blobAccessTokenFacade,
			this.typeModelResolver,
			lazyCrypto,
			() => this.entityMigrator,
			this.symmetricCipherUtils,
		)
		const entityClient = new EntityClient(eventRestClient, this.typeModelResolver)
		const createSessionReturn = await this.serviceExecutor.execute(SessionService_POST, sessionData, null) // Don't pass email address to avoid proposing to reset second factor when we're resetting password

		const { userId, accessToken } = await this.waitUntilSecondFactorApprovedOrCancelled(createSessionReturn, null)
		const user = await entityClient.load(UserTypeRef, idToElementId(userId), {
			...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
			extraHeaders: {
				accessToken,
			},
		})
		if (isNull(user.auth) || isNull(user.auth.recoverCode)) {
			throw new Error("missing recover code")
		}
		const recoverCodeExtraHeaders = {
			accessToken,
			recoverCodeVerifier: recoverCodeVerifierBase64,
		}

		const recoverCodeData = await entityClient.load(RecoverCodeTypeRef, idToElementId(user.auth.recoverCode), {
			...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
			extraHeaders: recoverCodeExtraHeaders,
		})
		try {
			const groupKey = this.keyEncryption.aes256DecryptWithRecoveryKey(recoverCodeKey, recoverCodeData.recoverCodeEncUserGroupKey)
			const salt = this.bcrypt.generateRandomSalt()
			const newKdfType = DEFAULT_KDF_TYPE

			const newPassphraseKeyData = { kdfType: newKdfType, passphrase: newPassword, salt }
			const userPassphraseKey = await this.deriveUserPassphraseKey(newPassphraseKeyData)
			const pwEncUserGroupKey = this.cryptoWrapper.encryptKey(userPassphraseKey, groupKey)
			const newPasswordVerifier = createAuthVerifier(userPassphraseKey)
			const postData = createChangePasswordPostIn({
				code: null,
				kdfVersion: newKdfType,
				oldVerifier: null,
				salt: salt,
				pwEncUserGroupKey: pwEncUserGroupKey,
				verifier: newPasswordVerifier,
				recoverCodeVerifier: recoverCodeVerifier,
				userGroupKeyVersion: recoverCodeData.userKeyVersion,
			})

			const extraHeaders = {
				accessToken,
			}
			await this.serviceExecutor.execute(ChangePasswordService_POST, postData, { ...DEFAULT_EXTRA_SERVICE_PARAMS, extraHeaders })
		} finally {
			this.deleteSession(accessToken)
		}
	}

	/** Deletes second factors using recoverCode as second factor. */
	resetSecondFactors(mailAddress: string, password: string, recoverCode: Hex): Promise<void> {
		return this.loadUserPassphraseKey(mailAddress, password).then((passphraseReturn) => {
			const authVerifier = createAuthVerifierAsBase64Url(passphraseReturn.userPassphraseKey)
			const recoverCodeKey = uint8ArrayToKey(hexToUint8Array(recoverCode))
			const recoverCodeVerifier = createAuthVerifierAsBase64Url(recoverCodeKey)
			const deleteData = createResetFactorsDeleteData({
				mailAddress,
				authVerifier,
				recoverCodeVerifier,
			})
			return this.serviceExecutor.execute(ResetFactorsService_DELETE, deleteData, null).then((_: NullEntity) => {})
		})
	}

	takeOverDeletedAddress(mailAddress: string, password: string, recoverCode: Hex, targetAccountMailAddress: string): Promise<void> {
		return this.loadUserPassphraseKey(mailAddress, password).then((passphraseReturn) => {
			const authVerifier = createAuthVerifierAsBase64Url(passphraseReturn.userPassphraseKey)
			let recoverCodeVerifier: Nullable<Base64> = null

			if (recoverCode !== "") {
				// The recovery code only needs to be entered if the account had 2FA on it, so it is often empty
				const recoverCodeKey = uint8ArrayToKey(hexToUint8Array(recoverCode))
				recoverCodeVerifier = createAuthVerifierAsBase64Url(recoverCodeKey)
			}

			let data = createTakeOverDeletedAddressData({
				mailAddress,
				authVerifier,
				recoverCodeVerifier,
				targetAccountMailAddress,
			})
			return this.serviceExecutor.execute(TakeOverDeletedAddressService_POST, data, null).then((_: NullEntity) => {})
		})
	}

	generateTotpSecret(): Promise<TotpSecret> {
		return this.getTotpVerifier().then((totp) => totp.generateSecret())
	}

	generateTotpCode(time: number, key: Uint8Array<ArrayBuffer>): Promise<number> {
		return this.getTotpVerifier().then((totp) => totp.generateTotp(time, key))
	}

	async retryAsyncLogin(): Promise<void> {
		if (this.asyncLoginState.state === AsyncLoginStateOptions.Running) {
			return
		} else if (this.asyncLoginState.state === AsyncLoginStateOptions.Failed) {
			const failure = assertNotNull(this.asyncLoginState.failure)
			await this.asyncResumeSession(failure.credentials, failure.cacheInfo)
		} else {
			throw new Error("credentials went missing")
		}
	}

	/**
	 * Returns a verifier token, which is proof of password authentication and is valid for a limited time.
	 * This token will have to be passed back to the server with the appropriate call.
	 */
	async getVerifierToken(passphrase: string): Promise<string> {
		const user = this.userFacade.getLoggedInUser()
		const passphraseKey = await this.deriveUserPassphraseKey({
			kdfType: asKdfType(user.kdfVersion),
			passphrase,
			salt: assertNotNull(user.salt),
		})

		const authVerifier = createAuthVerifier(passphraseKey)
		const out = await this.serviceExecutor.execute(VerifierTokenService_POST, createVerifierTokenServiceIn({ authVerifier }), null)
		return out.token
	}

	private async initializeKeyRotationRollouts(userPassphraseKey: AesKey, modernKdfType: boolean, sessionType: SessionType): Promise<void> {
		// configure key rotation rollouts. For admin group key or user group key rotation we need access to the password key.
		// We bind this here to the rollout action. The actual key rotation is then executed after the client is synchronized.
		const rollouts = await this.rolloutFacade.getScheduledRolloutTypes()
		for (const rolloutType of rollouts) {
			// the server will schedule either one or the other, but not both at the same time
			if (rolloutType === RolloutType.AdminOrUserGroupKeyRotation || rolloutType === RolloutType.OtherGroupKeyRotation) {
				await this.rolloutFacade.configureRollout(
					rolloutType,
					new KeyRotationRolloutAction(
						this.envProvider,
						this.keyRotationFacade,
						this.userFacade,
						rolloutType,
						userPassphraseKey,
						modernKdfType,
						sessionType,
					),
				)
			}
			if (rolloutType === RolloutType.InstanceKeySharing) {
				await this.rolloutFacade.configureRollout(
					rolloutType,
					new InstanceKeySharingRolloutAction(this.envProvider, this.instanceKeyFacade, this.userFacade, sessionType),
				)
			}
		}
	}

	/**
	 * Checks if the given KDF type is phased out.
	 * @param kdfType
	 * @private
	 */
	private isModernKdfType(kdfType: KdfType): boolean {
		// resist the temptation to just check if it is equal to the default, because that will yield false for KDF types we don't know about yet
		return kdfType !== KdfType.Bcrypt
	}

	/**
	 * If the second factor login has been cancelled a CancelledError is thrown.
	 */
	private waitUntilSecondFactorApprovedOrCancelled(
		createSessionReturn: CreateSessionReturn,
		mailAddress: Nullable<string>,
	): Promise<SessionUserAndAccessToken> {
		let p = Promise.resolve()
		let sessionId = [this.getSessionListId(createSessionReturn.accessToken), this.getSessionElementId(createSessionReturn.accessToken)] as const
		this.loginRequestSessionId = sessionId

		if (createSessionReturn.challenges.length > 0) {
			// Show a message to the user and give them a chance to complete the challenges.
			this.loginListener.onSecondFactorChallenge(sessionId, createSessionReturn.challenges, mailAddress)

			p = this.waitUntilSecondFactorApproved(createSessionReturn.accessToken, sessionId, 0)
		}

		this.loggingInPromiseWrapper = defer()
		// Wait for either login or cancel
		return Promise.race([this.loggingInPromiseWrapper.promise, p]).then(() => ({
			sessionId,
			accessToken: createSessionReturn.accessToken,
			userId: createSessionReturn.user,
		}))
	}

	private async waitUntilSecondFactorApproved(accessToken: Base64Url, sessionId: IdTuple, retryOnNetworkError: number): Promise<void> {
		let secondFactorAuthGetData = createSecondFactorAuthGetData({
			accessToken,
		})
		try {
			const secondFactorAuthGetReturn = await this.serviceExecutor.execute(SecondFactorAuthService_GET, secondFactorAuthGetData, null)
			if (isNull(this.loginRequestSessionId) || !isSameId(this.loginRequestSessionId, sessionId)) {
				throw new CancelledError("login cancelled")
			}

			if (secondFactorAuthGetReturn.secondFactorPending) {
				return this.waitUntilSecondFactorApproved(accessToken, sessionId, 0)
			}
		} catch (e) {
			if (e instanceof ConnectionError && retryOnNetworkError < 10) {
				// Connection error can occur on ios when switching between apps or just as a timeout (our request timeout is shorter than the overall
				// auth flow timeout). Just retry in this case.
				return this.waitUntilSecondFactorApproved(accessToken, sessionId, retryOnNetworkError + 1)
			}
			throw e
		}
	}

	private async triggerPartialLoginSuccess(sessionType: SessionType, cacheInfo: CacheInfo, credentials: Credentials): Promise<void> {
		this.lastLoginSessionType = sessionType
		await this.loginListener.onPartialLoginSuccess(sessionType, cacheInfo, credentials)
	}

	private async triggerFullLoginSuccess(sessionType: SessionType, cacheInfo: CacheInfo, credentials: Credentials): Promise<void> {
		this.lastLoginSessionType = sessionType
		await this.loginListener.onFullLoginSuccess(sessionType, cacheInfo, credentials)
	}

	private getSessionId(credentials: Credentials): IdTuple {
		return [this.getSessionListId(credentials.accessToken), this.getSessionElementId(credentials.accessToken)]
	}

	private async asyncResumeSession(credentials: Credentials, cacheInfo: CacheInfo): Promise<void> {
		if (this.asyncLoginState.state === AsyncLoginStateOptions.Running) {
			throw new Error("finishLoginResume run in parallel")
		}
		this.asyncLoginState = { state: AsyncLoginStateOptions.Running, failure: null }
		try {
			await this.finishResumeSession(credentials, null, cacheInfo)
		} catch (e) {
			if (e instanceof NotAuthenticatedError || e instanceof SessionExpiredError) {
				// For this type of errors we cannot use credentials anymore.
				this.asyncLoginState = { state: AsyncLoginStateOptions.Idle, failure: null }
				await this.loginListener.onLoginFailure(LoginFailReason.SessionExpired)
			} else {
				this.asyncLoginState = { state: AsyncLoginStateOptions.Failed, failure: { credentials, cacheInfo } }
				if (!(e instanceof ConnectionError)) {
					await this.applicationTypesFacade.invalidateApplicationTypes()
					await this.sendError(e)
				}
				await this.loginListener.onLoginFailure(LoginFailReason.Error)
			}
		}
	}

	private async finishResumeSession(
		credentials: Credentials,
		externalUserKeyDeriver: Nullable<ExternalUserKeyDeriver>,
		cacheInfo: CacheInfo,
	): Promise<ResumeSessionResult> {
		const sessionId = this.getSessionId(credentials)
		const sessionData = await this.loadSessionData(credentials.accessToken)

		const accessKey = assertNotNull(sessionData.accessKey, "no access key on session data!")
		const isExternalUser = isNotNull(externalUserKeyDeriver)

		let userPassphraseKey: AesKey
		let credentialsWithPassphraseKey: Credentials

		// Previously only the encryptedPassword was stored, now we prefer to use the key if it's already there
		// and keep passphrase for migrating KDF for now.
		if (isNotNull(credentials.encryptedPassword)) {
			const passphrase = utf8Uint8ArrayToString(this.cryptoWrapper.aesDecrypt(accessKey, base64ToUint8Array(credentials.encryptedPassword)))
			if (isExternalUser) {
				await this.checkOutdatedExternalSalt(credentials, sessionData, externalUserKeyDeriver.salt)
				userPassphraseKey = await this.deriveUserPassphraseKey({ ...externalUserKeyDeriver, passphrase })
			} else {
				const passphraseData = await this.loadUserPassphraseKey(credentials.login, passphrase)
				userPassphraseKey = passphraseData.userPassphraseKey
			}
			const encryptedPassphraseKey = this.cryptoWrapper.encryptKey(accessKey, userPassphraseKey)
			credentialsWithPassphraseKey = { ...credentials, encryptedPassphraseKey }
		} else {
			throw new ProgrammingError("no key or password stored in credentials!")
		}

		const previousUser = this.userFacade.getUser()
		const { user, userGroupInfo } = await this.initSession(sessionData.userId, credentials.accessToken, userPassphraseKey)

		let partialLoginPromise: Promise<void>
		if (isNull(previousUser)) {
			// user was not set which means partial login could not have been called earlier, call it here
			partialLoginPromise = this.triggerPartialLoginSuccess(SessionType.Persistent, cacheInfo, credentialsWithPassphraseKey)
		} else {
			partialLoginPromise = Promise.resolve()
		}
		partialLoginPromise.finally(() => this.triggerFullLoginSuccess(SessionType.Persistent, cacheInfo, credentialsWithPassphraseKey))

		this.asyncLoginState = { state: AsyncLoginStateOptions.Idle, failure: null }

		const data = {
			user,
			userGroupInfo,
			sessionId,
		}

		// We only need to migrate the kdf in case an internal user resumes the session.
		const modernKdfType = this.isModernKdfType(asKdfType(user.kdfVersion))
		if (!isExternalUser && isNotNull(credentials.encryptedPassword) && !modernKdfType) {
			const passphrase = utf8Uint8ArrayToString(this.cryptoWrapper.aesDecrypt(accessKey, base64ToUint8Array(credentials.encryptedPassword)))
			await this.migrateKdfType(KdfType.Argon2id, passphrase, user)
		}

		await this.initializeKeyRotationRollouts(userPassphraseKey, modernKdfType, SessionType.Persistent)

		return { state: ResumeSessionState.Success, data, asyncResumeCompleted: null }
	}

	private async initSession(userId: Id, accessToken: Base64Url, userPassphraseKey: AesKey): Promise<UserAcessTokenAndGroupInfo> {
		// We might have userId already if:
		// - session has expired and a new one was created
		// - if it's a partial login
		const userIdFromFormerLogin = this.userFacade.getUser()?._id ?? null

		if (isNotNull(userIdFromFormerLogin) && !isSameSingleId(userId, elementIdToId(userIdFromFormerLogin))) {
			throw new Error("different user is tried to login in existing other user's session")
		}

		this.userFacade.setAccessToken(accessToken)

		try {
			// We need to use up-to-date user to make sure that we are not checking for outdated verified against cached user.
			const user = await this.entityClient.load(UserTypeRef, idToElementId(userId), {
				...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
				cacheMode: CacheMode.WriteOnly,
			})
			await this.checkOutdatedVerifier(user, accessToken, userPassphraseKey)

			// this may be the second time we set user in case we had a partial offline login before
			// we do it unconditionally here, to make sure we unlock the latest user group key right below
			this.userFacade.setUser(user)
			this.userFacade.unlockUserGroupKey(userPassphraseKey)

			const userGroupInfo = await this.entityClient.load(GroupInfoTypeRef, user.userGroup.groupInfo)
			await this.loadEntropy()

			await this.entropyFacade.storeEntropy()
			return { user, accessToken, userGroupInfo }
		} catch (e) {
			await this.resetSession()
			await this.applicationTypesFacade.invalidateApplicationTypes()
			throw e
		}
	}

	/**
	 * init an appropriate cache implementation. we will always try to create a persistent cache for persistent sessions and fall back to an ephemeral cache
	 * in the browser.
	 *
	 * @param userId the user for which the cache is created
	 * @param databaseKey the key to use
	 * @param timeRangeDate how far into the past the cache keeps data around
	 * @param forceNewDatabase true if the old database should be deleted if there is one
	 * @private
	 */
	private async initCache({ userId, databaseKey, forceNewDatabase }: InitCacheOptions): Promise<CacheInfo> {
		if (isNotNull(databaseKey)) {
			const { isPersistent, isNewOfflineDb } = await this.cacheInitializer.initialize(new OfflineStorageArgs(userId, databaseKey, forceNewDatabase))
			return {
				isPersistent,
				isNewOfflineDb,
				databaseKey,
			}
		} else {
			const { isPersistent, isNewOfflineDb } = await this.cacheInitializer.initialize(new EphemeralStorageArgs(userId))
			return { isPersistent, isNewOfflineDb, databaseKey: null }
		}
	}

	private async deInitCache(): Promise<void> {
		return this.cacheInitializer.deInitialize()
	}

	/**
	 * Check whether the passed salt for external user is up-to-date (whether an outdated link was used).
	 */
	private async checkOutdatedExternalSalt(
		credentials: Credentials,
		sessionData: UserIdAndAccessKey,
		externalUserSalt: Uint8Array<ArrayBuffer>,
	): Promise<void> {
		this.userFacade.setAccessToken(credentials.accessToken)
		const user = await this.entityClient.load(UserTypeRef, idToElementId(sessionData.userId))
		let externalAuthInfo = assertNotNull(user.externalAuthInfo, "user does not have externalAuthInfo")
		const latestSaltHash = assertNotNull(externalAuthInfo.latestSaltHash, "latestSaltHash is not set!")
		if (!arrayEquals(latestSaltHash, sha256Hash(externalUserSalt))) {
			// Do not delete session or credentials, we can still use them if the password
			// hasn't been changed.
			await this.resetSession()
			throw new AccessExpiredError("Salt changed, outdated link?")
		}
	}

	/**
	 * Check that the auth verifier is not changed e.g. due to the password change.
	 * Normally this won't happen for internal users as all sessions are closed on password change. This may happen for external users when the sender has
	 * changed the password.
	 * We do not delete all sessions on the server when changing the external password to avoid that an external user is immediately logged out.
	 *
	 * @param user Should be up-to-date, i.e., not loaded from cache, but fresh from the server, otherwise an outdated verifier will cause a logout.
	 * @param accessToken
	 * @param userPassphraseKey
	 */
	private async checkOutdatedVerifier(user: User, accessToken: string, userPassphraseKey: AesKey): Promise<void> {
		if (uint8ArrayToBase64(user.verifier) !== uint8ArrayToBase64(sha256Hash(createAuthVerifier(userPassphraseKey)))) {
			console.log("Auth verifier has changed")
			// delete the obsolete session to make sure it can not be used anymore
			await this.deleteSession(accessToken).catch((e) => console.error("Could not delete session", e))
			await this.resetSession()
			throw new NotAuthenticatedError("Auth verifier has changed")
		}
	}

	private async loadUserPassphraseKey(mailAddress: string, passphrase: string): Promise<PassphraseKeyAndKdfType> {
		mailAddress = mailAddress.toLowerCase().trim()
		const saltRequest = createSaltData({ mailAddress })
		const saltReturn = await this.serviceExecutor.execute(SaltService_GET, saltRequest, null)
		const kdfType = asKdfType(saltReturn.kdfVersion)
		const userPassphraseKey = await this.deriveUserPassphraseKey({ kdfType, passphrase, salt: saltReturn.salt })
		return { userPassphraseKey, kdfType }
	}

	private getSessionElementId(accessToken: Base64Url): Id {
		let byteAccessToken = base64ToUint8Array(base64UrlToBase64(neverNull(accessToken)))
		return base64ToBase64Url(uint8ArrayToBase64(sha256Hash(byteAccessToken.slice(GENERATED_ID_BYTES_LENGTH))))
	}

	private getSessionListId(accessToken: Base64Url): Id {
		let byteAccessToken = base64ToUint8Array(base64UrlToBase64(neverNull(accessToken)))
		return base64ToBase64Ext(uint8ArrayToBase64(byteAccessToken.slice(0, GENERATED_ID_BYTES_LENGTH)))
	}

	private async loadSessionData(accessToken: Base64Url): Promise<UserIdAndAccessKey> {
		const sessionTypeModel = await this.typeModelResolver.resolveServerTypeReference(SessionTypeRef)
		const clientSessionTypeVersion = (await this.typeModelResolver.resolveClientTypeReference(SessionTypeRef)).version
		const path = EntityUtils.typeModelToRestPath(sessionTypeModel) + "/" + this.getSessionListId(accessToken) + "/" + this.getSessionElementId(accessToken)

		let headers = {
			accessToken: accessToken,
			v: String(clientSessionTypeVersion),
		}
		// we cannot use the entity client yet because this type is encrypted and we don't have an owner key yet
		return this.restClient
			.request(path, HttpMethod.GET, {
				...DEFAULT_REST_CLIENT_OPTIONS,
				headers,
				responseType: MediaType.Json,
			})
			.then(async (instance) => {
				const serverJson = IncomingServerJson.expectSingleInstance(instance, sessionTypeModel)
				const parsedInstance = await this.instancePipeline.typeMapper.parseServerJson(serverJson)

				const accessKey = parsedInstance.getAttributeByNameOrNull("accessKey")?.getNullWhenNull()?.asString() ?? null
				const userId = parsedInstance.getAttributeByName("user").asIdList()[0]
				return {
					userId,
					accessKey: isNotNull(accessKey) ? base64ToKey(accessKey) : null,
				}
			})
	}

	/**
	 * Loads entropy from the last logout.
	 */
	private async loadEntropy(): Promise<void> {
		const tutanotaProperties = await this.entityClient.loadRoot(TutanotaPropertiesTypeRef, this.userFacade.getUserGroupId())
		return this.entropyFacade.loadEntropy(tutanotaProperties)
	}

	private getTotpVerifier(): Promise<TotpVerifier> {
		return Promise.resolve(new TotpVerifier(this.random))
	}
}

type UserAcessTokenAndGroupInfo = { user: User; accessToken: string; userGroupInfo: GroupInfo }
type SessionUserAndAccessToken = {
	sessionId: IdTuple
	userId: Id
	accessToken: Base64Url
}

type UserIdAndAccessKey = {
	userId: Id
	accessKey: Nullable<AesKey>
}
type PassphraseKeyAndKdfType = {
	kdfType: KdfType
	userPassphraseKey: AesKey
}
