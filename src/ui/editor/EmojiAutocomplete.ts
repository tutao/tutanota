import m from "mithril"
import { px } from "../size"
import { PosRect } from "../utils/PosRect"
import { lang } from "../utils/LanguageViewModel"
import { EmojiEntry, renderEmojiChar } from "./EmojiPickerDropdown.js"

export interface EmojiAutocompleteActions {
	onSelect: (entry: EmojiEntry) => void
	onDismiss?: () => void
}

/**
 * Lightweight non-modal floating autocomplete popup triggered while typing `:shortcode`
 * inside the rich-text editor. Keeps focus in the editor so typing continues uninterrupted.
 */
export class EmojiAutocompleteController {
	private portal: HTMLElement | null = null
	private items: EmojiEntry[] = []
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

	constructor(private readonly actions: EmojiAutocompleteActions) {}

	isVisible(): boolean {
		return this.portal != null && this.items.length > 0
	}

	getItems(): ReadonlyArray<EmojiEntry> {
		return this.items
	}

	getSelectedIndex(): number {
		return this.selectedIndex
	}

	show(items: EmojiEntry[], anchorRect: PosRect): void {
		if (items.length === 0) {
			this.hide()
			return
		}
		const previousSelected = this.items[this.selectedIndex]?.shortcode
		this.items = items
		const preservedIdx = previousSelected ? items.findIndex((item) => item.shortcode === previousSelected) : -1
		this.selectedIndex = preservedIdx >= 0 ? preservedIdx : 0
		this.anchorRect = anchorRect

		if (!this.portal) {
			this.portal = document.createElement("div")
			this.portal.className = "rich-text-emoji-autocomplete-portal"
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

	/**
	 * Handles keyboard navigation when the popup is visible.
	 * Returns true if the event was consumed.
	 */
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
		const el = this.portal?.querySelector(".rich-text-emoji-autocomplete-item.selected") as HTMLElement | null
		el?.scrollIntoView?.({ block: "nearest" })
	}

	private render(): void {
		if (!this.portal || !this.anchorRect || this.items.length === 0) {
			return
		}
		const rect = this.anchorRect
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const panelWidth = 248
		const estimatedHeight = Math.min(264, this.items.length * 34 + 12)
		const left = Math.max(8, Math.min(rect.left, viewportWidth - panelWidth - 8))
		const openAbove = rect.bottom + estimatedHeight + 8 > viewportHeight && rect.top > estimatedHeight + 8
		const top = openAbove ? Math.max(8, rect.top - estimatedHeight - 4) : rect.bottom + 4

		m.render(
			this.portal,
			m(
				".rich-text-emoji-autocomplete.elevated-bg.dropdown-shadow",
				{
					role: "listbox",
					"aria-label": lang.get("editorInsertEmoji_action"),
					onmousedown: (e: MouseEvent) => e.preventDefault(),
					style: {
						position: "fixed",
						left: px(left),
						top: px(top),
						width: px(panelWidth),
					},
				},
				this.items.map((entry, idx) =>
					m(
						"button.rich-text-emoji-autocomplete-item.flex.items-center",
						{
							key: entry.shortcode,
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
								this.actions.onSelect(entry)
							},
						},
						[
							m("span.rich-text-emoji-autocomplete-char", renderEmojiChar(entry)),
							m("span.rich-text-emoji-autocomplete-code", `:${entry.shortcode}:`),
							m("span.rich-text-emoji-autocomplete-name.text-ellipsis", entry.name),
						],
					),
				),
			),
		)
	}
}
