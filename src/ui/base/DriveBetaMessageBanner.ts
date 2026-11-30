import m, { Component, Vnode, VnodeDOM } from "mithril"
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
	private isTall: boolean = false

	onupdate(vnode: VnodeDOM<DriveBetaBannerAttrs>) {
		const { dom } = vnode
		const newTall = dom.getBoundingClientRect().height > COLUMN_THRESHOLD
		if (newTall !== this.isTall) {
			this.isTall = newTall
			m.redraw()
		}
	}
	oncreate(vnode: VnodeDOM<DriveBetaBannerAttrs>) {
		const { dom } = vnode
		this.isTall = dom.getBoundingClientRect().height > COLUMN_THRESHOLD
	}

	view({ attrs: { button } }: Vnode<DriveBetaBannerAttrs>) {
		const flexDir = this.isTall ? ".col" : ".row"

		return m(
			".flex-start.full-width.gap-4.mb-16.mt-16.p-24.border-radius-12.items-center" + flexDir,
			{
				style: {
					background: theme.warning_container,
					border: `${px(2)} solid ${theme.on_warning_container}`,
					marginInline: "auto",
				},
			},
			m(".b.center", lang.getTranslationText("driveOpenBeta_label")),
			m(".normal-font-size.center.pb-8", lang.getTranslationText("driveOpenBetaFeedback_label")),
			button &&
				m(SecondaryButton, {
					label: button.label,
					onclick: button.onclick,
					style: {
						border: `${px(2)} solid ${theme.on_warning_container}`,
					},
				}),
		)
	}
}
