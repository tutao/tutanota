import o from "@tutao/otest"
import { func, matchers, object, verify, when } from "testdouble"
import { LoginController } from "../../../../src/applications/common/api/main/LoginController.js"
import { LoginFacade, NewSessionData, ResumeSessionResult, ResumeSessionState } from "../../../../src/platform-kit/base/facades/LoginFacade.js"
import { CustomerFacade } from "../../../../src/applications/common/api/worker/facades/lazy/CustomerFacade.js"
import { PageContextLoginListener } from "../../../../src/applications/common/api/main/PageContextLoginListener.js"
import { SessionType } from "../../../../src/platform-kit/app-env/SessionType.js"
import { defer } from "../../../../src/platform-kit/utils"
import { CredentialType } from "../../../../src/platform-kit/network/types"
import { UnencryptedCredentials } from "../../../../src/app-kit/native-bridge/common/generatedipc/types/UnencryptedCredentials.js"

const { anything } = matchers

o.spec("LoginController", function () {
	let loginFacade: LoginFacade
	let customerFacade: CustomerFacade
	let loginListener: PageContextLoginListener
	let resetAppState: () => Promise<unknown>
	let loginController: LoginController

	o.beforeEach(function () {
		loginFacade = object()
		customerFacade = object()
		loginListener = object()
		resetAppState = func<() => Promise<unknown>>()
		when(resetAppState()).thenResolve(undefined)
		loginController = new LoginController(loginFacade, customerFacade, async () => loginListener, resetAppState)
	})

	o("createPostSignupSession resets app state after creating session so worker is not left logged in", async function () {
		const sessionData = object<NewSessionData>()
		when(loginFacade.createSession("user@tuta.com", "pw", anything(), SessionType.Persistent, null, true)).thenResolve(sessionData)

		const result = await loginController.createPostSignupSession("user@tuta.com", "pw")

		o(result).equals(sessionData)
		o(loginController.isUserLoggedIn()).equals(false)
		verify(resetAppState(), { times: 1 })
	})

	o("waitForPendingResumeSession waits for an in-flight resumeSession to settle", async function () {
		const resumeDeferred = defer<ResumeSessionResult>()
		when(loginFacade.resumeSession(anything(), anything(), anything())).thenReturn(resumeDeferred.promise)

		const credentials: UnencryptedCredentials = {
			credentialInfo: {
				userId: "user-id-1",
				login: "user@tuta.com",
				type: CredentialType.Internal,
			},
			accessToken: "access-token",
			encryptedPassword: "encrypted-password",
			encryptedPassphraseKey: null,
			databaseKey: null,
		}

		const resumePromise = loginController.resumeSession(credentials, null)
		let waiterResolved = false
		const waitPromise = loginController.waitForPendingResumeSession().then(() => {
			waiterResolved = true
		})

		await Promise.resolve()
		o(waiterResolved).equals(false)

		resumeDeferred.resolve({ state: ResumeSessionState.Failure, asyncResumeCompleted: null, data: null })
		await Promise.all([resumePromise, waitPromise])

		o(waiterResolved).equals(true)
	})

	o("waitForPendingResumeSession resolves even when in-flight resumeSession rejects", async function () {
		const resumeDeferred = defer<ResumeSessionResult>()
		when(loginFacade.resumeSession(anything(), anything(), anything())).thenReturn(resumeDeferred.promise)

		const credentials: UnencryptedCredentials = {
			credentialInfo: {
				userId: "user-id-1",
				login: "user@tuta.com",
				type: CredentialType.Internal,
			},
			accessToken: "access-token",
			encryptedPassword: "encrypted-password",
			encryptedPassphraseKey: null,
			databaseKey: null,
		}

		const resumePromise = loginController.resumeSession(credentials, null).catch(() => {})
		let waiterResolved = false
		const waitPromise = loginController.waitForPendingResumeSession().then(() => {
			waiterResolved = true
		})

		resumeDeferred.reject(new Error("resume failed"))
		await Promise.all([resumePromise, waitPromise])

		o(waiterResolved).equals(true)
	})
})
