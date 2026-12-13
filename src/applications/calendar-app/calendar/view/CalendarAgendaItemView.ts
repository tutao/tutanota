import m, { Children, Component, Vnode } from "mithril"
import { theme } from "../../../../ui/theme.js"
import { Styles } from "../../../../ui/styles.js"
import { DefaultAnimationTime } from "../../../../ui/animation/Animations.js"
import { px } from "../../../../ui/size.js"
import { TabIndex } from "../../../../platform-kit/app-env"
import { getDisplayEventTitle } from "../gui/CalendarGuiUtils.js"
import { EventWrapper } from "./CalendarViewModel.js"
import { normalizeColorHex } from "../../../../ui/base/GuiUtils"

export interface CalendarAgendaItemViewAttrs {
	day: Date
	calendarTimeZone: string
	event: EventWrapper
	calendarColor: string
	click: (domEvent: MouseEvent) => unknown
	keyDown: (event: KeyboardEvent) => unknown
	timeText: string
	selected?: boolean
	height?: number
	id: string
	textDecoration?: string | undefined
}

export class CalendarAgendaItemView implements Component<CalendarAgendaItemViewAttrs> {
	private isFocused: boolean = false

	view({ attrs }: Vnode<CalendarAgendaItemViewAttrs>): Children {
		const eventTitle = getDisplayEventTitle(attrs.event.event.summary)

		let border: string | undefined = undefined
		let backgroundColor = CalendarAgendaItemView.getBackground(attrs.selected ?? false, this.isFocused)

		const normalizedColor = normalizeColorHex(attrs.event.color)
		border = attrs.event.flags.isGhost
			? `1px dashed ${theme.outline}`
			: attrs.event.flags.isDeclined
				? `1px solid ${theme.outline}`
				: `1px solid ${normalizedColor}`

		if (attrs.event.flags.isGhost || attrs.event.flags.isDeclined) {
			backgroundColor = attrs.selected ? theme.surface_container_highest : theme.surface_container_high
			//border = attrs.selected ? "1px solid transparent" : `1px dashed ${theme.outline}`
			//textDecoration = attrs.event.flags.isDeclined ?? "line-through"
		}

		return m(
			".flex.items-center.click.plr-12.border-radius.pt-8.pb-8.rel.limit-width.full-width",
			{
				// Implement the background color via JavaScript on Desktop, so we can react to `attrs.selected`
				class: Styles.get().isDesktopLayout() ? "hide-outline" : "state-bg",
				id: attrs.id,
				tabIndex: TabIndex.Default,
				onclick: attrs.click,
				onkeydown: (event: KeyboardEvent) => attrs.keyDown(event),
				onfocus: () => (this.isFocused = true),
				onblur: () => (this.isFocused = false),
				style: {
					transition: `background ${DefaultAnimationTime}ms`,
					background: backgroundColor,
					border: attrs.event.flags.isGhost
						? `1px dashed ${theme.outline}`
						: attrs.event.flags.isDeclined
							? `1px solid ${theme.outline}`
							: `1px solid ${normalizedColor}`,

					height: attrs.height ? px(attrs.height) : undefined,
					textDecoration: attrs.event.flags.isDeclined ? "line-through" : undefined,
				},
			},
			[
				m(".icon.circle.abs", {
					style: {
						visibility: attrs.event.flags.isGhost || attrs.event.flags.isDeclined ? "hidden" : undefined,
						backgroundColor: `#${attrs.calendarColor}`,
					} satisfies Partial<CSSStyleDeclaration>,
				}),
				m(".flex.col.min-width-0.pl-32", [m("p.b.m-0.text-ellipsis", eventTitle), m(".text-ellipsis", attrs.timeText)]),
			],
		)
	}

	private static getBackground(isSelected: boolean, isFocused: boolean) {
		if (Styles.get().isDesktopLayout()) {
			if (isSelected) {
				return theme.state_bg_hover
			} else {
				if (isFocused) {
					return theme.state_bg_focus
				} else {
					return theme.surface
				}
			}
		} else {
			return undefined
		}
	}
}
