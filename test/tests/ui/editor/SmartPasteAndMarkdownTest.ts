import o from "@tutao/otest"
import m from "mithril"
import { cleanPastedFragment } from "../../../../src/ui/editor/PasteCleaner.js"
import { matchBlockMarkdownRule, matchInlineMarkdownLink, matchInlineMarkdownRule } from "../../../../src/ui/editor/MarkdownInputRules.js"
import { Editor } from "../../../../src/ui/editor/Editor.js"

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

function fragmentFromHtml(html: string): DocumentFragment {
	const template = document.createElement("template")
	template.innerHTML = html
	return template.content
}

function htmlFromFragment(fragment: DocumentFragment): string {
	const div = document.createElement("div")
	div.appendChild(fragment.cloneNode(true))
	return div.innerHTML
}

function setCursor(editor: Editor, node: Node, offset: number): void {
	editor.focus()
	const range = document.createRange()
	range.setStart(node, offset)
	range.collapse(true)
	editor.setSelection(range)
}

o.spec("Smart Paste & Markdown Input Rules", function () {
	let restoreGlobals: () => void

	o.before(function () {
		restoreGlobals = installDomGlobals()
	})

	o.after(function () {
		restoreGlobals()
	})

	o.spec("PasteCleaner", function () {
		o.test("unwraps Google Docs normal-weight bold wrapper and strips noise styles/attributes", function () {
			const dirty = fragmentFromHtml(
				'<!--StartFragment--><b id="docs-internal-guid-123" style="font-weight:normal"><span data-sheets-value="1" style="background-color: rgb(255, 255, 255); position: relative; mso-line-height-rule: exactly; margin: 12px;">Hello <strong>World</strong></span></b><!--EndFragment-->',
			)
			const cleaned = htmlFromFragment(cleanPastedFragment(dirty))
			o.check(cleaned).equals("Hello <strong>World</strong>")
		})

		o.test("preserves intentional formatting, links, headings, highlights, and table styles", function () {
			const dirty = fragmentFromHtml(
				'<h2 style="text-align: center; line-height: 1.5">Title</h2><p><span style="color: #cc0000; background-color: #fff2cc;">Marked</span> <a href="https://tuta.com">Link</a></p><table style="border: 1px solid #ccc; width: 100%"><tr><td style="padding: 4px">Cell</td></tr></table>',
			)
			const cleaned = htmlFromFragment(cleanPastedFragment(dirty))
			o.check(cleaned.includes("<h2")).equals(true)
			o.check(cleaned.includes("text-align: center")).equals(true)
			o.check(cleaned.includes("line-height")).equals(false)
			o.check(cleaned.includes("color")).equals(true)
			o.check(cleaned.includes("background-color")).equals(true)
			o.check(cleaned.includes('href="https://tuta.com"')).equals(true)
			o.check(cleaned.includes("padding: 4px")).equals(true)
		})
	})

	o.spec("MarkdownInputRules", function () {
		o.test("matches block-level rules on space and enter", function () {
			o.check(matchBlockMarkdownRule("#", "space")).deepEquals({ kind: "heading", level: 1 })
			o.check(matchBlockMarkdownRule("##", "space")).deepEquals({ kind: "heading", level: 2 })
			o.check(matchBlockMarkdownRule("###", "space")).deepEquals({ kind: "heading", level: 3 })
			o.check(matchBlockMarkdownRule("-", "space")).deepEquals({ kind: "ul" })
			o.check(matchBlockMarkdownRule("*", "space")).deepEquals({ kind: "ul" })
			o.check(matchBlockMarkdownRule("1.", "space")).deepEquals({ kind: "ol" })
			o.check(matchBlockMarkdownRule(">", "space")).deepEquals({ kind: "blockquote" })
			o.check(matchBlockMarkdownRule("```", "space")).deepEquals({ kind: "codeblock" })
			o.check(matchBlockMarkdownRule("```", "enter")).deepEquals({ kind: "codeblock" })
			o.check(matchBlockMarkdownRule("---", "enter")).deepEquals({ kind: "hr" })
			o.check(matchBlockMarkdownRule("***", "space")).deepEquals({ kind: "hr" })
			o.check(matchBlockMarkdownRule("#", "enter")).equals(null)
			o.check(matchBlockMarkdownRule("####", "space")).equals(null)
		})

		o.test("matches inline rules while avoiding mid-word and math false positives", function () {
			o.check(matchInlineMarkdownRule("hello **world**")).deepEquals({
				tag: "B",
				matchStart: 6,
				matchEnd: 15,
				content: "world",
			})
			o.check(matchInlineMarkdownRule("say ~~nope~~")).deepEquals({
				tag: "S",
				matchStart: 4,
				matchEnd: 12,
				content: "nope",
			})
			o.check(matchInlineMarkdownRule("run `npm test`")).deepEquals({
				tag: "CODE",
				matchStart: 4,
				matchEnd: 14,
				content: "npm test",
			})
			o.check(matchInlineMarkdownRule("*italic*")).deepEquals({
				tag: "I",
				matchStart: 0,
				matchEnd: 8,
				content: "italic",
			})
			o.check(matchInlineMarkdownRule("a _note_")).deepEquals({
				tag: "I",
				matchStart: 2,
				matchEnd: 8,
				content: "note",
			})
			// False-positive guards
			o.check(matchInlineMarkdownRule("foo_bar_baz")).equals(null)
			o.check(matchInlineMarkdownRule("2 * 3 *")).equals(null)
			o.check(matchInlineMarkdownRule("** **")).equals(null)
		})

		o.test("matches inline Markdown links [label](url) while ignoring image syntax", function () {
			o.check(matchInlineMarkdownLink("Check [Tuta](https://tuta.com)")).deepEquals({
				matchStart: 6,
				matchEnd: 30,
				label: "Tuta",
				rawUrl: "https://tuta.com",
			})
			o.check(matchInlineMarkdownLink("[Mail](tuta.com)")).deepEquals({
				matchStart: 0,
				matchEnd: 16,
				label: "Mail",
				rawUrl: "tuta.com",
			})
			// Image syntax ![alt](url) must not match as link
			o.check(matchInlineMarkdownLink("![logo](https://tuta.com/logo.png)")).equals(null)
			o.check(matchInlineMarkdownLink("[](https://tuta.com)")).equals(null)
			o.check(matchInlineMarkdownLink("[Tuta](has space)")).equals(null)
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

		o.test("converts Markdown block shortcuts (#, -, >, ---) on Space/Enter", function () {
			// # + Space -> H1
			editor.setHTML('<div dir="auto">#</div>')
			setCursor(editor, editor.getDOM().firstChild!.firstChild!, 1)
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes("<h1")).equals(true)

			// - + Space -> UL
			editor.setHTML('<div dir="auto">-</div>')
			setCursor(editor, editor.getDOM().firstChild!.firstChild!, 1)
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes("<ul>")).equals(true)

			// > + Space -> Blockquote
			editor.setHTML('<div dir="auto">&gt;</div>')
			setCursor(editor, editor.getDOM().firstChild!.firstChild!, 1)
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes('<blockquote class="tutanota_quote">')).equals(true)

			// --- + Enter -> HR
			editor.setHTML('<div dir="auto">---</div>')
			setCursor(editor, editor.getDOM().firstChild!.firstChild!, 3)
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes("<hr>")).equals(true)
		})

		o.test("converts inline Markdown (**bold**, `code`) on Space", function () {
			editor.setHTML('<div dir="auto">Hello **Tuta**</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			setCursor(editor, textNode, textNode.textContent!.length)

			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes("<b>Tuta</b>")).equals(true)

			editor.setHTML('<div dir="auto">Use `git`</div>')
			const codeTextNode = editor.getDOM().firstChild!.firstChild!
			setCursor(editor, codeTextNode, codeTextNode.textContent!.length)

			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes("<code>git</code>")).equals(true)
		})

		o.test("converts inline Markdown link [label](url) on Space and blocks unsafe schemes", function () {
			editor.setHTML('<div dir="auto">Visit [Tuta Mail](tuta.com)</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			setCursor(editor, textNode, textNode.textContent!.length)

			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			const anchor = editor.getDOM().querySelector("a") as HTMLAnchorElement
			o.check(anchor != null).equals(true)
			o.check(anchor.getAttribute("href")).equals("https://tuta.com")
			o.check(anchor.textContent).equals("Tuta Mail")

			// Unsafe javascript: scheme must not be converted
			editor.setHTML('<div dir="auto">[Bad](javascript:alert(1))</div>')
			const unsafeNode = editor.getDOM().firstChild!.firstChild!
			setCursor(editor, unsafeNode, unsafeNode.textContent!.length)

			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			o.check(editor.getDOM().querySelector("a")).equals(null)
		})

		o.test("disables Markdown shortcuts when createsLists or markdownShortcutsEnabled is false", function () {
			editor.setMarkdownShortcutsEnabled(false)
			editor.setHTML('<div dir="auto">#</div>')
			setCursor(editor, editor.getDOM().firstChild!.firstChild!, 1)
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true }))
			o.check(editor.getHTML().includes("<h1")).equals(false)
		})

		o.test("pastes plain text without formatting on Ctrl+Shift+V", function () {
			editor.setHTML('<div dir="auto">Start </div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			setCursor(editor, textNode, textNode.textContent!.length)

			// Trigger Ctrl+Shift+V keydown then paste event carrying both HTML and plain text
			editor.getDOM().dispatchEvent(new KeyboardEvent("keydown", { key: "V", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))
			const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as unknown as ClipboardEvent
			Object.defineProperty(pasteEvent, "clipboardData", {
				value: {
					getData: (type: string) => (type === "text/plain" ? "Plain Text" : "<b>Bold HTML</b>"),
				},
			})
			editor.getDOM().dispatchEvent(pasteEvent)

			o.check(pasteEvent.defaultPrevented).equals(true)
			o.check(editor.getHTML().includes("Plain Text")).equals(true)
			o.check(editor.getHTML().includes("<b>Bold HTML</b>")).equals(false)
		})
	})
})
