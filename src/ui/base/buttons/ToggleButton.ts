import m, { Children, Component, Vnode } from "mithril"
import { AllIcons, Icon, IconSize } from "../Icon.js"
import { MaybeTranslation } from "../../utils/LanguageViewModel.js"
import { ButtonColor, getColors } from "../Button.js"
import { ButtonSize } from "../ButtonSize.js"
import { BaseButton } from "./BaseButton.js"
import { TabIndex } from "../../../platform-kit/app-env"

export interface ToggleButtonAttrs {
	icon: AllIcons
	// The title should not change on toggle. See: https://www.w3.org/WAI/ARIA/apg/patterns/button/
	title: MaybeTranslation
	toggled: boolean
	onToggled: (selected: boolean, event: MouseEvent) => unknown
	colors?: ButtonColor
	size?: ButtonSize
	style?: Record<string, any>
	disabled?: boolean
	tabindex?: TabIndex
	onkeydown?: (event: KeyboardEvent) => unknown
}

export class ToggleButton implements Component<ToggleButtonAttrs> {
	view({ attrs }: Vnode<ToggleButtonAttrs>): Children {
		return m(BaseButton, {
			label: attrs.title,
			icon: m(Icon, {
				icon: attrs.icon,
				container: "div",
				class: "center-h",
				size: IconSize.PX24,
				style: {
					fill: getColors(attrs.colors ?? ButtonColor.Content).button,
				},
			}),
			class: `toggle-button ${attrs.disabled ? "disabled" : "state-bg"} ${attrs.size === ButtonSize.Compact ? "compact" : ""}`,
			style: attrs.style,
			pressed: attrs.toggled,
			disabled: attrs.disabled,
			tabindex: attrs.tabindex,
			onkeydown: attrs.onkeydown,
			onclick: (e: MouseEvent) => attrs.onToggled(!attrs.toggled, e),
		})
	}
}
