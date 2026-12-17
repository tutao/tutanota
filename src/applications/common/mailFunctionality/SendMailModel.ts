import { ApprovalStatus, EnvProvider, FeatureType, ProgrammingError, TimeConstants } from "@tutao/app-env"
import { elementIdPart, elementIdToId, getElementId, idToElementId, isSameId, isSameSingleId, OperationType } from "@tutao/meta"
import { EntityUpdateData, EntityUpdatesListener, isUpdateForTypeRef, ListenerPriority } from "../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import {
	ContactTypeRef,
	ConversationEntry,
	ConversationEntryTypeRef,
	CustomEmailSignatureTypeRef,
	File,
	FileTypeRef,
	Mail,
	MailboxProperties,
	MailboxPropertiesTypeRef,
	MailDetails,
	MailDetailsDraftTypeRef,
	MailTypeRef,
	TutanotaPropertiesTypeRef,
} from "@tutao/entities/tutanota"
import {
	Attachment,
	CalendarAttendeeStatus,
	ConversationType,
	MailMethod,
	MailSetKind,
	MAX_ATTACHMENT_SIZE,
	PartialRecipient,
	Recipient,
	RecipientList,
	RecipientType,
	ReplyType,
	VerificationRecipients,
} from "../../../entities/tutanota/Utils"
import { CustomerPropertiesTypeRef, GroupInfoTypeRef } from "@tutao/entities/sys"
import {
	assertNotNull,
	cleanMatch,
	contains,
	DateProvider,
	deduplicate,
	defer,
	DeferredObject,
	downcast,
	findAndRemove,
	getFromMap,
	LazyLoaded,
	mapAndFilterNull,
	neverNull,
	noOp,
	ofClass,
	promiseMap,
	remove,
	stringToBase64UrlCustomId,
	typedValues,
} from "@tutao/utils"
import Stream from "mithril/stream"
import stream from "mithril/stream"
import {
	checkAttachmentSize,
	getDefaultSender,
	getEnabledMailAddressesWithUser,
	getTemplateLanguages,
	isAliasEnabledWithUser,
	isSharedMailbox,
	isUserEmail,
	RecipientField,
} from "./SharedMailUtils.js"
import { cloneInlineImages, InlineImages, revokeInlineImages } from "./inlineImagesUtils.js"
import { RecipientsModel, ResolvableRecipient } from "../api/main/RecipientsModel.js"
import {
	getAvailableLanguageCode,
	getSubstitutedLanguageCode,
	lang,
	Language,
	languages,
	MaybeTranslation,
	TranslationKey,
} from "../../../ui/utils/LanguageViewModel.js"
import { MailFacade } from "../api/worker/facades/lazy/MailFacade.js"
import { EntityClient } from "../../../platform-kit/network/EntityClient.js"
import { LoginController } from "../api/main/LoginController.js"
import { EventController } from "../api/main/EventController.js"
import { UserController } from "../api/main/UserController.js"
import { findRecipientWithAddress } from "../api/common/utils/CommonCalendarUtils.js"
import { getPasswordStrengthForUser, isSecurePassword, PASSWORD_MIN_SECURE_VALUE } from "../misc/passwords/PasswordUtils.js"
import {
	AccessBlockedError,
	LockedError,
	NotAuthorizedError,
	NotFoundError,
	PayloadTooLargeError,
	PreconditionFailedError,
	TooManyRequestsError,
} from "@tutao/rest-client/error"
import { UserError } from "../api/main/UserError.js"
import { getSenderName } from "../misc/MailboxPropertiesUtils.js"
import { RecipientNotResolvedError } from "../../../platform-kit/network/error/RecipientNotResolvedError.js"
import { RecipientsNotFoundError } from "../../../platform-kit/network/error/RecipientsNotFoundError.js"
import { FileNotFoundError } from "../api/common/error/FileNotFoundError.js"
import { MailBodyTooLargeError } from "../api/common/error/MailBodyTooLargeError.js"
import { MailboxDetail, MailboxModel } from "./MailboxModel.js"
import { ContactModel } from "../contactsFunctionality/ContactModel.js"
import { getContactDisplayName } from "../contactsFunctionality/ContactUtils.js"
import { getMailBodyText } from "../api/common/CommonMailUtils.js"
import { KeyVerificationMismatchError } from "../../../platform-kit/network/error/KeyVerificationMismatchError"
import { EventInviteEmailType } from "../../calendar-app/calendar/view/CalendarNotificationSender"
import { SyncTracker } from "../api/main/SyncTracker"
import { AutosaveFacade } from "../api/worker/facades/lazy/AutosaveFacade"
import { Time } from "../calendar/Time"
import { UndoModel } from "../../mail-app/UndoModel"
import { isAliasEnabledForGroupInfo } from "../../../platform-kit/network/GroupUtils"
import { createApprovalMail } from "@tutao/entities/monitor"
import { type EmailSignature } from "../../mail-app/mail/signature/Signature"
import { cleanMailAddress, isMailAddress } from "../../../ui/utils/FormatUtils"
import { DriveModel } from "../../drive-app/drive/model/DriveModel"
import { CacheMode } from "../../../platform-kit/instance-pipeline/RestClientOptions"
import { Dialog, DialogType } from "../../../ui/base/Dialog"
import { checkApprovalStatus } from "../misc/LoginUtils"
import m, { Children } from "mithril"
import { Button, ButtonType } from "../../../ui/base/Button"

EnvProvider.assertMainOrNode()

export const TOO_MANY_VISIBLE_RECIPIENTS = 10

// Lower limit for when mails can be scheduled (in minutes)
export const SEND_LATER_MIN_MINUTES_IN_FUTURE = 2
// Upper limit for when mails can be scheduled (in days)
export const SEND_LATER_MAX_DAYS_IN_FUTURE = 31

export const enum SendAtStatus {
	NotSet,
	WithinRange,
	InThePast,
	TooFarInTheFuture,
}

export type InitAsResponseArgs = {
	previousMail: Mail
	conversationType: ConversationType
	senderMailAddress: string
	recipients: VerificationRecipients
	attachments: File[]
	subject: string
	bodyText: string
	replyTos: RecipientList
}

type InitArgs = {
	conversationType: ConversationType
	subject: string
	bodyText: string
	recipients: VerificationRecipients
	confidential: boolean | null
	draft?: Mail | null
	senderMailAddress?: string
	attachments?: ReadonlyArray<Attachment>
	replyTos?: RecipientList
	previousMail?: Mail | null
	previousMessageId?: string | null
	initialChangedState: boolean | null
}

/**
 * Model which allows sending mails interactively - including resolving of recipients and handling of drafts.
 */
export class SendMailModel {
	private initialized: DeferredObject<void> | null = null
	onMailChanged: Stream<null> = stream(null)
	onBeforeSend: () => void = noOp
	loadedInlineImages: InlineImages = new Map()

	// Isn't private because used by MinimizedEditorOverlay, refactor?
	draft: Mail | null = null
	private conversationType: ConversationType = ConversationType.NEW
	private subject: string = ""
	private body: string = ""
	private recipients: Map<RecipientField, Array<ResolvableRecipient>> = new Map()
	private senderAddress: string
	private confidential: boolean
	private sendAt: Date | null = null
	private emailSignatures: LazyLoaded<EmailSignature[]> = new LazyLoaded(async () => {
		if (this.user().isInternalUser()) {
			const { loadCustomEmailSignatures, getDefaultEmailSignature, isCompanyEmailSignature } = await import("../../mail-app/mail/signature/Signature")
			const defaultTutaSignature: EmailSignature[] = !this.logins.isEnabled(FeatureType.DisableDefaultSignature) ? [getDefaultEmailSignature()] : []
			const loaded = await loadCustomEmailSignatures(this.entity, this.user())
			return loaded
				.filter(isCompanyEmailSignature)
				.concat(defaultTutaSignature)
				.concat(loaded.filter((signature) => !isCompanyEmailSignature(signature)))
		} else {
			return []
		}
	})
	// contains either Files from Tutanota or DataFiles of locally loaded files. these map 1:1 to the _attachmentButtons
	private attachments: Array<Attachment> = []
	// We want to keep track of these for use in the mail editor, to allowing undo of deleting images
	private removedInlineImages: Array<Attachment> = []
	// Non-inline attachments in mails received from other providers (like Gmail) may include cid.
	// These are excluded when removing inline attachments that are unreferenced in the mail body
	private nonInlineAttachmentsCids: Set<string> = new Set<string>()

	private replyTos: Array<ResolvableRecipient> = []

	// only needs to be the correct value if this is a new email. if we are editing a draft, conversationType is not used
	private previousMessageId: Id | null = null

	private previousMail: Mail | null = null
	private selectedNotificationLanguage: string
	private availableNotificationTemplateLanguages: Array<Language> = []
	private mailChangedAt: number = 0
	private mailSavedAt: number = 1
	private mailRemotelyUpdatedAt: number = 1
	private passwords: Map<string, string> = new Map()
	private newMail: boolean = false

	// The promise for the draft currently being saved
	private currentSavePromise: Promise<void> | null = null

	// If saveDraft is called while the previous call is still running, then flag to call again afterwards
	private doSaveAgain: boolean = false
	private recipientsResolved = new LazyLoaded<void>(async () => {})

	// Ignores one update event from the server
	// visible for testing
	_draftSavedRecently: boolean = false
	private waitUntilSync: boolean = false

	private _emailType: EventInviteEmailType | null = null

	/**
	 * creates a new empty draft message. calling an init method will fill in all the blank data
	 */
	constructor(
		public readonly mailFacade: MailFacade,
		public readonly entity: EntityClient,
		public readonly logins: LoginController,
		public readonly mailboxModel: MailboxModel,
		public readonly contactModel: ContactModel,
		private readonly eventController: EventController,
		public mailboxDetails: MailboxDetail,
		private readonly recipientsModel: RecipientsModel,
		private readonly dateProvider: DateProvider,
		private mailboxProperties: MailboxProperties,
		private readonly autosaveFacade: AutosaveFacade,
		private readonly needNewDraft: (mail: Mail) => Promise<boolean>,
		private readonly syncTracker: SyncTracker,
		readonly undoModel: UndoModel | null,
		private readonly driveModel: DriveModel | null,
	) {
		const userProps = logins.getUserController().props
		this.senderAddress = this.getDefaultSender()
		this.confidential = !userProps.defaultUnconfidential
		this.selectedNotificationLanguage = getAvailableLanguageCode(userProps.notificationMailLanguage || lang.code)
		this.updateAvailableNotificationTemplateLanguages()

		this.eventController.addEntityUpdatesListener(this.entityUpdatesListener)
	}

	private readonly entityUpdatesListener: EntityUpdatesListener = {
		id: "SendMailModel",
		onEntityUpdatesReceived: async (updates: ReadonlyArray<EntityUpdateData>) => {
			await this.onEntityUpdatesReceived(updates)
		},
		priority: ListenerPriority.NORMAL,
	}

	/**
	 * Sort list of all languages alphabetically
	 * then we see if the user has custom notification templates
	 * in which case we replace the list with just the templates that the user has specified
	 */
	private async updateAvailableNotificationTemplateLanguages(): Promise<void> {
		this.availableNotificationTemplateLanguages = languages.slice().sort((a, b) => lang.get(a.textId).localeCompare(lang.get(b.textId)))
		const filteredLanguages = await getTemplateLanguages(this.availableNotificationTemplateLanguages, this.entity, this.logins)
		if (filteredLanguages.length > 0) {
			const languageCodes = filteredLanguages.map((l: Language) => l.code)
			this.selectedNotificationLanguage =
				getSubstitutedLanguageCode(this.logins.getUserController().props.notificationMailLanguage || lang.code, languageCodes) || languageCodes[0]
			this.availableNotificationTemplateLanguages = filteredLanguages
		}
	}

	isDriveActionAvailable(): boolean {
		return this.driveModel != null && this.driveModel.areDriveActionsAvailable()
	}

	user(): UserController {
		return this.logins.getUserController()
	}

	isSharedMailbox(): boolean {
		return isSharedMailbox(this.mailboxDetails)
	}

	getPreviousMail(): Mail | null {
		return this.previousMail
	}

	getConversationType(): ConversationType {
		return this.conversationType
	}

	setPassword(mailAddress: string, password: string) {
		this.onMailChanged(null)
		this.passwords.set(mailAddress, password)
	}

	getPassword(mailAddress: string): string {
		return this.passwords.get(mailAddress) || ""
	}

	getSubject(): string {
		return this.subject
	}

	setSubject(subject: string) {
		this.markAsChangedIfNecessary(subject !== this.subject)
		this.subject = subject
	}

	getBody(): string {
		return this.body
	}

	setBody(body: string) {
		this.markAsChangedIfNecessary(this.body !== body)
		this.body = body
	}

	setMailRemotelyUpdatedAt(time: number) {
		this.mailRemotelyUpdatedAt = time
	}

	getMailRemotelyUpdatedAt(): number {
		return this.mailRemotelyUpdatedAt
	}

	setMailChangedAt(time: number) {
		this.mailChangedAt = time
	}

	setMailSavedAt(time: number) {
		this.mailSavedAt = time
	}

	getMailSavedAt(): number {
		return this.mailSavedAt
	}

	/**
	 * set the mail address used to send the mail.
	 * @param senderAddress the mail address that will show up lowercased in the sender field of the sent mail.
	 */
	setSender(senderAddress: string) {
		// we can (and should) do this because we lowercase all addresses on signup and when creating aliases.
		senderAddress = cleanMailAddress(senderAddress)
		this.markAsChangedIfNecessary(this.senderAddress !== senderAddress)
		this.senderAddress = senderAddress
	}

	getSender(): string {
		return this.senderAddress
	}

	getSelectableSenders(): ReadonlyArray<{ address: string; mailboxDetails: MailboxDetail }> {
		const allMailboxes = this.mailboxModel.mailboxDetails() ?? [this.mailboxDetails]
		const userGroupInfo = this.user().userGroupInfo
		return allMailboxes.flatMap((mailboxDetails) =>
			getEnabledMailAddressesWithUser(mailboxDetails, userGroupInfo).map((address) => ({ address, mailboxDetails })),
		)
	}

	async selectSender(senderAddress: string): Promise<void> {
		const cleaned = cleanMailAddress(senderAddress)
		const target = this.getSelectableSenders().find((s) => s.address === cleaned)
		if (target != null && !isSameId(target.mailboxDetails.mailGroup._id, this.mailboxDetails.mailGroup._id)) {
			const properties = await this.mailboxModel.getMailboxProperties(target.mailboxDetails.mailboxGroupRoot)
			this.mailboxDetails = target.mailboxDetails
			this.mailboxProperties = properties
			this.markAsChangedIfNecessary(true)
		}
		this.setSender(cleaned)
	}

	/**
	 * Returns the strength indicator for the recipients password
	 * @returns value between 0 and 100
	 */
	getPasswordStrength(recipient: PartialRecipient): number {
		return getPasswordStrengthForUser(this.getPassword(recipient.address), recipient, this.mailboxDetails, this.logins)
	}

	hasDraftDataChangedOnServer(): boolean {
		return this.mailRemotelyUpdatedAt > this.mailSavedAt
	}

	hasMailChanged(): boolean {
		return this.mailChangedAt > this.mailSavedAt
	}

	async clearLocalAutosave(): Promise<void> {
		// user probably opened a different draft in a different window; we don't want to delete it
		if (await this.autosavedDraftIsDifferentMail()) {
			console.warn("cannot clear autosave - autosaved draft is a different mail from the one we're editing")
		} else {
			await this.autosaveFacade.clearAutosavedDraftData()
			this.updateNewMailStatus()
		}
	}

	async makeLocalAutosave(): Promise<void> {
		const body = await this.getSanitizedBody()
		const subject = this.getSubject()
		const isConfidential = this.isConfidential()

		const getNameAndAddress = ({ name, address }: Recipient) => ({ name, address })

		const to = this.toRecipients().map(getNameAndAddress)
		const cc = this.ccRecipients().map(getNameAndAddress)
		const bcc = this.bccRecipients().map(getNameAndAddress)
		this.updateNewMailStatus()

		if (this.hasMailChanged()) {
			// user probably opened a different draft in a different window; we don't want to write over it
			if (await this.autosavedDraftIsDifferentMail()) {
				console.warn("cannot make autosave - autosaved draft is a different mail from the one we're editing")
				return
			}

			// otherwise, we can save the draft
			await this.autosaveFacade.setAutosavedDraftData({
				body,
				subject,
				to,
				cc,
				bcc,
				confidential: isConfidential,
				mailGroupId: elementIdToId(this.mailboxDetails.mailGroup._id),
				senderAddress: this.senderAddress,
				locallySavedTime: Date.now(),
				editedTime: this.mailSavedAt,
				lastUpdatedTime: this.mailRemotelyUpdatedAt,

				// will be null if it is a new (unsaved) draft
				mailId: this.getDraft()?._id ?? null,
			})
		}
	}

	private updateNewMailStatus() {
		this.newMail = this.getDraft() == null
	}

	private isNewMail(): boolean {
		return this.newMail
	}

	private async autosavedDraftIsDifferentMail(): Promise<boolean> {
		const draftData = await this.autosaveFacade.getAutosavedDraftData()
		if (draftData == null) {
			return false
		}
		if (this.draft == null) {
			// no mail id -> false (same mail)
			// mail id -> true (different mail)
			return draftData.mailId != null
		} else if (draftData.mailId == null) {
			// is a new mail -> false (same mail)
			// is not a new mail -> true (different mail)
			return !this.isNewMail()
		} else {
			return !isSameId(this.draft._id, draftData.mailId)
		}
	}

	/**
	 * update the changed state of the mail.
	 * will only be reset when saving.
	 */
	markAsChangedIfNecessary(hasChanged: boolean) {
		if (!hasChanged) return
		this.setMailChangedAt(this.dateProvider.now())

		// If it was changed really quickly, force the timestamps to be different.
		if (this.mailChangedAt <= this.mailSavedAt) {
			this.setMailChangedAt(this.mailSavedAt + 1)
		}

		// if this method is called wherever state gets changed, onMailChanged should function properly
		this.onMailChanged(null)
	}

	/**
	 *
	 * @param recipients
	 * @param subject
	 * @param bodyText
	 * @param attachments
	 * @param confidential
	 * @param senderMailAddress
	 * @param initialChangedState
	 * @returns {Promise<SendMailModel>}
	 */
	initWithTemplate(
		recipients: VerificationRecipients,
		subject: string,
		bodyText: string,
		attachments?: ReadonlyArray<Attachment>,
		confidential?: boolean,
		senderMailAddress?: string,
		initialChangedState?: boolean,
	): Promise<SendMailModel> {
		this.startInit()
		return this.init({
			conversationType: ConversationType.NEW,
			subject,
			bodyText,
			recipients,
			attachments,
			confidential: confidential ?? null,
			senderMailAddress,
			initialChangedState: initialChangedState ?? null,
		})
	}

	async initAsResponse(args: InitAsResponseArgs, inlineImages: InlineImages): Promise<SendMailModel> {
		this.startInit()

		const { previousMail, conversationType, senderMailAddress, recipients, attachments, subject, bodyText, replyTos } = args
		let previousMessageId: string | null = null
		await this.entity
			.load(ConversationEntryTypeRef, previousMail.conversationEntry)
			.then((ce) => {
				previousMessageId = ce.messageId
			})
			.catch(
				ofClass(NotFoundError, (e) => {
					console.log("could not load conversation entry", e)
				}),
			)
		// if we reuse the same image references, changing the displayed mail in mail view will cause the minimized draft to lose
		// that reference, because it will be revoked
		this.loadedInlineImages = cloneInlineImages(inlineImages)

		return this.init({
			conversationType,
			subject,
			bodyText,
			recipients,
			senderMailAddress,
			confidential: previousMail.confidential,
			attachments,
			replyTos,
			previousMail,
			previousMessageId,
			initialChangedState: false,
		})
	}

	async initWithDraft(
		draft: Mail,
		draftDetails: MailDetails,
		conversationEntry: ConversationEntry,
		attachments: Attachment[],
		inlineImages: InlineImages,
	): Promise<SendMailModel> {
		this.startInit()

		let previousMessageId: string | null = null
		let previousMail: Mail | null = null

		const conversationType = downcast<ConversationType>(conversationEntry.conversationType)

		if (conversationEntry.previous) {
			try {
				const previousEntry = await this.entity.load(ConversationEntryTypeRef, conversationEntry.previous)
				previousMessageId = previousEntry.messageId
				if (previousEntry.mail) {
					previousMail = await this.entity.load(MailTypeRef, previousEntry.mail)
				}
			} catch (e) {
				if (e instanceof NotFoundError) {
					// ignore
				} else {
					throw e
				}
			}
		}

		// if we reuse the same image references, changing the displayed mail in mail view will cause the minimized draft to lose
		// that reference, because it will be revoked
		this.loadedInlineImages = cloneInlineImages(inlineImages)
		const { confidential, sender, subject } = draft
		const { toRecipients, ccRecipients, bccRecipients } = draftDetails.recipients
		const recipients: VerificationRecipients = {
			to: toRecipients,
			cc: ccRecipients,
			bcc: bccRecipients,
		}

		const bodyText = getMailBodyText(draftDetails.body)
		return this.init({
			conversationType: conversationType,
			subject,
			bodyText,
			recipients,
			draft,
			senderMailAddress: sender.address,
			confidential,
			attachments,
			replyTos: draftDetails.replyTos,
			previousMail,
			previousMessageId,
			initialChangedState: false,
		})
	}

	private startInit() {
		if (this.initialized) {
			throw new ProgrammingError("trying to initialize SendMailModel twice")
		}
		this.initialized = defer()
	}

	private async init({
		conversationType,
		subject,
		bodyText,
		draft,
		recipients,
		senderMailAddress,
		confidential,
		attachments,
		replyTos,
		previousMail,
		previousMessageId,
		initialChangedState,
	}: InitArgs): Promise<SendMailModel> {
		this.conversationType = conversationType
		this.subject = subject
		this.body = bodyText
		this.draft = draft || null
		this.waitUntilSync = true
		this.updateNewMailStatus()

		let to: RecipientList
		let cc: RecipientList
		let bcc: RecipientList

		if (recipients instanceof Array) {
			to = recipients
			cc = []
			bcc = []
		} else {
			to = recipients.to ?? []
			cc = recipients.cc ?? []
			bcc = recipients.bcc ?? []
		}

		// We deliberately use .map() and not promiseMap() here because we want to insert all
		// the recipients right away, we count on it in some checks in send() and we also want all of them
		// to show up immediately.
		// If we want to limit recipient resolution at some point we need to build a queue in some other place.
		// Making it LazyLoaded() will allow us to retry it in case it fails.
		// It is very important that we insert the recipients here synchronously. Even though it is inside the async function it will call insertRecipient()
		// right away when we call getAsync() below
		this.recipientsResolved = new LazyLoaded(async () => {
			await Promise.all([
				recipientsFilter(to).map((r) => this.insertRecipient(RecipientField.TO, r)),
				recipientsFilter(cc).map((r) => this.insertRecipient(RecipientField.CC, r)),
				recipientsFilter(bcc).map((r) => this.insertRecipient(RecipientField.BCC, r)),
			])
		})
		// noinspection ES6MissingAwait
		this.recipientsResolved.getAsync()

		// .toLowerCase because all our aliases and accounts are lowercased on creation
		this.senderAddress =
			senderMailAddress != null && isAliasEnabledWithUser(this.mailboxDetails, this.user().userGroupInfo, senderMailAddress)
				? senderMailAddress.toLowerCase()
				: this.getDefaultSender()
		this.confidential = confidential ?? !this.user().props.defaultUnconfidential
		this.attachments = []
		await this.emailSignatures.reload()

		if (attachments) {
			this.nonInlineAttachmentsCids = new Set(
				mapAndFilterNull(attachments, (attachment) => {
					return attachment.cid == null || this.loadedInlineImages.has(attachment.cid) ? null : attachment.cid
				}),
			)
			this.attachFiles(attachments)
		}

		this.replyTos = recipientsFilter(replyTos ?? []).map((recipient) => this.recipientsModel.initialize(recipient))
		this.previousMail = previousMail || null
		this.previousMessageId = previousMessageId || null
		this.setMailChangedAt(this.dateProvider.now())

		// Determine if we should have this mail already be detected as modified so it saves.
		if (initialChangedState) {
			this.onMailChanged(null)
			this.setMailSavedAt(this.mailChangedAt - 1)
		} else {
			this.setMailSavedAt(this.mailChangedAt + 1)
		}

		this.setMailRemotelyUpdatedAt(this.mailSavedAt)
		this._draftSavedRecently = false

		assertNotNull(this.initialized, "somehow got to the end of init without startInit called").resolve()

		return this
	}

	private getDefaultSender(): string {
		return getDefaultSender(this.logins, this.mailboxDetails)
	}

	getRecipientList(type: RecipientField): Array<ResolvableRecipient> {
		return getFromMap(this.recipients, type, () => [])
	}

	toRecipients(): Array<ResolvableRecipient> {
		return this.getRecipientList(RecipientField.TO)
	}

	toRecipientsResolved(): Promise<Array<Recipient>> {
		return Promise.all(this.toRecipients().map((recipient) => recipient.resolve()))
	}

	ccRecipients(): Array<ResolvableRecipient> {
		return this.getRecipientList(RecipientField.CC)
	}

	ccRecipientsResolved(): Promise<Array<Recipient>> {
		return Promise.all(this.ccRecipients().map((recipient) => recipient.resolve()))
	}

	bccRecipients(): Array<ResolvableRecipient> {
		return this.getRecipientList(RecipientField.BCC)
	}

	bccRecipientsResolved(): Promise<Array<Recipient>> {
		return Promise.all(this.bccRecipients().map((recipient) => recipient.resolve()))
	}

	replyTosResolved(): Promise<Array<Recipient>> {
		return Promise.all(this.replyTos.map((r) => r.resolve()))
	}

	setWaitUntilSync(waitUntilSync: boolean) {
		this.waitUntilSync = waitUntilSync
	}

	autosaveReady(): boolean {
		return !this.waitUntilSync || this.syncTracker.isSyncDone
	}

	async waitForSaveReady(): Promise<void> {
		if (this.waitUntilSync) {
			await this.syncTracker.waitSync()
		}
	}

	/**
	 * add a recipient to the recipient list without updating the saved state of the draft.
	 * if the recipient is already inserted, it will wait for it to resolve before returning.
	 *
	 * @returns whether the list was actually changed.
	 */
	private async insertRecipient(fieldType: RecipientField, { address, name, type, contact }: PartialRecipient): Promise<boolean> {
		let recipient = findRecipientWithAddress(this.getRecipientList(fieldType), address)
		// Only add a recipient if it doesn't exist
		if (!recipient) {
			recipient = this.recipientsModel.initialize({
				address,
				name,
				type,
				contact,
			})

			this.getRecipientList(fieldType).push(recipient)

			recipient.resolve().then(({ address, contact }) => {
				if (!this.passwords.has(address) && contact != null) {
					this.setPassword(address, contact.presharedPassword ?? "")
				} else {
					// always notify listeners after we finished resolving the recipient, even if email itself didn't change
					this.onMailChanged(null)
				}
			})
			await recipient.resolve()
			return true
		}
		await recipient.resolve()
		return false
	}

	/**
	 * Add a new recipient, this method resolves when the recipient resolves.
	 * will notify of a changed draft state after the recipient was inserted
	 */
	async addRecipient(fieldType: RecipientField, partialRecipient: PartialRecipient): Promise<void> {
		const wasAdded = await this.insertRecipient(fieldType, partialRecipient)
		this.markAsChangedIfNecessary(wasAdded)
	}

	/**
	 * Add multiple recipients.
	 */
	async addRecipients(recipients: { to: readonly PartialRecipient[]; cc: readonly PartialRecipient[]; bcc: readonly PartialRecipient[] }) {
		await Promise.all([
			promiseMap(recipients.to, (r) => this.addRecipient(RecipientField.TO, r)),
			promiseMap(recipients.cc, (r) => this.addRecipient(RecipientField.CC, r)),
			promiseMap(recipients.bcc, (r) => this.addRecipient(RecipientField.BCC, r)),
		])
	}

	getRecipient(type: RecipientField, address: string): ResolvableRecipient | null {
		return findRecipientWithAddress(this.getRecipientList(type), address)
	}

	moveRecipient(address: string, source: RecipientField, destination: RecipientField) {
		const recipient = this.getRecipient(source, address)
		if (recipient == null || source === destination) {
			return
		}
		if (this.getRecipient(destination, address) == null) {
			this.getRecipientList(destination).push(recipient)
		}
		this.removeRecipient(recipient, source)
		this.onMailChanged(null)
	}

	removeRecipientByAddress(address: string, recipientFields: RecipientField[], notify: boolean = true) {
		for (const recipientField of recipientFields) {
			const recipient = findRecipientWithAddress(this.getRecipientList(recipientField), address)
			if (recipient) {
				this.removeRecipient(recipient, recipientField)
			}
		}
	}

	/**
	 * remove recipient from the recipient list
	 * @return true if the recipient was removed
	 */
	removeRecipient(recipient: Recipient, type: RecipientField): boolean {
		const recipients = this.recipients.get(type) ?? []
		const cleanRecipientAddress = cleanMailAddress(recipient.address)
		const didRemove = findAndRemove(recipients, (r) => cleanMailAddress(r.address) === cleanRecipientAddress)
		this.markAsChangedIfNecessary(didRemove)
		return didRemove
	}

	dispose() {
		this.eventController.removeEntityUpdatesListener(this.entityUpdatesListener)

		revokeInlineImages(this.loadedInlineImages)
	}

	/**
	 * @throws UserError in the case that any files were too big to attach. Small enough files will still have been attached
	 */
	getAttachments(): Array<Attachment> {
		return this.attachments
	}

	getRemovedInlineImages(): Array<Attachment> {
		return this.removedInlineImages
	}

	getNonInlineAttachmentsCids(): Set<string> {
		return this.nonInlineAttachmentsCids
	}

	/** @throws UserError in case files are too big to add */
	attachFiles(files: ReadonlyArray<Attachment>): void {
		let sizeLeft = MAX_ATTACHMENT_SIZE - this.attachments.reduce((total, file) => total + Number(file.size), 0)

		const sizeCheckResult = checkAttachmentSize(files, sizeLeft)

		this.attachments.push(...sizeCheckResult.attachableFiles)
		this.markAsChangedIfNecessary(sizeCheckResult.attachableFiles.length > 0)

		if (sizeCheckResult.tooBigFiles.length > 0) {
			throw new UserError(lang.makeTranslation("tooBigAttachment_msg", lang.get("tooBigAttachment_msg") + "\n" + sizeCheckResult.tooBigFiles.join("\n")))
		}
	}

	removeAttachment(file: Attachment): void {
		this.markAsChangedIfNecessary(remove(this.attachments, file))
	}

	getSenderName(): string {
		return getSenderName(this.mailboxProperties, this.senderAddress) ?? ""
	}

	getDraft(): Readonly<Mail> | null {
		return this.draft
	}

	private async updateDraft(body: string, attachments: ReadonlyArray<Attachment> | null, draft: Mail): Promise<Mail> {
		return this.mailFacade
			.updateDraft({
				subject: this.getSubject(),
				body: body,
				senderMailAddress: this.senderAddress,
				senderName: this.getSenderName(),
				toRecipients: await this.toRecipientsResolved(),
				ccRecipients: await this.ccRecipientsResolved(),
				bccRecipients: await this.bccRecipientsResolved(),
				attachments: attachments,
				confidential: this.isConfidential(),
				draft: draft,
			})
			.catch(
				ofClass(LockedError, (e) => {
					console.log("updateDraft: operation is still active", e)
					throw new UserError("operationStillActive_msg")
				}),
			)
			.catch(
				ofClass(NotFoundError, (e) => {
					console.log("draft has been deleted, creating new one")
					return this.createDraft(body, attachments, downcast(draft.method))
				}),
			)
	}

	private async createDraft(body: string, attachments: ReadonlyArray<Attachment> | null, mailMethod: MailMethod): Promise<Mail> {
		return this.mailFacade.createDraft({
			subject: this.getSubject(),
			bodyText: body,
			senderMailAddress: this.senderAddress,
			senderName: this.getSenderName(),
			toRecipients: await this.toRecipientsResolved(),
			ccRecipients: await this.ccRecipientsResolved(),
			bccRecipients: await this.bccRecipientsResolved(),
			conversationType: this.conversationType,
			previousMessageId: this.previousMessageId,
			attachments: attachments,
			confidential: this.isConfidential(),
			replyTos: await this.replyTosResolved(),
			method: mailMethod,
		})
	}

	isConfidential(): boolean {
		return this.confidential || !this.containsExternalRecipients()
	}

	isConfidentialExternal(): boolean {
		return this.confidential && this.containsExternalRecipients()
	}

	setConfidential(confidential: boolean): void {
		this.markAsChangedIfNecessary(this.confidential !== confidential)
		this.confidential = confidential
	}

	getSendAtDate(): Date | null {
		return this.sendAt
	}

	getAvailableEmailSignatures() {
		return this.emailSignatures.isLoaded() ? this.emailSignatures.getLoaded() : []
	}

	setDefaultSendAtDate(): void {
		let nextDay = new Date()
		nextDay.setDate(nextDay.getDate() + 1)
		nextDay.setHours(8)
		nextDay.setMinutes(0)
		nextDay.setSeconds(0, 0)
		this.setSendAtDate(nextDay)
	}

	setSendAtDate(newDate: Date | null): void {
		if (!this.sendAt) {
			// if there is no sendAt on the model, we need to set it
			this.sendAt = newDate
		} else if (newDate) {
			// if there is a sendAt on the model, we only change the date and make sure to not overwrite the time
			newDate.setHours(this.sendAt.getHours())
			newDate.setMinutes(this.sendAt.getMinutes())
			newDate.setSeconds(0, 0)
			// we reassign sendAt instead of just mutating the date so the DatePicker's inputText is updated
			this.sendAt = newDate
		} else {
			// if there is not a sendAt to update, we want to set the sendAt on the model to null
			this.sendAt = null
		}
	}

	setSendAtTime(sendAt: Time): void {
		this.sendAt?.setHours(sendAt.hour)
		this.sendAt?.setMinutes(sendAt.minute)
	}

	getSendAtStatus(): SendAtStatus {
		if (this.sendAt == null) {
			return SendAtStatus.NotSet
		}

		const nowMillis = new Date().getTime()
		if (this.sendAt.getTime() < nowMillis + TimeConstants.minutesToMillis(SEND_LATER_MIN_MINUTES_IN_FUTURE)) {
			return SendAtStatus.InThePast
		} else if (this.sendAt.getTime() > nowMillis + TimeConstants.daysToMillis(SEND_LATER_MAX_DAYS_IN_FUTURE)) {
			return SendAtStatus.TooFarInTheFuture
		} else {
			return SendAtStatus.WithinRange
		}
	}

	containsExternalRecipients(): boolean {
		return this.allRecipients().some((r) => r.type === RecipientType.EXTERNAL)
	}

	getExternalRecipients(): Array<Recipient> {
		return this.allRecipients().filter((r) => r.type === RecipientType.EXTERNAL)
	}

	getWaitMessage(): TranslationKey {
		if (this.sendAt != null) {
			return "scheduling_msg"
		} else if (this.isConfidential()) {
			return "sending_msg"
		} else {
			return "sendingUnencrypted_msg"
		}
	}

	/**
	 * @reject {RecipientsNotFoundError}
	 * @reject {TooManyRequestsError}
	 * @reject {AccessBlockedError}
	 * @reject {FileNotFoundError}
	 * @reject {PreconditionFailedError}
	 * @reject {LockedError}
	 * @reject {UserError}
	 * @param mailMethod
	 * @param tooManyRequestsError
	 * @param sendAt Schedule send at a specific date and time
	 * @return true if the send was completed, false if it was aborted (by getConfirmation returning false)
	 */
	async send(
		mailMethod: MailMethod,
		getConfirmation: (arg0: MaybeTranslation) => Promise<boolean> = (_) => Promise.resolve(true),
		waitHandler: (arg0: MaybeTranslation, arg1: Promise<SendMailResult>) => Promise<unknown> = (_, p) => p,
		sendAt: Date | null = null,
		tooManyRequestsError: TranslationKey = "tooManyMails_msg",
		allowUndo: boolean = false,
	): Promise<SendMailResult> {
		// To avoid parallel invocations do not do anything async here that would later execute the sending.
		// It is fine to wait for getConfirmation() because it is modal and will prevent the user from triggering multiple sends.
		// If you need to do something async here put it into `asyncSend`
		//
		// You can't rely on resolved recipients here, only after waitForResolvedRecipients() inside asyncSend()!
		this.onBeforeSend()

		if (this.toRecipients().length === 0 && this.ccRecipients().length === 0 && this.bccRecipients().length === 0) {
			throw new UserError("noRecipients_msg")
		}

		const numVisibleRecipients = this.toRecipients().length + this.ccRecipients().length

		// Many recipients is a warning
		if (numVisibleRecipients >= TOO_MANY_VISIBLE_RECIPIENTS && !(await getConfirmation("manyRecipients_msg"))) {
			return {
				success: false,
				sendJob: null,
			}
		}

		// Empty subject is a warning
		if (this.getSubject().length === 0 && !(await getConfirmation("noSubject_msg"))) {
			return {
				success: false,
				sendJob: null,
			}
		}

		if (this.allRecipients().length === 1 && this.allRecipients()[0].address.toLowerCase().trim() === "approval@tutao.de") {
			await this.sendApprovalMail(this.getBody())
			await this.clearLocalAutosave() // because this approval mail is "sent" in an odd way, it will not clear the local autosave
			return {
				success: true,
				sendJob: null,
			}
		}

		const asyncSend = async () => {
			// The next check depends on contacts being available
			// So we need to wait for our recipients here
			const recipients = await this.waitForResolvedRecipients()

			// No password in external confidential mail is an error
			if (this.isConfidentialExternal() && this.getExternalRecipients().some((r) => !this.getPassword(r.address))) {
				throw new UserError("noPreSharedPassword_msg")
			}

			// Weak password is a warning
			if (this.isConfidentialExternal() && this.hasInsecurePasswords() && !(await getConfirmation("presharedPasswordNotStrongEnough_msg"))) {
				return {
					success: false,
					sendJob: null,
				}
			}

			// The draft might have been moved, sent, or scheduled from another client
			// So load up-to-date mail when checking if a new draft is needed
			if (this.hasMailChanged() || this.draft == null || (await this.needNewDraft(await this.entity.load(MailTypeRef, this.draft._id)))) {
				// Don't save unnecessarily.
				await this.saveDraft(mailMethod)
			}

			await this.updateContacts(recipients)
			const sendReturn = await this.mailFacade.sendDraft(
				assertNotNull(this.draft, "draft was null?"),
				recipients,
				this.selectedNotificationLanguage,
				sendAt,
				allowUndo,
			)
			await this.clearLocalAutosave() // no need to keep a local copy of a draft of an email that was sent
			if (!allowUndo || sendReturn.sendJob == null) {
				// when allowing undo, only update after mail was actually sent
				await this.updatePreviousMail()
			}
			this.updateExternalLanguage()
			return {
				success: true,
				sendJob: sendReturn.sendJob,
			}
		}

		let oldApprovalStatus = ApprovalStatus.REGISTRATION_APPROVED
		if (this.logins.getUserController().isInternalUser()) {
			const { getCustomerApprovalStatus } = await import("../subscription/utils/SubscriptionUtils")
			// external users are not authorized to load the customer
			const customer = await this.logins.getUserController().reloadCustomer(CacheMode.ReadOnly)
			oldApprovalStatus = getCustomerApprovalStatus(customer)
		}

		const sendPromise = asyncSend()

		return waitHandler(this.getWaitMessage(), sendPromise)
			.then(() => sendPromise, undefined)
			.catch(
				ofClass(LockedError, () => {
					throw new UserError("operationStillActive_msg")
				}),
			) // catch all of the badness
			.catch(
				ofClass(RecipientNotResolvedError, () => {
					throw new UserError("tooManyAttempts_msg")
				}),
			)
			.catch(
				ofClass(RecipientsNotFoundError, (e) => {
					if (mailMethod === MailMethod.ICAL_CANCEL) {
						// in case of calendar event termination we will remove invalid recipients and then delete the event without sending updates
						throw e
					} else {
						let invalidRecipients = e.message
						throw new UserError(
							lang.makeTranslation(
								"error_msg",
								lang.get("tutanotaAddressDoesNotExist_msg") + " " + lang.get("invalidRecipients_msg") + "\n" + invalidRecipients,
							),
						)
					}
				}),
			)
			.catch(
				ofClass(TooManyRequestsError, () => {
					throw new UserError(tooManyRequestsError)
				}),
			)
			.catch(
				ofClass(AccessBlockedError, async (e) => {
					if (oldApprovalStatus === ApprovalStatus.REGISTRATION_APPROVED) {
						// we were JUST blocked, most likely becaus the mail looks like spam.
						let dialog = new Dialog(DialogType.Alert, {
							view(): Children {
								return [
									m(
										".dialog-max-height.dialog-contentButtonsBottom.text-break.text-prewrap.selectable.scroll",
										{
											"data-testid": "loginAbuseDetectedAttachFile_msg",
										},
										[
											m(".text-break.selectable", lang.getTranslationText("loginAbuseDetected_msg")),
											m(".text-break.selectable.mt-8", lang.getTranslationText("loginAbuseDetectedAttachFile_msg")),
										],
									),
									m(
										".flex-center.dialog-buttons",
										m(Button, {
											label: "ok_action",
											click: () => dialog.close(),
											type: ButtonType.Primary,
										}),
									),
								]
							},
						})
						dialog.show()
						console.log("could not send mail (blocked access)", e)
						await new Promise<void>((resolve) => dialog.setCloseHandler(resolve))
					} else {
						await checkApprovalStatus(this.logins, true)
					}
					return {
						success: false,
						sendJob: null,
					}
				}),
			)
			.catch(
				ofClass(FileNotFoundError, () => {
					throw new UserError("couldNotAttachFile_msg")
				}),
			)
			.catch(
				ofClass(PreconditionFailedError, (e) => {
					if (e.data?.includes("send_mail.too_many_attachments")) {
						throw new UserError("tooManyAttachments_msg")
					} else {
						throw new UserError("operationStillActive_msg")
					}
				}),
			)
			.catch(
				ofClass(KeyVerificationMismatchError, async (e) => {
					const failedRecipients: ResolvableRecipient[] = []

					// Mark all recipients that have a KeyVerificationMismatch after hitting "Send"
					for (const recipient of this.allRecipients()) {
						if (contains(e.data, recipient.address)) {
							await recipient.markAsKeyVerificationMismatch()
							failedRecipients.push(recipient)
						}
					}

					import("../settings/keymanagement/KeyVerificationRecoveryDialog.js").then(({ showMultiRecipientsKeyVerificationRecoveryDialog }) =>
						showMultiRecipientsKeyVerificationRecoveryDialog(failedRecipients),
					)

					return {
						success: false,
						sendJob: null,
					}
				}),
			)
	}

	/**
	 * Whether any of the external recipients have an insecure password.
	 * We don't consider empty passwords, because an empty password will disallow and encrypted email from sending, whereas an insecure password
	 * can still be used
	 * @returns {boolean}
	 */
	hasInsecurePasswords(): boolean {
		const minimalPasswordStrength = this.allRecipients()
			.filter((r) => this.getPassword(r.address) !== "")
			.reduce((min, recipient) => Math.min(min, this.getPasswordStrength(recipient)), PASSWORD_MIN_SECURE_VALUE)
		return !isSecurePassword(minimalPasswordStrength)
	}

	saveDraft(mailMethod: MailMethod): Promise<void> {
		if (this.currentSavePromise == null) {
			this.currentSavePromise = Promise.resolve().then(async () => {
				try {
					await this.doSaveDraft(mailMethod)
				} finally {
					// If there is an error, we still need to reset currentSavePromise
					this.currentSavePromise = null
				}
				if (this.hasMailChanged() && this.doSaveAgain) {
					this.doSaveAgain = false
					await this.saveDraft(mailMethod)
				}
			})
		} else {
			this.doSaveAgain = true
		}

		return this.currentSavePromise
	}

	isSaving(): boolean {
		return this.currentSavePromise != null
	}

	/**
	 * Saves the draft.
	 * @param mailMethod
	 * @returns {Promise} When finished.
	 * @throws FileNotFoundError when one of the attachments could not be opened
	 * @throws PreconditionFailedError when the draft is locked
	 */
	private async doSaveDraft(mailMethod: MailMethod): Promise<void> {
		if (this.initialized == null) {
			throw new ProgrammingError("init for SendMailModel was not called")
		}
		await this.initialized
		try {
			// We also want to create new drafts for drafts edited from trash or spam folder
			const body = await this.getSanitizedBody()

			this._draftSavedRecently = true
			this.waitUntilSync = false

			// the draft might have been moved, sent, or scheduled from another client.
			// Load up-to-date mail when checking if a new draft is needed
			const upToDateDraft = this.draft && (await this.entity.load(MailTypeRef, this.draft._id))
			const needsNewDraft = upToDateDraft == null || (await this.needNewDraft(upToDateDraft))
			// the sender was changed to an address of another mailbox, the draft must be moved there
			const draftInOtherMailbox =
				upToDateDraft != null && !isSameId(idToElementId(assertNotNull(upToDateDraft._ownerGroup)), this.mailboxDetails.mailGroup._id)
			if (needsNewDraft || draftInOtherMailbox) {
				// when moving, existing attachments must be re-attached to the new draft, so we cannot skip them
				this.draft = await this.createDraft(body, this.attachments, mailMethod)
				if (draftInOtherMailbox && !needsNewDraft) {
					await this.mailFacade.simpleMoveMails([upToDateDraft._id], MailSetKind.TRASH)
					await this.mailFacade.deleteMails([upToDateDraft._id], null)
				}
			} else {
				this.draft = await this.updateDraft(body, this.attachments, upToDateDraft)
			}

			const attachmentIds = await this.mailFacade.getAttachmentIds(this.draft)
			const newAttachments = await promiseMap(attachmentIds, (fileId) => this.entity.load<File>(FileTypeRef, fileId), {
				concurrency: 5,
			})

			this.attachments = [] // attachFiles will push to existing files but we want to overwrite them
			this.attachFiles(newAttachments)

			// Allow any changes that might occur while the mail is being saved to be accounted for
			// if saved is called before this has completed
			this.setMailSavedAt(this.dateProvider.now())
			this.mailRemotelyUpdatedAt = this.mailSavedAt
		} catch (e) {
			if (e instanceof PayloadTooLargeError) {
				throw new UserError("requestTooLarge_msg")
			} else if (e instanceof MailBodyTooLargeError) {
				throw new UserError("mailBodyTooLarge_msg")
			} else if (e instanceof FileNotFoundError) {
				throw new UserError("couldNotAttachFile_msg")
			} else if (e instanceof PreconditionFailedError) {
				throw new UserError("operationStillActive_msg")
			} else {
				throw e
			}
		}
	}

	private async getSanitizedBody(): Promise<string> {
		const unsanitized_body = this.getBody()

		const { getHtmlSanitizer } = await import("../misc/HtmlSanitizer.js")
		return getHtmlSanitizer().sanitizeHTML(unsanitized_body, {
			// store the draft always with external links preserved. this reverts
			// the draft-src and draft-srcset attribute stow.
			blockExternalContent: false,
			// since we're not displaying this, this is fine.
			allowRelativeLinks: true,
			// do not touch inline images, we just want to store this.
			usePlaceholderForInlineImages: false,
		}).html
	}

	private sendApprovalMail(body: string): Promise<unknown> {
		const listId = "---------c--"
		const m = createApprovalMail({
			text: `Subject: ${this.getSubject()}<br>${body}`,
			date: null,
			range: null,
			customer: null,
		})
		m._id = [listId, stringToBase64UrlCustomId(this.senderAddress)]
		m._ownerGroup = this.user().user.userGroup.group
		return this.entity.setup(listId, m).catch(ofClass(NotAuthorizedError, (e) => console.log("not authorized for approval message")))
	}

	getAvailableNotificationTemplateLanguages(): Array<Language> {
		return this.availableNotificationTemplateLanguages
	}

	getSelectedNotificationLanguageCode(): string {
		return this.selectedNotificationLanguage
	}

	setSelectedNotificationLanguageCode(code: string) {
		this.markAsChangedIfNecessary(this.selectedNotificationLanguage !== code)
		this.selectedNotificationLanguage = code
		this.markAsChangedIfNecessary(true)
	}

	private updateExternalLanguage() {
		let props = this.user().props

		if (props.notificationMailLanguage !== this.selectedNotificationLanguage) {
			props.notificationMailLanguage = this.selectedNotificationLanguage

			this.entity.update(props)
		}
	}

	updatePreviousMail(): Promise<void> {
		if (this.previousMail) {
			if (this.previousMail.replyType === ReplyType.NONE && this.conversationType === ConversationType.REPLY) {
				this.previousMail.replyType = ReplyType.REPLY
			} else if (this.previousMail.replyType === ReplyType.NONE && this.conversationType === ConversationType.FORWARD) {
				this.previousMail.replyType = ReplyType.FORWARD
			} else if (this.previousMail.replyType === ReplyType.FORWARD && this.conversationType === ConversationType.REPLY) {
				this.previousMail.replyType = ReplyType.REPLY_FORWARD
			} else if (this.previousMail.replyType === ReplyType.REPLY && this.conversationType === ConversationType.FORWARD) {
				this.previousMail.replyType = ReplyType.REPLY_FORWARD
			} else {
				return Promise.resolve()
			}

			return this.entity.update(this.previousMail).catch(ofClass(NotFoundError, noOp))
		} else {
			return Promise.resolve()
		}
	}

	/**
	 * If contacts have had their passwords changed, we update them before sending
	 */
	private async updateContacts(resolvedRecipients: Recipient[]): Promise<any> {
		for (const { address, contact, type } of resolvedRecipients) {
			if (contact == null) {
				continue
			}

			const isExternalAndConfidential = type === RecipientType.EXTERNAL && this.isConfidential()

			if (!contact._id && (!this.user().props.noAutomaticContacts || isExternalAndConfidential)) {
				if (isExternalAndConfidential) {
					contact.presharedPassword = this.getPassword(address).trim()
				}

				const listId = await this.contactModel.getContactListId()
				await this.entity.setup(listId, contact)
			} else if (contact._id && isExternalAndConfidential && contact.presharedPassword !== this.getPassword(address).trim()) {
				contact.presharedPassword = this.getPassword(address).trim()
				await this.entity.update(contact)
			}
		}
	}

	allRecipients(): ReadonlyArray<ResolvableRecipient> {
		return this.toRecipients().concat(this.ccRecipients()).concat(this.bccRecipients())
	}

	/**
	 * Makes sure the recipient type and contact are resolved.
	 */
	async waitForResolvedRecipients(): Promise<Recipient[]> {
		await this.recipientsResolved.getAsync()
		return Promise.all(this.allRecipients().map((recipient) => recipient.resolve())).catch(
			ofClass(TooManyRequestsError, () => {
				throw new RecipientNotResolvedError("")
			}),
		)
	}

	async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		for (const update of updates) {
			const { operation, instanceId, instanceListId } = update
			let contactId: IdTuple = [neverNull(instanceListId), instanceId]
			let changed = false

			if (isUpdateForTypeRef(ContactTypeRef, update)) {
				await this.recipientsResolved.getAsync()

				if (operation === OperationType.UPDATE) {
					const contact = await this.entity.load(ContactTypeRef, contactId)

					for (const fieldType of typedValues(RecipientField)) {
						const matching = this.getRecipientList(fieldType).filter(
							(recipient) => recipient.contact && isSameId(recipient.contact._id, contact._id),
						)
						for (const recipient of matching) {
							// if the mail address no longer exists on the contact then delete the recipient
							if (!contact.mailAddresses.some((ma) => cleanMatch(ma.address, recipient.address))) {
								changed = changed || this.removeRecipient(recipient, fieldType)
							} else {
								// else just modify the recipient
								recipient.setName(getContactDisplayName(contact))
								recipient.setContact(contact)
								changed = true
							}
						}
					}
				} else if (operation === OperationType.DELETE) {
					for (const fieldType of typedValues(RecipientField)) {
						const recipients = this.getRecipientList(fieldType)

						const toDelete = recipients.filter((recipient) => (recipient.contact && isSameId(recipient.contact._id, contactId)) || false)

						for (const r of toDelete) {
							changed = changed || this.removeRecipient(r, fieldType)
						}
					}
				}
			} else if (isUpdateForTypeRef(CustomerPropertiesTypeRef, update)) {
				await this.updateAvailableNotificationTemplateLanguages()
			} else if (isUpdateForTypeRef(MailboxPropertiesTypeRef, update) && operation === OperationType.UPDATE) {
				this.mailboxProperties = await this.entity.load(MailboxPropertiesTypeRef, idToElementId(update.instanceId))
			} else if (isUpdateForTypeRef(MailDetailsDraftTypeRef, update) && operation === OperationType.UPDATE && this.draft != null) {
				const mailDetailsDraftId = assertNotNull(this.draft.mailDetailsDraft)
				if (isSameSingleId(update.instanceId, elementIdPart(mailDetailsDraftId))) {
					if (this._draftSavedRecently) {
						this._draftSavedRecently = false
					} else {
						this.mailRemotelyUpdatedAt = this.dateProvider.now()

						// handle potentially receiving an update at the same time it was saved (to force a conflict state)
						if (this.mailRemotelyUpdatedAt <= this.mailSavedAt) {
							this.mailRemotelyUpdatedAt = this.mailSavedAt + 1
						}
						await this.makeLocalAutosave()
					}
				}
			} else if (isUpdateForTypeRef(GroupInfoTypeRef, update) && operation === OperationType.UPDATE) {
				if (isSameSingleId(getElementId(this.user().userGroupInfo), update.instanceId)) {
					const groupInfo = await this.entity.load(GroupInfoTypeRef, [assertNotNull(update.instanceListId), update.instanceId])
					if (!isAliasEnabledForGroupInfo(groupInfo, this.senderAddress)) {
						this.senderAddress = this.getDefaultSender()
					}
				}
			}
			if (isUpdateForTypeRef(CustomEmailSignatureTypeRef, update) || isUpdateForTypeRef(TutanotaPropertiesTypeRef, update)) {
				await this.emailSignatures.reload()
			}
			this.markAsChangedIfNecessary(changed)
		}
	}

	setOnBeforeSendFunction(fun: () => unknown) {
		this.onBeforeSend = fun
	}

	isUserPreviousSender(): boolean {
		if (!this.previousMail) return false

		return isUserEmail(this.logins, this.mailboxDetails, this.previousMail.sender.address)
	}

	setEmailTypeFromAttendeeStatus(attendeeStatus: CalendarAttendeeStatus) {
		switch (attendeeStatus) {
			case CalendarAttendeeStatus.ACCEPTED:
				this._emailType = EventInviteEmailType.REPLY_ACCEPT
				break
			case CalendarAttendeeStatus.DECLINED:
				this._emailType = EventInviteEmailType.REPLY_DECLINE
				break
			case CalendarAttendeeStatus.TENTATIVE:
				this._emailType = EventInviteEmailType.REPLY_TENTATIVE
				break
		}
	}

	get emailType() {
		if (!this._emailType) {
			throw new Error("Email type not set")
		}
		return this._emailType
	}

	isPlainTextMail() {
		return this.logins.getUserController().props.sendPlaintextOnly
	}
}

/**
 * deduplicate a list of recipients for insertion in any of the recipient fields
 * recipients are considered equal when their cleanMailAddress() is the same
 * returns the recipients with their original mail address
 *
 * unhandled edge case: it's possible to lose recipients that should be kept when
 * * the mail contains several recipients that have the same clean address (Bob@e.de and bob@e.de)
 * * the e.de mail server considers these distinct
 * * we hit "reply all"
 *
 */
function recipientsFilter(recipientList: ReadonlyArray<PartialRecipient>): Array<PartialRecipient> {
	// we pack each recipient along with its cleaned address, deduplicate the array by comparing cleaned and then unpack the original recipient
	// this prevents us from changing the values contained in the array and still keeps the cleanAddress calls out of the n^2 loop
	const cleanedList = recipientList
		.filter((r) => isMailAddress(r.address, false))
		.map((a) => ({
			recipient: a,
			cleaned: cleanMailAddress(a.address),
		}))
	return deduplicate(cleanedList, (a, b) => a.cleaned === b.cleaned).map((a) => a.recipient)
}

export interface SendMailResult {
	success: boolean
	sendJob: IdTuple | null
}
