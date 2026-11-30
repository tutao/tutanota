import o from "@tutao/otest"
import m from "mithril"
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
	mergeCellDown,
	mergeCellRight,
	splitCell,
} from "../../../../src/ui/editor/TableUtils.js"
import {
	buildEditorContextMenuItems,
	detectEditorContext,
	openEditorContextMenu,
	setEditorSpellcheckProvider,
} from "../../../../src/ui/editor/EditorContextMenu.js"
import {
	applyImageAlignment,
	applyImageCaption,
	applyImageLink,
	applyImageSize,
	getImageAlignment,
	getImageCaption,
	getImageLink,
	getImageSizePreset,
	removeImageLink,
} from "../../../../src/ui/editor/ImagePopover.js"
import { Editor } from "../../../../src/ui/editor/Editor.js"
import { HtmlEditor } from "../../../../src/ui/editor/HtmlEditor.js"
import { HtmlSanitizerInterface, SanitizedFragment, SanitizedHTML } from "../../../../src/ui/utils/HtmlSanitizerInterface.js"
import { lang } from "../../../../src/ui/utils/LanguageViewModel.js"
import en from "../../../../src/ui/translations/en.js"
import de from "../../../../src/ui/translations/de.js"
import deSie from "../../../../src/ui/translations/de_sie.js"

const DOM_GLOBAL_KEYS = [
	"Node",
	"Element",
	"HTMLElement",
	"HTMLLIElement",
	"HTMLInputElement",
	"HTMLBRElement",
	"HTMLImageElement",
	"HTMLAnchorElement",
	"CharacterData",
	"Text",
	"DocumentFragment",
	"Range",
	"Selection",
	"NodeFilter",
	"MutationObserver",
	"CustomEvent",
	"Event",
	"InputEvent",
	"MouseEvent",
	"KeyboardEvent",
] as const

function installDomGlobals(): () => void {
	const previous = new Map<string, unknown>()
	for (const key of DOM_GLOBAL_KEYS) {
		previous.set(key, (globalThis as Record<string, unknown>)[key])
		const winVal = (window as unknown as Record<string, unknown>)[key]
		if (winVal != null) {
			;(globalThis as Record<string, unknown>)[key] = winVal
		}
	}
	return () => {
		for (const [key, val] of previous.entries()) {
			if (val === undefined) {
				delete (globalThis as Record<string, unknown>)[key]
			} else {
				;(globalThis as Record<string, unknown>)[key] = val
			}
		}
	}
}

function createFragmentSanitizer() {
	return (html: string): DocumentFragment => {
		const template = document.createElement("template")
		template.innerHTML = html
		return template.content
	}
}

function createStubSanitizer(): HtmlSanitizerInterface {
	return {
		sanitizeHTML(html: string): SanitizedHTML {
			return { html, blockedExternalContent: 0, inlineImageCids: [], links: [] }
		},
		sanitizeFragment(html: string): SanitizedFragment {
			return {
				fragment: createFragmentSanitizer()(html),
				blockedExternalContent: 0,
				inlineImageCids: [],
				links: [],
			}
		},
	}
}

function setCursorInNode(editor: Editor, node: Node, offset = 0): void {
	editor.focus()
	const range = document.createRange()
	range.setStart(node, offset)
	range.collapse(true)
	editor.setSelection(range)
}

o.spec("Rich Media & Tables", function () {
	let restoreGlobals: () => void

	o.before(function () {
		restoreGlobals = installDomGlobals()
		lang.init(en)
	})

	o.after(function () {
		restoreGlobals()
	})

	o.spec("TableUtils", function () {
		o.test("creates email-safe table HTML with clamped dimensions", function () {
			const html = createTableHtml(2, 3)
			const wrap = document.createElement("div")
			wrap.innerHTML = html
			const table = wrap.querySelector("table") as HTMLTableElement
			o.check(table != null).equals(true)
			o.check(table.querySelectorAll("tr").length).equals(2)
			o.check(table.querySelectorAll("td").length).equals(6)
		})

		o.test("adds and deletes rows and columns and navigates adjacent cells", function () {
			const wrap = document.createElement("div")
			wrap.innerHTML = createTableHtml(2, 2)
			const table = wrap.querySelector("table") as HTMLTableElement
			const cells = table.querySelectorAll("td")

			o.check(findActiveTableCell(cells[0].firstChild, wrap)).equals(cells[0])
			o.check(getAdjacentTableCell(cells[0], "next")).equals(cells[1])
			o.check(getAdjacentTableCell(cells[1], "previous")).equals(cells[0])
			o.check(getAdjacentTableCell(cells[3], "next")).equals(null)

			addTableRow(cells[0], "below")
			o.check(table.querySelectorAll("tr").length).equals(3)

			addTableColumn(cells[0], "after")
			o.check(table.querySelectorAll("tr")[0].cells.length).equals(3)

			deleteTableColumn(cells[0])
			o.check(table.querySelectorAll("tr")[0].cells.length).equals(2)

			deleteTableRow(table.querySelectorAll("td")[0])
			o.check(table.querySelectorAll("tr").length).equals(2)

			deleteTable(table.querySelectorAll("td")[0])
			o.check(wrap.querySelector("table")).equals(null)
		})

		o.test("merges cells right/down, splits cells, and keeps grid intact when adding/deleting rows & columns", function () {
			const wrap = document.createElement("div")
			wrap.innerHTML = createTableHtml(2, 3)
			const table = wrap.querySelector("table") as HTMLTableElement
			const row0 = table.querySelectorAll("tr")[0]
			const row1 = table.querySelectorAll("tr")[1]
			row0.cells[0].textContent = "A"
			row0.cells[1].textContent = "B"
			row1.cells[0].textContent = "C"

			o.check(canMergeCellRight(row0.cells[0])).equals(true)
			o.check(canMergeCellRight(row0.cells[2])).equals(false)
			o.check(canSplitCell(row0.cells[0])).equals(false)

			// Merge A + B horizontally
			const mergedRight = mergeCellRight(row0.cells[0])
			o.check(mergedRight != null).equals(true)
			o.check(mergedRight!.colSpan).equals(2)
			o.check(mergedRight!.textContent).equals("A B")
			o.check(row0.cells.length).equals(2)
			o.check(canSplitCell(mergedRight!)).equals(true)
			// Cannot merge down when colSpan (2) differs from cell below (colSpan 1)
			o.check(canMergeCellDown(mergedRight!)).equals(false)

			// Split back to 3 cells in row 0
			splitCell(mergedRight!)
			o.check(row0.cells.length).equals(3)
			o.check(row0.cells[0].colSpan).equals(1)

			// Merge A + C vertically
			o.check(canMergeCellDown(row0.cells[0])).equals(true)
			const mergedDown = mergeCellDown(row0.cells[0])
			o.check(mergedDown!.rowSpan).equals(2)
			o.check(row1.cells.length).equals(2)

			// Adding a column after the merged cell adds to both rows
			addTableColumn(mergedDown!, "after")
			o.check(row0.cells.length).equals(4)
			o.check(row1.cells.length).equals(3)

			// Split mergedDown back to 1x1 restores cell in row 1
			splitCell(mergedDown!)
			o.check(row0.cells[0].rowSpan).equals(1)
			o.check(row1.cells.length).equals(4)
		})
	})

	o.spec("Image helpers", function () {
		o.test("applies and reads size presets and alignments", function () {
			const img = document.createElement("img")
			o.check(getImageSizePreset(img)).equals("original")
			o.check(getImageAlignment(img)).equals("left")

			applyImageSize(img, "small")
			o.check(img.style.width).equals("25%")
			o.check(getImageSizePreset(img)).equals("small")

			applyImageSize(img, "medium")
			o.check(getImageSizePreset(img)).equals("medium")

			applyImageSize(img, "large")
			o.check(getImageSizePreset(img)).equals("large")

			applyImageSize(img, "original")
			o.check(getImageSizePreset(img)).equals("original")

			applyImageAlignment(img, "center")
			o.check(getImageAlignment(img)).equals("center")
			o.check(img.style.display).equals("block")

			applyImageAlignment(img, "right")
			o.check(getImageAlignment(img)).equals("right")

			applyImageAlignment(img, "left")
			o.check(getImageAlignment(img)).equals("left")
		})
	})

	o.spec("Editor integration", function () {
		let container: HTMLElement
		let editor: Editor

		o.beforeEach(async function () {
			container = document.createElement("div")
			document.body.appendChild(container)
			editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(container, m(editor))
			await editor.initialized.promise
		})

		o.afterEach(function () {
			m.render(container, null)
			container.remove()
		})

		o.test("inserts tables, tracks inTable state, and navigates cells with Tab (auto-adding row at end)", function () {
			editor.focus()
			editor.insertTable(1, 2)
			const table = editor.getDOM().querySelector("table") as HTMLTableElement
			o.check(table != null).equals(true)
			o.check(table.querySelectorAll("td").length).equals(2)

			const firstCell = table.querySelectorAll("td")[0]
			setCursorInNode(editor, firstCell, 0)
			editor.getStylesAtPath()
			o.check(editor.styles.inTable).equals(true)

			// Tab moves to cell 2
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }))
			o.check(findActiveTableCell(editor.getSelection()?.startContainer ?? null, editor.getDOM())).equals(table.querySelectorAll("td")[1])

			// Tab in last cell appends a new row automatically
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }))
			o.check(table.querySelectorAll("tr").length).equals(2)

			// Shift+Tab moves back to previous cell
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true }))
			o.check(findActiveTableCell(editor.getSelection()?.startContainer ?? null, editor.getDOM())).equals(table.querySelectorAll("td")[1])

			// Delete table removes it cleanly
			editor.deleteTable()
			o.check(editor.getDOM().querySelector("table")).equals(null)
		})

		o.test("opens image popover on image click and resizes/removes image", function () {
			editor.setHTML('<div dir="auto"><img src="data:image/png;base64,abc" alt="test"></div>')
			const img = editor.getDOM().querySelector("img") as HTMLImageElement
			o.check(img != null).equals(true)

			img.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
			const popover = document.body.querySelector(".rich-text-image-popover")
			o.check(popover != null).equals(true)

			// Click 50% size preset
			const mediumBtn = Array.from(popover!.querySelectorAll("button")).find((b) => b.textContent === "50%") as HTMLButtonElement
			o.check(mediumBtn != null).equals(true)
			mediumBtn.click()
			o.check(img.style.width).equals("50%")

			// Click Remove button
			const removeBtn = popover!.querySelector(`button[title="${lang.get("remove_action")}"]`) as HTMLButtonElement
			o.check(removeBtn != null).equals(true)
			removeBtn.click()

			o.check(editor.getDOM().querySelector("img")).equals(null)
			o.check(document.body.querySelector(".rich-text-image-popover")).equals(null)
		})

		o.test("HtmlEditor forwards clipboard image pastes to custom handler when enabled", async function () {
			const htmlContainer = document.createElement("div")
			document.body.appendChild(htmlContainer)
			let pastedFiles: File[] = []
			const htmlEditor = new HtmlEditor(createStubSanitizer()).setImagePasteHandler((files) => {
				pastedFiles = files
			})
			m.render(htmlContainer, m(htmlEditor))
			await htmlEditor.editor.initialized.promise

			const fakeFile = new window.File([new Uint8Array([1, 2, 3])], "pic.png", { type: "image/png" })
			const customEvt = new CustomEvent("pasteImage", {
				detail: {
					clipboardData: {
						items: [{ type: "image/png", getAsFile: () => fakeFile }],
					},
				},
			})
			// Dispatch via Editor's squire custom event listener using DOM paste or firing directly:
			// Verify via a second registered pasteImage event on Editor
			let received = false
			htmlEditor.editor.addEventListener("pasteImage", () => {
				received = true
			})
			// Simulate clipboard paste with an image item on domElement
			const domPaste = new Event("paste", { bubbles: true, cancelable: true }) as unknown as ClipboardEvent
			Object.defineProperty(domPaste, "clipboardData", {
				value: {
					types: ["Files"],
					items: [{ type: "image/png", getAsFile: () => fakeFile }],
					getData: () => "",
				},
			})
			htmlEditor.editor.getDOM().dispatchEvent(domPaste)
			o.check(received).equals(true)
			o.check(pastedFiles.length).equals(1)
			o.check(pastedFiles[0].name).equals("pic.png")
			void customEvt

			m.render(htmlContainer, null)
			htmlContainer.remove()
		})

		o.test("resizes table columns and rows via border drag without injecting DOM handles", function () {
			editor.focus()
			editor.insertTable(2, 2)
			const table = editor.getDOM().querySelector("table") as HTMLTableElement
			const rows = table.querySelectorAll("tr")
			const cell00 = rows[0].cells[0]
			const cell01 = rows[0].cells[1]
			const cell10 = rows[1].cells[0]
			const cell11 = rows[1].cells[1]

			// Mock geometry for jsdom
			table.getBoundingClientRect = () => ({ left: 0, right: 200, top: 0, bottom: 80, width: 200, height: 80, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
			rows[0].getBoundingClientRect = () =>
				({ left: 0, right: 200, top: 0, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
			cell00.getBoundingClientRect = () =>
				({ left: 0, right: 100, top: 0, bottom: 40, width: 100, height: 40, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect
			cell01.getBoundingClientRect = () =>
				({ left: 100, right: 200, top: 0, bottom: 40, width: 100, height: 40, x: 100, y: 0, toJSON: () => ({}) }) as DOMRect
			cell10.getBoundingClientRect = () =>
				({ left: 0, right: 100, top: 40, bottom: 80, width: 100, height: 40, x: 0, y: 40, toJSON: () => ({}) }) as DOMRect
			cell11.getBoundingClientRect = () =>
				({ left: 100, right: 200, top: 40, bottom: 80, width: 100, height: 40, x: 100, y: 40, toJSON: () => ({}) }) as DOMRect

			// Drag right border of cell00 by +30px
			cell00.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 99, clientY: 20, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mousemove", { clientX: 129, clientY: 20, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mouseup", { clientX: 129, clientY: 20, bubbles: true, cancelable: true }))

			o.check(cell00.style.width).equals("130px")
			o.check(cell01.style.width).equals("70px")

			// Drag bottom border of cell00 by +25px
			cell00.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 50, clientY: 39, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mousemove", { clientX: 50, clientY: 64, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mouseup", { clientX: 50, clientY: 64, bubbles: true, cancelable: true }))

			o.check(rows[0].style.height).equals("65px")
			// Ensure no guide element remains after drag
			o.check(document.body.querySelector(".rich-text-table-resize-guide")).equals(null)
		})

		o.test("builds context-aware right-click menu items for image, link, table, selection, and general contexts", function () {
			// Image context
			editor.setHTML('<div dir="auto"><img src="data:image/png;base64,abc"></div>')
			const img = editor.getDOM().querySelector("img") as HTMLImageElement
			const imgItems = buildEditorContextMenuItems(editor, detectEditorContext(editor, img))
			o.check(imgItems.some((i) => i.label === "editorImageAltShort_action")).equals(true)
			o.check(imgItems.some((i) => i.label === "remove_action")).equals(true)

			// Link context
			editor.setHTML('<div dir="auto"><a href="https://tuta.com">Tuta</a></div>')
			const anchor = editor.getDOM().querySelector("a") as HTMLAnchorElement
			const linkItems = buildEditorContextMenuItems(editor, detectEditorContext(editor, anchor))
			o.check(linkItems.some((i) => i.label === "open_action")).equals(true)
			o.check(linkItems.some((i) => i.label === "editorCopyLink_action")).equals(true)
			o.check(linkItems.some((i) => i.label === "breakLink_action")).equals(true)

			// Table cell context includes row/col & merge options
			editor.setHTML(createTableHtml(2, 2))
			const td = editor.getDOM().querySelector("td") as HTMLTableCellElement
			const tableItems = buildEditorContextMenuItems(editor, detectEditorContext(editor, td))
			o.check(tableItems.some((i) => i.label === "editorTableInsertRowAbove_action")).equals(true)
			o.check(tableItems.some((i) => i.label === "editorTableMergeRight_action")).equals(true)
			o.check(tableItems.some((i) => i.label === "editorTableMergeDown_action")).equals(true)
			o.check(tableItems.some((i) => i.label === "editorTableDelete_action")).equals(true)

			// Text selection context includes cut/copy and inline formatting
			editor.setHTML('<div dir="auto">Hello world</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			editor.focus()
			const range = document.createRange()
			range.setStart(textNode, 0)
			range.setEnd(textNode, 5)
			editor.setSelection(range)
			const selItems = buildEditorContextMenuItems(editor, detectEditorContext(editor, editor.getDOM().firstChild))
			o.check(selItems.some((i) => i.label === "cut_action")).equals(true)
			o.check(selItems.some((i) => i.label === "copy_action")).equals(true)
			o.check(selItems.some((i) => i.label === "formatTextBold_msg")).equals(true)
			o.check(selItems.some((i) => i.label === "removeFormatting_action")).equals(true)
		})

		o.test("opens contextual table popover, toggles header row, and sets cell shading", function () {
			editor.focus()
			editor.insertTable(2, 2)
			const firstCell = editor.getDOM().querySelector("td") as HTMLTableCellElement
			o.check(firstCell != null).equals(true)

			firstCell.dispatchEvent(new MouseEvent("click", { bubbles: true }))
			o.check(document.body.querySelector(".rich-text-table-popover") != null).equals(true)
			o.check(editor.isTableHeaderRow(firstCell)).equals(false)

			editor.toggleTableHeaderRow(firstCell)
			const headerCell = editor.getDOM().querySelector("th") as HTMLTableCellElement
			o.check(headerCell != null).equals(true)
			o.check(editor.isTableHeaderRow(headerCell)).equals(true)

			editor.setTableCellBackground("#e6f0ff", headerCell)
			o.check(headerCell.style.backgroundColor !== "").equals(true)
			editor.setTableCellBackground(null, headerCell)
			o.check(headerCell.style.backgroundColor).equals("")

			editor.deleteTable(headerCell)
			o.check(document.body.querySelector(".rich-text-table-popover")).equals(null)
		})

		o.test("resizes inline image from all 4 corners across async MutationObserver frames", async function () {
			editor.setHTML('<div dir="auto"><img src="data:image/png;base64,abc" alt="drag"></div>')
			const img = editor.getDOM().querySelector("img") as HTMLImageElement
			img.getBoundingClientRect = () =>
				({ left: 20, right: 220, top: 20, bottom: 120, width: 200, height: 100, x: 20, y: 20, toJSON: () => ({}) }) as DOMRect
			editor.getDOM().getBoundingClientRect = () =>
				({ left: 0, right: 600, top: 0, bottom: 400, width: 600, height: 400, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect

			img.dispatchEvent(new MouseEvent("click", { bubbles: true }))
			const handles = document.body.querySelectorAll(".rich-text-image-resize-handle")
			o.check(handles.length).equals(4)

			// Drag bottom-right (se) corner right by +80px -> width becomes 280px
			const seHandle = document.body.querySelector('.rich-text-image-resize-handle[data-corner="se"]') as HTMLElement
			seHandle.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 220, clientY: 120, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mousemove", { clientX: 250, clientY: 135, bubbles: true, cancelable: true }))
			await Promise.resolve()
			await Promise.resolve()
			o.check(document.body.querySelector('.rich-text-image-resize-handle[data-corner="se"]') != null).equals(true)
			window.dispatchEvent(new MouseEvent("mousemove", { clientX: 300, clientY: 160, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mouseup", { clientX: 300, clientY: 160, bubbles: true, cancelable: true }))
			await Promise.resolve()
			o.check(img.style.width).equals("280px")

			// Drag top-left (nw) corner left by -40px -> width widens by +40px (from 200 mocked rect to 240px)
			const nwHandle = document.body.querySelector('.rich-text-image-resize-handle[data-corner="nw"]') as HTMLElement
			nwHandle.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 60, clientY: 20, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mousemove", { clientX: 20, clientY: 20, bubbles: true, cancelable: true }))
			window.dispatchEvent(new MouseEvent("mouseup", { clientX: 20, clientY: 20, bubbles: true, cancelable: true }))
			await Promise.resolve()
			o.check(img.style.width).equals("240px")
			o.check(document.body.querySelector(".rich-text-image-popover") != null).equals(true)
		})

		o.test("supports image links, captions, and clean wrapper removal", function () {
			editor.setHTML('<div dir="auto"><img src="data:image/png;base64,abc" alt="demo"></div>')
			const img = editor.getDOM().querySelector("img") as HTMLImageElement

			applyImageLink(img, "tuta.com")
			o.check(getImageLink(img)?.getAttribute("href")).equals("https://tuta.com")

			applyImageCaption(img, "Product screenshot")
			o.check(getImageCaption(img)).equals("Product screenshot")
			o.check(editor.getDOM().querySelector("figure > a > img") != null).equals(true)
			o.check(editor.getDOM().querySelector("figure > figcaption")?.textContent).equals("Product screenshot")

			// Clearing caption unwraps <figure> while preserving <a><img></a>
			applyImageCaption(img, "")
			o.check(editor.getDOM().querySelector("figure")).equals(null)
			o.check(getImageLink(img)?.getAttribute("href")).equals("https://tuta.com")

			removeImageLink(img)
			o.check(getImageLink(img)).equals(null)

			// Removing captioned image cleans up the enclosing <figure>
			applyImageCaption(img, "Remove me")
			editor.removeImage(img)
			o.check(editor.getDOM().querySelector("figure")).equals(null)
			o.check(editor.getDOM().querySelector("img")).equals(null)
		})

		o.test("places spellcheck suggestions at top of selection context menu and defers to native menu when no provider is set", function () {
			editor.setHTML('<div dir="auto">helo world</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			editor.focus()
			const range = document.createRange()
			range.setStart(textNode, 0)
			range.setEnd(textNode, 4)
			editor.setSelection(range)

			// Without JS spellcheck provider, right-click on selected plain text does not preventDefault (allowing native spellcheck menu)
			setEditorSpellcheckProvider(null)
			const nativeEvt = new MouseEvent("contextmenu", { bubbles: true, cancelable: true })
			openEditorContextMenu(editor, nativeEvt)
			o.check(nativeEvt.defaultPrevented).equals(false)

			// With a spellcheck provider, suggestions appear at the very top (index 0) above Cut/Copy/Paste
			setEditorSpellcheckProvider((word) => ({
				misspelledWord: word,
				suggestions: ["hello", "help"],
				onAddToDictionary: () => {},
			}))
			try {
				const ctx = detectEditorContext(editor, editor.getDOM().firstChild)
				const items = buildEditorContextMenuItems(editor, ctx)
				o.check(typeof items[0].label === "object" && items[0].label.text === "hello").equals(true)
				o.check(typeof items[1].label === "object" && items[1].label.text === "help").equals(true)
				o.check(items[3].label).equals("cut_action")
			} finally {
				setEditorSpellcheckProvider(null)
			}
		})

		o.test("provides all new editor translation keys in en, de, and de_sie", function () {
			const editorKeys = Object.keys(en.keys).filter((k) => k.startsWith("editor"))
			o.check(editorKeys.length >= 60).equals(true)
			for (const key of editorKeys) {
				o.check(Boolean((de.keys as Record<string, string>)[key])).equals(true)
				o.check(Boolean((deSie.keys as Record<string, string>)[key])).equals(true)
			}
		})
	})
})
