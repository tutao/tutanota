import { EntityClient } from "../../../../platform-kit/network/EntityClient.js"
import { MailAddressFacade } from "../../api/worker/facades/lazy/MailAddressFacade.js"
import { LoginController } from "../../api/main/LoginController.js"
import { EventController } from "../../api/main/EventController.js"
import { EmailDomainData, getAvailableDomains } from "./MailAddressesUtils.js"
import { assertNotNull, lazyMemoized } from "@tutao/utils"
import { UserError } from "../../api/main/UserError.js"
import { UpgradeRequiredError } from "../../api/main/UpgradeRequiredError.js"
import { IServiceExecutor } from "../../../../platform-kit/network/ServiceRequest.js"
import { getAvailableMatchingPlans } from "../../subscription/utils/SubscriptionUtils.js"
import { MailboxPropertiesTypeRef, MailForwardingRule } from "@tutao/entities/tutanota"
import { GroupInfo, GroupInfoTypeRef, MailAddressAliasServiceReturn, User } from "@tutao/entities/sys"
import { getMailForwardingRuleSourceAddress, MailForwardingModel } from "../mailforwarding/MailForwardingModel.js"
import { isTutaMailAddress } from "../../mailFunctionality/SharedMailUtils.js"
import {
	EntityUpdatesListener,
	EntityUpdateData,
	isUpdateFor,
	isUpdateForTypeRef,
	ListenerPriority,
} from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { elementIdToId, OperationType } from "@tutao/meta"
import { LimitReachedError } from "@tutao/rest-client/error"

export enum AddressStatus {
	Primary,
	Alias,
	DisabledAlias,
	Custom,
}

export interface AddressInfo {
	name: string
	address: string
	status: AddressStatus
}

export type AddressToName = Map<string, string>

/** A strategy to change mail address to sender name mapping. */
export interface MailAddressNameChanger {
	getSenderNames(): Promise<AddressToName>

	setSenderName(address: string, name: string): Promise<AddressToName>

	removeSenderName(address: string): Promise<AddressToName>
}

export interface MailAddressTableInfo {
	// user is null for a shared mail group
	user: User | null
	groupInfo: GroupInfo
}

/** Model for showing the list of mail addresses and optionally adding more, enabling/disabling/setting names for them. */
export class MailAddressTableModel {
	private nameMappings: AddressToName | null = null
	private onLegacyPlan: boolean = false
	aliasCount: MailAddressAliasServiceReturn | null = null

	init: () => Promise<void> = lazyMemoized(async () => {
		this.eventController.addEntityUpdatesListener(this.entityUpdatesListener)

		// important: "not on legacy plan" is true for free plans
		const userController = this.logins.getUserController()
		this.onLegacyPlan = userController.isLegacyPlan(await userController.getPlanType())

		await this.loadNames()
		this.redraw()
		await Promise.all([this.loadAliasCount(), this.forwardingModel?.init() ?? Promise.resolve()])
		this.redraw()
	})

	constructor(
		private readonly entityClient: EntityClient,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly mailAddressFacade: MailAddressFacade,
		private readonly logins: LoginController,
		private readonly eventController: EventController,
		private mailAddressTableInfo: MailAddressTableInfo,
		private readonly nameChanger: MailAddressNameChanger,
		private readonly redraw: () => unknown,
		readonly forwardingModel: MailForwardingModel | null = null,
	) {}

	dispose() {
		this.eventController.removeEntityUpdatesListener(this.entityUpdatesListener)
		this.forwardingModel?.dispose()
	}

	getForwardingRuleForAddress(address: string): MailForwardingRule | null {
		return this.forwardingModel?.getRuleBySourceAddress(address) ?? null
	}

	getOrphanedForwardingRules(): MailForwardingRule[] {
		if (this.forwardingModel == null) {
			return []
		}
		const listedAddresses = new Set<string>()
		if (this.mailAddressTableInfo.groupInfo.mailAddress != null) {
			listedAddresses.add(this.mailAddressTableInfo.groupInfo.mailAddress.toLowerCase())
		}
		for (const alias of this.mailAddressTableInfo.groupInfo.mailAddressAliases) {
			listedAddresses.add(alias.mailAddress.toLowerCase())
		}
		return this.forwardingModel.rules.filter((rule) => !listedAddresses.has(getMailForwardingRuleSourceAddress(rule).toLowerCase()))
	}

	canCreateForwardingForAddress(addressInfo: AddressInfo): boolean {
		if (this.forwardingModel == null || !this.isGroupActive()) {
			return false
		}
		if (addressInfo.status === AddressStatus.DisabledAlias) {
			return false
		}
		if (isTutaMailAddress(addressInfo.address.trim().toLowerCase())) {
			return false
		}
		return this.forwardingModel.canCreateRuleForAddress(addressInfo.address)
	}

	userCanModifyAliases(): boolean {
		return this.logins.getUserController().isGlobalAdmin()
	}

	canSetPrimaryAddress(): boolean {
		return this.mailAddressTableInfo.user != null
	}

	isGroupActive(): boolean {
		return this.mailAddressTableInfo.groupInfo.deleted == null
	}

	aliasLimitIncludesCustomDomains(): boolean {
		return this.onLegacyPlan
	}

	addresses(): AddressInfo[] {
		const { nameMappings } = this
		if (nameMappings == null) {
			return []
		}

		const primaryAddress = assertNotNull(this.mailAddressTableInfo.groupInfo.mailAddress)
		const primaryAddressInfo = {
			name: nameMappings.get(primaryAddress) ?? "",
			address: primaryAddress,
			status: AddressStatus.Primary,
		}

		const aliasesInfo = this.mailAddressTableInfo.groupInfo.mailAddressAliases
			.slice()
			.sort((a, b) => (a.mailAddress > b.mailAddress ? 1 : -1))
			.map(({ mailAddress, enabled }) => {
				const status =
					// O(aliases * TUTA_MAIL_ADDRESS_DOMAINS)
					isTutaMailAddress(mailAddress) ? (enabled ? AddressStatus.Alias : AddressStatus.DisabledAlias) : AddressStatus.Custom

				return {
					name: nameMappings.get(mailAddress) ?? "",
					address: mailAddress,
					status,
				}
			})
		return [primaryAddressInfo, ...aliasesInfo]
	}

	async setAliasName(address: string, senderName: string) {
		this.nameMappings = await this.nameChanger.setSenderName(address, senderName)
		this.redraw()
	}

	/**
	 * Add an alias.
	 * @throws if an error occurred, such as a LimitReachedError if too many aliases were added
	 */
	async addAlias(alias: string, senderName: string): Promise<void> {
		try {
			await this.mailAddressFacade.addMailAlias(this.mailAddressTableInfo.groupInfo.group, alias)
			await this.setAliasName(alias, senderName)
		} catch (e) {
			if (e instanceof LimitReachedError) {
				await this.handleTooManyAliases()
			}
			throw e
		}
	}

	getAvailableDomains(): Promise<EmailDomainData[]> {
		return getAvailableDomains(this.logins)
	}

	async setAliasStatus(address: string, restore: boolean): Promise<void> {
		await this.mailAddressFacade.setMailAliasStatus(this.mailAddressTableInfo.groupInfo.group, address, restore)
		this.redraw()
		this.nameMappings = await this.nameChanger.removeSenderName(address)
		this.redraw()
	}

	async setPrimaryAddress(address: string): Promise<void> {
		const user = assertNotNull(this.mailAddressTableInfo.user, "cannot set primary address without a user")
		const oldPrimaryAddress = assertNotNull(this.mailAddressTableInfo.groupInfo.mailAddress)
		await this.mailAddressFacade.setPrimaryMailAddress(elementIdToId(user._id), address)

		const defaultSender = this.logins.getUserController().props.defaultSender
		if (defaultSender && defaultSender === oldPrimaryAddress) {
			this.logins.getUserController().props.defaultSender = address
			this.entityClient.update(this.logins.getUserController().props)
		}
	}

	defaultSenderName(): string {
		return this.mailAddressTableInfo.groupInfo.name
	}

	private entityUpdatesListener: EntityUpdatesListener = {
		id: "MailAddressTableModel",
		onEntityUpdatesReceived: async (updates: ReadonlyArray<EntityUpdateData>) => {
			for (const update of updates) {
				if (isUpdateForTypeRef(MailboxPropertiesTypeRef, update) && update.operation === OperationType.UPDATE) {
					await this.loadNames()
				} else if (isUpdateFor(this.mailAddressTableInfo.groupInfo, update) && update.operation === OperationType.UPDATE) {
					this.mailAddressTableInfo.groupInfo = await this.entityClient.load(GroupInfoTypeRef, this.mailAddressTableInfo.groupInfo._id)
					await this.loadAliasCount()
				}
			}
			this.redraw()
		},
		priority: ListenerPriority.NORMAL,
	}

	private async loadNames() {
		this.nameMappings = await this.nameChanger.getSenderNames()
	}

	async loadAliasCount() {
		this.aliasCount = await this.mailAddressFacade.getAliasCounters(this.mailAddressTableInfo.groupInfo.group)
	}

	/**
	 * Chooses the correct error to throw.
	 * @throws UpgradeRequiredError if the customer can upgrade to a plan with more aliases
	 * @throws UserError if the customer cannot add more aliases
	 */
	public async handleTooManyAliases(): Promise<void> {
		// Determine if there is an available plan we can switch to that would let the user add an alias.
		// If so, show an upgrade dialog. Otherwise, inform the user that they reached the maximum number of aliases.
		const plansWithMoreAliases = await getAvailableMatchingPlans(
			this.serviceExecutor,
			(config) => Number(config.nbrOfAliases) > this.mailAddressTableInfo.groupInfo.mailAddressAliases.length,
		)
		if (plansWithMoreAliases.length > 0) {
			throw new UpgradeRequiredError("moreAliasesRequired_msg", plansWithMoreAliases)
		} else {
			throw new UserError("adminMaxNbrOfAliasesReached_msg")
		}
	}
}
