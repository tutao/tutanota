import { type Mail, type MailSet, MailTypeRef } from "@tutao/entities/tutanota"
import { elementIdPart, isSameId, listIdPart, OperationType } from "../../../../platform-kit/meta"
import { ofClass } from "../../../../platform-kit/utils"
import { NotFoundError } from "../../../../platform-kit/rest-client/error"
import { EntityUpdatesListener, isUpdateForTypeRef, ListenerPriority } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { ClientDetector } from "../../../../platform-kit/app-env/boot/ClientDetector"
import { type MailModel, MoveMode } from "../model/MailModel"
import { isMailDeletable } from "../model/MailChecks.js"
import { isPermanentDeleteAllowedForFolder } from "../MailUtils"
import type { MailActionHost } from "./MailActions.js"
import { listByConversationInFolder } from "./MailViewModel.js"
import { deviceConfig } from "../../../common/misc/DeviceConfig.js"
import { mailLocator } from "../../mailLocator.js"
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

/**
 * The mails that the actions of the viewer apply to, and what happens when they are gone, for the window of a popped out mail. For the main window see
 * {@link MailViewModel}.
 * There is no list, so the folder of the mail is what the list would show, and the mails of the conversation are the ones that are displayed.
 */
export class PopoutMailActionHost implements MailActionHost {
	/** set when an action moved or deleted the mail, so that the window is closed as soon as it is done and not before */
	private closeWhenGone = false
	private readonly initialFolderId: IdTuple | null

	constructor(
		readonly mailModel: MailModel,
		private readonly conversationViewModel: ConversationViewModel,
		private readonly onMailGone: () => void,
	) {
		this.initialFolderId = this.getMailSet()?._id ?? null
	}

	getConversationViewModel(): ConversationViewModel {
		return this.conversationViewModel
	}

	getSelectedMails(): readonly Mail[] {
		return [this.conversationViewModel.primaryMail]
	}

	getActionableMails(): readonly Mail[] {
		return this.groupMailsByConversation() ? this.conversationViewModel.conversationMails() : [this.conversationViewModel.primaryMail]
	}

	async getResolvedMails(mails: readonly Mail[]): Promise<readonly IdTuple[]> {
		return this.groupMailsByConversation() ? this.mailModel.resolveConversationsForMails(mails) : mails.map((mail) => mail._id)
	}

	getResolvedActionableMails(): Promise<readonly IdTuple[]> {
		return this.getResolvedMails(this.getActionableMails())
	}

	getMailSet(): MailSet | null {
		return this.mailModel.getMailFolderForMail(this.conversationViewModel.primaryMail)
	}

	groupMailsByConversation(): boolean {
		return this.mailModel.canUseConversationView() && listByConversationInFolder(deviceConfig, this.getMailSet())
	}

	getMoveMode(_folder: MailSet): MoveMode {
		return this.groupMailsByConversation() ? MoveMode.Conversation : MoveMode.Mails
	}

	isPermanentDeleteAllowed(): boolean {
		const folder = this.getMailSet()
		return folder != null && isMailDeletable(this.conversationViewModel.primaryMail) && isPermanentDeleteAllowedForFolder(folder)
	}

	isExportingMailsAllowed(): boolean {
		return this.mailModel.isExportingMailsAllowed() && !ClientDetector.get().isMobileDevice()
	}

	/** The main window clears the mail that it still shows, here the window is closed once the mail is really gone. */
	clearStickyMail(): void {
		this.closeWhenGone = true
	}

	readonly entityUpdatesListener: EntityUpdatesListener = {
		id: "PopoutMailActionHost",
		priority: ListenerPriority.NORMAL,
		onEntityUpdatesReceived: async (updates) => {
			const mailId = this.conversationViewModel.primaryMail._id
			for (const update of updates) {
				if (!isUpdateForTypeRef(MailTypeRef, update) || update.instanceListId !== listIdPart(mailId) || update.instanceId !== elementIdPart(mailId)) {
					continue
				}
				if (update.operation === OperationType.DELETE) {
					this.onMailGone()
				} else if (update.operation === OperationType.UPDATE && this.closeWhenGone) {
					const mail = await mailLocator.entityClient.load(MailTypeRef, mailId).catch(ofClass(NotFoundError, () => null))
					const folderId = mail && this.mailModel.getMailFolderForMail(mail)?._id
					if (mail == null || !isSameId(folderId ?? null, this.initialFolderId)) this.onMailGone()
				}
			}
		},
	}
}
