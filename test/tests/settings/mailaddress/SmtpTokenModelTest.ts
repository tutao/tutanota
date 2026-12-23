import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { SmtpTokenModel } from "../../../../src/applications/common/settings/mailaddress/SmtpTokenModel.js"
import { SmtpTokenFacade, SmtpTokenMailbox } from "../../../../src/applications/common/api/worker/facades/lazy/SmtpTokenFacade.js"
import { LoginController } from "../../../../src/applications/common/api/main/LoginController.js"
import { UserController } from "../../../../src/applications/common/api/main/UserController.js"
import { SmtpTokenTypeRef } from "@tutao/entities/tutanota"
import { LegacyPlans, NewBusinessPlans, PlanType } from "../../../../src/entities/sys/Utils.js"
import { createTestEntity } from "../../TestUtils.js"
import { noOp } from "../../../../src/platform-kit/utils"

const { anything } = matchers

o.spec("SmtpTokenModel", () => {
	const mailbox: SmtpTokenMailbox = { mailGroupId: "mailGroupId", access: "admin", viaUser: "userId" }
	const printerToken = createTestEntity(SmtpTokenTypeRef, { _id: ["list", "printer"], name: "printer", senderAddress: "Scan@Custom.com" })
	const crmToken = createTestEntity(SmtpTokenTypeRef, { _id: ["list", "crm"], name: "crm", senderAddress: "news@custom.com" })

	let facade: SmtpTokenFacade
	let userController: UserController
	let model: SmtpTokenModel

	o.beforeEach(() => {
		facade = object()
		userController = object()
		const logins = object<LoginController>()
		when(logins.getUserController()).thenReturn(userController)
		when(userController.isPaidAccount()).thenReturn(true)
		when(userController.getPlanType()).thenResolve(PlanType.Legend)
		when(facade.loadTokens(mailbox)).thenResolve([printerToken, crmToken])
		model = new SmtpTokenModel(facade, mailbox, logins, noOp)
	})

	o.test("lists the tokens of an address ignoring the case", async () => {
		await model.load()

		o(model.tokensForAddress("scan@custom.com")).deepEquals([printerToken])
		o(model.tokensForAddress("other@custom.com")).deepEquals([])
	})

	o.test("is available on Legend and all new business plans", async () => {
		for (const plan of [PlanType.Legend, ...NewBusinessPlans]) {
			when(userController.getPlanType()).thenResolve(plan)

			await model.load()

			o(model.isAvailable()).equals(true)
		}
		verify(facade.loadTokens(mailbox), { times: 1 + NewBusinessPlans.length })
	})

	o.test("does not load tokens on free plans", async () => {
		when(userController.isPaidAccount()).thenReturn(false)

		await model.load()

		o(model.isAvailable()).equals(false)
		verify(facade.loadTokens(anything()), { times: 0 })
	})

	o.test("does not load tokens on Revolutionary or legacy plans", async () => {
		for (const plan of [PlanType.Revolutionary, ...LegacyPlans]) {
			when(userController.getPlanType()).thenResolve(plan)

			await model.load()

			o(model.isAvailable()).equals(false)
		}
		verify(facade.loadTokens(anything()), { times: 0 })
	})

	o.test("reloads the tokens after creating one because admins do not receive entity updates", async () => {
		when(facade.createToken(mailbox, "scan@custom.com", "scanner", "verifier")).thenResolve("appPassword")

		const appPassword = await model.createToken("scan@custom.com", "scanner", "verifier")

		o(appPassword).equals("appPassword")
		verify(facade.loadTokens(mailbox), { times: 1 })
	})

	o.test("reloads the tokens after deleting one", async () => {
		await model.deleteToken(printerToken, "verifier")

		verify(facade.deleteToken(printerToken._id, "verifier"))
		verify(facade.loadTokens(mailbox), { times: 1 })
	})
})
