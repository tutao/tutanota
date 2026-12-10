import { CustomerInfoTypeRef, GroupInfoTypeRef, SmtpToken, SmtpTokenTypeRef } from "@tutao/entities/sys"
import { elementIdPart, getElementId } from "@tutao/meta"
import { groupBy } from "@tutao/utils"
import { EntityClient } from "../../../../platform-kit/network/EntityClient"
import { LoginController } from "../../../common/api/main/LoginController"
import { SmtpTokenFacade } from "../../../common/api/worker/facades/lazy/SmtpTokenFacade"
import { EntityUpdateData, isUpdateFor, isUpdateForTypeRef } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { GroupType } from "../../../../entities/sys/Utils"
import { getEligibleSenderAddresses, resolveSmtpTokenStatus, SmtpMailbox, SmtpMailboxKind, SmtpSenderAddress, SmtpTokenStatus } from "./SmtpTokenUtils"

export const enum SmtpAvailability {
	Loading,
	/** SMTP sending is only available on paid plans */
	PaidPlanRequired,
	Available,
}

export type SmtpTokenRow = {
	token: SmtpToken
	mailbox: SmtpMailbox | null
	status: SmtpTokenStatus
}

export type SmtpTokenGroup = {
	/** element id of the group info of the mailbox */
	groupInfoId: Id
	mailbox: SmtpMailbox | null
	rows: Array<SmtpTokenRow>
}

export class SmtpTokenSettingsModel {
	private _availability: SmtpAvailability = SmtpAvailability.Loading
	private tokens: Array<SmtpToken> = []
	private mailboxes: Array<SmtpMailbox> = []

	constructor(
		private readonly entityClient: EntityClient,
		private readonly logins: LoginController,
		readonly smtpTokenFacade: SmtpTokenFacade,
		private readonly onChange: () => unknown,
	) {}

	get availability(): SmtpAvailability {
		return this._availability
	}

	async init(): Promise<void> {
		this.updateAvailability()
		if (this._availability === SmtpAvailability.Available) {
			await Promise.all([this.loadMailboxes(), this.loadTokens()])
		}
		this.onChange()
	}

	getTokenGroups(): Array<SmtpTokenGroup> {
		// group info element ids are unique across the user and team group info lists
		const mailboxByGroupInfoId = new Map(this.mailboxes.map((mailbox) => [getElementId(mailbox.groupInfo), mailbox]))
		const tokensByGroupInfo = groupBy(this.tokens, (token) => elementIdPart(token.groupInfo))
		const groups: Array<SmtpTokenGroup> = Array.from(tokensByGroupInfo.entries()).map(([groupInfoId, tokens]) => {
			const mailbox = mailboxByGroupInfoId.get(groupInfoId) ?? null
			return {
				groupInfoId,
				mailbox,
				rows: tokens
					.map((token) => ({ token, mailbox, status: resolveSmtpTokenStatus(token, mailbox) }))
					.sort((a, b) => a.token.name.localeCompare(b.token.name)),
			}
		})
		// personal mailboxes first, then shared mailboxes, then mailboxes we could not find anymore
		const kindOrder = (group: SmtpTokenGroup) => (group.mailbox == null ? 2 : group.mailbox.kind === SmtpMailboxKind.Personal ? 0 : 1)
		return groups.sort((a, b) => kindOrder(a) - kindOrder(b))
	}

	getEligibleSenderAddresses(): Array<SmtpSenderAddress> {
		return getEligibleSenderAddresses(this.mailboxes)
	}

	async entityEventsReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		let reloadTokens = false
		let reloadMailboxes = false
		let updateAvailability = false
		for (const update of updates) {
			if (isUpdateForTypeRef(SmtpTokenTypeRef, update)) {
				reloadTokens = true
			} else if (isUpdateForTypeRef(CustomerInfoTypeRef, update)) {
				// the plan might have changed
				updateAvailability = true
			} else if (isUpdateForTypeRef(GroupInfoTypeRef, update)) {
				const mailbox = this.mailboxes.find((mb) => isUpdateFor(mb.groupInfo, update))
				if (mailbox) {
					mailbox.groupInfo = await this.entityClient.load(GroupInfoTypeRef, mailbox.groupInfo._id)
				} else {
					// a new user or shared mailbox might have been created
					reloadMailboxes = true
				}
			}
		}
		if (updateAvailability) {
			const wasAvailable = this._availability === SmtpAvailability.Available
			this.updateAvailability()
			if (!wasAvailable && this._availability === SmtpAvailability.Available) {
				reloadTokens = true
				reloadMailboxes = true
			}
		}
		if (this._availability === SmtpAvailability.Available) {
			await Promise.all([reloadMailboxes ? this.loadMailboxes() : null, reloadTokens ? this.loadTokens() : null])
		}
		this.onChange()
	}

	private updateAvailability(): void {
		this._availability = this.logins.getUserController().isPaidAccount() ? SmtpAvailability.Available : SmtpAvailability.PaidPlanRequired
	}

	private async loadTokens(): Promise<void> {
		this.tokens = await this.smtpTokenFacade.loadTokens()
	}

	private async loadMailboxes(): Promise<void> {
		const customer = await this.logins.getUserController().reloadCustomer()
		const [userGroupInfos, teamGroupInfos] = await Promise.all([
			this.entityClient.loadAll(GroupInfoTypeRef, customer.userGroups),
			this.entityClient.loadAll(GroupInfoTypeRef, customer.teamGroups),
		])
		const personalMailboxes: Array<SmtpMailbox> = userGroupInfos.map((groupInfo) => ({ groupInfo, kind: SmtpMailboxKind.Personal }))
		const sharedMailboxes: Array<SmtpMailbox> = teamGroupInfos
			.filter((groupInfo) => groupInfo.groupType === GroupType.Mail)
			.map((groupInfo) => ({ groupInfo, kind: SmtpMailboxKind.Shared }))
		this.mailboxes = [...personalMailboxes, ...sharedMailboxes]
	}
}
