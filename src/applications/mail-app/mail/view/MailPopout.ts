import { type Mail, MailTypeRef } from "@tutao/entities/tutanota"
import { noOp } from "../../../../platform-kit/utils"
import { NotFoundError } from "../../../../platform-kit/rest-client/error"
import { deviceConfig } from "../../../common/misc/DeviceConfig.js"
import type { UndoModel } from "../../UndoModel.js"
import { mailLocator } from "../../mailLocator.js"
import { promptAndDeleteMails, trashMails } from "./MailGuiUtils.js"
import { type MailViewerMoreActions, type MailViewerToolbarActions, startExport } from "./MailViewerUtils.js"
import type { MailViewerViewModel } from "./MailViewerViewModel.js"
import type { ConversationViewModel } from "./ConversationViewModel.js"

/**
 * Pops the mail out of the app window into a standalone window, see {@link PopoutMailView}.
 * The window logs in as the same user and loads the mail itself.
 */
export async function openMailInNewWindow(mail: Mail): Promise<void> {
	await mailLocator.desktopSystemFacade.openMailInNewWindow(mail._id.join(","))
}

/**
 * Whether the popped out mail is displayed together with its conversation or alone depends on the setting "Conversation thread", see
 * {@link ConversationViewModel}.
 * @return null if the mail does not exist (anymore)
 */
export async function loadPopoutConversationViewModel(mailId: string): Promise<ConversationViewModel | null> {
	const [listId, elementId] = mailId.split(",")
	let mail: Mail
	try {
		mail = await mailLocator.entityClient.load(MailTypeRef, [listId, elementId])
	} catch (e) {
		if (e instanceof NotFoundError) return null
		throw e
	}
	// the conversation view model loads the mail and marks it as read when it is initialized by the viewer
	const showFullConversation = mailLocator.mailModel.canUseConversationView() && !deviceConfig.getConversationViewShowOnlySelectedMail()
	return mailLocator.conversationViewModel({ mail, showFolder: false, loadLatestMail: showFullConversation })
}

/** What the toolbar of the mail viewer offers for the mail, and the actions that the viewer itself needs. */
export interface PopoutMailActions {
	readonly toolbar: MailViewerToolbarActions
	/** for the menu of the toolbar and of the viewer */
	readonly more: MailViewerMoreActions
}

/**
 * The actions that the mail viewer offers for the mail of the view model. They depend on the state of the mail, so they have to be asked for again
 * after it changed.
 * @param onMailGone called when an action moved the mail out of where it was shown or deleted it
 */
export function getPopoutMailActions(viewModel: MailViewerViewModel, undoModel: UndoModel, onMailGone: () => void): PopoutMailActions {
	const { mailModel, mailboxModel } = mailLocator
	const mail = viewModel.mail
	const goneIfDone = (action: () => Promise<boolean>) => async () => {
		if (await action()) onMailGone()
	}
	const toolbar = viewModel.getMailActions(
		goneIfDone(() => promptAndDeleteMails(mailModel, [mail._id], mailModel.getMailFolderForMail(mail)?._id ?? null, noOp)),
		goneIfDone(() => trashMails(mailboxModel, mailModel, undoModel, [mail])),
	)
	const reportSpam = viewModel.getReportSpamAction()
	return {
		toolbar: {
			...toolbar,
			markSpam: reportSpam && (async () => (await reportSpam(), onMailGone())),
			markNotSpam: viewModel.getReportNotSpamAction(),
		},
		more: {
			...viewModel.getMailViewerMoreActions(),
			exportAction: mailModel.isExportingMailsAllowed() ? () => startExport(async () => [mail._id]) : null,
			// note: spam actions are explicitly empty here since they are in the toolbar
			reportSpamAction: undefined,
			reportNotSpamAction: undefined,
		},
	}
}
