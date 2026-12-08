import type { Mail, MailSet } from "@tutao/entities/tutanota"
import { MailSetKind } from "../../../../entities/tutanota/Utils"
import { assertNotNull, first, getFirstOrThrow, isEmpty, isNotEmpty, noOp, ofClass } from "../../../../platform-kit/utils"
import { isSameId } from "../../../../platform-kit/meta"
import type { PosRect } from "../../../../ui/utils/PosRect.js"
import { UserError } from "../../../common/api/main/UserError"
import { showUserError } from "../../../common/misc/ErrorHandlerImpl"
import { mailLocator } from "../../mailLocator.js"
import type { UndoModel } from "../../UndoModel.js"
import { type MailModel, MoveMode } from "../model/MailModel"
import { isMailMovable } from "../model/MailChecks.js"
import type { ConversationViewModel } from "./ConversationViewModel.js"
import {
	type LabelsPopupOpts,
	moveMails,
	promptAndDeleteMails,
	showLabelsPopup,
	type ShowMoveMailsDropdownOpts,
	showMoveMailsFromFolderDropdown,
} from "./MailGuiUtils.js"
import type { MailViewerViewModel } from "./MailViewerViewModel.js"
import { editDraft, type MailViewerMoreActions, startExport } from "./MailViewerUtils.js"
import type { MailViewerToolbarAttrs } from "./MailViewerToolbar.js"

/**
 * What {@link MailActions} needs to know about the place that shows the mails: which mails an action applies to and what to do when they are gone.
 * The mail list of the main window ({@link MailViewModel}) and the window of a popped out mail both implement it, so the viewer has the same actions in
 * both. A rework of the mail view only has to provide this again.
 */
export interface MailActionHost {
	readonly mailModel: MailModel
	/** the viewer that is displayed, null if nothing or multiple mails are selected */
	getConversationViewModel(): ConversationViewModel | null
	/** the mails that are selected */
	getSelectedMails(): readonly Mail[]
	/** the mails that are displayed in the viewer, or the selected ones if there is no viewer. Actions apply to them, see {@link getResolvedMails} */
	getActionableMails(): readonly Mail[]
	/** the mails that an action should finally be applied to, which might be the whole conversations */
	getResolvedMails(mails: readonly Mail[]): Promise<readonly IdTuple[]>
	getResolvedActionableMails(): Promise<readonly IdTuple[]>
	/** the folder or label the mails are shown in */
	getMailSet(): MailSet | null
	getMoveMode(folder: MailSet): MoveMode
	/** whether the mails are grouped by conversation, then reply/forward use the latest mail of the conversation */
	groupMailsByConversation(): boolean
	isPermanentDeleteAllowed(): boolean
	isExportingMailsAllowed(): boolean
	/** the mails were moved or deleted and so there is nothing to show anymore */
	clearStickyMail(): void
}

/**
 * The actions of the toolbar of the mail viewer and of the menus of the mails in it. Everything that shows the toolbar creates the actions here, so that
 * an action that is added or changed shows up everywhere.
 */
export class MailActions {
	constructor(
		private readonly host: MailActionHost,
		private readonly undoModel: UndoModel,
	) {}

	/** Attrs for {@link MailViewerActions} when a single mail, or a conversation, is shown. */
	getSingleMailViewerActionsAttrs(viewModel: ConversationViewModel, moreActions: Partial<MailViewerMoreActions> = {}): MailViewerToolbarAttrs {
		return {
			selectedMails: [viewModel.primaryMail],
			setUnreadStateAction: this.getSetUnreadStateAction(),
			isUnread: this.getUnreadState(),
			mailViewerActions: {
				deleteAction: this.getDeleteMailsAction(),
				trash: this.getTrashMailsAction(),
				move: this.getMoveMailsAction(),
				label: this.getLabelsAction(),
				markSpam: viewModel.primaryViewModel().getReportSpamAction(),
				markNotSpam: viewModel.primaryViewModel().getReportNotSpamAction(),
				edit: this.getEditDraftAction(viewModel),
				cancelScheduled: this.getUnscheduleMailAction(viewModel),
				reply: this.getReplyAction(viewModel, false),
				replyAll: this.getReplyAction(viewModel, true),
				forward: this.getForwardAction(viewModel),
			},
			mailViewerMoreActions: {
				...viewModel.primaryViewModel().getMailViewerMoreActions(),
				exportAction: this.getExportAction(),
				// note: Spam actions are explicitly empty here since they are in the mailViewerActions
				reportSpamAction: undefined,
				reportNotSpamAction: undefined,
				...moreActions,
			},
		}
	}

	/** Actions for one mail of the conversation shown in the viewer, see {@link ConversationViewerAttrs}. */
	getDeleteActionForMail(mailViewerModel: MailViewerViewModel): (() => unknown) | null {
		if (mailViewerModel.isDeletingMailAllowed()) {
			return () => {
				promptAndDeleteMails(mailViewerModel.mailModel, [mailViewerModel.mail._id], null, noOp)
				this.host.clearStickyMail()
			}
		} else {
			return null
		}
	}

	getTrashActionForMail(mailViewerModel: MailViewerViewModel): (() => unknown) | null {
		if (!mailViewerModel.isDeletingMailAllowed() && mailViewerModel.isMovableMail()) {
			return async () => {
				await this.moveMailsToTrash(assertNotNull(mailViewerModel.mail._ownerGroup), [mailViewerModel.mail._id])
			}
		} else {
			return null
		}
	}

	getMoreActionsForMail(mailViewerModel: MailViewerViewModel, moreActions: Partial<MailViewerMoreActions> = {}): MailViewerMoreActions {
		return {
			...mailViewerModel.getMailViewerMoreActions(),
			exportAction: this.getExportAction(),
			...moreActions,
		}
	}

	/** The mail that reply and forward are for: the latest one of the conversation if it is shown. */
	getReplyableViewModel(conversationViewModel: ConversationViewModel): MailViewerViewModel | undefined {
		return this.host.groupMailsByConversation() ? conversationViewModel.getLatestMail()?.viewModel : conversationViewModel.primaryViewModel()
	}

	getDeleteMailsAction(): (() => void) | null {
		if (this.host.isPermanentDeleteAllowed()) {
			return () => this.deleteSelectedMails()
		} else {
			return null
		}
	}

	async deleteSelectedMails() {
		const actionableMails = await this.host.getResolvedActionableMails()
		const currentFolder = assertNotNull(this.host.getMailSet())
		if (isNotEmpty(actionableMails)) {
			await promptAndDeleteMails(this.host.mailModel, actionableMails, currentFolder._id, noOp)
		}
	}

	getForwardAction(conversationViewModel: ConversationViewModel): (() => void) | null {
		const viewModel = this.getReplyableViewModel(conversationViewModel)

		if (viewModel != null && viewModel.canForward()) {
			return () => viewModel.forward().catch(ofClass(UserError, showUserError))
		} else {
			return null
		}
	}

	getReplyAction(conversationViewModel: ConversationViewModel, replyAll: boolean): (() => void) | null {
		const viewModel = this.getReplyableViewModel(conversationViewModel)
		if (viewModel == null) {
			return null
		}

		const canReply = replyAll ? viewModel.canReplyAll() : viewModel.canReply()
		if (canReply) {
			return () => viewModel.reply(replyAll)
		} else {
			return null
		}
	}

	getEditDraftAction(viewModel: ConversationViewModel): (() => void) | null {
		if (this.host.getSelectedMails().length === 1 && viewModel.primaryViewModel().isEditableDraft()) {
			return () => editDraft(viewModel.primaryViewModel())
		} else {
			return null
		}
	}

	getUnscheduleMailAction(viewModel: ConversationViewModel): (() => void) | null {
		if (this.host.getSelectedMails().length === 1 && viewModel.primaryViewModel().isScheduled()) {
			return () => this.host.mailModel.unscheduleMail(viewModel.primaryMail)
		} else {
			return null
		}
	}

	getTrashMailsAction(): (() => void) | null {
		const hasTrashableMails = this.host.getActionableMails().some((mail) => isMailMovable(mail, this.host.mailModel))
		return hasTrashableMails ? () => this.trashSelectedMails() : null
	}

	async trashSelectedMails() {
		const actionableMails = this.host.getActionableMails()
		const firstMail = first(actionableMails)
		if (firstMail == null || !actionableMails.some((mail) => isMailMovable(mail, this.host.mailModel))) {
			// No trashable mails
			return
		}
		const resolvedMails = await this.host.getResolvedActionableMails()
		await this.moveMailsToTrash(assertNotNull(firstMail._ownerGroup), resolvedMails)
	}

	async moveMailsToTrash(ownerGroupId: Id, resolvedMails: readonly IdTuple[]) {
		const folderSystem = this.host.mailModel.getFolderSystemByGroupId(ownerGroupId)
		const targetFolder = folderSystem?.getSystemFolderByType(MailSetKind.TRASH)

		if (targetFolder == null) {
			return
		}

		moveMails({
			mailboxModel: mailLocator.mailboxModel,
			mailModel: this.host.mailModel,
			targetFolder,
			mailIds: resolvedMails,
			moveMode: MoveMode.Mails, // when conversation grouping is enabled, move all conversation mails to trash.
			undoModel: this.undoModel,
			contactModel: mailLocator.contactModel,
		})

		this.host.clearStickyMail()
	}

	getMoveMailsAction(): ((origin: PosRect) => void) | null {
		const hasMovableMails = this.host.getActionableMails().some((mail) => isMailMovable(mail, this.host.mailModel))
		return hasMovableMails ? (origin) => this.moveFromFolder(origin) : null
	}

	moveFromFolder(origin: PosRect, opts?: ShowMoveMailsDropdownOpts) {
		/** actionableMails must be captured before {@link showMoveMailsFromFolderDropdown}is called.
		 * This is done to ensure that selected mails are captured before {@link ShowMoveMailsDropdownOpts#onSelected} is called,
		 * which can be {@link MailListModel#selectNone} in some cases.
		 */
		const actionableMails = this.host.getActionableMails()
		if (!actionableMails.some((mail) => isMailMovable(mail, this.host.mailModel))) {
			// No movable actionableMails
			return
		}

		this.moveMailsFromFolder(origin, () => this.host.getResolvedMails(actionableMails), opts)
	}

	moveMailsFromFolder(origin: PosRect, resolvedMails: () => Promise<readonly IdTuple[]>, opts?: ShowMoveMailsDropdownOpts) {
		const currentFolder = this.host.getMailSet()
		if (currentFolder == null) {
			return
		}

		const moveMode = this.host.getMoveMode(currentFolder)
		const optsWithClear: ShowMoveMailsDropdownOpts = {
			...opts,
			onSelected: () => {
				opts?.onSelected?.()
				this.host.clearStickyMail()
			},
		}
		showMoveMailsFromFolderDropdown(
			mailLocator.mailboxModel,
			this.host.mailModel,
			this.undoModel,
			origin,
			currentFolder,
			resolvedMails,
			moveMode,
			mailLocator.contactModel,
			optsWithClear,
		)
	}

	getLabelsAction(): ((dom: HTMLElement | null, opts?: LabelsPopupOpts) => void) | null {
		if (!this.host.mailModel.canAssignLabels()) {
			return null
		}

		const actionableMails = this.host.getActionableMails()
		return isNotEmpty(actionableMails)
			? (dom, opts) => {
					// when viewing a conversation we need to get the label state for all the mails in that conversation
					showLabelsPopup(this.host.mailModel, actionableMails, (mails: Mail[]) => this.host.getResolvedMails(mails), dom, opts)
				}
			: null
	}

	getUnreadState(): boolean | null {
		const mails = this.host.getSelectedMails()
		if (mails.length !== 1) {
			return null
		}
		return getFirstOrThrow(mails).unread
	}

	/**
	 * Set unread state action acts differently depending on conversation list grouping and target unread state
	 *
	 * 	When conversation list grouping is off, the action only acts on selected mails regardless of target
	 * 	unread state.
	 *
	 *  When conversation list grouping is on, marking as read act on selected conversations, but marking as
	 * 	unread only acts on selected primary mails.
	 */
	getSetUnreadStateAction(): ((unread: boolean) => void) | null {
		const actionableMails = this.host.getActionableMails()
		if (isEmpty(actionableMails)) {
			return null
		}

		return async (unread: boolean) => {
			let mailsToMark: readonly IdTuple[]
			if (unread) {
				const conversationViewModel = this.host.getConversationViewModel()
				mailsToMark = conversationViewModel
					? [conversationViewModel.primaryMail._id]
					: actionableMails.map((mail) => {
							return mail._id
						})
			} else {
				mailsToMark = await this.host.getResolvedMails(actionableMails)
			}

			for (const mail of actionableMails) {
				if (mailsToMark.some((id) => isSameId(id, mail._id))) {
					mail.unread = unread
				}
			}
			await this.host.mailModel.markMails(mailsToMark, unread)
		}
	}

	getExportAction(): (() => void) | null {
		const actionableMails = this.host.getActionableMails()
		if (!this.host.isExportingMailsAllowed() || isEmpty(actionableMails)) {
			return null
		}

		const resolvedMails = async () => await this.host.getResolvedMails(actionableMails)
		return () => startExport(resolvedMails)
	}
}
