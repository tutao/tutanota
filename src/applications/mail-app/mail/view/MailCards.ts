import m, { Children, VnodeDOM } from "mithril"
import { theme } from "../../../../ui/theme.js"
import { component_size, px } from "../../../../ui/size.js"
import { Styles } from "../../../../ui/styles.js"
import { cardGap, cardLeftMargin, responsiveCardHMargin } from "../../../../ui/cards.js"

/**
 * The frame in which mails are shown as cards below the toolbar, see {@link DesktopViewerToolbar}. Everything that shows mails (the viewer of the main window,
 * the window of a popped out mail, the window of an .eml file) is built from these so that spacing and looks only have to be changed here.
 */

/** Scrollable area that holds the {@link mailCard}s. */
export function mailCardScroller(attrs: { oncreate?: (vnode: VnodeDOM) => void }, content: Children): Children {
	return m(".fill-absolute.nav-bg.flex.col", [
		// see comment for .scrollbar-gutter-stable-or-fallback
		m(".flex-grow.overflow-y-scroll", { oncreate: attrs.oncreate }, content),
	])
}

/** One mail. Cards below the first one are separated by the same gap as the one between the toolbar and the first card. */
export function mailCard(attrs: { key?: string | number; isFirst: boolean }, content: Children): Children {
	return m(
		".mlr-safe-inset",
		{ key: attrs.key },
		m(
			".border-radius-12.rel",
			{
				class: responsiveCardHMargin(),
				style: {
					backgroundColor: theme.surface,
					marginTop: attrs.isFirst ? 0 : px(cardGap),
					marginLeft: cardLeftMargin(),
				},
			},
			content,
		),
	)
}

/**
 * Having more room at the bottom allows the last email so it is (almost) always in the same place on the screen.
 * We reduce space by 100 for the header of the viewer and a bit more
 */
export function mailCardFooter(): Children {
	const height =
		document.body.offsetHeight -
		(Styles.get().isUsingBottomNavigation() ? component_size.navbar_height_mobile + component_size.bottom_nav_bar : component_size.navbar_height) -
		300
	return m(".mt-32.noprint", { style: { height: px(height) } })
}
