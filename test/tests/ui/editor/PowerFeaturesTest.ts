import o from "@tutao/otest"
import m from "mithril"
import { Editor } from "../../../../src/ui/editor/Editor.js"
import { HtmlEditor, HtmlEditorMode } from "../../../../src/ui/editor/HtmlEditor.js"
import {
	applySkinTone,
	EMOJI_CATALOG,
	filterEmojis,
	findEmojiByShortcode,
	getRecentEmojis,
	matchEmojiShortcodeTrigger,
	recordRecentEmoji,
	resetRecentEmojis,
	searchEmojiShortcodes,
	setSelectedSkinTone,
} from "../../../../src/ui/editor/EmojiPickerDropdown.js"
import { filterSlashCommands, matchSlashCommandTrigger } from "../../../../src/ui/editor/SlashCommandMenu.js"
import { isValidHexColor } from "../../../../src/ui/editor/HtmlFormatUtils.js"
import {
	findTextAreaMatches,
	findTextMatches,
	replaceAllInString,
	replaceAllTextMatches,
	replaceTextMatch,
} from "../../../../src/ui/editor/FindReplaceUtils.js"
import { applyTextAreaIndent, formatHtmlSource } from "../../../../src/ui/editor/HtmlFormatUtils.js"
import { HtmlSanitizerInterface } from "../../../../src/ui/utils/HtmlSanitizerInterface.js"
import { lang } from "../../../../src/ui/utils/LanguageViewModel.js"
import en from "../../../../src/ui/translations/en.js"

const DOM_GLOBAL_KEYS = [
	"Node",
	"Element",
	"HTMLElement",
	"HTMLLIElement",
	"HTMLInputElement",
	"HTMLTextAreaElement",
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

function createMockSanitizer(): HtmlSanitizerInterface {
	return {
		sanitizeHTML: (html: string) => ({ html, blockedExternalContent: 0, inlineImageCids: [], links: [] }),
		sanitizeFragment: (html: string) => ({
			fragment: createFragmentSanitizer()(html),
			blockedExternalContent: 0,
			inlineImageCids: [],
			links: [],
		}),
	}
}

o.spec("Power Features", function () {
	o.spec("EmojiPickerDropdown helpers", function () {
		o.beforeEach(function () {
			resetRecentEmojis()
		})

		o.test("filters emojis by keyword search and category", function () {
			const rocketMatches = filterEmojis("launch ship")
			o.check(rocketMatches.some((e) => e.emoji === "🚀")).equals(true)

			const gestureMatches = filterEmojis("", "gestures")
			o.check(gestureMatches.length > 0).equals(true)
			o.check(gestureMatches.every((e) => e.category === "gestures")).equals(true)
		})

		o.test("records recent emojis in MRU order without duplicates", function () {
			recordRecentEmoji("👍")
			recordRecentEmoji("🚀")
			recordRecentEmoji("👍")
			o.check([...getRecentEmojis()]).deepEquals(["👍", "🚀"])

			const recentEntries = filterEmojis("", "recent")
			o.check(recentEntries.map((e) => e.emoji)).deepEquals(["👍", "🚀"])
		})

		o.test("matches :emoji shortcode triggers and ignores URLs, times, and mid-word colons", function () {
			o.check(matchEmojiShortcodeTrigger(":roc")).deepEquals({
				kind: "suggest",
				query: "roc",
				matchStart: 0,
				matchEnd: 4,
			})
			o.check(matchEmojiShortcodeTrigger("Launch :rocket:")).deepEquals({
				kind: "complete",
				query: "rocket",
				matchStart: 7,
				matchEnd: 15,
			})
			o.check(matchEmojiShortcodeTrigger("(:+1")).deepEquals({
				kind: "suggest",
				query: "+1",
				matchStart: 1,
				matchEnd: 4,
			})
			o.check(matchEmojiShortcodeTrigger(":v:")).deepEquals({
				kind: "complete",
				query: "v",
				matchStart: 0,
				matchEnd: 3,
			})

			// False positives that must never trigger
			o.check(matchEmojiShortcodeTrigger(":r")).equals(null)
			o.check(matchEmojiShortcodeTrigger("https://tuta.com")).equals(null)
			o.check(matchEmojiShortcodeTrigger("Meet at 12:30")).equals(null)
			o.check(matchEmojiShortcodeTrigger("foo:bar")).equals(null)
			o.check(matchEmojiShortcodeTrigger("foo:rocket:")).equals(null)
		})

		o.test("resolves exact shortcodes, aliases, and ranked prefix searches", function () {
			o.check(findEmojiByShortcode("rocket")?.emoji).equals("🚀")
			o.check(findEmojiByShortcode("+1")?.emoji).equals("👍")
			o.check(findEmojiByShortcode("PARTY")?.emoji).equals("🎉")
			o.check(findEmojiByShortcode("nonexistent_code")).equals(null)

			const thumbMatches = searchEmojiShortcodes("thu")
			o.check(thumbMatches.slice(0, 2).map((e) => e.shortcode)).deepEquals(["thumbsup", "thumbsdown"])
		})

		o.test("provides full categorized emoji dataset and applies skin-tone modifiers cleanly", function () {
			o.check(EMOJI_CATALOG.length >= 450).equals(true)
			for (const cat of ["smileys", "gestures", "nature", "food", "travel", "activities", "objects", "symbols", "flags"] as const) {
				o.check(filterEmojis("", cat).length > 0).equals(true)
			}

			const thumbsUp = findEmojiByShortcode("thumbsup")!
			const victory = findEmojiByShortcode("v")!
			const rocket = findEmojiByShortcode("rocket")!
			o.check(applySkinTone(thumbsUp, "\u{1F3FD}")).equals("👍🏽")
			o.check(applySkinTone(victory, "\u{1F3FD}")).equals("✌🏽")
			o.check(applySkinTone(rocket, "\u{1F3FD}")).equals("🚀")

			recordRecentEmoji("👍🏽")
			o.check(filterEmojis("", "recent")[0]?.emoji).equals("👍🏽")
			setSelectedSkinTone("")
		})
	})

	o.spec("FindReplaceUtils", function () {
		let restoreGlobals: () => void

		o.before(function () {
			restoreGlobals = installDomGlobals()
		})

		o.after(function () {
			restoreGlobals()
		})

		o.test("finds matches across inline tags without crossing block boundaries", function () {
			const root = document.createElement("div")
			root.innerHTML = "<div><b>Hel</b>lo world</div><div>lo again</div>"

			const matches = findTextMatches(root, "hello")
			o.check(matches.length).equals(1)
			o.check(matches[0].startNode.data).equals("Hel")
			o.check(matches[0].endNode.data).equals("lo world")

			// Case-sensitive search respects casing
			o.check(findTextMatches(root, "hello", { caseSensitive: true }).length).equals(0)
			o.check(findTextMatches(root, "Hello", { caseSensitive: true }).length).equals(1)

			// Must not match across separate <div> blocks
			o.check(findTextMatches(root, "worldlo").length).equals(0)
		})

		o.test("replaces single match and all matches cleanly", function () {
			const root = document.createElement("div")
			root.innerHTML = "<div>Alpha beta Alpha</div><div>alpha gamma</div>"

			const matches = findTextMatches(root, "alpha")
			o.check(matches.length).equals(3)

			replaceTextMatch(matches[0], "First")
			o.check(root.textContent).equals("First beta Alphaalpha gamma")

			const count = replaceAllTextMatches(root, "alpha", "Omega")
			o.check(count).equals(2)
			o.check(root.textContent).equals("First beta OmegaOmega gamma")
		})

		o.test("finds and replaces matches in plain strings for HTML source mode", function () {
			const matches = findTextAreaMatches("<p>Foo</p><p>foo</p>", "foo")
			o.check(matches).deepEquals([
				{ start: 3, end: 6 },
				{ start: 13, end: 16 },
			])

			const replaced = replaceAllInString("<p>Foo</p><p>foo</p>", "foo", "bar")
			o.check(replaced.count).equals(2)
			o.check(replaced.value).equals("<p>bar</p><p>bar</p>")
		})
	})

	o.spec("HtmlFormatUtils", function () {
		o.test("formats nested block HTML with 2-space indentation while preserving inline tags and pre", function () {
			const input = "<div><h1>Title</h1><p>Hello <b>world</b></p><pre>  keep\n    indent</pre></div>"
			const formatted = formatHtmlSource(input)
			o.check(formatted).equals(
				["<div>", "  <h1>", "    Title", "  </h1>", "  <p>", "    Hello <b>world</b>", "  </p>", "  <pre>  keep\n    indent</pre>", "</div>"].join(
					"\n",
				),
			)
		})

		o.test("indents and outdents textarea selections with Tab / Shift+Tab", function () {
			const inserted = applyTextAreaIndent("<div></div>", 5, 5, false)
			o.check(inserted.value).equals("<div>  </div>")
			o.check(inserted.selectionStart).equals(7)

			const multi = "line1\nline2\nline3"
			const indented = applyTextAreaIndent(multi, 0, multi.length, false)
			o.check(indented.value).equals("  line1\n  line2\n  line3")

			const outdented = applyTextAreaIndent(indented.value, 0, indented.value.length, true)
			o.check(outdented.value).equals(multi)
		})
	})

	o.spec("Editor and HtmlEditor integration", function () {
		let restoreGlobals: () => void
		let container: HTMLElement

		o.before(function () {
			restoreGlobals = installDomGlobals()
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

		o.test("HtmlEditor opens inline Find & Replace bar and replaces text in WYSIWYG mode", async function () {
			const htmlEditor = new HtmlEditor(createMockSanitizer()).setValue("<div>hello world hello</div>")
			m.render(container, m(htmlEditor))
			await htmlEditor.editor.initialized.promise

			htmlEditor.openFindReplace(true)
			m.render(container, m(htmlEditor))
			o.check(htmlEditor.isFindReplaceOpen()).equals(true)

			const findInput = container.querySelector(`input[aria-label="${lang.get("search_label")}"]`) as HTMLInputElement
			const replaceInput = container.querySelector(`input[aria-label="${lang.get("editorReplace_action")}"]`) as HTMLInputElement
			o.check(findInput != null).equals(true)
			o.check(replaceInput != null).equals(true)

			findInput.value = "hello"
			findInput.dispatchEvent(new InputEvent("input", { bubbles: true }))
			m.render(container, m(htmlEditor))
			o.check(container.querySelector(".rich-text-find-count")?.textContent).equals("1 / 2")

			replaceInput.value = "hi"
			replaceInput.dispatchEvent(new InputEvent("input", { bubbles: true }))
			m.render(container, m(htmlEditor))

			const replaceAllBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === "All") as HTMLButtonElement
			o.check(replaceAllBtn != null).equals(true)
			replaceAllBtn.click()
			m.render(container, m(htmlEditor))
			o.check(htmlEditor.editor.domElement?.textContent).equals("hi world hi")

			htmlEditor.closeFindReplace()
			m.render(container, m(htmlEditor))
			o.check(htmlEditor.isFindReplaceOpen()).equals(false)
		})

		o.test("HtmlEditor formats HTML source and handles Tab indentation in HTML mode", function () {
			const htmlEditor = new HtmlEditor(createMockSanitizer()).setMode(HtmlEditorMode.HTML).setValue("<div><p>Hi</p></div>")
			m.render(container, m(htmlEditor))

			const textarea = container.querySelector("textarea") as HTMLTextAreaElement
			o.check(textarea != null).equals(true)

			const formatBtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Format HTML") as HTMLButtonElement
			o.check(formatBtn != null).equals(true)
			formatBtn.click()
			m.render(container, m(htmlEditor))
			o.check(textarea.value).equals("<div>\n  <p>\n    Hi\n  </p>\n</div>")

			textarea.setSelectionRange(0, 0)
			textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }))
			o.check(textarea.value.startsWith("  <div>")).equals(true)
		})

		o.test("standalone Editor opens and closes floating Find & Replace overlay", async function () {
			const editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(container, m(editor))
			await editor.initialized.promise
			editor.setHTML("<div>Find me here</div>")

			editor.openFindReplace(false)
			o.check(document.body.querySelector(".rich-text-find-overlay") != null).equals(true)

			editor.closeFindReplace()
			o.check(document.body.querySelector(".rich-text-find-overlay")).equals(null)
		})

		o.test("converts completed :shortcode: inline on input and skips inside code", async function () {
			resetRecentEmojis()
			const editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(container, m(editor))
			await editor.initialized.promise

			editor.setHTML("<div>Ship it :rocket:</div>")
			const textNode = editor.domElement!.querySelector("div")!.firstChild as Text
			const range = document.createRange()
			range.setStart(textNode, textNode.data.length)
			range.collapse(true)
			editor.setSelection(range)
			editor.notifyInput()

			o.check(editor.domElement?.textContent).equals("Ship it 🚀")
			o.check(getRecentEmojis().includes("🚀")).equals(true)

			// Must not convert inside <code>
			editor.setHTML("<div><code>:rocket:</code></div>")
			const codeText = editor.domElement!.querySelector("code")!.firstChild as Text
			const codeRange = document.createRange()
			codeRange.setStart(codeText, codeText.data.length)
			codeRange.collapse(true)
			editor.setSelection(codeRange)
			editor.notifyInput()

			o.check(editor.domElement?.querySelector("code")?.textContent).equals(":rocket:")
		})

		o.test("shows :emoji autocomplete popup with ArrowDown/Enter selection and Escape dismissal", async function () {
			const editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(container, m(editor))
			await editor.initialized.promise

			editor.setHTML("<div>Looks :thu</div>")
			const textNode = editor.domElement!.querySelector("div")!.firstChild as Text
			const range = document.createRange()
			range.setStart(textNode, textNode.data.length)
			range.collapse(true)
			editor.setSelection(range)
			editor.notifyInput()

			const popup = document.body.querySelector(".rich-text-emoji-autocomplete")
			o.check(popup != null).equals(true)
			const options = popup!.querySelectorAll(".rich-text-emoji-autocomplete-item")
			o.check(options.length >= 2).equals(true)
			o.check(options[0].classList.contains("selected")).equals(true)

			// Move to second option (:thumbsdown:) and press Enter
			editor.domElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))
			o.check(document.body.querySelectorAll(".rich-text-emoji-autocomplete-item")[1].classList.contains("selected")).equals(true)

			editor.domElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
			o.check(document.body.querySelector(".rich-text-emoji-autocomplete")).equals(null)
			o.check(editor.domElement?.textContent).equals("Looks 👎")

			// Re-open with :roc and dismiss with Escape without replacing
			editor.setHTML("<div>Ready :roc</div>")
			const textNode2 = editor.domElement!.querySelector("div")!.firstChild as Text
			const range2 = document.createRange()
			range2.setStart(textNode2, textNode2.data.length)
			range2.collapse(true)
			editor.setSelection(range2)
			editor.notifyInput()

			o.check(document.body.querySelector(".rich-text-emoji-autocomplete") != null).equals(true)
			editor.domElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
			o.check(document.body.querySelector(".rich-text-emoji-autocomplete")).equals(null)
			o.check(editor.domElement?.textContent).equals("Ready :roc")
		})

		o.test("opens / slash command menu, executes heading command, and ignores mid-sentence slashes", async function () {
			o.check(matchSlashCommandTrigger("/h2")).deepEquals({ query: "h2" })
			o.check(matchSlashCommandTrigger("/")).deepEquals({ query: "" })
			o.check(matchSlashCommandTrigger("and/or")).equals(null)
			o.check(matchSlashCommandTrigger("https://tuta.com")).equals(null)
			o.check(filterSlashCommands("tab").some((c) => c.id === "table")).equals(true)
			o.check(isValidHexColor("#1155cc")).equals(true)
			o.check(isValidHexColor("#xyz")).equals(false)

			const editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(container, m(editor))
			await editor.initialized.promise

			editor.setHTML("<div>/h2</div>")
			const textNode = editor.domElement!.querySelector("div")!.firstChild as Text
			const range = document.createRange()
			range.setStart(textNode, textNode.data.length)
			range.collapse(true)
			editor.setSelection(range)
			editor.notifyInput()

			o.check(document.body.querySelector(".rich-text-slash-menu") != null).equals(true)
			editor.domElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
			o.check(document.body.querySelector(".rich-text-slash-menu")).equals(null)
			o.check(editor.domElement?.querySelector("h2") != null).equals(true)
		})

		o.test("shows floating selection toolbar on text selection and toggles bold", async function () {
			const editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(container, m(editor))
			await editor.initialized.promise

			editor.setHTML("<div>Hello selection</div>")
			const textNode = editor.domElement!.querySelector("div")!.firstChild as Text
			editor.focus()
			const range = document.createRange()
			range.setStart(textNode, 0)
			range.setEnd(textNode, 5)
			editor.setSelection(range)
			editor.domElement!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }))

			const bubble = document.body.querySelector(".rich-text-selection-toolbar")
			o.check(bubble != null).equals(true)
			const boldBtn = bubble!.querySelector(`button[aria-label="${lang.get("formatTextBold_msg")}"]`) as HTMLButtonElement
			o.check(boldBtn != null).equals(true)
			boldBtn.click()
			o.check(editor.domElement?.querySelector("b")?.textContent).equals("Hello")

			editor.domElement!.dispatchEvent(new Event("blur"))
			o.check(document.body.querySelector(".rich-text-selection-toolbar")).equals(null)
		})

		o.test("supports Ctrl+Alt+1 heading shortcut, Enter to exit empty heading, and clearing inline style color", async function () {
			const editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(container, m(editor))
			await editor.initialized.promise

			editor.setHTML("<div>Heading line</div>")
			const textNode = editor.domElement!.querySelector("div")!.firstChild as Text
			const range = document.createRange()
			range.setStart(textNode, 0)
			range.collapse(true)
			editor.setSelection(range)

			editor.domElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "1", ctrlKey: true, altKey: true, bubbles: true, cancelable: true }))
			o.check(editor.domElement?.querySelector("h1") != null).equals(true)

			// Pressing Enter inside an empty heading resets it to normal div
			editor.setHTML("<h1><br></h1>")
			const h1 = editor.domElement!.querySelector("h1")!
			const h1Range = document.createRange()
			h1Range.setStart(h1, 0)
			h1Range.collapse(true)
			editor.setSelection(h1Range)
			editor.domElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
			o.check(editor.domElement?.querySelector("h1")).equals(null)

			// Clearing text color also strips inline style.color when Squire's .color class was stripped on reload
			editor.setHTML('<div><span style="color: rgb(204, 0, 0);">Colored</span></div>')
			const spanText = editor.domElement!.querySelector("span")!.firstChild as Text
			const colorRange = document.createRange()
			colorRange.setStart(spanText, 0)
			colorRange.setEnd(spanText, spanText.data.length)
			editor.setSelection(colorRange)
			editor.setTextColor(null)
			o.check(editor.domElement?.querySelector("span")?.style.color ?? "").equals("")
		})
	})
})
