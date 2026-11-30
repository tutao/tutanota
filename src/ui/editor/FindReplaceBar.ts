import m, { Children, Component, Vnode } from "mithril"
import { Icons } from "../base/icons/Icons"
import { IconButton } from "../base/IconButton.js"
import { BaseButton } from "../base/buttons/BaseButton.js"
import { ButtonSize } from "../base/ButtonSize.js"
import { lang } from "../utils/LanguageViewModel"
import { px } from "../size"
import {
	applyCssHighlights,
	clearCssHighlights,
	createMatchRange,
	FindOptions,
	findTextAreaMatches,
	findTextMatches,
	replaceAllInString,
	replaceAllTextMatches,
	replaceTextMatch,
	TextAreaMatch,
	TextMatch,
} from "./FindReplaceUtils.js"

export interface FindReplaceTarget {
	isReadOnly(): boolean
	findMatches(query: string, options: FindOptions): number
	selectMatch(index: number): void
	replaceMatch(index: number, replacement: string): number
	replaceAll(query: string, replacement: string, options: FindOptions): number
	clearHighlights(): void
	focusEditor(): void
}

export interface EditorFindHost {
	domElement: HTMLElement | null
	isEditable(): boolean
	setSelection(range: Range): void
	saveUndoState(): void
	focus(): void
	notifyInput?: () => void
}

export function createEditorFindTarget(host: EditorFindHost): FindReplaceTarget {
	let matches: TextMatch[] = []
	let lastQuery = ""
	let lastOptions: FindOptions = {}

	const refresh = (query: string, options: FindOptions): number => {
		lastQuery = query
		lastOptions = options
		if (!host.domElement || !query) {
			matches = []
			clearCssHighlights()
			return 0
		}
		matches = findTextMatches(host.domElement, query, options)
		applyCssHighlights(matches, matches.length > 0 ? 0 : -1)
		return matches.length
	}

	return {
		isReadOnly: () => !host.isEditable(),
		findMatches: (query, options) => refresh(query, options),
		selectMatch: (index) => {
			if (index < 0 || index >= matches.length) {
				applyCssHighlights(matches, -1)
				return
			}
			const match = matches[index]
			if (!match.startNode.isConnected || !match.endNode.isConnected) {
				refresh(lastQuery, lastOptions)
				if (index >= matches.length) {
					return
				}
			}
			const active = matches[index]
			const range = createMatchRange(active)
			host.setSelection(range)
			applyCssHighlights(matches, index)
			const parentEl = active.startNode.parentElement
			if (parentEl && typeof parentEl.scrollIntoView === "function") {
				parentEl.scrollIntoView({ block: "nearest" })
			}
		},
		replaceMatch: (index, replacement) => {
			if (!host.isEditable() || !host.domElement || index < 0 || index >= matches.length) {
				return matches.length
			}
			host.saveUndoState()
			const nextRange = replaceTextMatch(matches[index], replacement)
			host.setSelection(nextRange)
			host.notifyInput?.()
			return refresh(lastQuery, lastOptions)
		},
		replaceAll: (query, replacement, options) => {
			if (!host.isEditable() || !host.domElement || !query) {
				return 0
			}
			host.saveUndoState()
			const replaced = replaceAllTextMatches(host.domElement, query, replacement, options)
			if (replaced > 0) {
				host.notifyInput?.()
			}
			refresh(query, options)
			return replaced
		},
		clearHighlights: () => {
			matches = []
			clearCssHighlights()
		},
		focusEditor: () => host.focus(),
	}
}

export function createTextAreaFindTarget(
	getTextArea: () => HTMLTextAreaElement | null,
	onMutate: (newValue: string) => void,
	isReadOnly: () => boolean,
): FindReplaceTarget {
	let matches: TextAreaMatch[] = []
	let lastQuery = ""
	let lastOptions: FindOptions = {}

	const refresh = (query: string, options: FindOptions): number => {
		lastQuery = query
		lastOptions = options
		const ta = getTextArea()
		if (!ta || !query) {
			matches = []
			return 0
		}
		matches = findTextAreaMatches(ta.value, query, options)
		return matches.length
	}

	return {
		isReadOnly,
		findMatches: (query, options) => refresh(query, options),
		selectMatch: (index) => {
			const ta = getTextArea()
			if (!ta || index < 0 || index >= matches.length) {
				return
			}
			const match = matches[index]
			ta.setSelectionRange(match.start, match.end)
		},
		replaceMatch: (index, replacement) => {
			const ta = getTextArea()
			if (!ta || isReadOnly() || index < 0 || index >= matches.length) {
				return matches.length
			}
			const match = matches[index]
			const nextValue = ta.value.slice(0, match.start) + replacement + ta.value.slice(match.end)
			ta.value = nextValue
			onMutate(nextValue)
			const caret = match.start + replacement.length
			ta.setSelectionRange(caret, caret)
			return refresh(lastQuery, lastOptions)
		},
		replaceAll: (query, replacement, options) => {
			const ta = getTextArea()
			if (!ta || isReadOnly() || !query) {
				return 0
			}
			const result = replaceAllInString(ta.value, query, replacement, options)
			if (result.count > 0) {
				ta.value = result.value
				onMutate(result.value)
			}
			refresh(query, options)
			return result.count
		},
		clearHighlights: () => {
			matches = []
		},
		focusEditor: () => {
			getTextArea()?.focus()
		},
	}
}

export interface FindReplaceBarAttrs {
	target: FindReplaceTarget
	instanceKey?: number
	showReplace?: boolean
	initialQuery?: string
	onClose: () => void
}

export class FindReplaceBar implements Component<FindReplaceBarAttrs> {
	private query = ""
	private replacement = ""
	private caseSensitive = false
	private showReplace = false
	private matchCount = 0
	private activeIndex = -1
	private lastInstanceKey: number | undefined
	private findInputDom: HTMLInputElement | null = null

	oninit({ attrs }: Vnode<FindReplaceBarAttrs>): void {
		this.applyOpenAttrs(attrs)
	}

	onbeforeupdate({ attrs }: Vnode<FindReplaceBarAttrs>): void {
		if (attrs.instanceKey !== this.lastInstanceKey) {
			this.applyOpenAttrs(attrs)
			this.findInputDom?.focus()
			this.findInputDom?.select()
		}
	}

	private applyOpenAttrs(attrs: FindReplaceBarAttrs): void {
		this.lastInstanceKey = attrs.instanceKey
		this.showReplace = Boolean(attrs.showReplace)
		if (attrs.initialQuery) {
			this.query = attrs.initialQuery
		}
		if (this.query) {
			this.runSearch(attrs.target, true)
		}
	}

	onremove({ attrs }: Vnode<FindReplaceBarAttrs>): void {
		attrs.target.clearHighlights()
		this.findInputDom = null
	}

	private runSearch(target: FindReplaceTarget, selectFirst: boolean): void {
		this.matchCount = target.findMatches(this.query, { caseSensitive: this.caseSensitive })
		if (this.matchCount === 0) {
			this.activeIndex = -1
			return
		}
		if (selectFirst || this.activeIndex < 0 || this.activeIndex >= this.matchCount) {
			this.activeIndex = 0
		}
		target.selectMatch(this.activeIndex)
	}

	private step(target: FindReplaceTarget, delta: number): void {
		if (!this.query) {
			return
		}
		if (this.matchCount === 0) {
			this.runSearch(target, true)
			return
		}
		this.activeIndex = (this.activeIndex + delta + this.matchCount) % this.matchCount
		target.selectMatch(this.activeIndex)
	}

	private handleReplace(target: FindReplaceTarget): void {
		if (!this.query || this.matchCount === 0 || this.activeIndex < 0) {
			return
		}
		const remaining = target.replaceMatch(this.activeIndex, this.replacement)
		this.matchCount = remaining
		if (remaining === 0) {
			this.activeIndex = -1
		} else {
			this.activeIndex = Math.min(this.activeIndex, remaining - 1)
			target.selectMatch(this.activeIndex)
		}
	}

	private handleReplaceAll(target: FindReplaceTarget): void {
		if (!this.query) {
			return
		}
		target.replaceAll(this.query, this.replacement, { caseSensitive: this.caseSensitive })
		this.runSearch(target, true)
	}

	private close(attrs: FindReplaceBarAttrs): void {
		attrs.target.clearHighlights()
		attrs.onClose()
		attrs.target.focusEditor()
	}

	view({ attrs }: Vnode<FindReplaceBarAttrs>): Children {
		const isReadOnly = attrs.target.isReadOnly()
		const counterText = this.query ? `${this.matchCount > 0 ? this.activeIndex + 1 : 0} / ${this.matchCount}` : ""

		return m(
			".rich-text-find-bar",
			{
				role: "search",
				"aria-label": lang.get("editorFindReplace_action"),
				onkeydown: (e: KeyboardEvent) => {
					if (e.key === "Escape") {
						e.preventDefault()
						e.stopPropagation()
						this.close(attrs)
					}
				},
			},
			[
				m(".rich-text-find-row", [
					!isReadOnly
						? m(IconButton, {
								label: this.showReplace ? "editorHideReplace_action" : "editorShowReplace_action",
								icon: this.showReplace ? Icons.ChevronDown : Icons.ChevronRight,
								size: ButtonSize.Compact,
								click: (e) => {
									e.stopPropagation()
									this.showReplace = !this.showReplace
								},
							})
						: null,
					m("input.rich-text-find-input", {
						type: "text",
						placeholder: lang.get("editorFind_placeholder"),
						"aria-label": lang.get("search_label"),
						value: this.query,
						oncreate: (vnode) => {
							this.findInputDom = vnode.dom as HTMLInputElement
							this.findInputDom.focus()
							this.findInputDom.select()
						},
						oninput: (e: InputEvent) => {
							this.query = (e.target as HTMLInputElement).value
							this.runSearch(attrs.target, true)
						},
						onkeydown: (e: KeyboardEvent) => {
							if (e.key === "Enter") {
								e.preventDefault()
								this.step(attrs.target, e.shiftKey ? -1 : 1)
							}
						},
					}),
					counterText ? m("span.rich-text-find-count.small", { "aria-live": "polite" }, counterText) : null,
					m(
						BaseButton,
						{
							label: "editorMatchCase_action",
							class: `rich-text-find-toggle state-bg${this.caseSensitive ? " selected" : ""}`,
							onclick: (e: MouseEvent) => {
								e.stopPropagation()
								this.caseSensitive = !this.caseSensitive
								this.runSearch(attrs.target, true)
							},
						},
						"Aa",
					),
					m(IconButton, {
						label: "editorPreviousMatch_action",
						icon: Icons.ChevronUp,
						size: ButtonSize.Compact,
						disabled: this.matchCount === 0,
						click: (e) => {
							e.stopPropagation()
							this.step(attrs.target, -1)
						},
					}),
					m(IconButton, {
						label: "editorNextMatch_action",
						icon: Icons.ChevronDown,
						size: ButtonSize.Compact,
						disabled: this.matchCount === 0,
						click: (e) => {
							e.stopPropagation()
							this.step(attrs.target, 1)
						},
					}),
					m(IconButton, {
						label: "close_alt",
						icon: Icons.X,
						size: ButtonSize.Compact,
						click: (e) => {
							e.stopPropagation()
							this.close(attrs)
						},
					}),
				]),
				this.showReplace && !isReadOnly
					? m(".rich-text-find-row", [
							m("input.rich-text-find-input", {
								type: "text",
								placeholder: lang.get("editorReplaceWith_placeholder"),
								"aria-label": lang.get("editorReplace_action"),
								value: this.replacement,
								oninput: (e: InputEvent) => {
									this.replacement = (e.target as HTMLInputElement).value
								},
								onkeydown: (e: KeyboardEvent) => {
									if (e.key === "Enter") {
										e.preventDefault()
										this.handleReplace(attrs.target)
									}
								},
							}),
							m(
								BaseButton,
								{
									label: "editorReplace_action",
									class: "rich-text-find-action state-bg",
									disabled: this.matchCount === 0,
									onclick: (e: MouseEvent) => {
										e.stopPropagation()
										this.handleReplace(attrs.target)
									},
								},
								lang.get("editorReplace_action"),
							),
							m(
								BaseButton,
								{
									label: "editorReplaceAll_action",
									class: "rich-text-find-action state-bg",
									disabled: this.matchCount === 0,
									onclick: (e: MouseEvent) => {
										e.stopPropagation()
										this.handleReplaceAll(attrs.target)
									},
								},
								lang.get("all_label"),
							),
						])
					: null,
			],
		)
	}
}

/**
 * Floating non-modal Find & Replace overlay used when an Editor is mounted standalone
 * (such as MailEditor) rather than inside HtmlEditor's inline chrome.
 */
export class FindReplaceOverlayController {
	private portal: HTMLElement | null = null
	private target: FindReplaceTarget | null = null

	isOpen(): boolean {
		return this.portal != null
	}

	open(anchorElement: HTMLElement, target: FindReplaceTarget, options?: { showReplace?: boolean; initialQuery?: string }): void {
		this.close()
		this.target = target
		const portal = document.createElement("div")
		portal.className = "rich-text-find-overlay elevated-bg dropdown-shadow"
		const rect = anchorElement.getBoundingClientRect()
		const viewportWidth = typeof window !== "undefined" ? window.innerWidth : 1024
		const width = Math.min(360, viewportWidth - 16)
		const left = Math.max(8, Math.min(rect.right - width, viewportWidth - width - 8))
		const top = Math.max(8, rect.top + 8)
		portal.style.position = "fixed"
		portal.style.left = px(left)
		portal.style.top = px(top)
		portal.style.width = px(width)
		document.body.appendChild(portal)
		this.portal = portal

		m.mount(portal, {
			view: () =>
				m(FindReplaceBar, {
					target,
					showReplace: options?.showReplace,
					initialQuery: options?.initialQuery,
					onClose: () => this.close(),
				}),
		})
	}

	close(): void {
		this.target?.clearHighlights()
		this.target = null
		if (this.portal) {
			m.mount(this.portal, null)
			this.portal.remove()
			this.portal = null
		}
	}
}
