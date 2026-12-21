import stream from "mithril/stream"
import { LegacyTextField, LegacyTextFieldType } from "../../../ui/base/LegacyTextField.js"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { Dialog, DialogType } from "../../../ui/base/Dialog"
import * as notificationOverlay from "../../../ui/base/NotificationOverlay"
import m from "mithril"
import { Checkbox } from "../../../ui/base/Checkbox.js"
import { Button, ButtonType } from "../../../ui/base/Button.js"
import { ExpanderButton, ExpanderPanel } from "../../../ui/base/Expander"
import { downcast, neverNull, newPromise, typedKeys, uint8ArrayToString } from "@tutao/utils"
import { locator } from "../api/main/CommonLocator"
import { Mode, PresentableKeyVerificationState, ProgrammingError, EnvProviderSingleton } from "@tutao/app-env"
import { copyToClipboard } from "../../../ui/utils/ClipboardUtils"
import { px } from "../../../ui/size"
import { createLogFile } from "../api/common/Logger.js"
import { BubbleButton } from "../../../ui/base/buttons/BubbleButton.js"
import { getTimeZone } from "../calendar/date/CalendarUtils.js"
import { ConversationType, DataFile, MailMethod, RecipientType } from "../../../entities/tutanota/Utils"
import { AccountType } from "../../../entities/sys/Utils"
import { createErrorReportData, createErrorReportFile, createReportErrorIn, ReportErrorService_POST } from "@tutao/entities/monitor"
import { ErrorReportClientType } from "../../../platform-kit/app-env/boot/ClientConstants"
import { ErrorInfo, errorToString } from "../../../platform-kit/utils/ErrorInfo"
import { Keys } from "../../../ui/utils/KeyboardKeys"
import { convertTextToHtml } from "../../../ui/utils/FormatUtils"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

type FeedbackContent = {
	message: string
	subject: string
	logs: Array<DataFile>
}

/**
 * Displays a notification overlay that some error has occurred with an option to send an error report or dismiss the notification. In either case the
 * error can be ignored.
 *
 * If report is pressed then it shows a report dialog with message field and an overview of the sent data.
 */
export async function showErrorNotification(e: ErrorInfo): Promise<{ ignored: boolean }> {
	const loggedIn = locator.logins.isUserLoggedIn()

	const logs = await getLogAttachments()

	const { decision, ignore } = await showErrorOverlay()
	if (decision === "cancel") {
		return { ignored: ignore }
	}

	const preparedContent = prepareFeedbackContent(e, loggedIn)

	const reportDialogResult = await showReportDialog(preparedContent.subject, preparedContent.message, logs)
	if (reportDialogResult.decision === "cancel") {
		return { ignored: ignore }
	}
	preparedContent.logs = reportDialogResult.sendLogs ? logs : []
	preparedContent.message = reportDialogResult.userMessage + "\n" + preparedContent.message

	sendToServer(e, reportDialogResult.userMessage, reportDialogResult.sendLogs ? logs : [])
	sendFeedbackMail(preparedContent)

	return { ignored: ignore }
}

/**
 * Prepares and display the report error Dialog
 */
export async function showSendErrorDialog(e: ErrorInfo): Promise<void> {
	const loggedIn = locator.logins.isUserLoggedIn()

	const logs = await getLogAttachments()

	const preparedContent = prepareFeedbackContent(e, loggedIn)

	const reportDialogResult = await showReportDialog(preparedContent.subject, preparedContent.message, logs)

	if (reportDialogResult.decision === "cancel") {
		return
	}

	preparedContent.logs = reportDialogResult.sendLogs ? logs : []
	preparedContent.message = reportDialogResult.userMessage + "\n" + preparedContent.message

	sendToServer(e, reportDialogResult.userMessage, reportDialogResult.sendLogs ? logs : [])
	sendFeedbackMail(preparedContent)
}

/**
 * Send error and logs to the server without displaying anything in the UI
 */
export async function sendErrorToServer(e: ErrorInfo): Promise<void> {
	const logs = await getLogAttachments()
	await sendToServer(e, null, logs)
}

async function showErrorOverlay(): Promise<{ decision: "send" | "cancel"; ignore: boolean }> {
	let ignore = false
	const decision: "send" | "cancel" = await newPromise((resolve) => {
		notificationOverlay.show(
			{
				view: () =>
					m(
						"",
						{
							"data-testid": `notification:uncaughtError`,
						},
						[
							"An error occurred",
							m(
								".pt-16",
								m(Checkbox, {
									label: () => "Ignore the error for this session",
									checked: ignore,
									onChecked: (checked) => (ignore = checked),
								}),
							),
						],
					),
			},
			{
				label: lang.getTranslation("close_alt"),
				click: () => resolve("cancel"),
			},
			[
				{
					label: lang.getTranslation("sendReport_label"),
					click: () => resolve("send"),
					type: ButtonType.Secondary,
				},
			],
		)
	})
	return { decision, ignore }
}

function showReportDialog(
	subject: string,
	message: string,
	logs: readonly DataFile[],
): Promise<{ decision: "send"; sendLogs: boolean; userMessage: string } | { decision: "cancel" }> {
	let sendLogs = true
	let detailsExpanded = false
	let userMessage = ""

	const dialogContent = {
		view: () => {
			return [
				m(LegacyTextField, {
					label: "yourMessage_label",
					helpLabel: () => lang.get("feedbackOnErrorInfo_msg"),
					value: userMessage,
					type: LegacyTextFieldType.Area,
					oninput: (value) => (userMessage = value),
				}),
				m(
					".pt-16",
					m(Checkbox, {
						label: () => lang.get("sendLogs_action"),
						helpLabel: "sendLogsInfo_msg",
						checked: sendLogs,
						onChecked: (checked) => (sendLogs = checked),
					}),
				),
				m(
					".flex.flex-column.space-around.items-center",
					logs.map((l) =>
						m(BubbleButton, {
							label: lang.makeTranslation("filename", l.name),
							onclick: () => showLogDialog(l.name, uint8ArrayToString("utf-8", (l as DataFile).data)),
						}),
					),
				),
				m(
					".flex-end",
					m(
						".right",
						m(ExpanderButton, {
							label: "details_label",
							expanded: detailsExpanded,
							onExpandedChange: (expanded) => (detailsExpanded = expanded),
						}),
					),
				),
				m(
					ExpanderPanel,
					{
						expanded: detailsExpanded,
					},
					m(
						".selectable",
						{
							"data-testid": "text:errorMessage",
						},
						[m(".selectable", subject), message.split("\n").map((l) => (l.trim() === "" ? m(".pb-16", "") : m("", l)))],
					),
				),
			]
		},
	}

	return newPromise((resolve) => {
		Dialog.showActionDialog({
			okActionTextId: "send_action",
			title: "sendErrorReport_action",
			type: DialogType.EditMedium,
			child: dialogContent,
			okAction: (dialog: Dialog) => {
				resolve({ decision: "send", sendLogs, userMessage })
				dialog.close()
			},
			cancelAction: () => resolve({ decision: "cancel" }),
		})
	})
}

/**
 * show the contents of a log file in a large dialog.
 * @param heading the title of the dialog
 * @param text the text to display
 */
async function showLogDialog(heading: string, text: string) {
	let logDialog: Dialog
	const closeLogDialog = () => logDialog?.close()

	logDialog = Dialog.largeDialog(
		{
			right: [
				{
					label: "ok_action",
					click: closeLogDialog,
					type: ButtonType.Secondary,
				},
			],
			middle: lang.makeTranslation("heading", heading),
		},
		{
			view: () => m(".white-space-pre.pt-16.pb-16.selectable", text),
		},
	)
		.addShortcut({
			key: Keys.ESC,
			exec: closeLogDialog,
			help: "close_alt",
		})
		.setCloseHandler(closeLogDialog)
		.show()
}

export async function showErrorDialogNotLoggedIn(e: ErrorInfo): Promise<void> {
	const content = prepareFeedbackContent(e, false)
	const expanded = stream(false)
	const message = content.subject + "\n\n" + content.message

	const info = () => [
		m(
			".flex.col.items-end.plr-12",
			{
				style: {
					marginTop: "-16px",
				},
			},
			[
				m(
					"div.mr-negative-4",
					m(ExpanderButton, {
						expanded: expanded(),
						onExpandedChange: expanded,
						label: "showMore_action",
					}),
				),
			],
		),
		m(
			ExpanderPanel,
			{
				expanded: expanded(),
			},
			[
				m(
					".flex-end.plr-12",
					m(Button, {
						label: "copy_action",
						click: () => copyToClipboard(message),
						type: ButtonType.Secondary,
					}),
				),
				m(
					".plr-12.selectable.pb-16.scroll.text-pre",
					{
						style: {
							height: px(200),
						},
					},
					message,
				),
			],
		),
	]

	return Dialog.message("unknownError_msg", info)
}

export async function sendFeedbackMail(content: FeedbackContent): Promise<void> {
	const name = ""
	const mailAddress = "reports@tutao.de"
	// We want to treat what we have as text, not as HTML so we escape it. This is an easy way to do it.
	const escapedBody = new Option(content.message).innerHTML
	const logins = locator.logins
	const draft = await locator.mailFacade.createDraft({
		subject: content.subject,
		bodyText: convertTextToHtml(escapedBody),
		senderMailAddress: neverNull(logins.getUserController().userGroupInfo.mailAddress),
		senderName: "",
		toRecipients: [
			{
				name,
				address: mailAddress,
			},
		],
		ccRecipients: [],
		bccRecipients: [],
		conversationType: ConversationType.NEW,
		previousMessageId: null,
		attachments: content.logs,
		confidential: true,
		replyTos: [],
		method: MailMethod.NONE,
	})
	await locator.mailFacade.sendDraft(
		draft,
		[
			{
				name,
				address: mailAddress,
				type: RecipientType.INTERNAL,
				contact: null,
				verificationState: PresentableKeyVerificationState.NONE,
			},
		],
		"de",
		null,
	)
}

async function sendToServer(error: ErrorInfo, userMessage: string | null, logs: DataFile[]) {
	const clientType = (() => {
		switch (EnvProviderSingleton.envProvider.getMode()) {
			case Mode.Browser:
				return ErrorReportClientType.Browser
			case Mode.Android:
				return ErrorReportClientType.Android
			case Mode.Ios:
				return ErrorReportClientType.Ios
			case Mode.Linux:
			case Mode.Admin:
				return ErrorReportClientType.Linux
			case Mode.Win32:
				return ErrorReportClientType.Windows
			case Mode.Darwin:
				return ErrorReportClientType.MacOS
			case Mode.Test:
				throw new ProgrammingError(`Not supoprted for test. Use overrideWithEnv() if you are trying to test this function`)
		}
	})()

	const errorData = createReportErrorIn({
		data: createErrorReportData({
			clientType,
			appVersion: env.versionNumber,
			userId: locator.logins.isUserLoggedIn() ? locator.logins.getUserController().userId : null,
			errorClass: error.name ?? "?",
			errorMessage: error.message,
			userMessage: userMessage,
			stackTrace: error.stack ?? "",
			additionalInfo: ClientDetectorSingleton.clientDetector.getUserAgent(),
			time: new Date(),
		}),
		files: logs.map((log) => {
			const stringData = uint8ArrayToString("utf-8", log.data)
			return createErrorReportFile({
				name: log.name,
				content: stringData,
			})
		}),
	})
	await locator.serviceExecutor.execute(ReportErrorService_POST, errorData, null)
}

function prepareFeedbackContent(error: ErrorInfo, loggedIn: boolean): FeedbackContent {
	const timestamp = new Date()
	let { message, client, type } = clientInfoString(timestamp, loggedIn)

	if (error) {
		message += errorToString(error)
	}

	const subject = `Feedback v${env.versionNumber} - ${error && error.name ? error.name : "?"} - ${type} - ${client}`
	return {
		message,
		subject,
		logs: [],
	}
}

export function clientInfoString(
	timestamp: Date,
	loggedIn: boolean,
	lineBreak = "\n",
): {
	message: string
	client: string
	type: string
} {
	const type = loggedIn
		? neverNull(typedKeys(AccountType).find((typeName) => AccountType[typeName] === locator.logins.getUserController().user.accountType))
		: "UNKNOWN"

	const client: string = EnvProviderSingleton.envProvider.getMode()
	let message = `${lineBreak}${lineBreak} Client: ${client}`
	message += `${lineBreak} Type: ${type}`
	message += `${lineBreak} Tutanota version: ${env.versionNumber}`
	message += `${lineBreak} Timestamp (UTC): ${timestamp.toUTCString()}`
	message += `${lineBreak} Time zone: ${getTimeZone()}`
	message += `${lineBreak} User agent: ${navigator.userAgent}${lineBreak}`
	return {
		message,
		client,
		type,
	}
}

export async function getLogAttachments(timestamp?: Date): Promise<Array<DataFile>> {
	const logs: Array<DataFile> = []
	const global = downcast<Window>(window)

	if (global.logger) {
		const mainEntries = global.logger.getEntries()
		const mainLogFile = createLogFile(mainEntries.join("\n"), "main", timestamp?.getTime())
		logs.push(mainLogFile)
		const workerLogEntries = await locator.workerFacade.getLog()
		const workerLogFile = await createLogFile(workerLogEntries.join("\n"), "worker", timestamp?.getTime())
		logs.push(workerLogFile)
	}

	if (EnvProviderSingleton.envProvider.isDesktop() || EnvProviderSingleton.envProvider.isApp()) {
		const nativeLog = await locator.commonSystemFacade.getLog()
		const nativeLogFile = createLogFile(nativeLog, EnvProviderSingleton.envProvider.isDesktop() ? "desktop" : "device", timestamp?.getTime())
		logs.push(nativeLogFile)
	}

	return logs
}
