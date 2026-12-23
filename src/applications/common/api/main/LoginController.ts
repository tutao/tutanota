import type { DeferredObject, lazy, lazyAsync } from "@tutao/utils"
import { assertNotNull, defer } from "@tutao/utils"
import { EnvProvider, FeatureType, InvalidModelError, ProgrammingError, SessionType, EnvProviderSingleton } from "@tutao/app-env"
import type { UserController, UserControllerInitData } from "./UserController"
import { getWhitelabelCustomizations } from "../../../../ui/utils/WhitelabelUtils.js"
import { NotFoundError } from "@tutao/rest-client/error"
import { LoginFacade, NewSessionData, ResumeSessionResult, ResumeSessionState } from "../../../../platform-kit/base/facades/LoginFacade"
import { UnencryptedCredentials } from "@tutao/native-bridge/generatedIpc/types"
import { PageContextLoginListener } from "./PageContextLoginListener.js"
import { CustomerFacade } from "../worker/facades/lazy/CustomerFacade"
import { Credentials } from "@tutao/network/types"
import { ExternalUserKeyDeriver, KdfType } from "../../../../platform-kit/base/base-crypto/Constants"
import { PostLoginAction } from "../../../../app-kit/native-bridge/common/PostLoginAction"

import { CacheMode } from "../../../../platform-kit/instance-pipeline/RestClientOptions"
import { elementIdToId } from "@tutao/meta"
import { PreLogoutAction } from "../../../../app-kit/native-bridge/common/PreLogoutAction"
import { ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"

EnvProvider.assertMainOrNodeBoot()

export class LoginController {
	private userController: UserController | null = null
	// they are FeatureType but we might not be aware of newer values for it, so it is not just FeatureType
	private customizations: NumberString[] | null = null
	private partialLogin: DeferredObject<void> = defer()
	private _isWhitelabel: boolean = !!getWhitelabelCustomizations(window)
	private postLoginActions: Array<lazy<Promise<PostLoginAction>>> = []
	private preLogoutActions: Array<lazy<Promise<PreLogoutAction>>> = []
	private fullyLoggedIn: boolean = false
	private atLeastPartiallyLoggedIn: boolean = false
	private pendingResumeSession: Promise<ResumeSessionResult> | null = null

	constructor(
		private readonly loginFacade: LoginFacade,
		private readonly customerFacade: CustomerFacade,
		private readonly loginListener: lazyAsync<PageContextLoginListener>,
		private readonly resetAppState: () => Promise<unknown>,
	) {}

	init() {
		this.waitForFullLogin().then(async () => {
			this.fullyLoggedIn = true
			await this.waitForPartialLogin()
			for (const lazyAction of this.postLoginActions) {
				const action = await lazyAction()
				await action.onFullLoginSuccess({
					sessionType: this.getUserController().sessionType,
					userId: this.getUserController().userId,
				})
			}
		})
	}

	/**
	 * a login that is persisted like a normal form login, but does not run any of the postLoginActions.
	 * It's recommended to reload / close the tab right after login finishes.
	 * @param username
	 * @param password
	 */
	async createPostSignupSession(username: string, password: string) {
		const newSessionData = await this.loginFacade.createSession(
			username,
			password,
			ClientDetectorSingleton.clientDetector.getIdentifier(),
			SessionType.Persistent,
			null,
			true,
		)
		// Reset worker state so userFacade does not remain logged in while LoginController has no userController.
		// This does not delete the newly created persistent session on the server.
		await this.resetAppState()
		return newSessionData
	}

	async createTemporarySessionOnly(username: string, password: string) {
		return await this.loginFacade.createSession(
			username,
			password,
			ClientDetectorSingleton.clientDetector.getIdentifier(),
			SessionType.Temporary,
			null,
			true,
		)
	}

	async deleteSession(accessToken: Base64Url): Promise<void> {
		await this.loginFacade.deleteSession(accessToken)
	}

	/**
	 * create a new session and set up stored credentials and offline database, if applicable.
	 * @param username the mail address being used to log in
	 * @param password the password given to log in
	 * @param sessionType whether to store the credentials in local storage
	 * @param databaseKey if given, will use this key for the offline database. if not, will force a new database to be created and generate a key.
	 */
	async createSession(
		username: string,
		password: string,
		sessionType: SessionType,
		databaseKey: Uint8Array<ArrayBuffer> | null = null,
	): Promise<NewSessionData> {
		const newSessionData = await this.loginFacade.createSession(
			username,
			password,
			ClientDetectorSingleton.clientDetector.getIdentifier(),
			sessionType,
			databaseKey,
		)
		const { user, credentials, sessionId, userGroupInfo } = newSessionData
		await this.onPartialLoginSuccess(
			{
				user,
				userGroupInfo,
				sessionId,
				accessToken: credentials.accessToken,
				sessionType,
				loginUsername: username,
			},
			sessionType,
		)
		return newSessionData
	}

	addPostLoginAction(handler: lazy<Promise<PostLoginAction>>) {
		this.postLoginActions.push(handler)
	}

	addPreLogoutAction(handler: lazy<Promise<PreLogoutAction>>) {
		this.preLogoutActions.push(handler)
	}

	async onPartialLoginSuccess(initData: UserControllerInitData, sessionType: SessionType): Promise<void> {
		const { initUserController } = await import("./UserController")
		this.userController = await initUserController(initData)

		if (!EnvProviderSingleton.envProvider.isAdminClient()) {
			await this.loadCustomizations()
		}
		await this._determineIfWhitelabel()

		for (const lazyHandler of this.postLoginActions) {
			const handler = await lazyHandler()
			await handler.onPartialLoginSuccess({
				sessionType,
				userId: elementIdToId(initData.user._id),
			})
		}
		this.atLeastPartiallyLoggedIn = true
		this.partialLogin.resolve()
	}

	async createExternalSession(
		userId: Id,
		password: string,
		salt: Uint8Array<ArrayBuffer>,
		kdfType: KdfType,
		clientIdentifier: string,
		sessionType: SessionType,
	): Promise<Credentials> {
		const persistentSession = sessionType === SessionType.Persistent
		const { user, credentials, sessionId, userGroupInfo } = await this.loginFacade.createExternalSession(
			userId,
			password,
			salt,
			kdfType,
			clientIdentifier,
			persistentSession,
		)
		await this.onPartialLoginSuccess(
			{
				user,
				accessToken: credentials.accessToken,
				sessionType,
				sessionId,
				userGroupInfo,
				loginUsername: userId,
			},
			SessionType.Login,
		)
		return credentials
	}

	/**
	 * Wait for any currently in-flight {@link resumeSession} call to settle (whether it succeeds or fails).
	 * Callers should check {@link isUserLoggedIn} afterward.
	 */
	async waitForPendingResumeSession(): Promise<void> {
		if (this.pendingResumeSession != null) {
			try {
				await this.pendingResumeSession
			} catch {
				// Ignore errors from the pending resume; callers inspect isUserLoggedIn() afterward.
			}
		}
	}

	/**
	 * Resume an existing session using stored credentials, may or may not unlock a persistent local database
	 * @param unencryptedCredentials The stored credentials and optional database key for the offline db
	 * @param externalUserKeyDeriver The KDF type and salt to resume a session
	 */
	async resumeSession(unencryptedCredentials: UnencryptedCredentials, externalUserKeyDeriver?: ExternalUserKeyDeriver | null): Promise<ResumeSessionResult> {
		const resumePromise = this.doResumeSession(unencryptedCredentials, externalUserKeyDeriver)
		this.pendingResumeSession = resumePromise
		try {
			return await resumePromise
		} finally {
			if (this.pendingResumeSession === resumePromise) {
				this.pendingResumeSession = null
			}
		}
	}

	private async doResumeSession(
		unencryptedCredentials: UnencryptedCredentials,
		externalUserKeyDeriver?: ExternalUserKeyDeriver | null,
	): Promise<ResumeSessionResult> {
		const { unencryptedToCredentials } = await import("../../misc/credentials/Credentials.js")
		const credentials = unencryptedToCredentials(unencryptedCredentials)
		const resumeResult = await this.loginFacade.resumeSession(credentials, externalUserKeyDeriver ?? null, unencryptedCredentials.databaseKey ?? null)
		if (resumeResult.state === ResumeSessionState.Failure) {
			return resumeResult
		} else if (resumeResult.state === ResumeSessionState.Success) {
			const { user, userGroupInfo, sessionId } = resumeResult.data!
			try {
				await this.onPartialLoginSuccess(
					{
						user,
						accessToken: credentials.accessToken,
						userGroupInfo,
						sessionId,
						sessionType: SessionType.Persistent,
						loginUsername: credentials.login,
					},
					SessionType.Persistent,
				)
			} catch (e) {
				console.log("Error finishing login", e)
				// An InvalidModelError can occur when logging in with a new server model if a mapped instance is not yet synced.
				// In such cases, the cache will be purged by the error handler, which we cannot do if logged out
				if (!(e instanceof InvalidModelError)) {
					// Some parts of initialization can fail and we should reset the state, both on this side and the worker
					// side, otherwise login cannot be attempted again
					console.log("logging out now!")
					await this.logout(false)
				}

				throw e
			}

			return resumeResult
		}
		throw new ProgrammingError("Unknown resume session result")
	}

	isUserLoggedIn(): boolean {
		return this.userController != null
	}

	isFullyLoggedIn(): boolean {
		return this.fullyLoggedIn
	}

	isAtLeastPartiallyLoggedIn(): boolean {
		return this.atLeastPartiallyLoggedIn
	}

	waitForPartialLogin(): Promise<void> {
		return this.partialLogin.promise
	}

	async waitForFullLogin(): Promise<void> {
		// Full login event might be received before we finish userLogin on the client side because they are done in parallel.
		// So we make sure to wait for userLogin first.
		await this.waitForPartialLogin()
		const loginListener = await this.loginListener()
		return loginListener.waitForFullLogin()
	}

	isInternalUserLoggedIn(): boolean {
		return this.isUserLoggedIn() && this.getUserController().isInternalUser()
	}

	isGlobalAdminUserLoggedIn(): boolean {
		return this.isUserLoggedIn() && this.getUserController().isGlobalAdmin()
	}

	getUserController(): UserController {
		return assertNotNull(this.userController) // only to be used after login (when user is defined)
	}

	// This also exists in CustomerFacade. It's duplicated because delegating to CustomerFacade
	// would change this API to return Promise<boolean>, breaking all consumers of this function.
	isEnabled(feature: FeatureType): boolean {
		return this.customizations != null ? this.customizations.indexOf(feature) !== -1 : false
	}

	async loadCustomizations(cacheMode: CacheMode = CacheMode.ReadAndWrite): Promise<void> {
		this.customizations = await this.customerFacade.loadCustomizations(cacheMode)
	}

	/**
	 * Reset login state, delete session, if not {@link SessionType.Persistent}.
	 * @param sync whether to try and close the session before the window is closed
	 */
	async logout(sync: boolean): Promise<void> {
		for (const lazyHandler of this.preLogoutActions) {
			const handler = await lazyHandler()
			await handler.onBeforeLogout()
		}
		// make all parts of LoginController usable for another login
		if (this.userController) {
			await this.userController.deleteSession(sync)
		} else {
			console.log("No session to delete")
		}
		// Using this over LoginFacade.resetSession() to reset all app state that might have been already bound to
		// a user on the worker side.
		await this.resetAppState()
		this.userController = null
		this.partialLogin = defer()
		this.fullyLoggedIn = false
		this.atLeastPartiallyLoggedIn = false
		const loginListener = await this.loginListener()
		loginListener.reset()
		this.init()
	}

	async _determineIfWhitelabel(): Promise<void> {
		this._isWhitelabel = await this.getUserController().isWhitelabelAccount()
	}

	isWhitelabel(): boolean {
		return this._isWhitelabel
	}

	/**
	 * Deletes the session on the server.
	 * @param credentials
	 * @param pushIdentifier identifier associated with this device, if any, to delete PushIdentifier on the server
	 */
	async deleteOldSession(credentials: UnencryptedCredentials, pushIdentifier: string | null = null): Promise<void> {
		try {
			await this.loginFacade.deleteSession(credentials.accessToken, pushIdentifier)
		} catch (e) {
			if (e instanceof NotFoundError) {
				console.log("session already deleted")
			} else {
				throw e
			}
		}
	}

	async retryAsyncLogin() {
		const loginListener = await this.loginListener()
		loginListener.onRetryLogin()
		await this.loginFacade.retryAsyncLogin()
	}
}
