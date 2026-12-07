import { Styles } from "./styles.js"

let alwaysSpacious = false

/**
 * Windows that only show one mail are narrow, but have no columns next to the mail, so they use the spacing of the wide layout like the main window.
 */
export function useSpaciousCardSpacing() {
	alwaysSpacious = true
}

/** whether the cards use the large spacing, which is the case for anything but the single column layout, or in a window that shows one mail */
export function isSpaciousCardSpacing(): boolean {
	return alwaysSpacious || !Styles.get().isSingleColumnLayout()
}

export function responsiveCardHMargin() {
	return isSpaciousCardSpacing() ? "mlr-24" : "mlr-8"
}

export function responsiveCardHPadding() {
	return isSpaciousCardSpacing() ? "plr-24" : "plr-8"
}
