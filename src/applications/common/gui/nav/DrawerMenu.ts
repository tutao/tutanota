import m, { Children, Component, Vnode } from "mithril"
import { ButtonColor } from "../../../../ui/base/Button.js"
import { showSupportDialog, showUpgradeDialog } from "./NavFunctions"
import { LogoutUrl, PARTNER_PREFIX, SETTINGS_PREFIX } from "../../../../ui/utils/RouteChange"
import { getSafeAreaInsetLeft } from "../../../../ui/HtmlUtils"
import { Icons } from "../../../../ui/base/icons/Icons"
import { AriaLandmarks, landmarkAttrs } from "../../../../ui/AriaUtils"
import { createDropdown } from "../../../../ui/base/Dropdown.js"
import { KeyManager } from "../../../../ui/utils/KeyManager"
import { CounterBadge } from "../../../../ui/base/CounterBadge.js"
import { px, size } from "../../../../ui/size.js"
import { theme } from "../../../../ui/theme.js"
import { showNewsDialog } from "../../misc/news/NewsDialog.js"
import { LoginController } from "../../api/main/LoginController.js"
import { NewsModel } from "../../misc/news/NewsModel.js"
import { DesktopSystemFacade } from "@tutao/native-bridge/generatedIpc/types"
import { Styles } from "../../../../ui/styles.js"
import { IconButton } from "../../../../ui/base/IconButton.js"
import { EnvProvider, FeatureType, UpgradePromptType } from "@tutao/app-env"
import { locator } from "../../api/main/CommonLocator"
import { AccountingInfo, AccountingInfoTypeRef } from "@tutao/entities/sys"
import { idToElementId } from "@tutao/meta"
import { AccountType, PaymentMethodType } from "../../../../entities/sys/Utils"
import { Singletons } from "../../../../platform-kit/singletons/singleton"

export interface DrawerMenuAttrs {
	logins: LoginController
	newsModel: NewsModel
	desktopSystemFacade: DesktopSystemFacade | null
	isPartnerEnabled: boolean
}

export class DrawerMenu implements Component<DrawerMenuAttrs> {
	view(vnode: Vnode<DrawerMenuAttrs>): Children {
		const { logins, newsModel, desktopSystemFacade, isPartnerEnabled } = vnode.attrs
		const liveNewsCount = newsModel.liveNewsIds.length

		const isInternalUser = logins.isInternalUserLoggedIn()
		const isLoggedIn = logins.isUserLoggedIn()
		const userController = logins.getUserController()

		const customer = logins.getUserController().getCustomer()
		return m(
			"drawer-menu.flex.col.items-center.pt-16.pb-16.noprint",
			{
				...landmarkAttrs(AriaLandmarks.Contentinfo, "drawer menu"),
				style: {
					"padding-left": getSafeAreaInsetLeft(),
					"border-top-right-radius": Styles.get().isDesktopLayout() ? px(size.radius_12) : "",
				},
			},
			[
				m(".flex-grow"),
				isInternalUser && isLoggedIn
					? m(".news-button", [
							m(IconButton, {
								icon: Icons.NewspaperFilled,
								label: "news_label",
								click: () => showNewsDialog(newsModel),
								colors: ButtonColor.DrawerNav,
							}),
							liveNewsCount > 0
								? m(CounterBadge, {
										count: liveNewsCount,
										position: {
											top: px(0),
											right: px(3),
										},
										color: theme.on_primary,
										background: theme.primary,
									})
								: null,
						])
					: null,
				logins.isGlobalAdminUserLoggedIn() && userController.isPaidAccount() && !customer?.businessUse
					? m(IconButton, {
							icon: Icons.GiftFilled,
							label: "buyGiftCard_label",
							click: () => {
								m.route.set("/settings/invoice")
								import("../../subscription/giftcards/PurchaseGiftCardDialog").then(async ({ showPurchaseGiftCardDialog }) => {
									const accountingInfo = await this.loadData()
									return showPurchaseGiftCardDialog(accountingInfo.paymentMethod as PaymentMethodType)
								})
							},
							colors: ButtonColor.DrawerNav,
						})
					: null,
				desktopSystemFacade
					? m(IconButton, {
							icon: Icons.BrowserAddOutline,
							label: "openNewWindow_action",
							click: () => {
								desktopSystemFacade.openNewWindow()
							},
							colors: ButtonColor.DrawerNav,
						})
					: null,
				isLoggedIn && userController.isFreeAccount()
					? m(IconButton, {
							icon: Icons.TrophyFilled,
							label: "upgradePremium_label",
							click: async () => {
								const upgradeSuccessful = await showUpgradeDialog(UpgradePromptType.DRAWER_MENU_UPGRADE_BUTTON)
								const { shouldShowSatisfactionDialog } = await import("../../ratings/UserSatisfactionUtils")
								//Check if the customer upgraded in the upgrade dialog
								if (await shouldShowSatisfactionDialog(false)) {
									return
								}
								const { showPostUpgradeFeedbackDialog } = await import("../../ratings/UserUpgradedDeclinedDialog")
								if (upgradeSuccessful) {
									//Upgraded
									void showPostUpgradeFeedbackDialog("DidUpgrade")
								} else {
									//Not upgraded
									void showPostUpgradeFeedbackDialog("DeclineUpgrade")
								}
							},
							colors: ButtonColor.DrawerNav,
						})
					: null,
				m(IconButton, {
					label: "showHelp_action",
					icon: Icons.QuestionmarkFilled,
					click: (e, dom) =>
						createDropdown({
							width: 300,
							lazyButtons: () => [
								{
									icon: Icons.ChatbubbleFilled,
									label: "supportMenu_label",
									click: () => void showSupportDialog(logins),
								},
								{
									icon: Icons.KeyboardFilled,
									label: "keyboardShortcuts_title",
									click: () => KeyManager.get().openF1Help(true),
								},
								customer && customer.type === AccountType.PAID
									? {
											icon: Icons.LightbulbFilled,
											label: "feedbackForUs_label",
											click: async () =>
												(await import("../../ratings/UserSatisfactionDialog")).showUserSatisfactionDialog("ManualFeedback"),
										}
									: null,
							],
						})(e, dom),
					colors: ButtonColor.DrawerNav,
				}),
				isPartnerEnabled
					? m(IconButton, {
							icon: Icons.HeartFilled,
							label: { testId: "partner_label", text: "Partner" },
							click: () => m.route.set(PARTNER_PREFIX),
							colors: ButtonColor.DrawerNav,
						})
					: null,
				isInternalUser
					? m(IconButton, {
							icon: Icons.GearWheelFilled,
							label: "settings_label",
							click: () => m.route.set(SETTINGS_PREFIX),
							colors: ButtonColor.DrawerNav,
						})
					: null,
				m(IconButton, {
					icon: Icons.Logout,
					label: "switchAccount_action",
					click: () => m.route.set(LogoutUrl),
					colors: ButtonColor.DrawerNav,
				}),
			],
		)
	}

	private async loadData(): Promise<AccountingInfo> {
		const customerInfo = await locator.logins.getUserController().loadCustomerInfo()
		return await locator.entityClient.load(AccountingInfoTypeRef, idToElementId(customerInfo.accountingInfo))
	}
}

export function isPartnerEnabled(loginController: LoginController): boolean {
	return (
		loginController.isInternalUserLoggedIn() &&
		Singletons.envProvider.isBrowser() &&
		loginController.isEnabled(FeatureType.SolutionPartner) &&
		loginController.getUserController().isGlobalAdmin()
	)
}
