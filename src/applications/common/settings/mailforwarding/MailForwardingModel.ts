import {
	createMailForwardingDeleteIn,
	createMailForwardingPostIn,
	createMailForwardingPutIn,
	createMailForwardingVerificationPostIn,
	createMailForwardingVerificationPutIn,
	MailboxGroupRoot,
	MailboxGroupRootTypeRef,
	MailForwardingDeleteIn,
	MailForwardingPostIn,
	MailForwardingPostOut,
	MailForwardingPutIn,
	MailForwardingRule,
	MailForwardingRuleTypeRef,
	MailForwardingService_DELETE,
	MailForwardingService_POST,
	MailForwardingService_PUT,
	MailForwardingVerificationPostIn,
	MailForwardingVerificationPostOut,
	MailForwardingVerificationPutIn,
	MailForwardingVerificationPutOut,
	MailForwardingVerificationService_POST,
	MailForwardingVerificationService_PUT,
} from "@tutao/entities/tutanota"
import { CustomerInfoTypeRef, CustomerServerPropertiesTypeRef, GroupInfo, GroupInfoTypeRef } from "@tutao/entities/sys"
import { MailForwardingRuleOrigin, MailForwardingRuleStatus, MailForwardingVerificationResult } from "../../../../entities/tutanota/Utils.js"
import { EntityClient } from "../../../../platform-kit/network/EntityClient.js"
import { IServiceExecutor } from "../../../../platform-kit/network/ServiceRequest.js"
import { CustomerFacade } from "../../api/worker/facades/lazy/CustomerFacade.js"
import { LoginController } from "../../api/main/LoginController.js"
import { EventController } from "../../api/main/EventController.js"
import { getCustomMailDomains } from "../../api/common/utils/CustomerUtils.js"
import { isTutaMailAddress } from "../../mailFunctionality/SharedMailUtils.js"
import { getEnabledMailAddressesForGroupInfo } from "../../../../platform-kit/network/GroupUtils.js"
import { elementIdPart, idToElementId, isSameId, isSameSingleId, listIdPart, OperationType } from "@tutao/meta"
import { base64UrlCustomIdToString, lazyMemoized } from "@tutao/utils"
import { ProgrammingError } from "@tutao/app-env"
import { NotAuthorizedError, NotFoundError } from "@tutao/rest-client/error"
import { CryptoError } from "@tutao/crypto/error"
import {
	EntityUpdateData,
	EntityUpdatesListener,
	isUpdateFor,
	isUpdateForTypeRef,
	ListenerPriority,
} from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"

export const MAIL_FORWARDING_RESEND_COOLDOWN_MS = 60 * 1000
export const MAIL_FORWARDING_VERIFICATION_EXPIRY_MS = 15 * 60 * 1000

export interface MailForwardingMailboxTarget {
	readonly mailGroupId: Id
	groupInfo: GroupInfo
	/** User owning this mailbox (null for shared mailboxes) */
	readonly ownerUserId: Id | null
	/** Whether the owner user of this mailbox is a global admin */
	ownerIsAdmin: boolean
}

export interface CreateMailForwardingRuleResult {
	rule: MailForwardingRule
	nextResendAt: Date
}

/**
 * Extracts the source email address encoded in a MailForwardingRule's CustomId.
 */
export function getMailForwardingRuleSourceAddress(rule: MailForwardingRule): string {
	return base64UrlCustomIdToString(elementIdPart(rule._id))
}

function getRuleKey(id: IdTuple): string {
	return `${listIdPart(id)}/${elementIdPart(id)}`
}

/**
 * Client-side state, authorization policy, and service orchestration model
 * for per-alias external email forwarding rules on a single mailbox.
 */
export class MailForwardingModel {
	private mailboxGroupRoot: MailboxGroupRoot | null = null
	private _rules: MailForwardingRule[] = []
	private rulesBySourceAddress: Map<string, MailForwardingRule> = new Map()
	private activeCustomDomains: Set<string> | null = null
	private _allowUserMailForwarding: boolean = false
	private _loaded: boolean = false
	private readonly nextResendAtByRuleKey: Map<string, Date> = new Map()
	private readonly listenerId: string

	private readonly entityUpdatesListener: EntityUpdatesListener

	readonly init: () => Promise<void> = lazyMemoized(async () => {
		this.eventController.addEntityUpdatesListener(this.entityUpdatesListener)
		await this.reload()
	})

	constructor(
		private readonly entityClient: EntityClient,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly customerFacade: CustomerFacade,
		private readonly logins: LoginController,
		private readonly eventController: EventController,
		private readonly target: MailForwardingMailboxTarget,
		private readonly redraw: () => unknown,
	) {
		this.listenerId = `MailForwardingModel:${target.mailGroupId}`
		this.entityUpdatesListener = {
			id: this.listenerId,
			onEntityUpdatesReceived: (updates, eventOwnerGroupId) => this.handleEntityUpdates(updates, eventOwnerGroupId),
			priority: ListenerPriority.NORMAL,
		}
	}

	dispose(): void {
		this.eventController.removeEntityUpdatesListener(this.entityUpdatesListener)
	}

	get isLoaded(): boolean {
		return this._loaded
	}

	get rules(): ReadonlyArray<MailForwardingRule> {
		return this._rules
	}

	get allowUserMailForwarding(): boolean {
		return this._allowUserMailForwarding
	}

	get isCallerAdmin(): boolean {
		return this.logins.getUserController().isGlobalAdmin()
	}

	updateTargetOwnerIsAdmin(ownerIsAdmin: boolean): void {
		this.target.ownerIsAdmin = ownerIsAdmin
		this.redraw()
	}

	updateTargetGroupInfo(groupInfo: GroupInfo): void {
		this.target.groupInfo = groupInfo
		this.redraw()
	}

	/**
	 * Derives the rule origin (ADMIN vs USER) from `rule.createdBy` against the mailbox owner.
	 * Null/missing `createdBy` is treated as ADMIN.
	 */
	getRuleOrigin(rule: MailForwardingRule): MailForwardingRuleOrigin {
		if (!rule.createdBy) {
			return MailForwardingRuleOrigin.ADMIN
		}
		if (this.target.ownerUserId != null && !this.target.ownerIsAdmin && isSameSingleId(rule.createdBy, this.target.ownerUserId)) {
			return MailForwardingRuleOrigin.USER
		}
		return MailForwardingRuleOrigin.ADMIN
	}

	getRuleBySourceAddress(sourceAddress: string): MailForwardingRule | null {
		return this.rulesBySourceAddress.get(sourceAddress.trim().toLowerCase()) ?? null
	}

	isSourceAddressDisabled(rule: MailForwardingRule): boolean {
		const source = getMailForwardingRuleSourceAddress(rule).toLowerCase()
		return this.target.groupInfo.mailAddressAliases.some((alias) => !alias.enabled && alias.mailAddress.toLowerCase() === source)
	}

	/**
	 * Returns true iff the given address belongs to an active custom email domain
	 * (excludes built-in Tuta domains, and checks CustomerInfo.domainInfos when loaded).
	 */
	isEligibleSourceDomain(address: string): boolean {
		const normalized = address.trim().toLowerCase()
		if (normalized === "" || isTutaMailAddress(normalized)) {
			return false
		}
		if (this.activeCustomDomains != null) {
			const atIndex = normalized.lastIndexOf("@")
			if (atIndex === -1) {
				return false
			}
			const domain = normalized.slice(atIndex + 1)
			return this.activeCustomDomains.has(domain)
		}
		return true
	}

	getEnabledSourceAddresses(): string[] {
		return getEnabledMailAddressesForGroupInfo(this.target.groupInfo)
			.filter((address) => this.isEligibleSourceDomain(address))
			.sort()
	}

	hasEnabledSourceAddresses(): boolean {
		return this.getEnabledSourceAddresses().length > 0
	}

	getAvailableSourceAddresses(): string[] {
		return this.getEnabledSourceAddresses().filter((address) => !this.rulesBySourceAddress.has(address.toLowerCase()))
	}

	isManagedByAdmin(rule: MailForwardingRule): boolean {
		return !this.isCallerAdmin && this.getRuleOrigin(rule) === MailForwardingRuleOrigin.ADMIN
	}

	isBlockedByPolicy(rule: MailForwardingRule): boolean {
		return !this._allowUserMailForwarding && this.getRuleOrigin(rule) === MailForwardingRuleOrigin.USER
	}

	isForwardingAllowedForCaller(): boolean {
		if (this.target.groupInfo.deleted != null) {
			return false
		}
		return this.isCallerAdmin || this._allowUserMailForwarding
	}

	canCreateRule(): boolean {
		if (!this.isForwardingAllowedForCaller()) {
			return false
		}
		return this.getAvailableSourceAddresses().length > 0
	}

	canCreateRuleForAddress(sourceAddress: string): boolean {
		if (!this.isForwardingAllowedForCaller()) {
			return false
		}
		const normalized = sourceAddress.trim().toLowerCase()
		if (!this.isEligibleSourceDomain(normalized)) {
			return false
		}
		if (this.rulesBySourceAddress.has(normalized)) {
			return false
		}
		return this.getEnabledSourceAddresses().some((addr) => addr.toLowerCase() === normalized)
	}

	canEditRule(rule: MailForwardingRule): boolean {
		if (this.isCallerAdmin) {
			return true
		}
		return this.getRuleOrigin(rule) === MailForwardingRuleOrigin.USER && this._allowUserMailForwarding
	}

	canEnableRule(rule: MailForwardingRule): boolean {
		if (rule.status === MailForwardingRuleStatus.PENDING) {
			return false
		}
		if (this.isSourceAddressDisabled(rule)) {
			return false
		}
		return this.canEditRule(rule) && !this.isBlockedByPolicy(rule)
	}

	canDisableRule(rule: MailForwardingRule): boolean {
		if (rule.status !== MailForwardingRuleStatus.ACTIVE) {
			return false
		}
		return this.canEditRule(rule)
	}

	canVerifyRule(rule: MailForwardingRule): boolean {
		if (rule.status !== MailForwardingRuleStatus.PENDING) {
			return false
		}
		if (this.isSourceAddressDisabled(rule)) {
			return false
		}
		return this.canEditRule(rule) && !this.isBlockedByPolicy(rule)
	}

	canDeleteRule(rule: MailForwardingRule): boolean {
		return this.canEditRule(rule)
	}

	getNextResendAt(rule: MailForwardingRule): Date | null {
		const cached = this.nextResendAtByRuleKey.get(getRuleKey(rule._id))
		if (cached != null) {
			return cached
		}
		if (rule.lastVerificationSentAt != null) {
			return new Date(rule.lastVerificationSentAt.getTime() + MAIL_FORWARDING_RESEND_COOLDOWN_MS)
		}
		return null
	}

	async reload(): Promise<void> {
		await Promise.all([this.loadRules(), this.loadPolicy(), this.loadCustomDomains()])
		this._loaded = true
		this.redraw()
	}

	async loadCustomDomains(): Promise<void> {
		try {
			const customerInfo = await this.logins.getUserController().loadCustomerInfo()
			if (customerInfo != null && Array.isArray(customerInfo.domainInfos)) {
				this.activeCustomDomains = new Set(getCustomMailDomains(customerInfo).map((d) => d.domain.trim().toLowerCase()))
			} else {
				this.activeCustomDomains = null
			}
		} catch (e) {
			if (e instanceof NotAuthorizedError || e instanceof NotFoundError || e instanceof CryptoError) {
				this.activeCustomDomains = null
			} else {
				throw e
			}
		}
	}

	async loadRules(): Promise<void> {
		try {
			const mailboxGroupRoot = await this.entityClient.load(MailboxGroupRootTypeRef, idToElementId(this.target.mailGroupId))
			this.mailboxGroupRoot = mailboxGroupRoot
			if (mailboxGroupRoot.mailForwardingRules == null) {
				this.setRules([])
				return
			}
			const rules = await this.entityClient.loadAll(MailForwardingRuleTypeRef, mailboxGroupRoot.mailForwardingRules)
			this.setRules(rules)
		} catch (e) {
			if (e instanceof NotAuthorizedError || e instanceof NotFoundError) {
				this.setRules([])
			} else {
				throw e
			}
		}
	}

	async loadPolicy(): Promise<void> {
		if (this.isCallerAdmin) {
			try {
				const props = await this.customerFacade.loadCustomerServerProperties()
				this._allowUserMailForwarding = Boolean(props.allowUserMailForwarding)
			} catch (e) {
				if (e instanceof NotAuthorizedError || e instanceof NotFoundError || e instanceof CryptoError) {
					this._allowUserMailForwarding = false
				} else {
					throw e
				}
			}
			return
		}

		// Non-admin caller: read CustomerServerProperties if accessible; default to false if absent/inaccessible.
		try {
			const customer = await this.logins.getUserController().reloadCustomer()
			if (customer.serverProperties == null) {
				this._allowUserMailForwarding = false
				return
			}
			const props = await this.entityClient.load(CustomerServerPropertiesTypeRef, idToElementId(customer.serverProperties))
			this._allowUserMailForwarding = Boolean(props.allowUserMailForwarding)
		} catch (e) {
			if (e instanceof NotAuthorizedError || e instanceof NotFoundError || e instanceof CryptoError) {
				this._allowUserMailForwarding = false
			} else {
				throw e
			}
		}
	}

	async createRule(sourceAddress: string, targetAddress: string, keepCopy: boolean): Promise<CreateMailForwardingRuleResult> {
		const data: MailForwardingPostIn = createMailForwardingPostIn({
			sourceAddress: sourceAddress.trim().toLowerCase(),
			targetAddress: targetAddress.trim().toLowerCase(),
			keepCopy,
		})
		const out: MailForwardingPostOut = await this.serviceExecutor.execute(MailForwardingService_POST, data, null)
		await this.loadRules()

		let createdRule = this._rules.find((r) => isSameId(r._id, out.mailForwardingRule)) ?? null
		if (createdRule == null) {
			createdRule = await this.entityClient.load(MailForwardingRuleTypeRef, out.mailForwardingRule)
			this.setRules([...this._rules, createdRule])
		}

		this.nextResendAtByRuleKey.set(getRuleKey(createdRule._id), out.nextResendAt)
		this.redraw()
		return {
			rule: createdRule,
			nextResendAt: out.nextResendAt,
		}
	}

	async updateRule(rule: MailForwardingRule, keepCopy: boolean | null, enabled: boolean | null): Promise<void> {
		if (rule.status === MailForwardingRuleStatus.PENDING && enabled === true) {
			throw new ProgrammingError("Cannot enable a mail forwarding rule while verification is pending")
		}
		const data: MailForwardingPutIn = createMailForwardingPutIn({
			mailForwardingRule: rule._id,
			keepCopy,
			enabled,
		})
		await this.serviceExecutor.execute(MailForwardingService_PUT, data, null)
		await this.loadRules()
		this.redraw()
	}

	async deleteRule(rule: MailForwardingRule): Promise<void> {
		const data: MailForwardingDeleteIn = createMailForwardingDeleteIn({
			mailForwardingRule: rule._id,
		})
		await this.serviceExecutor.execute(MailForwardingService_DELETE, data, null)
		this.nextResendAtByRuleKey.delete(getRuleKey(rule._id))
		this.setRules(this._rules.filter((r) => !isSameId(r._id, rule._id)))
		await this.loadRules()
		this.redraw()
	}

	async resendVerificationCode(rule: MailForwardingRule): Promise<MailForwardingVerificationPostOut> {
		const data: MailForwardingVerificationPostIn = createMailForwardingVerificationPostIn({
			mailForwardingRule: rule._id,
		})
		const out: MailForwardingVerificationPostOut = await this.serviceExecutor.execute(MailForwardingVerificationService_POST, data, null)
		this.nextResendAtByRuleKey.set(getRuleKey(rule._id), out.nextResendAt)

		const existing = this._rules.find((r) => isSameId(r._id, rule._id))
		if (existing != null) {
			existing.verificationExpiry = out.verificationExpiry
			existing.failedVerificationAttempts = "0"
			existing.lastVerificationSentAt = new Date(out.nextResendAt.getTime() - MAIL_FORWARDING_RESEND_COOLDOWN_MS)
		}

		this.redraw()
		return out
	}

	async verifyCode(rule: MailForwardingRule, code: string): Promise<MailForwardingVerificationPutOut> {
		const data: MailForwardingVerificationPutIn = createMailForwardingVerificationPutIn({
			mailForwardingRule: rule._id,
			verificationCode: code.trim(),
		})
		const out: MailForwardingVerificationPutOut = await this.serviceExecutor.execute(MailForwardingVerificationService_PUT, data, null)

		// Only reload the full list on VERIFIED or LOCKED; do not trigger loadAll on INVALID_CODE or EXPIRED.
		if (out.result === MailForwardingVerificationResult.VERIFIED || out.result === MailForwardingVerificationResult.LOCKED) {
			if (out.result === MailForwardingVerificationResult.VERIFIED) {
				this.nextResendAtByRuleKey.delete(getRuleKey(rule._id))
			}
			await this.loadRules()
			this.redraw()
		}

		return out
	}

	private setRules(rules: ReadonlyArray<MailForwardingRule>): void {
		this._rules = this.sortRules(rules)
		this.rulesBySourceAddress = new Map(this._rules.map((rule) => [getMailForwardingRuleSourceAddress(rule).toLowerCase(), rule]))
	}

	private sortRules(rules: ReadonlyArray<MailForwardingRule>): MailForwardingRule[] {
		return rules.slice().sort((a, b) => getMailForwardingRuleSourceAddress(a).localeCompare(getMailForwardingRuleSourceAddress(b)))
	}

	private async handleEntityUpdates(updates: ReadonlyArray<EntityUpdateData>, eventOwnerGroupId: Id): Promise<void> {
		let shouldReloadRules = false
		let shouldReloadPolicy = false
		let shouldReloadGroupInfo = false
		let shouldReloadCustomDomains = false

		for (const update of updates) {
			if (isUpdateForTypeRef(MailForwardingRuleTypeRef, update)) {
				const rulesListId = this.mailboxGroupRoot?.mailForwardingRules
				if ((rulesListId != null && update.instanceListId === rulesListId) || isSameSingleId(eventOwnerGroupId, this.target.mailGroupId)) {
					shouldReloadRules = true
				}
			} else if (isUpdateForTypeRef(MailboxGroupRootTypeRef, update) && isSameSingleId(update.instanceId, this.target.mailGroupId)) {
				shouldReloadRules = true
			} else if (isUpdateForTypeRef(CustomerServerPropertiesTypeRef, update)) {
				shouldReloadPolicy = true
			} else if (isUpdateForTypeRef(CustomerInfoTypeRef, update)) {
				shouldReloadCustomDomains = true
			} else if (isUpdateFor(this.target.groupInfo, update) && update.operation === OperationType.UPDATE) {
				shouldReloadGroupInfo = true
			}
		}

		if (shouldReloadGroupInfo) {
			this.target.groupInfo = await this.entityClient.load(GroupInfoTypeRef, this.target.groupInfo._id)
		}
		if (shouldReloadRules) {
			await this.loadRules()
		}
		if (shouldReloadPolicy) {
			await this.loadPolicy()
		}
		if (shouldReloadCustomDomains) {
			await this.loadCustomDomains()
		}
		if (shouldReloadGroupInfo || shouldReloadRules || shouldReloadPolicy || shouldReloadCustomDomains) {
			this.redraw()
		}
	}
}
