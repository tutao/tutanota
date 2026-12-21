import m, { Component, Vnode } from "mithril"
import { component_size, font_size, px, rem, size } from "../../../../ui/size"
import { lang } from "../../../../ui/utils/LanguageViewModel"
import { type Callback } from "@tutao/utils"
import { TutanotaConstants } from "@tutao/app-env"
import { PaymentInterval, PriceAndConfigProvider } from "../utils/PriceUtils"
import Stream from "mithril/stream"
import { isLightTheme, theme, Theme } from "../../../../ui/theme.js"
import { ReplacementKey } from "../FeatureListProvider.js"
import { Icon, IconSize } from "../../../../ui/base/Icon.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { TranslationKeyType } from "../../../../ui/utils/TranslationKey.js"
import { Styles } from "../../../../ui/styles.js"
import { getFeaturePlaceholderReplacement, PlanTypeToName } from "../utils/SubscriptionUtils.js"
import { PlanBadge } from "./PlanBadge.js"
import { PlanConfig } from "./BusinessPlanContainer"
import { boxShadowHigh } from "../../../../ui/main-styles"
import { DiscountDetail, getBorderColor, getBorderRadius, getBorderWidth, getCampaignTheme, getHasCampaign, PlanBoxPosition } from "../utils/PlanSelectorUtils"
import { PromotionRibbon } from "./PromotionRibbon"
import { PlanType } from "../../../../entities/sys/Utils"

type PersonalPlanBoxAttrs = {
	planConfig: PlanConfig
	price: string
	/**
	 * Null when we do not want to show the difference between actual price and reference price.
	 */
	referencePrice?: string
	selectedPaymentInterval: Stream<PaymentInterval>
	isSelected: boolean
	isDisabled: boolean
	isCurrentPlan: boolean
	onclick: Callback<PlanType>
	priceAndConfigProvider: PriceAndConfigProvider
	isApplePrice: boolean
	showMultiUser: boolean
	position: Exclude<PlanBoxPosition, "bottom">
	discountDetail?: DiscountDetail
	freePlanVisible?: boolean
}

export class PersonalPaidPlanBox implements Component<PersonalPlanBoxAttrs> {
	private scale: string = "initial"
	private preventRescaling: boolean = true

	async oncreate({ attrs }: Vnode<PersonalPlanBoxAttrs>) {
		if (attrs.isSelected) {
			setTimeout(() => {
				this.preventRescaling = false
				m.redraw()
			}, 500)
		} else {
			this.preventRescaling = false
		}
		m.redraw()
	}

	view({
		attrs: {
			planConfig,
			price,
			referencePrice,
			selectedPaymentInterval,
			isSelected,
			isDisabled,
			isCurrentPlan,
			onclick,
			priceAndConfigProvider,
			isApplePrice,
			showMultiUser,
			position,
			discountDetail,
			freePlanVisible,
		},
	}: Vnode<PersonalPlanBoxAttrs>) {
		this.scale = isSelected && !this.preventRescaling ? TutanotaConstants.PLAN_SELECTOR_SELECTED_BOX_SCALE : "initial"
		const isYearly = selectedPaymentInterval() === PaymentInterval.Yearly
		const hasCampaign = getHasCampaign(discountDetail, isYearly)
		const campaignName = priceAndConfigProvider.getRawPricingData().globalCampaignName
		let localTheme = theme
		if (hasCampaign) {
			localTheme = getCampaignTheme(campaignName)
		}
		const strikethroughPrice = hasCampaign || isYearly ? referencePrice : undefined

		const renderFeature = this.generateRenderFeature(planConfig.type, priceAndConfigProvider, localTheme, hasCampaign)
		const getPriceHintStr = (): string => {
			if (showMultiUser) {
				return lang.getTranslationText("pricing.perUserMonth_label")
			}
			if (isApplePrice && isYearly) {
				return lang.getTranslationText("pricing.perYear_label")
			} else if (isYearly) {
				return lang.getTranslationText("pricing.perMonth_label") + " - " + lang.getTranslationText("pricing.paidYearly_label").toLowerCase()
			} else {
				return lang.getTranslationText("pricing.perMonth_label")
			}
		}

		const transformOrigin = () => {
			if (position === "right") {
				return Styles.get().isMobileLayout() ? "center right" : "center left"
			} else {
				return Styles.get().isMobileLayout() ? "center left" : "center right"
			}
		}

		return m(
			`.buyOptionBox-v2${isSelected ? ".selected" : ""}${isDisabled ? "" : ".cursor-pointer"}`,
			{
				style: {
					opacity: isDisabled ? 0.6 : 1,
					scale: this.scale,
					"z-index": isSelected ? "1" : "initial",
					"transform-origin": transformOrigin(),
					"pointer-event": isDisabled ? "none" : "initial",
				},

				onclick: () => !isDisabled && onclick(planConfig.type),
			},
			hasCampaign &&
				m(PromotionRibbon, {
					planBoxPosition: position,
					translation: discountDetail!.ribbonTranslation,
					localTheme,
					campaignName,
				}),
			m(
				"",
				{
					style: {
						cursor: isDisabled ? "not-allowed" : "pointer",
						background: isSelected ? localTheme.surface_container_high : localTheme.surface,
						color: localTheme.on_surface,
						"min-height": px(270),
						height: "100%",
						"border-style": "solid",
						"border-color": getBorderColor(isSelected, hasCampaign, localTheme),
						"border-width": getBorderWidth(isSelected, position),
						"border-radius": getBorderRadius(hasCampaign, position, freePlanVisible),
						"box-shadow": isSelected ? boxShadowHigh : "none",
						overflow: "hidden",
						padding: `${px(20)} ${px(Styles.get().isMobileLayout() ? 16 : 20)}`,
					},
				},

				m(
					".flex.items-center.pb-16",
					{
						style: {
							gap: "8px",
							...(Styles.get().isMobileLayout()
								? {
										"align-items": position === "left" ? "flex-end" : "flex-start",
										"flex-direction": "column",
									}
								: {
										...(position === "left" && { "flex-direction": "row-reverse" }),
									}),
						},
					},
					m("input[type=radio].m-0.big-radio", {
						name: "BuyOptionBox",
						checked: isSelected,
						style: {
							opacity: isDisabled ? "0" : "1",
							"accent-color": isLightTheme() ? localTheme.primary : localTheme.primary_container,
						},
						disabled: isDisabled,
					}),
					this.renderPlanName(isSelected, hasCampaign, localTheme, planConfig),
				),

				m("hr", {
					style: {
						height: px(1),
						display: "block",
						border: "none",
						opacity: isSelected ? 0.5 : 1.0,
						backgroundColor: isSelected ? localTheme.on_surface : localTheme.on_surface,
					},
				}),
				this.renderTagLine(position, hasCampaign, localTheme, isCurrentPlan, isDisabled, planConfig),
				m(".flex-space-between.gap-12.mt-16.mb-24", { style: { "flex-direction": position === "right" ? "row-reverse" : "row" } }, [
					m(
						"",
						{
							style: {
								height: px(35),
								fill: localTheme.on_surface_variant,
							},
						},
						Styles.get().bodyWidth <= 420
							? null
							: m(Icon, {
									icon: planConfig.icon,
									size: IconSize.PX32,
									style: {
										fill: localTheme.on_surface_variant,
									},
								}),
					),
					m(
						".flex.flex-column",
						{
							style: {
								"align-items": position === "right" ? "start" : "end",
							},
						},
						m(
							".flex.items-end.wrap",
							{
								style: {
									gap: px(3),
									"flex-direction": position === "right" ? "row-reverse" : "row",
									"justify-content": position === "right" ? "start" : "end",
								},
							},
							strikethroughPrice?.trim() !== "" &&
								m(
									".strike",
									{
										style: {
											color: localTheme.on_surface,
											fontSize: rem(font_size.smaller_em),
											justifySelf: "end",
										},
									},
									strikethroughPrice,
								),
							m(
								".h1",
								{
									style: {
										"line-height": "100%",
										...(isApplePrice && { "font-size": rem(size.core_20_em), "font-weight": "bold" }),
									},
								},
								price,
							),
						),
						m(
							".small.flex",
							{ style: { "justify-content": "center", "column-gap": px(1) } },
							m("span", getPriceHintStr()),
							(discountDetail?.discountType === "GlobalFirstYear" || discountDetail?.discountType === "BonusMonthsAndGlobalFirstYear") &&
								isYearly &&
								m("sup", { style: { "font-size": rem(size.core_8_em) } }, "1"),
						),
					),
				]),

				m(
					".flex.flex-column.gap-8",
					planConfig.features.map((feature) => renderFeature(feature.label, feature.icon, feature.replacementKey)),
				),
			),
		)
	}

	private renderTagLine(
		position: "left" | "right",
		hasCampaign: boolean,
		localTheme: Theme,
		isCurrentPlan: boolean,
		isDisabled: boolean,
		planConfig: PlanConfig,
	) {
		return m(
			".flex.mt-8",
			{
				style: {
					"justify-content": position === "right" ? "start" : "end",
					"flex-direction": position === "right" ? "row-reverse" : "row",
					height: px(component_size.button_height_compact),
					color: hasCampaign ? localTheme.on_surface : undefined,
				},
			},
			isCurrentPlan || isDisabled
				? m(PlanBadge, { langKey: isCurrentPlan ? "pricing.currentPlan_label" : "unavailable_label" })
				: m(".smaller", lang.get(planConfig.tagLine)),
		)
	}

	private renderPlanName(isSelected: boolean, hasCampaign: boolean, localTheme: Theme, planConfig: PlanConfig) {
		let color
		if (hasCampaign) {
			color = localTheme.on_surface
		} else {
			color = isSelected ? localTheme.primary : localTheme.on_surface
		}
		return m(
			".text-center.flex.col.center-horizontally.m-0.font-mdio",
			{
				style: {
					"font-size": rem(Styles.get().isMobileLayout() ? size.core_18_em : size.core_20_em),
					color,
				},
			},
			PlanTypeToName[planConfig.type],
		)
	}

	private generateRenderFeature(planType: PlanType, provider: PriceAndConfigProvider, localTheme: Theme, hasCampaign: boolean) {
		return (langKey: TranslationKeyType, icon: Icons, replacement?: ReplacementKey) => {
			return m(
				".flex",
				{
					style: {
						gap: px(size.spacing_4),
					},
				},
				m(Icon, {
					icon,
					style: {
						fill: localTheme.secondary,
					},
				}),
				m(
					".smaller",
					{ style: { color: hasCampaign ? localTheme.on_surface : undefined } },
					lang.get(langKey, getFeaturePlaceholderReplacement(replacement, planType, provider)),
				),
			)
		}
	}
}
