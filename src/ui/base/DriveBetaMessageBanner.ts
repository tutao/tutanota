import m, { Component, Vnode } from "mithril"
import { theme } from "../theme"
import { lang } from "../utils/LanguageViewModel"
import { px } from "../size"
import { SecondaryButton } from "./buttons/VariantButtons"
import { BaseButtonAttrs } from "./buttons/BaseButton"

const COLUMN_THRESHOLD = 120
interface DriveBetaBannerAttrs {
	button: BaseButtonAttrs
}

/*
 * Copy of message banner with fixed attributes
 * Remove after open beta of drive
 */
export class DriveBetaBanner implements Component<DriveBetaBannerAttrs> {
	view({ attrs: { button } }: Vnode<DriveBetaBannerAttrs>) {
		return m(
			".flex-start.full-width.gap-4.mb-16.mt-16.p-24.border-radius-12.items-center.col",
			{
				style: {
					background: theme.warning_container,
					border: `${px(2)} solid ${theme.on_warning_container}`,
					marginInline: "auto",
				},
			},
			m(".b.h5.center", lang.getTranslationText("driveOpenBeta_label")),
			m(".normal-font-size.center.pb-8", lang.getTranslationText("driveOpenBetaFeedback_label")),
			button &&
				m(SecondaryButton, {
					label: button.label,
					onclick: button.onclick,
					style: {
						border: `${px(2)} solid ${theme.on_warning_container}`,
						height: "auto",
						whiteSpace: "wrap",
						paddingInline: "0",
					},
					width: "full",
				}),
		)
	}
}
