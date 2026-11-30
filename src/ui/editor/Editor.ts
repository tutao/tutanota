import m, { Children, Component } from "mithril"
import SquireEditor from "squire-rte"
import { defer, first, isNotNull } from "../../platform-kit/utils"
import { px } from "../size"
import { TabIndex } from "../../platform-kit/app-env"
import { HTML_EDITOR_LINE_HEIGHT } from "./HtmlEditor.js"
import { isPasteableUrl, normalizeLinkUrl } from "./LinkUtils.js"
import { LinkPopoverController, showLinkEditorDialog } from "./LinkPopover.js"
import { cleanPastedFragment } from "./PasteCleaner.js"
import { BlockMarkdownMatch, matchBlockMarkdownRule, matchInlineMarkdownLink, matchInlineMarkdownRule } from "./MarkdownInputRules.js"
import {
	addTableColumn,
	addTableRow,
	canMergeCellDown,
	canMergeCellRight,
	canSplitCell,
	createTableHtml,
	deleteTable,
	deleteTableColumn,
	deleteTableRow,
	findActiveTableCell,
	getAdjacentTableCell,
	isTableHeaderRow,
	mergeCellDown,
	mergeCellRight,
	setTableCellBackground,
	splitCell,
	TableResizeController,
	toggleTableHeaderRow,
} from "./TableUtils.js"
import {
	applyImageCaption,
	applyImageLink,
	getImageCaption,
	getImageLink,
	ImagePopoverController,
	removeImageLink,
	showImageLinkDialog,
} from "./ImagePopover.js"
import { createEditorFindTarget, FindReplaceOverlayController } from "./FindReplaceBar.js"
import { openEditorContextMenu } from "./EditorContextMenu.js"
import { EmojiAutocompleteController } from "./EmojiAutocomplete.js"
import {
	EmojiEntry,
	findEmojiByShortcode,
	matchEmojiShortcodeTrigger,
	recordRecentEmoji,
	renderEmojiChar,
	searchEmojiShortcodes,
} from "./EmojiPickerDropdown.js"
import { SelectionToolbarController } from "./SelectionToolbar.js"
import { filterSlashCommands, matchSlashCommandTrigger, SlashCommandItem, SlashCommandMenuController } from "./SlashCommandMenu.js"
import { TablePopoverController } from "./TablePopover.js"
import { Dialog } from "../base/Dialog.js"
import { PosRect } from "../utils/PosRect"

type SanitizerFn = (html: string, isPaste: boolean) => DocumentFragment
export type ImagePasteEvent = CustomEvent<{ clipboardData: DataTransfer }>
export type TextPasteEvent = CustomEvent<{ fragment: DocumentFragment }>
export type UndoStateChangeEvent = CustomEvent<{ canUndo: boolean; canRedo: boolean }>
export type Style = "b" | "i" | "u" | "s" | "c" | "sub" | "sup" | "a"
export type Alignment = "left" | "center" | "right" | "justify"
export type Listing = "ol" | "ul"
export type BlockType = "div" | "h1" | "h2" | "h3" | "blockquote" | "pre"
export type TextDirection = "ltr" | "rtl"

export type FontInfo = {
	color?: string
	backgroundColor?: string
	fontFamily?: string
	fontSize?: string
}
export type EditorStyles = {
	[key in Style]: boolean
} & {
	alignment: Alignment
	listing: Listing | null
	blockType: BlockType
	inBlockquote: boolean
	inTable: boolean
	fontSize: number | null
	fontFamily: string | null
	textColor: string | null
	highlightColor: string | null
	direction: TextDirection | null
	canUndo: boolean
	canRedo: boolean
}

export interface ImageHandler {
	insertImage(srcAttr: string, attrs?: Record<string, string>): HTMLElement
}

const ALIGN_CLASS_SELECTOR_PREFIX = ".align-"
const EMPTY_EDITOR_HTML_REGEX = /^<(div|p)( dir=["'][A-Za-z]*["'])?><br\s*\/?><\/\1>$/

export function isEmptyHtml(html: string): boolean {
	const trimmed = html.trim()
	return trimmed === "" || EMPTY_EDITOR_HTML_REGEX.test(trimmed)
}

function parseAlignment(value: string | null | undefined): Alignment | null {
	switch (value) {
		case "left":
		case "center":
		case "right":
		case "justify":
			return value
		default:
			return null
	}
}

type PatchedSquireEditor = SquireEditor & {
	increaseIndentationLevel(range?: Range): SquireEditor
	decreaseIndentationLevel(range?: Range): SquireEditor
}

export class Editor implements ImageHandler, Component {
	private squire: PatchedSquireEditor | null = null
	initialized = defer<void>()
	domElement: HTMLElement | null = null
	private showOutline = false
	private enabled = true
	private readOnly = false
	private createsLists = true
	private markdownShortcutsEnabled = true
	private smartPasteEnabled = true
	private userHasPasted = false
	private pasteAsPlainTextNext = false
	private pastePlainTextResetTimer: ReturnType<typeof setTimeout> | null = null
	private areRelativeLinksAllowed = false
	private ariaLabel: string | null = null
	private readonly linkPopover: LinkPopoverController
	private readonly imagePopover: ImagePopoverController
	private readonly tableResizer: TableResizeController
	private readonly emojiAutocomplete: EmojiAutocompleteController
	private readonly slashCommandMenu: SlashCommandMenuController
	private readonly selectionToolbar: SelectionToolbarController
	private readonly tablePopover: TablePopoverController
	private activeEmojiMatch: { textNode: Text; matchStart: number; matchEnd: number } | null = null
	private activeSlashBlock: HTMLElement | null = null
	private isApplyingEmojiShortcut = false
	private readonly findReplaceOverlay = new FindReplaceOverlayController()
	private findReplaceEnabled = true
	private findReplaceHandler: ((showReplace: boolean, initialQuery: string) => void) | null = null
	private styleActions = Object.freeze({
		b: [() => this.squire?.bold(), () => this.squire?.removeBold(), () => this.styles.b],
		i: [() => this.squire?.italic(), () => this.squire?.removeItalic(), () => this.styles.i],
		u: [() => this.squire?.underline(), () => this.squire?.removeUnderline(), () => this.styles.u],
		s: [() => this.squire?.strikethrough(), () => this.squire?.removeStrikethrough(), () => this.styles.s],
		c: [
			() => this.squire?.code(),
			() => {
				if (!this.squire) return
				if (this.squire.hasFormat("code") || this.squire.hasFormat("pre")) {
					this.squire.removeCode()
				} else {
					this.squire.setFontFace(null)
				}
			},
			() => this.styles.c,
		],
		sub: [() => this.squire?.subscript(), () => this.squire?.removeSubscript(), () => this.styles.sub],
		sup: [() => this.squire?.superscript(), () => this.squire?.removeSuperscript(), () => this.styles.sup],
		a: [() => this.makeLink(), () => this.removeLink(), () => this.styles.a],
	} as const)

	styles: EditorStyles = {
		b: false,
		i: false,
		u: false,
		s: false,
		c: false,
		sub: false,
		sup: false,
		a: false,
		alignment: "left",
		listing: null,
		blockType: "div",
		inBlockquote: false,
		inTable: false,
		fontSize: null,
		fontFamily: null,
		textColor: null,
		highlightColor: null,
		direction: null,
		canUndo: false,
		canRedo: false,
	}

	/**
	 * squire 2.0 removed the isPaste argument from the sanitizeToDomFragment function.
	 * since sanitizeToDomFragment is called before squire's willPaste event is fired, we
	 * can't have our sanitization strategy depend on the willPaste event.
	 *
	 * we therefore add our own paste handler to the dom element squire uses and set a
	 * flag once we detect a paste and reset it when squire next fires the "input" event.
	 *
	 * * user pastes
	 * * "paste" event on dom sets flag
	 * * sanitizeToDomFragment is called by squire
	 * * "input" event on squire resets flag.
	 */
	private pasteListener: (e: ClipboardEvent) => void = (e: ClipboardEvent) => {
		this.userHasPasted = true
		if (!this.squire || !this.isEditable()) {
			return
		}

		// Handle Ctrl/Cmd + Shift + V (paste without formatting)
		if (this.pasteAsPlainTextNext) {
			this.clearPastePlainTextFlag()
			const plain = e.clipboardData?.getData("text/plain")
			if (plain != null) {
				e.preventDefault()
				e.stopImmediatePropagation()
				this.userHasPasted = false
				this.insertPlainText(plain)
				m.redraw()
				return
			}
		}

		// Auto-link when pasting a plain URL directly over a non-collapsed text selection
		const range = this.getSelection()
		if (!range || range.collapsed) {
			return
		}
		const plainText = e.clipboardData?.getData("text/plain") ?? ""
		const htmlText = e.clipboardData?.getData("text/html") ?? ""
		if (plainText && !htmlText && isPasteableUrl(plainText)) {
			const normalized = normalizeLinkUrl(plainText, this.areRelativeLinksAllowed)
			if (normalized) {
				e.preventDefault()
				e.stopImmediatePropagation()
				this.userHasPasted = false
				this.applyLink(normalized)
				m.redraw()
			}
		}
	}

	private clearPastePlainTextFlag(): void {
		this.pasteAsPlainTextNext = false
		if (this.pastePlainTextResetTimer != null) {
			clearTimeout(this.pastePlainTextResetTimer)
			this.pastePlainTextResetTimer = null
		}
	}

	private markNextPasteAsPlainText(): void {
		this.clearPastePlainTextFlag()
		this.pasteAsPlainTextNext = true
		this.pastePlainTextResetTimer = setTimeout(() => this.clearPastePlainTextFlag(), 500)
	}

	private clickListener: (e: MouseEvent) => void = (e: MouseEvent) => {
		if (this.imagePopover.consumePostDragClick()) {
			return
		}
		this.hideEmojiAutocomplete()
		this.hideSlashCommandMenu()
		if (!this.isEditable() || !this.domElement) {
			return
		}
		const target = e.target as HTMLElement | null
		if (target instanceof HTMLImageElement && this.domElement.contains(target)) {
			if (getImageLink(target)) {
				e.preventDefault()
			}
			this.linkPopover.hide()
			this.selectionToolbar.hide()
			this.tablePopover.hide()
			this.imagePopover.show(target)
			return
		}
		this.imagePopover.hide()
		const anchor = target?.closest("a") as HTMLAnchorElement | null
		if (anchor && this.domElement.contains(anchor)) {
			this.selectionToolbar.hide()
			this.linkPopover.show(anchor)
		} else {
			this.linkPopover.hide()
		}
		this.updateTablePopover(findActiveTableCell(target, this.domElement))
	}

	private contextMenuListener: (e: MouseEvent) => void = (e: MouseEvent) => {
		if (!this.isEditable() || !this.domElement) {
			return
		}
		if (!e.shiftKey) {
			this.linkPopover.hide()
			this.imagePopover.hide()
			this.hideEmojiAutocomplete()
			this.hideSlashCommandMenu()
			this.selectionToolbar.hide()
		}
		openEditorContextMenu(this, e)
	}

	private keyDownCaptureListener: (e: KeyboardEvent) => void = (e: KeyboardEvent) => {
		if (this.slashCommandMenu.isVisible()) {
			if (this.slashCommandMenu.handleKeyDown(e)) {
				m.redraw()
				return
			}
			if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
				this.hideSlashCommandMenu()
			}
		}
		if (!this.emojiAutocomplete.isVisible()) {
			return
		}
		if (this.emojiAutocomplete.handleKeyDown(e)) {
			m.redraw()
			return
		}
		if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
			this.hideEmojiAutocomplete()
		}
	}

	private mouseUpListener: () => void = () => {
		this.updateSelectionToolbar()
	}

	private keyUpListener: (e: KeyboardEvent) => void = (e: KeyboardEvent) => {
		if (e.shiftKey || e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown") {
			this.updateSelectionToolbar()
		}
	}

	private blurListener: () => void = () => {
		this.hideEmojiAutocomplete()
		this.hideSlashCommandMenu()
		this.selectionToolbar.hide()
		this.tablePopover.hide()
	}

	constructor(
		private minHeight: number | null,
		private sanitizer: SanitizerFn,
		private staticLineAmount: number | null,
	) {
		this.linkPopover = new LinkPopoverController({
			onEdit: (anchor) => this.makeLink(anchor),
			onRemove: (anchor) => {
				this.removeLink(anchor)
				m.redraw()
			},
			onDismiss: () => this.focus(),
		})
		this.imagePopover = new ImagePopoverController({
			onBeforeMutate: () => {
				this.squire?.saveUndoState()
			},
			onAfterMutate: () => {
				this.notifyInput()
				m.redraw()
			},
			onRemove: (img) => {
				this.removeImage(img)
			},
			onDismiss: () => this.focus(),
			allowRelativeLinks: () => this.areRelativeLinksAllowed,
		})
		this.tableResizer = new TableResizeController({
			isEditable: () => this.isEditable(),
			onBeforeResize: () => this.saveUndoState(),
			onAfterResize: () => {
				this.notifyInput()
				m.redraw()
			},
		})
		this.emojiAutocomplete = new EmojiAutocompleteController({
			onSelect: (entry) => {
				const match = this.activeEmojiMatch
				this.activeEmojiMatch = null
				if (match) {
					this.applyEmojiShortcodeReplacement(match.textNode, match.matchStart, match.matchEnd, entry)
					m.redraw()
				}
			},
			onDismiss: () => {
				this.activeEmojiMatch = null
				this.focus()
			},
		})
		this.slashCommandMenu = new SlashCommandMenuController({
			onSelect: (command) => {
				const block = this.activeSlashBlock
				this.activeSlashBlock = null
				if (block) {
					this.executeSlashCommand(block, command)
					m.redraw()
				}
			},
			onDismiss: () => {
				this.activeSlashBlock = null
				this.focus()
			},
		})
		this.selectionToolbar = new SelectionToolbarController({
			getStyles: () => this.styles,
			onToggleStyle: (style) => {
				this.setStyle(!this.hasStyle(style), style)
				m.redraw()
			},
			onLink: () => {
				this.makeLink(this.getActiveLink())
			},
			onClearFormatting: () => {
				this.removeAllFormatting()
				m.redraw()
			},
			getSelectionRect: () => {
				const range = this.getSelection()
				if (!range || range.collapsed) {
					return null
				}
				return range.getBoundingClientRect?.() ?? null
			},
		})
		this.tablePopover = new TablePopoverController({
			onAddRowBelow: (cell) => {
				this.addTableRow("below", cell)
				m.redraw()
			},
			onAddColumnAfter: (cell) => {
				this.addTableColumn("after", cell)
				m.redraw()
			},
			onDeleteRow: (cell) => {
				this.deleteTableRow(cell)
				m.redraw()
			},
			onDeleteColumn: (cell) => {
				this.deleteTableColumn(cell)
				m.redraw()
			},
			onMergeRight: (cell) => {
				this.mergeTableCellRight(cell)
				m.redraw()
			},
			onMergeDown: (cell) => {
				this.mergeTableCellDown(cell)
				m.redraw()
			},
			onSplitCell: (cell) => {
				this.splitTableCell(cell)
				m.redraw()
			},
			onToggleHeaderRow: (cell) => {
				this.toggleTableHeaderRow(cell)
				m.redraw()
			},
			onSetCellBackground: (cell, color) => {
				this.setTableCellBackground(color, cell)
				m.redraw()
			},
			onDeleteTable: (cell) => {
				this.deleteTable(cell)
				m.redraw()
			},
		})
		this.onremove = this.onremove.bind(this)
		this.onbeforeupdate = this.onbeforeupdate.bind(this)
		this.view = this.view.bind(this)
	}

	onbeforeupdate(): boolean {
		// do not update the dom part managed by squire
		return this.squire == null
	}

	onremove() {
		this.clearPastePlainTextFlag()
		this.linkPopover.hide()
		this.imagePopover.hide()
		this.hideEmojiAutocomplete()
		this.hideSlashCommandMenu()
		this.selectionToolbar.hide()
		this.tablePopover.hide()
		this.tableResizer.detach()
		this.findReplaceOverlay.close()
		this.domElement?.removeEventListener("paste", this.pasteListener, true)
		this.domElement?.removeEventListener("keydown", this.keyDownCaptureListener, true)
		this.domElement?.removeEventListener("keyup", this.keyUpListener)
		this.domElement?.removeEventListener("mouseup", this.mouseUpListener)
		this.domElement?.removeEventListener("blur", this.blurListener)
		this.domElement?.removeEventListener("click", this.clickListener)
		this.domElement?.removeEventListener("contextmenu", this.contextMenuListener)
		if (this.squire) {
			this.squire.destroy()
			this.squire = null
			this.domElement = null
			this.styles.canUndo = false
			this.styles.canRedo = false
			this.initialized = defer()
		}
	}

	view(): Children {
		return m(".selectable.text_editor", {
			role: "textbox",
			"aria-multiline": "true",
			"aria-label": this.ariaLabel ?? undefined,
			"data-testid": "text_editor",
			spellcheck: "true",
			tabindex: TabIndex.Default,
			oncreate: (vnode) => this.initSquire(vnode.dom as HTMLElement),
			class: `flex-grow ${this.showOutline ? "" : "hide-outline"}`,
			style: this.staticLineAmount
				? {
						"max-height": px(this.staticLineAmount * HTML_EDITOR_LINE_HEIGHT),
						"min-height": px(this.staticLineAmount * HTML_EDITOR_LINE_HEIGHT),
						overflow: "scroll",
					}
				: this.minHeight
					? {
							"min-height": px(this.minHeight),
						}
					: {},
		})
	}

	isEmpty(): boolean {
		return !this.squire || isEmptyHtml(this.squire.getHTML())
	}

	getValue(): string {
		return this.isEmpty() ? "" : this.squire!.getHTML()
	}

	addChangeListener(callback: (...args: Array<any>) => any) {
		this.squire?.addEventListener("input", callback)
	}

	removeChangeListener(callback: (...args: Array<any>) => any) {
		this.squire?.removeEventListener("input", callback)
	}

	setMinHeight(minHeight: number): Editor {
		this.minHeight = minHeight
		return this
	}

	setShowOutline(show: boolean) {
		this.showOutline = show
	}

	setAriaLabel(label: string | null): Editor {
		this.ariaLabel = label
		if (this.domElement) {
			if (label != null) {
				this.domElement.setAttribute("aria-label", label)
			} else {
				this.domElement.removeAttribute("aria-label")
			}
		}
		return this
	}

	setAreRelativeLinksAllowed(areRelativeLinksAllowed: boolean) {
		this.areRelativeLinksAllowed = areRelativeLinksAllowed
	}

	/**
	 * Sets a static amount 'n' of lines the Editor should always render/allow.
	 * When using n+1 lines, the editor will instead begin to be scrollable.
	 * Currently, this overwrites min-height.
	 */
	setStaticNumberOfLines(numberOfLines: number): Editor {
		this.staticLineAmount = numberOfLines
		return this
	}

	setCreatesLists(createsLists: boolean): Editor {
		this.createsLists = createsLists
		return this
	}

	setMarkdownShortcutsEnabled(enabled: boolean): Editor {
		this.markdownShortcutsEnabled = enabled
		return this
	}

	setSmartPasteEnabled(enabled: boolean): Editor {
		this.smartPasteEnabled = enabled
		return this
	}

	setFindReplaceEnabled(enabled: boolean): Editor {
		this.findReplaceEnabled = enabled
		if (!enabled) {
			this.findReplaceOverlay.close()
		}
		return this
	}

	setFindReplaceHandler(handler: ((showReplace: boolean, initialQuery: string) => void) | null): Editor {
		this.findReplaceHandler = handler
		return this
	}

	saveUndoState(): void {
		this.squire?.saveUndoState()
	}

	notifyInput(): void {
		if (!this.squire) {
			return
		}
		;(this.squire as unknown as { fireEvent?: (type: string) => void }).fireEvent?.("input")
	}

	openFindReplace(showReplace: boolean = false): void {
		if (!this.findReplaceEnabled || !this.domElement) {
			return
		}
		const selected = this.getSelectedText().trim()
		const initialQuery = selected.length > 0 && selected.length <= 120 && !selected.includes("\n") ? selected : ""
		if (this.findReplaceHandler) {
			this.findReplaceHandler(showReplace, initialQuery)
			return
		}
		this.findReplaceOverlay.open(this.domElement, createEditorFindTarget(this), {
			showReplace: showReplace && this.isEditable(),
			initialQuery,
		})
	}

	closeFindReplace(): void {
		this.findReplaceOverlay.close()
	}

	insertPlainText(text: string): void {
		if (!this.squire) {
			return
		}
		this.squire.insertPlainText(text, true)
		this.getStylesAtPath()
	}

	async pastePlainText(): Promise<void> {
		if (!this.squire || !this.isEditable()) {
			return
		}
		if (typeof navigator !== "undefined" && navigator.clipboard?.readText) {
			try {
				const text = await navigator.clipboard.readText()
				if (text) {
					this.insertPlainText(text)
					m.redraw()
				}
			} catch {
				// Clipboard read permission denied or unavailable
			}
		}
	}

	async copySelection(): Promise<void> {
		const text = this.getSelectedText()
		if (!text) {
			return
		}
		if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
			try {
				await navigator.clipboard.writeText(text)
				return
			} catch {
				// Fallback to execCommand below
			}
		}
		if (typeof document.execCommand === "function") {
			document.execCommand("copy")
		}
	}

	async cutSelection(): Promise<void> {
		if (!this.squire || !this.isEditable()) {
			return
		}
		const range = this.getSelection()
		if (!range || range.collapsed) {
			return
		}
		await this.copySelection()
		this.squire.saveUndoState(range)
		range.deleteContents()
		this.squire.setSelection(range)
		this.notifyInput()
		this.getStylesAtPath()
		m.redraw()
	}

	async pasteFromClipboard(): Promise<void> {
		if (!this.squire || !this.isEditable()) {
			return
		}
		if (typeof navigator !== "undefined" && typeof navigator.clipboard?.read === "function") {
			try {
				const items = await navigator.clipboard.read()
				for (const item of items) {
					if (item.types.includes("text/html")) {
						const blob = await item.getType("text/html")
						const html = await blob.text()
						if (html) {
							this.userHasPasted = true
							this.squire.insertHTML(html, true)
							this.userHasPasted = false
							this.getStylesAtPath()
							m.redraw()
							return
						}
					}
					if (item.types.includes("text/plain")) {
						const blob = await item.getType("text/plain")
						const text = await blob.text()
						if (text) {
							this.insertPlainText(text)
							m.redraw()
							return
						}
					}
				}
			} catch {
				// Fall through to readText()
			}
		}
		await this.pastePlainText()
	}

	selectAll(): void {
		if (!this.squire || !this.domElement) {
			return
		}
		const range = document.createRange()
		range.selectNodeContents(this.domElement)
		this.squire.setSelection(range)
		this.squire.focus()
		this.getStylesAtPath()
	}

	removeImage(img: HTMLImageElement): void {
		if (this.squire && this.domElement?.contains(img)) {
			this.squire.saveUndoState()
			const figure = img.closest("figure")
			const link = getImageLink(img)
			if (figure && this.domElement.contains(figure)) {
				figure.remove()
			} else if (link && this.domElement.contains(link) && link.childNodes.length <= 1) {
				link.remove()
			} else {
				img.remove()
			}
			this.notifyInput()
			this.focus()
			m.redraw()
		}
	}

	editImageLink(img: HTMLImageElement): void {
		if (!this.domElement?.contains(img)) {
			return
		}
		const existing = getImageLink(img)
		showImageLinkDialog({
			initialUrl: existing?.getAttribute("href") ?? "",
			allowRelativeLinks: this.areRelativeLinksAllowed,
			onSubmit: (url) => {
				this.saveUndoState()
				applyImageLink(img, url, this.areRelativeLinksAllowed)
				this.notifyInput()
				m.redraw()
			},
			onRemove: existing
				? () => {
						this.saveUndoState()
						removeImageLink(img)
						this.notifyInput()
						m.redraw()
					}
				: undefined,
		})
	}

	editImageCaption(img: HTMLImageElement): void {
		if (!this.domElement?.contains(img)) {
			return
		}
		Dialog.showTextInputDialog({
			title: "editorImageCaption_title",
			label: "editorImageCaption_label",
			defaultValue: getImageCaption(img),
		})
			.then((captionText) => {
				this.saveUndoState()
				applyImageCaption(img, captionText)
				this.notifyInput()
				m.redraw()
			})
			.catch(() => {
				// User cancelled
			})
	}

	editImageAltText(img: HTMLImageElement): void {
		if (!this.domElement?.contains(img)) {
			return
		}
		Dialog.showTextInputDialog({
			title: "editorImageAltText_title",
			label: "editorImageAltText_label",
			defaultValue: img.getAttribute("alt") ?? "",
		})
			.then((altText) => {
				this.saveUndoState()
				const trimmed = altText.trim()
				if (trimmed) {
					img.setAttribute("alt", trimmed)
				} else {
					img.removeAttribute("alt")
				}
				this.notifyInput()
				m.redraw()
			})
			.catch(() => {
				// User cancelled
			})
	}

	initSquire(domElement: HTMLElement) {
		this.domElement = domElement
		// Register paste listener BEFORE Squire so URL-over-selection auto-linking and paste detection
		// always run ahead of Squire's own paste handler (both on children and at-target on domElement).
		domElement.addEventListener("paste", this.pasteListener, true)
		domElement.addEventListener("keydown", this.keyDownCaptureListener, true)
		domElement.addEventListener("keyup", this.keyUpListener)
		domElement.addEventListener("mouseup", this.mouseUpListener)
		domElement.addEventListener("blur", this.blurListener)
		domElement.addEventListener("click", this.clickListener)
		domElement.addEventListener("contextmenu", this.contextMenuListener)
		this.tableResizer.attach(domElement)

		this.squire = new SquireEditor(domElement, {
			sanitizeToDOMFragment: (html: string) => this.sanitizer(html, this.userHasPasted),
			blockAttributes: {
				dir: "auto",
			},
		}) as PatchedSquireEditor

		// Honor `createsLists` and live Markdown input rules on Space and Enter.
		const squireKeyHandlers = (this.squire as unknown as { _keyHandlers?: Record<string, ((...args: any[]) => void) | undefined> })._keyHandlers
		const defaultSpaceHandler = squireKeyHandlers?.[" "]
		const defaultEnterHandler = squireKeyHandlers?.["Enter"]
		const defaultTabHandler = squireKeyHandlers?.["Tab"]
		const defaultShiftTabHandler = squireKeyHandlers?.["Shift-Tab"]

		this.squire.setKeyHandler(" ", (self: SquireEditor, event: KeyboardEvent, range: Range) => {
			if (this.createsLists && this.markdownShortcutsEnabled && this.tryHandleMarkdownSpace(event, range)) {
				m.redraw()
				return
			}
			if (this.createsLists && typeof defaultSpaceHandler === "function") {
				defaultSpaceHandler(self, event, range)
			}
		})

		this.squire.setKeyHandler("Enter", (self: SquireEditor, event: KeyboardEvent, range: Range) => {
			if (this.createsLists && this.markdownShortcutsEnabled && this.tryHandleMarkdownEnter(event, range)) {
				m.redraw()
				return
			}
			if (this.tryExitEmptyBlockOnEnter(event, range)) {
				m.redraw()
				return
			}
			if (typeof defaultEnterHandler === "function") {
				defaultEnterHandler(self, event, range)
			}
		})

		this.squire.setKeyHandler("Tab", (self: SquireEditor, event: KeyboardEvent, range: Range) => {
			if (this.tryHandleTableTab(event, range, "next")) {
				m.redraw()
				return
			}
			if (typeof defaultTabHandler === "function") {
				defaultTabHandler(self, event, range)
			}
		})

		this.squire.setKeyHandler("Shift-Tab", (self: SquireEditor, event: KeyboardEvent, range: Range) => {
			if (this.tryHandleTableTab(event, range, "previous")) {
				m.redraw()
				return
			}
			if (typeof defaultShiftTabHandler === "function") {
				defaultShiftTabHandler(self, event, range)
			}
		})

		// Register modern cross-platform shortcuts in addition to Squire's defaults.
		// Note: Squire matches `modifiers + event.key` case-sensitively, and real browsers send
		// uppercase letters (e.g. "X", "V", "Z") and shifted symbols ("*", "(", "%", "^") when Shift is held.
		const registerShortcut = (keys: ReadonlyArray<string>, handler: (self: SquireEditor, event: KeyboardEvent, range: Range) => void) => {
			for (const key of keys) {
				this.squire!.setKeyHandler(key, handler)
			}
		}

		const toggleStrikeHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.setStyle(!this.hasStyle("s"), "s")
			m.redraw()
		}
		registerShortcut(["Ctrl-Shift-x", "Ctrl-Shift-X", "Meta-Shift-x", "Meta-Shift-X"], toggleStrikeHandler)

		const toggleSubscriptHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.setStyle(!this.hasStyle("sub"), "sub")
			m.redraw()
		}
		registerShortcut(["Ctrl-Shift-5", "Ctrl-Shift-%", "Meta-Shift-5", "Meta-Shift-%"], toggleSubscriptHandler)

		const toggleSuperscriptHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.setStyle(!this.hasStyle("sup"), "sup")
			m.redraw()
		}
		registerShortcut(["Ctrl-Shift-6", "Ctrl-Shift-^", "Meta-Shift-6", "Meta-Shift-^"], toggleSuperscriptHandler)

		const toggleUlHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.toggleList("ul")
			m.redraw()
		}
		registerShortcut(["Ctrl-Shift-8", "Ctrl-Shift-*", "Meta-Shift-8", "Meta-Shift-*"], toggleUlHandler)

		const toggleOlHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.toggleList("ol")
			m.redraw()
		}
		registerShortcut(["Ctrl-Shift-9", "Ctrl-Shift-(", "Meta-Shift-9", "Meta-Shift-("], toggleOlHandler)

		const redoHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.redo()
			m.redraw()
		}
		registerShortcut(["Ctrl-Shift-z", "Ctrl-Shift-Z", "Meta-Shift-z", "Meta-Shift-Z"], redoHandler)

		const clearFormattingHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.removeAllFormatting()
			m.redraw()
		}
		registerShortcut(["Ctrl-\\", "Meta-\\"], clearFormattingHandler)

		const linkShortcutHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.makeLink(this.getActiveLink())
		}
		registerShortcut(["Ctrl-k", "Ctrl-K", "Meta-k", "Meta-K"], linkShortcutHandler)

		const pastePlainTextHandler = () => {
			this.markNextPasteAsPlainText()
		}
		registerShortcut(["Ctrl-Shift-v", "Ctrl-Shift-V", "Meta-Shift-v", "Meta-Shift-V"], pastePlainTextHandler)

		const findHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			if (!this.findReplaceEnabled) {
				return
			}
			event.preventDefault()
			this.openFindReplace(false)
			m.redraw()
		}
		registerShortcut(["Ctrl-f", "Ctrl-F", "Meta-f", "Meta-F"], findHandler)

		const replaceHandler = (_self: SquireEditor, event: KeyboardEvent) => {
			if (!this.findReplaceEnabled) {
				return
			}
			event.preventDefault()
			this.openFindReplace(true)
			m.redraw()
		}
		registerShortcut(["Ctrl-h", "Ctrl-H", "Meta-h", "Meta-H"], replaceHandler)

		const headingShortcut = (type: BlockType) => (_self: SquireEditor, event: KeyboardEvent) => {
			event.preventDefault()
			this.setBlockType(type)
			m.redraw()
		}
		// Squire builds modifiers in order: Alt-, Ctrl-, Meta-, Shift-
		registerShortcut(["Alt-Ctrl-0", "Alt-Meta-0"], headingShortcut("div"))
		registerShortcut(["Alt-Ctrl-1", "Alt-Meta-1"], headingShortcut("h1"))
		registerShortcut(["Alt-Ctrl-2", "Alt-Meta-2"], headingShortcut("h2"))
		registerShortcut(["Alt-Ctrl-3", "Alt-Meta-3"], headingShortcut("h3"))

		// Suppress paste events when disabled/read-only, and clean Word/Docs/web HTML cruft on paste
		this.squire.addEventListener("willPaste", (e: TextPasteEvent) => {
			if (!this.isEditable()) {
				e.preventDefault()
				return
			}
			if (this.smartPasteEnabled && e.detail?.fragment) {
				cleanPastedFragment(e.detail.fragment)
			}
		})

		this.squire.addEventListener("input", (_: CustomEvent<void>) => {
			this.userHasPasted = false
			this.linkPopover.hide()
			if (!this.imagePopover.isInteracting()) {
				this.imagePopover.hide()
			}
			this.selectionToolbar.hide()
			if (!this.isApplyingEmojiShortcut) {
				this.updateEmojiAutocomplete()
				this.updateSlashCommandMenu()
			}
		})

		this.squire.addEventListener("pathChange", () => {
			this.getStylesAtPath()
			this.updateTablePopover()
			if (this.selectionToolbar.isVisible()) {
				this.selectionToolbar.refresh()
			}
			m.redraw() // allow richtexttoolbar to redraw elements
		})

		this.squire.addEventListener("undoStateChange", (e: UndoStateChangeEvent) => {
			this.styles.canUndo = e.detail.canUndo
			this.styles.canRedo = e.detail.canRedo
			m.redraw()
		})

		// the editor might have been disabled or set read-only before the dom element was created
		this.updateContentEditableAttribute()
		this.initialized.resolve()
	}

	setEnabled(enabled: boolean) {
		this.enabled = enabled
		this.updateContentEditableAttribute()
	}

	setReadOnly(readOnly: boolean) {
		this.readOnly = readOnly
		this.updateContentEditableAttribute()
	}

	isReadOnly(): boolean {
		return this.readOnly
	}

	isEnabled(): boolean {
		return this.enabled
	}

	setHTML(html: string) {
		if (!this.squire) {
			return
		}
		this.squire.setHTML(html)
		this.getStylesAtPath()
	}

	getHTML(): string {
		return this.squire ? this.squire.getHTML() : ""
	}

	modifyDocument(modificationFn: () => void): void {
		this.squire?.modifyDocument(modificationFn)
	}

	setStyle(state: boolean, style: Style) {
		if (!this.squire) {
			return
		}
		;(state ? this.styleActions[style][0] : this.styleActions[style][1])()
		this.getStylesAtPath()
	}

	hasStyle: (arg0: Style) => boolean = (style) => (this.squire ? this.styleActions[style][2]() : false)

	makeUnorderedList(): void {
		if (!this.squire) {
			return
		}
		this.squire.makeUnorderedList()
		this.getStylesAtPath()
	}

	makeOrderedList(): void {
		if (!this.squire) {
			return
		}
		this.squire.makeOrderedList()
		this.getStylesAtPath()
	}

	removeList(): void {
		if (!this.squire) {
			return
		}
		this.squire.removeList()
		this.getStylesAtPath()
	}

	toggleList(listing: Listing): void {
		if (!this.squire) {
			return
		}
		if (this.styles.listing === listing) {
			this.removeList()
		} else if (listing === "ul") {
			this.makeUnorderedList()
		} else {
			this.makeOrderedList()
		}
	}

	setTextAlignment(alignment: Alignment): void {
		if (!this.squire) {
			return
		}
		this.squire.setTextAlignment(alignment)
		this.getStylesAtPath()
	}

	setFontSize(size: string | null): void {
		if (!this.squire) {
			return
		}
		this.squire.setFontSize(size)
		this.getStylesAtPath()
	}

	setFontFace(fontFace: string | null): void {
		if (!this.squire) {
			return
		}
		this.squire.setFontFace(fontFace)
		this.getStylesAtPath()
	}

	private clearInlineStyleOnSelection(property: "color" | "background-color"): void {
		const range = this.getSelection()
		const root = this.domElement
		if (!range || !root) {
			return
		}
		// Walk ancestors of the selection start to clear inline styles whose Squire class was stripped on reload/sanitization
		let node: Node | null = range.startContainer
		while (node && node !== root) {
			if (node instanceof HTMLElement && node.nodeName === "SPAN") {
				node.style.removeProperty(property)
			}
			node = node.parentNode
		}
		if (!range.collapsed) {
			const container = range.commonAncestorContainer instanceof HTMLElement ? range.commonAncestorContainer : range.commonAncestorContainer.parentElement
			if (container && root.contains(container)) {
				for (const span of Array.from(container.querySelectorAll<HTMLElement>("span"))) {
					if (range.intersectsNode(span)) {
						span.style.removeProperty(property)
					}
				}
			}
		}
	}

	setTextColor(color: string | null): void {
		if (!this.squire) {
			return
		}
		this.squire.setTextColor(color)
		if (color == null) {
			this.clearInlineStyleOnSelection("color")
		}
		this.getStylesAtPath()
	}

	setHighlightColor(color: string | null): void {
		if (!this.squire) {
			return
		}
		this.squire.setHighlightColor(color)
		if (color == null) {
			this.clearInlineStyleOnSelection("background-color")
		}
		this.getStylesAtPath()
	}

	setTextDirection(direction: TextDirection | null): void {
		if (!this.squire) {
			return
		}
		this.squire.setTextDirection(direction)
		this.getStylesAtPath()
	}

	increaseIndent(): void {
		if (!this.squire) {
			return
		}
		if (this.styles.listing != null) {
			this.squire.increaseListLevel()
		} else {
			this.squire.increaseIndentationLevel()
		}
		this.getStylesAtPath()
	}

	decreaseIndent(): void {
		if (!this.squire) {
			return
		}
		if (this.styles.listing != null) {
			this.squire.decreaseListLevel()
		} else {
			this.squire.decreaseIndentationLevel()
		}
		this.getStylesAtPath()
	}

	toggleBlockquote(): void {
		if (!this.squire) {
			return
		}
		if (this.styles.inBlockquote) {
			this.squire.modifyBlocks((frag: DocumentFragment) => {
				for (const bq of Array.from(frag.querySelectorAll("blockquote"))) {
					const parent = bq.parentNode
					if (parent) {
						while (bq.firstChild) {
							parent.insertBefore(bq.firstChild, bq)
						}
						parent.removeChild(bq)
					}
				}
				return frag
			})
		} else {
			this.squire.modifyBlocks((frag: DocumentFragment) => {
				const blockquote = document.createElement("blockquote")
				blockquote.className = "tutanota_quote"
				blockquote.appendChild(frag)
				return blockquote
			})
		}
		this.squire.focus()
		this.getStylesAtPath()
	}

	toggleCodeBlock(): void {
		if (!this.squire) {
			return
		}
		if (this.styles.blockType === "pre") {
			this.squire.removeCode()
		} else {
			this.setBlockType("pre")
			return
		}
		this.getStylesAtPath()
	}

	setBlockType(blockType: BlockType): void {
		if (!this.squire) {
			return
		}
		if (this.styles.blockType === blockType) {
			return
		}

		// If currently in a <pre> code block and switching to another block type, unwrap <pre> first
		if (this.styles.blockType === "pre" && blockType !== "pre") {
			this.squire.removeCode()
		}

		if (blockType === "blockquote") {
			if (!this.styles.inBlockquote) {
				this.toggleBlockquote()
			}
			return
		}

		if (blockType === "pre") {
			this.squire.modifyBlocks((frag: DocumentFragment) => {
				const pre = document.createElement("pre")
				const blocks = Array.from(frag.children)
				if (blocks.length === 0) {
					pre.appendChild(frag)
				} else {
					for (let index = 0; index < blocks.length; index++) {
						const block = blocks[index]
						if (index > 0) {
							pre.appendChild(document.createTextNode("\n"))
						}
						while (block.firstChild) {
							pre.appendChild(block.firstChild)
						}
					}
				}
				if (!pre.firstChild) {
					pre.appendChild(document.createElement("br"))
				}
				return pre
			})
			this.squire.focus()
			this.getStylesAtPath()
			return
		}

		// Convert selected blocks to targetTag ("div" | "h1" | "h2" | "h3")
		const targetTag = blockType
		this.squire.modifyBlocks((frag: DocumentFragment) => {
			// Unwrap any outer blockquotes when converting back to normal/heading
			for (const bq of Array.from(frag.querySelectorAll("blockquote"))) {
				const parent = bq.parentNode
				if (parent) {
					while (bq.firstChild) {
						parent.insertBefore(bq.firstChild, bq)
					}
					parent.removeChild(bq)
				}
			}
			const children = Array.from(frag.children)
			for (const child of children) {
				if (/^(DIV|P|H[1-6])$/.test(child.nodeName)) {
					const replacement = document.createElement(targetTag)
					const dir = child.getAttribute("dir")
					replacement.setAttribute("dir", dir || "auto")
					if (child instanceof HTMLElement && child.style.textAlign) {
						replacement.style.textAlign = child.style.textAlign
					}
					while (child.firstChild) {
						replacement.appendChild(child.firstChild)
					}
					child.replaceWith(replacement)
				}
			}
			return frag
		})
		this.squire.focus()
		this.getStylesAtPath()
	}

	insertHorizontalRule(): void {
		if (!this.squire) {
			return
		}
		this.squire.insertHTML('<hr><div dir="auto"><br></div>')
		this.getStylesAtPath()
	}

	insertTable(rows: number, cols: number): void {
		if (!this.squire) {
			return
		}
		this.squire.insertHTML(createTableHtml(rows, cols))
		this.getStylesAtPath()
	}

	private getActiveTableCell(): HTMLTableCellElement | null {
		const range = this.getSelection()
		return findActiveTableCell(range?.startContainer ?? null, this.domElement)
	}

	private focusTableCell(cell: HTMLTableCellElement): void {
		if (!this.squire) {
			return
		}
		const range = document.createRange()
		range.setStart(cell, 0)
		range.collapse(true)
		this.squire.setSelection(range)
		this.squire.focus()
		this.getStylesAtPath()
	}

	addTableRow(position: "above" | "below", targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell) {
			return
		}
		this.squire.saveUndoState()
		const newRow = addTableRow(cell, position)
		this.notifyInput()
		const firstCell = newRow?.cells[0] ?? null
		if (firstCell) {
			this.focusTableCell(firstCell)
		} else {
			this.getStylesAtPath()
		}
	}

	deleteTableRow(targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell) {
			return
		}
		this.squire.saveUndoState()
		const nextCell = deleteTableRow(cell)
		this.notifyInput()
		if (nextCell) {
			this.focusTableCell(nextCell)
		} else {
			this.focus()
		}
	}

	addTableColumn(position: "before" | "after", targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell) {
			return
		}
		this.squire.saveUndoState()
		const newCell = addTableColumn(cell, position)
		this.notifyInput()
		if (newCell) {
			this.focusTableCell(newCell)
		} else {
			this.getStylesAtPath()
		}
	}

	deleteTableColumn(targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell) {
			return
		}
		this.squire.saveUndoState()
		const nextCell = deleteTableColumn(cell)
		this.notifyInput()
		if (nextCell) {
			this.focusTableCell(nextCell)
		} else {
			this.focus()
		}
	}

	canMergeTableCellRight(targetCell?: HTMLTableCellElement | null): boolean {
		const cell = targetCell ?? this.getActiveTableCell()
		return cell != null && canMergeCellRight(cell)
	}

	mergeTableCellRight(targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell || !canMergeCellRight(cell)) {
			return
		}
		this.squire.saveUndoState()
		const merged = mergeCellRight(cell)
		this.notifyInput()
		if (merged) {
			this.focusTableCell(merged)
		} else {
			this.getStylesAtPath()
		}
	}

	canMergeTableCellDown(targetCell?: HTMLTableCellElement | null): boolean {
		const cell = targetCell ?? this.getActiveTableCell()
		return cell != null && canMergeCellDown(cell)
	}

	mergeTableCellDown(targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell || !canMergeCellDown(cell)) {
			return
		}
		this.squire.saveUndoState()
		const merged = mergeCellDown(cell)
		this.notifyInput()
		if (merged) {
			this.focusTableCell(merged)
		} else {
			this.getStylesAtPath()
		}
	}

	canSplitTableCell(targetCell?: HTMLTableCellElement | null): boolean {
		const cell = targetCell ?? this.getActiveTableCell()
		return cell != null && canSplitCell(cell)
	}

	splitTableCell(targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell || !canSplitCell(cell)) {
			return
		}
		this.squire.saveUndoState()
		const origin = splitCell(cell)
		this.notifyInput()
		if (origin) {
			this.focusTableCell(origin)
		} else {
			this.getStylesAtPath()
		}
	}

	isTableHeaderRow(targetCell?: HTMLTableCellElement | null): boolean {
		const cell = targetCell ?? this.getActiveTableCell()
		return cell != null && isTableHeaderRow(cell)
	}

	toggleTableHeaderRow(targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell) {
			return
		}
		this.squire.saveUndoState()
		const nextCell = toggleTableHeaderRow(cell)
		this.notifyInput()
		if (nextCell) {
			this.focusTableCell(nextCell)
		}
		this.updateTablePopover()
	}

	setTableCellBackground(color: string | null, targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell) {
			return
		}
		this.squire.saveUndoState()
		setTableCellBackground(cell, color)
		this.notifyInput()
		this.updateTablePopover()
	}

	deleteTable(targetCell?: HTMLTableCellElement | null): void {
		const cell = targetCell ?? this.getActiveTableCell()
		if (!this.squire || !cell) {
			return
		}
		this.squire.saveUndoState()
		deleteTable(cell)
		this.tablePopover.hide()
		this.notifyInput()
		this.focus()
	}

	private tryHandleTableTab(event: KeyboardEvent, range: Range, direction: "next" | "previous"): boolean {
		const cell = findActiveTableCell(range.startContainer, this.domElement)
		if (!cell || !this.squire) {
			return false
		}
		event.preventDefault()
		event.stopPropagation()
		const adjacent = getAdjacentTableCell(cell, direction)
		if (adjacent) {
			this.focusTableCell(adjacent)
			return true
		}
		if (direction === "next") {
			this.squire.saveUndoState()
			const newRow = addTableRow(cell, "below")
			if (newRow?.cells[0]) {
				this.focusTableCell(newRow.cells[0])
			}
		}
		return true
	}

	private findEnclosingBlock(node: Node | null): HTMLElement | null {
		const root = this.domElement
		if (!root) {
			return null
		}
		let current: Node | null = node
		while (current && current !== root) {
			if (current instanceof HTMLElement && /^(DIV|P|LI|H[1-6]|PRE|BLOCKQUOTE)$/.test(current.nodeName)) {
				return current
			}
			current = current.parentNode
		}
		return null
	}

	private isInsideCodeContext(node: Node | null): boolean {
		const root = this.domElement
		let current: Node | null = node
		while (current && current !== root) {
			if (current instanceof HTMLElement && (current.nodeName === "PRE" || current.nodeName === "CODE")) {
				return true
			}
			current = current.parentNode
		}
		return false
	}

	private isCursorAtEndOfBlock(range: Range, block: HTMLElement): boolean {
		const afterRange = document.createRange()
		afterRange.selectNodeContents(block)
		afterRange.setStart(range.endContainer, range.endOffset)
		const trailing = afterRange.toString().replace(/\u200B/g, "")
		return trailing === ""
	}

	private applyBlockMarkdownMatch(block: HTMLElement, match: BlockMarkdownMatch): void {
		if (!this.squire) {
			return
		}
		this.squire.saveUndoState()
		// Clear the trigger prefix from the block while keeping a focusable cursor point
		while (block.firstChild) {
			block.removeChild(block.firstChild)
		}
		const br = document.createElement("br")
		block.appendChild(br)
		const collapsed = document.createRange()
		collapsed.setStart(block, 0)
		collapsed.collapse(true)
		this.squire.setSelection(collapsed)

		switch (match.kind) {
			case "heading":
				this.setBlockType(`h${match.level}` as BlockType)
				break
			case "ul":
				this.makeUnorderedList()
				break
			case "ol":
				this.makeOrderedList()
				break
			case "blockquote":
				this.toggleBlockquote()
				break
			case "codeblock":
				this.setBlockType("pre")
				break
			case "hr":
				this.insertHorizontalRule()
				break
		}
	}

	private tryHandleMarkdownSpace(event: KeyboardEvent, range: Range): boolean {
		if (!this.squire || !range.collapsed || this.isInsideCodeContext(range.startContainer)) {
			return false
		}

		// 1. Check block-level Markdown trigger at the start of the block
		const block = this.findEnclosingBlock(range.startContainer)
		if (block && block.nodeName !== "PRE" && this.isCursorAtEndOfBlock(range, block)) {
			const blockMatch = matchBlockMarkdownRule(block.textContent ?? "", "space")
			if (blockMatch) {
				event.preventDefault()
				this.applyBlockMarkdownMatch(block, blockMatch)
				return true
			}
		}

		// 2. Check inline Markdown link `[label](url)` right before the cursor in a Text node
		if (range.startContainer instanceof Text) {
			const textNode = range.startContainer
			const textBeforeCursor = textNode.data.slice(0, range.startOffset)
			const linkMatch = matchInlineMarkdownLink(textBeforeCursor)
			if (linkMatch) {
				const normalizedUrl = normalizeLinkUrl(linkMatch.rawUrl, this.areRelativeLinksAllowed)
				const parent = textNode.parentNode
				if (normalizedUrl && parent && !this.getActiveLink()) {
					event.preventDefault()
					this.squire.saveUndoState(range)
					const beforeText = textNode.data.slice(0, linkMatch.matchStart)
					const afterText = textNode.data.slice(linkMatch.matchEnd)

					const anchorEl = document.createElement("a")
					anchorEl.setAttribute("href", normalizedUrl)
					anchorEl.textContent = linkMatch.label
					const trailingSpaceNode = document.createTextNode(" " + afterText)

					if (beforeText) {
						textNode.data = beforeText
						parent.insertBefore(anchorEl, textNode.nextSibling)
						parent.insertBefore(trailingSpaceNode, anchorEl.nextSibling)
					} else {
						parent.insertBefore(anchorEl, textNode)
						parent.insertBefore(trailingSpaceNode, textNode)
						parent.removeChild(textNode)
					}

					const newRange = document.createRange()
					newRange.setStart(trailingSpaceNode, 1)
					newRange.collapse(true)
					this.squire.setSelection(newRange)
					this.notifyInput()
					this.getStylesAtPath()
					return true
				}
			}

			// 3. Check inline Markdown formatting trigger right before the cursor in a Text node
			const inlineMatch = matchInlineMarkdownRule(textBeforeCursor)
			if (inlineMatch) {
				event.preventDefault()
				this.squire.saveUndoState(range)
				const beforeText = textNode.data.slice(0, inlineMatch.matchStart)
				const afterText = textNode.data.slice(inlineMatch.matchEnd)
				const parent = textNode.parentNode
				if (!parent) {
					return false
				}

				const formattedEl = document.createElement(inlineMatch.tag.toLowerCase())
				formattedEl.textContent = inlineMatch.content
				const trailingSpaceNode = document.createTextNode(" " + afterText)

				if (beforeText) {
					textNode.data = beforeText
					parent.insertBefore(formattedEl, textNode.nextSibling)
					parent.insertBefore(trailingSpaceNode, formattedEl.nextSibling)
				} else {
					parent.insertBefore(formattedEl, textNode)
					parent.insertBefore(trailingSpaceNode, textNode)
					parent.removeChild(textNode)
				}

				const newRange = document.createRange()
				newRange.setStart(trailingSpaceNode, 1)
				newRange.collapse(true)
				this.squire.setSelection(newRange)
				this.notifyInput()
				this.getStylesAtPath()
				return true
			}
		}

		return false
	}

	private tryHandleMarkdownEnter(event: KeyboardEvent, range: Range): boolean {
		if (!this.squire || !range.collapsed || this.isInsideCodeContext(range.startContainer)) {
			return false
		}
		const block = this.findEnclosingBlock(range.startContainer)
		if (!block || block.nodeName === "PRE" || !this.isCursorAtEndOfBlock(range, block)) {
			return false
		}
		const match = matchBlockMarkdownRule(block.textContent ?? "", "enter")
		if (!match) {
			return false
		}
		event.preventDefault()
		this.applyBlockMarkdownMatch(block, match)
		return true
	}

	private tryExitEmptyBlockOnEnter(event: KeyboardEvent, range: Range): boolean {
		if (!this.squire || !range.collapsed || this.isInsideCodeContext(range.startContainer)) {
			return false
		}
		const block = this.findEnclosingBlock(range.startContainer)
		if (!block) {
			return false
		}
		const text = (block.textContent ?? "").replace(/\u200B/g, "").trim()
		if (text !== "") {
			return false
		}
		if (block.nodeName === "H1" || block.nodeName === "H2" || block.nodeName === "H3") {
			event.preventDefault()
			this.setBlockType("div")
			return true
		}
		if (block.nodeName === "BLOCKQUOTE" || block.closest("blockquote") != null) {
			// Only exit blockquote when cursor is in an empty line directly inside the blockquote
			const bq = block.nodeName === "BLOCKQUOTE" ? block : block.parentElement
			if (bq && bq.nodeName === "BLOCKQUOTE" && this.domElement?.contains(bq)) {
				event.preventDefault()
				this.squire.decreaseQuoteLevel()
				this.getStylesAtPath()
				return true
			}
		}
		return false
	}

	private hideEmojiAutocomplete(): void {
		this.activeEmojiMatch = null
		this.emojiAutocomplete.hide()
	}

	private hideSlashCommandMenu(): void {
		this.activeSlashBlock = null
		this.slashCommandMenu.hide()
	}

	private updateSlashCommandMenu(): void {
		if (!this.squire || !this.isEditable() || !this.createsLists || !this.markdownShortcutsEnabled) {
			this.hideSlashCommandMenu()
			return
		}
		const range = this.getSelection()
		if (!range || !range.collapsed || this.isInsideCodeContext(range.startContainer)) {
			this.hideSlashCommandMenu()
			return
		}
		const block = this.findEnclosingBlock(range.startContainer)
		if (!block || (block.nodeName !== "DIV" && block.nodeName !== "P") || !this.isCursorAtEndOfBlock(range, block)) {
			this.hideSlashCommandMenu()
			return
		}
		const match = matchSlashCommandTrigger(block.textContent ?? "")
		if (!match) {
			this.hideSlashCommandMenu()
			return
		}
		const items = filterSlashCommands(match.query)
		if (items.length === 0) {
			this.hideSlashCommandMenu()
			return
		}
		const anchorRect = this.getCaretAnchorRect(range)
		if (!anchorRect) {
			this.hideSlashCommandMenu()
			return
		}
		this.activeSlashBlock = block
		this.slashCommandMenu.show(items, anchorRect)
	}

	private executeSlashCommand(block: HTMLElement, command: SlashCommandItem): void {
		if (!this.squire || !block.isConnected || !this.domElement?.contains(block)) {
			return
		}
		this.squire.saveUndoState()
		while (block.firstChild) {
			block.removeChild(block.firstChild)
		}
		block.appendChild(document.createElement("br"))
		const collapsed = document.createRange()
		collapsed.setStart(block, 0)
		collapsed.collapse(true)
		this.squire.setSelection(collapsed)

		this.isApplyingEmojiShortcut = true
		try {
			switch (command.id) {
				case "h1":
				case "h2":
				case "h3":
					this.setBlockType(command.id)
					break
				case "ul":
					this.makeUnorderedList()
					break
				case "ol":
					this.makeOrderedList()
					break
				case "blockquote":
					this.toggleBlockquote()
					break
				case "codeblock":
					this.setBlockType("pre")
					break
				case "hr":
					this.insertHorizontalRule()
					break
				case "table":
					this.insertTable(3, 3)
					break
			}
			this.notifyInput()
		} finally {
			this.isApplyingEmojiShortcut = false
		}
		this.getStylesAtPath()
		this.focus()
	}

	private updateSelectionToolbar(): void {
		if (
			!this.squire ||
			!this.isEditable() ||
			!this.domElement ||
			this.imagePopover.isVisible() ||
			this.linkPopover.isVisible() ||
			this.emojiAutocomplete.isVisible() ||
			this.slashCommandMenu.isVisible()
		) {
			this.selectionToolbar.hide()
			return
		}
		const range = this.getSelection()
		if (!range || range.collapsed || !this.domElement.contains(range.commonAncestorContainer)) {
			this.selectionToolbar.hide()
			return
		}
		const selectedText = this.getSelectedText().trim()
		if (!selectedText) {
			this.selectionToolbar.hide()
			return
		}
		this.getStylesAtPath()
		const rect = range.getBoundingClientRect?.()
		const effectiveRect = rect && (rect.width > 0 || rect.height > 0 || rect.top > 0 || rect.left > 0) ? rect : this.domElement.getBoundingClientRect()
		this.selectionToolbar.show(effectiveRect)
	}

	private updateTablePopover(preferredCell?: HTMLTableCellElement | null): void {
		if (
			!this.squire ||
			!this.isEditable() ||
			!this.domElement ||
			this.imagePopover.isVisible() ||
			this.linkPopover.isVisible() ||
			this.emojiAutocomplete.isVisible() ||
			this.slashCommandMenu.isVisible()
		) {
			this.tablePopover.hide()
			return
		}
		const cell = preferredCell ?? this.getActiveTableCell()
		if (cell && this.domElement.contains(cell)) {
			this.tablePopover.show(cell)
		} else {
			this.tablePopover.hide()
		}
	}

	private getCaretAnchorRect(range: Range): PosRect | null {
		const isNonZeroRect = (r: { top: number; bottom: number; left: number; right: number; width: number; height: number } | null | undefined) =>
			r != null && (r.top !== 0 || r.left !== 0 || r.width !== 0 || r.height !== 0)

		const rangeRect = range.getBoundingClientRect?.()
		if (isNonZeroRect(rangeRect)) {
			return {
				top: rangeRect.top,
				bottom: rangeRect.bottom,
				left: rangeRect.left,
				right: rangeRect.right,
				width: rangeRect.width,
				height: rangeRect.height,
			}
		}

		try {
			const cursorRect = this.squire?.getCursorPosition()
			if (isNonZeroRect(cursorRect)) {
				return {
					top: cursorRect!.top,
					bottom: cursorRect!.bottom,
					left: cursorRect!.left,
					right: cursorRect!.right,
					width: cursorRect!.width,
					height: cursorRect!.height,
				}
			}
		} catch {
			// Fall back to editor root rect below
		}

		if (this.domElement) {
			const rootRect = this.domElement.getBoundingClientRect()
			return {
				top: rootRect.top,
				bottom: rootRect.top + HTML_EDITOR_LINE_HEIGHT,
				left: rootRect.left,
				right: rootRect.left,
				width: 0,
				height: HTML_EDITOR_LINE_HEIGHT,
			}
		}
		return null
	}

	private updateEmojiAutocomplete(): void {
		if (!this.squire || !this.isEditable() || !this.markdownShortcutsEnabled) {
			this.hideEmojiAutocomplete()
			return
		}
		const range = this.getSelection()
		if (!range || !range.collapsed || !(range.startContainer instanceof Text) || this.isInsideCodeContext(range.startContainer)) {
			this.hideEmojiAutocomplete()
			return
		}

		const textNode = range.startContainer
		const textBeforeCursor = textNode.data.slice(0, range.startOffset)
		const match = matchEmojiShortcodeTrigger(textBeforeCursor)
		if (!match) {
			this.hideEmojiAutocomplete()
			return
		}

		if (match.kind === "complete") {
			const entry = findEmojiByShortcode(match.query)
			this.hideEmojiAutocomplete()
			if (entry) {
				this.applyEmojiShortcodeReplacement(textNode, match.matchStart, match.matchEnd, entry)
				m.redraw()
			}
			return
		}

		const candidates = searchEmojiShortcodes(match.query, 8)
		if (candidates.length === 0) {
			this.hideEmojiAutocomplete()
			return
		}

		const anchorRect = this.getCaretAnchorRect(range)
		if (!anchorRect) {
			this.hideEmojiAutocomplete()
			return
		}
		this.activeEmojiMatch = { textNode, matchStart: match.matchStart, matchEnd: match.matchEnd }
		this.emojiAutocomplete.show(candidates, anchorRect)
	}

	private applyEmojiShortcodeReplacement(textNode: Text, matchStart: number, matchEnd: number, entry: EmojiEntry): void {
		if (!this.squire || !textNode.isConnected || !this.domElement?.contains(textNode)) {
			return
		}
		if (matchStart < 0 || matchEnd < matchStart || matchEnd > textNode.data.length) {
			return
		}
		this.squire.saveUndoState()
		const emojiChar = renderEmojiChar(entry)
		const before = textNode.data.slice(0, matchStart)
		const after = textNode.data.slice(matchEnd)
		textNode.data = before + emojiChar + after

		const caretOffset = before.length + emojiChar.length
		const newRange = document.createRange()
		newRange.setStart(textNode, caretOffset)
		newRange.collapse(true)
		this.squire.setSelection(newRange)

		recordRecentEmoji(emojiChar)
		this.isApplyingEmojiShortcut = true
		try {
			this.notifyInput()
		} finally {
			this.isApplyingEmojiShortcut = false
		}
		this.getStylesAtPath()
		this.squire.focus()
	}

	getFontInfo(): FontInfo {
		if (!this.squire) {
			return {}
		}
		const info: FontInfo = { ...((this.squire.getFontInfo() as FontInfo | null) ?? {}) }
		// Squire's getFontInfo() returns an empty object for non-collapsed selections whose
		// commonAncestorContainer is an Element (e.g. right after setFontSize wraps a text node in <span>).
		// Fall back to walking ancestors from the start of the selection up to the editor root.
		if (!info.color || !info.backgroundColor || !info.fontFamily || !info.fontSize) {
			const range = this.getSelection()
			const root = this.domElement
			if (range && root) {
				let node: Node | null = range.startContainer
				if (node instanceof Element && range.startOffset < node.childNodes.length) {
					const child = node.childNodes[range.startOffset]
					if (child) {
						node = child
					}
				}
				while (node && node !== root) {
					if (node instanceof HTMLElement) {
						if (!info.color && node.style.color) {
							info.color = node.style.color
						}
						if (!info.backgroundColor && node.style.backgroundColor) {
							info.backgroundColor = node.style.backgroundColor
						}
						if (!info.fontFamily && node.style.fontFamily) {
							info.fontFamily = node.style.fontFamily
						}
						if (!info.fontSize && node.style.fontSize) {
							info.fontSize = node.style.fontSize
						}
					}
					node = node.parentNode
				}
			}
		}
		return info
	}

	removeAllFormatting(): void {
		if (!this.squire) {
			return
		}
		this.squire.removeAllFormatting()
		this.getStylesAtPath()
	}

	undo(): void {
		this.squire?.undo()
	}

	redo(): void {
		this.squire?.redo()
	}

	canUndo(): boolean {
		return this.styles.canUndo
	}

	canRedo(): boolean {
		return this.styles.canRedo
	}

	getStylesAtPath: () => void = () => {
		if (!this.squire) {
			return
		}

		const path = this.squire.getPath()
		const pathSegments: string[] = path.split(">")

		// lists
		this.styles.listing = this.detectListing(pathSegments)

		// block type & blockquote & table & direction
		const blockInfo = this.detectBlockInfo(pathSegments)
		this.styles.blockType = blockInfo.blockType
		this.styles.inBlockquote = blockInfo.inBlockquote
		this.styles.inTable = this.getActiveTableCell() != null || pathSegments.includes("TD") || pathSegments.includes("TH")
		this.styles.direction = blockInfo.direction

		// links
		this.styles.a = pathSegments.includes("A") || this.squire.hasFormat("a") || this.getActiveLink() != null

		// alignment (checks inline style.textAlign on DOM ancestors first since HtmlSanitizer strips .align-* classes)
		this.styles.alignment = this.detectAlignment(pathSegments)

		// font info
		const fontInfo = this.getFontInfo()
		this.styles.c =
			this.squire.hasFormat("code") ||
			this.squire.hasFormat("pre") ||
			pathSegments.some((f) => f.includes("monospace")) ||
			(fontInfo.fontFamily?.toLowerCase().includes("monospace") ?? false)
		const parsedFontSize = fontInfo.fontSize ? parseInt(fontInfo.fontSize, 10) : NaN
		this.styles.fontSize = Number.isFinite(parsedFontSize) && parsedFontSize > 0 ? parsedFontSize : null
		this.styles.fontFamily = fontInfo.fontFamily ?? null
		this.styles.textColor = fontInfo.color ?? null
		this.styles.highlightColor = fontInfo.backgroundColor ?? null

		// decorations
		this.styles.b = this.squire.hasFormat("b")
		this.styles.u = this.squire.hasFormat("u")
		this.styles.i = this.squire.hasFormat("i")
		this.styles.s = this.squire.hasFormat("s") || this.squire.hasFormat("strike") || this.squire.hasFormat("del")
		this.styles.sub = this.squire.hasFormat("sub")
		this.styles.sup = this.squire.hasFormat("sup")
	}

	private detectBlockInfo(pathSegments: string[]): {
		blockType: BlockType
		inBlockquote: boolean
		direction: TextDirection | null
	} {
		let blockType: BlockType = "div"
		let inBlockquote = false
		let direction: TextDirection | null = null

		const range = this.getSelection()
		const root = this.domElement
		if (range && root) {
			let node: Node | null = range.startContainer
			while (node && node !== root) {
				if (node instanceof HTMLElement) {
					const tag = node.nodeName
					if (tag === "BLOCKQUOTE") {
						inBlockquote = true
						if (blockType === "div") {
							blockType = "blockquote"
						}
					} else if (tag === "PRE") {
						blockType = "pre"
					} else if ((tag === "H1" || tag === "H2" || tag === "H3") && blockType === "div") {
						blockType = tag.toLowerCase() as BlockType
					}
					if (direction == null) {
						const dir = node.getAttribute("dir")
						if (dir === "ltr" || dir === "rtl") {
							direction = dir
						}
					}
				}
				node = node.parentNode
			}
		}

		if (blockType === "div") {
			for (let i = pathSegments.length - 1; i >= 0; i--) {
				const seg = pathSegments[i]
				if (seg.startsWith("PRE")) {
					blockType = "pre"
					break
				}
				if (seg.startsWith("H1")) {
					blockType = "h1"
					break
				}
				if (seg.startsWith("H2")) {
					blockType = "h2"
					break
				}
				if (seg.startsWith("H3")) {
					blockType = "h3"
					break
				}
				if (seg.startsWith("BLOCKQUOTE")) {
					inBlockquote = true
					blockType = "blockquote"
					break
				}
			}
		}

		return { blockType, inBlockquote, direction }
	}

	private detectListing(pathSegments: string[]): Listing | null {
		const ulIndex = pathSegments.lastIndexOf("UL")
		const olIndex = pathSegments.lastIndexOf("OL")

		if (ulIndex > -1 || olIndex > -1) {
			return olIndex > ulIndex ? "ol" : "ul"
		}

		// When a selection spans multiple nodes, Squire's getPath() returns "(selection)".
		// Walk up from the selection start container to find the closest list ancestor.
		const range = this.getSelection()
		const root = this.domElement
		if (range && root) {
			let node: Node | null = range.startContainer
			while (node && node !== root) {
				if (node.nodeName === "UL") {
					return "ul"
				}
				if (node.nodeName === "OL") {
					return "ol"
				}
				node = node.parentNode
			}
		}

		return null
	}

	private detectAlignment(pathSegments: string[]): Alignment {
		const range = this.getSelection()
		const root = this.domElement
		if (range && root) {
			let node: Node | null = range.startContainer
			while (node && node !== root) {
				if (node instanceof HTMLElement) {
					const styleAlign = parseAlignment(node.style.textAlign)
					if (styleAlign) {
						return styleAlign
					}
					for (const cls of Array.from(node.classList)) {
						if (cls.startsWith("align-")) {
							const classAlign = parseAlignment(cls.slice("align-".length))
							if (classAlign) {
								return classAlign
							}
						}
					}
				}
				node = node.parentNode
			}
		}

		const pathAlignment = pathSegments
			.map((f) => {
				const alignClassLocation = f.indexOf(ALIGN_CLASS_SELECTOR_PREFIX)
				if (alignClassLocation >= 0) {
					return first(f.substring(alignClassLocation + ALIGN_CLASS_SELECTOR_PREFIX.length).split(/[^a-z]/))
				} else {
					return null
				}
			})
			.find(isNotNull)

		return parseAlignment(pathAlignment) ?? "left"
	}

	/**
	 * Returns the enclosing `<a>` element at the current cursor/selection, or null if not inside a link.
	 */
	getActiveLink(): HTMLAnchorElement | null {
		const range = this.getSelection()
		const root = this.domElement
		if (!range || !root) {
			return null
		}
		let node: Node | null = range.startContainer
		while (node && node !== root) {
			if (node instanceof HTMLAnchorElement) {
				return node
			}
			node = node.parentNode
		}
		return null
	}

	/**
	 * Creates or updates a hyperlink at the current selection (or on `existingAnchor` when editing).
	 */
	applyLink(rawUrl: string, displayText?: string, existingAnchor?: HTMLAnchorElement | null): void {
		if (!this.squire) {
			return
		}
		const url = normalizeLinkUrl(rawUrl, this.areRelativeLinksAllowed)
		if (!url) {
			return
		}

		if (existingAnchor && this.domElement?.contains(existingAnchor)) {
			this.squire.saveUndoState()
			existingAnchor.setAttribute("href", url)
			if (displayText != null && displayText.trim() !== "") {
				existingAnchor.textContent = displayText.trim()
			}
			const range = document.createRange()
			range.selectNodeContents(existingAnchor)
			range.collapse(false)
			this.squire.setSelection(range)
			this.notifyInput()
			this.squire.focus()
			this.getStylesAtPath()
			return
		}

		const trimmedText = displayText?.trim() ?? ""
		const selectedText = this.getSelectedText()
		if (trimmedText && trimmedText !== selectedText) {
			const linkEl = document.createElement("a")
			linkEl.setAttribute("href", url)
			linkEl.textContent = trimmedText
			this.squire.insertHTML(linkEl.outerHTML)
		} else {
			this.squire.makeLink(url)
		}
		this.getStylesAtPath()
	}

	removeLink(existingAnchor?: HTMLAnchorElement | null): void {
		if (!this.squire) {
			return
		}
		this.linkPopover.hide()
		if (existingAnchor && this.domElement?.contains(existingAnchor)) {
			const range = document.createRange()
			range.selectNodeContents(existingAnchor)
			this.squire.setSelection(range)
		}
		this.squire.removeLink()
		this.getStylesAtPath()
	}

	/**
	 * Opens the link editor dialog to insert a new link or edit an existing one.
	 */
	makeLink(existingAnchor?: HTMLAnchorElement | null) {
		if (!this.squire) {
			return
		}
		this.linkPopover.hide()
		const targetAnchor = existingAnchor ?? this.getActiveLink()
		const savedRange = this.getSelection()?.cloneRange() ?? null
		const initialUrl = targetAnchor?.getAttribute("href") ?? ""
		const initialText = targetAnchor ? (targetAnchor.textContent ?? "") : this.getSelectedText()

		showLinkEditorDialog({
			initialUrl,
			initialText,
			allowRelativeLinks: this.areRelativeLinksAllowed,
			isEditing: targetAnchor != null,
			onSubmit: ({ url, text }) => {
				if (!this.squire) {
					return
				}
				if (!targetAnchor && savedRange) {
					this.squire.setSelection(savedRange)
				}
				this.applyLink(url, text, targetAnchor)
				m.redraw()
			},
			onRemove: targetAnchor
				? () => {
						this.removeLink(targetAnchor)
						m.redraw()
					}
				: undefined,
			onCancel: () => {
				if (savedRange && this.squire) {
					this.squire.setSelection(savedRange)
					this.squire.focus()
				}
			},
		})
	}

	insertImage(srcAttr: string, attrs?: Record<string, string>): HTMLElement {
		return this.squire!.insertImage(srcAttr, attrs ?? {})
	}

	/**
	 * Inserts the given html content at the current cursor position.
	 */
	insertHTML(html: string) {
		this.squire?.insertHTML(html)
	}

	getDOM(): HTMLElement {
		return this.squire!.getRoot()
	}

	getCursorPosition(): ClientRect {
		return this.squire!.getCursorPosition()
	}

	focus(): void {
		if (!this.squire) {
			return
		}
		this.squire.focus()
		this.getStylesAtPath()
	}

	isAttached(): boolean {
		return this.squire != null
	}

	getSelectedText(): string {
		return this.squire ? this.squire.getSelectedText() : ""
	}

	addEventListener(type: string, handler: (...args: Array<any>) => void) {
		this.squire?.addEventListener(type, handler)
	}

	removeEventListener(type: string, handler: (...args: Array<any>) => void) {
		this.squire?.removeEventListener(type, handler)
	}

	getSelection(): Range | null {
		return this.squire ? this.squire.getSelection() : null
	}

	setSelection(range: Range) {
		this.squire?.setSelection(range)
	}

	/**
	 * Convenience function for this.isEnabled() && !this.isReadOnly()
	 */
	isEditable(): boolean {
		return this.isEnabled() && !this.isReadOnly()
	}

	private updateContentEditableAttribute() {
		if (this.domElement) {
			this.domElement.setAttribute("contenteditable", String(this.isEditable()))
		}
	}
}
