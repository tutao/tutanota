import o, { assertThrows } from "@tutao/otest"
import { DisplayMode, LoginState, LoginViewModel } from "../../../src/applications/common/login/LoginViewModel.js"
import type { LoginController } from "../../../src/applications/common/api/main/LoginController.js"
import type { UserController } from "../../../src/applications/common/api/main/UserController.js"
import { KeyPermanentlyInvalidatedError } from "../../../src/applications/common/api/common/error/KeyPermanentlyInvalidatedError.js"
import { CredentialAuthenticationError } from "../../../src/applications/common/api/common/error/CredentialAuthenticationError.js"
import { credentialsToUnencrypted } from "../../../src/applications/common/misc/credentials/Credentials.js"
import { SecondFactorHandler } from "../../../src/applications/common/misc/2fa/SecondFactorHandler"
import { CredentialsProvider } from "../../../src/applications/common/misc/credentials/CredentialsProvider.js"
import { SessionType } from "../../../src/platform-kit/app-env/SessionType.js"
import { instance, matchers, object, replace, verify, when } from "testdouble"
import * as restError from "../../../src/platform-kit/rest-client/error"
import { DeviceConfig } from "../../../src/applications/common/misc/DeviceConfig"
import { ResumeSessionState } from "../../../src/platform-kit/base/facades/LoginFacade"
import { createTestEntity, domainConfigStub, textIncludes } from "../TestUtils.js"
import { CredentialRemovalHandler } from "../../../src/applications/common/login/CredentialRemovalHandler.js"
import { NativePushServiceApp } from "../../../src/applications/common/native/NativePushServiceApp.js"
import { PersistedCredentials } from "../../../src/app-kit/native-bridge/common/generatedipc/types/PersistedCredentials.js"

import { UnencryptedCredentials } from "../../../src/app-kit/native-bridge/common/generatedipc/types/UnencryptedCredentials.js"
import { defer, stringToUtf8Uint8Array, utf8Uint8ArrayToString } from "../../../src/platform-kit/utils"
import { AppLock } from "../../../src/applications/common/login/AppLock.js"
import { lang } from "../../../src/ui/utils/LanguageViewModel.js"

import { Credentials, CredentialType } from "../../../src/platform-kit/network/types"

import { GroupInfoTypeRef, UserTypeRef } from "@tutao/entities/sys"

const { anything } = matchers

/**
 * A mocked implementation of an ICredentialsProvider
 * It's easiest to have the mock still maintain an internal state
 * because there is expected to be some consistency between it's methods
 * and it's a pain to mock this correctly for any given test
 *
 * This isn't ideal because rehearsals and verifications might have an effect on the state, so it's not ideal when verifying calls to `store` (for example)
 * This means you should be careful when verifying it, but in general it works for most use cases
 */
function getCredentialsProviderStub(): CredentialsProvider {
	const provider = object<CredentialsProvider>()

	let credentials = new Map<string, PersistedCredentials>()

	when(provider.getCredentialsInfoByUserId(anything())).thenDo((async (userId) => {
		const persistentCredentials = credentials.get(userId)
		return persistentCredentials?.credentialInfo ?? null
	}) satisfies CredentialsProvider["getCredentialsInfoByUserId"])

	when(provider.getDecryptedCredentialsByUserId(anything())).thenDo((async (userId) => {
		const storedCredentials = credentials.get(userId)
		if (!storedCredentials) return null
		return {
			credentialInfo: {
				userId: storedCredentials.credentialInfo.userId,
				login: storedCredentials.credentialInfo.login,
				type: storedCredentials.credentialInfo.type,
			},
			accessToken: utf8Uint8ArrayToString(storedCredentials.accessToken),
			encryptedPassword: storedCredentials.encryptedPassword,
			encryptedPassphraseKey: storedCredentials.encryptedPassphraseKey,
			databaseKey: storedCredentials.databaseKey,
		}
	}) satisfies CredentialsProvider["getDecryptedCredentialsByUserId"])

	when(provider.store(anything())).thenDo((async (credential) => {
		credentials.set(credential.credentialInfo.userId, {
			credentialInfo: {
				userId: credential.credentialInfo.userId,
				login: credential.credentialInfo.login,
				type: credential.credentialInfo.type,
			},
			accessToken: stringToUtf8Uint8Array(credential.accessToken),
			encryptedPassword: credential.encryptedPassword,
			encryptedPassphraseKey: credential.encryptedPassphraseKey,
			databaseKey: credential.databaseKey,
		})
	}) satisfies CredentialsProvider["store"])

	when(provider.deleteByUserId(anything())).thenDo((async (userId) => {
		credentials.delete(userId)
	}) satisfies CredentialsProvider["deleteByUserId"])

	when(provider.getInternalCredentialsInfos()).thenDo((async () => {
		return Array.from(credentials.values()).map((persistentCredentials) => persistentCredentials.credentialInfo)
	}) satisfies CredentialsProvider["getInternalCredentialsInfos"])

	when(provider.getSupportedEncryptionModes()).thenResolve([])

	when(provider.clearCredentials(anything())).thenDo(() => {
		credentials = new Map()
	})

	return provider
}

o.spec("LoginViewModelTest", () => {
	const encryptedTestCredentials: PersistedCredentials = Object.freeze({
		credentialInfo: {
			userId: "user-id-1",
			login: "test@example.com",
			type: CredentialType.Internal,
		},
		encryptedPassword: "encryptedPassword",
		encryptedPassphraseKey: null,
		accessToken: stringToUtf8Uint8Array("accessToken"),
		databaseKey: null,
	} as const)

	const testCredentials: Credentials = Object.freeze({
		userId: "user-id-1",
		login: "test@example.com",
		encryptedPassword: "encryptedPassword",
		encryptedPassphraseKey: null,
		accessToken: "accessToken",
		type: CredentialType.Internal,
	})

	let loginControllerMock: LoginController
	let credentialsProviderMock: CredentialsProvider
	let secondFactorHandlerMock: SecondFactorHandler
	let deviceConfigMock: DeviceConfig
	let credentialRemovalHandler: CredentialRemovalHandler
	let pushServiceApp: NativePushServiceApp
	let appLock: AppLock

	o.beforeEach(async () => {
		loginControllerMock = object<LoginController>()
		const userControllerMock = object<UserController>()

		replace(userControllerMock, "user", createTestEntity(UserTypeRef))
		replace(
			userControllerMock,
			"userGroupInfo",
			createTestEntity(GroupInfoTypeRef, {
				mailAddress: "test@example.com",
			}),
		)

		when(loginControllerMock.getUserController()).thenReturn(userControllerMock)

		credentialsProviderMock = getCredentialsProviderStub()
		secondFactorHandlerMock = instance(SecondFactorHandler)
		deviceConfigMock = instance(DeviceConfig)
		credentialRemovalHandler = object()
		pushServiceApp = object()
		appLock = object()
	})

	/**
	 * viewModel.init() relies on some state of the credentials provider, which maight need to be mocked differently
	 * on a per test basis, so instead of having a global viewModel to test we just have a factory function to get one in each test
	 */
	async function getViewModel() {
		const viewModel = new LoginViewModel(
			loginControllerMock,
			credentialsProviderMock,
			secondFactorHandlerMock,
			deviceConfigMock,
			domainConfigStub,
			credentialRemovalHandler,
			pushServiceApp,
			appLock,
		)
		await viewModel.init()
		return viewModel
	}

	o.spec("Display mode transitions", function () {
		o("Should switch to form mode if no stored credentials can be found", async function () {
			const viewModel = await getViewModel()
			await viewModel.useUserId(testCredentials.userId)
			o(viewModel.displayMode).equals(DisplayMode.Form)
		})
		o("Should switch to credentials mode if stored credentials can be found", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			const viewModel = await getViewModel()
			await viewModel.useUserId(testCredentials.userId)
			o(viewModel.displayMode).equals(DisplayMode.Credentials)
		})
		o("Should switch to form mode if stored credentials cannot be found", async function () {
			const viewModel = await getViewModel()
			await viewModel.useUserId(testCredentials.userId)
			o(viewModel.displayMode).equals(DisplayMode.Form)
		})
		o("Should switch to credentials mode if credentials are set", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			o(viewModel.displayMode).equals(DisplayMode.Credentials)
		})
		o("Should switch to credentials mode", async function () {
			const viewModel = await getViewModel()

			viewModel.displayMode = DisplayMode.DeleteCredentials
			viewModel.switchDeleteState()
			o(viewModel.displayMode as DisplayMode).equals(DisplayMode.Credentials)
		})
		o("Should switch to delete credentials mode", async function () {
			const viewModel = await getViewModel()

			viewModel.displayMode = DisplayMode.Credentials
			viewModel.switchDeleteState()
			o(viewModel.displayMode as DisplayMode).equals(DisplayMode.DeleteCredentials)
		})
		o("Should throw if in invalid state", async function () {
			const viewModel = await getViewModel()

			viewModel.displayMode = DisplayMode.Form
			await assertThrows(Error, async () => {
				await viewModel.switchDeleteState()
			})
		})
	})
	o.spec("deleteCredentials", function () {
		o("Should switch to form mode if last stored credential is deleted", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			const viewModel = await getViewModel()

			viewModel.displayMode = DisplayMode.Credentials
			await viewModel.deleteCredentials(encryptedTestCredentials.credentialInfo)
			o(viewModel.displayMode as DisplayMode).equals(DisplayMode.Form)
		})
		o("Should handle CredentialAuthenticationError", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(credentialsProviderMock.getDecryptedCredentialsByUserId(testCredentials.userId)).thenReject(new CredentialAuthenticationError("test"))
			const viewModel = await getViewModel()

			viewModel.displayMode = DisplayMode.DeleteCredentials
			await viewModel.deleteCredentials(encryptedTestCredentials.credentialInfo)
			o(viewModel.state).equals(LoginState.NotAuthenticated)
			o(viewModel.displayMode).equals(DisplayMode.DeleteCredentials)
			o(viewModel.getSavedCredentials()).deepEquals([encryptedTestCredentials.credentialInfo])
			verify(credentialsProviderMock.clearCredentials(anything()), { times: 0 })
		})
		o("Should handle KeyPermanentlyInvalidatedError", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(credentialsProviderMock.getDecryptedCredentialsByUserId(testCredentials.userId)).thenReject(new KeyPermanentlyInvalidatedError("test"))
			const viewModel = await getViewModel()

			viewModel.displayMode = DisplayMode.DeleteCredentials
			await viewModel.deleteCredentials(encryptedTestCredentials.credentialInfo)
			o(viewModel.state).equals(LoginState.NotAuthenticated)
			o(viewModel.displayMode as DisplayMode).equals(DisplayMode.Form)
			o(viewModel.getSavedCredentials()).deepEquals([])
			verify(credentialsProviderMock.clearCredentials(anything()), { times: 1 })
		})
		o("deletes push identifier", async function () {
			const viewModel = await getViewModel()
			viewModel.displayMode = DisplayMode.DeleteCredentials
			const pushIdentifier = "iAmPushIdentifier"
			const credentialsAndKey = credentialsToUnencrypted(testCredentials, null)
			await credentialsProviderMock.store(credentialsAndKey)
			when(pushServiceApp.loadPushIdentifierFromNative()).thenResolve(pushIdentifier)

			await viewModel.deleteCredentials(encryptedTestCredentials.credentialInfo)

			verify(credentialRemovalHandler.onCredentialsRemoved(credentialsAndKey.credentialInfo))
			verify(loginControllerMock.deleteOldSession(credentialsToUnencrypted(testCredentials, null), pushIdentifier))
		})
		o("deletes push identifier when local-store and return warning", async function () {
			const viewModel = await getViewModel()
			viewModel.displayMode = DisplayMode.DeleteCredentials
			const credentialsAndKey = credentialsToUnencrypted(testCredentials, null)
			await credentialsProviderMock.store(credentialsAndKey)
			when(loginControllerMock.deleteOldSession(credentialsAndKey, null)).thenReject(new restError.ConnectionError("testmessage"))

			const result = await viewModel.deleteCredentials(encryptedTestCredentials.credentialInfo)

			verify(credentialRemovalHandler.onCredentialsRemoved(credentialsAndKey.credentialInfo))
			o(result).equals("networkError")
		})
	})
	o.spec("Login with stored credentials", function () {
		const offlineTimeRangeDate = new Date("2025-03-21T12:33:40.972Z")
		o.beforeEach(() => {
			when(deviceConfigMock.getOfflineTimeRangeDate(testCredentials.userId)).thenReturn(offlineTimeRangeDate)
		})
		o("login should succeed with valid stored credentials", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(loginControllerMock.resumeSession(credentialsToUnencrypted(testCredentials, null), null)).thenResolve({
				state: ResumeSessionState.Success,
			})
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.LoggedIn)
			verify(appLock.enforce())
		})
		o("login should succeed with valid stored credentials in DeleteCredentials display mode", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(loginControllerMock.resumeSession(credentialsToUnencrypted(testCredentials, null), null)).thenResolve({
				state: ResumeSessionState.Success,
			})
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			viewModel.switchDeleteState()
			await viewModel.login()
			o(viewModel.state).equals(LoginState.LoggedIn)
		})
		o("login should fail with invalid stored credentials", async function () {
			const credentialsAndKey = credentialsToUnencrypted(testCredentials, null)
			await credentialsProviderMock.store(credentialsAndKey)
			when(loginControllerMock.resumeSession(anything(), null)).thenReject(new restError.NotAuthenticatedError("test"))
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			await viewModel.login()

			o(viewModel.state).equals(LoginState.InvalidCredentials)
			o(viewModel.displayMode).equals(DisplayMode.Form)
			verify(credentialsProviderMock.deleteByUserId(testCredentials.userId))
			verify(credentialRemovalHandler.onCredentialsRemoved(credentialsAndKey.credentialInfo))
			o(viewModel.getSavedCredentials()).deepEquals([])
			o(viewModel.autoLoginCredentials).equals(null)
		})
		o("login should fail for expired stored credentials", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(loginControllerMock.resumeSession(anything(), null)).thenReject(new restError.AccessExpiredError("test"))
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.AccessExpired)
			o(viewModel.displayMode).equals(DisplayMode.Form)
		})
		o("should handle KeyPermanentlyInvalidatedError and clear credentials", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(credentialsProviderMock.getDecryptedCredentialsByUserId(testCredentials.userId)).thenReject(new KeyPermanentlyInvalidatedError("oh no"))
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.NotAuthenticated)
			o(viewModel.displayMode).equals(DisplayMode.Form)
			o(viewModel.getSavedCredentials()).deepEquals([])
			verify(credentialsProviderMock.clearCredentials(anything()), { times: 1 })
		})
		o("should handle error result", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(loginControllerMock.resumeSession(credentialsToUnencrypted(testCredentials, null), null)).thenResolve({
				state: ResumeSessionState.OfflineNotAvailableForFree,
			})
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.NotAuthenticated)
		})
		o("handles CredentialAuthenticationError", async () => {
			const unencryptedCredentials = credentialsToUnencrypted(testCredentials, null)
			await credentialsProviderMock.store(unencryptedCredentials)
			when(credentialsProviderMock.getDecryptedCredentialsByUserId(testCredentials.userId)).thenReject(new KeyPermanentlyInvalidatedError("oh no"))
			const viewModel = await getViewModel()
			when(appLock.enforce()).thenReject(new CredentialAuthenticationError("test"))

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.UnknownError)
			o(viewModel.displayMode).equals(DisplayMode.Credentials)
			o(viewModel.getSavedCredentials()).deepEquals([unencryptedCredentials.credentialInfo])
			o(lang.getTranslationText(viewModel.helpText)).satisfies(textIncludes("test"))
		})
		o("calling login again after already logged in does not resume session twice", async () => {
			const unencryptedCredentials = credentialsToUnencrypted(testCredentials, null)
			await credentialsProviderMock.store(unencryptedCredentials)
			when(loginControllerMock.resumeSession(unencryptedCredentials, null)).thenResolve({
				state: ResumeSessionState.Success,
			})
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.LoggedIn)

			await viewModel.login()
			verify(loginControllerMock.resumeSession(anything(), anything()), { times: 1 })
		})
		o("calling login concurrently awaits the in-flight login and only resumes session once", async () => {
			const unencryptedCredentials = credentialsToUnencrypted(testCredentials, null)
			await credentialsProviderMock.store(unencryptedCredentials)
			const resumeDeferred = defer<{ state: ResumeSessionState }>()
			when(loginControllerMock.resumeSession(unencryptedCredentials, null)).thenReturn(resumeDeferred.promise as any)
			const viewModel = await getViewModel()

			await viewModel.useCredentials(encryptedTestCredentials.credentialInfo)
			const firstLogin = viewModel.login()
			const secondLogin = viewModel.login()

			let secondResolved = false
			secondLogin.then(() => {
				secondResolved = true
			})
			await Promise.resolve()
			o(secondResolved).equals(false)

			resumeDeferred.resolve({ state: ResumeSessionState.Success })
			await Promise.all([firstLogin, secondLogin])

			o(viewModel.state).equals(LoginState.LoggedIn)
			verify(loginControllerMock.resumeSession(anything(), anything()), { times: 1 })
		})
		o("useUserId and useCredentials do not overwrite credentials while logging in or logged in", async () => {
			const secondCredentials: Credentials = {
				...testCredentials,
				userId: "user-id-2",
				login: "second@example.com",
			}
			const firstUnencrypted = credentialsToUnencrypted(testCredentials, null)
			const secondUnencrypted = credentialsToUnencrypted(secondCredentials, null)
			await credentialsProviderMock.store(firstUnencrypted)
			await credentialsProviderMock.store(secondUnencrypted)

			const resumeDeferred = defer<{ state: ResumeSessionState }>()
			when(loginControllerMock.resumeSession(firstUnencrypted, null)).thenReturn(resumeDeferred.promise as any)
			const viewModel = await getViewModel()

			await viewModel.useCredentials(firstUnencrypted.credentialInfo)
			const loginPromise = viewModel.login()

			await viewModel.useUserId(secondCredentials.userId)
			await viewModel.useCredentials(secondUnencrypted.credentialInfo)
			o(viewModel.autoLoginCredentials).deepEquals(firstUnencrypted.credentialInfo)

			resumeDeferred.resolve({ state: ResumeSessionState.Success })
			await loginPromise

			await viewModel.useUserId(secondCredentials.userId)
			o(viewModel.autoLoginCredentials).deepEquals(firstUnencrypted.credentialInfo)
		})
	})
	o.spec("Login with email and password", function () {
		const credentialsWithoutPassword: Credentials = {
			login: testCredentials.login,
			encryptedPassword: null,
			encryptedPassphraseKey: null,
			accessToken: testCredentials.accessToken,
			userId: testCredentials.userId,
			type: CredentialType.Internal,
		}
		const password = "password"
		o("should login and not store password", async function () {
			const viewModel = await getViewModel()

			when(loginControllerMock.createSession(testCredentials.login, password, SessionType.Login)).thenResolve({ credentials: credentialsWithoutPassword })

			viewModel.showLoginForm()
			viewModel.mailAddress(credentialsWithoutPassword.login)
			viewModel.password(password)
			viewModel.savePassword(false)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.LoggedIn)
			verify(credentialsProviderMock.store(matchers.anything()), { times: 0 })
		})
		o("should login and store password", async function () {
			when(loginControllerMock.createSession(testCredentials.login, password, SessionType.Persistent)).thenResolve({ credentials: testCredentials })

			const viewModel = await getViewModel()

			viewModel.showLoginForm()
			viewModel.mailAddress(testCredentials.login)
			viewModel.password(password)
			viewModel.savePassword(true)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.LoggedIn)
			verify(
				credentialsProviderMock.store(
					matchers.argThat((unencrypted: UnencryptedCredentials) => unencrypted.credentialInfo.login === testCredentials.login),
				),
				{ times: 1 },
			)
			verify(appLock.enforce())
		})
		o("should login and overwrite existing stored credentials", async function () {
			const oldCredentials: UnencryptedCredentials = {
				credentialInfo: {
					userId: testCredentials.userId,
					login: testCredentials.login,
					type: CredentialType.Internal,
				},
				encryptedPassword: "encPw",
				accessToken: "oldAccessToken",
				encryptedPassphraseKey: null,
				databaseKey: null,
			}
			await credentialsProviderMock.store(oldCredentials)
			when(loginControllerMock.createSession(testCredentials.login, password, SessionType.Persistent)).thenResolve({
				credentials: testCredentials,
				databaseKey: null,
			})

			const viewModel = await getViewModel()

			viewModel.showLoginForm()
			viewModel.mailAddress(testCredentials.login)
			viewModel.password(password)
			viewModel.savePassword(true)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.LoggedIn)
			verify(credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null)))
			verify(loginControllerMock.deleteOldSession(oldCredentials), { times: 1 })
		})

		o.spec("Should clear old credentials on login", function () {
			const oldCredentials: Credentials = Object.assign({}, credentialsWithoutPassword, {
				accessToken: "oldAccessToken",
				encryptedPassword: "encPw",
			})

			o("same address & same user id", async function () {
				await doTest(oldCredentials)
			})
			o("same address & different user id", async function () {
				await doTest(Object.assign({}, oldCredentials, { userId: "differentId" }))
			})
			o("different address & same user id", async function () {
				await doTest(Object.assign({}, oldCredentials, { login: "another@login.de" }))
			})

			async function doTest(oldCredentials: Credentials) {
				when(loginControllerMock.createSession(credentialsWithoutPassword.login, password, SessionType.Login)).thenResolve({
					credentials: credentialsWithoutPassword,
				})
				const unencryptedCredentials = credentialsToUnencrypted(oldCredentials, null)
				await credentialsProviderMock.store(unencryptedCredentials)
				const viewModel = await getViewModel()
				viewModel.showLoginForm()

				viewModel.mailAddress(credentialsWithoutPassword.login)
				viewModel.password(password)
				viewModel.savePassword(false)

				await viewModel.login()

				o(viewModel.state).equals(LoginState.LoggedIn)
				verify(credentialsProviderMock.deleteByUserId(oldCredentials.userId, { deleteOfflineDb: false }))
				verify(loginControllerMock.deleteOldSession(unencryptedCredentials))
			}
		})

		o("Should throw if login controller throws", async function () {
			when(loginControllerMock.createSession(anything(), anything(), anything())).thenReject(new Error("oops"))

			const viewModel = await getViewModel()

			viewModel.mailAddress(credentialsWithoutPassword.login)
			viewModel.password(password)
			await assertThrows(Error, async () => {
				await viewModel.login()
			})
			o(viewModel.state).equals(LoginState.UnknownError)
		})
		o("should handle KeyPermanentlyInvalidatedError and clear credentials", async function () {
			await credentialsProviderMock.store(credentialsToUnencrypted(testCredentials, null))
			when(credentialsProviderMock.store(matchers.anything())).thenReject(new KeyPermanentlyInvalidatedError("oops"))
			when(loginControllerMock.createSession(anything(), anything(), anything())).thenResolve({ credentials: testCredentials })

			const viewModel = await getViewModel()

			viewModel.showLoginForm()
			viewModel.mailAddress(testCredentials.login)
			viewModel.password(password)
			viewModel.savePassword(true)
			await viewModel.login()
			o(viewModel.state).equals(LoginState.LoggedIn)
			o(viewModel.getSavedCredentials()).deepEquals([])
			verify(credentialsProviderMock.clearCredentials(anything()), { times: 1 })
		})
		o("should be in error state if email address is empty", async function () {
			const viewModel = await getViewModel()

			viewModel.showLoginForm()
			viewModel.mailAddress("")
			viewModel.password("123")
			await viewModel.login()
			o(viewModel.state).equals(LoginState.InvalidCredentials)
			o(viewModel.helpText).equals("loginFailed_msg")
			verify(loginControllerMock.createSession(anything(), anything(), anything()), { times: 0 })
		})
		o("should be in error state if password is empty", async function () {
			const viewModel = await getViewModel()

			viewModel.showLoginForm()
			viewModel.mailAddress("test@example.com")
			viewModel.password("")
			await viewModel.login()
			o(viewModel.state).equals(LoginState.InvalidCredentials)
			o(viewModel.helpText).equals("loginFailed_msg")
			verify(loginControllerMock.createSession(anything(), anything(), anything()), { times: 0 })
		})
	})
})
