import m, { Children, Component, Vnode, VnodeDOM } from "mithril"
import { Icons } from "../base/icons/Icons"
import { isNotEmpty } from "../../platform-kit/utils"
import { Icon, IconSize } from "../base/Icon.js"
import type { Alignment, BlockType, Editor, Listing, Style, TextDirection } from "./Editor"
import { FONT_FAMILIES } from "./FontFamilies.js"
import { EditorIcon, EditorIcons } from "./EditorIcons.js"
import { isValidHexColor, normalizeHexColor } from "./HtmlFormatUtils.js"
import { ColorPickerView } from "../base/colorPicker/ColorPickerView.js"
import { Dialog } from "../base/Dialog.js"
import { Button, ButtonColor, ButtonType, getColors } from "../base/Button.js"
import { showTablePickerDropdown } from "./TablePickerDropdown.js"
import { showEmojiPickerDropdown } from "./EmojiPickerDropdown.js"
import { component_size, font_size, px } from "../size"
import { createDropdown, DropdownButtonAttrs } from "../base/Dropdown.js"
import { lang, TranslationKey } from "../utils/LanguageViewModel"
import { animations, height, opacity } from "../animation/Animations"
import { ClientDetector } from "../../platform-kit/app-env/boot/ClientDetector"
import { BrowserType } from "../../platform-kit/app-env/boot/ClientConstants"
import { TabIndex } from "../../platform-kit/app-env"
import { ToggleButton } from "../base/buttons/ToggleButton.js"
import { BaseButton } from "../base/buttons/BaseButton.js"
import { IconButton, IconButtonAttrs } from "../base/IconButton.js"
import { ButtonSize } from "../base/ButtonSize.js"
import { AriaRole } from "../AriaUtils.js"
import { Keys } from "../utils/KeyboardKeys"
import { theme } from "../theme"

export const FONT_SIZE_PRESETS: ReadonlyArray<number> = Object.freeze([10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48])

interface BlockTypeOption {
	type: BlockType
	labelKey: TranslationKey
	shortLabelKey?: TranslationKey
	shortLabel?: string
}

export const BLOCK_TYPE_OPTIONS: ReadonlyArray<BlockTypeOption> = Object.freeze([
	{ type: "div", labelKey: "editorBlockNormal_label", shortLabelKey: "editorBlockNormal_label" },
	{ type: "h1", labelKey: "editorBlockHeading1_label", shortLabel: "H1" },
	{ type: "h2", labelKey: "editorBlockHeading2_label", shortLabel: "H2" },
	{ type: "h3", labelKey: "editorBlockHeading3_label", shortLabel: "H3" },
	{ type: "blockquote", labelKey: "editorBlockquote_action", shortLabelKey: "editorBlockquote_action" },
	{ type: "pre", labelKey: "editorCodeBlock_action", shortLabelKey: "editorCodeShort_label" },
])

function getBlockOptionLabel(opt: BlockTypeOption): string {
	return lang.get(opt.labelKey)
}

function getBlockOptionShortLabel(opt: BlockTypeOption): string {
	return opt.shortLabelKey ? lang.get(opt.shortLabelKey) : (opt.shortLabel ?? lang.get(opt.labelKey))
}

const DEFAULT_ICON_BUTTON_WIDTH = component_size.button_height_compact
const DEFAULT_SIZE_PILL_WIDTH = 52
const DEFAULT_BLOCK_PILL_WIDTH = 78
const DEFAULT_FONT_PILL_WIDTH = 92
const DEFAULT_ITEM_GAP = 2
const DEFAULT_DIVIDER_WIDTH = 9 // 1px line + 4px left/right margin
const DEFAULT_OVERFLOW_BUTTON_WIDTH = component_size.button_height_compact

function captureEditorSelection(editor: Editor): Range | null {
	const range = editor.getSelection()
	if (!range || !editor.domElement?.contains(range.commonAncestorContainer)) {
		return null
	}
	return range.cloneRange()
}

function applyWithSelection(editor: Editor, savedRange: Range | null, action: () => void): void {
	if (savedRange && editor.domElement?.contains(savedRange.startContainer) && editor.domElement.contains(savedRange.endContainer)) {
		editor.setSelection(savedRange)
	}
	action()
	m.redraw()
	if (typeof requestAnimationFrame === "function") {
		requestAnimationFrame(() => editor.focus())
	} else {
		editor.focus()
	}
}

/**
 * Lets the user choose a color with the app's color picker. "Ok" applies the chosen color, the secondary button removes the color again (null).
 * The editor has the focus when this is called so that the dialog hands it back when it closes.
 */
const MAX_RECENT_COLORS = 8

function showEditorColorDialog(attrs: {
	title: TranslationKey
	current: string | null
	resetLabel: TranslationKey
	onSelect: (color: string | null) => void
	/** colors that were chosen before, most recent first. The list is updated when a color is applied. */
	recentColors?: string[]
}) {
	const current = normalizeHexColor(attrs.current)
	let color = current != null && isValidHexColor(current) ? current : ""
	const select = (value: string | null) => {
		const recent = attrs.recentColors
		if (value != null && recent) {
			recent.splice(0, recent.length, ...[value, ...recent.filter((other) => other !== value)].slice(0, MAX_RECENT_COLORS))
		}
		attrs.onSelect(value)
	}
	const dialog = Dialog.showActionDialog({
		title: attrs.title,
		child: () => [
			attrs.recentColors && isNotEmpty(attrs.recentColors)
				? m(".mt-16", [
						m(".small.mb-8", lang.getTranslationText("recentTextColors_label")),
						m(
							".flex.wrap.gap-8",
							attrs.recentColors.map((recent) =>
								m("button.border-radius.flash", {
									"aria-label": recent,
									style: { width: px(30), height: px(30), backgroundColor: recent, border: `1px solid ${theme.outline}`, cursor: "pointer" },
									onclick: () => {
										dialog.close()
										select(recent)
									},
								}),
							),
						),
					])
				: null,
			m(ColorPickerView, {
				value: color,
				onselect: (newColor) => {
					color = newColor
				},
			}),
			m(
				".mt-16",
				m(Button, {
					label: attrs.resetLabel,
					type: ButtonType.Secondary,
					click: () => {
						dialog.close()
						select(null)
					},
				}),
			),
		],
		okAction: () => {
			dialog.close()
			select(color)
		},
	})
}

export interface ToolbarShortcutSpec {
	ctrlOrCmd?: boolean
	shift?: boolean
	alt?: boolean
	key: string
}

export function formatShortcutTooltip(label: string, shortcut: ToolbarShortcutSpec, isApple: boolean = Boolean(ClientDetector.get().isMacOS)): string {
	const parts: string[] = []
	if (shortcut.ctrlOrCmd) {
		parts.push(isApple ? Keys.META.name : "Ctrl")
	}
	if (shortcut.shift) {
		parts.push(isApple ? Keys.SHIFT.name : "Shift")
	}
	if (shortcut.alt) {
		parts.push(isApple ? "⌥" : "Alt")
	}
	parts.push(shortcut.key)
	return `${label} (${parts.join(" + ")})`
}

export function getFontSizeOptions(currentSize: number): number[] {
	if (FONT_SIZE_PRESETS.includes(currentSize)) {
		return [...FONT_SIZE_PRESETS]
	}
	return [...FONT_SIZE_PRESETS, currentSize].sort((a, b) => a - b)
}

export interface OverflowItemLayout {
	group: string
	estimatedWidth: number
}

/**
 * Computes how many leading items fit inside `containerWidth` without wrapping.
 * Returns `items.length` when everything fits (so no overflow menu is needed).
 */
export function computeVisibleItemCount(
	containerWidth: number,
	items: ReadonlyArray<OverflowItemLayout>,
	options?: {
		itemGap?: number
		dividerWidth?: number
		overflowButtonWidth?: number
	},
): number {
	if (containerWidth <= 0 || items.length === 0) {
		return items.length
	}
	const itemGap = options?.itemGap ?? DEFAULT_ITEM_GAP
	const dividerWidth = options?.dividerWidth ?? DEFAULT_DIVIDER_WIDTH
	const overflowButtonWidth = options?.overflowButtonWidth ?? DEFAULT_OVERFLOW_BUTTON_WIDTH

	const measurePrefix = (count: number): number => {
		let total = 0
		for (let i = 0; i < count; i++) {
			if (i > 0) {
				total += itemGap
				if (items[i].group !== items[i - 1].group) {
					total += dividerWidth + itemGap
				}
			}
			total += items[i].estimatedWidth
		}
		return total
	}

	if (measurePrefix(items.length) <= containerWidth) {
		return items.length
	}

	const budgetForItems = containerWidth - overflowButtonWidth - itemGap
	if (budgetForItems <= 0) {
		return 0
	}

	let visible = 0
	let used = 0
	for (let i = 0; i < items.length; i++) {
		let addition = items[i].estimatedWidth
		if (i > 0) {
			addition += itemGap
			if (items[i].group !== items[i - 1].group) {
				addition += dividerWidth + itemGap
			}
		}
		if (used + addition <= budgetForItems) {
			used += addition
			visible++
		} else {
			break
		}
	}
	return visible
}

interface ToolbarItem extends OverflowItemLayout {
	id: string
	disabled?: boolean
	render: (tabindex: TabIndex) => Children
	toDropdownAttrs: (anchorDom: HTMLElement, savedRange: Range | null) => DropdownButtonAttrs
}

export interface RichTextToolbarAttrs {
	editor: Editor
	imageButtonClickHandler?: ((ev: Event, editor: Editor) => unknown) | null
	historyEnabled?: boolean
	headingsEnabled?: boolean
	fontFamilyEnabled?: boolean
	fontSizeEnabled?: boolean
	leadingButtonAttrs?: Array<IconButtonAttrs>
	colorEnabled?: boolean
	alignmentEnabled?: boolean
	indentationEnabled?: boolean
	tableEnabled?: boolean
	emojiEnabled?: boolean
	findReplaceEnabled?: boolean
	directionEnabled?: boolean
	removeFormattingEnabled?: boolean
	overflowEnabled?: boolean
	customButtonAttrs?: Array<IconButtonAttrs>
	isNonElevatedBackground?: boolean
}

export class RichTextToolbar implements Component<RichTextToolbarAttrs> {
	private focusedIndex = 0
	private containerWidth = 0
	private containerDom: HTMLElement | null = null
	private toolbarRowDom: HTMLElement | null = null
	private resizeObserver: ResizeObserver | null = null

	private recentTextColors: string[] = []

	oncreate(vnode: VnodeDOM<RichTextToolbarAttrs>): void {
		const dom = vnode.dom as HTMLElement
		this.containerDom = dom
		if (dom.clientWidth > 0) {
			this.containerWidth = dom.clientWidth
			m.redraw()
		}
		if (typeof ResizeObserver !== "undefined") {
			this.resizeObserver = new ResizeObserver((entries) => {
				const width = Math.floor(entries[0]?.contentRect.width ?? dom.clientWidth)
				if (width !== this.containerWidth) {
					this.containerWidth = width
					m.redraw()
				}
			})
			this.resizeObserver.observe(dom)
		}
		dom.style.height = "0"
		animateToolbar(dom, true)
	}

	onbeforeremove(vnode: VnodeDOM<RichTextToolbarAttrs>): Promise<void> {
		return animateToolbar(vnode.dom as HTMLElement, false)
	}

	onremove(): void {
		this.resizeObserver?.disconnect()
		this.resizeObserver = null
		this.containerDom = null
		this.toolbarRowDom = null
	}

	view({ attrs }: Vnode<RichTextToolbarAttrs>): Children {
		const allItems = this.buildItems(attrs)
		const visibleCount = attrs.overflowEnabled === false ? allItems.length : computeVisibleItemCount(this.containerWidth, allItems)
		const visibleItems = allItems.slice(0, visibleCount)
		const overflowItems = allItems.slice(visibleCount)
		const enabledVisibleCount = visibleItems.filter((item) => !item.disabled).length + (overflowItems.length > 0 ? 1 : 0)
		const clampedFocusIndex = enabledVisibleCount > 0 ? Math.min(this.focusedIndex, enabledVisibleCount - 1) : 0

		const renderedChildren: Children[] = []
		let enabledIndex = 0
		for (let i = 0; i < visibleItems.length; i++) {
			const item = visibleItems[i]
			if (i > 0 && item.group !== visibleItems[i - 1].group) {
				renderedChildren.push(
					m(".rich-text-toolbar-divider", {
						role: AriaRole.Separator,
						"aria-orientation": "vertical",
					}),
				)
			}
			let tabindex = TabIndex.Programmatic
			if (!item.disabled) {
				tabindex = enabledIndex === clampedFocusIndex ? TabIndex.Default : TabIndex.Programmatic
				enabledIndex++
			}
			renderedChildren.push(item.render(tabindex))
		}

		if (overflowItems.length > 0) {
			const overflowTabIndex = enabledIndex === clampedFocusIndex ? TabIndex.Default : TabIndex.Programmatic
			renderedChildren.push(this.renderOverflowButton(attrs, overflowItems, overflowTabIndex))
		}

		return m(
			".rich-text-toolbar-container.overflow-hidden",
			{
				// Prevent pointer clicks on toolbar controls from blurring the editor and dropping selection
				onmousedown: (e: MouseEvent) => e.preventDefault(),
				style: {
					top: "0px",
					"min-width": "0",
					position:
						ClientDetector.get().browser === BrowserType.SAFARI
							? ClientDetector.get().isMacOS
								? "-webkit-sticky" // safari on macos
								: "inherit" // sticky changes the rendering order on iOS
							: "sticky", // normal browsers
				},
			},
			[
				m(
					".rich-text-toolbar",
					{
						role: AriaRole.Toolbar,
						"aria-label": lang.get("externalFormatting_label"),
						"aria-orientation": "horizontal",
						oncreate: (vnode) => {
							this.toolbarRowDom = vnode.dom as HTMLElement
						},
						onfocusin: (e: FocusEvent) => this.handleFocusIn(e),
						onkeydown: (e: KeyboardEvent) => this.handleKeyDown(e, attrs.editor),
					},
					renderedChildren,
				),
			],
		)
	}

	private getToolbarButtons(): HTMLButtonElement[] {
		if (!this.toolbarRowDom) {
			return []
		}
		return Array.from(this.toolbarRowDom.querySelectorAll<HTMLButtonElement>("button:not([disabled])"))
	}

	private handleFocusIn(e: FocusEvent): void {
		const buttons = this.getToolbarButtons()
		const target = e.target as HTMLElement | null
		const button = target?.closest("button") as HTMLButtonElement | null
		if (!button) {
			return
		}
		const idx = buttons.indexOf(button)
		if (idx !== -1 && idx !== this.focusedIndex) {
			this.focusedIndex = idx
			this.syncRovingTabIndex(buttons, idx)
		}
	}

	private handleKeyDown(e: KeyboardEvent, editor: Editor): void {
		const key = e.key.toLowerCase()
		if (key === Keys.ESC.code) {
			e.preventDefault()
			e.stopPropagation()
			editor.focus()
			return
		}

		const buttons = this.getToolbarButtons()
		if (buttons.length === 0) {
			return
		}

		const activeButton = (e.target as HTMLElement | null)?.closest("button") as HTMLButtonElement | null
		const currentIdx = activeButton ? buttons.indexOf(activeButton) : this.focusedIndex
		let nextIdx: number | null = null

		if (key === Keys.RIGHT.code) {
			nextIdx = (currentIdx + 1) % buttons.length
		} else if (key === Keys.LEFT.code) {
			nextIdx = (currentIdx - 1 + buttons.length) % buttons.length
		} else if (key === Keys.HOME.code) {
			nextIdx = 0
		} else if (key === Keys.END.code) {
			nextIdx = buttons.length - 1
		}

		if (nextIdx != null) {
			e.preventDefault()
			e.stopPropagation()
			this.focusedIndex = nextIdx
			this.syncRovingTabIndex(buttons, nextIdx)
			buttons[nextIdx].focus()
		}
	}

	private syncRovingTabIndex(buttons: HTMLButtonElement[], activeIdx: number): void {
		for (let i = 0; i < buttons.length; i++) {
			buttons[i].setAttribute("tabindex", i === activeIdx ? TabIndex.Default : TabIndex.Programmatic)
		}
	}

	private buildItems(attrs: RichTextToolbarAttrs): ToolbarItem[] {
		const { editor, imageButtonClickHandler } = attrs
		const items: ToolbarItem[] = []

		// Group 0: Undo / Redo
		if (attrs.historyEnabled !== false) {
			items.push(
				this.createEditorIconActionItem(
					"undo",
					"history",
					formatShortcutTooltip(lang.get("undo_action"), { ctrlOrCmd: true, key: "Z" }),
					EditorIcons.Undo,
					() => {
						editor.undo()
						m.redraw()
					},
					!editor.canUndo(),
				),
				this.createEditorIconActionItem(
					"redo",
					"history",
					formatShortcutTooltip(lang.get("redo_action"), { ctrlOrCmd: true, shift: true, key: "Z" }),
					EditorIcons.Redo,
					() => {
						editor.redo()
						m.redraw()
					},
					!editor.canRedo(),
				),
			)
		}

		// Group 1: Typography (block style, font family, font size)
		if (attrs.headingsEnabled !== false) {
			items.push(this.createBlockTypeItem(editor))
		}
		if (attrs.fontFamilyEnabled !== false) {
			items.push(this.createFontFamilyItem(editor))
		}
		if (attrs.fontSizeEnabled !== false) {
			items.push(this.createFontSizeItem(editor))
		}

		// Group 2: Inline text formatting & colors
		items.push(
			this.createStyleItem("b", "format", formatShortcutTooltip(lang.get("formatTextBold_msg"), { ctrlOrCmd: true, key: "B" }), Icons.Bold, editor),
			this.createStyleItem("i", "format", formatShortcutTooltip(lang.get("formatTextItalic_msg"), { ctrlOrCmd: true, key: "I" }), Icons.Italic, editor),
			this.createStyleItem(
				"u",
				"format",
				formatShortcutTooltip(lang.get("formatTextUnderline_msg"), { ctrlOrCmd: true, key: "U" }),
				Icons.Underline,
				editor,
			),
			this.createEditorIconStyleItem(
				"s",
				"format",
				formatShortcutTooltip(lang.get("editorStrikethrough_action"), { ctrlOrCmd: true, shift: true, key: "X" }),
				EditorIcons.Strikethrough,
				editor,
			),
			this.createStyleItem("c", "format", formatShortcutTooltip(lang.get("formatTextMonospace_msg"), { ctrlOrCmd: true, key: "D" }), Icons.Code, editor),
		)
		if (attrs.colorEnabled !== false) {
			items.push(this.createTextColorItem(editor), this.createHighlightColorItem(editor))
		}

		// Group 3: Paragraph (alignment, lists, quote, indent/outdent)
		if (attrs.alignmentEnabled !== false) {
			items.push(this.createAlignmentItem(editor))
		}
		items.push(
			this.createListItem(
				"ul",
				"paragraph",
				formatShortcutTooltip(lang.get("formatTextUl_msg"), { ctrlOrCmd: true, shift: true, key: "8" }),
				Icons.UnorderedList,
				editor,
			),
			this.createListItem(
				"ol",
				"paragraph",
				formatShortcutTooltip(lang.get("formatTextOl_msg"), { ctrlOrCmd: true, shift: true, key: "9" }),
				Icons.OrderedList,
				editor,
			),
			this.createEditorIconToggleItem(
				"blockquote",
				"paragraph",
				lang.get("editorBlockquote_action"),
				EditorIcons.Blockquote,
				() => editor.styles.inBlockquote,
				() => {
					editor.toggleBlockquote()
					m.redraw()
				},
				editor,
			),
		)
		if (attrs.indentationEnabled !== false) {
			items.push(
				this.createEditorIconActionItem(
					"indent",
					"paragraph",
					formatShortcutTooltip(lang.get("editorIncreaseIndent_action"), { ctrlOrCmd: true, key: "]" }),
					EditorIcons.Indent,
					() => {
						editor.increaseIndent()
						m.redraw()
					},
					false,
					editor,
				),
				this.createEditorIconActionItem(
					"outdent",
					"paragraph",
					formatShortcutTooltip(lang.get("editorDecreaseIndent_action"), { ctrlOrCmd: true, key: "[" }),
					EditorIcons.Outdent,
					() => {
						editor.decreaseIndent()
						m.redraw()
					},
					false,
					editor,
				),
			)
		}

		// Group 4: Insert & custom actions
		items.push(
			this.createStyleItem(
				"a",
				"insert",
				formatShortcutTooltip(editor.hasStyle("a") ? lang.get("breakLink_action") : lang.get("makeLink_action"), { ctrlOrCmd: true, key: "K" }),
				Icons.Chainlink,
				editor,
			),
		)
		if (imageButtonClickHandler) {
			items.push({
				id: "image",
				group: "insert",
				estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
				render: (tabindex) =>
					m(IconButton, {
						label: "insertImage_action",
						click: (ev) => imageButtonClickHandler(ev, editor),
						icon: Icons.PictureFilled,
						size: ButtonSize.Compact,
						tabindex,
					}),
				toDropdownAttrs: () => ({
					label: "insertImage_action",
					icon: Icons.PictureFilled,
					click: (ev) => imageButtonClickHandler(ev, editor),
				}),
			})
		}
		items.push(
			this.createEditorIconToggleItem(
				"code-block",
				"insert",
				lang.get("editorCodeBlock_action"),
				EditorIcons.CodeBlock,
				() => editor.styles.blockType === "pre",
				() => {
					editor.toggleCodeBlock()
					m.redraw()
				},
				editor,
			),
			this.createEditorIconActionItem(
				"horizontal-rule",
				"insert",
				lang.get("editorHorizontalRule_action"),
				EditorIcons.HorizontalRule,
				() => {
					editor.insertHorizontalRule()
					m.redraw()
				},
				false,
				editor,
			),
		)
		if (attrs.tableEnabled !== false) {
			items.push(this.createTableItem(editor))
		}
		if (attrs.emojiEnabled !== false) {
			items.push(this.createEmojiItem(editor))
		}
		for (const [index, customAttrs] of (attrs.customButtonAttrs ?? []).entries()) {
			items.push({
				id: `custom-${index}`,
				group: "insert",
				estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
				render: (tabindex) => m(IconButton, { ...customAttrs, tabindex }),
				toDropdownAttrs: () => ({
					label: customAttrs.label,
					icon: customAttrs.icon,
					click: customAttrs.click,
				}),
			})
		}

		// Group 5: Subscript, Superscript & Text Direction
		items.push(
			this.createEditorIconStyleItem(
				"sub",
				"extra",
				formatShortcutTooltip(lang.get("editorSubscript_action"), { ctrlOrCmd: true, shift: true, key: "5" }),
				EditorIcons.Subscript,
				editor,
			),
			this.createEditorIconStyleItem(
				"sup",
				"extra",
				formatShortcutTooltip(lang.get("editorSuperscript_action"), { ctrlOrCmd: true, shift: true, key: "6" }),
				EditorIcons.Superscript,
				editor,
			),
		)
		if (attrs.directionEnabled !== false) {
			items.push(this.createDirectionItem(editor))
		}
		if (attrs.findReplaceEnabled !== false) {
			const findTooltip = formatShortcutTooltip(lang.get("editorFindReplace_action"), { ctrlOrCmd: true, key: "F" })
			items.push({
				id: "find-replace",
				group: "extra",
				estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
				render: (tabindex) =>
					m(IconButton, {
						label: lang.makeTranslation("editorFindReplace_action", findTooltip),
						icon: Icons.Search,
						size: ButtonSize.Compact,
						tabindex,
						click: (e) => {
							e.stopPropagation()
							editor.openFindReplace(false)
							m.redraw()
						},
					}),
				toDropdownAttrs: () => ({
					label: lang.makeTranslation("editorFindReplace_action", findTooltip),
					icon: Icons.Search,
					click: (e) => {
						e.stopPropagation()
						editor.openFindReplace(false)
						m.redraw()
					},
				}),
			})
		}

		// Group 6: Clear formatting
		if (attrs.removeFormattingEnabled !== false) {
			const clearTooltip = formatShortcutTooltip(lang.get("removeFormatting_action"), { ctrlOrCmd: true, key: "\\" })
			items.push({
				id: "clear-formatting",
				group: "clear",
				estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
				render: (tabindex) =>
					m(IconButton, {
						label: lang.makeTranslation("removeFormatting_action", clearTooltip),
						icon: Icons.FormatClear,
						size: ButtonSize.Compact,
						tabindex,
						click: (e) => {
							e.stopPropagation()
							editor.removeAllFormatting()
							m.redraw()
						},
					}),
				toDropdownAttrs: (_anchorDom, savedRange) => ({
					label: lang.makeTranslation("removeFormatting_action", clearTooltip),
					icon: Icons.FormatClear,
					click: (e) => {
						e.stopPropagation()
						applyWithSelection(editor, savedRange, () => editor.removeAllFormatting())
					},
				}),
			})
		}

		return items
	}

	private createStyleItem(style: Style, group: string, title: string, icon: Icons, editor: Editor): ToolbarItem {
		const translation = lang.makeTranslation(title, title)
		return {
			id: `style-${style}`,
			group,
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(ToggleButton, {
					title: translation,
					icon,
					toggled: editor.hasStyle(style),
					onToggled: () => editor.setStyle(!editor.hasStyle(style), style),
					size: ButtonSize.Compact,
					tabindex,
				}),
			toDropdownAttrs: (_anchorDom, savedRange) => ({
				label: translation,
				icon,
				selected: editor.hasStyle(style),
				click: () => applyWithSelection(editor, savedRange, () => editor.setStyle(!editor.hasStyle(style), style)),
			}),
		}
	}

	private createEditorIconStyleItem(style: Style, group: string, title: string, icon: EditorIcons, editor: Editor): ToolbarItem {
		return this.createEditorIconToggleItem(
			`style-${style}`,
			group,
			title,
			icon,
			() => editor.hasStyle(style),
			() => {
				editor.setStyle(!editor.hasStyle(style), style)
				m.redraw()
			},
			editor,
		)
	}

	private createEditorIconToggleItem(
		id: string,
		group: string,
		title: string,
		icon: EditorIcons,
		isSelected: () => boolean,
		onToggle: () => void,
		editor?: Editor,
	): ToolbarItem {
		const translation = lang.makeTranslation(id, title)
		return {
			id,
			group,
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(BaseButton, {
					label: translation,
					icon: m(EditorIcon, { icon, size: IconSize.PX24 }),
					class: "toggle-button state-bg compact",
					pressed: isSelected(),
					tabindex,
					onclick: (e: MouseEvent) => {
						e.stopPropagation()
						onToggle()
					},
				}),
			toDropdownAttrs: (_anchorDom, savedRange) => ({
				label: translation,
				selected: isSelected(),
				click: () => (editor ? applyWithSelection(editor, savedRange, onToggle) : onToggle()),
			}),
		}
	}

	private createEditorIconActionItem(
		id: string,
		group: string,
		title: string,
		icon: EditorIcons,
		action: () => void,
		disabled: boolean = false,
		editor?: Editor,
	): ToolbarItem {
		const translation = lang.makeTranslation(id, title)
		return {
			id,
			group,
			disabled,
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(BaseButton, {
					label: translation,
					icon: m(EditorIcon, { icon, size: IconSize.PX24 }),
					class: `icon-button ${disabled ? "disabled" : "state-bg"} compact`,
					disabled,
					tabindex,
					onclick: (e: MouseEvent) => {
						e.stopPropagation()
						if (!disabled) {
							action()
						}
					},
				}),
			toDropdownAttrs: (_anchorDom, savedRange) => ({
				label: translation,
				click: () => {
					if (!disabled) {
						if (editor) {
							applyWithSelection(editor, savedRange, action)
						} else {
							action()
						}
					}
				},
			}),
		}
	}

	private createBlockTypeItem(editor: Editor): ToolbarItem {
		const activeOption = BLOCK_TYPE_OPTIONS.find((opt) => opt.type === editor.styles.blockType) ?? BLOCK_TYPE_OPTIONS[0]
		const openBlockDropdown = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			editor.focus()
			const anchor = dom.closest("button") ?? dom
			createDropdown({
				width: 172,
				lazyButtons: () =>
					BLOCK_TYPE_OPTIONS.map((opt) => ({
						label: opt.labelKey,
						selected: editor.styles.blockType === opt.type,
						click: () => applyWithSelection(editor, savedRange, () => editor.setBlockType(opt.type)),
					})),
			})(e, anchor)
		}

		return {
			id: "block-type",
			group: "typography",
			estimatedWidth: DEFAULT_BLOCK_PILL_WIDTH,
			render: (tabindex) =>
				m(
					BaseButton,
					{
						label: "editorTextStyle_label",
						class: "rich-text-toolbar-pill state-bg",
						tabindex,
						onclick: openBlockDropdown,
					},
					[
						m("span", getBlockOptionShortLabel(activeOption)),
						m(Icon, {
							icon: Icons.ChevronDown,
							size: IconSize.PX12,
							style: {
								fill: getColors(ButtonColor.Content).button,
							},
						}),
					],
				),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: lang.makeTranslation("editorTextStyle_label", `${lang.get("editorTextStyle_label")} (${getBlockOptionLabel(activeOption)})`),
				click: (e) => openBlockDropdown(e, anchorDom, savedRange),
			}),
		}
	}

	private getActiveFontFamilyLabel(editor: Editor): string {
		const current = editor.styles.fontFamily?.toLowerCase() ?? ""
		if (!current) {
			return lang.get("editorFontDefault_label")
		}
		const match = FONT_FAMILIES.find((f) => {
			if (f.value == null) return false
			const primary = f.value.split(",")[0].replace(/["']/g, "").trim().toLowerCase()
			return current.includes(primary)
		})
		return match?.label ?? lang.get("editorFontDefault_label")
	}

	private createFontFamilyItem(editor: Editor): ToolbarItem {
		const activeLabel = this.getActiveFontFamilyLabel(editor)
		const openFontDropdown = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			editor.focus()
			const anchor = dom.closest("button") ?? dom
			const currentLabel = this.getActiveFontFamilyLabel(editor)
			createDropdown({
				width: 176,
				lazyButtons: () =>
					FONT_FAMILIES.map((font) => {
						const displayLabel = font.value == null ? lang.get("editorFontDefault_label") : font.label
						return {
							label: font.value == null ? "editorFontDefault_label" : lang.makeTranslation(`font_family_${font.label}`, font.label),
							selected: currentLabel === displayLabel,
							click: () => applyWithSelection(editor, savedRange, () => editor.setFontFace(font.value)),
						}
					}),
			})(e, anchor)
		}

		return {
			id: "font-family",
			group: "typography",
			estimatedWidth: DEFAULT_FONT_PILL_WIDTH,
			render: (tabindex) =>
				m(
					BaseButton,
					{
						label: "editorFontFamily_label",
						class: "rich-text-toolbar-pill state-bg",
						tabindex,
						onclick: openFontDropdown,
					},
					[
						m("span.text-ellipsis", { style: { "max-width": "64px" } }, activeLabel),
						m(Icon, {
							icon: Icons.ChevronDown,
							size: IconSize.PX12,
							style: {
								fill: getColors(ButtonColor.Content).button,
							},
						}),
					],
				),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: lang.makeTranslation("editorFontFamily_label", `${lang.get("editorFontFamily_label")} (${activeLabel})`),
				click: (e) => openFontDropdown(e, anchorDom, savedRange),
			}),
		}
	}

	private createTextColorItem(editor: Editor): ToolbarItem {
		const openPicker = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			editor.focus()
			showEditorColorDialog({
				title: "editorTextColor_label",
				recentColors: this.recentTextColors,
				current: editor.styles.textColor,
				resetLabel: "editorDefaultColor_action",
				onSelect: (color) => applyWithSelection(editor, savedRange, () => editor.setTextColor(color)),
			})
		}

		return {
			id: "text-color",
			group: "format",
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(BaseButton, {
					label: "editorTextColor_label",
					icon: m(EditorIcon, {
						icon: EditorIcons.TextColor,
						size: IconSize.PX24,
						indicatorColor: editor.styles.textColor,
					}),
					class: "icon-button state-bg compact",
					tabindex,
					onclick: openPicker,
				}),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: "editorTextColor_label",
				click: (e) => openPicker(e, anchorDom, savedRange),
			}),
		}
	}

	private createHighlightColorItem(editor: Editor): ToolbarItem {
		const openPicker = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			editor.focus()
			showEditorColorDialog({
				title: "editorHighlightColor_label",
				current: editor.styles.highlightColor,
				resetLabel: "editorNoHighlight_action",
				onSelect: (color) => applyWithSelection(editor, savedRange, () => editor.setHighlightColor(color)),
			})
		}

		return {
			id: "highlight-color",
			group: "format",
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(BaseButton, {
					label: "editorHighlightColor_label",
					icon: m(EditorIcon, {
						icon: EditorIcons.HighlightColor,
						size: IconSize.PX24,
						indicatorColor: editor.styles.highlightColor ?? "#ffe599",
					}),
					class: "icon-button state-bg compact",
					tabindex,
					onclick: openPicker,
				}),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: "editorHighlightColor_label",
				click: (e) => openPicker(e, anchorDom, savedRange),
			}),
		}
	}

	private createTableItem(editor: Editor): ToolbarItem {
		const openTableMenu = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			editor.focus()
			const anchor = dom.closest("button") ?? dom
			if (editor.styles.inTable) {
				createDropdown({
					width: 224,
					lazyButtons: () => {
						const buttons: DropdownButtonAttrs[] = [
							{
								label: "editorTableInsertRowAbove_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.addTableRow("above")),
							},
							{
								label: "editorTableInsertRowBelow_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.addTableRow("below")),
							},
							{
								label: "editorTableInsertColumnLeft_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.addTableColumn("before")),
							},
							{
								label: "editorTableInsertColumnRight_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.addTableColumn("after")),
							},
						]
						if (editor.canMergeTableCellRight()) {
							buttons.push({
								label: "editorTableMergeRight_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.mergeTableCellRight()),
							})
						}
						if (editor.canMergeTableCellDown()) {
							buttons.push({
								label: "editorTableMergeDown_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.mergeTableCellDown()),
							})
						}
						if (editor.canSplitTableCell()) {
							buttons.push({
								label: "editorTableSplitCell_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.splitTableCell()),
							})
						}
						buttons.push(
							{
								label: "editorTableHeaderRow_action",
								selected: editor.isTableHeaderRow(),
								click: () => applyWithSelection(editor, savedRange, () => editor.toggleTableHeaderRow()),
							},
							{
								label: "editorTableDeleteRow_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.deleteTableRow()),
							},
							{
								label: "editorTableDeleteColumn_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.deleteTableColumn()),
							},
							{
								label: "editorTableDelete_action",
								click: () => applyWithSelection(editor, savedRange, () => editor.deleteTable()),
							},
						)
						return buttons
					},
				})(e, anchor)
			} else {
				showTablePickerDropdown(anchor.getBoundingClientRect(), {
					callingElement: editor.domElement,
					onSelect: (rows, cols) => applyWithSelection(editor, savedRange, () => editor.insertTable(rows, cols)),
				})
			}
		}

		return {
			id: "table",
			group: "insert",
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(BaseButton, {
					label: editor.styles.inTable ? "editorTableOptions_label" : "editorInsertTable_action",
					icon: m(EditorIcon, { icon: EditorIcons.Table, size: IconSize.PX24 }),
					class: "toggle-button state-bg compact",
					pressed: editor.styles.inTable,
					tabindex,
					onclick: openTableMenu,
				}),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: editor.styles.inTable ? "editorTableOptions_label" : "editorInsertTable_action",
				selected: editor.styles.inTable,
				click: (e) => openTableMenu(e, anchorDom, savedRange),
			}),
		}
	}

	private createDirectionItem(editor: Editor): ToolbarItem {
		const isRtl = editor.styles.direction === "rtl"
		const openDirectionDropdown = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			editor.focus()
			const anchor = dom.closest("button") ?? dom
			const dirOption = (dir: TextDirection, labelKey: TranslationKey): DropdownButtonAttrs => ({
				label: labelKey,
				selected: editor.styles.direction === dir,
				click: () => applyWithSelection(editor, savedRange, () => editor.setTextDirection(dir)),
			})
			createDropdown({
				width: 204,
				lazyButtons: () => [dirOption("ltr", "editorTextDirectionLtr_action"), dirOption("rtl", "editorTextDirectionRtl_action")],
			})(e, anchor)
		}

		return {
			id: "text-direction",
			group: "extra",
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(BaseButton, {
					label: "editorTextDirection_label",
					icon: m(EditorIcon, {
						icon: isRtl ? EditorIcons.DirectionRtl : EditorIcons.DirectionLtr,
						size: IconSize.PX24,
					}),
					class: "icon-button state-bg compact",
					tabindex,
					onclick: openDirectionDropdown,
				}),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: "editorTextDirection_label",
				click: (e) => openDirectionDropdown(e, anchorDom, savedRange),
			}),
		}
	}

	private createListItem(listing: Listing, group: string, title: string, icon: Icons, editor: Editor): ToolbarItem {
		const translation = lang.makeTranslation(title, title)
		return {
			id: `list-${listing}`,
			group,
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(ToggleButton, {
					title: translation,
					icon,
					toggled: editor.styles.listing === listing,
					onToggled: () => editor.toggleList(listing),
					size: ButtonSize.Compact,
					tabindex,
				}),
			toDropdownAttrs: (_anchorDom, savedRange) => ({
				label: translation,
				icon,
				selected: editor.styles.listing === listing,
				click: () => applyWithSelection(editor, savedRange, () => editor.toggleList(listing)),
			}),
		}
	}

	private createAlignmentItem(editor: Editor): ToolbarItem {
		const alignButtonAttrs = (alignment: Alignment, title: TranslationKey, icon: Icons, savedRange: Range | null): DropdownButtonAttrs => ({
			label: title,
			selected: editor.styles.alignment === alignment,
			click: () => applyWithSelection(editor, savedRange, () => editor.setTextAlignment(alignment)),
			icon,
		})

		const openAlignDropdown = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			// Keep focus on the editor so Dropdown restores focus back to the editor on close
			editor.focus()
			createDropdown({
				width: 200,
				lazyButtons: () => [
					alignButtonAttrs("left", "formatTextLeft_msg", Icons.TextAlignLeft, savedRange),
					alignButtonAttrs("center", "formatTextCenter_msg", Icons.TextAlignCenter, savedRange),
					alignButtonAttrs("right", "formatTextRight_msg", Icons.TextAlignRight, savedRange),
					alignButtonAttrs("justify", "formatTextJustify_msg", Icons.TextAlignJustify, savedRange),
				],
			})(e, dom)
		}

		return {
			id: "alignment",
			group: "paragraph",
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(IconButton, {
					label: "formatTextAlignment_msg",
					icon: this.alignIcon(editor),
					size: ButtonSize.Compact,
					tabindex,
					click: openAlignDropdown,
				}),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: "formatTextAlignment_msg",
				icon: this.alignIcon(editor),
				click: (e) => openAlignDropdown(e, anchorDom, savedRange),
			}),
		}
	}

	private alignIcon(editor: Editor): Icons {
		switch (editor.styles.alignment) {
			case "left":
				return Icons.TextAlignLeft

			case "center":
				return Icons.TextAlignCenter

			case "right":
				return Icons.TextAlignRight

			case "justify":
				return Icons.TextAlignJustify
		}
	}

	private getSelectedSize(editor: Editor): number {
		return editor.styles.fontSize ?? font_size.base
	}

	private createFontSizeItem(editor: Editor): ToolbarItem {
		const currentSize = this.getSelectedSize(editor)
		const openSizeDropdown = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			// Keep focus on the editor so Dropdown restores focus back to the editor on close
			editor.focus()
			const anchor = dom.closest("button") ?? dom
			const activeSize = this.getSelectedSize(editor)
			createDropdown({
				width: 120,
				lazyButtons: () =>
					getFontSizeOptions(activeSize).map((n) => ({
						label: lang.makeTranslation("font_size_" + n, `${n}px`),
						selected: activeSize === n,
						click: () => applyWithSelection(editor, savedRange, () => editor.setFontSize(px(n))),
					})),
			})(e, anchor)
		}

		return {
			id: "font-size",
			group: "typography",
			estimatedWidth: DEFAULT_SIZE_PILL_WIDTH,
			render: (tabindex) =>
				m(
					BaseButton,
					{
						label: "formatTextFontSize_msg",
						class: "rich-text-toolbar-pill state-bg",
						tabindex,
						onclick: openSizeDropdown,
					},
					[
						m("span", String(currentSize)),
						m(Icon, {
							icon: Icons.ChevronDown,
							size: IconSize.PX12,
							style: {
								fill: getColors(ButtonColor.Content).button,
							},
						}),
					],
				),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: lang.makeTranslation("formatTextFontSize_msg", `${lang.get("formatTextFontSize_msg")} (${currentSize}px)`),
				icon: Icons.TextHeight,
				click: (e) => openSizeDropdown(e, anchorDom, savedRange),
			}),
		}
	}

	private createEmojiItem(editor: Editor): ToolbarItem {
		const openEmojiPicker = (e: MouseEvent, dom: HTMLElement, existingRange?: Range | null) => {
			e.stopPropagation()
			const savedRange = existingRange !== undefined ? existingRange : captureEditorSelection(editor)
			editor.focus()
			const anchor = dom.closest("button") ?? dom
			showEmojiPickerDropdown(anchor.getBoundingClientRect(), {
				callingElement: editor.domElement,
				onSelect: (emoji) => applyWithSelection(editor, savedRange, () => editor.insertPlainText(emoji)),
			})
		}

		return {
			id: "emoji",
			group: "insert",
			estimatedWidth: DEFAULT_ICON_BUTTON_WIDTH,
			render: (tabindex) =>
				m(IconButton, {
					label: "editorInsertEmoji_action",
					icon: Icons.SmileyfaceOutline,
					size: ButtonSize.Compact,
					tabindex,
					click: openEmojiPicker,
				}),
			toDropdownAttrs: (anchorDom, savedRange) => ({
				label: "editorInsertEmoji_action",
				icon: Icons.SmileyfaceOutline,
				click: (e) => openEmojiPicker(e, anchorDom, savedRange),
			}),
		}
	}

	private renderOverflowButton(attrs: RichTextToolbarAttrs, overflowItems: ToolbarItem[], tabindex: TabIndex): Children {
		return m(IconButton, {
			label: "more_label",
			icon: Icons.More,
			size: ButtonSize.Compact,
			tabindex,
			click: (e, dom) => {
				e.stopPropagation()
				const savedRange = captureEditorSelection(attrs.editor)
				attrs.editor.focus()
				const anchor = dom.closest("button") ?? dom
				createDropdown({
					width: 224,
					lazyButtons: () => overflowItems.map((item) => item.toDropdownAttrs(anchor, savedRange)),
				})(e, anchor)
			},
		})
	}
}

export function animateToolbar(dom: HTMLElement, appear: boolean): Promise<void> {
	let childHeight = Array.from(dom.children)
		.map((domElement) => (domElement as HTMLElement).offsetHeight)
		.reduce((current: number, previous: number) => Math.max(current, previous), 0)
	return animations.add(dom, [height(appear ? 0 : childHeight, appear ? childHeight : 0), appear ? opacity(0, 1, false) : opacity(1, 0, false)]).then(() => {
		if (appear) {
			dom.style.height = ""
		}
	})
}
