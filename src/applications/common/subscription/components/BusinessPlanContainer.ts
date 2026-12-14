import m, { Children, Component, Vnode } from "mithril"
import { Styles } from "../../../../ui/styles"
import { px, size } from "../../../../ui/size"
import { ReplacementKey } from "../FeatureListProvider"
import { getPriceStr } from "../utils/SubscriptionUtils"
import { AvailablePlans } from "../PlanSelector"
import { BusinessPlanBox } from "./BusinessPlanBox"
import { Icons } from "../../../../ui/base/icons/Icons"
import { TranslationKey } from "../../../../ui/utils/LanguageViewModel"
import { filterPlanConfigsAndGetSelectedPlan, getHasCampaign, PlanBoxContainerAttrs } from "../utils/PlanSelectorUtils"
import { PaymentInterval } from "../utils/PriceUtils"

import { PlanType } from "../../../../entities/sys/Utils"

export type PlanFeature = {
	label: TranslationKey
	icon: Icons
	replacementKey?: ReplacementKey
}

export type PlanConfig = {
	type: PlanType
	tagLine: TranslationKey
	icon: Icons
	features: PlanFeature[]
	isDisabled?: boolean
}

export class BusinessPlanContainer implements Component<PlanBoxContainerAttrs> {
	private planConfigs: PlanConfig[] = [
		{
			type: PlanType.Essential,
			tagLine: "pricing.taglineForFreelancers",
			icon: Icons.HouseOutline,
			features: [
				{
					label: "pricing.comparisonStorage_msg",
					icon: Icons.CloudOutline,
					replacementKey: "storage",
				},
				{
					label: "pricing.mailAddressAliasesShort_label",
					icon: Icons.MailOutline,
					replacementKey: "mailAddressAliases",
				},
				{
					label: "pricing.comparisonCustomDomains_msg",
					icon: Icons.GlobeOutline,
					replacementKey: "customDomains",
				},
				{
					label: "pricing.calendarsPremium_label",
					icon: Icons.CalendarNumberOutline,
				},
				{
					label: "pricing.comparisonSupportPremium_msg",
					icon: Icons.SmileyfaceOutline,
				},
			],
		},
		{
			type: PlanType.Advanced,
			tagLine: "pricing.taglineForTeams",
			icon: Icons.StoreOutline,
			features: [
				{
					label: "pricing.comparisonStorage_msg",
					icon: Icons.CloudOutline,
					replacementKey: "storage",
				},
				{
					label: "pricing.mailAddressAliasesShort_label",
					icon: Icons.MailOutline,
					replacementKey: "mailAddressAliases",
				},
				{
					label: "pricing.comparisonCustomDomains_msg",
					icon: Icons.GlobeOutline,
					replacementKey: "customDomains",
				},
				{
					label: "pricing.calendarsPremium_label",
					icon: Icons.CalendarNumberOutline,
				},
				{
					label: "pricing.comparisonSupportPro_msg",
					icon: Icons.SmileyfaceOutline,
				},
			],
		},
		{
			type: PlanType.Unlimited,
			tagLine: "pricing.taglineForBusinesses",
			icon: Icons.CityOutline,
			features: [
				{
					label: "pricing.comparisonStorage_msg",
					icon: Icons.CloudOutline,
					replacementKey: "storage",
				},
				{
					label: "pricing.mailAddressAliasesShort_label",
					icon: Icons.MailOutline,
					replacementKey: "mailAddressAliases",
				},
				{
					label: "pricing.comparisonUnlimitedDomains_msg",
					icon: Icons.GlobeOutline,
					replacementKey: "customDomains",
				},
				{
					label: "pricing.calendarsPremium_label",
					icon: Icons.CalendarNumberOutline,
				},
				{
					label: "pricing.comparisonSupportPro_msg",
					icon: Icons.SmileyfaceOutline,
				},
				{
					label: "pricing.custom_title",
					icon: Icons.ColorwandFilled,
				},
				{
					label: "pricing.comparisonDrive_msg",
					icon: Icons.DriveOutline,
				},
			],
		},
	]

	oncreate({ attrs }: Vnode<PlanBoxContainerAttrs>) {
		const { planConfigs, selectedPlan } = filterPlanConfigsAndGetSelectedPlan(
			this.planConfigs,
			attrs.availablePlans,
			attrs.selectedPlan(),
			attrs.currentPlan,
		)
		this.planConfigs = planConfigs
		attrs.selectedPlan(selectedPlan)
		m.redraw()
	}

	view({ attrs }: Vnode<PlanBoxContainerAttrs>): Children {
		const { currentPlan, priceAndConfigProvider, selectedPlan, selectedSubscriptionOptions, discountDetails } = attrs
		const isMobileLayout = Styles.get().isMobileLayout() || attrs.forceMobileLayout

		const isYearly = selectedSubscriptionOptions.paymentInterval() === PaymentInterval.Yearly
		const anyPaidPlanHasCampaign =
			discountDetails &&
			(getHasCampaign(discountDetails[PlanType.Essential], isYearly) ||
				getHasCampaign(discountDetails[PlanType.Advanced], isYearly) ||
				getHasCampaign(discountDetails[PlanType.Unlimited], isYearly))
		const container = Styles.get().isMobileLayout()
			? {
					width: `calc(90% + 2 * ${px(size.spacing_24)})`,
					left: "50%",
					transform: "translateX(-50%)",
				}
			: {
					width: attrs.forceMobileLayout ? "100%" : "fit-content",
					marginInline: "auto",
				}

		return m(
			`#plan-selector${isMobileLayout ? ".flex.flex-column.gap-16" : ".flex.gap-16"}`,
			{
				"data-testid": "dialog:select-subscription-business",
				style: { position: "relative", "margin-top": anyPaidPlanHasCampaign ? px(20) : "initial", ...container },
			},
			this.planConfigs.map((planConfig) => {
				const prices = getPriceStr({
					priceAndConfigProvider,
					targetPlan: planConfig.type,
					paymentInterval: selectedSubscriptionOptions.paymentInterval(),
				})

				const isCurrentPlanAndInterval =
					currentPlan === planConfig.type && attrs.currentPaymentInterval === selectedSubscriptionOptions.paymentInterval() && !attrs.isResubscribe

				return m(BusinessPlanBox, {
					planConfig,
					price: prices.priceStr,
					referencePrice: prices.referencePriceStr,
					isSelected: selectedPlan() === planConfig.type,
					isDisabled: !!planConfig.isDisabled || isCurrentPlanAndInterval,
					isCurrentPlan: isCurrentPlanAndInterval,
					onclick: (p) => selectedPlan(p as AvailablePlans),
					priceAndConfigProvider: priceAndConfigProvider,
					discountDetail: discountDetails?.[planConfig.type],
					selectedPaymentInterval: selectedSubscriptionOptions.paymentInterval,
					forceMobileLayout: attrs.forceMobileLayout,
					priceHintLabel:
						selectedSubscriptionOptions.paymentInterval() === PaymentInterval.Yearly
							? "pricing.perUserMonthPaidYearly_label"
							: "pricing.perUserMonth_label",
				})
			}),
		)
	}
}
