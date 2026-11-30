import m, { Children } from "mithril"
import { modal, ModalComponent } from "../base/Modal.js"
import { PosRect } from "../utils/PosRect"
import { Keys } from "../utils/KeyboardKeys"
import { Shortcut } from "../utils/KeyManager"
import { px } from "../size"
import { lang, TranslationKey } from "../utils/LanguageViewModel"
import { applySkinTone, EMOJI_CATALOG, EmojiCategoryId, EmojiEntry, SKIN_TONE_OPTIONS, SkinToneModifier } from "./EmojiCatalog.js"

export { applySkinTone, EMOJI_CATALOG, SKIN_TONE_OPTIONS }
export type { EmojiCategoryId, EmojiEntry, SkinToneModifier }

export interface EmojiShortcodeMatch {
	kind: "suggest" | "complete"
	query: string
	matchStart: number
	matchEnd: number
}

const CATEGORY_TABS: ReadonlyArray<{ id: EmojiCategoryId; icon: string; labelKey: TranslationKey }> = Object.freeze([
	{ id: "recent", icon: "🕒", labelKey: "editorEmojiRecent_label" },
	{ id: "smileys", icon: "😀", labelKey: "editorEmojiSmileys_label" },
	{ id: "gestures", icon: "👍", labelKey: "editorEmojiGestures_label" },
	{ id: "nature", icon: "🌿", labelKey: "editorEmojiNature_label" },
	{ id: "food", icon: "☕", labelKey: "editorEmojiFood_label" },
	{ id: "travel", icon: "🚀", labelKey: "editorEmojiTravel_label" },
	{ id: "activities", icon: "🎉", labelKey: "editorEmojiActivities_label" },
	{ id: "objects", icon: "📎", labelKey: "editorEmojiObjects_label" },
	{ id: "symbols", icon: "✅", labelKey: "editorEmojiSymbols_label" },
	{ id: "flags", icon: "🏁", labelKey: "editorEmojiFlags_label" },
])

const MAX_RECENT_EMOJIS = 16
let recentEmojis: string[] = []
let selectedSkinTone: SkinToneModifier = ""

export function recordRecentEmoji(emoji: string): void {
	recentEmojis = [emoji, ...recentEmojis.filter((item) => item !== emoji)].slice(0, MAX_RECENT_EMOJIS)
}

export function getRecentEmojis(): ReadonlyArray<string> {
	return recentEmojis
}

export function resetRecentEmojis(): void {
	recentEmojis = []
}

export function getSelectedSkinTone(): SkinToneModifier {
	return selectedSkinTone
}

export function setSelectedSkinTone(tone: SkinToneModifier): void {
	selectedSkinTone = tone
}

export function renderEmojiChar(entry: EmojiEntry, tone: SkinToneModifier = selectedSkinTone): string {
	return applySkinTone(entry, tone)
}

export function filterEmojis(query: string, category?: EmojiCategoryId, recent: ReadonlyArray<string> = recentEmojis): EmojiEntry[] {
	const trimmed = query.trim().toLowerCase()
	if (trimmed) {
		const terms = trimmed.split(/\s+/)
		return EMOJI_CATALOG.filter((entry) => {
			const aliases = entry.aliases?.join(" ") ?? ""
			const haystack = `${entry.shortcode} ${aliases} ${entry.name} ${entry.keywords} ${entry.category}`.toLowerCase()
			return terms.every((term) => haystack.includes(term))
		})
	}
	if (category === "recent") {
		const byChar = new Map<string, EmojiEntry>()
		for (const entry of EMOJI_CATALOG) {
			byChar.set(entry.emoji, entry)
			if (entry.skinTone) {
				for (const opt of SKIN_TONE_OPTIONS) {
					if (opt.modifier) {
						byChar.set(applySkinTone(entry, opt.modifier), entry)
					}
				}
			}
		}
		const results: EmojiEntry[] = []
		for (const emoji of recent) {
			const found = byChar.get(emoji)
			if (found) {
				results.push({ ...found, emoji })
			}
		}
		return results
	}
	if (category) {
		return EMOJI_CATALOG.filter((entry) => entry.category === category)
	}
	return [...EMOJI_CATALOG]
}

const COMPLETE_SHORTCODE_REGEX = /(^|[\s\u00A0\u200B(\[{"']):([a-zA-Z0-9_+-]+):$/
const SUGGEST_SHORTCODE_REGEX = /(^|[\s\u00A0\u200B(\[{"']):([a-zA-Z0-9_+-]{2,})$/

/**
 * Detects an active `:shortcode` suggestion query or completed `:shortcode:` token
 * immediately preceding the cursor in a text node.
 * Ignores URLs (`https://`), timestamps (`12:30`), and mid-word colons (`foo:bar`).
 */
export function matchEmojiShortcodeTrigger(textBeforeCursor: string): EmojiShortcodeMatch | null {
	const complete = COMPLETE_SHORTCODE_REGEX.exec(textBeforeCursor)
	if (complete) {
		const leading = complete[1] ?? ""
		const code = complete[2]
		if (code && code.length >= 1) {
			return {
				kind: "complete",
				query: code.toLowerCase(),
				matchStart: complete.index + leading.length,
				matchEnd: textBeforeCursor.length,
			}
		}
	}

	const suggest = SUGGEST_SHORTCODE_REGEX.exec(textBeforeCursor)
	if (suggest) {
		const leading = suggest[1] ?? ""
		const code = suggest[2]
		if (code) {
			return {
				kind: "suggest",
				query: code.toLowerCase(),
				matchStart: suggest.index + leading.length,
				matchEnd: textBeforeCursor.length,
			}
		}
	}

	return null
}

export function findEmojiByShortcode(code: string): EmojiEntry | null {
	const normalized = code.trim().toLowerCase()
	if (!normalized) {
		return null
	}
	for (const entry of EMOJI_CATALOG) {
		if (entry.shortcode === normalized || entry.aliases?.includes(normalized)) {
			return entry
		}
	}
	return null
}

export function searchEmojiShortcodes(query: string, limit: number = 8): EmojiEntry[] {
	const normalized = query.trim().toLowerCase()
	if (!normalized) {
		return []
	}
	const scored: Array<{ entry: EmojiEntry; score: number }> = []
	for (const entry of EMOJI_CATALOG) {
		const aliases = entry.aliases ?? []
		let score = -1
		if (entry.shortcode === normalized || aliases.includes(normalized)) {
			score = 0
		} else if (entry.shortcode.startsWith(normalized)) {
			score = 1
		} else if (aliases.some((a) => a.startsWith(normalized))) {
			score = 2
		} else if (entry.shortcode.includes(normalized) || aliases.some((a) => a.includes(normalized))) {
			score = 3
		} else {
			const words = `${entry.name} ${entry.keywords}`.toLowerCase().split(/[\s-]+/)
			if (words.some((w) => w.startsWith(normalized))) {
				score = 4
			} else if (entry.name.toLowerCase().includes(normalized) || entry.keywords.toLowerCase().includes(normalized)) {
				score = 5
			}
		}
		if (score >= 0) {
			scored.push({ entry, score })
		}
	}
	scored.sort((a, b) => a.score - b.score)
	return scored.slice(0, limit).map((item) => item.entry)
}

export interface EmojiPickerDropdownAttrs {
	onSelect: (emoji: string) => void
	callingElement?: HTMLElement | null
}

export class EmojiPickerDropdown implements ModalComponent {
	private readonly origin: PosRect
	private readonly focusedBeforeShown: HTMLElement | null
	private readonly attrs: EmojiPickerDropdownAttrs
	private readonly _shortcuts: Array<Shortcut>
	private domPanel: HTMLElement | null = null
	private searchQuery = ""
	private activeCategory: EmojiCategoryId = recentEmojis.length > 0 ? "recent" : "smileys"

	constructor(origin: PosRect, attrs: EmojiPickerDropdownAttrs) {
		this.origin = origin
		this.attrs = attrs
		this.focusedBeforeShown = attrs.callingElement ?? (document.activeElement as HTMLElement | null)
		this._shortcuts = [
			{
				key: Keys.ESC,
				exec: () => this.onClose(),
				help: "close_alt",
			},
		]
	}

	private handleEmojiGridKeyDown(e: KeyboardEvent, index: number, total: number): void {
		const cols = 8
		let nextIndex = -1
		switch (e.key) {
			case "ArrowRight":
				nextIndex = (index + 1) % total
				break
			case "ArrowLeft":
				nextIndex = (index - 1 + total) % total
				break
			case "ArrowDown":
				nextIndex = Math.min(total - 1, index + cols)
				break
			case "ArrowUp":
				nextIndex = Math.max(0, index - cols)
				break
			default:
				return
		}
		e.preventDefault()
		e.stopPropagation()
		const buttons = this.domPanel?.querySelectorAll<HTMLButtonElement>(".rich-text-emoji-btn")
		buttons?.[nextIndex]?.focus()
	}

	view(): Children {
		const panelWidth = 336
		const estimatedHeight = 368
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const left = Math.max(8, Math.min(this.origin.left, viewportWidth - panelWidth - 8))
		const openUpward = this.origin.bottom + estimatedHeight > viewportHeight && this.origin.top > estimatedHeight
		const top = openUpward ? Math.max(8, this.origin.top - estimatedHeight - 6) : this.origin.bottom + 6

		const visibleTabs = CATEGORY_TABS.filter((tab) => tab.id !== "recent" || recentEmojis.length > 0)
		const isRecentTab = !this.searchQuery.trim() && this.activeCategory === "recent"
		const filtered = filterEmojis(this.searchQuery, this.searchQuery.trim() ? undefined : this.activeCategory)

		return m(
			".elevated-bg.dropdown-shadow.rich-text-popover-panel.rich-text-emoji-picker",
			{
				role: "dialog",
				"aria-label": lang.get("editorInsertEmoji_action"),
				oncreate: (vnode) => {
					this.domPanel = vnode.dom as HTMLElement
				},
				style: {
					position: "fixed",
					left: px(left),
					top: px(top),
					width: px(panelWidth),
				},
			},
			[
				m("input.rich-text-emoji-search", {
					type: "search",
					placeholder: lang.get("editorSearchEmoji_placeholder"),
					"aria-label": lang.get("editorSearchEmoji_placeholder"),
					value: this.searchQuery,
					oncreate: (vnode) => {
						;(vnode.dom as HTMLInputElement).focus()
					},
					oninput: (e: InputEvent) => {
						this.searchQuery = (e.target as HTMLInputElement).value
					},
					onkeydown: (e: KeyboardEvent) => {
						if (e.key === "Escape") {
							e.preventDefault()
							e.stopPropagation()
							this.onClose()
						}
					},
				}),
				!this.searchQuery.trim()
					? m(
							".rich-text-emoji-tabs",
							{ role: "tablist" },
							visibleTabs.map((tab) => {
								const tabLabel = lang.get(tab.labelKey)
								return m(
									"button.rich-text-emoji-tab.state-bg",
									{
										type: "button",
										role: "tab",
										title: tabLabel,
										"aria-label": tabLabel,
										"aria-selected": String(this.activeCategory === tab.id),
										class: this.activeCategory === tab.id ? "selected" : "",
										onclick: (e: MouseEvent) => {
											e.stopPropagation()
											this.activeCategory = tab.id
										},
									},
									tab.icon,
								)
							}),
						)
					: null,
				filtered.length > 0
					? m(
							".rich-text-emoji-grid",
							filtered.map((entry, idx) => {
								const displayed = isRecentTab ? entry.emoji : renderEmojiChar(entry)
								return m(
									"button.rich-text-emoji-btn.state-bg",
									{
										type: "button",
										title: `${entry.name} (:${entry.shortcode}:)`,
										"aria-label": entry.name,
										onkeydown: (e: KeyboardEvent) => this.handleEmojiGridKeyDown(e, idx, filtered.length),
										onclick: (e: MouseEvent) => {
											e.stopPropagation()
											recordRecentEmoji(displayed)
											this.close()
											this.attrs.onSelect(displayed)
										},
									},
									displayed,
								)
							}),
						)
					: m(".small.text-center.pt-16.pb-16", lang.get("editorNoMatchingEmoji_msg")),
				m(".rich-text-emoji-footer.flex.items-center.justify-between", [
					m("span.small.rich-text-emoji-skin-label", lang.get("editorEmojiSkinTone_label")),
					m(
						".rich-text-emoji-skin-tones.flex.items-center",
						{ role: "radiogroup", "aria-label": lang.get("editorEmojiSkinTone_label") },
						SKIN_TONE_OPTIONS.map((opt) =>
							m("button.rich-text-emoji-skin-dot", {
								type: "button",
								role: "radio",
								"aria-checked": String(selectedSkinTone === opt.modifier),
								"aria-label": opt.label,
								title: opt.label,
								class: selectedSkinTone === opt.modifier ? "selected" : "",
								style: { "background-color": opt.swatch },
								onclick: (e: MouseEvent) => {
									e.stopPropagation()
									setSelectedSkinTone(opt.modifier)
								},
							}),
						),
					),
				]),
			],
		)
	}

	hideAnimation(): Promise<void> {
		return Promise.resolve()
	}

	onClose(): void {
		this.close()
	}

	close(): void {
		modal.remove(this)
	}

	shortcuts(): Array<Shortcut> {
		return this._shortcuts
	}

	backgroundClick(e: MouseEvent): void {
		if (!this.domPanel || !this.domPanel.contains(e.target as Node)) {
			this.onClose()
		}
	}

	popState(_e: Event): boolean {
		this.onClose()
		return false
	}

	callingElement(): HTMLElement | null {
		return this.focusedBeforeShown
	}
}

export function showEmojiPickerDropdown(origin: PosRect, attrs: EmojiPickerDropdownAttrs): EmojiPickerDropdown {
	const picker = new EmojiPickerDropdown(origin, attrs)
	modal.displayUniqueOverride(picker, false)
	return picker
}
