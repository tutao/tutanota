import { Styles } from "./styles.js"
import { px, size } from "./size.js"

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

/** The gap between the toolbar and the first card, and between two cards. Shared by every view that shows toolbar and mail cards, also in the windows. */
export const cardGap = size.spacing_24

/**
 * Left margin of the cards, overrides the one of {@link responsiveCardHMargin}. In the wide layout the column resize element takes some space next to
 * the cards, so the gap is made smaller. Undefined for the narrow layout.
 */
export function cardLeftMargin(): string | undefined {
	return isSpaciousCardSpacing() ? px(size.spacing_16) : undefined
}

export function responsiveCardHMargin() {
	return isSpaciousCardSpacing() ? "mlr-24" : "mlr-8"
}

export function responsiveCardHPadding() {
	return isSpaciousCardSpacing() ? "plr-24" : "plr-8"
}
