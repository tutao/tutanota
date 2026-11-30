import o from "@tutao/otest"
import m from "mithril"
import { HtmlEditor, HtmlEditorMode } from "../../../../src/ui/editor/HtmlEditor.js"
import { HtmlSanitizerInterface, SanitizedFragment, SanitizedHTML } from "../../../../src/ui/utils/HtmlSanitizerInterface.js"
import { RichTextToolbar } from "../../../../src/ui/editor/RichTextToolbar.js"
import { ClientDetector } from "../../../../src/platform-kit/app-env/boot/ClientDetector.js"
import { lang } from "../../../../src/ui/utils/LanguageViewModel.js"
import en from "../../../../src/ui/translations/en.js"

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

function createStubSanitizer(): HtmlSanitizerInterface {
	return {
		sanitizeHTML(html: string): SanitizedHTML {
			return {
				html,
				blockedExternalContent: 0,
				inlineImageCids: [],
				links: [],
			}
		},
		sanitizeFragment(html: string): SanitizedFragment {
			const template = document.createElement("template")
			template.innerHTML = html
			return {
				fragment: template.content,
				blockedExternalContent: 0,
				inlineImageCids: [],
				links: [],
			}
		},
	}
}

o.spec("HtmlEditor", function () {
	let restoreGlobals: () => void
	let container: HTMLElement

	o.before(function () {
		restoreGlobals = installDomGlobals()
		ClientDetector.get().init("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36", "Linux")
		lang.init(en)
	})

	o.after(function () {
		restoreGlobals()
	})

	o.beforeEach(function () {
		container = document.createElement("div")
		document.body.appendChild(container)
	})

	o.afterEach(function () {
		m.render(container, null)
		container.remove()
	})

	o.test("tracks isEmpty live in WYSIWYG mode without requiring blur", async function () {
		const htmlEditor = new HtmlEditor(createStubSanitizer())
		m.render(container, m(htmlEditor))
		await htmlEditor.editor.initialized.promise

		o.check(htmlEditor.isEmpty()).equals(true)
		o.check(htmlEditor.getTrimmedValue()).equals("")

		htmlEditor.editor.setHTML('<div dir="auto">Typed content</div>')
		o.check(htmlEditor.isEmpty()).equals(false)
		o.check(htmlEditor.getTrimmedValue().includes("Typed content")).equals(true)

		htmlEditor.editor.setHTML('<div dir="auto"><br></div>')
		o.check(htmlEditor.isEmpty()).equals(true)
		o.check(htmlEditor.getTrimmedValue()).equals("")
	})

	o.test("tracks isEmpty and value live on input in HTML mode", function () {
		const htmlEditor = new HtmlEditor(createStubSanitizer()).setMode(HtmlEditorMode.HTML)
		m.render(container, m(htmlEditor))

		const textarea = container.querySelector("textarea") as HTMLTextAreaElement
		o.check(textarea != null).equals(true)
		o.check(htmlEditor.isEmpty()).equals(true)

		textarea.value = "<p>Hello</p>"
		textarea.dispatchEvent(new Event("input", { bubbles: true }))

		o.check(htmlEditor.isEmpty()).equals(false)
		o.check(htmlEditor.getValue()).equals("<p>Hello</p>")
		o.check(htmlEditor.getTrimmedValue()).equals("<p>Hello</p>")
	})

	o.test("preserves value when switching between WYSIWYG and HTML modes", async function () {
		const htmlEditor = new HtmlEditor(createStubSanitizer())
		htmlEditor.setValue('<div dir="auto">Roundtrip</div>')
		m.render(container, m(htmlEditor))
		await htmlEditor.editor.initialized.promise

		o.check(htmlEditor.getValue().includes("Roundtrip")).equals(true)

		htmlEditor.setMode(HtmlEditorMode.HTML)
		m.render(container, m(htmlEditor))

		const textarea = container.querySelector("textarea") as HTMLTextAreaElement
		o.check(textarea.value.includes("Roundtrip")).equals(true)

		textarea.value = '<div dir="auto">Edited in HTML</div>'
		textarea.dispatchEvent(new Event("input", { bubbles: true }))

		htmlEditor.setMode(HtmlEditorMode.WYSIWYG)
		m.render(container, m(htmlEditor))
		await htmlEditor.editor.initialized.promise

		o.check(htmlEditor.getValue().includes("Edited in HTML")).equals(true)
	})

	o.test("renders valid border classes when showBorders is enabled", async function () {
		const htmlEditor = new HtmlEditor(createStubSanitizer()).showBorders()
		m.render(container, m(htmlEditor))
		await htmlEditor.editor.initialized.promise

		const borderedEl = container.querySelector(".editor-border")
		o.check(borderedEl != null).equals(true)
		o.check(borderedEl!.classList.contains("border-radius")).equals(true)
	})

	o.test("applies latest setValue when called multiple times before initialization", async function () {
		const htmlEditor = new HtmlEditor(createStubSanitizer())
		htmlEditor.setValue('<div dir="auto">First</div>')
		htmlEditor.setValue('<div dir="auto">Second</div>')

		m.render(container, m(htmlEditor))
		await htmlEditor.editor.initialized.promise

		o.check(htmlEditor.getValue().includes("Second")).equals(true)
		o.check(htmlEditor.getValue().includes("First")).equals(false)
	})

	o.test("RichTextToolbar respects fontSizeEnabled, removeFormattingEnabled, and alignmentEnabled independently", async function () {
		const htmlEditor = new HtmlEditor(createStubSanitizer())
		m.render(container, m(htmlEditor))
		await htmlEditor.editor.initialized.promise

		const toolbarContainer = document.createElement("div")
		document.body.appendChild(toolbarContainer)

		m.render(
			toolbarContainer,
			m(RichTextToolbar, {
				editor: htmlEditor.editor,
				fontSizeEnabled: false,
				alignmentEnabled: false,
			}),
		)

		const labels = Array.from(toolbarContainer.querySelectorAll("button")).map((b) => b.getAttribute("title") ?? b.getAttribute("aria-label") ?? "")
		// Remove formatting button must remain visible when fontSizeEnabled is false
		o.check(labels.some((l) => l.startsWith(lang.get("removeFormatting_action")))).equals(true)
		o.check(labels.some((l) => l === lang.get("formatTextFontSize_msg"))).equals(false)
		o.check(labels.some((l) => l === lang.get("formatTextAlignment_msg"))).equals(false)

		// Toolbar prevents mousedown default so clicks do not blur the editor
		const toolbarRoot = toolbarContainer.firstElementChild as HTMLElement
		const mousedownEvent = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
		toolbarRoot.dispatchEvent(mousedownEvent)
		o.check(mousedownEvent.defaultPrevented).equals(true)

		// removeFormattingEnabled: false hides remove formatting while keeping font size
		m.render(
			toolbarContainer,
			m(RichTextToolbar, {
				editor: htmlEditor.editor,
				removeFormattingEnabled: false,
			}),
		)
		const labels2 = Array.from(toolbarContainer.querySelectorAll("button")).map((b) => b.getAttribute("title") ?? b.getAttribute("aria-label") ?? "")
		o.check(labels2.some((l) => l.startsWith(lang.get("removeFormatting_action")))).equals(false)
		o.check(labels2.some((l) => l === lang.get("formatTextFontSize_msg"))).equals(true)

		m.render(toolbarContainer, null)
		toolbarContainer.remove()
	})
})
