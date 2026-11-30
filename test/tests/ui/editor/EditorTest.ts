import o from "@tutao/otest"
import m from "mithril"
import { Editor, isEmptyHtml } from "../../../../src/ui/editor/Editor.js"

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

function selectTextInNode(editor: Editor, node: Node, startOffset = 0, endOffset?: number): Range {
	editor.focus()
	const range = document.createRange()
	range.setStart(node, startOffset)
	range.setEnd(node, endOffset ?? node.textContent?.length ?? 0)
	editor.setSelection(range)
	return range
}

o.spec("Editor", function () {
	o.spec("isEmptyHtml", function () {
		o.test("recognizes empty strings and default squire empty blocks", function () {
			o.check(isEmptyHtml("")).equals(true)
			o.check(isEmptyHtml("   ")).equals(true)
			o.check(isEmptyHtml("<div><br></div>")).equals(true)
			o.check(isEmptyHtml('<div dir="auto"><br></div>')).equals(true)
			o.check(isEmptyHtml("<div dir='ltr'><br></div>")).equals(true)
			o.check(isEmptyHtml('<p dir="auto"><br></p>')).equals(true)
			o.check(isEmptyHtml('<div dir="auto"><br/></div>')).equals(true)
		})

		o.test("returns false for non-empty content", function () {
			o.check(isEmptyHtml('<div dir="auto">Hello</div>')).equals(false)
			o.check(isEmptyHtml("<div><img src='x'></div>")).equals(false)
			o.check(isEmptyHtml("<div><br></div><div><br></div>")).equals(false)
		})
	})

	o.spec("Squire integration", function () {
		let restoreGlobals: () => void
		let container: HTMLElement
		let editor: Editor

		o.before(function () {
			restoreGlobals = installDomGlobals()
		})

		o.after(function () {
			restoreGlobals()
		})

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

		o.test("isEmpty handles default squire block with dir=auto", function () {
			o.check(editor.isEmpty()).equals(true)
			o.check(editor.getValue()).equals("")

			editor.setHTML('<div dir="auto">Hello world</div>')
			o.check(editor.isEmpty()).equals(false)
			o.check(editor.getValue().includes("Hello world")).equals(true)
		})

		o.test("renders valid min-height style when staticLineAmount is set", async function () {
			const staticContainer = document.createElement("div")
			document.body.appendChild(staticContainer)
			const staticEditor = new Editor(null, createFragmentSanitizer(), 4)
			m.render(staticContainer, m(staticEditor))
			await staticEditor.initialized.promise

			o.check(staticEditor.domElement?.style.minHeight).equals("96px")
			o.check(staticEditor.domElement?.style.maxHeight).equals("96px")

			m.render(staticContainer, null)
			staticContainer.remove()
		})

		o.test("toggles bold, italic, underline and monospace styles via Editor API", function () {
			editor.setHTML('<div dir="auto">Hello</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode)

			editor.setStyle(true, "b")
			o.check(editor.hasStyle("b")).equals(true)
			o.check(editor.getHTML().includes("<b>Hello</b>")).equals(true)

			editor.setStyle(false, "b")
			o.check(editor.hasStyle("b")).equals(false)

			editor.setStyle(true, "i")
			o.check(editor.hasStyle("i")).equals(true)

			editor.setStyle(true, "u")
			o.check(editor.hasStyle("u")).equals(true)

			editor.setStyle(true, "c")
			o.check(editor.hasStyle("c")).equals(true)
			o.check(editor.getHTML().includes("<code>")).equals(true)

			editor.setStyle(false, "c")
			o.check(editor.hasStyle("c")).equals(false)
			o.check(editor.getHTML().includes("<code>")).equals(false)
		})

		o.test("toggles strikethrough, subscript, and superscript", function () {
			editor.setHTML('<div dir="auto">Formula</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode)

			editor.setStyle(true, "s")
			o.check(editor.hasStyle("s")).equals(true)
			o.check(editor.getHTML().includes("<s>Formula</s>")).equals(true)
			editor.setStyle(false, "s")
			o.check(editor.hasStyle("s")).equals(false)

			editor.setStyle(true, "sub")
			o.check(editor.hasStyle("sub")).equals(true)
			o.check(editor.getHTML().includes("<sub>")).equals(true)

			// Superscript replaces subscript cleanly
			editor.setStyle(true, "sup")
			o.check(editor.hasStyle("sup")).equals(true)
			o.check(editor.hasStyle("sub")).equals(false)
			o.check(editor.getHTML().includes("<sup>")).equals(true)
		})

		o.test("sets font family, text color, and highlight color", function () {
			editor.setHTML('<div dir="auto">Colored</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode)

			editor.setFontFace("Georgia, serif")
			o.check(editor.styles.fontFamily?.toLowerCase().includes("georgia")).equals(true)

			editor.setTextColor("#cc0000")
			o.check(editor.styles.textColor != null).equals(true)
			o.check(editor.getHTML().includes("color")).equals(true)

			editor.setHighlightColor("#fff2cc")
			o.check(editor.styles.highlightColor != null).equals(true)
			o.check(editor.getHTML().includes("background-color")).equals(true)

			editor.setTextColor(null)
			editor.setHighlightColor(null)
			o.check(editor.styles.textColor).equals(null)
			o.check(editor.styles.highlightColor).equals(null)
		})

		o.test("converts blocks between headings, blockquote, code block, and normal div", function () {
			editor.setHTML('<div dir="auto">Title</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode, 0, 5)

			editor.setBlockType("h1")
			o.check(editor.styles.blockType).equals("h1")
			o.check(editor.getHTML().includes("<h1")).equals(true)

			editor.setBlockType("h2")
			o.check(editor.styles.blockType).equals("h2")
			o.check(editor.getHTML().includes("<h2")).equals(true)

			editor.setBlockType("blockquote")
			o.check(editor.styles.inBlockquote).equals(true)
			o.check(editor.getHTML().includes('<blockquote class="tutanota_quote">')).equals(true)

			editor.toggleBlockquote()
			o.check(editor.styles.inBlockquote).equals(false)
			o.check(editor.getHTML().includes("<blockquote")).equals(false)

			editor.setBlockType("pre")
			o.check(editor.styles.blockType).equals("pre")
			o.check(editor.getHTML().includes("<pre>")).equals(true)

			editor.setBlockType("div")
			o.check(editor.styles.blockType).equals("div")
			o.check(editor.getHTML().includes("<pre>")).equals(false)
		})

		o.test("supports indent, outdent, horizontal rule, text direction, and undo/redo", async function () {
			editor.setHTML('<div dir="auto">Paragraph</div>')
			await Promise.resolve()
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode, 0, 9)

			editor.increaseIndent()
			await Promise.resolve()
			o.check(editor.getHTML().includes("tutanota_indented")).equals(true)
			o.check(editor.canUndo()).equals(true)

			editor.decreaseIndent()
			await Promise.resolve()
			o.check(editor.getHTML().includes("tutanota_indented")).equals(false)

			editor.setTextDirection("rtl")
			o.check(editor.styles.direction).equals("rtl")
			o.check(editor.getHTML().includes('dir="rtl"')).equals(true)

			editor.setTextDirection("ltr")
			o.check(editor.styles.direction).equals("ltr")

			editor.insertHorizontalRule()
			await Promise.resolve()
			o.check(editor.getHTML().includes("<hr>")).equals(true)

			editor.undo()
			o.check(editor.canRedo()).equals(true)
			editor.redo()
			o.check(editor.getHTML().includes("<hr>")).equals(true)
		})

		o.test("toggles unordered and ordered lists via toggleList", function () {
			editor.setHTML('<div dir="auto">Item one</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode)

			editor.toggleList("ul")
			o.check(editor.styles.listing).equals("ul")
			o.check(editor.getHTML().includes("<ul>")).equals(true)

			editor.toggleList("ol")
			o.check(editor.styles.listing).equals("ol")
			o.check(editor.getHTML().includes("<ol>")).equals(true)

			editor.toggleList("ol")
			o.check(editor.styles.listing).equals(null)
			o.check(editor.getHTML().includes("<ol>")).equals(false)
		})

		o.test("detects text alignment from inline style even when .align-* class is stripped", function () {
			// Simulate HTML that passed through HtmlSanitizer (which strips .align-* classes but keeps style="text-align: center")
			editor.setHTML('<div dir="auto" style="text-align: center">Centered</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode, 0, 0)
			editor.getStylesAtPath()

			o.check(editor.styles.alignment).equals("center")

			editor.setTextAlignment("right")
			o.check(editor.styles.alignment).equals("right")
		})

		o.test("sets and reads fontSize accurately via styles.fontSize and getFontInfo", function () {
			editor.setHTML('<div dir="auto">Sized text</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode)

			editor.setFontSize("24px")
			o.check(editor.styles.fontSize).equals(24)
			o.check(editor.getFontInfo().fontSize).equals("24px")
		})

		o.test("removes all formatting cleanly", function () {
			editor.setHTML('<div dir="auto"><b><i>Formatted</i></b></div>')
			const textNode = editor.getDOM().querySelector("i")!.firstChild!
			selectTextInNode(editor, textNode)

			editor.removeAllFormatting()
			o.check(editor.getHTML().includes("<b>")).equals(false)
			o.check(editor.getHTML().includes("<i>")).equals(false)
		})

		o.test("exposes modifyDocument without leaking squire", function () {
			editor.setHTML('<div dir="auto">Initial</div>')
			let inputCount = 0
			editor.addChangeListener(() => inputCount++)

			editor.modifyDocument(() => {
				const div = document.createElement("div")
				div.textContent = "Modified"
				editor.getDOM().appendChild(div)
			})

			o.check(editor.getHTML().includes("Modified")).equals(true)
			o.check(inputCount).equals(0)
		})

		o.test("updates contenteditable attribute for enabled and readOnly states", function () {
			o.check(editor.domElement?.getAttribute("contenteditable")).equals("true")

			editor.setReadOnly(true)
			o.check(editor.isEditable()).equals(false)
			o.check(editor.domElement?.getAttribute("contenteditable")).equals("false")

			editor.setReadOnly(false)
			o.check(editor.isEditable()).equals(true)
			o.check(editor.domElement?.getAttribute("contenteditable")).equals("true")

			editor.setEnabled(false)
			o.check(editor.isEditable()).equals(false)
			o.check(editor.domElement?.getAttribute("contenteditable")).equals("false")
		})

		o.test("honors createsLists=false by preventing space auto-list conversion", function () {
			editor.setCreatesLists(false)
			editor.setHTML('<div dir="auto">*</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode, 1, 1)

			const spaceEvent = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })
			editor.getDOM().dispatchEvent(spaceEvent)

			o.check(editor.getHTML().includes("<ul>")).equals(false)
		})

		o.test("handles real-browser uppercase Shift shortcuts (Ctrl+Shift+X strike, Ctrl+Shift+Z redo)", async function () {
			editor.setHTML('<div dir="auto">ShortcutTest</div>')
			await Promise.resolve()
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode)

			// Real browsers send uppercase "X" when Shift is held
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: "X", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
			await Promise.resolve()
			o.check(editor.hasStyle("s")).equals(true)
			o.check(editor.getHTML().includes("<s>ShortcutTest</s>")).equals(true)

			editor.undo()
			o.check(editor.getHTML().includes("<s>")).equals(false)

			// Real browsers send uppercase "Z" when Shift is held
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: "Z", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes("<s>ShortcutTest</s>")).equals(true)
		})

		o.test("cleans up state on remove and re-initializes cleanly", function () {
			o.check(editor.isAttached()).equals(true)
			m.render(container, null)
			o.check(editor.isAttached()).equals(false)
			o.check(editor.domElement).equals(null)
			o.check(editor.canUndo()).equals(false)
			o.check(editor.canRedo()).equals(false)
		})
	})
})
