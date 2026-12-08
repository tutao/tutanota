import m, { Children, Component, Vnode } from "mithril"
import { Dialog } from "../../../../ui/base/Dialog"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import { locator } from "../../api/main/CommonLocator"
import { BOX_MARGIN, BuyOptionBox } from "../BuyOptionBox"
import { ButtonType } from "../../../../ui/base/Button.js"
import { getPreconditionFailedPaymentMsg } from "../utils/SubscriptionUtils"
import { renderAcceptGiftCardTermsCheckbox, showGiftCardToShare } from "./GiftCardUtils"
import type { DialogHeaderBarAttrs } from "../../../../ui/base/DialogHeaderBar"
import { showUserError } from "../../misc/ErrorHandlerImpl"
import { UserError } from "../../api/main/UserError"
import { lang, Translation } from "../../../../ui/utils/LanguageViewModel"
import { BadGatewayError, PreconditionFailedError } from "@tutao/rest-client/error"
import { GiftCardMessageEditorField } from "./GiftCardMessageEditorField"
import { count, filterInt, noOp, ofClass } from "@tutao/utils"
import { formatPrice, PaymentInterval, PriceAndConfigProvider } from "../utils/PriceUtils"
import { UpgradePriceType } from "../FeatureListProvider"
import { TranslationKeyType } from "../../../../ui/utils/TranslationKey.js"
import { px } from "../../../../ui/size"
import { Icon, IconSize } from "../../../../ui/base/Icon"
import { Icons } from "../../../../ui/base/icons/Icons"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons.js"
import { MessageBanner } from "../../../../ui/base/MessageBanner"
import { GiftCard, GiftCardOption, GiftCardService_GET, GiftCardTypeRef } from "@tutao/entities/sys"
import { isExternalPaymentMethod, PaymentMethodType, PlanType } from "../../../../entities/sys/Utils"
import { NULL_ENTITY } from "@tutao/meta"
import { Keys } from "../../../../ui/utils/KeyboardKeys"
import { ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"

class PurchaseGiftCardModel {
	message = lang.get("defaultGiftCardMessage_msg")
	confirmed = false
	constructor(
		private readonly config: {
			purchaseLimit: number
			purchasePeriodMonths: number
			availablePackages: Array<GiftCardOption>
			selectedPackage: number
			revolutionaryPrice: number
			globalCampaignActive: boolean
		},
	) {}

	get availablePackages(): ReadonlyArray<GiftCardOption> {
		return this.config.availablePackages
	}

	get purchaseLimit(): number {
		return this.config.purchaseLimit
	}

	get purchasePeriodMonths(): number {
		return this.config.purchasePeriodMonths
	}

	get selectedPackage(): number {
		return this.config.selectedPackage
	}

	set selectedPackage(selection: number) {
		this.config.selectedPackage = selection
	}

	get revolutionaryPrice(): number {
		return this.config.revolutionaryPrice
	}

	get globalCampaignActive(): boolean {
		return this.config.globalCampaignActive
	}

	async purchaseGiftCard(): Promise<GiftCard> {
		if (!this.confirmed) {
			throw new UserError("termsAcceptedNeutral_msg")
		}

		return locator.giftCardFacade
			.generateGiftCard(this.message, this.availablePackages[this.selectedPackage].value)
			.then((createdGiftCardId) => locator.entityClient.load(GiftCardTypeRef, createdGiftCardId))
			.catch((e) => this.handlePurchaseError(e))
	}

	private handlePurchaseError(e: Error): never {
		if (e instanceof PreconditionFailedError) {
			const message = e.data

			switch (message) {
				case "giftcard.limitreached":
					throw new UserError(
						lang.getTranslation("tooManyGiftCards_msg", {
							"{amount}": `${this.purchaseLimit}`,
							"{period}": `${this.purchasePeriodMonths} months`,
						}),
					)

				case "giftcard.noaccountinginfo":
					throw new UserError("providePaymentDetails_msg")

				case "giftcard.invalidpaymentmethod":
					throw new UserError("invalidGiftCardPaymentMethod_msg")

				default:
					throw new UserError(getPreconditionFailedPaymentMsg(e.data))
			}
		} else if (e instanceof BadGatewayError) {
			throw new UserError("paymentProviderNotAvailableError_msg")
		} else {
			throw e
		}
	}
}

interface GiftCardPurchaseViewAttrs {
	model: PurchaseGiftCardModel
	onGiftCardPurchased: (giftCard: GiftCard) => void
}

class GiftCardPurchaseView implements Component<GiftCardPurchaseViewAttrs> {
	view(vnode: Vnode<GiftCardPurchaseViewAttrs>): Children {
		const { model, onGiftCardPurchased } = vnode.attrs
		return [
			model.globalCampaignActive
				? m(MessageBanner, {
						translation: lang.getTranslation("buyGiftcardWhileCampaignActive_msg"),
						type: "warning",
					})
				: null,
			m(
				".flex.center-horizontally.wrap.pt-24",
				{
					style: {
						"column-gap": px(BOX_MARGIN),
					},
				},
				model.availablePackages.map((option, index) => {
					const value = parseFloat(option.value)

					return m(BuyOptionBox, {
						heading: m(
							".flex-center",
							Array(Math.pow(2, index)).fill(
								m(Icon, {
									icon: Icons.GiftFilled,
									size: IconSize.PX24,
								}),
							),
						),
						actionButton: () =>
							m(PrimaryButton, {
								style: {
									opacity: model.selectedPackage === index ? "0" : "1",
								},
								label: "pricing.select_action",
								disabled: model.selectedPackage === index,
								onclick: () => {
									model.selectedPackage = index
								},
							}),
						price: formatPrice(value, true),
						helpLabel: this.getGiftCardHelpText(model.revolutionaryPrice, value),
						width: 230,
						height: 250,
						selectedPaymentInterval: null,
						accountPaymentInterval: null,
						highlighted: model.selectedPackage === index,
						mobile: false,
						bonusMonths: 0,
					})
				}),
			),
			m(".flex-column.flex-center.center-h.width-min-content.pb-safe-inset", [
				m(GiftCardMessageEditorField, {
					message: model.message,
					onMessageChanged: (message) => (model.message = message),
				}),
				renderAcceptGiftCardTermsCheckbox(model.confirmed, (checked) => (model.confirmed = checked), "pt-32"),
				m(PrimaryButton, {
					label: "buy_action",
					class: "mt-32 mb-32",
					onclick: () => this.onBuyButtonPressed(model, onGiftCardPurchased).catch(ofClass(UserError, showUserError)),
				}),
			]),
		]
	}

	async onBuyButtonPressed(model: PurchaseGiftCardModel, onPurchaseSuccess: (giftCard: GiftCard) => void) {
		const giftCard = await showProgressDialog("loading_msg", model.purchaseGiftCard())
		onPurchaseSuccess(giftCard)
	}

	private getGiftCardHelpText(upgradePrice: number, giftCardValue: number): Translation {
		let helpTextId: TranslationKeyType
		if (giftCardValue < upgradePrice) {
			helpTextId = "giftCardOptionTextC_msg"
		} else if (giftCardValue === upgradePrice) {
			helpTextId = "giftCardOptionTextD_msg"
		} else {
			helpTextId = "giftCardOptionTextE_msg"
		}
		return lang.getTranslation(helpTextId, {
			"{remainingCredit}": formatPrice(giftCardValue - upgradePrice, true),
			"{fullCredit}": formatPrice(giftCardValue, true),
		})
	}
}

/**
 * Create a dialog to buy a giftcard or show error if the user cannot do so
 * @returns {Promise<unknown>|Promise<void>|Promise<Promise<void>>}
 */

export async function showPurchaseGiftCardDialog(paymentMethodType: PaymentMethodType | null) {
	if (!paymentMethodType) {
		return false
	}
	if (isExternalPaymentMethod(paymentMethodType)) {
		if (paymentMethodType === PaymentMethodType.AppStore) {
			return Dialog.message("giftCardNotAvailableApple_msg")
		} else {
			//Google
			return Dialog.message("giftCardNotAvailableGoogle_msg")
		}
	}

	const model = await showProgressDialog("loading_msg", loadGiftCardModel()).catch(
		ofClass(UserError, (e) => {
			showUserError(e)
			return null
		}),
	)

	if (model == null) {
		return
	}

	let dialog: Dialog

	const header: DialogHeaderBarAttrs = {
		left: [
			{
				label: "close_alt",
				type: ButtonType.Secondary,
				click: () => dialog.close(),
			},
		],
		middle: "buyGiftCard_label",
	}

	const content = {
		view: () =>
			m(GiftCardPurchaseView, {
				model,
				onGiftCardPurchased: (giftCard) => {
					dialog.close()
					showGiftCardToShare(giftCard)
				},
			}),
	}

	dialog = Dialog.largeDialog(header, content).addShortcut({
		key: Keys.ESC,
		exec: () => dialog.close(),
		help: "close_alt",
	})
	if (ClientDetectorSingleton.clientDetector.isMobileDevice()) {
		// Prevent focusing text field automatically on mobile. It opens keyboard and you don't see all details.
		dialog.setFocusOnLoadFunction(noOp)
	}

	dialog.show()
}

async function loadGiftCardModel(): Promise<PurchaseGiftCardModel> {
	const accountingInfo = await locator.logins.getUserController().loadAccountingInfo()

	// Only allow purchase with supported payment methods
	if (!accountingInfo || accountingInfo.paymentMethod === PaymentMethodType.Invoice || accountingInfo.paymentMethod === PaymentMethodType.AccountBalance) {
		throw new UserError("invalidGiftCardPaymentMethod_msg")
	}

	const [giftCardInfo, customerInfo] = await Promise.all([
		locator.serviceExecutor.execute(GiftCardService_GET, NULL_ENTITY, null),
		locator.logins.getUserController().loadCustomerInfo(),
	])

	// User can't buy too many gift cards so we have to load their giftcards in order to check how many they ordered
	const existingGiftCards = customerInfo.giftCards ? await locator.entityClient.loadAll(GiftCardTypeRef, customerInfo.giftCards.items) : []

	const sixMonthsAgo = new Date()
	sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - parseInt(giftCardInfo.period))
	const numPurchasedGiftCards = count(existingGiftCards, (giftCard) => giftCard.orderDate > sixMonthsAgo)

	if (numPurchasedGiftCards >= parseInt(giftCardInfo.maxPerPeriod)) {
		throw new UserError(
			lang.getTranslation("tooManyGiftCards_msg", {
				"{amount}": giftCardInfo.maxPerPeriod,
				"{period}": `${giftCardInfo.period} months`,
			}),
		)
	}
	const priceDataProvider = await PriceAndConfigProvider.getInitializedInstance(null, locator.serviceExecutor, null)
	const globalCampaignActive = priceDataProvider.getRawPricingData().hasGlobalFirstYearDiscount
	return new PurchaseGiftCardModel({
		purchaseLimit: filterInt(giftCardInfo.maxPerPeriod),
		purchasePeriodMonths: filterInt(giftCardInfo.period),
		availablePackages: giftCardInfo.options,
		selectedPackage: Math.floor(giftCardInfo.options.length / 2),
		revolutionaryPrice: priceDataProvider.getSubscriptionPrice(PaymentInterval.Yearly, PlanType.Revolutionary, UpgradePriceType.PlanActualPrice),
		globalCampaignActive: globalCampaignActive,
	})
}
