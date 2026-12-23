import { SmtpToken, SmtpTokenTypeRef } from "@tutao/entities/tutanota"
import { CustomerInfoTypeRef } from "@tutao/entities/sys"
import { AvailablePlanType, NewBusinessPlans, PlanType } from "../../../../entities/sys/Utils.js"
import { LoginController } from "../../api/main/LoginController.js"
import { UserController } from "../../api/main/UserController.js"
import { SmtpTokenFacade, SmtpTokenMailbox } from "../../api/worker/facades/lazy/SmtpTokenFacade.js"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"

export const SmtpPlans: readonly AvailablePlanType[] = Object.freeze([PlanType.Legend, ...NewBusinessPlans])

export function isSmtpPlan(planType: PlanType): boolean {
	return (SmtpPlans as readonly PlanType[]).includes(planType)
}

export async function isSmtpAvailable(userController: UserController): Promise<boolean> {
	if (!userController.isPaidAccount()) {
		return false
	}
	return isSmtpPlan(await userController.getPlanType())
}

export class SmtpTokenModel {
	private tokens: ReadonlyArray<SmtpToken> = []
	private available: boolean = false

	constructor(
		private readonly smtpTokenFacade: SmtpTokenFacade,
		private readonly mailbox: SmtpTokenMailbox,
		private readonly logins: LoginController,
		private readonly redraw: () => unknown,
	) {}

	isAvailable(): boolean {
		return this.available
	}

	async load(): Promise<void> {
		this.available = await isSmtpAvailable(this.logins.getUserController())
		if (!this.available) {
			this.tokens = []
			this.redraw()
			return
		}
		this.tokens = await this.smtpTokenFacade.loadTokens(this.mailbox)
		this.redraw()
	}

	getTokens(): ReadonlyArray<SmtpToken> {
		return this.tokens
	}

	tokensForAddress(address: string): ReadonlyArray<SmtpToken> {
		const normalized = address.toLowerCase()
		return this.tokens.filter((token) => token.senderAddress.toLowerCase() === normalized)
	}

	createAuthVerifier(password: string): Promise<string> {
		return this.smtpTokenFacade.createAuthVerifier(password)
	}

	async createToken(senderAddress: string, name: string, authVerifier: string): Promise<string> {
		const appPassword = await this.smtpTokenFacade.createToken(this.mailbox, senderAddress, name, authVerifier)
		// admins are not members of the mail group and do not receive the entity update, so the list is reloaded in any case
		await this.load()
		return appPassword
	}

	async deleteToken(token: SmtpToken, authVerifier: string): Promise<void> {
		await this.smtpTokenFacade.deleteToken(token._id, authVerifier)
		// admins are not members of the mail group and do not receive the entity update, so the list is reloaded in any case
		await this.load()
	}

	async entityEventsReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		if (updates.some((update) => isUpdateForTypeRef(SmtpTokenTypeRef, update) || isUpdateForTypeRef(CustomerInfoTypeRef, update))) {
			await this.load()
		}
	}
}
