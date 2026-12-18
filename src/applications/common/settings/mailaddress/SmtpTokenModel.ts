import { SmtpToken, SmtpTokenTypeRef } from "@tutao/entities/tutanota"
import { LoginController } from "../../api/main/LoginController.js"
import { SmtpTokenFacade, SmtpTokenMailbox } from "../../api/worker/facades/lazy/SmtpTokenFacade.js"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"

/** The SMTP tokens (app passwords) of one mailbox, shown per address in the mail address table. */
export class SmtpTokenModel {
	private tokens: ReadonlyArray<SmtpToken> = []

	constructor(
		private readonly smtpTokenFacade: SmtpTokenFacade,
		private readonly mailbox: SmtpTokenMailbox,
		private readonly logins: LoginController,
		private readonly redraw: () => unknown,
	) {}

	/** SMTP sending is only available on paid plans. */
	isAvailable(): boolean {
		return this.logins.getUserController().isPaidAccount()
	}

	async load(): Promise<void> {
		if (!this.isAvailable()) return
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

	/** @return the app password, it is not stored and can only be shown now */
	async createToken(senderAddress: string, name: string, authVerifier: string): Promise<string> {
		const appPassword = await this.smtpTokenFacade.createToken(this.mailbox, senderAddress, name, authVerifier)
		// admins are not members of the mail group and do not receive the entity update, so the list is reloaded in any case
		await this.load()
		return appPassword
	}

	async deleteToken(token: SmtpToken, authVerifier: string): Promise<void> {
		await this.smtpTokenFacade.deleteToken(token._id, authVerifier)
		await this.load()
	}

	async entityEventsReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		if (updates.some((update) => isUpdateForTypeRef(SmtpTokenTypeRef, update))) {
			await this.load()
		}
	}
}
