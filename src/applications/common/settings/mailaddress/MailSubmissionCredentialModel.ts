import { MailSubmissionCredential, MailSubmissionCredentialTypeRef } from "@tutao/entities/tutanota"
import { CustomerInfoTypeRef } from "@tutao/entities/sys"
import { isSameId } from "@tutao/meta"
import { AvailablePlanType, NewBusinessPlans, PlanType } from "../../../../entities/sys/Utils.js"
import { LoginController } from "../../api/main/LoginController.js"
import { UserController } from "../../api/main/UserController.js"
import { MailSubmissionCredentialFacade, MailSubmissionCredentialMailbox } from "../../api/worker/facades/lazy/MailSubmissionCredentialFacade.js"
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

export class MailSubmissionCredentialModel {
	private credentials: ReadonlyArray<MailSubmissionCredential> = []
	private available: boolean = false

	constructor(
		private readonly mailSubmissionCredentialFacade: MailSubmissionCredentialFacade,
		private readonly mailbox: MailSubmissionCredentialMailbox,
		private readonly logins: LoginController,
		private readonly redraw: () => unknown,
	) {}

	isAvailable(): boolean {
		return this.available
	}

	async load(): Promise<void> {
		this.available = await isSmtpAvailable(this.logins.getUserController())
		if (!this.available) {
			this.credentials = []
			this.redraw()
			return
		}
		this.credentials = await this.mailSubmissionCredentialFacade.loadCredentials(this.mailbox)
		this.redraw()
	}

	getCredentials(): ReadonlyArray<MailSubmissionCredential> {
		return this.credentials
	}

	credentialsForAddress(address: string): ReadonlyArray<MailSubmissionCredential> {
		const normalized = address.toLowerCase()
		return this.credentials.filter((credential) => credential.senderAddress.toLowerCase() === normalized)
	}

	createAuthVerifier(password: string): Promise<string> {
		return this.mailSubmissionCredentialFacade.createAuthVerifier(password)
	}

	async createCredential(senderAddress: string, name: string, saveToSentFolder: boolean, authVerifier: string): Promise<string> {
		const appPassword = await this.mailSubmissionCredentialFacade.createCredential(this.mailbox, senderAddress, name, saveToSentFolder, authVerifier)
		// admins are not members of the mail group and do not receive the entity update, so the list is reloaded in any case
		await this.load()
		return appPassword
	}

	async updateCredential(credential: MailSubmissionCredential): Promise<void> {
		await this.mailSubmissionCredentialFacade.updateCredential(this.mailbox, credential)
		if (this.mailbox.access === "admin") {
			// admins are not members of the mail group and do not receive the entity update, so the list is reloaded
			await this.load()
		} else {
			this.credentials = this.credentials.map((c) => (isSameId(c._id, credential._id) ? credential : c))
			this.redraw()
		}
	}

	async deleteCredential(credential: MailSubmissionCredential, authVerifier: string): Promise<void> {
		await this.mailSubmissionCredentialFacade.deleteCredential(credential._id, authVerifier)
		// admins are not members of the mail group and do not receive the entity update, so the list is reloaded in any case
		await this.load()
	}

	async entityEventsReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		if (updates.some((update) => isUpdateForTypeRef(MailSubmissionCredentialTypeRef, update) || isUpdateForTypeRef(CustomerInfoTypeRef, update))) {
			await this.load()
		}
	}
}
