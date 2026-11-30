import o from "@tutao/otest"
import m from "mithril"
import { isPasteableUrl, isSafeOpenableUrl, isValidLinkUrl, normalizeLinkUrl } from "../../../../src/ui/editor/LinkUtils.js"
import { LinkPopoverController } from "../../../../src/ui/editor/LinkPopover.js"
import { Editor } from "../../../../src/ui/editor/Editor.js"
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

o.spec("Modern Link UX", function () {
	o.spec("LinkUtils", function () {
		o.test("normalizes URLs, email addresses, template links, and blocks unsafe schemes", function () {
			o.check(normalizeLinkUrl("tuta.com", false)).equals("https://tuta.com")
			o.check(normalizeLinkUrl("https://tuta.com/mail", false)).equals("https://tuta.com/mail")
			o.check(normalizeLinkUrl("user@tuta.com", false)).equals("mailto:user@tuta.com")
			o.check(normalizeLinkUrl("{link}", false)).equals("{link}")
			o.check(normalizeLinkUrl("relative/path", true)).equals("relative/path")
			o.check(normalizeLinkUrl("javascript:alert(1)", false)).equals("")
			o.check(normalizeLinkUrl("javascript:alert(1)", true)).equals("")
			o.check(normalizeLinkUrl("data:text/html,hi", false)).equals("")
			o.check(normalizeLinkUrl("   ", false)).equals("")
		})

		o.test("validates link URLs and detects pasteable URLs", function () {
			o.check(isValidLinkUrl("https://tuta.com", false)).equals(true)
			o.check(isValidLinkUrl("", false)).equals(false)
			o.check(isValidLinkUrl("javascript:void(0)", false)).equals(false)

			o.check(isPasteableUrl("https://tuta.com/blog")).equals(true)
			o.check(isPasteableUrl("www.tuta.com")).equals(true)
			o.check(isPasteableUrl("mailto:hi@tuta.com")).equals(true)
			o.check(isPasteableUrl("not a url")).equals(false)
			o.check(isPasteableUrl("https://tuta.com extra words")).equals(false)
			o.check(isPasteableUrl("javascript:alert(1)")).equals(false)

			o.check(isSafeOpenableUrl("https://tuta.com")).equals(true)
			o.check(isSafeOpenableUrl("mailto:hi@tuta.com")).equals(true)
			o.check(isSafeOpenableUrl("tutatemplate:abc/def")).equals(false)
			o.check(isSafeOpenableUrl("javascript:alert(1)")).equals(false)
		})
	})

	o.spec("Editor link operations & inline popover", function () {
		let restoreGlobals: () => void
		let container: HTMLElement
		let editor: Editor

		o.before(function () {
			restoreGlobals = installDomGlobals()
			lang.init(en)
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

		o.test("creates, edits, and removes links preserving custom display text", function () {
			editor.setHTML('<div dir="auto">Click here</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode, 6, 10)

			// Create link with custom display text
			editor.applyLink("tuta.com", "Tuta Website")
			const anchor = editor.getDOM().querySelector("a") as HTMLAnchorElement
			o.check(anchor != null).equals(true)
			o.check(anchor.getAttribute("href")).equals("https://tuta.com")
			o.check(anchor.textContent).equals("Tuta Website")

			// Edit existing link URL and text
			editor.applyLink("https://app.tuta.com", "Tuta App", anchor)
			o.check(anchor.getAttribute("href")).equals("https://app.tuta.com")
			o.check(anchor.textContent).equals("Tuta App")

			// getActiveLink finds enclosing anchor
			selectTextInNode(editor, anchor.firstChild!, 1, 3)
			o.check(editor.getActiveLink()).equals(anchor)

			// Remove link keeps text content
			editor.removeLink(anchor)
			o.check(editor.getDOM().querySelector("a")).equals(null)
			o.check(editor.getHTML().includes("Tuta App")).equals(true)
		})

		o.test("auto-links selected text when pasting a plain URL", function () {
			editor.setHTML('<div dir="auto">Visit Tuta today</div>')
			const textNode = editor.getDOM().firstChild!.firstChild!
			selectTextInNode(editor, textNode, 6, 10) // selects "Tuta"

			const pasteEvent = new Event("paste", { bubbles: true, cancelable: true }) as unknown as ClipboardEvent
			Object.defineProperty(pasteEvent, "clipboardData", {
				value: {
					getData: (type: string) => (type === "text/plain" ? "https://tuta.com" : ""),
				},
			})

			editor.getDOM().dispatchEvent(pasteEvent)
			o.check(pasteEvent.defaultPrevented).equals(true)

			const anchor = editor.getDOM().querySelector("a") as HTMLAnchorElement
			o.check(anchor != null).equals(true)
			o.check(anchor.getAttribute("href")).equals("https://tuta.com")
			o.check(anchor.textContent).equals("Tuta")
		})

		o.test("shows inline link popover on link click and supports edit/remove/escape dismiss", function () {
			editor.setHTML('<div dir="auto"><a href="https://tuta.com">Tuta</a></div>')
			const anchor = editor.getDOM().querySelector("a") as HTMLAnchorElement

			anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
			const popover = document.body.querySelector(".rich-text-link-popover")
			o.check(popover != null).equals(true)
			o.check(popover!.textContent?.includes("https://tuta.com")).equals(true)

			// Escape dismisses the popover
			window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
			o.check(document.body.querySelector(".rich-text-link-popover")).equals(null)

			// Click link again and click Remove link button in popover
			anchor.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))
			const removeBtn = document.body.querySelector(`.rich-text-link-popover button[title="${lang.get("breakLink_action")}"]`) as HTMLButtonElement
			o.check(removeBtn != null).equals(true)
			removeBtn.click()

			o.check(document.body.querySelector(".rich-text-link-popover")).equals(null)
			o.check(editor.getDOM().querySelector("a")).equals(null)
			o.check(editor.getHTML().includes("Tuta")).equals(true)
		})

		o.test("LinkPopoverController invokes onEdit and cleans up portal on hide", function () {
			let editedAnchor = null as HTMLAnchorElement | null
			const controller = new LinkPopoverController({
				onEdit: (a) => {
					editedAnchor = a
				},
				onRemove: () => {},
			})
			const anchor = document.createElement("a")
			anchor.href = "https://tuta.com"
			anchor.textContent = "Tuta"
			document.body.appendChild(anchor)

			controller.show(anchor)
			o.check(controller.isVisible()).equals(true)

			const editBtn = document.body.querySelector(`.rich-text-link-popover button[title="${lang.get("edit_action")}"]`) as HTMLButtonElement
			o.check(editBtn != null).equals(true)
			editBtn.click()

			o.check(editedAnchor).equals(anchor)
			o.check(controller.isVisible()).equals(false)
			anchor.remove()
		})
	})
})
