import { pureComponent } from "./base/PureComponent.js"
import m from "mithril"
import { component_size, px, size } from "./size.js"
import { cardGap, cardLeftMargin, responsiveCardHMargin } from "./cards.js"

/** Toolbar layout that is used in the second/list column. */
export const DesktopListToolbar = pureComponent((__, children) => {
	return m(
		".flex.pt-4.pb-4.items-center.list-bg",
		{
			style: {
				"border-radius": `${size.radius_8}px 0 0 ${size.radius_8}px`,
				// matching the list
				marginLeft: `5px`,
				marginBottom: px(cardGap),
			},
		},
		children,
	)
})

export interface DesktopViewerToolbarAttrs {
	/**
	 * For a window that only shows the viewer: there is no list next to the toolbar, so it is rounded on all sides, aligned with the cards and has a small
	 * margin above.
	 */
	standalone?: boolean
}

/** Toolbar layout that is used in the third/viewer column. */
export const DesktopViewerToolbar = pureComponent<DesktopViewerToolbarAttrs | null>((attrs, children) => {
	const standalone = attrs?.standalone === true
	// The viewer below will (or at least should) reserve some space for the scrollbar. To match that we put `scrollbar-gutter: stable` and for it to have
	// effect we put `overflow-y: hidden`.
	//
	// The outer wrapper will give us margins and padding for the scrollbar and the inner one will actually have to visible background
	//
	// see comment for .scrollbar-gutter-stable-or-fallback
	return m(
		".scrollbar-gutter-stable-or-fallback.overflow-y-hidden.noprint",
		{
			class: responsiveCardHMargin(),
			style: {
				marginLeft: standalone ? cardLeftMargin() : 0,
				marginTop: standalone ? px(size.spacing_8) : undefined,
				marginBottom: px(cardGap),
			},
		},
		m(
			".flex.list-bg.pt-4.pb-4.plr-12",
			{
				style: {
					"border-radius": standalone ? px(size.radius_8) : `0 ${size.radius_8}px ${size.radius_8}px 0`,
				},
			},
			[
				// Height keeps the toolbar showing for consistency, even if there are no actions
				m(".flex-grow", { style: { height: px(component_size.button_height) } }),
				children,
			],
		),
	)
})
