import type { TranslationKey } from "./LanguageViewModel"
import { EnvProvider } from "../../platform-kit/app-env"
import { isNotNull, lazy, mod, Nullable } from "../../platform-kit/utils"
import m from "mithril"
import { Keys } from "./KeyboardKeys"
import { TypeChecks } from "../../platform-kit/app-env/TsTypeChecks"

EnvProvider.assertMainOrNodeBoot()
export const TABBABLE = "button, input, textarea, div[contenteditable='true'], [tabindex='0'], a, [role=button], [role=input]"
export type KeyPress = {
	key: string

	/** On Apple devices, this is command; on all other platforms, this is control */
	ctrlOrCmd: boolean

	/** Control on all platforms; should not be combined with ctrlOrCmd */
	ctrl: boolean

	/** Shift on all platforms */
	shift: boolean

	/** Alt on all platforms */
	alt: boolean

	/** Meta is the Windows, Command, or a dedicated meta key depending on platform; should not be combined with ctrlOrCmd */
	meta: boolean
}
export type Key = {
	code: string
	name: string
}

/**
 * Convert the keyboard event into a key press
 * @param event event to convert
 */
export function keyboardEventToKeyPress(event: KeyboardEvent): KeyPress {
	const ctrlOrCmd = EnvProvider.get().isAppleDevice() ? event.metaKey : event.ctrlKey

	let key = fixWaylandKeyIssue(event)

	return {
		key,
		ctrlOrCmd,
		shift: event.shiftKey,
		alt: event.altKey,

		// Ignore these modifiers if ctrlOrCmd is set, as it will otherwise cause either both ctrl/ctrlOrCmd to be set or meta/ctrlOrCmd to be set, which will
		// make the shortcut not fire
		ctrl: !ctrlOrCmd && event.ctrlKey,
		meta: !ctrlOrCmd && event.metaKey,
	}
}

/**
 * XWayland can sometimes lose the keycode-to-string mapping, resulting in "Unidentified" keys
 */
function fixWaylandKeyIssue(event: KeyboardEvent) {
	let key = event.key
	if (event.key === "Unidentified" && event.keyCode) {
		key = String.fromCharCode(event.keyCode)
	}
	return key
}

/**
 * @return false, if the default action should be aborted
 */
export type keyHandler = (key: KeyPress) => boolean

export function useKeyHandler(e: KeyboardEvent, onKey: keyHandler | undefined): boolean {
	// keydown is used to cancel certain keypresses of the user (mainly needed for the BubbleTextField)
	const key = keyboardEventToKeyPress(e)
	return onKey != null ? onKey(key) : true
}

export interface Shortcut {
	// key to use (the code/name is important here)
	key: Key

	// set to true to include a modifier, false or undefined to not
	ctrlOrCmd?: boolean
	ctrl?: boolean
	alt?: boolean
	shift?: boolean
	meta?: boolean
	enabled?: lazy<boolean>

	// must return true, if preventDefault should not be invoked
	exec(key: KeyPress, e?: Event): boolean | void

	// displayed to the user in the help screen
	help: TranslationKey
}

function isFocusable(e: HTMLElement) {
	if ("disabled" in e && !!e.disabled) {
		return false
	}
	if (e.tabIndex === -1) {
		// also filter for tabIndex here to restrict tabbing to invisible inputs
		return false
	}
	return (
		e.style.display !== "none" &&
		e.closest(
			// check that none of the parents have hidden=true or aria-hidden=true
			`[hidden]:not([hidden=false]), [aria-hidden]:not([aria-hidden=false]), [inert]:not([inert=false])${
				// links inside contenteditable aren't focusable without an explicit tabindex
				e.tagName === "A" && e.getAttribute("tabindex") == null ? ", [contenteditable='true']" : ""
			}`,
		) == null
	)
}

export function focusPrevious(dom: HTMLElement): boolean {
	const tabbable = Array.from(dom.querySelectorAll(TABBABLE)).filter(isFocusable) as HTMLElement[]

	const selected = tabbable.find((e) => document.activeElement === e)

	if (selected) {
		//work around for squire so tabulator actions are executed properly
		//squire makes a list which can be indented and manages this with tab and shift tab
		const selection = window.getSelection()

		if (selection && selection.focusNode && isInsideEditorTabManagedElement(selection.focusNode)) {
			return true //dont change selection if selection is in list or table cell
		} else {
			tabbable[mod(tabbable.indexOf(selected) - 1, tabbable.length)].focus()
			return false
		}
	} else if (tabbable.length > 0) {
		tabbable[tabbable.length - 1].focus()
		return false
	}

	return true
}

function isInsideEditorTabManagedElement(node: Node | null): boolean {
	let current: Node | null = node
	while (current) {
		if (current.nodeName === "LI" || current.nodeName === "TD" || current.nodeName === "TH") {
			return true
		}
		current = current.parentNode
	}
	return false
}

export function focusNext(dom: HTMLElement): boolean {
	const tabbable = Array.from(dom.querySelectorAll(TABBABLE)).filter(isFocusable) as HTMLElement[]

	const selected = tabbable.find((e) => document.activeElement === e)

	if (selected) {
		//work around for squire so tabulator actions are executed properly
		//squire makes a list which can be indented and manages this with tab and shift tab
		const selection = window.getSelection()

		if (selection && selection.focusNode && isInsideEditorTabManagedElement(selection.focusNode)) {
			return true //dont change selection
		} else {
			tabbable[mod(tabbable.indexOf(selected) + 1, tabbable.length)].focus()
			return false
		}
	} else if (tabbable.length > 0) {
		tabbable[0].focus()
		return false
	}

	return true
}

function createKeyIdentifier(
	key: string,
	modifiers?: {
		ctrlOrCmd?: boolean
		ctrl?: boolean
		alt?: boolean
		shift?: boolean
		meta?: boolean
	},
): string {
	return (
		key +
		(modifiers?.ctrlOrCmd ? "X" : "") +
		(modifiers?.ctrl ? "C" : "") +
		(modifiers?.alt ? "A" : "") +
		(modifiers?.shift ? "S" : "") +
		(modifiers?.meta ? "M" : "")
	)
}

/**
 * KeyManager offers the API for (un)registration of all keyboard shortcuts and routes
 * key presses to the correct handler.
 *
 * Shortcuts that are registered by a modal always take precedence.
 */

export class KeyManager {
	private readonly keyToShortcut: Map<string, Shortcut>
	// override for shortcuts: If a modal is visible, only modal-shortcuts should be active
	private readonly keyToModalShortcut: Map<string, Shortcut>
	private readonly desktopShortcuts: Shortcut[]
	private isHelpOpen: boolean = false

	private static singleton: Nullable<KeyManager> = null

	private constructor() {
		const helpShortcut: Shortcut = {
			key: Keys.F1,
			exec: () => this.openF1Help(),
			help: "showHelp_action",
		}
		const helpId = createKeyIdentifier(helpShortcut.key.code)
		this.keyToShortcut = new Map([[helpId, helpShortcut]])
		// override for _shortcuts: If a modal is visible, only modal-shortcuts should be active
		this.keyToModalShortcut = new Map([[helpId, helpShortcut]])
		this.desktopShortcuts = []
	}

	public static get(): KeyManager {
		if (isNotNull(KeyManager.singleton)) {
			return KeyManager.singleton
		}
		return (KeyManager.singleton = new KeyManager())
	}

	public initializeKeydownEventListener(shadowRoot: Nullable<ShadowRoot>) {
		if (!TypeChecks.isFunction(window?.document?.addEventListener)) {
			return
		}
		if (isNotNull(shadowRoot)) {
			shadowRoot.addEventListener(
				"keydown",
				(e) => {
					if (e instanceof KeyboardEvent) {
						this.handleKeydown(e)
					} else {
						console.error(`Expected to get KeyboardEvent for keydown event listener. Got: `, e)
					}
				},
				false,
			)
		} else {
			window.document.addEventListener("keydown", (e) => this.handleKeydown(e), false)
		}
	}

	private handleKeydown(e: KeyboardEvent): void {
		if (!e.isComposing) {
			// If we get a keyboard event while in a composition system (such as an input method editor),
			// it should be ignored (since the system should be handling key commands for that).
			const keysToShortcuts = this.keyToModalShortcut.size > 1 ? this.keyToModalShortcut : this.keyToShortcut
			const keyPress = keyboardEventToKeyPress(e)
			const shortcut = keyPress.key ? keysToShortcuts.get(createKeyIdentifier(keyPress.key.toLowerCase(), keyPress)) : null
			if (shortcut != null && (shortcut.enabled == null || shortcut.enabled())) {
				if (shortcut.exec(keyPress) !== true) {
					e.preventDefault()
				}
			}
			m.redraw()
		}
	}

	/**
	 * open a dialog listing all currently active shortcuts
	 * @param forceBaseShortcuts set to true for the special case where the dialog is opened
	 * from the support dropdown (which registers its own shortcuts as modal shortcuts)
	 */
	openF1Help(forceBaseShortcuts: boolean = false): void {
		if (this.isHelpOpen) return
		this.isHelpOpen = true
		// we decide which shortcuts to show right now.
		//
		// the help dialog will register its own shortcuts which would override the
		// standard shortcuts if we did this later
		//
		// we can't do this in the register/unregister method because the modal
		// unregisters the old dialog shortcuts and then registers the new ones
		// when the top dialog changes, leading to a situation where
		// modalshortcuts is empty.
		const shortcutsToShow =
			this.keyToModalShortcut.size > 1 && !forceBaseShortcuts
				? Array.from(this.keyToModalShortcut.values()) // copy values, they will change
				: [...this.keyToShortcut.values(), ...this.desktopShortcuts]
		import("../base/ShortcutDialog.js").then(({ showShortcutDialog }) => showShortcutDialog(shortcutsToShow)).then(() => (this.isHelpOpen = false))
	}

	registerShortcuts(shortcuts: ReadonlyArray<Shortcut>) {
		this.applyOperation(shortcuts, (id, s) => this.keyToShortcut.set(id, s))
	}

	unregisterShortcuts(shortcuts: ReadonlyArray<Shortcut>) {
		this.applyOperation(shortcuts, (id, _) => this.keyToShortcut.delete(id))
	}

	registerDesktopShortcuts(shortcuts: ReadonlyArray<Shortcut>) {
		this.applyOperation(shortcuts, (_, s) => this.desktopShortcuts.push(s))
	}

	registerModalShortcuts(shortcuts: Array<Shortcut>) {
		this.applyOperation(shortcuts, (id, s) => this.keyToModalShortcut.set(id, s))
	}

	unregisterModalShortcuts(shortcuts: Array<Shortcut>) {
		this.applyOperation(shortcuts, (id, _) => this.keyToModalShortcut.delete(id))
	}

	/**
	 * Gets the registered shortcut for a given key.
	 * Modal Shortcuts have priority over common shortcuts.
	 * @param key Key that triggers the shortcut
	 * @returns An object containing the type of the shortcut {@link ShortcutType }
	 * and the {@link Shortcut} or undefined if no shortcut is registered
	 */
	getShortcutForKey(key: Key): { type: ShortcutType; shortcut: Shortcut } | undefined {
		if (this.keyToModalShortcut.has(key.code)) {
			return {
				type: ShortcutType.MODAL,
				shortcut: this.keyToModalShortcut.get(key.code)!,
			}
		} else if (this.keyToShortcut.has(key.code)) {
			return {
				type: ShortcutType.NORMAL,
				shortcut: this.keyToShortcut.get(key.code)!,
			}
		}
	}

	/**
	 *
	 * @param shortcuts list of shortcuts to operate on
	 * @param operation operation to execute for every shortcut and its ID
	 * @private
	 */
	private applyOperation(shortcuts: ReadonlyArray<Shortcut>, operation: (id: string, s: Shortcut) => unknown) {
		for (const s of shortcuts) {
			operation(createKeyIdentifier(s.key.code, s), s)
		}
	}
}

/**
 *
 * @param keyFromPress The key to be checked, should correspond to KeyEvent.key
 * @param keys Keys to be checked against, type of Keys
 */
export function isKeyPressed(keyFromPress: string | undefined, ...keys: Array<Key>): boolean {
	if (keyFromPress != null) {
		return keys.some((k) => k.code === keyFromPress.toLowerCase())
	}
	return false
}

export enum ShortcutType {
	MODAL,
	NORMAL,
}

/**
 * Determines whether the given key corresponds to a modifier key (Command ⌘ on Apple devices, or Control on others),
 * and checks if that modifier key is pressed based on the current platform.
 *
 * @param {Key | string | undefined} key - The key to check. This can be a `Key` enum or a string representing the key code.
 * @returns {boolean} - Returns `true` if the key is the correct modifier key for the platform; otherwise, `false`.
 *
 * @example
 * isModifierKeyPressed(Keys.META); // true on macOS if Command key is pressed
 * isModifierKeyPressed('Control'); // true on Windows if Control key is pressed
 */
export function isModifierKeyPressed(key?: Key | string) {
	if (!key) {
		return false
	}

	const parsedKey = typeof key === "string" ? Object.values(Keys).find((k) => k.code.toLowerCase() === key.toLowerCase()) : key

	if (!parsedKey) {
		return false
	}

	return EnvProvider.get().isAppleDevice() ? parsedKey === Keys.META : parsedKey === Keys.CTRL
}
