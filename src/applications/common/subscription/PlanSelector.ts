import m, { Children, Component, Vnode } from "mithril"
import { InfoLink, lang } from "../../../ui/utils/LanguageViewModel"
import { PaymentInterval, PriceAndConfigProvider } from "./utils/PriceUtils"
import { SelectedSubscriptionOptions } from "./FeatureListProvider"
import { lazy } from "@tutao/utils"
import { component_size, px, size } from "../../../ui/size.js"
import { PrimaryButton, PrimaryButtonAttrs, SecondaryButton, TertiaryButton, TertiaryButtonAttrs } from "../../../ui/base/buttons/VariantButtons.js"
import Stream from "mithril/stream"
import stream from "mithril/stream"
import { theme } from "../../../ui/theme.js"
import { boxShadowHigh } from "../../../ui/main-styles.js"
import { WindowFacadeSingleton } from "../misc/WindowFacade.js"
import { PaymentIntervalSwitch } from "./components/PaymentIntervalSwitch.js"
import { PersonalPlanContainer } from "./components/PersonalPlanContainer.js"
import { BusinessPlanContainer } from "./components/BusinessPlanContainer.js"
import { getSafeAreaInsetBottom } from "../../../ui/HtmlUtils.js"
import { DiscountDetails, hasRelevantGlobalFirstYearCampaign, isPersonalPlanAvailable, shouldFixButtonPosition } from "./utils/PlanSelectorUtils.js"
import { Styles } from "../../../ui/styles"
import { EnvProviderSingleton, PaymentSetup } from "@tutao/app-env"
import { AvailablePlanType, NewBusinessPlans, NewPersonalPlans, PlanType, SubscriptionType } from "../../../entities/sys/Utils"

export type PlanSelectorAttr = {
	options: SelectedSubscriptionOptions
	actionButtons: SubscriptionActionButtons
	priceAndConfigProvider: PriceAndConfigProvider
	availablePlans: readonly AvailablePlanType[]
	isExternalStorePrice: boolean
	currentPlan?: PlanType
	currentPaymentInterval?: PaymentInterval
	allowSwitchingPaymentInterval: boolean
	showMultiUser: boolean
	discountDetails?: DiscountDetails
	targetPlan: PlanType
	onContinue?: any
	newSignupFlow?: boolean
	personalPlansAvailable: boolean
	forceMobileBusinessLayout?: boolean
	isResubscribe: boolean
}

export class PlanSelector implements Component<PlanSelectorAttr> {
	private readonly selectedPlan: Stream<PlanType>
	private shouldFixButtonPos: boolean = false

	constructor({ attrs }: Vnode<PlanSelectorAttr>) {
		this.selectedPlan = stream(attrs.targetPlan)
	}

	oncreate({ attrs: { availablePlans, currentPlan } }: Vnode<PlanSelectorAttr>) {
		this.handleResize()
		WindowFacadeSingleton.windowFacade.addResizeListener(this.handleResize)
	}

	onbeforeremove(): void {
		WindowFacadeSingleton.windowFacade.removeResizeListener(this.handleResize)
	}

	view({
		attrs: {
			options,
			priceAndConfigProvider,
			actionButtons,
			availablePlans,
			isExternalStorePrice,
			currentPlan,
			currentPaymentInterval,
			allowSwitchingPaymentInterval,
			showMultiUser,
			discountDetails,
			onContinue,
			newSignupFlow = false,
			personalPlansAvailable = true,
			forceMobileBusinessLayout,
			isResubscribe,
		},
	}: Vnode<PlanSelectorAttr>): Children {
		const isYearly = options.paymentInterval() === PaymentInterval.Yearly
		options.businessUse(!isPersonalPlanAvailable(availablePlans) ? true : options.businessUse())
		const renderFootnoteElement = (): Children => {
			if (hasRelevantGlobalFirstYearCampaign(discountDetails ?? null, options.businessUse() ? SubscriptionType.Business : SubscriptionType.Personal)) {
				return m(".flex.column-gap-4", m("span", m("sup", "1")), m("span", lang.get("pricing.firstYearDiscountOnly_msg")))
			}

			return undefined
		}

		const getContinueButtonWidth = () => {
			if (!newSignupFlow || Styles.get().isMobileLayout() || this.shouldFixButtonPos) return "full"
			return "flex"
		}

		const renderActionButton = (onContinue: any): Children => {
			let temp = (event: any, dom: any) => actionButtons[this.selectedPlan() as AvailablePlans]().onclick(event, dom)
			if (onContinue) {
				temp = () => onContinue(this.selectedPlan())
			}
			return m(
				`.gap-8${!this.shouldFixButtonPos && newSignupFlow ? "" : ".full-width"}`,
				{
					style: {
						"padding-inline": this.shouldFixButtonPos ? px(size.spacing_16) : 0,
						display: "inline-grid",
						"grid-auto-flow": Styles.get().isMobileLayout() || !newSignupFlow ? "row" : "column",
						"grid-auto-columns": "1fr",
						"margin-left": newSignupFlow ? "auto" : "initial",
						"max-width": newSignupFlow ? "initial" : px(400),
						width: Styles.get().isMobileLayout() || !newSignupFlow ? "100%" : "fit-content",
					},
				},
				!this.shouldFixButtonPos && personalPlansAvailable && this.renderAdditionalButton(newSignupFlow, options),
				m(PrimaryButton, {
					// The label text for go european campaign shall not be translated.
					label: "continue_action",
					width: getContinueButtonWidth(),
					onclick: temp,
					style: { order: 0 },
					disabled: !this.isMatchingPlanSelected(options),
				}),
			)
		}

		const renderPaymentIntervalSwitch = () => {
			return m(
				".flex.gap-12.items-center",
				m(`div.right.full-width${isYearly ? ".font-weight-600" : ""}`, lang.getTranslationText("pricing.yearly_label")),
				m(PaymentIntervalSwitch, {
					state: isYearly ? "left" : "right",
					onclick: (value) => {
						const targetInterval = value === "left" ? PaymentInterval.Yearly : PaymentInterval.Monthly
						options.paymentInterval(targetInterval)
						// Switch the selectedPlan to another plan to do not select the current plan with the current interval
						if (targetInterval === currentPaymentInterval && this.selectedPlan() === currentPlan && !isResubscribe) {
							if (options.businessUse()) {
								this.selectedPlan(currentPlan === PlanType.Advanced ? PlanType.Unlimited : PlanType.Advanced)
							} else {
								this.selectedPlan(currentPlan === PlanType.Revolutionary ? PlanType.Legend : PlanType.Revolutionary)
							}
						}
					},
					ariaLabel: lang.get("emptyString_msg"),
				}),
				m(`div.left.full-width${!isYearly ? ".font-weight-600" : ""}`, lang.getTranslationText("pricing.monthly_label")),
			)
		}

		const bottomPad = Math.max(size.spacing_16, getSafeAreaInsetBottom())
		return m(
			".flex.flex-column.gap-32",
			{
				style: this.shouldFixButtonPos && {
					"padding-bottom": px(component_size.button_height + size.spacing_16 + getSafeAreaInsetBottom()),
				},
				lang: lang.code,
			},
			[
				m(
					".flex.flex-column.gap-32",
					!(availablePlans.length === 1 && availablePlans.includes(PlanType.Free)) && allowSwitchingPaymentInterval && renderPaymentIntervalSwitch(),
				),

				m(options.businessUse() ? BusinessPlanContainer : PersonalPlanContainer, {
					allowSwitchingPaymentInterval,
					availablePlans,
					currentPaymentInterval,
					currentPlan,
					isApplePrice: isExternalStorePrice,
					priceAndConfigProvider,
					selectedPlan: this.selectedPlan,
					selectedSubscriptionOptions: options,
					showMultiUser,
					discountDetails,
					forceMobileLayout: forceMobileBusinessLayout,
					isResubscribe: isResubscribe,
				}),
				m(
					`#continue-wrapper.flex-v-start.items-center.pt-16${newSignupFlow ? "" : ".plr-16"}`,
					{
						style: this.shouldFixButtonPos && {
							position: "fixed",
							height: px(component_size.button_height + size.spacing_16 + bottomPad),
							bottom: 0,
							left: 0,
							right: 0,
							"padding-bottom": px(bottomPad),
							"background-color": theme.surface,
							"z-index": 1,
							"box-shadow": boxShadowHigh,
						},
					},

					renderActionButton(onContinue),
				),

				this.shouldFixButtonPos && this.renderAdditionalButton(newSignupFlow, options),

				!(availablePlans.length === 1 && availablePlans.includes(PlanType.Free)) &&
					m(
						".flex.flex-column",
						{
							style: {
								width: "100%",
								"margin-inline": "auto",
							},
						},
						[
							m(
								".small.mb-16",
								options.businessUse()
									? lang.get("pricing.subscriptionPeriodInfoBusiness_msg")
									: lang.get("pricing.subscriptionPeriodInfoPrivate_msg"),
							),
							m(".small.mb-16", renderFootnoteElement()),
						],
					),
			],
		)
	}
	private isMatchingPlanSelected(options: SelectedSubscriptionOptions): boolean {
		if (options.businessUse() && NewBusinessPlans.includes(this.selectedPlan() as AvailablePlanType)) {
			return true
		} else if (!options.businessUse() && NewPersonalPlans.includes(this.selectedPlan() as AvailablePlanType)) {
			return true
		}
		return false
	}

	private renderAdditionalButton(newSignupFlow: undefined | boolean, options: SelectedSubscriptionOptions) {
		if (!newSignupFlow || EnvProviderSingleton.envProvider.getPaymentSetup() !== PaymentSetup.Default) {
			return null
		}
		if (options.businessUse()) {
			return m(SecondaryButton, {
				label: "contactSales_action",
				width: "flex",
				onclick: () => WindowFacadeSingleton.windowFacade.openLink(InfoLink.Sales),
				style: {
					order: Styles.get().isMobileLayout() ? 1 : -1,
				},
			} satisfies TertiaryButtonAttrs)
		} else {
			return m(TertiaryButton, {
				label: "businessUse_action",
				width: "flex",
				onclick: () => options.businessUse(true),
				style: {
					order: Styles.get().isMobileLayout() ? 1 : -1,
				},
			} satisfies TertiaryButtonAttrs)
		}
	}

	/**
	 * Change the position of the "Continue" button to be fixed on the bottom
	 * if there is not enough space to show the button without scrolling.
	 */
	private readonly handleResize = () => {
		this.shouldFixButtonPos = shouldFixButtonPosition()
	}
}

export type AvailablePlans = PlanType.Revolutionary | PlanType.Legend | PlanType.Free

export type SubscriptionActionButtons = Record<AvailablePlans, lazy<PrimaryButtonAttrs>>
