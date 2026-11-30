import m from "mithril"
import { px } from "../size"
import { Icons } from "../base/icons/Icons"
import { Icon, IconSize } from "../base/Icon.js"
import { ButtonColor, getColors } from "../base/Button.js"
import { EditorIcon, EditorIcons } from "./EditorIcons.js"
import { lang, TranslationKey } from "../utils/LanguageViewModel"
import { Keys } from "../utils/KeyboardKeys"
import type { EditorStyles, Style } from "./Editor.js"

export interface SelectionToolbarActions {
	getStyles: () => EditorStyles
	onToggleStyle: (style: Style) => void
	onLink: () => void
	onClearFormatting: () => void
	getSelectionRect: () => DOMRect | null
}

/**
 * Lightweight non-modal floating bubble toolbar shown above a non-collapsed text selection.
 * Keeps focus and selection in the editor so formatting can be applied with a single click.
 */
export class SelectionToolbarController {
	private portal: HTMLElement | null = null
	private visible = false
	private lastRect: DOMRect | null = null

	private readonly handleDocumentMouseDown = (e: MouseEvent) => {
		const target = e.target as Node | null
		if (!target) return
		if (this.portal?.contains(target)) {
			return
		}
		this.hide()
	}

	private readonly handleDocumentKeyDown = (e: KeyboardEvent) => {
		if (e.key.toLowerCase() === Keys.ESC.code && this.visible) {
			this.hide()
		}
	}

	private readonly handleViewportChange = () => {
		if (!this.visible) {
			return
		}
		const rect = this.actions.getSelectionRect()
		if (!rect || (rect.width === 0 && rect.height === 0)) {
			this.hide()
			return
		}
		this.lastRect = rect
		this.render()
	}

	constructor(private readonly actions: SelectionToolbarActions) {}

	isVisible(): boolean {
		return this.visible && this.portal != null
	}

	show(rect: DOMRect): void {
		this.lastRect = rect
		this.visible = true
		if (!this.portal) {
			this.portal = document.createElement("div")
			this.portal.className = "rich-text-selection-toolbar-portal"
			document.body.appendChild(this.portal)
			window.addEventListener("mousedown", this.handleDocumentMouseDown, true)
			window.addEventListener("keydown", this.handleDocumentKeyDown, true)
			window.addEventListener("scroll", this.handleViewportChange, true)
			window.visualViewport?.addEventListener("resize", this.handleViewportChange)
			window.visualViewport?.addEventListener("scroll", this.handleViewportChange)
		}
		this.render()
	}

	refresh(): void {
		if (!this.visible) {
			return
		}
		const rect = this.actions.getSelectionRect()
		if (rect && (rect.width > 0 || rect.height > 0)) {
			this.lastRect = rect
		}
		this.render()
	}

	hide(): void {
		this.visible = false
		this.lastRect = null
		if (this.portal) {
			m.render(this.portal, null)
			this.portal.remove()
			this.portal = null
			window.removeEventListener("mousedown", this.handleDocumentMouseDown, true)
			window.removeEventListener("keydown", this.handleDocumentKeyDown, true)
			window.removeEventListener("scroll", this.handleViewportChange, true)
			window.visualViewport?.removeEventListener("resize", this.handleViewportChange)
			window.visualViewport?.removeEventListener("scroll", this.handleViewportChange)
		}
	}

	private render(): void {
		if (!this.portal || !this.lastRect || !this.visible) {
			return
		}
		const rect = this.lastRect
		const styles = this.actions.getStyles()
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const estimatedWidth = 264
		const estimatedHeight = 40
		const centeredLeft = rect.left + rect.width / 2 - estimatedWidth / 2
		const left = Math.max(8, Math.min(centeredLeft, viewportWidth - estimatedWidth - 8))
		const openBelow = rect.top - estimatedHeight - 8 < 8 && rect.bottom + estimatedHeight + 8 <= viewportHeight
		const top = openBelow ? rect.bottom + 8 : Math.max(8, rect.top - estimatedHeight - 8)
		const iconColor = getColors(ButtonColor.Content).button

		const iconBtn = (labelKey: TranslationKey, active: boolean, iconNode: m.Children, onclick: () => void) =>
			m(
				"button.rich-text-bubble-btn.state-bg",
				{
					type: "button",
					class: active ? "selected" : "",
					"aria-pressed": String(active),
					"aria-label": lang.get(labelKey),
					title: lang.get(labelKey),
					onclick: (e: MouseEvent) => {
						e.preventDefault()
						e.stopPropagation()
						onclick()
						if (this.visible) {
							this.render()
						}
					},
				},
				iconNode,
			)

		m.render(
			this.portal,
			m(
				".rich-text-selection-toolbar.elevated-bg.dropdown-shadow.flex.items-center",
				{
					role: "toolbar",
					"aria-label": lang.get("editorSelectionFormatting_label"),
					onmousedown: (e: MouseEvent) => e.preventDefault(),
					style: {
						position: "fixed",
						left: px(left),
						top: px(top),
					},
				},
				[
					iconBtn("formatTextBold_msg", styles.b, m(Icon, { icon: Icons.Bold, size: IconSize.PX20, style: { fill: iconColor } }), () =>
						this.actions.onToggleStyle("b"),
					),
					iconBtn("formatTextItalic_msg", styles.i, m(Icon, { icon: Icons.Italic, size: IconSize.PX20, style: { fill: iconColor } }), () =>
						this.actions.onToggleStyle("i"),
					),
					iconBtn("formatTextUnderline_msg", styles.u, m(Icon, { icon: Icons.Underline, size: IconSize.PX20, style: { fill: iconColor } }), () =>
						this.actions.onToggleStyle("u"),
					),
					iconBtn("editorStrikethrough_action", styles.s, m(EditorIcon, { icon: EditorIcons.Strikethrough, size: IconSize.PX20 }), () =>
						this.actions.onToggleStyle("s"),
					),
					iconBtn("formatTextMonospace_msg", styles.c, m(Icon, { icon: Icons.Code, size: IconSize.PX20, style: { fill: iconColor } }), () =>
						this.actions.onToggleStyle("c"),
					),
					m(".rich-text-toolbar-divider"),
					iconBtn(
						styles.a ? "edit_action" : "makeLink_action",
						styles.a,
						m(Icon, { icon: Icons.Chainlink, size: IconSize.PX20, style: { fill: iconColor } }),
						() => {
							this.hide()
							this.actions.onLink()
						},
					),
					iconBtn("removeFormatting_action", false, m(Icon, { icon: Icons.FormatClear, size: IconSize.PX20, style: { fill: iconColor } }), () =>
						this.actions.onClearFormatting(),
					),
				],
			),
		)
	}
}
