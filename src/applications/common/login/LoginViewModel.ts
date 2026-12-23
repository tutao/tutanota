import {
	AccessDeactivatedError,
	AccessExpiredError,
	BadRequestError,
	isOfflineError,
	NotAuthenticatedError,
	NotAuthorizedError,
} from "@tutao/rest-client/error"
import { lang, MaybeTranslation } from "../../../ui/utils/LanguageViewModel.js"
import { SecondFactorHandler } from "../misc/2fa/SecondFactorHandler.js"
import { getLoginErrorMessage, handleExpectedLoginError } from "../misc/LoginUtils.js"
import type { LoginController } from "../api/main/LoginController"
import stream from "mithril/stream"
import Stream from "mithril/stream"
import { CancelledError, DomainConfig, EnvProvider, ProgrammingError, SessionType } from "@tutao/app-env"
import type { CredentialsProvider } from "../misc/credentials/CredentialsProvider.js"
import { CredentialAuthenticationError } from "../api/common/error/CredentialAuthenticationError"
import { first, noOp } from "@tutao/utils"
import { KeyPermanentlyInvalidatedError } from "../api/common/error/KeyPermanentlyInvalidatedError"
import { DeviceStorageUnavailableError } from "../api/common/error/DeviceStorageUnavailableError"
import { DeviceConfig } from "../misc/DeviceConfig.js"
import { CredentialRemovalHandler } from "./CredentialRemovalHandler.js"
import { NativePushServiceApp } from "../native/NativePushServiceApp.js"
import { CredentialsInfo, UnencryptedCredentials } from "@tutao/native-bridge/generatedIpc/types"
import { credentialsToUnencrypted } from "../misc/credentials/Credentials.js"
import { AppLock } from "./AppLock.js"
import { AppLockAuthenticationError } from "../api/common/error/AppLockAuthenticationError"
import { getWhitelabelRegistrationDomains } from "../../../ui/utils/WhitelabelUtils"
import { ResumeSessionState } from "../../../platform-kit/base/facades/LoginFacade"
import { AccessGoneError } from "@tutao/http-client/error"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"
import { EMAIL_ADDR_REGEXP } from "../../../ui/utils/FormatUtils"

EnvProvider.assertMainOrNode()

/**
 * Defines what the view should currently render.
 */
export const enum DisplayMode {
	/* Display the stored credentials */
	Credentials = "credentials",

	/* Display login form (username, password) */
	Form = "form",

	/* Display the stored credentials and options to delete them */
	DeleteCredentials = "deleteCredentials",
}

/**
 * Reflects which state the current login process has.
 */
export const enum LoginState {
	/* Log in in process. */
	LoggingIn = "LoggingIn",

	/* Some unknown error occured during login. */
	UnknownError = "UnknownError",

	/* The credentials used for the last login attempt where invalid (e.g. bad password). */
	InvalidCredentials = "InvalidCredentials",

	/* The access token used for login has expired. */
	AccessExpired = "AccessExpired",

	/* Default state - the user is not logged in nor has login been attempted yet. */
	NotAuthenticated = "NotAuthenticated",

	/* The user has successfully logged in. */
	LoggedIn = "LoggedIn",

	/* The user was deactivated by us */
	AccessDeactivated = "AccessDeactivated",

	/* The user account is deleted and can not be recovered */
	AccessGone = "AccessGone",

	/*The user requested their account deletion and is still recoverable*/
	NotAuthorized = "NotAuthorized",
}

/**
 * Interface for the view model used on the login page. There is no real technical reason for extracting an interface for the view model
 * other than making it easier to document its methods and for some additional checks when mocking this.
 */
export interface ILoginViewModel {
	readonly state: LoginState
	readonly displayMode: DisplayMode
	readonly mailAddress: Stream<string>
	readonly password: Stream<string>
	readonly helpText: MaybeTranslation
	readonly savePassword: Stream<boolean>

	/**
	 * Checks whether the viewmodel is in a state where it can attempt to login. This depends on the current displayMode as well as
	 * what data (email, password, userId, ...) has been set.
	 */
	canLogin(): boolean

	/**
	 * Will tell the viewmodel to use a certain userId. If there are any stored credentials for that user-id on the device, it will
	 * load those, set them as potential credentials for login and switch to DisplayMode.Credentials. This is useful in order to prepare
	 * the viewmodel for an automatic login without user interaction.
	 * @param userId
	 */
	useUserId(userId: string): Promise<void>

	/**
	 * Instructs the viewmodel to use the credentials passed for the next login attempt. Changes displayMode to DisplayMode.Credentials.
	 * @param credentials
	 */
	useCredentials(credentials: CredentialsInfo): Promise<void>

	/**
	 * Returns all credentials stored on the device.
	 */
	getSavedCredentials(): ReadonlyArray<CredentialsInfo>

	/**
	 * Attempts to log in. How the login will be performed (using stored credentials/using email and password) depends on the current
	 * DisplayMode.
	 */
	login(): Promise<void>

	/**
	 * Deletes stored credentials from the device.
	 * @param credentials
	 */
	deleteCredentials(credentials: CredentialsInfo): Promise<"networkError" | null>

	/**
	 * Changes the display mode to DisplayMode.Form.
	 */
	showLoginForm(): void

	/**
	 * Changes the display mode to DisplayMode.Credentials.
	 */
	showCredentials(): void

	/**
	 * Toggles between DisplayMode.Credentials and DisplayMode.DeleteCredentials.
	 */
	switchDeleteState(): void
}

export class LoginViewModel implements ILoginViewModel {
	readonly mailAddress: Stream<string>
	readonly password: Stream<string>
	skipPostLoginActions: boolean = false
	displayMode: DisplayMode
	state: LoginState
	helpText: MaybeTranslation
	readonly savePassword: Stream<boolean>
	private savedInternalCredentials: ReadonlyArray<CredentialsInfo>
	private loginPromise: Promise<void> | null = null

	// visibleForTesting
	autoLoginCredentials: CredentialsInfo | null

	constructor(
		private readonly loginController: LoginController,
		private readonly credentialsProvider: CredentialsProvider,
		private readonly secondFactorHandler: SecondFactorHandler,
		private readonly deviceConfig: DeviceConfig,
		private readonly domainConfig: DomainConfig,
		private readonly credentialRemovalHandler: CredentialRemovalHandler,
		private readonly pushServiceApp: NativePushServiceApp | null,
		private readonly appLock: AppLock,
	) {
		this.state = LoginState.NotAuthenticated
		this.displayMode = DisplayMode.Form
		this.helpText = "emptyString_msg"
		this.mailAddress = stream("")
		this.password = stream("")
		this.autoLoginCredentials = null
		this.savePassword = stream(false)
		this.savedInternalCredentials = []
	}

	/**
	 * This method should be called right after creation of the view model by whoever created the viewmodel. The view model will not be
	 * fully functional before this method has been called!
	 * @returns {Promise<void>}
	 */
	async init(): Promise<void> {
		await this.updateCachedCredentials()
	}

	private isLoggingInOrLoggedIn(): boolean {
		return this.state === LoginState.LoggingIn || this.state === LoginState.LoggedIn
	}

	async useUserId(userId: string): Promise<void> {
		if (this.isLoggingInOrLoggedIn()) {
			return
		}
		const credentials = await this.credentialsProvider.getCredentialsInfoByUserId(userId)
		if (this.isLoggingInOrLoggedIn()) {
			return
		}
		this.autoLoginCredentials = credentials

		if (this.autoLoginCredentials) {
			this.displayMode = DisplayMode.Credentials
		} else {
			this.displayMode = DisplayMode.Form
		}
	}

	canLogin(): boolean {
		if (this.displayMode === DisplayMode.Credentials) {
			return this.autoLoginCredentials != null || this.savedInternalCredentials.length === 1
		} else if (this.displayMode === DisplayMode.Form) {
			return Boolean(this.mailAddress() && this.password())
		} else {
			return false
		}
	}

	async useCredentials(encryptedCredentials: CredentialsInfo): Promise<void> {
		if (this.isLoggingInOrLoggedIn()) {
			return
		}
		const credentialsInfo = await this.credentialsProvider.getCredentialsInfoByUserId(encryptedCredentials.userId)
		if (this.isLoggingInOrLoggedIn()) {
			return
		}

		if (credentialsInfo) {
			this.autoLoginCredentials = credentialsInfo
			this.displayMode = DisplayMode.Credentials
		}
	}

	async login(): Promise<void> {
		if (this.state === LoginState.LoggingIn && this.loginPromise != null) {
			return this.loginPromise
		}
		if (this.state === LoginState.LoggedIn) {
			return
		}
		this.state = LoginState.LoggingIn

		this.loginPromise = this.doLogin().finally(() => {
			this.loginPromise = null
		})
		return this.loginPromise
	}

	private async doLogin(): Promise<void> {
		if (this.displayMode === DisplayMode.Credentials || this.displayMode === DisplayMode.DeleteCredentials) {
			await this.autologin()
		} else if (this.displayMode === DisplayMode.Form) {
			await this.formLogin()
		} else {
			throw new ProgrammingError(`Cannot login with current display mode: ${this.displayMode}`)
		}
	}

	async deleteCredentials(credentialsInfo: CredentialsInfo): Promise<"networkError" | null> {
		let credentials

		try {
			/**
			 * We have to decrypt the credentials here (and hence deal with any potential errors), because :LoginController.deleteOldSession
			 * expects the full credentials. The reason for this is that the accessToken contained within credentials has a double function:
			 * 1. It is used as an actual access token to re-authenticate
			 * 2. It is used as a session ID
			 * Since we want to also delete the session from the server, we need the (decrypted) accessToken in its function as a session id.
			 */
			credentials = await this.unlockAppAndGetCredentials(credentialsInfo.userId)
		} catch (e) {
			if (e instanceof KeyPermanentlyInvalidatedError) {
				await this.credentialsProvider.clearCredentials(e)
				await this.updateCachedCredentials()
				this.state = LoginState.NotAuthenticated
				return null
			} else if (e instanceof CancelledError) {
				// ignore, happens if we have app pin activated and the user
				// cancels the prompt or provides a wrong password.
				return null
			} else if (e instanceof CredentialAuthenticationError) {
				this.helpText = getLoginErrorMessage(e, false)
				return null
			} else if (e instanceof DeviceStorageUnavailableError) {
				// We want to allow deleting credentials even if keychain fails
				await this.credentialsProvider.deleteByUserId(credentialsInfo.userId)
				await this.credentialRemovalHandler.onCredentialsRemoved(credentialsInfo)
				await this.updateCachedCredentials()
			} else {
				throw e
			}
		}

		if (credentials) {
			await this.credentialsProvider.deleteByUserId(credentials.credentialInfo.userId)
			await this.credentialRemovalHandler.onCredentialsRemoved(credentials.credentialInfo)
			await this.updateCachedCredentials()
			try {
				await this.loginController.deleteOldSession(credentials, (await this.pushServiceApp?.loadPushIdentifierFromNative()) ?? null)
			} catch (e) {
				if (isOfflineError(e)) {
					return "networkError"
				}
			}
		}
		return null
	}

	/** @throws CredentialAuthenticationError */
	private async unlockAppAndGetCredentials(userId: Id): Promise<UnencryptedCredentials | null> {
		await this.appLock.enforce()
		return await this.credentialsProvider.getDecryptedCredentialsByUserId(userId)
	}

	getSavedCredentials(): ReadonlyArray<CredentialsInfo> {
		return this.savedInternalCredentials
	}

	switchDeleteState() {
		if (this.displayMode === DisplayMode.DeleteCredentials) {
			this.displayMode = DisplayMode.Credentials
		} else if (this.displayMode === DisplayMode.Credentials) {
			this.displayMode = DisplayMode.DeleteCredentials
		} else {
			throw new ProgrammingError("invalid state")
		}
	}

	showLoginForm() {
		this.displayMode = DisplayMode.Form
		this.helpText = "emptyString_msg"
	}

	showCredentials() {
		this.displayMode = DisplayMode.Credentials
		this.helpText = "emptyString_msg"
	}

	shouldShowRecover(): boolean {
		return this.domainConfig.firstPartyDomain
	}

	shouldShowSignup(): boolean {
		// Sign-up via Drive app is not yet possible, as plans aren't implemented
		const isDriveApp = ClientDetectorSingleton.clientDetector.isDriveApp()
		return !isDriveApp && (this.domainConfig.firstPartyDomain || getWhitelabelRegistrationDomains().length > 0)
	}

	shouldShowAppButtons(): boolean {
		return this.domainConfig.firstPartyDomain
	}

	private async updateCachedCredentials() {
		this.savedInternalCredentials = await this.credentialsProvider.getInternalCredentialsInfos()
		this.autoLoginCredentials = null

		if (this.savedInternalCredentials.length > 0) {
			if (this.displayMode !== DisplayMode.DeleteCredentials) {
				this.displayMode = DisplayMode.Credentials
			}
		} else {
			this.displayMode = DisplayMode.Form
		}
	}

	private async autologin(): Promise<void> {
		let credentials: UnencryptedCredentials | null = null
		try {
			if (this.autoLoginCredentials == null) {
				const allCredentials = await this.credentialsProvider.getInternalCredentialsInfos()
				this.autoLoginCredentials = first(allCredentials)
			}

			// we don't want to auto-login on the legacy domain, there's a banner
			// there to move people to the new domain.
			if (this.autoLoginCredentials) {
				credentials = await this.unlockAppAndGetCredentials(this.autoLoginCredentials.userId)

				if (credentials) {
					const result = await this.loginController.resumeSession(credentials, null)
					if (result.state === ResumeSessionState.Success) {
						await this.onLogin()
					} else {
						this.state = LoginState.NotAuthenticated
						this.helpText = "offlineLoginPremiumOnly_msg"
					}
				} else {
					this.state = LoginState.NotAuthenticated
				}
			} else {
				this.state = LoginState.NotAuthenticated
			}
		} catch (e) {
			if (e instanceof NotAuthenticatedError && this.autoLoginCredentials) {
				const autoLoginCredentials = this.autoLoginCredentials
				await this.credentialsProvider.deleteByUserId(autoLoginCredentials.userId)
				if (credentials) {
					await this.credentialRemovalHandler.onCredentialsRemoved(credentials.credentialInfo)
				}
				await this.updateCachedCredentials()
				await this.onLoginFailed(e)
			} else if (e instanceof KeyPermanentlyInvalidatedError) {
				await this.credentialsProvider.clearCredentials(e)
				await this.updateCachedCredentials()
				this.state = LoginState.NotAuthenticated
				this.helpText = "credentialsKeyInvalidated_msg"
			} else if (e instanceof AppLockAuthenticationError) {
				// when the app's AppLockMethod doesn't match with system's, clear credential and fallback
				// AppLockMethod to default
				await this.credentialsProvider.clearCredentials(e)
				await this.updateCachedCredentials()
				this.state = LoginState.NotAuthenticated
				await this.appLock.resetAppLockMethod()
				this.helpText = lang.getTranslation("couldNotUnlockCredentials_msg", {
					"{reason}": e.message,
				})
			} else if (e instanceof DeviceStorageUnavailableError) {
				// The app already shows a dialog with FAQ link so we don't have to explain
				// much here, just catching it to avoid unexpected error dialog
				this.state = LoginState.NotAuthenticated
				this.helpText = lang.makeTranslation("help_text", "Could not access secret storage")
			} else {
				await this.onLoginFailed(e)
			}
		}

		if (this.state === LoginState.AccessExpired || this.state === LoginState.InvalidCredentials) {
			this.displayMode = DisplayMode.Form
			this.mailAddress(this.autoLoginCredentials?.login ?? "")
		}
	}

	private async formLogin(): Promise<void> {
		const mailAddress = this.mailAddress()
		const password = this.password()
		const savePassword = this.savePassword()

		if (mailAddress === "" || password === "" || !mailAddress.match(EMAIL_ADDR_REGEXP)) {
			this.state = LoginState.InvalidCredentials
			this.helpText = "loginFailed_msg"
			return
		}

		this.helpText = "login_msg"

		try {
			const sessionType = savePassword ? SessionType.Persistent : SessionType.Login

			const { credentials, databaseKey } = this.skipPostLoginActions
				? await this.loginController.createPostSignupSession(mailAddress, password)
				: await this.loginController.createSession(mailAddress, password, sessionType)
			await this.onLogin()
			// enforce app lock always, even if we don't access stored credentials
			await this.appLock.enforce()

			// we don't want to have multiple credentials that
			// * share the same userId with different mail addresses (may happen if a user chooses a different alias to log in than the one they saved)
			// * share the same mail address (may happen if mail aliases are moved between users)
			const storedCredentialsToDelete = this.savedInternalCredentials.filter((c) => c.login === mailAddress || c.userId === credentials.userId)

			for (const credentialToDelete of storedCredentialsToDelete) {
				const credentials = await this.credentialsProvider.getDecryptedCredentialsByUserId(credentialToDelete.userId)

				if (credentials) {
					await this.loginController.deleteOldSession(credentials)
					// we handled the deletion of the offlineDb in createSession already
					await this.credentialsProvider.deleteByUserId(credentials.credentialInfo.userId, { deleteOfflineDb: false })
				}
			}

			if (savePassword) {
				const unencryptedCredentials = credentialsToUnencrypted(credentials, databaseKey)
				try {
					await this.credentialsProvider.store(unencryptedCredentials)
				} catch (e) {
					if (e instanceof KeyPermanentlyInvalidatedError) {
						await this.credentialsProvider.clearCredentials(e)
						await this.updateCachedCredentials()
					} else if (e instanceof CancelledError) {
						console.warn("login aborted:", e)
						// delete the session we just made
						await this.loginController.deleteOldSession(unencryptedCredentials)
						this.helpText = "emptyString_msg"
						this.state = LoginState.NotAuthenticated
					} else if (e instanceof DeviceStorageUnavailableError) {
						console.warn("will proceed with ephemeral credentials because device storage is unavailable:", e)
					} else {
						throw e
					}
				}
			}
		} catch (e) {
			if (e instanceof DeviceStorageUnavailableError) {
				console.warn("cannot log in: failed to get credentials from device storage", e)
			}
			await this.onLoginFailed(e)
		} finally {
			await this.secondFactorHandler.closeWaitingForSecondFactorDialog()
		}
	}

	private async onLogin(): Promise<void> {
		this.helpText = "emptyString_msg"
		// The viewmodel is memoized in the locator, so it can be reused. Under normal circumstances this won't happen
		// after a successful login, but the model is still kept around. clearing the password is a bit of extra safety
		// in case there's ever an issue where something gets access to app state after login.
		this.password("")
		this.state = LoginState.LoggedIn
	}

	private async onLoginFailed(error: Error): Promise<void> {
		this.helpText = getLoginErrorMessage(error, false)

		if (error instanceof BadRequestError || error instanceof NotAuthenticatedError) {
			this.state = LoginState.InvalidCredentials
		} else if (error instanceof AccessExpiredError) {
			this.state = LoginState.AccessExpired
		} else if (error instanceof AccessDeactivatedError) {
			this.state = LoginState.AccessDeactivated
		} else if (error instanceof AccessGoneError) {
			this.state = LoginState.AccessGone
		} else if (error instanceof NotAuthorizedError) {
			this.state = LoginState.NotAuthorized
		} else {
			this.state = LoginState.UnknownError
		}

		handleExpectedLoginError(error, noOp)
	}
}
