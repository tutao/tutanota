import { EnvProviderSingleton, PaymentSetup, ProgrammingError, TutanotaConstants } from "@tutao/app-env"
import { assertTranslation, lang, TranslationKey } from "../../../../ui/utils/LanguageViewModel"
import { assertNotNull, downcast, neverNull } from "@tutao/utils"
import { UpgradePriceType, WebsitePlanPrices } from "../FeatureListProvider"
import { IServiceExecutor } from "../../../../platform-kit/network/ServiceRequest"
import { UserError } from "../../api/main/UserError.js"
import { MobilePlanPrice } from "@tutao/native-bridge/generatedIpc/types"
import { locator } from "../../api/main/CommonLocator.js"
import {
	AccountingInfo,
	createUpgradePriceServiceData,
	PlanPrices,
	PriceData,
	PriceItemData,
	UpgradePriceService_GET,
	UpgradePriceServiceReturn,
} from "@tutao/entities/sys"
import { BookingItemFeatureType, isExternalPaymentMethod, PaymentMethodType, PlanType } from "../../../../entities/sys/Utils"
import { PlanTypeToName } from "./SubscriptionUtils"
import { reverse } from "../../misc/EnumUtils"

export enum PaymentInterval {
	Monthly = 1,
	Yearly = 12,
}

export const PaymentIntervalToName: Record<PaymentInterval, keyof typeof PaymentInterval> = Object.freeze(reverse(PaymentInterval))

export const enum PriceType {
	MonthlyPerMonth,
	YearlyPerMonth,
	YearlyPerYear,
}

export function asPaymentInterval(paymentInterval: string | number): PaymentInterval {
	if (typeof paymentInterval === "string") {
		paymentInterval = Number(paymentInterval)
	}
	switch (paymentInterval) {
		// additional cast to make this robust against changes to the PaymentInterval enum.
		case Number(PaymentInterval.Monthly):
			return PaymentInterval.Monthly
		case Number(PaymentInterval.Yearly):
			return PaymentInterval.Yearly
		default:
			throw new ProgrammingError(`invalid payment interval: ${paymentInterval}`)
	}
}

export function getPaymentMethodName(paymentMethod: PaymentMethodType | null): string {
	if (paymentMethod === PaymentMethodType.Invoice) {
		return lang.get("paymentMethodOnAccount_label")
	} else if (paymentMethod === PaymentMethodType.CreditCard) {
		return lang.get("paymentMethodCreditCard_label")
	} else if (paymentMethod === PaymentMethodType.Sepa) {
		return "SEPA"
	} else if (paymentMethod === PaymentMethodType.Paypal) {
		return "PayPal"
	} else if (paymentMethod === PaymentMethodType.AccountBalance) {
		return lang.get("paymentMethodAccountBalance_label")
	} else if (paymentMethod === PaymentMethodType.AppStore) {
		return "App Store"
	} else if (paymentMethod === PaymentMethodType.GooglePlay) {
		return "Google Play Store"
	} else {
		return "<" + lang.get("comboBoxSelectionNone_msg") + ">"
	}
}

export function getPaymentMethodInfoText(accountingInfo: AccountingInfo): string {
	if (accountingInfo.paymentMethodInfo) {
		return accountingInfo.paymentMethod === PaymentMethodType.CreditCard
			? lang.get("endsWith_label") + " " + neverNull(accountingInfo.paymentMethodInfo)
			: neverNull(accountingInfo.paymentMethodInfo)
	} else {
		return ""
	}
}

export function formatPriceDataWithInfo(priceData: PriceData): string {
	return formatPriceWithInfo(formatPrice(Number(priceData.price), true), asPaymentInterval(priceData.paymentInterval), priceData.taxIncluded)
}

// Used on website, keep it in sync
export function formatPrice(value: number, includeCurrency: boolean): string {
	// round to two digits first because small deviations may exist at far away decimal places
	value = Math.round(value * 100) / 100

	if (includeCurrency) {
		return value % 1 !== 0 ? lang.formats.priceWithCurrency.format(value) : lang.formats.priceWithCurrencyWithoutFractionDigits.format(value)
	} else {
		return value % 1 !== 0 ? lang.formats.priceWithoutCurrency.format(value) : lang.formats.priceWithoutCurrencyWithoutFractionDigits.format(value)
	}
}

/**
 * Formats the monthly price of the subscription (even for yearly subscriptions).
 */
export function formatMonthlyPrice(subscriptionPrice: number, paymentInterval: PaymentInterval): string {
	const monthlyPrice = paymentInterval === PaymentInterval.Yearly ? subscriptionPrice / Number(PaymentInterval.Yearly) : subscriptionPrice
	return formatPrice(monthlyPrice, true)
}

/**
 * Formats the yearly price for the full year (not monthly).
 */
export function formatPriceWithInfo(formattedPrice: string, paymentInterval: PaymentInterval, taxIncluded: boolean): string {
	const netOrGross = taxIncluded ? lang.get("gross_label") : lang.get("net_label")
	const yearlyOrMonthly = paymentInterval === PaymentInterval.Yearly ? lang.get("pricing.perYear_label") : lang.get("pricing.perMonth_label")
	return `${formattedPrice} ${yearlyOrMonthly} (${netOrGross})`
}

export function formatPriceWithInfoWithoutMonths(priceData: PriceData): string {
	const netOrGross = priceData.taxIncluded ? lang.get("gross_label") : lang.get("net_label")
	return `${formatPrice(Number(priceData.price), true)} (${netOrGross})`
}

/**
 * Provides the price item from the given priceData for the given featureType. Returns null if no such item is available.
 */
export function getPriceItem(priceData: PriceData | null, featureType: NumberString): PriceItemData | null {
	return priceData?.items.find((item) => item.featureType === featureType) ?? null
}

export function getCountFromPriceData(priceData: PriceData | null, featureType: BookingItemFeatureType): number {
	const priceItem = getPriceItem(priceData, featureType)
	return priceItem ? Number(priceItem.count) : 0
}

/**
 * Returns the price for the feature type from the price data if available. otherwise 0.
 * @return The price
 */
export function getPriceFromPriceData(priceData: PriceData | null, featureType: NumberString): number {
	let item = getPriceItem(priceData, featureType)

	if (item) {
		return Number(item.price)
	} else {
		return 0
	}
}

// Contains the price of a subscription as both formatted and unformatted strings
export type OfferPrice = {
	// The locale formatted price of a description in the local currency on iOS and in Euro elsewhere
	displayPrice: string
	// The raw price in the local currency on iOS and in Euro elsewhere as a float
	rawPrice: string
}

export class PriceAndConfigProvider {
	private upgradePriceData: UpgradePriceServiceReturn | null = null
	private planPrices: Array<PlanPrices> | null = null
	private isReferralCodeSignup: boolean = false
	private mobilePrices: Map<string, MobilePlanPrice> | null = null

	private constructor() {}

	private async init(registrationDataId: string | null, serviceExecutor: IServiceExecutor, referralCode: string | null): Promise<void> {
		const data = createUpgradePriceServiceData({
			date: TutanotaConstants.Const.CURRENT_DATE,
			campaign: registrationDataId,
			referralCode: referralCode,
		})
		this.upgradePriceData = await serviceExecutor.execute(UpgradePriceService_GET, data, null)
		if (EnvProviderSingleton.envProvider.getPaymentSetup() !== PaymentSetup.Default) {
			this.turnOffGlobalCampaign(this.upgradePriceData)
			this.mobilePrices = new Map()
			let allPrices: ReadonlyArray<MobilePlanPrice>
			try {
				allPrices = await locator.mobilePaymentsFacade.getPlanPrices()
			} catch (e) {
				console.error("failed to get mobile prices:", e)
				allPrices = []
			}
			for (const plan of allPrices) {
				this.mobilePrices.set(plan.name, plan)
			}
		}
		this.isReferralCodeSignup = referralCode != null
		this.planPrices = this.upgradePriceData.plans
	}

	static async getInitializedInstance(
		registrationDataId: string | null,
		serviceExecutor: IServiceExecutor,
		referralCode: string | null,
	): Promise<PriceAndConfigProvider> {
		// There should be only one method to request a discount either referralCode or a promotion
		if (referralCode != null && registrationDataId != null) {
			throw new UserError("referralSignupCampaignError_msg")
		}

		const priceDataProvider = new PriceAndConfigProvider()
		await priceDataProvider.init(registrationDataId, serviceExecutor, referralCode)
		return priceDataProvider
	}

	getSubscriptionPrice(paymentInterval: PaymentInterval, subscription: PlanType, type: UpgradePriceType): number {
		return paymentInterval === PaymentInterval.Yearly
			? this.getYearlySubscriptionPrice(subscription, type)
			: this.getMonthlySubscriptionPrice(subscription, type)
	}

	/**
	 * Returns the subscription price with the currency formatting on iOS/google and as a plain period seperated number on other platforms
	 */
	getSubscriptionPriceWithCurrency(
		paymentInterval: PaymentInterval,
		type: UpgradePriceType,
		targetPlanType: PlanType,
		selectedPaymentMethod: PaymentMethodType | null,
	): OfferPrice {
		if (!selectedPaymentMethod) {
			return { displayPrice: "?", rawPrice: "?" }
		} else if (isExternalPaymentMethod(selectedPaymentMethod) && EnvProviderSingleton.envProvider.getPaymentSetup() !== PaymentSetup.Default) {
			return this.getExternalPaymentsSubscriptionPrice(targetPlanType, paymentInterval)
		} else {
			const price = this.getSubscriptionPrice(paymentInterval, targetPlanType, type)
			return { displayPrice: formatPrice(price, true), rawPrice: price.toString() }
		}
	}

	private getExternalPaymentsSubscriptionPrice(subscription: PlanType, paymentInterval: PaymentInterval) {
		const planName = PlanTypeToName[subscription]
		const externalSubscriptionPrices = this.getMobilePrices()?.get(planName.toLowerCase())
		const platform =
			EnvProviderSingleton.envProvider.getPaymentSetup() === PaymentSetup.Playstore
				? "Google"
				: EnvProviderSingleton.envProvider.getPaymentSetup() === PaymentSetup.Appstore
					? "iOS"
					: ""
		if (!externalSubscriptionPrices) {
			throw new Error(`no such ${platform} plan ${planName}`)
		}

		switch (paymentInterval) {
			case PaymentInterval.Monthly:
				return { displayPrice: externalSubscriptionPrices.displayMonthlyPerMonth, rawPrice: externalSubscriptionPrices.rawMonthlyPerMonth.toString() }
			case PaymentInterval.Yearly: {
				return { displayPrice: externalSubscriptionPrices.displayYearlyPerYear, rawPrice: externalSubscriptionPrices.rawYearlyPerYear.toString() }
			}
		}
	}

	getRawPricingData(): UpgradePriceServiceReturn {
		return assertNotNull(this.upgradePriceData)
	}

	private getYearlySubscriptionPrice(subscription: PlanType, upgrade: UpgradePriceType): number {
		const prices = this.getPlanPricesForPlan(subscription)
		const monthlyPrice = getPriceForUpgradeType(upgrade, prices)
		const discount = upgrade === UpgradePriceType.PlanActualPrice ? Number(prices.firstYearDiscount) : 0
		return monthlyPrice * 10 - discount
	}

	private getMonthlySubscriptionPrice(subscription: PlanType, upgrade: UpgradePriceType): number {
		const prices = this.getPlanPricesForPlan(subscription)
		return getPriceForUpgradeType(upgrade, prices)
	}

	getMobilePrices(): Map<string, MobilePlanPrice> | null {
		return this.mobilePrices
	}

	getPlanPricesForPlan(subscription: PlanType): PlanPrices {
		const planPrices = assertNotNull(this.planPrices, "called getPlanPricesForPlan before init")
		return assertNotNull(
			planPrices.find((prices) => PlanTypeToName[subscription] === prices.planName),
			"plan type not found",
		)
	}

	getPriceInfoMessage(): TranslationKey | null {
		const rawData = this.getRawPricingData()
		const bonusMonthMessage = getReasonForBonusMonths(Number(rawData.bonusMonthsForYearlyPlan), this.isReferralCodeSignup)
		if (bonusMonthMessage) {
			return bonusMonthMessage
		} else if (rawData.messageTextId) {
			// text id that is specified by a promotion.
			return assertTranslation(rawData.messageTextId)
		} else {
			return null
		}
	}

	/**
	 * Return if the user is eligible for paid plans with an introductory discount offer from appstore/playstore.
	 */
	isEligibleForIntroOffer(): boolean {
		const paymentSetup = EnvProviderSingleton.envProvider.getPaymentSetup()
		if (paymentSetup !== PaymentSetup.Appstore && paymentSetup !== PaymentSetup.Playstore) return false
		for (const price of this.mobilePrices?.values() ?? []) {
			if (price.isEligibleForIntroOffer) return true
		}
		return false
	}

	/**
	 * turns off global campaign visuals for app store / play store.
	 * needs to be removed if we run a campaign on all platforms!
	 *
	 * also removes any other discounts, but those can't be used in these apps anyway.
	 */
	private turnOffGlobalCampaign(upgradePriceData: UpgradePriceServiceReturn) {
		upgradePriceData.globalCampaignName = null
		for (const plan of upgradePriceData.plans) {
			plan.firstYearDiscount = "0"
			plan.bonusMonthsForYearlyPlan = "0"
			plan.monthlyPrice = plan.monthlyReferencePrice
		}

		upgradePriceData.bonusMonthsForYearlyPlan = "0"
		upgradePriceData.hasGlobalFirstYearDiscount = false
		const prices = [
			upgradePriceData.advancedPrices,
			upgradePriceData.essentialPrices,
			upgradePriceData.revolutionaryPrices,
			upgradePriceData.legendaryPrices,
			upgradePriceData.unlimitedPrices,
		]

		for (const price of prices) {
			price.monthlyPrice = price.monthlyReferencePrice
			price.firstYearDiscount = "0"
			price.bonusMonthsForYearlyPlan = "0"
		}
	}
}

function getPriceForUpgradeType(upgrade: UpgradePriceType, prices: WebsitePlanPrices): number {
	switch (upgrade) {
		case UpgradePriceType.PlanReferencePrice:
			return Number(prices.monthlyReferencePrice)
		case UpgradePriceType.PlanActualPrice:
		case UpgradePriceType.PlanNextYearsPrice:
			return Number(prices.monthlyPrice)
		case UpgradePriceType.AdditionalUserPrice:
			return Number(prices.additionalUserPriceMonthly)
		case UpgradePriceType.ContactFormPrice_UNUSED:
			throw new ProgrammingError("invalid price type")
	}
}

function descendingSubscriptionOrder(): Array<PlanType> {
	return [PlanType.Unlimited, PlanType.Advanced, PlanType.Legend, PlanType.Essential, PlanType.Revolutionary]
}

/**
 * Returns true if the targetSubscription plan is considered to be a lower (~ cheaper) subscription plan
 * Is based on the order of business and non-business subscriptions as defined in descendingSubscriptionOrder
 */
export function isSubscriptionDowngrade(targetSubscription: PlanType, currentSubscription: PlanType): boolean {
	const order = descendingSubscriptionOrder()
	if (Object.values(PlanType).includes(downcast(currentSubscription))) {
		return order.indexOf(targetSubscription) > order.indexOf(downcast(currentSubscription))
	} else {
		return false
	}
}

/**
 * Helper function to determine the reason for bonus months that have be provided by the UpgradePriceService
 * @param bonusMonths The amount of bonus month
 * @param isReferralCodeSignup Indication if a referral code has been used to query the bonus months.
 */
function getReasonForBonusMonths(bonusMonths: number, isReferralCodeSignup: boolean): TranslationKey | null {
	if (bonusMonths === 12) {
		return "chooseYearlyForOffer_msg"
	} else if (bonusMonths === 1) {
		return "referralSignup_msg"
	} else if (bonusMonths === 0 && isReferralCodeSignup) {
		return "referralSignupInvalid_msg"
	} else {
		return null
	}
}
