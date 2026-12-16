import {
	AccessBlockedError,
	AccessDeactivatedError,
	AccessExpiredError,
	ConnectionError,
	InsufficientStorageError,
	InvalidSoftwareVersionError,
	isOfflineError,
	NotAuthenticatedError,
	RequestTimeoutError,
	ServiceUnavailableError,
	SessionExpiredError,
} from "@tutao/rest-client/error"
import { Dialog } from "../../../ui/base/Dialog"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { CancelledError, EnvProvider, EnvProviderSingleton, InvalidModelError } from "@tutao/app-env"
import { assertNotNull, newPromise, noOp } from "@tutao/utils"
import { OutOfSyncError } from "../../../platform-kit/app-env/OutOfSyncError"
import { showProgressDialog } from "../../../ui/dialogs/ProgressDialog"
import { IndexingNotSupportedError } from "../api/common/error/IndexingNotSupportedError"
import { WindowFacadeSingleton } from "./WindowFacade"
import { QuotaExceededError } from "../api/common/error/QuotaExceededError"
import { UserError } from "../api/main/UserError"
import { showMoreStorageNeededOrderDialog } from "./SubscriptionDialogs"
import { showSnackBar } from "../../../ui/base/SnackBar"
import { credentialsToUnencrypted } from "./credentials/Credentials"
import { sendErrorToServer, showErrorDialogNotLoggedIn, showErrorNotification } from "./ErrorReporter"
import { SessionType } from "../../../platform-kit/app-env/SessionType.js"
import { OfflineDbClosedError } from "../api/common/error/OfflineDbClosedError.js"
import { showRequestPasswordDialog } from "./passwords/PasswordRequestDialog.js"
import { ServerModelsUnavailableError } from "../../../platform-kit/instance-pipeline/ServerModelsUnavailableError"

import { Credentials } from "../../../platform-kit/network/types"
import { locator } from "../api/main/CommonLocator"
import { UserTypeRef } from "@tutao/entities/sys"
import { elementIdToId } from "@tutao/meta"
import { errToErrorInfo } from "../../../platform-kit/utils/ErrorInfo"
import { SQLError } from "../../../platform-kit/app-env/SQLError"
import { ButtonType } from "../../../ui/base/Button"

EnvProvider.assertMainOrNode()

let unknownErrorDialogActive = false
let notConnectedDialogActive = false
let invalidSoftwareVersionActive = false
let loginDialogActive = false
let isLoggingOut = false
let serviceUnavailableDialogActive = false
let requestTimeoutDialogActive = false
let shownQuotaError = false
let showingImportError = false
let odbUnavailableDialogShown = false
let showingCorruptedDbError = false
const ignoredMessages = ["webkitExitFullScreen", "googletag", "avast_submit"]

const indexingNotAvailableHandlers: (() => unknown)[] = []

export function registerIndexingNotAvailableHandler(handler: () => unknown) {
	indexingNotAvailableHandlers.push(handler)
}

export async function handleUncaughtErrorImpl(e: Error) {
	const { logins, interWindowEventSender, worker, desktopSystemFacade } = locator

	if (isLoggingOut) {
		// ignore all errors while logging out
		return
	}

	if (e instanceof UserError) {
		return showUserError(e)
	}

	if (isOfflineError(e)) {
		showOfflineMessage()
	} else if (e instanceof InvalidSoftwareVersionError) {
		if (!invalidSoftwareVersionActive) {
			invalidSoftwareVersionActive = true
			return Dialog.updateReminder(false, () => {
				locator.updateClients()
				invalidSoftwareVersionActive = false
			})
		}
	} else if (
		e instanceof NotAuthenticatedError ||
		e instanceof AccessBlockedError ||
		e instanceof AccessDeactivatedError ||
		e instanceof AccessExpiredError
	) {
		// If the session is closed (e.g. password is changed) we log user out forcefully so we reload the page
		if (logins.isUserLoggedIn()) {
			logoutIfNoPasswordPrompt()
		}
	} else if (e instanceof SessionExpiredError) {
		reloginForExpiredSession()
	} else if (e instanceof SQLError && EnvProviderSingleton.envProvider.isDesktop()) {
		if (!showingCorruptedDbError) {
			showingCorruptedDbError = true
			Dialog.confirmMultiple(
				"offlineDbError_msg",
				[
					{
						label: "quit_action",
						type: ButtonType.Secondary,
						click: () => desktopSystemFacade.forceQuit(),
					},
					{
						label: "sendErrorReport_action",
						type: ButtonType.Primary,
						click: async () => {
							try {
								await sendErrorToServer(errToErrorInfo(e))
							} catch (_) {
								// no-op
							}
							// force quit even if sending error failed
							await desktopSystemFacade.forceQuit()
						},
					},
				],
				() => desktopSystemFacade.forceQuit(),
			)
			await new Promise(noOp) // never resolves, wait for client to force quit
		}
	} else if (e instanceof OutOfSyncError || e instanceof InvalidModelError) {
		const isOffline =
			!EnvProviderSingleton.envProvider.isBrowser() &&
			!EnvProviderSingleton.envProvider.isAdminClient() &&
			logins.isUserLoggedIn() &&
			logins.getUserController().sessionType === SessionType.Persistent

		if (e instanceof InvalidModelError) {
			await Dialog.message("dataOutOfSync_label", lang.get(isOffline ? "dataOutOfSyncOfflineDb_msg" : "dataOutOfSync_msg"))
		} else {
			await Dialog.message("dataExpired_label", lang.get(isOffline ? "dataExpiredOfflineDb_msg" : "dataExpired_msg"))
		}

		const { userId } = logins.getUserController()
		if (EnvProviderSingleton.envProvider.isDesktop()) {
			await interWindowEventSender?.localUserDataInvalidated(userId)
		}
		await worker.getWorkerInterface().cacheStorage.purgeStorage()
		await logins.logout(false)
		await WindowFacadeSingleton.windowFacade.reload({ noAutoLogin: true })
	} else if (e instanceof InsufficientStorageError) {
		if (logins.getUserController().isGlobalAdmin()) {
			showMoreStorageNeededOrderDialog("insufficientStorageAdmin_msg")
		} else {
			const errorMessage = lang.makeTranslation(
				"insufficientStorageUser_msg",
				lang.get("insufficientStorageUser_msg") + " " + lang.get("contactAdmin_msg"),
			)
			Dialog.message(errorMessage)
		}
	} else if (e instanceof ServiceUnavailableError) {
		if (!serviceUnavailableDialogActive) {
			serviceUnavailableDialogActive = true
			Dialog.message("serviceUnavailable_msg").then(() => {
				serviceUnavailableDialogActive = false
			})
		}
	} else if (e instanceof RequestTimeoutError) {
		if (!requestTimeoutDialogActive) {
			requestTimeoutDialogActive = true
			Dialog.message("requestTimeout_msg").then(() => {
				requestTimeoutDialogActive = false
			})
		}
	} else if (e instanceof IndexingNotSupportedError) {
		for (const handler of indexingNotAvailableHandlers) {
			handler()
		}
		console.log("Indexing not supported", e)
	} else if (e instanceof QuotaExceededError) {
		if (!shownQuotaError) {
			shownQuotaError = true
			Dialog.message("storageQuotaExceeded_msg")
		}
	} else if (e instanceof OfflineDbClosedError) {
		if (!loginDialogActive) {
			throw e
		}
	} else if (e instanceof ServerModelsUnavailableError) {
		if (!odbUnavailableDialogShown) {
			odbUnavailableDialogShown = true
			Dialog.message("offlineDbUnavailableNoTypes_msg")
		}
	} else if (ignoredError(e)) {
		// ignore, this is not our code
	} else {
		if (!unknownErrorDialogActive) {
			unknownErrorDialogActive = true

			// only logged in users can report errors because we send mail for that.
			if (logins.isUserLoggedIn()) {
				const { ignored } = await showErrorNotification(errToErrorInfo(e))
				unknownErrorDialogActive = false
				if (ignored) {
					ignoredMessages.push(e.message)
				}
			} else {
				console.log("Unknown error", e)
				showErrorDialogNotLoggedIn(errToErrorInfo(e)).then(() => (unknownErrorDialogActive = false))
			}
		}
	}
}

function showOfflineMessage() {
	if (!notConnectedDialogActive) {
		notConnectedDialogActive = true
		showSnackBar({
			message: "serverNotReachable_msg",
			button: {
				label: "ok_action",
				click: () => {},
			},
			onClose: () => {
				notConnectedDialogActive = false
			},
		})
	}
}

function logoutIfNoPasswordPrompt() {
	if (!loginDialogActive) {
		WindowFacadeSingleton.windowFacade.reload({})
	}
}

export async function reloginForExpiredSession() {
	if (loginDialogActive) {
		return
	}
	const { logins, loginFacade, secondFactorHandler, credentialsProvider, cacheStorage } = locator
	// Make sure that partial login part is complete before we will try to make a new session.
	// Otherwise we run into a race condition where login failure arrives before we initialize userController.
	await logins.waitForPartialLogin()
	console.log("RELOGIN", logins.isUserLoggedIn())
	const oldSessionType = logins.getUserController().sessionType
	const userId = logins.getUserController().user._id
	const mailAddress = assertNotNull(logins.getUserController().userGroupInfo.mailAddress, "could not get mailAddress from userGroupInfo")
	// Fetch old credentials to preserve database key if it's there
	const oldCredentials = await credentialsProvider.getDecryptedCredentialsByUserId(elementIdToId(userId))
	// we're deleting the outdated user here because before resetSession() the cache is still open and can be modified.
	await cacheStorage?.deleteIfExists(UserTypeRef, null, elementIdToId(userId))
	const sessionReset = loginFacade.resetSession()
	loginDialogActive = true

	const dialog = showRequestPasswordDialog({
		action: async (pw) => {
			await sessionReset
			let credentials: Credentials
			let databaseKey: Uint8Array<ArrayBuffer> | null
			try {
				const newSessionData = await logins.createSession(mailAddress, pw, oldSessionType, oldCredentials?.databaseKey)
				credentials = newSessionData.credentials
				databaseKey = newSessionData.databaseKey
			} catch (e) {
				if (
					e instanceof CancelledError ||
					e instanceof AccessBlockedError ||
					e instanceof NotAuthenticatedError ||
					e instanceof AccessDeactivatedError ||
					e instanceof ConnectionError
				) {
					const { getLoginErrorMessage } = await import("./LoginUtils.js")
					return lang.getTranslationText(getLoginErrorMessage(e, false))
				} else {
					throw e
				}
			} finally {
				// Once login succeeds we need to manually close the dialog
				secondFactorHandler.closeWaitingForSecondFactorDialog()
			}
			await credentialsProvider.deleteByUserId(elementIdToId(userId), { deleteOfflineDb: false })
			if (oldSessionType === SessionType.Persistent) {
				await credentialsProvider.store(credentialsToUnencrypted(credentials, databaseKey))
			}
			loginDialogActive = false
			dialog.close()
			return ""
		},
		cancel: {
			textId: "logout_label",
			action() {
				WindowFacadeSingleton.windowFacade.reload({})
			},
		},
	})
}

function ignoredError(e: Error): boolean {
	return e.message != null && ignoredMessages.some((s) => e.message.includes(s))
}

/**
 * Trying to handle errors during logout can cause unhandled error loops, so we just want to ignore them
 */
export function disableErrorHandlingDuringLogout() {
	isLoggingOut = true
	showProgressDialog("loggingOut_msg", newPromise(noOp))
}

function handleImportError() {
	if (showingImportError) {
		return
	}

	showingImportError = true
	const message =
		"There was an error while loading part of the app. It might be that you are offline, running an outdated version, or your browser is blocking the request."
	Dialog.choice(lang.makeTranslation("error_msg", message), [
		{
			text: "close_alt",
			value: false,
		},
		{
			text: "reloadPage_action",
			value: true,
		},
	]).then((reload) => {
		showingImportError = false

		if (reload) {
			WindowFacadeSingleton.windowFacade.reload({})
		}
	})
}

if (typeof window !== "undefined") {
	// @ts-ignore
	window.tutao.testError = () => handleUncaughtErrorImpl(new Error("test error!"))
}

export function showUserError(error: UserError): Promise<void> {
	// TODO(gg): Please consider a better method of data passing than forcing devs to smuggle data into a
	// translation object. Check Find-in-Files. See also createCalendarEventFromEditResult in CalendarEventModel.ts

	// UserError *only* accepts a `TranslationKey | { testId: TranslationKey, text: string }` as a single parameter and
	// splits the testId into `error.data` and `error.text` as the error's message. We can compare the testId's real
	// text with `error.message` and if it's different, we might be smuggling data. Yes I'm also a bit upset :)
	const { data: testId, message: text } = error
	const extraData = lang.get(testId) !== text ? text : undefined

	return Dialog.message(testId, extraData)
}