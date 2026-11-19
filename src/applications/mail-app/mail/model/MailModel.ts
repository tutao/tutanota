import Stream from "mithril/stream"
import stream from "mithril/stream"
import { MailboxCounters, MailboxDetail, MailboxModel } from "../../../common/mailFunctionality/MailboxModel.js"
import { FolderSystem } from "../../../common/api/common/mail/FolderSystem.js"
import {
	assertNotNull,
	collectToMap,
	getFirstOrThrow,
	groupBy,
	groupByAndMap,
	isNotNull,
	lazyAsync,
	lazyMemoized,
	Nullable,
	ofClass,
	promiseMap,
	splitInChunks,
} from "../../../../platform-kit/utils"
import { CUSTOM_MIN_ID, elementIdPart, elementIdToId, getElementId, idToElementId, isSameId, listIdPart, OperationType } from "../../../../platform-kit/meta"
import { EnvProvider, FeatureType, ProgrammingError, TutanotaError } from "../../../../platform-kit/app-env"

import m from "mithril"
import { Notifications, NotificationType } from "../../../../ui/Notifications.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { isExpectedErrorForSynchronization, NotAuthorizedError, NotFoundError, PreconditionFailedError } from "../../../../platform-kit/rest-client/error"
import { UserError } from "../../../common/api/main/UserError.js"
import { EventController } from "../../../common/api/main/EventController.js"
import { WebsocketConnectivityModel } from "../../../common/misc/WebsocketConnectivityModel.js"
import { EntityClient } from "../../../../platform-kit/network/EntityClient.js"
import { LoginController } from "../../../common/api/main/LoginController.js"
import { MailFacade } from "../../../common/api/worker/facades/lazy/MailFacade.js"
import { assertSystemFolderOfType } from "./MailUtils.js"
import { ProcessInboxHandler } from "./ProcessInboxHandler"
import { BulkMailLoader, MailsMaybeWithDetails } from "../../workerUtils/index/BulkMailLoader"
import {
	createCompanyEmailSignatureValues,
	Mail,
	MailboxGroupRoot,
	MailboxProperties,
	MailSet,
	MailSetEntryTypeRef,
	MailSetTypeRef,
	MailTypeRef,
	MovedMails,
	TutanotaPropertiesTypeRef,
} from "@tutao/entities/tutanota"
import {
	EmailSignatureType,
	MailReportType,
	MailSetKind,
	MAX_NBR_OF_MAILS_SYNC_OPERATION,
	ReportMovedMailsType,
	SystemFolderType,
} from "../../../../entities/tutanota/Utils"
import { isLabel, SimpleMoveMailTarget } from "../MailUtils"
import { EntityUpdateData, isUpdateForTypeRef, ListenerPriority } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { WebsocketCounterData } from "@tutao/entities/sys"
import { DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, EntityRestClientLoadOptions } from "../../../../platform-kit/instance-pipeline/RestClientOptions"
import type { InboxRuleModel } from "./InboxRuleModel"
import { Singletons } from "../../../../platform-kit/singletons/singleton"

interface MailboxSets {
	folders: FolderSystem
	/** a map from element id to the mail set */
	labels: ReadonlyMap<Id, MailSet>
	scheduledFolder: MailSet | null
	labelFolderSystem: FolderSystem
}

export const enum LabelState {
	/** Label was applied to all emails*/
	Applied,
	/** Label was applied to some of the emails but not to others*/
	AppliedToSome,
	/** Label was applied to none of the emails */
	NotApplied,
}

export const enum MoveMode {
	Mails,
	Conversation,
}

export class MailModel {
	readonly mailboxCounters: Stream<MailboxCounters> = stream({})
	/**
	 * map from mailbox mailSets list to folder system
	 */
	private mailSets: Map<Id, MailboxSets> = new Map()

	#indexingSupported: boolean = true
	get indexingSupported(): boolean {
		return this.#indexingSupported
	}

	constructor(
		private readonly notifications: Notifications,
		private readonly mailboxModel: MailboxModel,
		private readonly eventController: EventController,
		private readonly entityClient: EntityClient,
		private readonly logins: LoginController,
		private readonly mailFacade: MailFacade,
		private readonly connectivityModel: WebsocketConnectivityModel | null,
		private readonly processInboxHandler: lazyAsync<ProcessInboxHandler>,
		private readonly bulkMailLoader: BulkMailLoader,
		private readonly inboxRuleModel: lazyAsync<InboxRuleModel>,
		private readonly registerIndexingNotAvailableHandler: (handler: () => unknown) => unknown,
	) {}

	// only init listeners once
	private readonly initListeners = lazyMemoized(() => {
		this.eventController.addEntityUpdatesListener({
			id: "MailModel",
			onEntityUpdatesReceived: (updates, _) => this.onEntityUpdatesReceived(updates),
			priority: ListenerPriority.HIGH,
		})

		this.eventController.getCountersStream().map((update) => {
			this._mailboxCountersUpdates(update)
		})

		this.mailboxModel.mailboxDetails.map(() => {
			// this can cause little race between loading the mailSets but it should be fine
			this.loadMailSets().then((newFolders) => (this.mailSets = newFolders))
		})
	})

	async init(): Promise<void> {
		this.initListeners()
		this.mailSets = await this.loadMailSets()
		this.registerIndexingNotAvailableHandler(() => {
			this.#indexingSupported = false
		})
	}

	private async loadMailSets(): Promise<Map<Id, MailboxSets>> {
		const mailboxDetails = await this.mailboxModel.getMailboxDetails()

		const tempFolders = new Map<Id, MailboxSets>()
		let lastCaughtRestError: TutanotaError | null = null

		for (let detail of mailboxDetails) {
			const foldersRef = detail.mailbox.mailSets
			if (foldersRef != null) {
				let mailSets: MailSet[]
				try {
					mailSets = await this.loadMailSetsForListId(foldersRef.mailSets)
				} catch (e) {
					// This can happen on desktop/mobile if we lose a membership while we're not logged in.
					//
					// This occurs because LoginFacade will bypass cache to load the user, and this triggers deletion of
					// cached entities owned by groups that the user lost access to. As MailboxModel isn't immediately
					// updated (until finally receiving the entity event), it will still have an outdated list of
					// mailbox details (temporarily).
					if (e instanceof NotAuthorizedError || e instanceof NotFoundError) {
						console.warn(
							"Got",
							e.name,
							"when trying to load a mailbox",
							detail.mailbox._id,
							"(mailbox details in MailboxModel likely outdated due to group membership loss)",
						)
						lastCaughtRestError = e
						continue
					} else {
						throw e
					}
				}
				const labels = mailSets.filter(function (folder: MailSet): boolean {
					return isLabel(folder)
				})
				const labelsMap = collectToMap(labels, getElementId)

				const scheduledFolder = mailSets.find((set) => set.folderType === MailSetKind.SCHEDULED) ?? null
				const folderSystem = new FolderSystem(mailSets)
				const labelFolderSystem = new FolderSystem(labels, MailSetKind.LABEL)

				tempFolders.set(foldersRef._id, { folders: folderSystem, labels: labelsMap, scheduledFolder, labelFolderSystem: labelFolderSystem })
			}
		}

		// Only re-throw the caught error if we didn't get *any* mailboxes for some reason.
		if (tempFolders.size === 0 && lastCaughtRestError != null) {
			throw lastCaughtRestError
		}

		return tempFolders
	}

	private async loadMailSetsForListId(listId: Id): Promise<MailSet[]> {
		const folders = await this.entityClient.loadAll(MailSetTypeRef, listId)

		return folders.filter((f) => {
			// We do not show spam or archive for external users
			if (!this.logins.isInternalUserLoggedIn() && (f.folderType === MailSetKind.SPAM || f.folderType === MailSetKind.ARCHIVE)) {
				return false
			} else {
				return !(this.logins.isEnabled(FeatureType.InternalCommunication) && f.folderType === MailSetKind.SPAM)
			}
		})
	}

	private async getFolders(): Promise<Map<Id, MailboxSets>> {
		if (this.mailSets.size === 0) {
			return await this.loadMailSets()
		} else {
			return this.mailSets
		}
	}

	// visibleForTesting
	async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		for (const update of updates) {
			if (isUpdateForTypeRef(MailSetTypeRef, update)) {
				await this.init()
				m.redraw()
			} else if (isUpdateForTypeRef(MailTypeRef, update) && update.operation === OperationType.CREATE) {
				const mailId: IdTuple = [assertNotNull(update.instanceListId), update.instanceId]
				const mail = await this.loadMail(mailId)
				if (mail == null) {
					return
				}

				// check early to prevent loading the mailbox details
				if (!mail.processNeeded) {
					return
				}

				const sourceMailFolder = this.getMailFolderForMail(mail)
				if (sourceMailFolder == null) {
					return
				}

				const isLeaderClient = this.connectivityModel?.isLeader() ?? false
				const mailboxDetail = await this.getMailboxDetailsForMail(mail)
				const folderSystem = this.getFolderSystemByGroupId(assertNotNull(mail._ownerGroup))

				let targetFolder = sourceMailFolder
				if (this.isInternalUser() && mailboxDetail && folderSystem) {
					const processInboxHandler = await this.processInboxHandler()
					targetFolder = await processInboxHandler.handleIncomingMail(mail, sourceMailFolder, mailboxDetail, folderSystem, isLeaderClient)
				}
				if (Singletons.envProvider.isBrowser()) {
					this._showNotification(targetFolder, mail)
				}
			} else if (isUpdateForTypeRef(TutanotaPropertiesTypeRef, update)) {
				const tutanotaProperties = await this.entityClient.load(TutanotaPropertiesTypeRef, idToElementId(update.instanceId))
				if (tutanotaProperties.emailSignatureTypeForNewMails === EmailSignatureType.COMPANY && tutanotaProperties.companyEmailSignatureValues == null) {
					// setting up companyEmailSignaturesValues when admin configured a company signature
					tutanotaProperties.companyEmailSignatureValues = createCompanyEmailSignatureValues({
						name: this.logins.getUserController().userGroupInfo.name,
						email: this.logins.getUserController().userGroupInfo.mailAddress,
						mobileNumber: null,
						phoneNumber: null,
						address: null,
						role: null,
						department: null,
						custom1: null,
						custom2: null,
					})
					this.entityClient.update(tutanotaProperties)
				}
			}
		}
	}

	public async loadMail(mailId: IdTuple): Promise<Nullable<Mail>> {
		return await this.entityClient.load(MailTypeRef, mailId).catch((e) => {
			if (isExpectedErrorForSynchronization(e)) {
				console.log(`could not find mail ${JSON.stringify(mailId)}`)
				return null
			}
			throw e
		})
	}

	async getMailboxDetailsForMail(mail: Mail): Promise<MailboxDetail | null> {
		const detail = await this.mailboxModel.getMailboxDetailsForMailGroup(assertNotNull(mail._ownerGroup))
		if (detail == null) {
			console.warn("mailboxDetail for mail does not exist", mail)
		}
		return detail
	}

	async getMailboxDetailsForMailFolder(mailFolder: MailSet): Promise<MailboxDetail | null> {
		const detail = await this.mailboxModel.getMailboxDetailsForMailGroup(assertNotNull(mailFolder._ownerGroup))
		if (detail == null) {
			console.warn("mailbox detail for mail folder does not exist", mailFolder)
		}
		return detail
	}

	async getMailboxFoldersForMail(mail: Mail): Promise<FolderSystem | null> {
		const mailboxDetail = await this.getMailboxDetailsForMail(mail)
		if (mailboxDetail) {
			const folders = await this.getFolders()
			return folders.get(mailboxDetail.mailbox.mailSets._id)?.folders ?? null
		} else {
			return null
		}
	}

	async getMailboxFoldersForId(foldersId: Id): Promise<FolderSystem> {
		const folderStructures = await this.loadMailSets()
		const folderSystem = folderStructures.get(foldersId)?.folders
		if (folderSystem == null) {
			throw new ProgrammingError(`no folder system for folder id ${foldersId}`)
		}
		return folderSystem
	}

	async getMailboxLabelFoldersForId(foldersId: Id): Promise<FolderSystem> {
		const folderStructures = await this.loadMailSets()
		const folderSystem = folderStructures.get(foldersId)?.labelFolderSystem
		if (folderSystem == null) {
			throw new ProgrammingError(`no folder system for folder id ${foldersId}`)
		}
		return folderSystem
	}

	getMailFolderForMail(mail: Mail): MailSet | null {
		const folderSystem = this.getFolderSystemByGroupId(assertNotNull(mail._ownerGroup))
		if (folderSystem == null) return null

		return folderSystem.getFolderByMail(mail)
	}

	getFolderSystemByGroupId(groupId: Id): FolderSystem | null {
		return this.getMailSetsForGroup(groupId)?.folders ?? null
	}

	getLabelFolderSystemByGroupId(groupId: Id): FolderSystem | null {
		return this.getMailSetsForGroup(groupId)?.labelFolderSystem ?? null
	}

	getLabelsByGroupId(groupId: Id): ReadonlyMap<Id, MailSet> {
		return this.getMailSetsForGroup(groupId)?.labels ?? new Map()
	}

	/**
	 * @return all labels that could be applied to the {@param mails} with the state relative to {@param mails}.
	 */
	getLabelStatesForMails(mails: readonly Mail[]): {
		label: MailSet
		state: LabelState
	}[] {
		if (mails.length === 0) {
			return []
		}
		const labels = this.getLabelsByGroupId(assertNotNull(getFirstOrThrow(mails)._ownerGroup))
		const allUsedSets = new Map<Id, number>()
		for (const mail of mails) {
			for (const set of mail.sets) {
				const currentValue = allUsedSets.get(elementIdPart(set)) ?? 0
				allUsedSets.set(elementIdPart(set), currentValue + 1)
			}
		}

		return Array.from(labels.values()).map((label) => {
			const count = allUsedSets.get(getElementId(label)) ?? 0
			const state: LabelState = count === 0 ? LabelState.NotApplied : count === mails.length ? LabelState.Applied : LabelState.AppliedToSome
			return { label, state }
		})
	}

	getLabelsForMails(mails: readonly Mail[]): ReadonlyMap<Id, ReadonlyArray<MailSet>> {
		const labelsForMails = new Map<Id, MailSet[]>()
		for (const mail of mails) {
			labelsForMails.set(getElementId(mail), this.getLabelsForMail(mail))
		}

		return labelsForMails
	}

	/**
	 * @return labels that are currently applied to {@param mail}.
	 */
	getLabelsForMail(mail: Mail): MailSet[] {
		const groupLabels = this.getLabelsByGroupId(assertNotNull(mail._ownerGroup))
		return mail.sets.map((labelId) => groupLabels.get(elementIdPart(labelId))).filter(isNotNull)
	}

	private getMailSetsForGroup(groupId: Id): MailboxSets | null {
		const mailboxDetails = this.mailboxModel.mailboxDetails() || []
		const detail = mailboxDetails.find((md) => isSameId(idToElementId(groupId), md.mailGroup._id))
		const sets = detail?.mailbox?.mailSets._id
		if (sets == null) {
			return null
		}
		return this.mailSets.get(sets) ?? null
	}

	/**
	 * Move all given mails to the target folder kind in their respective mailbox(es)
	 *
	 * This will only work for mails in
	 * @param mails
	 * @param targetMailFolderKind
	 */
	async simpleMoveMails(mails: readonly IdTuple[], targetMailFolderKind: SimpleMoveMailTarget): Promise<MovedMails[]> {
		return await this.mailFacade.simpleMoveMails(mails, targetMailFolderKind)
	}

	getFolderExcludedFromMove(moveMode: MoveMode): SystemFolderType | null {
		return moveMode === MoveMode.Conversation ? MailSetKind.SENT : null
	}

	/**
	 * Move mails from {@param targetFolder} except those that are in {@param excludeMailSet}.
	 */
	async moveMails(mails: readonly IdTuple[], targetFolder: MailSet, moveMode: MoveMode): Promise<MovedMails[]> {
		const folderSystem = this.getFolderSystemByGroupId(assertNotNull(targetFolder._ownerGroup))
		if (folderSystem == null) {
			return []
		}

		const excludedFolderType = this.getFolderExcludedFromMove(moveMode)
		const excludeFolder = excludedFolderType != null ? assertNotNull(folderSystem.getSystemFolderByType(excludedFolderType))._id : null
		return await this.mailFacade.moveMails(mails, targetFolder._id, excludeFolder)
	}

	/**
	 * Finally deletes all given mails. Caller must ensure that all mails are in mailSets that allows final delete operation.
	 * @param mailIds mails to delete
	 * @param filterMailSet when set, only mails in the filterMailSet would be deleted
	 */
	async finallyDeleteMails(mailIds: readonly IdTuple[], filterMailSet: IdTuple | null): Promise<void> {
		await this.mailFacade.deleteMails(mailIds, filterMailSet)
	}

	/**
	 * Sends the given folder and all its descendants to the spam folder, reporting mails (if applicable) and removes any empty mailSets
	 */
	async sendFolderToSpam(folder: MailSet): Promise<void> {
		const mailboxDetail = await this.getMailboxDetailsForMailFolder(folder)
		if (mailboxDetail == null) {
			return
		}

		const folderSystem = this.getFolderSystemByGroupId(assertNotNull(folder._ownerGroup))
		if (folderSystem == null) return
		const deletedFolder = await this.removeAllEmpty(folderSystem, folder)
		if (!deletedFolder) {
			await this.deactivateInboxRulesOnFolderDeletion(folder)
			return this.mailFacade.updateMailFolderParent(folder, assertSystemFolderOfType(folderSystem, MailSetKind.SPAM)._id)
		}
	}

	async reportMails(reportType: MailReportType, mails: ReadonlyArray<Mail>): Promise<void> {
		if (!this.logins.isInternalUserLoggedIn()) {
			return
		}

		for (const mail of mails) {
			await this.mailFacade.reportMail(mail, reportType).catch(ofClass(NotFoundError, (e) => console.log("mail to be reported not found", e)))
		}
	}

	canManageLabels(): boolean {
		return this.isInternalUser()
	}

	canAssignLabels(): boolean {
		return this.isInternalUser()
	}

	isInternalUser(): boolean {
		return this.logins.getUserController().isInternalUser()
	}

	isExportingMailsAllowed(): boolean {
		return !this.logins.isEnabled(FeatureType.DisableMailExport)
	}

	/**
	 * @return true if the user is allowed to use conversation views (listing and viewing mails)
	 */
	canUseConversationView(): boolean {
		return this.isInternalUser()
	}

	async markMails(mails: readonly IdTuple[], unread: boolean): Promise<void> {
		await this.mailFacade.markMails(mails, unread)
	}

	async applyLabels(mails: readonly IdTuple[], addedLabels: readonly MailSet[], removedLabels: readonly MailSet[]): Promise<void> {
		const groupedByListIds = groupBy(mails, (mailId) => listIdPart(mailId))
		for (const [_, groupedMails] of groupedByListIds) {
			const mailChunks = splitInChunks(MAX_NBR_OF_MAILS_SYNC_OPERATION, groupedMails)
			for (const mailChunk of mailChunks) {
				await this.mailFacade.applyLabels(mailChunk, addedLabels, removedLabels)
			}
		}
	}

	_mailboxCountersUpdates(counters: WebsocketCounterData) {
		const normalized = this.mailboxCounters() || {}
		const group = normalized[counters.mailGroup] || {}
		for (const value of counters.counterValues) {
			group[value.counterId] = Number(value.count) || 0
		}
		normalized[counters.mailGroup] = group
		this.mailboxCounters(normalized)
	}

	_showNotification(folder: MailSet, mail: Mail) {
		this.notifications.showNotification(NotificationType.Mail, lang.get("newMails_msg"), {}, (_) => {
			m.route.set(`/mail/${getElementId(folder)}/${getElementId(mail)}`)
			window.focus()
		})
	}

	getCounterValue(folder: MailSet): Promise<number | null> {
		return this.getMailboxDetailsForMailFolder(folder)
			.then((mailboxDetails) => {
				if (mailboxDetails == null) {
					return null
				} else {
					const mailGroupCounter = this.mailboxCounters()[elementIdToId(mailboxDetails.mailGroup._id)]
					if (mailGroupCounter) {
						const counterId = getElementId(folder)
						return mailGroupCounter[counterId]
					} else {
						return null
					}
				}
			})
			.catch(() => null)
	}

	checkMailForPhishing(
		mail: Mail,
		links: Array<{
			href: string
			innerHTML: string
		}>,
	): Promise<boolean> {
		return this.mailFacade.checkMailForPhishing(mail, links)
	}

	/**
	 * Sends the given folder and all its descendants to the trash folder, removes any empty mailSets
	 */
	async trashFolderAndSubfolders(folder: MailSet): Promise<void> {
		const mailboxDetail = await this.getMailboxDetailsForMailFolder(folder)
		if (mailboxDetail == null) {
			return
		}
		const folderSystem = this.getFolderSystemByGroupId(assertNotNull(folder._ownerGroup))
		if (folderSystem == null) return

		const deletedFolder = await this.removeAllEmpty(folderSystem, folder)
		if (!deletedFolder) {
			await this.deactivateInboxRulesOnFolderDeletion(folder)
			const trash = assertSystemFolderOfType(folderSystem, MailSetKind.TRASH)
			return this.mailFacade.updateMailFolderParent(folder, trash._id)
		}
	}

	async setParentForFolder(folder: MailSet, newParentId: IdTuple) {
		return this.mailFacade.updateMailFolderParent(folder, newParentId)
	}

	/**
	 * This is called when moving a folder to SPAM or TRASH, which do not allow empty mailSets (since only mailSets that contain mail are allowed)
	 */
	private async removeAllEmpty(folderSystem: FolderSystem, folder: MailSet): Promise<boolean> {
		// sort descendants deepest first so that we can clean them up before checking their ancestors
		const descendants = folderSystem.getDescendantFoldersOfParent(folder._id).sort((l, r) => r.level - l.level)

		// we completely delete empty mailSets
		let someNonEmpty = false
		// we don't update folder system quickly enough so we keep track of deleted mailSets here and consider them "empty" when all their children are here
		const deleted = new Set<Id>()
		for (const descendant of descendants) {
			if (
				(await this.isEmptyFolder(descendant.mailSet)) &&
				folderSystem.getCustomFoldersOfParent(descendant.mailSet._id).every((f) => deleted.has(getElementId(f)))
			) {
				deleted.add(getElementId(descendant.mailSet))
				await this.finallyDeleteCustomMailFolder(descendant.mailSet)
			} else {
				someNonEmpty = true
			}
		}
		if (
			(await this.isEmptyFolder(folder)) &&
			folderSystem.getCustomFoldersOfParent(folder._id).every((f) => deleted.has(getElementId(f))) &&
			!someNonEmpty
		) {
			await this.finallyDeleteCustomMailFolder(folder)
			return true
		} else {
			return false
		}
	}

	// Only load one mail, if there is even one we won't remove
	private async isEmptyFolder(descendant: MailSet) {
		return (await this.entityClient.loadRange(MailSetEntryTypeRef, descendant.entries, CUSTOM_MIN_ID, 1, false)).length === 0
	}

	public async finallyDeleteCustomMailFolder(folder: MailSet): Promise<void> {
		if (folder.folderType !== MailSetKind.CUSTOM && folder.folderType !== MailSetKind.IMPORTED) {
			throw new ProgrammingError("Cannot delete non-custom folder: " + String(folder._id))
		}

		await this.deactivateInboxRulesOnFolderDeletion(folder)
		return await this.mailFacade
			.deleteFolder(folder._id)
			.catch(ofClass(NotFoundError, () => console.log("mail folder already deleted")))
			.catch(
				ofClass(PreconditionFailedError, () => {
					throw new UserError("operationStillActive_msg")
				}),
			)
	}

	async fixupCounterForFolder(folder: MailSet, unreadMails: number) {
		const mailboxDetails = await this.getMailboxDetailsForMailFolder(folder)
		if (mailboxDetails) {
			await this.mailFacade.fixupCounterForFolder(elementIdToId(mailboxDetails.mailGroup._id), folder, unreadMails)
		}
	}

	async clearFolder(folder: MailSet): Promise<void> {
		await this.mailFacade.clearFolder(folder._id)
	}

	async serverUnsubscribe(mail: Mail, postUrl: string) {
		await this.mailFacade.unsubscribe(mail._id, postUrl)
	}

	async saveReportMovedMails(mailboxGroupRoot: MailboxGroupRoot, reportMovedMails: ReportMovedMailsType): Promise<MailboxProperties> {
		const mailboxProperties = await this.mailboxModel.loadOrCreateMailboxProperties(mailboxGroupRoot)
		mailboxProperties.reportMovedMails = reportMovedMails
		await this.entityClient.update(mailboxProperties)
		return mailboxProperties
	}

	/**
	 * Create a label (aka MailSet aka {@link MailSet} of kind {@link MailSetKind.LABEL}) for the group {@param mailGroupId}.
	 */
	async createLabel(mailGroupId: Id, labelData: { name: string; color: string; parentLabelId?: IdTuple }) {
		await this.mailFacade.createLabel(mailGroupId, labelData)
	}

	async updateLabel(label: MailSet, newData: { name: string; color: string; parentFolderId?: IdTuple }) {
		await this.mailFacade.updateLabel(label, newData.name, newData.color, newData.parentFolderId)
	}

	async deleteLabel(label: MailSet) {
		await this.deactivateInboxRulesOnLabelDeletion(label)
		await this.mailFacade.deleteLabel(label)
	}

	private async deactivateInboxRulesOnLabelDeletion(label: MailSet): Promise<void> {
		const labelSystem = this.getLabelFolderSystemByGroupId(assertNotNull(label._ownerGroup))
		if (labelSystem == null) {
			return
		}

		const descendants = labelSystem.getDescendantFoldersOfParent(label._id).map(({ mailSet }) => mailSet)
		const labels = [...descendants, label]

		const inboxRuleModel = await this.inboxRuleModel()
		await inboxRuleModel.deactivateInboxRulesThatReferenceLabels(labels)
	}

	private async deactivateInboxRulesOnFolderDeletion(folder: MailSet): Promise<void> {
		const folderSystem = this.getFolderSystemByGroupId(assertNotNull(folder._ownerGroup))
		if (folderSystem == null) {
			return
		}

		const descendants = folderSystem.getDescendantFoldersOfParent(folder._id).map(({ mailSet }) => mailSet)
		const folders = [...descendants, folder]

		const inboxRuleModel = await this.inboxRuleModel()
		await inboxRuleModel.deactivateInboxRulesThatReferenceFolders(folders)
	}

	async getMailSetById(folderElementId: Id): Promise<MailSet | null> {
		const folderStructures = await this.loadMailSets()
		for (const folders of folderStructures.values()) {
			const folder = folders.folders.getFolderById(folderElementId)
			if (folder) {
				return folder
			}

			const label = folders.labels.get(folderElementId)
			if (label) {
				return label
			}
		}
		return null
	}

	getImportedMailSets(): Array<MailSet> {
		return [...this.mailSets.values()].filter((f) => f.folders.importedMailSet).map((f) => f.folders.importedMailSet!)
	}

	/** Resolve conversation list ids to the IDs of mails in those conversations. */
	async resolveConversationsForMails(mails: readonly Mail[]): Promise<IdTuple[]> {
		return await this.mailFacade.resolveConversations(mails.map((m) => listIdPart(m.conversationEntry)))
	}

	async loadAllMails(mailIds: readonly IdTuple[]): Promise<Mail[]> {
		const mailIdsPerList = groupByAndMap(mailIds, listIdPart, elementIdPart)
		return (
			await promiseMap(mailIdsPerList, ([listId, elementIds]) => this.entityClient.loadMultiple(MailTypeRef, listId, elementIds), {
				concurrency: 2,
			})
		).flat()
	}

	async unscheduleMail(mail: Mail): Promise<void> {
		return await this.mailFacade.unscheduleMail(mail._id)
	}

	async loadMailDetails(
		mails: readonly Mail[],
		options: EntityRestClientLoadOptions = DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
	): Promise<MailsMaybeWithDetails> {
		return this.bulkMailLoader.loadMailDetails(mails, options)
	}

	async loadAllMailsWithDetails(mailIds: readonly IdTuple[]): Promise<MailsMaybeWithDetails> {
		const mails = await this.loadAllMails(mailIds)
		return this.loadMailDetails(mails)
	}
}
