import m, { Children, Component, Vnode } from "mithril"
import { Styles } from "../../../../ui/styles"
import { px, size } from "../../../../ui/size"
import { PersonalPaidPlanBox } from "./PersonalPaidPlanBox"
import { getApplePriceStr, getPriceStr } from "../utils/SubscriptionUtils"
import { PersonalFreePlanBox } from "./PersonalFreePlanBox"
import { PlanConfig } from "./BusinessPlanContainer"
import { Icons } from "../../../../ui/base/icons/Icons"
import { filterPlanConfigsAndGetSelectedPlan, getHasCampaign, hasRelevantGlobalFirstYearCampaign, PlanBoxContainerAttrs } from "../utils/PlanSelectorUtils"
import { PaymentInterval } from "../utils/PriceUtils"
import { PlanType } from "../../../../entities/sys/Utils"

export class PersonalPlanContainer implements Component<PlanBoxContainerAttrs> {
	private paidPlanConfigs: PlanConfig[] = [
		{
			type: PlanType.Revolutionary,
			tagLine: "mostPopular_label",
			icon: Icons.Revolutionary,
			features: [
				{
					label: "pricing.comparisonStorage_msg",
					icon: Icons.CloudOutline,
					replacementKey: "storage",
				},
				{
					label: "pricing.calendarsPremium_label",
					icon: Icons.CalendarNumberOutline,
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
					label: "pricing.comparisonSupportPremium_msg",
					icon: Icons.SmileyfaceOutline,
				},
			],
		},

		{
			type: PlanType.Legend,
			tagLine: "allYouNeed_label",
			icon: Icons.Legendary,
			features: [
				{
					label: "pricing.comparisonStorage_msg",
					icon: Icons.CloudOutline,
					replacementKey: "storage",
				},
				{
					label: "pricing.calendarsPremium_label",
					icon: Icons.CalendarNumberOutline,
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
					label: "pricing.comparisonSupportPro_msg",
					icon: Icons.SmileyfaceOutline,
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
			this.paidPlanConfigs,
			attrs.availablePlans,
			attrs.selectedPlan(),
			attrs.currentPlan,
		)
		this.paidPlanConfigs = planConfigs
		attrs.selectedPlan(selectedPlan)
		m.redraw()
	}

	view({
		attrs: {
			allowSwitchingPaymentInterval,
			availablePlans,
			currentPaymentInterval,
			currentPlan,
			isApplePrice,
			priceAndConfigProvider,
			selectedPlan,
			selectedSubscriptionOptions,
			showMultiUser,
			discountDetails,
			isResubscribe,
		},
	}: Vnode<PlanBoxContainerAttrs>): Children {
		const isYearly = selectedSubscriptionOptions.paymentInterval() === PaymentInterval.Yearly
		const anyPaidPlanHasCampaign =
			discountDetails && (getHasCampaign(discountDetails[PlanType.Revolutionary], isYearly) || getHasCampaign(discountDetails[PlanType.Legend], isYearly))

		return m(
			`#plan-selector.flex-column${allowSwitchingPaymentInterval ? "" : ".mt-16"}${hasRelevantGlobalFirstYearCampaign(discountDetails ?? null) || anyPaidPlanHasCampaign ? ".mt-32" : ""}`,
			{
				"data-testid": "dialog:select-subscription",
				style: {
					position: "relative",
					...(Styles.get().isMobileLayout()
						? {
								// Ignore the horizontal paddings to use full width of the dialog for mobile
								width: `calc(100% + 2 * ${px(size.spacing_24)})`,
								left: "50%",
								transform: "translateX(-50%)",
							}
						: {
								width: "100%",
								"margin-inline": "auto",
							}),
				},
			},
			m(
				"div.flex",
				{
					style: {
						width: "100%",
					},
				},
				this.paidPlanConfigs.map((planConfig: PlanConfig, idx) => {
					const getPriceStrProps = {
						priceAndConfigProvider,
						targetPlan: planConfig.type,
						paymentInterval: selectedSubscriptionOptions.paymentInterval(),
					}
					const { referencePriceStr, priceStr } = isApplePrice ? getApplePriceStr(getPriceStrProps) : getPriceStr(getPriceStrProps)
					const isCurrentPlanAndInterval =
						currentPlan === planConfig.type && currentPaymentInterval === selectedSubscriptionOptions.paymentInterval() && !isResubscribe

					return m(PersonalPaidPlanBox, {
						planConfig: planConfig,
						price: priceStr,
						referencePrice: referencePriceStr,
						isSelected: planConfig.type === selectedPlan(),
						// We have to allow payment interval switch for iOS in the plan selector as we hide payment interval switch in the setting
						isDisabled: !!planConfig.isDisabled || isCurrentPlanAndInterval,
						isCurrentPlan: isCurrentPlanAndInterval,
						onclick: (newPlan) => selectedPlan(newPlan),
						selectedPaymentInterval: selectedSubscriptionOptions.paymentInterval,
						priceAndConfigProvider,
						isApplePrice,
						showMultiUser,
						position: idx % 2 === 0 ? "left" : "right",
						discountDetail: discountDetails?.[planConfig.type],
						freePlanVisible: availablePlans.includes(PlanType.Free),
					})
				}),
			),
			//Only show free plan when explicitly included, because we don't want to switch directly to Free anymore
			availablePlans.includes(PlanType.Free) &&
				m(PersonalFreePlanBox, {
					isSelected: selectedPlan() === PlanType.Free,
					isDisabled: !availablePlans.includes(PlanType.Free) || currentPlan === PlanType.Free,
					isCurrentPlan: currentPlan === PlanType.Free,
					onclick: (newPlan) => selectedPlan(newPlan),
					priceAndConfigProvider,
				}),
		)
	}
}
