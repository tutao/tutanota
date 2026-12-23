import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { MailSubmissionCredentialModel } from "../../../../src/applications/common/settings/mailaddress/MailSubmissionCredentialModel.js"
import {
	MailSubmissionCredentialFacade,
	MailSubmissionCredentialMailbox,
} from "../../../../src/applications/common/api/worker/facades/lazy/MailSubmissionCredentialFacade.js"
import { LoginController } from "../../../../src/applications/common/api/main/LoginController.js"
import { UserController } from "../../../../src/applications/common/api/main/UserController.js"
import { MailSubmissionCredentialTypeRef } from "@tutao/entities/tutanota"
import { LegacyPlans, NewBusinessPlans, PlanType } from "../../../../src/entities/sys/Utils.js"
import { createTestEntity } from "../../TestUtils.js"
import { noOp } from "../../../../src/platform-kit/utils"

const { anything } = matchers

o.spec("MailSubmissionCredentialModel", () => {
	const mailbox: MailSubmissionCredentialMailbox = { mailGroupId: "mailGroupId", access: "admin", viaUser: "userId" }
	const memberMailbox: MailSubmissionCredentialMailbox = { mailGroupId: "mailGroupId", access: "member" }
	const printerCredential = createTestEntity(MailSubmissionCredentialTypeRef, {
		_id: ["list", "printer"],
		name: "printer",
		senderAddress: "Scan@Custom.com",
		secret: "SECRET1",
		saveToSentFolder: true,
	})
	const crmCredential = createTestEntity(MailSubmissionCredentialTypeRef, {
		_id: ["list", "crm"],
		name: "crm",
		senderAddress: "news@custom.com",
		secret: "SECRET2",
		saveToSentFolder: false,
	})

	let facade: MailSubmissionCredentialFacade
	let logins: LoginController
	let userController: UserController
	let model: MailSubmissionCredentialModel

	o.beforeEach(() => {
		facade = object()
		userController = object()
		logins = object<LoginController>()
		when(logins.getUserController()).thenReturn(userController)
		when(userController.isPaidAccount()).thenReturn(true)
		when(userController.getPlanType()).thenResolve(PlanType.Legend)
		when(facade.loadCredentials(mailbox)).thenResolve([printerCredential, crmCredential])
		model = new MailSubmissionCredentialModel(facade, mailbox, logins, noOp)
	})

	o.test("lists the credentials of an address ignoring the case", async () => {
		await model.load()

		o(model.credentialsForAddress("scan@custom.com")).deepEquals([printerCredential])
		o(model.credentialsForAddress("other@custom.com")).deepEquals([])
	})

	o.test("is available on Legend and all new business plans", async () => {
		for (const plan of [PlanType.Legend, ...NewBusinessPlans]) {
			when(userController.getPlanType()).thenResolve(plan)

			await model.load()

			o(model.isAvailable()).equals(true)
		}
		verify(facade.loadCredentials(mailbox), { times: 1 + NewBusinessPlans.length })
	})

	o.test("does not load credentials on free plans", async () => {
		when(userController.isPaidAccount()).thenReturn(false)

		await model.load()

		o(model.isAvailable()).equals(false)
		verify(facade.loadCredentials(anything()), { times: 0 })
	})

	o.test("does not load credentials on Revolutionary or legacy plans", async () => {
		for (const plan of [PlanType.Revolutionary, ...LegacyPlans]) {
			when(userController.getPlanType()).thenResolve(plan)

			await model.load()

			o(model.isAvailable()).equals(false)
		}
		verify(facade.loadCredentials(anything()), { times: 0 })
	})

	o.test("reloads the credentials after creating one because admins do not receive entity updates", async () => {
		when(facade.createCredential(mailbox, "scan@custom.com", "scanner", true, "verifier")).thenResolve("appPassword")

		const appPassword = await model.createCredential("scan@custom.com", "scanner", true, "verifier")

		o(appPassword).equals("appPassword")
		verify(facade.loadCredentials(mailbox), { times: 1 })
	})

	o.test("updates a credential and reloads for admins", async () => {
		const updated = createTestEntity(MailSubmissionCredentialTypeRef, { ...printerCredential, saveToSentFolder: false })

		await model.updateCredential(updated)

		verify(facade.updateCredential(mailbox, updated))
		verify(facade.loadCredentials(mailbox), { times: 1 })
	})

	o.test("updates a credential in place for members without overwriting with stale cache", async () => {
		when(facade.loadCredentials(memberMailbox)).thenResolve([printerCredential, crmCredential])
		const memberModel = new MailSubmissionCredentialModel(facade, memberMailbox, logins, noOp)
		await memberModel.load()
		const updated = createTestEntity(MailSubmissionCredentialTypeRef, { ...printerCredential, saveToSentFolder: false })

		await memberModel.updateCredential(updated)

		verify(facade.updateCredential(memberMailbox, updated))
		verify(facade.loadCredentials(memberMailbox), { times: 1 })
		o(memberModel.credentialsForAddress("scan@custom.com")).deepEquals([updated])
	})

	o.test("reloads the credentials after deleting one", async () => {
		await model.deleteCredential(printerCredential, "verifier")

		verify(facade.deleteCredential(printerCredential._id, "verifier"))
		verify(facade.loadCredentials(mailbox), { times: 1 })
	})
})
