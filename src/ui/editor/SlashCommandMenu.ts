import m from "mithril"
import { px } from "../size"
import { PosRect } from "../utils/PosRect"
import { lang, TranslationKey } from "../utils/LanguageViewModel"

export type SlashCommandId = "h1" | "h2" | "h3" | "ul" | "ol" | "blockquote" | "codeblock" | "hr" | "table"

export interface SlashCommandItem {
	id: SlashCommandId
	badge: string
	labelKey: TranslationKey
	keywords: string
}

export const SLASH_COMMANDS: ReadonlyArray<SlashCommandItem> = Object.freeze([
	{ id: "h1", badge: "H1", labelKey: "editorBlockHeading1_label", keywords: "h1 heading title header 1" },
	{ id: "h2", badge: "H2", labelKey: "editorBlockHeading2_label", keywords: "h2 heading subtitle header 2" },
	{ id: "h3", badge: "H3", labelKey: "editorBlockHeading3_label", keywords: "h3 heading section header 3" },
	{ id: "ul", badge: "•", labelKey: "formatTextUl_msg", keywords: "ul bullet unordered list" },
	{ id: "ol", badge: "1.", labelKey: "formatTextOl_msg", keywords: "ol numbered ordered list" },
	{ id: "blockquote", badge: "“”", labelKey: "editorBlockquote_action", keywords: "quote blockquote callout" },
	{ id: "codeblock", badge: "</>", labelKey: "editorCodeBlock_action", keywords: "code pre snippet block" },
	{ id: "hr", badge: "—", labelKey: "editorHorizontalRule_action", keywords: "hr divider line rule separator" },
	{ id: "table", badge: "⊞", labelKey: "editorInsertTableDefault_action", keywords: "table grid rows columns" },
])

export interface SlashCommandTriggerMatch {
	query: string
}

const SLASH_TRIGGER_REGEX = /^\/([a-zA-Z0-9_-]*)$/

/**
 * Matches a `/command` trigger ONLY when it starts at the beginning of a block (ignoring zero-width spaces),
 * so URLs (`https://...`) and mid-sentence slashes (`and/or`) never open the palette.
 */
export function matchSlashCommandTrigger(blockTextBeforeCursor: string): SlashCommandTriggerMatch | null {
	const cleaned = blockTextBeforeCursor.replace(/\u200B/g, "")
	const match = SLASH_TRIGGER_REGEX.exec(cleaned)
	if (!match) {
		return null
	}
	return { query: (match[1] ?? "").toLowerCase() }
}

export function filterSlashCommands(query: string): SlashCommandItem[] {
	const normalized = query.trim().toLowerCase()
	if (!normalized) {
		return [...SLASH_COMMANDS]
	}
	return SLASH_COMMANDS.filter((item) => {
		const label = lang.get(item.labelKey).toLowerCase()
		return item.id.includes(normalized) || item.keywords.includes(normalized) || label.includes(normalized)
	})
}

export interface SlashCommandMenuActions {
	onSelect: (command: SlashCommandItem) => void
	onDismiss?: () => void
}

/**
 * Non-modal floating `/` slash command palette anchored at the caret.
 */
export class SlashCommandMenuController {
	private portal: HTMLElement | null = null
	private items: SlashCommandItem[] = []
	private selectedIndex = 0
	private anchorRect: PosRect | null = null

	private readonly handleDocumentMouseDown = (e: MouseEvent) => {
		const target = e.target as Node | null
		if (!target) return
		if (this.portal?.contains(target)) {
			return
		}
		this.hide()
	}

	private readonly handleScroll = () => {
		if (this.isVisible()) {
			this.hide()
		}
	}

	constructor(private readonly actions: SlashCommandMenuActions) {}

	isVisible(): boolean {
		return this.portal != null && this.items.length > 0
	}

	show(items: SlashCommandItem[], anchorRect: PosRect): void {
		if (items.length === 0) {
			this.hide()
			return
		}
		const prevId = this.items[this.selectedIndex]?.id
		this.items = items
		const preservedIdx = prevId ? items.findIndex((i) => i.id === prevId) : -1
		this.selectedIndex = preservedIdx >= 0 ? preservedIdx : 0
		this.anchorRect = anchorRect

		if (!this.portal) {
			this.portal = document.createElement("div")
			this.portal.className = "rich-text-slash-menu-portal"
			document.body.appendChild(this.portal)
			window.addEventListener("mousedown", this.handleDocumentMouseDown, true)
			window.addEventListener("scroll", this.handleScroll, true)
			window.visualViewport?.addEventListener("resize", this.handleScroll)
		}
		this.render()
	}

	hide(): void {
		this.items = []
		this.selectedIndex = 0
		this.anchorRect = null
		if (this.portal) {
			m.render(this.portal, null)
			this.portal.remove()
			this.portal = null
			window.removeEventListener("mousedown", this.handleDocumentMouseDown, true)
			window.removeEventListener("scroll", this.handleScroll, true)
			window.visualViewport?.removeEventListener("resize", this.handleScroll)
		}
	}

	handleKeyDown(e: KeyboardEvent): boolean {
		if (!this.isVisible()) {
			return false
		}
		switch (e.key) {
			case "ArrowDown":
				e.preventDefault()
				e.stopPropagation()
				e.stopImmediatePropagation()
				this.selectedIndex = (this.selectedIndex + 1) % this.items.length
				this.render()
				this.scrollSelectedIntoView()
				return true
			case "ArrowUp":
				e.preventDefault()
				e.stopPropagation()
				e.stopImmediatePropagation()
				this.selectedIndex = (this.selectedIndex - 1 + this.items.length) % this.items.length
				this.render()
				this.scrollSelectedIntoView()
				return true
			case "Enter":
			case "Tab": {
				const selected = this.items[this.selectedIndex]
				if (!selected) {
					return false
				}
				e.preventDefault()
				e.stopPropagation()
				e.stopImmediatePropagation()
				this.hide()
				this.actions.onSelect(selected)
				return true
			}
			case "Escape":
				e.preventDefault()
				e.stopPropagation()
				e.stopImmediatePropagation()
				this.hide()
				this.actions.onDismiss?.()
				return true
			default:
				return false
		}
	}

	private scrollSelectedIntoView(): void {
		const el = this.portal?.querySelector(".rich-text-slash-item.selected") as HTMLElement | null
		el?.scrollIntoView?.({ block: "nearest" })
	}

	private render(): void {
		if (!this.portal || !this.anchorRect || this.items.length === 0) {
			return
		}
		const rect = this.anchorRect
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const panelWidth = 240
		const estimatedHeight = Math.min(288, this.items.length * 36 + 12)
		const left = Math.max(8, Math.min(rect.left, viewportWidth - panelWidth - 8))
		const openAbove = rect.bottom + estimatedHeight + 8 > viewportHeight && rect.top > estimatedHeight + 8
		const top = openAbove ? Math.max(8, rect.top - estimatedHeight - 4) : rect.bottom + 4

		m.render(
			this.portal,
			m(
				".rich-text-slash-menu.elevated-bg.dropdown-shadow",
				{
					role: "listbox",
					"aria-label": lang.get("editorSlashCommands_label"),
					onmousedown: (e: MouseEvent) => e.preventDefault(),
					style: {
						position: "fixed",
						left: px(left),
						top: px(top),
						width: px(panelWidth),
					},
				},
				this.items.map((item, idx) =>
					m(
						"button.rich-text-slash-item.flex.items-center",
						{
							key: item.id,
							type: "button",
							role: "option",
							"aria-selected": String(idx === this.selectedIndex),
							class: idx === this.selectedIndex ? "selected" : "",
							onmouseenter: () => {
								if (this.selectedIndex !== idx) {
									this.selectedIndex = idx
									this.render()
								}
							},
							onclick: (e: MouseEvent) => {
								e.preventDefault()
								e.stopPropagation()
								this.hide()
								this.actions.onSelect(item)
							},
						},
						[m("span.rich-text-slash-badge", item.badge), m("span.rich-text-slash-label.text-ellipsis", lang.get(item.labelKey))],
					),
				),
			),
		)
	}
}
