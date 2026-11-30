import m from "mithril"
import { DropdownButtonAttrs, showDropdownAtPosition } from "../base/Dropdown.js"
import { Icons } from "../base/icons/Icons"
import { lang } from "../utils/LanguageViewModel"
import { isSafeOpenableUrl } from "./LinkUtils.js"
import { applyImageAlignment, applyImageSize, getImageAlignment, getImageLink, getImageSizePreset, ImageAlignment, ImageSizePreset } from "./ImagePopover.js"
import { canMergeCellDown, canMergeCellRight, canSplitCell, findActiveTableCell, isTableHeaderRow } from "./TableUtils.js"
import type { Editor } from "./Editor.js"

export interface EditorSpellcheckResult {
	misspelledWord: string
	suggestions: ReadonlyArray<string>
	onAddToDictionary?: (word: string) => void
}

export type EditorSpellcheckProvider = (selectedText: string) => EditorSpellcheckResult | null

let spellcheckProvider: EditorSpellcheckProvider | null = null

export function setEditorSpellcheckProvider(provider: EditorSpellcheckProvider | null): void {
	spellcheckProvider = provider
}

export interface EditorContextInfo {
	anchor: HTMLAnchorElement | null
	image: HTMLImageElement | null
	tableCell: HTMLTableCellElement | null
	hasSelection: boolean
	selectedText: string
	savedRange: Range | null
	spellcheck: EditorSpellcheckResult | null
}

function runRestoringSelection(editor: Editor, savedRange: Range | null, action: () => void): void {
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

export function detectEditorContext(editor: Editor, target: EventTarget | null): EditorContextInfo {
	const root = editor.domElement
	const el = target instanceof HTMLElement ? target : target instanceof Node ? target.parentElement : null
	const image = el instanceof HTMLImageElement && root?.contains(el) ? el : null
	const anchorCandidate = el?.closest("a") as HTMLAnchorElement | null
	const anchor = anchorCandidate && root?.contains(anchorCandidate) ? anchorCandidate : null
	const tableCell = findActiveTableCell(target instanceof Node ? target : null, root)
	const currentRange = editor.getSelection()
	const savedRange = currentRange && root?.contains(currentRange.commonAncestorContainer) ? currentRange.cloneRange() : null
	const selectedText = savedRange && !savedRange.collapsed ? editor.getSelectedText() : ""
	const hasSelection = selectedText.length > 0
	const trimmedSelection = selectedText.trim()
	const spellcheck = hasSelection && spellcheckProvider && trimmedSelection.length > 0 ? spellcheckProvider(trimmedSelection) : null

	return {
		anchor,
		image,
		tableCell,
		hasSelection,
		selectedText,
		savedRange,
		spellcheck,
	}
}

/**
 * Builds context-aware right-click dropdown items for the given editor target and selection.
 */
export function buildEditorContextMenuItems(editor: Editor, ctx: EditorContextInfo): DropdownButtonAttrs[] {
	const items: DropdownButtonAttrs[] = []

	// 0. Spellcheck suggestions at the very top when text is selected
	if (ctx.hasSelection && ctx.spellcheck && !ctx.image) {
		const { misspelledWord, suggestions, onAddToDictionary } = ctx.spellcheck
		for (const suggestion of suggestions) {
			items.push({
				label: lang.makeTranslation(`spellcheck_${suggestion}`, suggestion),
				click: () =>
					runRestoringSelection(editor, ctx.savedRange, () => {
						editor.insertPlainText(suggestion)
					}),
			})
		}
		if (misspelledWord && onAddToDictionary) {
			items.push({
				label: lang.makeTranslation("addToDict_action", lang.get("addToDict_action", { "{word}": misspelledWord })),
				click: () => onAddToDictionary(misspelledWord),
			})
		}
	}

	// 1. Image context
	if (ctx.image) {
		const img = ctx.image
		const currentSize = getImageSizePreset(img)
		const currentAlign = getImageAlignment(img)
		const sizes: Array<{ preset: ImageSizePreset; label: string }> = [
			{ preset: "small", label: "25%" },
			{ preset: "medium", label: "50%" },
			{ preset: "large", label: "75%" },
			{ preset: "original", label: "100%" },
		]
		for (const { preset, label } of sizes) {
			items.push({
				label: lang.makeTranslation(`img_size_${preset}`, lang.get("editorImageSizePreset_label", { "{size}": label })),
				selected: currentSize === preset,
				click: () => {
					editor.saveUndoState()
					applyImageSize(img, preset)
					editor.notifyInput()
					m.redraw()
				},
			})
		}

		const alignments: Array<{ align: ImageAlignment; label: "formatTextLeft_msg" | "formatTextCenter_msg" | "formatTextRight_msg"; icon: Icons }> = [
			{ align: "left", label: "formatTextLeft_msg", icon: Icons.TextAlignLeft },
			{ align: "center", label: "formatTextCenter_msg", icon: Icons.TextAlignCenter },
			{ align: "right", label: "formatTextRight_msg", icon: Icons.TextAlignRight },
		]
		for (const { align, label, icon } of alignments) {
			items.push({
				label,
				icon,
				selected: currentAlign === align,
				click: () => {
					editor.saveUndoState()
					applyImageAlignment(img, align)
					editor.notifyInput()
					m.redraw()
				},
			})
		}

		items.push(
			{
				label: getImageLink(img) ? "editorImageEditLink_action" : "editorImageLink_action",
				icon: Icons.Chainlink,
				click: () => editor.editImageLink(img),
			},
			{
				label: "editorImageCaption_action",
				icon: Icons.TextHeight,
				click: () => editor.editImageCaption(img),
			},
			{
				label: "editorImageAltShort_action",
				icon: Icons.PenOutline,
				click: () => editor.editImageAltText(img),
			},
			{
				label: "remove_action",
				icon: Icons.TrashOutline,
				click: () => editor.removeImage(img),
			},
		)
		return items
	}

	// 2. Link context
	if (ctx.anchor) {
		const anchor = ctx.anchor
		const href = anchor.getAttribute("href") ?? ""
		if (isSafeOpenableUrl(href)) {
			items.push({
				label: "open_action",
				icon: Icons.OpenOutline,
				click: () => {
					window.open(href, "_blank", "noopener,noreferrer")
				},
			})
		}
		items.push(
			{
				label: "edit_action",
				icon: Icons.PenOutline,
				click: () => editor.makeLink(anchor),
			},
			{
				label: "editorCopyLink_action",
				icon: Icons.CopyOutline,
				click: () => {
					if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
						void navigator.clipboard.writeText(href).catch(() => {})
					}
				},
			},
			{
				label: "breakLink_action",
				icon: Icons.TrashOutline,
				click: () => {
					editor.removeLink(anchor)
					m.redraw()
				},
			},
		)
	}

	// 3. Table cell context
	if (ctx.tableCell) {
		const cell = ctx.tableCell
		items.push(
			{
				label: "editorTableInsertRowAbove_action",
				click: () => {
					editor.addTableRow("above", cell)
					m.redraw()
				},
			},
			{
				label: "editorTableInsertRowBelow_action",
				click: () => {
					editor.addTableRow("below", cell)
					m.redraw()
				},
			},
			{
				label: "editorTableInsertColumnLeft_action",
				click: () => {
					editor.addTableColumn("before", cell)
					m.redraw()
				},
			},
			{
				label: "editorTableInsertColumnRight_action",
				click: () => {
					editor.addTableColumn("after", cell)
					m.redraw()
				},
			},
		)
		if (canMergeCellRight(cell)) {
			items.push({
				label: "editorTableMergeRight_action",
				click: () => {
					editor.mergeTableCellRight(cell)
					m.redraw()
				},
			})
		}
		if (canMergeCellDown(cell)) {
			items.push({
				label: "editorTableMergeDown_action",
				click: () => {
					editor.mergeTableCellDown(cell)
					m.redraw()
				},
			})
		}
		if (canSplitCell(cell)) {
			items.push({
				label: "editorTableSplitCell_action",
				click: () => {
					editor.splitTableCell(cell)
					m.redraw()
				},
			})
		}
		items.push(
			{
				label: "editorTableHeaderRow_action",
				selected: isTableHeaderRow(cell),
				click: () => {
					editor.toggleTableHeaderRow(cell)
					m.redraw()
				},
			},
			{
				label: "editorTableDeleteRow_action",
				click: () => {
					editor.deleteTableRow(cell)
					m.redraw()
				},
			},
			{
				label: "editorTableDeleteColumn_action",
				click: () => {
					editor.deleteTableColumn(cell)
					m.redraw()
				},
			},
			{
				label: "editorTableDelete_action",
				icon: Icons.TrashOutline,
				click: () => {
					editor.deleteTable(cell)
					m.redraw()
				},
			},
		)
	}

	// 4. Text selection & clipboard actions
	if (ctx.hasSelection) {
		items.push(
			{
				label: "cut_action",
				click: () => runRestoringSelection(editor, ctx.savedRange, () => void editor.cutSelection()),
			},
			{
				label: "copy_action",
				icon: Icons.CopyOutline,
				click: () => runRestoringSelection(editor, ctx.savedRange, () => void editor.copySelection()),
			},
		)
	}

	items.push(
		{
			label: "paste_action",
			click: () => runRestoringSelection(editor, ctx.savedRange, () => void editor.pasteFromClipboard()),
		},
		{
			label: "pasteWithoutFormatting_action",
			click: () => runRestoringSelection(editor, ctx.savedRange, () => void editor.pastePlainText()),
		},
	)

	// 5. Formatting shortcuts when text is selected (outside table-heavy menus)
	if (ctx.hasSelection && !ctx.tableCell) {
		items.push(
			{
				label: "formatTextBold_msg",
				icon: Icons.Bold,
				selected: editor.hasStyle("b"),
				click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.setStyle(!editor.hasStyle("b"), "b")),
			},
			{
				label: "formatTextItalic_msg",
				icon: Icons.Italic,
				selected: editor.hasStyle("i"),
				click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.setStyle(!editor.hasStyle("i"), "i")),
			},
			{
				label: "formatTextUnderline_msg",
				icon: Icons.Underline,
				selected: editor.hasStyle("u"),
				click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.setStyle(!editor.hasStyle("u"), "u")),
			},
			{
				label: "editorStrikethrough_action",
				selected: editor.hasStyle("s"),
				click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.setStyle(!editor.hasStyle("s"), "s")),
			},
		)
		if (!ctx.anchor) {
			items.push({
				label: "makeLink_action",
				icon: Icons.Chainlink,
				click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.makeLink()),
			})
		}
		items.push({
			label: "removeFormatting_action",
			icon: Icons.FormatClear,
			click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.removeAllFormatting()),
		})
	} else if (!ctx.tableCell && !ctx.anchor) {
		// 6. General editor actions when right-clicking with collapsed cursor
		items.push({
			label: "editorSelectAll_action",
			click: () => editor.selectAll(),
		})
		if (editor.canUndo()) {
			items.push({
				label: "undo_action",
				click: () => {
					editor.undo()
					m.redraw()
				},
			})
		}
		if (editor.canRedo()) {
			items.push({
				label: "redo_action",
				click: () => {
					editor.redo()
					m.redraw()
				},
			})
		}
		items.push(
			{
				label: "makeLink_action",
				icon: Icons.Chainlink,
				click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.makeLink()),
			},
			{
				label: "editorHorizontalRule_action",
				click: () => runRestoringSelection(editor, ctx.savedRange, () => editor.insertHorizontalRule()),
			},
			{
				label: "editorFindReplace_action",
				icon: Icons.Search,
				click: () => {
					editor.openFindReplace(false)
					m.redraw()
				},
			},
		)
	}

	return items
}

export function openEditorContextMenu(editor: Editor, event: MouseEvent): void {
	if (!editor.isEditable() || !editor.domElement) {
		return
	}
	// Hold Shift + Right-click to access the browser's native context menu (e.g. spellcheck)
	if (event.shiftKey) {
		return
	}
	const ctx = detectEditorContext(editor, event.target)
	// When plain text is selected (not on an image, link, or table) and no JS spellcheck provider
	// returned suggestions, defer to the native browser / Electron context menu so native spellcheck
	// suggestions appear right at the top of the menu.
	if (ctx.hasSelection && !ctx.image && !ctx.anchor && !ctx.tableCell && !ctx.spellcheck) {
		return
	}
	const items = buildEditorContextMenuItems(editor, ctx)
	if (items.length === 0) {
		return
	}
	event.preventDefault()
	event.stopPropagation()
	editor.focus()
	showDropdownAtPosition(items, event.clientX, event.clientY, () => {}, 240)
}
