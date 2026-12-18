import o from "@tutao/otest"
import { DateProvider } from "../../../../../src/platform-kit/utils/DateProvider.js"
import { NewsModel } from "../../../../../src/applications/common/misc/news/NewsModel.js"
import { object, replace, when } from "testdouble"
import { ReferralLinkViewer } from "../../../../../src/applications/common/misc/news/items/ReferralLinkViewer.js"
import { getDayShifted } from "../../../../../src/platform-kit/utils"
import { ReferralLinkNews } from "../../../../../src/applications/common/misc/news/items/ReferralLinkNews.js"
import { timestampToGeneratedId } from "../../../../../src/platform-kit/meta"
import { UserController } from "../../../../../src/applications/common/api/main/UserController.js"
import { initCommonLocator } from "../../../../../src/applications/common/api/main/CommonLocator.js"
import { IMailLocator } from "../../../../../src/applications/mail-app/mailLocator.js"
import { Customer, User } from "@tutao/entities/sys"

o.spec("ReferralLinkNews", function () {
	let dateProvider: DateProvider
	let newsModel: NewsModel
	let referralViewModel: ReferralLinkViewer
	let referralLinkNews: ReferralLinkNews
	let userController: UserController
	let locator: IMailLocator = object()

	o.beforeEach(function () {
		initCommonLocator(locator)
		dateProvider = object()
		newsModel = object()
		referralViewModel = object()
		userController = object()
		const user: User = object()
		const customer: Customer = object()

		replace(userController, "user", user)
		replace(user, "customer", timestampToGeneratedId(0))
		replace(customer, "referralCode", "referralCodeId")
		when(userController.reloadCustomer()).thenResolve(customer)

		referralLinkNews = new ReferralLinkNews(newsModel, dateProvider, userController)
	})

	o("ReferralLinkNews not shown if account is not old enough", async function () {
		when(userController.isGlobalAdmin()).thenReturn(true)
		when(dateProvider.now()).thenReturn(getDayShifted(new Date(0), 6).getTime())
		o(await referralLinkNews.isShown()).equals(false)
	})

	o("ReferralLinkNews shown if account is old enough", async function () {
		when(userController.isGlobalAdmin()).thenReturn(true)
		when(dateProvider.now()).thenReturn(getDayShifted(new Date(0), 7).getTime())
		o(await referralLinkNews.isShown()).equals(true)
	})

	o("ReferralLinkNews not shown if account is not old admin", async function () {
		when(userController.isGlobalAdmin()).thenReturn(false)
		when(dateProvider.now()).thenReturn(getDayShifted(new Date(0), 7).getTime())
		o(await referralLinkNews.isShown()).equals(false)
	})
})
