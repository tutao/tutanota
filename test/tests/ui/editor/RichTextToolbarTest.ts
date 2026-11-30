import o from "@tutao/otest"
import m from "mithril"
import { Editor } from "../../../../src/ui/editor/Editor.js"
import {
	computeVisibleItemCount,
	FONT_SIZE_PRESETS,
	formatShortcutTooltip,
	getFontSizeOptions,
	RichTextToolbar,
} from "../../../../src/ui/editor/RichTextToolbar.js"
import { normalizeHexColor } from "../../../../src/ui/editor/HtmlFormatUtils.js"
import { TablePickerDropdown } from "../../../../src/ui/editor/TablePickerDropdown.js"
import { EmojiPickerDropdown } from "../../../../src/ui/editor/EmojiPickerDropdown.js"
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

function createFragmentSanitizer() {
	return (html: string): DocumentFragment => {
		const template = document.createElement("template")
		template.innerHTML = html
		return template.content
	}
}

o.spec("RichTextToolbar", function () {
	o.spec("formatShortcutTooltip", function () {
		o.test("formats Ctrl shortcuts on non-Apple platforms", function () {
			o.check(formatShortcutTooltip("Bold", { ctrlOrCmd: true, key: "B" }, false)).equals("Bold (Ctrl + B)")
			o.check(formatShortcutTooltip("Bulleted list", { ctrlOrCmd: true, shift: true, key: "8" }, false)).equals("Bulleted list (Ctrl + Shift + 8)")
		})

		o.test("formats Command/Shift symbols on Apple platforms", function () {
			o.check(formatShortcutTooltip("Bold", { ctrlOrCmd: true, key: "B" }, true)).equals("Bold (⌘ + B)")
			o.check(formatShortcutTooltip("Bulleted list", { ctrlOrCmd: true, shift: true, key: "8" }, true)).equals("Bulleted list (⌘ + ⇧ + 8)")
		})
	})

	o.spec("getFontSizeOptions", function () {
		o.test("returns preset sizes when active size is a preset", function () {
			o.check(getFontSizeOptions(16)).deepEquals([...FONT_SIZE_PRESETS])
		})

		o.test("inserts non-preset active size in sorted order", function () {
			const options = getFontSizeOptions(15)
			o.check(options.includes(15)).equals(true)
			o.check(options.indexOf(15)).equals(options.indexOf(14) + 1)
			o.check(options.length).equals(FONT_SIZE_PRESETS.length + 1)
		})
	})

	o.spec("computeVisibleItemCount", function () {
		const items = [
			{ group: "format", estimatedWidth: 30 },
			{ group: "format", estimatedWidth: 30 },
			{ group: "typography", estimatedWidth: 48 },
			{ group: "lists", estimatedWidth: 30 },
			{ group: "clear", estimatedWidth: 30 },
		]

		o.test("returns all items when everything fits or width is unknown", function () {
			o.check(computeVisibleItemCount(0, items)).equals(5)
			o.check(computeVisibleItemCount(500, items)).equals(5)
		})

		o.test("reserves overflow button space and splits cleanly on narrow widths", function () {
			// 2 format buttons (30 + 2 + 30 = 62) + overflow (30 + 2 = 32) = 94; adding divider+gap (11) + 48 = 153
			o.check(computeVisibleItemCount(120, items)).equals(2)
			// Too narrow for even one item + overflow button (30 + 32 = 62)
			o.check(computeVisibleItemCount(50, items)).equals(0)
		})
	})

	o.spec("DOM, accessibility, and overflow", function () {
		let restoreGlobals: () => void
		let editorContainer: HTMLElement
		let toolbarContainer: HTMLElement
		let editor: Editor

		o.before(function () {
			restoreGlobals = installDomGlobals()
			lang.init(en)
		})

		o.after(function () {
			restoreGlobals()
		})

		o.beforeEach(async function () {
			ClientDetector.get().init("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36", "Linux")
			editorContainer = document.createElement("div")
			toolbarContainer = document.createElement("div")
			document.body.appendChild(editorContainer)
			document.body.appendChild(toolbarContainer)
			editor = new Editor(200, createFragmentSanitizer(), null)
			m.render(editorContainer, m(editor))
			await editor.initialized.promise
		})

		o.afterEach(function () {
			m.render(toolbarContainer, null)
			m.render(editorContainer, null)
			toolbarContainer.remove()
			editorContainer.remove()
		})

		o.test("renders role=toolbar with grouped dividers, block style pill, and active font size indicator", function () {
			m.render(toolbarContainer, m(RichTextToolbar, { editor }))

			const toolbar = toolbarContainer.querySelector('[role="toolbar"]') as HTMLElement
			o.check(toolbar != null).equals(true)
			o.check(toolbar.getAttribute("aria-orientation")).equals("horizontal")

			const dividers = toolbar.querySelectorAll('[role="separator"]')
			// 7 non-empty groups (history | typography | format | paragraph | insert | extra | clear) => 6 dividers
			o.check(dividers.length).equals(6)

			const pills = Array.from(toolbar.querySelectorAll<HTMLButtonElement>(".rich-text-toolbar-pill"))
			o.check(pills[0].textContent?.trim()).equals("Normal")
			o.check(pills[1].textContent?.trim()).equals("Default")
			o.check(pills[2].textContent?.trim()).equals("16")

			// Updating editor styles reflects live in the toolbar pills
			editor.styles.blockType = "h2"
			editor.styles.fontFamily = "Georgia, serif"
			editor.styles.fontSize = 24
			m.render(toolbarContainer, m(RichTextToolbar, { editor }))
			o.check(pills[0].textContent?.trim()).equals("H2")
			o.check(pills[1].textContent?.trim()).equals("Serif")
			o.check(pills[2].textContent?.trim()).equals("24")
		})

		o.test("normalizes rgb and short hex colors for color picker matching", function () {
			o.check(normalizeHexColor("#f0a")).equals("#ff00aa")
			o.check(normalizeHexColor("rgb(204, 0, 0)")).equals("#cc0000")
			o.check(normalizeHexColor(null)).equals(null)
		})

		o.test("uses platform-aware shortcut tooltips for macOS vs Linux", function () {
			m.render(toolbarContainer, m(RichTextToolbar, { editor }))
			const boldLinux = Array.from(toolbarContainer.querySelectorAll("button")).find((b) =>
				b.title.startsWith(lang.get("formatTextBold_msg")),
			) as HTMLButtonElement
			o.check(boldLinux != null).equals(true)
			o.check(boldLinux.title.includes("(Ctrl + B)")).equals(true)

			ClientDetector.get().init("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36", "MacIntel")
			m.render(toolbarContainer, m(RichTextToolbar, { editor }))
			const boldMac = Array.from(toolbarContainer.querySelectorAll("button")).find((b) =>
				b.title.startsWith(lang.get("formatTextBold_msg")),
			) as HTMLButtonElement
			o.check(boldMac != null).equals(true)
			o.check(boldMac.title.includes("(⌘ + B)")).equals(true)
		})

		o.test("supports roving tabindex over enabled buttons with ArrowRight, ArrowLeft, Home, End, and Escape", function () {
			m.render(toolbarContainer, m(RichTextToolbar, { editor }))
			const toolbar = toolbarContainer.querySelector('[role="toolbar"]') as HTMLElement
			const disabledButtons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>("button[disabled]"))
			o.check(disabledButtons.length).equals(2)
			for (const btn of disabledButtons) {
				o.check(btn.getAttribute("tabindex")).equals("-1")
			}

			const buttons = Array.from(toolbar.querySelectorAll<HTMLButtonElement>("button:not([disabled])"))

			o.check(buttons.length > 3).equals(true)
			o.check(buttons[0].getAttribute("tabindex")).equals("0")
			o.check(buttons[1].getAttribute("tabindex")).equals("-1")

			// ArrowRight moves focus to button 1
			buttons[0].focus()
			buttons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
			o.check(document.activeElement).equals(buttons[1])
			o.check(buttons[0].getAttribute("tabindex")).equals("-1")
			o.check(buttons[1].getAttribute("tabindex")).equals("0")

			// End moves focus to last button
			buttons[1].dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true }))
			o.check(document.activeElement).equals(buttons[buttons.length - 1])

			// ArrowRight wraps back to first button
			buttons[buttons.length - 1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }))
			o.check(document.activeElement).equals(buttons[0])

			// ArrowLeft wraps to last button
			buttons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true }))
			o.check(document.activeElement).equals(buttons[buttons.length - 1])

			// Home returns to first button
			buttons[buttons.length - 1].dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true }))
			o.check(document.activeElement).equals(buttons[0])

			// Escape returns focus to the editor
			buttons[0].dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }))
			o.check(document.activeElement).equals(editor.domElement)
		})

		o.test("collapses overflowing items into a More button when container width is constrained", function () {
			let resizeCallback = null as ((entries: Array<{ contentRect: { width: number } }>) => void) | null
			const originalResizeObserver = (globalThis as Record<string, unknown>).ResizeObserver
			;(globalThis as Record<string, unknown>).ResizeObserver = class MockResizeObserver {
				constructor(cb: (entries: Array<{ contentRect: { width: number } }>) => void) {
					resizeCallback = cb
				}
				observe() {}
				disconnect() {}
			}

			try {
				m.render(toolbarContainer, m(RichTextToolbar, { editor }))
				// Initially full toolbar (no More button)
				o.check(toolbarContainer.querySelector(`button[title="${lang.get("more_label")}"]`)).equals(null)

				// Simulate narrow viewport (150px)
				resizeCallback?.([{ contentRect: { width: 150 } }])
				m.render(toolbarContainer, m(RichTextToolbar, { editor }))

				const moreButton = toolbarContainer.querySelector(`button[title="${lang.get("more_label")}"]`)
				o.check(moreButton != null).equals(true)
				const visibleButtons = toolbarContainer.querySelectorAll("button")
				o.check(visibleButtons.length < 10).equals(true)
			} finally {
				if (originalResizeObserver === undefined) {
					delete (globalThis as Record<string, unknown>).ResizeObserver
				} else {
					;(globalThis as Record<string, unknown>).ResizeObserver = originalResizeObserver
				}
			}
		})

		o.test(
			"does not stretch vertically in column flex containers and renders the table and emoji pickers without zero-height dropdown-panel class",
			function () {
				m.render(toolbarContainer, m(RichTextToolbar, { editor }))
				const toolbarRoot = toolbarContainer.firstElementChild as HTMLElement
				o.check(toolbarRoot.classList.contains("flex-grow")).equals(false)
				o.check(toolbarRoot.classList.contains("rich-text-toolbar-container")).equals(true)

				const origin = { top: 40, bottom: 70, left: 20, right: 50, width: 30, height: 30 }
				const pickerContainer = document.createElement("div")
				document.body.appendChild(pickerContainer)

				try {
					const tablePicker = new TablePickerDropdown(origin, { onSelect: () => {} })
					m.render(pickerContainer, m(tablePicker))
					const tablePanel = pickerContainer.firstElementChild as HTMLElement
					o.check(tablePanel.classList.contains("dropdown-panel")).equals(false)
					o.check(tablePanel.classList.contains("rich-text-popover-panel")).equals(true)

					const emojiPicker = new EmojiPickerDropdown(origin, { onSelect: () => {} })
					m.render(pickerContainer, m(emojiPicker))
					const emojiPanel = pickerContainer.firstElementChild as HTMLElement
					o.check(emojiPanel.classList.contains("dropdown-panel")).equals(false)
					o.check(emojiPanel.classList.contains("rich-text-popover-panel")).equals(true)
				} finally {
					m.render(pickerContainer, null)
					pickerContainer.remove()
				}
			},
		)
	})
})
