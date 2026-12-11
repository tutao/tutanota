import { EntityClient } from "../../../../platform-kit/network/EntityClient"
import { MailboxDetail, MailboxModel } from "../../../common/mailFunctionality/MailboxModel.js"
import { ContactModel } from "../../../common/contactsFunctionality/ContactModel.js"
import { ConfigurationDatabase } from "../../../common/api/worker/facades/lazy/ConfigurationDatabase.js"
import stream from "mithril/stream"
import {
	addAll,
	assertNonNull,
	assertNotNull,
	contains,
	downcast,
	filterInt,
	first,
	isEmpty,
	isNotNull,
	lazyAsync,
	noOp,
	Nullable,
	ofClass,
	startsWith,
	utf8Uint8ArrayToString,
} from "@tutao/utils"
import { lang } from "../../../../ui/utils/LanguageViewModel"
import { LoginController } from "../../../common/api/main/LoginController"
import m from "mithril"
import { isOfflineError, LockedError, NotAuthorizedError, NotFoundError } from "@tutao/rest-client/error"
import {
	AttachmentDownloader,
	getLabelsWithParentLabelNamesPrepended,
	getReferencedAttachments,
	loadInlineImages,
	moveMails,
	moveMailsToSystemFolder,
	showDownloadProgressDialog,
	showLabelsPopup,
	showMoveMailsDropdown,
} from "./MailGuiUtils"
import { DownloadPostProcessing, FileController } from "../../../common/file/FileController"
import { exportMails } from "../export/Exporter.js"
import { IndexingNotSupportedError } from "../../../common/api/common/error/IndexingNotSupportedError"
import { FileOpenError } from "../../../common/api/common/error/FileOpenError"
import { Dialog } from "../../../../ui/base/Dialog"
import { checkApprovalStatus } from "../../../common/misc/LoginUtils"
import { formatDateTime } from "../../../../ui/utils/Formatter"
import { UserError } from "../../../common/api/main/UserError"
import { showUserError } from "../../../common/misc/ErrorHandlerImpl"
import { LoadingStateTracker } from "../../../common/offline/LoadingState"
import { InitAsResponseArgs } from "../../../common/mailFunctionality/SendMailModel.js"
import { EventController } from "../../../common/api/main/EventController.js"
import { WorkerFacade } from "../../../common/api/worker/facades/WorkerFacade.js"
import { ParsedIcalFileContent } from "../../../calendar-app/calendar/view/CalendarInvites.js"
import { MailFacade } from "../../../common/api/worker/facades/lazy/MailFacade.js"
import { CryptoFacade } from "../../../../platform-kit/base/base-crypto/CryptoFacade.js"
import { AttachmentType, getAttachmentType } from "../../../../ui/AttachmentBubble.js"
import type { ContactImporter } from "../../contacts/ContactImporter.js"
import { InlineImages, revokeInlineImages } from "../../../common/mailFunctionality/inlineImagesUtils.js"
import {
	getDefaultSender,
	getEnabledMailAddressesWithUser,
	getMailboxName,
	isTutaTeamMail,
	isUserMailbox,
} from "../../../common/mailFunctionality/SharedMailUtils.js"
import { getDisplayedSender, getMailBodyText, MailAddressAndName } from "../../../common/api/common/CommonMailUtils.js"
import { MailModel, MoveMode } from "../model/MailModel.js"
import {
	editDraft,
	getPrintMailAction,
	isNoReplyTeamAddress,
	isSystemNotification,
	loadMailDetails,
	MailViewerMoreActions,
	MailViewerToolbarActions,
	showReportPhishingMailDialog,
	unsubscribe,
} from "./MailViewerUtils.js"
import { getMailSetName, getPathToFolderString, loadMailHeaders } from "../model/MailUtils.js"
import { isDraft, isEditableDraft, isMailDeletable, isMailMovable, isMailScheduled } from "../model/MailChecks"
import type { SearchToken } from "../../../../ui/utils/QueryTokenUtils"
import { CalendarEventsRepository } from "../../../common/calendar/date/CalendarEventsRepository.js"
import { mailLocator } from "../../mailLocator.js"
import { UndoModel } from "../../UndoModel"
import { CommonSystemFacade } from "@tutao/native-bridge/generatedIpc/types"
import { TransferProgressDispatcher } from "../../../common/api/main/TransferProgressDispatcher"
import { locator } from "../../../common/api/main/CommonLocator"
import { CALENDAR_MIME_TYPE } from "../../../../platform-kit/utils/FileConstants"
import { SanitizedFragment } from "../../../../ui/utils/HtmlSanitizerInterface"
import { ArchiveDataType } from "../../../../entities/sys/Utils"
import {
	createMailAddress,
	EncryptedMailAddress,
	File,
	Mail,
	MailAddress,
	MailboxProperties,
	MailboxPropertiesTypeRef,
	MailDetails,
	MailTypeRef,
} from "@tutao/entities/tutanota"
import {
	ConversationType,
	ExternalImageRule,
	InboxRuleConditionType,
	MailMethod,
	MailPhishingStatus,
	MailReportType,
	MailSetKind,
	MailState,
	NewsletterBannerRule,
} from "../../../../entities/tutanota/Utils"
import { isPermanentDeleteAllowedMailSetKind } from "../MailUtils"
import { haveSameId, isSameId, OperationType } from "@tutao/meta"
import {
	CacheSyncStatus,
	EntityUpdateData,
	EntityUpdatesListener,
	isUpdateForTypeRef,
	ListenerPriority,
} from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { EncryptionAuthStatus, EnvProviderSingleton, FeatureType, MailAuthenticationStatus, ProgrammingError } from "@tutao/app-env"
import { OperationProgressTracker } from "../../../common/api/main/OperationProgressTracker"
import { SyncListener, SyncTracker } from "../../../common/api/main/SyncTracker"
import { PosRect } from "../../../../ui/utils/PosRect"
import { PluginDataFile } from "../../../../plugin-kit/sdk/AttachmentButtonExtensionPoint"
import { PluginManager } from "../../../../plugin-kit/plugin-manager/PluginManager"
import { InboxRuleModel } from "../model/InboxRuleModel"
import { ExpandedInboxRuleHandler } from "../model/ExpandedInboxRuleHandler"
import { urlEncodeHtmlTags } from "../../../../ui/utils/FormatUtils"
import { SETTINGS_PREFIX } from "../../../../ui/utils/RouteChange"
import { SpamFilterBehavior } from "../model/SpamClassificationHandler"
import { DriveModel } from "../../../drive-app/drive/model/DriveModel"

export const enum ContentBlockingStatus {
	Block = "0",
	Show = "1",
	AlwaysShow = "2",
	NoExternalContent = "3",
	AlwaysBlock = "4",
}

export type UnsubscribeAction = {
	type: UnsubscribeType
	requestUrl: string
}

export const enum UnsubscribeType {
	HTTP_POST_UNSUBSCRIBE = "HTTP_POST_UNSUBSCRIBE",
	HTTP_GET_UNSUBSCRIBE = "HTTP_GET_UNSUBSCRIBE",
	MAILTO_UNSUBSCRIBE = "MAILTO_UNSUBSCRIBE",
}

export const enum FailureBannerType {
	None,
	Phishing,
	MailAuthenticationHardFail,
	MailAuthenticationSoftFail,
	DeprecatedPublicKey,
}

export const LIST_UNSUBSCRIBE_POST_PAYLOAD = "List-Unsubscribe=One-Click"

export class MailViewerViewModel {
	private forceLightMode: boolean = false
	// always sanitized in this.sanitizeMailBody

	private sanitizeUrlifyTimeoutId: TimeoutID = null
	private sanitizeResult: SanitizedFragment | null = null
	private loadingAttachments: boolean = false
	private attachments: File[] = []

	private contentBlockingStatus: ContentBlockingStatus | null = null

	private errorOccurredWhileLoadingMailDetails: boolean = false
	private loadedInlineImages: InlineImages | null = null
	/** only loaded when showFolder is set to true */
	private folderMailboxText: string | null

	/** @see getRelevantRecipient */
	private relevantRecipient: MailAddress | null = null
	private warningDismissed: boolean = false

	private calendarEventAttachment: {
		contents: ParsedIcalFileContent
		recipient: string
	} | null = null

	private readonly loadingState = new LoadingStateTracker()

	private renderIsDelayed: boolean = true

	readonly loadCompleteNotification = stream<null>()

	private renderedMail: Mail | null = null
	private loading: Promise<void> | null = null

	private collapsed: boolean = true
	private newsletterBannerRule: NewsletterBannerRule | null = null
	private isAlreadyDeinit: boolean = false

	get mail(): Mail {
		return this._mail
	}

	private mailDetails: MailDetails | null = null
	private mailboxDetails: MailboxDetail | null = null
	private mailboxProperties: MailboxProperties | null = null

	constructor(
		private _mail: Mail,
		showFolder: boolean,
		readonly entityClient: EntityClient,
		public readonly mailboxModel: MailboxModel,
		public readonly mailModel: MailModel,
		public readonly commonSystemFacade: Nullable<CommonSystemFacade>,
		readonly contactModel: ContactModel,
		private readonly configFacade: ConfigurationDatabase,
		private readonly fileController: FileController,
		readonly attachmentDownloader: AttachmentDownloader,
		readonly logins: LoginController,
		private readonly eventController: EventController,
		private readonly workerFacade: WorkerFacade,
		private readonly mailFacade: MailFacade,
		private readonly cryptoFacade: CryptoFacade,
		private readonly contactImporter: lazyAsync<ContactImporter>,
		private readonly highlightedStrings: readonly SearchToken[],
		readonly eventsRepository: CalendarEventsRepository,
		private readonly undoModel: UndoModel,
		private readonly transferProgressDispatcher: TransferProgressDispatcher,
		private readonly operationProgressTracker: OperationProgressTracker,
		private readonly syncTracker: SyncTracker,
		public readonly pluginManager: PluginManager,
		readonly inboxRuleModel: InboxRuleModel,
		private readonly driveModel: DriveModel,
	) {
		this.folderMailboxText = null
		if (showFolder) {
			this.showFolder()
		}
		this.eventController.addEntityUpdatesListener(this.entityUpdatesListener)
		this.syncTracker.addSyncListener(this.syncListener)
	}

	private readonly entityUpdatesListener: EntityUpdatesListener = {
		id: "MailViewerViewModel",
		onEntityUpdatesReceived: async (events: EntityUpdateData[]) => {
			for (const update of events) {
				if (isUpdateForTypeRef(MailTypeRef, update)) {
					const { instanceListId, instanceId, operation } = update
					if (operation === OperationType.UPDATE && isSameId(this.mail._id, [assertNotNull(instanceListId), instanceId])) {
						try {
							const updatedMail = await this.entityClient.load(MailTypeRef, this.mail._id)
							this.updateMail({ mail: updatedMail })
						} catch (e) {
							if (e instanceof NotFoundError) {
								console.log(`could not find updated mail ${JSON.stringify([instanceListId, instanceId])}`)
							} else {
								throw e
							}
						}
					}
				} else if (isUpdateForTypeRef(MailboxPropertiesTypeRef, update)) {
					if (this.mailboxDetails?.mailboxGroupRoot) {
						this.mailboxProperties = await this.mailboxModel.getMailboxProperties(this.mailboxDetails?.mailboxGroupRoot)
					}
				}
			}
		},
		priority: ListenerPriority.HIGH,
	}

	private readonly syncListener: SyncListener = {
		id: "MailViewerViewModel",
		priority: ListenerPriority.NORMAL,
		targetStatus: CacheSyncStatus.OnlineSyncOngoing,
		onSyncStatusChange: async () => {
			const updatedMail = await this.entityClient.load(MailTypeRef, this.mail._id)
			this.updateMail({ mail: updatedMail })
		},
	}

	private async determineRelevantRecipient() {
		// The idea is that if there are multiple recipients, then we should display the one which belongs to one of our mailboxes and then fall back to any
		// other one
		const mailboxDetails = await this.mailModel.getMailboxDetailsForMail(this.mail)
		if (mailboxDetails == null) {
			return
		}
		const enabledMailAddresses = new Set(getEnabledMailAddressesWithUser(mailboxDetails, this.logins.getUserController().userGroupInfo))
		if (this.mailDetails == null) {
			// we could not load the mailDetails for some reason
			return
		}
		this.relevantRecipient =
			this.mailDetails.recipients.toRecipients.find((r) => enabledMailAddresses.has(r.address)) ??
			this.mailDetails.recipients.ccRecipients.find((r) => enabledMailAddresses.has(r.address)) ??
			this.mailDetails.recipients.bccRecipients.find((r) => enabledMailAddresses.has(r.address)) ??
			first(this.mailDetails.recipients.toRecipients) ??
			first(this.mailDetails.recipients.ccRecipients) ??
			first(this.mailDetails.recipients.bccRecipients)
		m.redraw()
	}

	private showFolder() {
		this.folderMailboxText = null
		const folder = this.mailModel.getMailFolderForMail(this.mail)

		if (folder) {
			this.mailModel.getMailboxDetailsForMail(this.mail).then(async (mailboxDetails) => {
				if (mailboxDetails == null) {
					return
				}
				const folders = await this.mailModel.getMailboxFoldersForId(mailboxDetails.mailbox.mailSets._id)
				const name = getPathToFolderString(folders, folder)
				this.folderMailboxText = `${getMailboxName(this.logins, mailboxDetails)} / ${name}`
				m.redraw()
			})
		}
	}
	areDriveActionsAvailable(): boolean {
		return this.driveModel.areDriveActionsAvailable()
	}

	deinit() {
		// currently, the conversation view disposes us twice if our mail is deleted because it's getting disposed itself
		// (from the list selecting a different element) and because it disposes the mailViewerViewModel that got updated
		// this silences the warning about leaking entity event listeners when the listener is removed twice.
		if (!this.isAlreadyDeinit) {
			this.isAlreadyDeinit = true

			this.eventController.removeEntityUpdatesListener(this.entityUpdatesListener)
			this.syncTracker.removeSyncListener(this.syncListener)

			if (this.sanitizeUrlifyTimeoutId) {
				clearTimeout(this.sanitizeUrlifyTimeoutId)
			}
			const inlineImages = this.getLoadedInlineImages()
			revokeInlineImages(inlineImages)
		}
	}

	async loadAll(
		delay: Promise<unknown>,
		{
			notify,
		}: {
			notify: boolean
		} = { notify: true },
	) {
		this.renderIsDelayed = true
		try {
			await this.loading
			try {
				this.loading = this.loadAndProcessAdditionalMailInfo(this.mail, delay)
					.then((inlineImageCids) => {
						this.determineRelevantRecipient()
						return inlineImageCids
					})
					.then((inlineImageCids) => this.loadAttachments(this.mail, inlineImageCids))
				await this.loadingState.trackPromise(this.loading)

				if (notify) this.loadCompleteNotification(null)
			} catch (e) {
				this.loading = null

				if (!isOfflineError(e)) {
					throw e
				}
			}

			m.redraw()
		} finally {
			this.renderIsDelayed = false
		}
	}

	isLoading(): boolean {
		return this.loadingState.isLoading()
	}

	isConnectionLost(): boolean {
		return this.loadingState.isConnectionLost()
	}

	getAttachments(): Array<File> {
		return this.attachments
	}

	getInlineCids(): Array<string> {
		return this.sanitizeResult?.inlineImageCids ?? []
	}

	getLoadedInlineImages(): InlineImages {
		return this.loadedInlineImages ?? new Map()
	}

	setForceLightMode(forceLightMode: boolean) {
		this.forceLightMode = forceLightMode
	}

	getForceLightMode(): boolean {
		return this.forceLightMode
	}

	isDraftMail(): boolean {
		return isDraft(this.mail)
	}

	isScheduled(): boolean {
		return isMailScheduled(this.mail)
	}

	async unscheduleMail(): Promise<void> {
		await this.mailModel.unscheduleMail(this.mail)
	}

	isEditableDraft() {
		return isEditableDraft(this.mail)
	}

	isMovableMail() {
		return isMailMovable(this.mail, this.mailModel)
	}

	isDeletingMailAllowed() {
		const folderType = this.getFolderInfo()?.folderType
		return folderType != null && isPermanentDeleteAllowedMailSetKind(folderType) && isMailDeletable(this.mail)
	}

	isReceivedMail() {
		return this.mail.state === MailState.RECEIVED
	}

	isLoadingAttachments(): boolean {
		return this.loadingAttachments
	}

	getFolderMailboxText(): string | null {
		return this.folderMailboxText
	}

	getFolderInfo(): { folderType: MailSetKind; name: string } | null {
		const folder = this.mailModel.getMailFolderForMail(this.mail)
		if (!folder) return null
		return { folderType: folder.folderType as MailSetKind, name: getMailSetName(folder) }
	}

	getSubject(): string {
		return this.mail.subject
	}

	isConfidential(): boolean {
		return this.mail.confidential
	}

	private isMailSuspicious(): boolean {
		return this.mail.phishingStatus === MailPhishingStatus.SUSPICIOUS
	}

	private isHardMailAuthenticationFailure(): boolean {
		return (
			this.mailDetails != null &&
			!this.checkMailAuthenticationStatus(MailAuthenticationStatus.AUTHENTICATED) &&
			!this.checkMailAuthenticationStatus(MailAuthenticationStatus.SOFT_FAIL)
		)
	}

	mustRenderFailureBanner(): FailureBannerType {
		if (this.isMailSuspicious()) {
			return FailureBannerType.Phishing
		} else if (!this.isWarningDismissed()) {
			if (this.isHardMailAuthenticationFailure()) {
				return FailureBannerType.MailAuthenticationHardFail
			} else {
				if (this.mail.encryptionAuthStatus === EncryptionAuthStatus.RSA_DESPITE_TUTACRYPT) {
					return FailureBannerType.DeprecatedPublicKey
				} else if (this.checkMailAuthenticationStatus(MailAuthenticationStatus.SOFT_FAIL)) {
					return FailureBannerType.MailAuthenticationSoftFail
				}
			}
		}
		return FailureBannerType.None
	}

	getMailId(): IdTuple {
		return this.mail._id
	}

	getSanitizedMailBody(): DocumentFragment | null {
		return this.sanitizeResult?.fragment ?? null
	}

	getMailBody(): string {
		if (this.mailDetails) {
			return getMailBodyText(this.mailDetails.body)
		} else {
			return ""
		}
	}

	getDate(): Date {
		return this.mail.receivedDate
	}

	getToRecipients(): Array<MailAddress> {
		if (this.mailDetails === null) {
			return []
		}
		return this.mailDetails.recipients.toRecipients
	}

	getCcRecipients(): Array<MailAddress> {
		if (this.mailDetails === null) {
			return []
		}
		return this.mailDetails.recipients.ccRecipients
	}

	getBccRecipients(): Array<MailAddress> {
		if (this.mailDetails === null) {
			return []
		}
		return this.mailDetails.recipients.bccRecipients
	}

	/** Get the recipient which is relevant the most for the current mailboxes. */
	getRelevantRecipient(): MailAddress | null {
		return this.relevantRecipient
	}

	getNumberOfRecipients(): number {
		return filterInt(this.mail.recipientCount)
	}

	getReplyTos(): Array<EncryptedMailAddress> {
		if (this.mailDetails === null) {
			return []
		}
		return this.mailDetails.replyTos
	}

	getSender(): MailAddress {
		return this.mail.sender
	}

	/**
	 * Can be {@code null} if sender should not be displayed e.g. for system notifications.
	 */
	getDisplayedSender(): MailAddressAndName | null {
		if (isSystemNotification(this.mail)) {
			return null
		} else {
			return getDisplayedSender(this.mail)
		}
	}

	getPhishingStatus(): MailPhishingStatus {
		return this.mail.phishingStatus as MailPhishingStatus
	}

	setPhishingStatus(status: MailPhishingStatus) {
		this.mail.phishingStatus = status
	}

	checkMailAuthenticationStatus(status: MailAuthenticationStatus): boolean {
		if (this.mailDetails != null) {
			return this.mailDetails.authStatus === status
		} else {
			// mailDetails not loaded yet
			return false
		}
	}

	canCreateSpamRule(): boolean {
		return this.logins.isGlobalAdminUserLoggedIn() && !this.logins.isEnabled(FeatureType.InternalCommunication)
	}

	didErrorsOccur(): boolean {
		return this.errorOccurredWhileLoadingMailDetails || typeof this.mail._errors !== "undefined"
	}

	isTutanotaTeamMail(): boolean {
		return isTutaTeamMail(this.mail)
	}

	isShowingExternalContent(): boolean {
		return this.contentBlockingStatus === ContentBlockingStatus.Show || this.contentBlockingStatus === ContentBlockingStatus.AlwaysShow
	}

	isBlockingExternalImages(): boolean {
		return this.contentBlockingStatus === ContentBlockingStatus.Block || this.contentBlockingStatus === ContentBlockingStatus.AlwaysBlock
	}

	getDifferentEnvelopeSender(): string | null {
		return this.mail.differentEnvelopeSender
	}

	getCalendarEventAttachment(): MailViewerViewModel["calendarEventAttachment"] {
		return this.calendarEventAttachment
	}

	getContentBlockingStatus(): ContentBlockingStatus | null {
		return this.contentBlockingStatus
	}

	getNewsletterBannerRule(): NewsletterBannerRule | null {
		return this.newsletterBannerRule
	}

	private isWarningDismissed() {
		return this.warningDismissed
	}

	setWarningDismissed(dismissed: boolean) {
		this.warningDismissed = dismissed
	}

	async setContentBlockingStatus(status: ContentBlockingStatus): Promise<void> {
		// We can only be set to NoExternalContent when initially loading the mailbody (_loadMailBody)
		// so we ignore it here, and don't do anything if we were already set to NoExternalContent
		if (
			status === ContentBlockingStatus.NoExternalContent ||
			this.contentBlockingStatus === ContentBlockingStatus.NoExternalContent ||
			this.contentBlockingStatus === status
		) {
			return
		}

		if (status === ContentBlockingStatus.AlwaysShow) {
			this.configFacade.addExternalImageRule(this.getSender().address, ExternalImageRule.Allow).catch(ofClass(IndexingNotSupportedError, noOp))
		} else if (status === ContentBlockingStatus.AlwaysBlock) {
			this.configFacade.addExternalImageRule(this.getSender().address, ExternalImageRule.Block).catch(ofClass(IndexingNotSupportedError, noOp))
		} else {
			// we are going from allow or block to something else it means we're resetting to the default rule for the given sender
			this.configFacade.addExternalImageRule(this.getSender().address, ExternalImageRule.None).catch(ofClass(IndexingNotSupportedError, noOp))
		}

		// We don't check mail authentication status here because the user has manually called this
		this.sanitizeResult = await this.sanitizeMailBody(this.mail, status === ContentBlockingStatus.Block || status === ContentBlockingStatus.AlwaysBlock)
		//follow-up actions resulting from a changed blocking status must start after sanitization finished
		this.contentBlockingStatus = status
	}

	async setNewsletterBannerRuleConfig(rule: NewsletterBannerRule): Promise<void> {
		await this.configFacade.addNewsletterBannerRule(this.getSender().address, rule).catch(ofClass(IndexingNotSupportedError, noOp))
	}

	async updateNewsletterBannerRule(): Promise<void> {
		this.newsletterBannerRule = await this.configFacade.getNewsletterBannerRule(this.mail.sender.address)
	}

	async updateMailPhishingStatus(newStatus: MailPhishingStatus): Promise<void> {
		const oldStatus = this.getPhishingStatus()

		if (oldStatus === newStatus) {
			return
		}

		this.setPhishingStatus(newStatus)

		await this.entityClient.update(this.mail).catch(() => this.setPhishingStatus(oldStatus))
	}

	async markAsPhishing(): Promise<void> {
		await this.updateMailPhishingStatus(MailPhishingStatus.SUSPICIOUS)
	}

	async markAsNotPhishing(): Promise<void> {
		await this.updateMailPhishingStatus(MailPhishingStatus.WHITELISTED)
	}

	async reportSpamForMail(reportType: MailReportType): Promise<void> {
		try {
			const currentFolder = this.mailModel.getMailFolderForMail(this.mail)
			if (currentFolder) {
				if (reportType === MailReportType.PHISHING) {
					// When reported as phishing mail is moved to spam, this move can't be undone
					await this.markAsPhishing()
					await this.mailModel.simpleMoveMails([this.mail._id], MailSetKind.SPAM)
					await this.mailModel.reportMails(MailReportType.PHISHING, [this.mail])
				} else {
					await moveMailsToSystemFolder({
						mailboxModel: locator.mailboxModel,
						mailModel: this.mailModel,
						mailIds: [this.mail._id],
						targetFolderType: MailSetKind.SPAM,
						currentFolder,
						moveMode: MoveMode.Mails,
						undoModel: this.undoModel,
						contactModel: mailLocator.contactModel,
					})
				}
			}
		} catch (e) {
			if (e instanceof NotFoundError) {
				console.log("mail already moved")
			} else {
				throw e
			}
		}
	}

	async reportNotSpamForMail() {
		if (this.inboxRuleModel.isUsingLegacyInboxRules()) {
			const hasMailMoved = await this.reapplyLegacyInboxRuleForMail()
			if (!hasMailMoved) {
				const mailFolderForMail = this.mailModel.getMailFolderForMail(this.mail)
				if (!mailFolderForMail) {
					return
				}

				await moveMailsToSystemFolder({
					mailboxModel: this.mailboxModel,
					mailModel: this.mailModel,
					currentFolder: mailFolderForMail,
					mailIds: [this.mail._id],
					targetFolderType: MailSetKind.INBOX,
					moveMode: MoveMode.Mails,
					undoModel: this.undoModel,
					contactModel: mailLocator.contactModel,
				})
			}
		} else {
			const mailFolderForMail = this.mailModel.getMailFolderForMail(this.mail)
			if (!mailFolderForMail) {
				return
			}

			await moveMailsToSystemFolder({
				mailboxModel: this.mailboxModel,
				mailModel: this.mailModel,
				currentFolder: mailFolderForMail,
				mailIds: [this.mail._id],
				targetFolderType: MailSetKind.INBOX,
				moveMode: MoveMode.Mails,
				undoModel: this.undoModel,
				contactModel: mailLocator.contactModel,
			})

			await this.reapplyInboxRuleForMail()
		}
	}

	async reapplyLegacyInboxRuleForMail() {
		const mail = this.mail
		if (!mail._ownerGroup) {
			return false
		}
		const mailboxDetail = await this.mailboxModel.getMailboxDetailsForMailGroup(mail._ownerGroup)

		const inboxRuleHandler = await mailLocator.processInboxHandler()
		const currentFolder = this.mailModel.getMailFolderForMail(mail)
		if (!currentFolder) {
			return false
		}
		const targetFolder = await inboxRuleHandler.getInboxRuleMoveTarget(mail, currentFolder, mailboxDetail)

		if (isSameId(currentFolder._id, targetFolder._id)) {
			return false
		}

		await moveMails({
			targetFolder,
			mailboxModel: locator.mailboxModel,
			mailModel: mailLocator.mailModel,
			mailIds: [mail._id],
			moveMode: MoveMode.Mails,
			undoModel: this.undoModel,
			contactModel: mailLocator.contactModel,
		})

		return true
	}

	async reapplyInboxRuleForMail() {
		const mail = this.mail
		if (!mail._ownerGroup) {
			return false
		}
		const mailboxDetail = await this.mailboxModel.getMailboxDetailsForMailGroup(mail._ownerGroup)

		if ((await mailLocator.inboxRuleModel()).isUsingLegacyInboxRules()) {
			return this.reapplyLegacyInboxRuleForMail()
		} else {
			const inboxRuleHandler = (await mailLocator.inboxRuleHandler()) as ExpandedInboxRuleHandler
			await inboxRuleHandler.applyRulesToGivenMails([mail], mailboxDetail)
		}
	}

	canExport(): boolean {
		return !this.isAnnouncement() && !this.logins.isEnabled(FeatureType.DisableMailExport)
	}

	canPrint(): boolean {
		return !this.logins.isEnabled(FeatureType.DisableMailExport)
	}

	canReportSpam(): boolean {
		return this.logins.isInternalUserLoggedIn() && !this.isDraftMail() && this.getFolderInfo()?.folderType !== MailSetKind.SPAM
	}

	canReportPhishing(): boolean {
		return (
			this.logins.isInternalUserLoggedIn() && !this.isDraftMail() && this.getPhishingStatus() === MailPhishingStatus.UNKNOWN && !this.isTutanotaTeamMail()
		)
	}

	canReportNotSpam(): boolean {
		return this.logins.isInternalUserLoggedIn() && this.getFolderInfo()?.folderType === MailSetKind.SPAM
	}

	canReapplyInboxRules(): boolean {
		return (
			this.logins.isInternalUserLoggedIn() &&
			isNotNull(this.mailboxDetails) &&
			this.supportsInboxRules(this.mailboxDetails) &&
			this.getFolderInfo()?.folderType === MailSetKind.INBOX
		)
	}

	canCreateInboxRule(): boolean {
		return this.logins.isInternalUserLoggedIn() && isNotNull(this.mailboxDetails) && this.supportsInboxRules(this.mailboxDetails)
	}

	private supportsInboxRules(mailboxDetails: MailboxDetail): boolean {
		// inbox rules for shared mailboxes are supported for non-legacy inbox rules
		return !this.inboxRuleModel.isUsingLegacyInboxRules() || isUserMailbox(mailboxDetails)
	}

	canShowHeaders(): boolean {
		return this.logins.isInternalUserLoggedIn()
	}

	canPersistBlockingStatus(): boolean {
		return EnvProviderSingleton.envProvider.isOfflineStorageAvailable() || this.mailModel.indexingSupported
	}

	async exportMail(): Promise<void> {
		await exportMails([this.mail], this.mailFacade, this.entityClient, this.fileController, this.cryptoFacade)
	}

	async getHeaders(): Promise<string | null> {
		// make sure that the mailDetails are loaded
		const mailDetails = await loadMailDetails(this.mailFacade, this.mail)
		return loadMailHeaders(mailDetails)
	}

	isUnread(): boolean {
		return this.mail.unread
	}

	async setUnread(unread: boolean) {
		if (this.mail.unread !== unread) {
			this.mail.unread = unread

			await this.entityClient
				.update(this.mail)
				.catch(ofClass(LockedError, () => console.log("could not update mail read state: ", lang.get("operationStillActive_msg"))))
				.catch(ofClass(NotFoundError, noOp))
		}
	}

	isAnnouncement(): boolean {
		const replyTos = this.mailDetails?.replyTos
		return (
			isSystemNotification(this.mail) &&
			// hide the actions until mailDetails are loaded rather than showing them quickly and then hiding them
			(replyTos == null || replyTos?.length === 0 || (replyTos?.length === 1 && isNoReplyTeamAddress(replyTos[0].address)))
		)
	}

	isListUnsubscribe(): boolean {
		return this.mail.listUnsubscribe
	}

	hasListUnsubscribeHeader(): boolean {
		if (this.mailDetails == null) {
			return false
		}
		const mailHeaders = loadMailHeaders(this.mailDetails)
		if (mailHeaders == null) {
			return false
		}
		const listUnsubscribeHeaders = mailHeaders
			.replaceAll(/\r\n/g, "\n") // replace all CR LF with LF
			.replaceAll(/\n[ \t]/g, "") // join multiline headers to a single line
			.split("\n") // split headers
			.filter((headerLine) => headerLine.toLowerCase().startsWith("list-unsubscribe:"))
		return !isEmpty(listUnsubscribeHeaders)
	}

	isImportedMail(): boolean {
		return this.mailModel.getImportedMailSets().some((mailSet) => this._mail.sets.find((mailSetId) => isSameId(mailSetId, mailSet._id)))
	}

	private decodeMimeHeader(value: string): string {
		return value.replace(/=\?([^?]+)\?([QB])\?([^?]+)\?=/gi, (_, _charset, encoding, encodedText) => {
			if (encoding.toUpperCase() === "Q") {
				return encodedText.replace(/_/g, " ").replace(/=([A-Fa-f0-9]{2})/g, (_: string, hex: string) => String.fromCharCode(parseInt(hex, 16)))
			} else if (encoding.toUpperCase() === "B") {
				try {
					return Buffer.from(encodedText, "base64").toString("utf-8")
				} catch {
					return encodedText
				}
			}
			return encodedText
		})
	}

	async determineUnsubscribeOrder(): Promise<Array<UnsubscribeAction>> {
		const mailHeaders = await this.getHeaders()
		const unsubscribeActions: Array<UnsubscribeAction> = []
		if (!mailHeaders) {
			return unsubscribeActions
		}

		const normalizedHeaders = mailHeaders
			.replaceAll(/\r\n/g, "\n")
			.replaceAll(/\n[ \t]/g, "")
			.split("\n")
			.map((h) => this.decodeMimeHeader(h.trim()))

		const listUnsubscribeHeaders = normalizedHeaders.filter((headerLine) => headerLine.toLowerCase().startsWith("list-unsubscribe:"))

		if (isEmpty(listUnsubscribeHeaders)) {
			return unsubscribeActions
		}

		const unsubPostHeader = normalizedHeaders.find((h) => h.toLowerCase().startsWith("list-unsubscribe-post"))

		const [_, ...value] = listUnsubscribeHeaders[0].split(":")
		const headerValue = value.join(":")
		const links = headerValue.split(/,(?![^<>]*>)/)

		for (const link of links) {
			const trimmedLink = link.trim()
			if (trimmedLink.startsWith("<http") && trimmedLink.endsWith(">")) {
				unsubscribeActions.push({
					type: unsubPostHeader != null ? UnsubscribeType.HTTP_POST_UNSUBSCRIBE : UnsubscribeType.HTTP_GET_UNSUBSCRIBE,
					requestUrl: trimmedLink.slice(1, -1),
				})
			} else if (trimmedLink.startsWith("<mailto:") && trimmedLink.endsWith(">")) {
				unsubscribeActions.push({
					type: UnsubscribeType.MAILTO_UNSUBSCRIBE,
					requestUrl: trimmedLink.slice(1, -1),
				})
			}
		}

		// http links have priority over mailto links
		const sortedActions: UnsubscribeAction[] = []

		const httpAction = unsubscribeActions.find(
			(action) => action.type === UnsubscribeType.HTTP_POST_UNSUBSCRIBE || action.type === UnsubscribeType.HTTP_GET_UNSUBSCRIBE,
		)
		if (httpAction) {
			sortedActions.push(httpAction)
		}

		const mailToAction = unsubscribeActions.find((action) => action.type === UnsubscribeType.MAILTO_UNSUBSCRIBE)
		if (mailToAction) {
			sortedActions.push(mailToAction)
		}

		return sortedActions
	}

	async unsubscribePost(unsubscribeAction: UnsubscribeAction): Promise<boolean> {
		if (!this.isListUnsubscribe()) {
			return false
		}

		if (unsubscribeAction.type !== UnsubscribeType.HTTP_POST_UNSUBSCRIBE) {
			return false
		}

		const unsubscribePostUrl = assertNotNull(unsubscribeAction.requestUrl)
		if (EnvProviderSingleton.envProvider.isBrowser()) {
			// In case we are on the webApp we can not execute the POST request directly
			// from the client. However, the user is informed that the list unsubscribe url will
			// be sent to our server in this case.
			await this.mailModel.serverUnsubscribe(this.mail, unsubscribePostUrl)
			return true
		} else {
			const isPostRequestSuccessful = await assertNotNull(this.commonSystemFacade).executePostRequest(unsubscribePostUrl, LIST_UNSUBSCRIBE_POST_PAYLOAD)
			if (isPostRequestSuccessful) {
				this.mail.listUnsubscribe = false
				await this.entityClient.update(this.mail)
			}
			return isPostRequestSuccessful
		}
	}

	getHighlightedStrings(): readonly SearchToken[] {
		return this.highlightedStrings
	}

	getMailboxDetails(): Promise<MailboxDetail | null> {
		return this.mailModel.getMailboxDetailsForMail(this.mail)
	}

	/** @return list of inline referenced cid */
	private async loadAndProcessAdditionalMailInfo(mail: Mail, delayBodyRenderingUntil: Promise<unknown>): Promise<string[]> {
		// If the mail is a non-draft and we have loaded it before, we don't need to reload it because it cannot have been edited, so we return early
		// drafts however can be edited, and we want to receive the changes, so for drafts we will always reload
		let isDraftMail = isDraft(mail)
		// in case we got errors earlier we also want to retry, e.g. to fix temporary decryption failures (when the sender key cannot be fetched)
		if (!this.didErrorsOccur() && this.renderedMail != null && haveSameId(mail, this.renderedMail) && !isDraftMail && this.sanitizeResult != null) {
			return this.sanitizeResult.inlineImageCids
		}

		try {
			this.mailDetails = await loadMailDetails(this.mailFacade, this.mail)
			this.mailboxDetails = await this.getMailboxDetails()
			if (this.mailboxDetails?.mailboxGroupRoot) {
				this.mailboxProperties = await this.mailboxModel.getMailboxProperties(this.mailboxDetails?.mailboxGroupRoot)
			}
			this.errorOccurredWhileLoadingMailDetails = typeof downcast(this.mailDetails)._errors !== "undefined"
		} catch (e) {
			if (e instanceof NotFoundError) {
				console.log("could load mail body as it has been moved/deleted already", e)
				this.errorOccurredWhileLoadingMailDetails = true
				return []
			}

			if (e instanceof NotAuthorizedError) {
				console.log("could load mail body as the permission is missing", e)
				this.errorOccurredWhileLoadingMailDetails = true
				return []
			}

			throw e
		}

		const externalImageRule = await this.configFacade.getExternalImageRule(mail.sender.address).catch((e) => {
			console.log("Error getting external image rule:", e)
			return ExternalImageRule.None
		})
		const isAllowedAndAuthenticatedExternalSender =
			externalImageRule === ExternalImageRule.Allow && this.checkMailAuthenticationStatus(MailAuthenticationStatus.AUTHENTICATED)
		// We should not try to sanitize body while we still animate because it's a heavy operation.
		await delayBodyRenderingUntil
		this.renderIsDelayed = false

		this.sanitizeResult = await this.sanitizeMailBody(mail, !isAllowedAndAuthenticatedExternalSender)

		if (!isDraftMail) {
			this.checkMailForPhishing(mail, this.sanitizeResult.links)
		}

		await this.updateNewsletterBannerRule()

		this.contentBlockingStatus =
			externalImageRule === ExternalImageRule.Block
				? ContentBlockingStatus.AlwaysBlock
				: isAllowedAndAuthenticatedExternalSender
					? ContentBlockingStatus.AlwaysShow
					: this.sanitizeResult.blockedExternalContent > 0
						? ContentBlockingStatus.Block
						: ContentBlockingStatus.NoExternalContent
		m.redraw()
		this.renderedMail = this.mail
		return this.sanitizeResult.inlineImageCids
	}

	private async loadAttachments(mail: Mail, inlineCids: string[]): Promise<void> {
		if (mail.attachments.length === 0) {
			this.loadingAttachments = false
			//Setting attachments to empty when we remove the last attachment from the list
			this.attachments = []
			m.redraw()
		} else {
			this.loadingAttachments = true

			try {
				const files = await this.cryptoFacade.enforceSessionKeyUpdateIfNeeded(this._mail, await this.mailFacade.loadAttachments(mail))
				this.handleCalendarFile(files, mail)

				this.attachments = files
				this.loadingAttachments = false
				m.redraw()

				// We can load any other part again because they are cached but inline images are fileData e.g. binary blobs so we don't cache them like
				// entities. So instead we check here whether we need to load them.
				if (this.loadedInlineImages == null) {
					this.loadedInlineImages = await loadInlineImages(this.fileController, files, inlineCids)
				}
				m.redraw()
			} catch (e) {
				if (e instanceof NotFoundError) {
					console.log("could load attachments as they have been moved/deleted already", e)
				} else {
					throw e
				}
			}
		}
	}

	private checkMailForPhishing(mail: Mail, links: Array<HTMLElement>) {
		if (mail.phishingStatus === MailPhishingStatus.UNKNOWN) {
			const linkObjects = links.map((link) => {
				return {
					href: link.getAttribute("href") || "",
					innerHTML: link.innerHTML,
				}
			})

			this.mailModel.checkMailForPhishing(mail, linkObjects).then((isSuspicious) => {
				if (isSuspicious) {
					mail.phishingStatus = MailPhishingStatus.SUSPICIOUS

					this.entityClient
						.update(mail)
						.catch(ofClass(LockedError, (_) => console.log("could not update mail phishing status as mail is locked")))
						.catch(ofClass(NotFoundError, (_) => console.log("mail already moved")))

					m.redraw()
				}
			})
		}
	}

	/**
	 * Check if the list of files contain an iCal file which we can then load and display details for. A calendar notification
	 * should contain only one iCal attachment, so we only process the first matching one.
	 *
	 * (this is not true for ie google calendar, they send the invite twice in each mail, but it's always the same file twice)
	 */
	private handleCalendarFile(files: Array<File>, mail: Mail): void {
		const calendarFile = files.find((a) => a.mimeType && a.mimeType.startsWith(CALENDAR_MIME_TYPE))

		if (calendarFile && (mail.method === MailMethod.ICAL_REQUEST || mail.method === MailMethod.ICAL_REPLY) && mail.state === MailState.RECEIVED) {
			Promise.all([
				import("../../../calendar-app/calendar/view/CalendarInvites.js").then(({ getEventsFromFile }) => getEventsFromFile(calendarFile)),
				this.getSenderOfResponseMail(),
			]).then(([contents, recipient]) => {
				this.calendarEventAttachment =
					contents != null
						? {
								contents,
								recipient,
							}
						: null
				m.redraw()
			})
		}
	}

	private getSenderOfResponseMail(): Promise<string> {
		return this.mailModel.getMailboxDetailsForMail(this.mail).then(async (mailboxDetails) => {
			assertNonNull(mailboxDetails, "Mail list does not exist anymore")
			const myMailAddresses = getEnabledMailAddressesWithUser(mailboxDetails, this.logins.getUserController().userGroupInfo)
			const addressesInMail: MailAddress[] = []
			const mailDetails = await loadMailDetails(this.mailFacade, this.mail)
			addressesInMail.push(...mailDetails.recipients.toRecipients)
			addressesInMail.push(...mailDetails.recipients.ccRecipients)
			addressesInMail.push(...mailDetails.recipients.bccRecipients)

			const mailAddressAndName = this.getDisplayedSender()
			if (mailAddressAndName) {
				addressesInMail.push(
					createMailAddress({
						name: mailAddressAndName.name,
						address: mailAddressAndName.address,
						contact: null,
					}),
				)
			}
			const foundAddress = addressesInMail.find((address) => contains(myMailAddresses, address.address.toLowerCase()))
			if (foundAddress) {
				return foundAddress.address.toLowerCase()
			} else {
				return getDefaultSender(this.logins, mailboxDetails)
			}
		})
	}

	/** @throws UserError */
	async forward(): Promise<void> {
		const sendAllowed = await checkApprovalStatus(this.logins, false)
		if (sendAllowed) {
			const args = await this.createResponseMailArgsForForwarding([], [], true)
			const [mailboxDetails, { newMailEditorAsResponse }] = await Promise.all([this.getMailboxDetails(), import("../editor/MailEditor")])
			if (mailboxDetails == null) {
				return
			}

			const isReloadNeeded = !this.sanitizeResult || this.mail.attachments.length !== this.attachments.length
			if (isReloadNeeded) {
				// Call this again to make sure everything is loaded, including inline images because this can be called earlier than all the parts are loaded.
				await this.loadAll(Promise.resolve(), { notify: true })
			}
			const editor = await newMailEditorAsResponse(
				args,
				this.isBlockingExternalImages(),
				this.getLoadedInlineImages(),
				this.attachmentDownloader,
				mailboxDetails,
			)
			editor?.show()
		}
	}

	private async createResponseMailArgsForForwarding(
		recipients: MailAddress[],
		replyTos: EncryptedMailAddress[],
		addSignature: boolean,
	): Promise<InitAsResponseArgs> {
		let infoLine = lang.get("date_label") + ": " + formatDateTime(this.mail.receivedDate) + "<br>"
		const senderAddress = this.getDisplayedSender()?.address
		if (senderAddress) {
			infoLine += lang.get("from_label") + ": " + senderAddress + "<br>"
		}

		if (this.getToRecipients().length > 0) {
			infoLine +=
				lang.get("to_label") +
				": " +
				this.getToRecipients()
					.map((recipient) => recipient.address)
					.join(", ")
			infoLine += "<br>"
		}

		if (this.getCcRecipients().length > 0) {
			infoLine +=
				lang.get("cc_label") +
				": " +
				this.getCcRecipients()
					.map((recipient) => recipient.address)
					.join(", ")
			infoLine += "<br>"
		}

		const mailSubject = this.getSubject() || ""
		infoLine += lang.get("subject_label") + ": " + urlEncodeHtmlTags(mailSubject)
		const { prependEmailSignature, loadCustomEmailSignatures, EmailSignatureContext, markQuoteInfoLine } = await import("../signature/Signature")
		const body = markQuoteInfoLine(infoLine) + '<br><blockquote class="tutanota_quote">' + this.getMailBody() + "</blockquote>"
		const customEmailSignatures = await loadCustomEmailSignatures(this.entityClient, this.logins.getUserController())
		const senderMailAddress = await this.getSenderOfResponseMail()
		return {
			previousMail: this.mail,
			conversationType: ConversationType.FORWARD,
			senderMailAddress,
			recipients,
			attachments: this.attachments.slice(),
			subject: "FWD: " + mailSubject,
			bodyText: addSignature ? prependEmailSignature(body, this.logins, customEmailSignatures, EmailSignatureContext.ReplyOrForward) : body,
			replyTos,
		}
	}

	async reply(replyAll: boolean): Promise<void> {
		if (this.isAnnouncement()) {
			return
		}

		const sendAllowed = await checkApprovalStatus(this.logins, false)

		if (sendAllowed) {
			const mailboxDetails = await this.mailModel.getMailboxDetailsForMail(this.mail)
			if (mailboxDetails == null) {
				return
			}

			// We already know it is not an announcement email and we want to get the sender even if it
			// is hidden. It will be replaced with replyTo() anyway
			const mailAddressAndName = getDisplayedSender(this.mail)
			const sender = createMailAddress({
				name: mailAddressAndName.name,
				address: mailAddressAndName.address,
				contact: null,
			})
			const prefix = "Re: "
			const mailSubject = this.getSubject()
			const subject = mailSubject ? (startsWith(mailSubject.toUpperCase(), prefix.toUpperCase()) ? mailSubject : prefix + mailSubject) : ""
			const infoLine = formatDateTime(this.getDate()) + " " + lang.get("by_label") + " " + sender.address + ":"
			const { markQuoteInfoLine } = await import("../signature/Signature.js")
			const body = markQuoteInfoLine(infoLine) + '<blockquote class="tutanota_quote">' + this.getMailBody() + "</blockquote>"
			const toRecipients: MailAddress[] = []
			const ccRecipients: MailAddress[] = []
			const bccRecipients: MailAddress[] = []

			if (!this.logins.getUserController().isInternalUser() && this.isReceivedMail()) {
				toRecipients.push(sender)
			} else if (this.isReceivedMail()) {
				if (this.getReplyTos().some((address) => !downcast(address)._errors)) {
					addAll(toRecipients, this.getReplyTos())
				} else {
					toRecipients.push(sender)
				}

				if (replyAll) {
					let myMailAddresses = getEnabledMailAddressesWithUser(mailboxDetails, this.logins.getUserController().userGroupInfo)
					addAll(
						ccRecipients,
						this.getToRecipients().filter((recipient) => !contains(myMailAddresses, recipient.address.toLowerCase())),
					)
					addAll(
						ccRecipients,
						this.getCcRecipients().filter((recipient) => !contains(myMailAddresses, recipient.address.toLowerCase())),
					)
				}
			} else {
				// this is a sent email, so use the to recipients as new recipients
				addAll(toRecipients, this.getToRecipients())

				if (replyAll) {
					addAll(ccRecipients, this.getCcRecipients())
					addAll(bccRecipients, this.getBccRecipients())
				}
			}

			const { prependEmailSignature, loadCustomEmailSignatures, EmailSignatureContext } = await import("../signature/Signature.js")
			const customEmailSignatures = await loadCustomEmailSignatures(this.entityClient, this.logins.getUserController())
			const { newMailEditorAsResponse } = await import("../editor/MailEditor")

			const isReloadNeeded = !this.sanitizeResult || this.mail.attachments.length !== this.attachments.length
			if (isReloadNeeded) {
				await this.loadAll(Promise.resolve(), { notify: true })
			}
			// It should be there after loadAll() but if not we just give up
			const inlineImageCids = this.sanitizeResult?.inlineImageCids ?? []

			const [senderMailAddress, referencedCids] = await Promise.all([this.getSenderOfResponseMail(), inlineImageCids])

			const attachmentsForReply = getReferencedAttachments(this.attachments, referencedCids)
			try {
				const editor = await newMailEditorAsResponse(
					{
						previousMail: this.mail,
						conversationType: ConversationType.REPLY,
						senderMailAddress,
						recipients: {
							to: toRecipients,
							cc: ccRecipients,
							bcc: bccRecipients,
						},
						attachments: attachmentsForReply,
						subject,
						bodyText: prependEmailSignature(body, this.logins, customEmailSignatures, EmailSignatureContext.ReplyOrForward),
						replyTos: [],
					},
					this.isBlockingExternalImages() || !this.isShowingExternalContent(),
					this.getLoadedInlineImages(),
					this.attachmentDownloader,
					mailboxDetails,
				)
				editor?.show()
			} catch (e) {
				if (e instanceof UserError) {
					showUserError(e)
				} else {
					throw e
				}
			}
		}
	}

	private async sanitizeMailBody(mail: Mail, blockExternalContent: boolean): Promise<SanitizedFragment> {
		const { getHtmlSanitizer } = await import("../../../common/misc/HtmlSanitizer")
		const rawBody = this.getMailBody()
		const timeoutUrlify = new Promise<string>((resolve) => {
			this.sanitizeUrlifyTimeoutId = setTimeout(() => {
				resolve(rawBody)
			}, 5_000)
		})

		const urlified = await Promise.race([
			this.workerFacade.urlify(rawBody).catch((e) => {
				console.warn("Failed to urlify mail body!", e)
				return rawBody
			}),
			timeoutUrlify,
		])
		const sanitizeResult = getHtmlSanitizer().sanitizeFragment(urlified, {
			blockExternalContent,
			allowRelativeLinks: isTutaTeamMail(mail),
			highlightedStrings: this.highlightedStrings,
		})
		const { fragment, inlineImageCids, links, blockedExternalContent } = sanitizeResult

		m.redraw()
		return {
			// We want to stringify and return the fragment here, because once a fragment is appended to a DOM Node, it's children are moved
			// and the fragment is left empty. If we cache the fragment and then append that directly to the DOM tree when rendering, there are cases where
			// we would try to do so twice, and on the second pass the mail body will be left blank
			fragment,
			inlineImageCids,
			links,
			blockedExternalContent,
		}
	}

	getNonInlineAttachments(): File[] {
		// If we have attachments it is safe to assume that we already have body and referenced cids from it
		const inlineFileIds = this.sanitizeResult?.inlineImageCids ?? []
		return this.attachments.filter((a) => a.cid == null || !inlineFileIds.includes(a.cid))
	}

	async downloadAll(): Promise<void> {
		const nonInlineAttachments = await this.cryptoFacade.enforceSessionKeyUpdateIfNeeded(this._mail, this.getNonInlineAttachments())
		try {
			const downloadReturn = await this.fileController.downloadAll(nonInlineAttachments, ArchiveDataType.Attachments)
			await showDownloadProgressDialog(this.transferProgressDispatcher, nonInlineAttachments, downloadReturn, () =>
				this.fileController.abortDownload(downloadReturn),
			)
		} catch (e) {
			if (e instanceof FileOpenError) {
				console.warn("FileOpenError", e)
				await Dialog.message("canNotOpenFileOnDevice_msg")
			} else {
				console.error("could not open file:", e.message ?? "unknown error")
				await Dialog.message("errorDuringFileOpen_msg")
			}
		}
	}

	async attachmentAsPluginDataFile(file: File): Promise<PluginDataFile> {
		const dataFile = await this.fileController.getAsDataFile(file, ArchiveDataType.Attachments)
		const { name, mimeType, data, size } = dataFile
		return { name, mimeType, data, size }
	}

	async downloadAndOpenAttachment(file: File, postDownload: DownloadPostProcessing) {
		file = (await this.cryptoFacade.enforceSessionKeyUpdateIfNeeded(this._mail, [file]))[0]
		// When downloading from email, we know it will be a Tutanota file and so do not have to pass a NativeFileApp
		await this.attachmentDownloader.openOrDownloadAttachment(file, postDownload)
	}
	async saveToDrive(file: File) {
		await this.attachmentDownloader.saveToDrive(file)
	}

	async importAttachment(file: File) {
		const attachmentType = getAttachmentType(file.mimeType ?? "", file.name)
		if (attachmentType === AttachmentType.CONTACT) {
			await this.importContacts(file)
		} else if (attachmentType === AttachmentType.CALENDAR) {
			await this.importCalendar(file)
		}
	}

	private async importContacts(file: File) {
		file = (await this.cryptoFacade.enforceSessionKeyUpdateIfNeeded(this._mail, [file]))[0]
		try {
			const dataFile = await this.fileController.getAsDataFile(file)
			const contactListId = await this.contactModel.getContactListId()
			// this shouldn't happen but if it did we can just bail
			if (contactListId == null) return
			const contactImporter = await this.contactImporter()
			await contactImporter.importContactsFromFile(utf8Uint8ArrayToString(dataFile.data), contactListId)
		} catch (e) {
			console.log(e)
			throw new UserError("errorDuringFileOpen_msg")
		}
	}

	private async importCalendar(file: File) {
		file = (await this.cryptoFacade.enforceSessionKeyUpdateIfNeeded(this._mail, [file]))[0]
		try {
			const [
				{ CalendarImporter },
				{ ImportInteractionHandler },
				{ DefaultDateProvider },
				{ EventSeriesResolver },
				{ importCalendarFile },
				{ parseCalendarFile },
			] = await Promise.all([
				import("../../../common/calendar/import/CalendarImporter"),
				import("../../../common/calendar/gui/ImportInteractionHandler"),
				import("../../../common/calendar/date/CalendarUtils"),
				import("../../../common/calendar/import/EventSeriesResolver"),
				import("../../../common/calendar/gui/CalendarImporterDialog"),
				import("../../../calendar-app/calendar/export/CalendarParser"),
			])

			const dataFile = await this.fileController.getAsDataFile(file)
			const data = parseCalendarFile(dataFile)
			const calendarModel = await mailLocator.calendarModel()
			const defaultDateProvider = new DefaultDateProvider()
			await importCalendarFile(
				calendarModel,
				this.logins.getUserController(),
				data.contents,
				new CalendarImporter(
					calendarModel,
					new ImportInteractionHandler(),
					this.operationProgressTracker,
					new EventSeriesResolver(calendarModel, defaultDateProvider),
					defaultDateProvider.timeZone(),
				),
			)
		} catch (e) {
			console.log(e)
			throw new UserError("errorDuringFileOpen_msg")
		}
	}

	canImportFile(file: File): boolean {
		if (!this.logins.isInternalUserLoggedIn() || file.mimeType == null) {
			return false
		}
		const attachmentType = getAttachmentType(file.mimeType, file.name)
		return attachmentType === AttachmentType.CONTACT || attachmentType === AttachmentType.CALENDAR
	}

	canReply(): boolean {
		return !this.isDraftMail() && !this.isAnnouncement()
	}

	canReplyAll(): boolean {
		return (
			this.canReply() &&
			this.logins.getUserController().isInternalUser() &&
			this.getToRecipients().length + this.getCcRecipients().length + this.getBccRecipients().length > 1
		)
	}

	canForward(): boolean {
		return !this.isDraftMail() && !this.isAnnouncement() && this.logins.getUserController().isInternalUser()
	}

	shouldDelayRendering(): boolean {
		return this.renderIsDelayed
	}

	isCollapsed(): boolean {
		return this.collapsed
	}

	expandMail(delayBodyRendering: Promise<unknown>): void {
		this.loadAll(delayBodyRendering, { notify: true })
		if (this.isUnread()) {
			// When we automatically mark email as read (e.g. opening it from notification) we don't want to run into offline errors, but we still want to mark
			// the email as read once we log in.
			// It is appropriate to show the error when the user marks the email as unread explicitly but less so when they open it and just didn't reach the
			// full login yet.
			this.logins.waitForFullLogin().then(() => this.setUnread(false))
		}
		this.collapsed = false
	}

	collapseMail(): void {
		this.collapsed = true
	}

	getLabels(): ReadonlyArray<{ name: string; color: string | null }> {
		return getLabelsWithParentLabelNamesPrepended(this.mailModel, this.mail)
	}

	private updateMail({ mail, showFolder }: { mail: Mail; showFolder?: boolean }) {
		if (!isSameId(mail._id, this.mail._id)) {
			throw new ProgrammingError(
				`Trying to update MailViewerViewModel with unrelated email ${JSON.stringify(this.mail._id)} ${JSON.stringify(mail._id)} ${m.route.get()}`,
			)
		}
		this._mail = mail

		this.folderMailboxText = null
		if (showFolder) {
			this.showFolder()
		}

		this.relevantRecipient = null
		this.determineRelevantRecipient()

		this.loadAll(Promise.resolve(), { notify: true })
	}

	isExternalUser() {
		return !this.logins.isInternalUserLoggedIn()
	}

	// Trash or Delete is passed in as this is handled different ways in different views
	getMailActions(deleteAction: (() => unknown) | null, trash: (() => unknown) | null): MailViewerToolbarActions {
		const actions: MailViewerToolbarActions = {}

		if (this.isScheduled()) {
			actions.cancelScheduled = async () => {
				await this.unscheduleMail()
				editDraft(this)
			}
		} else if (this.isEditableDraft()) {
			actions.edit = () => editDraft(this)
		} else {
			if (this.canReply()) {
				actions.reply = () => this.reply(false)
			}
			if (this.canReplyAll()) {
				actions.replyAll = () => this.reply(true)
			}
			if (this.canForward()) {
				actions.forward = () => this.forward()
			}
		}

		if (this.isMovableMail()) {
			actions.move = (origin: PosRect) => {
				showMoveMailsDropdown(this.mailboxModel, this.mailModel, this.undoModel, origin, [this.mail], MoveMode.Mails, mailLocator.contactModel)
			}
		}

		if (this.mailModel.canAssignLabels()) {
			actions.label = (dom: HTMLElement) => {
				showLabelsPopup(this.mailModel, [this.mail], async () => [this.mail._id], dom)
			}
		}

		if (this.isDeletingMailAllowed() && deleteAction) {
			actions.deleteAction = deleteAction
		} else if (this.isMovableMail() && trash) {
			actions.trash = trash
		}

		if (this.isUnread()) {
			actions.read = () => this.setUnread(false)
		} else {
			actions.unread = () => this.setUnread(true)
		}

		return actions
	}

	public getReportSpamAction() {
		if (this.canReportSpam()) {
			return () =>
				this.reportSpamForMail(MailReportType.SPAM)
					.catch(ofClass(LockedError, () => Dialog.message("operationStillActive_msg")))
					.finally(m.redraw)
		}
	}

	public getReportNotSpamAction() {
		if (this.canReportNotSpam()) {
			return () => this.reportNotSpamForMail()
		}
	}

	public getMailViewerMoreActions(): MailViewerMoreActions {
		const actions: MailViewerMoreActions = {}

		if (this.canPersistBlockingStatus() && this.isShowingExternalContent()) {
			actions.disallowExternalContentAction = () => this.setContentBlockingStatus(ContentBlockingStatus.Block)
		}

		if (this.canPersistBlockingStatus() && this.isBlockingExternalImages()) {
			actions.showImagesAction = () => this.setContentBlockingStatus(ContentBlockingStatus.Show)
		}

		if (this.isListUnsubscribe()) {
			actions.unsubscribeAction = () => unsubscribe(this)
		}

		if (this.canPrint()) {
			actions.printAction = getPrintMailAction()
		}

		actions.reportSpamAction = this.getReportSpamAction()
		actions.reportNotSpamAction = this.getReportNotSpamAction()

		if (this.canReportPhishing()) {
			actions.reportPhishingAction = () =>
				showReportPhishingMailDialog(async () => {
					this.reportSpamForMail(MailReportType.PHISHING)
						.catch(ofClass(LockedError, () => Dialog.message("operationStillActive_msg")))
						.finally(m.redraw)
				})
		}

		if (this.canReapplyInboxRules()) {
			actions.reapplyInboxRulesAction = () => this.reapplyInboxRuleForMail()
		}

		if (this.canCreateInboxRule() && !this.inboxRuleModel.isUsingLegacyInboxRules()) {
			actions.addInboxRuleAction = async () => {
				const { show } = await import("../../settings/AddInboxRuleDialog")

				if (this.mailboxDetails) {
					show(this.mailboxDetails, this.inboxRuleModel, null, [
						{ type: InboxRuleConditionType.FROM_EQUALS, value: this.mail.sender.address },
						{ type: InboxRuleConditionType.SUBJECT_CONTAINS, value: this.mail.subject },
					])
				}
			}
		}

		return actions
	}

	openSpamFilterSettings() {
		const router = mailLocator.throttledRouter()
		router.routeTo(`${SETTINGS_PREFIX}/spamfiltering`, {})
	}

	getSpamFilterBehaviorSetting() {
		return (this.mailboxProperties?.spamFilterBehavior ?? SpamFilterBehavior.DEFAULT) as SpamFilterBehavior
	}

	shouldSuggestSpamFilterSettings(): boolean {
		return this.getSpamFilterBehaviorSetting() === SpamFilterBehavior.STRICT && this.getFolderInfo()?.folderType === MailSetKind.SPAM
	}
}
