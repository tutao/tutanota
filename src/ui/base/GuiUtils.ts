import { MaybeTranslation, TranslationKey } from "../utils/LanguageViewModel"
import { ButtonColor } from "./Button.js"
import { Icons } from "./icons/Icons"
import { createAsyncDropdown, DomRectReadOnlyPolyfilled, Dropdown, DropdownButtonAttrs, DropdownChildAttrs } from "./Dropdown.js"
import { assertNotNull, isEmpty, lazy } from "../../platform-kit/utils"
import { MaybeLazy, resolveMaybeLazy } from "./MaybeLazy"
import { Dialog } from "./Dialog"
import { ProgrammingError } from "../../platform-kit/app-env"
import m, { Children } from "mithril"
import { IconButtonAttrs } from "./IconButton.js"
import { isColorLight, isValidCSSHexColor } from "./Color.js"
import { font_size, px, rem, size } from "../size"
import { PosRect } from "../utils/PosRect"
import { Icon, IconSize } from "./Icon"
import { theme } from "../theme"
import { modal } from "./Modal"
import { KeyPress } from "../utils/KeyManager"
import { ClientDetectorSingleton } from "../../platform-kit/app-env/boot/ClientDetector"

/**
 * Minimum number of milliseconds until a press event is considered a long press.
 *
 * Apple defines it as half a second, where Google defines it as 400 ms. See:
 * - https://developer.apple.com/documentation/uikit/uilongpressgesturerecognizer/1616423-minimumpressduration
 * - https://android.googlesource.com/platform/frameworks/base/+/master/core/java/android/view/ViewConfiguration.java
 */
export const LONG_PRESS_MIN_MS = 400

/**
 * Maximum number of milliseconds between two taps for it to be considered a double tap.
 */
export const DOUBLE_TAP_TIME_MS = 350

/**
 * The maximum distance in which a second tap is still considered a second tap.
 */
export const DOUBLE_TAP_MAXIMUM_DISTANCE_PX = 40

/**
 * The minimum distance before dragging is considered actual dragging rather than noise.
 */
export const DRAG_THRESHOLD_PIXELS = 10

export const enum DropType {
	ExternalFile = "ExternalFile",
	Mail = "Mail",
	Folder = "Folder",
	DriveItems = "DriveItems",
	Recipient = "Recipient",
}

export type MailDropData = {
	dropType: DropType.Mail
	mailId: string
}
export type FileDropData = {
	dropType: DropType.ExternalFile
	files: Array<File>
}

export type FolderDropData = {
	dropType: DropType.Folder
	folderId: string
}
export type DriveDropData = {
	dropType: DropType.DriveItems
	data: string
}

export interface CoordinatePair {
	x: number
	y: number
}

export type DropData = FileDropData | MailDropData | FolderDropData | DriveDropData

export type DragStartHandler = (event: DragEvent) => void
export type DragEnterHandler = (event: DragEvent) => void
export type DragLeaveHandler = (event: DragEvent) => void
export type DropHandler = (dropData: DropData) => void
// not all browsers have the actual button as e.currentTarget, but all of them send it as a second argument (see https://github.com/tutao/tutanota/issues/1110)
export type ClickHandler = (event: MouseEvent, dom: HTMLElement) => void
export type KeyboardHandler = (event: KeyboardEvent, dom: HTMLElement) => void

export function createMoreActionButtonAttrs(
	lazyChildren: MaybeLazy<Promise<ReadonlyArray<DropdownChildAttrs | null>>>,
	dropdownWidth?: number,
): IconButtonAttrs {
	return {
		label: "more_label",
		colors: ButtonColor.Nav,
		icon: Icons.More,
		click: createAsyncDropdown({
			width: dropdownWidth,
			lazyButtons: async () => resolveMaybeLazy(lazyChildren),
		}),
	}
}

type Confirmation = {
	confirmed: (_: () => unknown) => Confirmation
	cancelled: (_: () => unknown) => Confirmation
	result: Promise<boolean>
}

/**
 * Wrapper around Dialog.confirm
 *
 * call getConfirmation(...).confirmed(() => doStuff()) or getConfirmation(...).cancelled(() => doStuff())
 * to handle confirmation or termination
 * @param message
 * @param confirmMessage
 * @returns {Confirmation}
 */
export function getConfirmation(message: MaybeTranslation, confirmMessage: TranslationKey = "ok_action"): Confirmation {
	const confirmationPromise = Dialog.confirm(message, confirmMessage)
	const confirmation: Confirmation = {
		confirmed(action) {
			confirmationPromise.then((ok) => {
				if (ok) {
					action()
				}
			})
			return confirmation
		},

		cancelled(action) {
			confirmationPromise.then((ok) => {
				if (!ok) {
					action()
				}
			})
			return confirmation
		},

		result: confirmationPromise,
	}
	return confirmation
}

/**
 * Get either the coord of a mouseevent or the coord of the first touch of a touch event
 * @param event
 * @returns {CoordinatePair}
 */
export function getCoordsOfMouseOrTouchEvent(event: MouseEvent | TouchEvent): CoordinatePair {
	return event instanceof MouseEvent
		? {
				x: event.clientX,
				y: event.clientY,
			}
		: {
				// Why would touches be empty?
				x: assertNotNull(event.touches.item(0)).clientX,
				y: assertNotNull(event.touches.item(0)).clientY,
			}
}

export function makeListSelectionChangedScrollHandler(scrollDom: HTMLElement, entryHeight: number, getSelectedEntryIndex: lazy<number>): () => void {
	return function () {
		scrollListDom(scrollDom, entryHeight, getSelectedEntryIndex())
	}
}

export function scrollListDom(scrollDom: HTMLElement, entryHeight: number, selectedIndex: number) {
	const scrollWindowHeight = scrollDom.getBoundingClientRect().height
	const scrollOffset = scrollDom.scrollTop
	// Actual position in the list
	const selectedTop = entryHeight * selectedIndex
	const selectedBottom = selectedTop + entryHeight
	// Relative to the top of the scroll window
	const selectedRelativeTop = selectedTop - scrollOffset
	const selectedRelativeBottom = selectedBottom - scrollOffset

	// clamp the selected item to stay between the top and bottom of the scroll window
	if (selectedRelativeTop < 0) {
		scrollDom.scrollTop = selectedTop
	} else if (selectedRelativeBottom > scrollWindowHeight) {
		scrollDom.scrollTop = selectedBottom - scrollWindowHeight
	}
}

export type MousePosAndBounds = {
	x: number
	y: number
	targetWidth: number
	targetHeight: number
}

/**
 * Get the mouse's x and y coordinates relative to the target, and the width and height of the target.
 * The currentTarget must be a HTMLElement or this throws an error
 * @param mouseEvent
 */
export function getPosAndBoundsFromMouseEvent({ currentTarget, x, y }: MouseEvent): MousePosAndBounds {
	if (currentTarget instanceof HTMLElement) {
		const { height, width, left, top } = currentTarget.getBoundingClientRect()
		return {
			targetHeight: height,
			targetWidth: width,
			x: x - left,
			y: y - top,
		}
	} else {
		throw new ProgrammingError("Target is not a HTMLElement")
	}
}

/** render two children either next to each other (on desktop devices) or above each other (mobile) */
export function renderTwoColumnsIfFits(left: Children, right: Children): Children {
	if (ClientDetectorSingleton.clientDetector.isMobileDevice()) {
		return m(".flex.col", [m(".flex", left), m(".flex", right)])
	} else {
		return m(".flex", [m(".flex.flex-half.pr-4", left), m(".flex.flex-half.pl-4", right)])
	}
}

/** Encode a SVG element into a CSS readable string */
export function encodeSVG(svg: string): string {
	return (
		"data:image/svg+xml;utf8," +
		svg
			// the svg data string must contain ' instead of " to avoid display errors in Edge (probably not relevant anymore but better be safe)
			.replace(/"/g, "'")
			// '#' character is reserved in URL and FF won't display SVG otherwise
			.replace(/#/g, "%23")
			/// fold consecutive whitespace into a single one (useful for tests)
			.replace(/\s+/g, " ")
	)
}

// Returns the disabled style CSS classes seperated by spaces if `isDisabled` is true. A value of `null` or `undefined` is treated as `false`.
export function getOperatingClasses(isDisabled: boolean | null | undefined, cursorClass?: string): string {
	const cursorClassOrDefault = cursorClass ? cursorClass : ""
	return isDisabled ? "disabled click-disabled" : cursorClassOrDefault
}

/* Returns whether the change in a scroll position should be animated */
export function getIfLargeScroll(oldPosition: number | null, newPosition: number | null): boolean {
	if (oldPosition === null || newPosition === null) return false
	const difference = Math.abs(oldPosition - newPosition)
	return difference > 10
}

/**
 * Chooses light or dark color for text based on the background it will be displayed on.
 *
 * @param bgColor - Background color of the element containing text
 * @returns Color for the text
 */
export function colorForBg(bgColor: string): string {
	return isColorLight(bgColor) ? "black" : "white"
}

/**
 * Adds a # to the beginning of a string if there is none.  Returns the string unmodified if it already has a #.
 *
 * For use in situations when we are processing color hexes from multiple sources that may or may not
 * already have a # at the beginning.
 *
 * Use this liberally because failure to do so can, in some situations, cause serious bugs.
 *
 * @param colorHex
 */
export function normalizeColorHex(colorHex: string) {
	const normalized = colorHex.includes("#") ? colorHex : `#${colorHex}`

	if (isValidCSSHexColor(normalized)) {
		return normalized
	}

	console.warn("Trying to normalize a non-hex-color, this could be unintended...")
	return colorHex
}

/**
 * Converts touch events into equivalent mouse events for unified event handling.
 *
 * This utility enables components designed for mouse interactions to work seamlessly
 * with touch input by translating TouchEvent objects into MouseEvent objects with
 * equivalent properties and behavior.
 *
 * **Filtering Behavior:**
 * - Only processes single-touch interactions (multi-touch gestures are ignored)
 * - Returns `undefined` for multi-touch scenarios or invalid states
 *
 * **Event Mapping:**
 * - `touchstart` → `mousedown`
 * - `touchmove` → `mousemove`
 * - `touchend` → `mouseup`
 * - `touchcancel` → `mouseleave`
 *
 * **Coordinate Preservation:**
 * - Copies touch coordinates (clientX/Y, screenX/Y) to mouse event
 * - Preserves modifier keys (Alt, Ctrl, Shift, Meta)
 * - Maintains event bubbling and cancelability
 *
 * @param event - The touch event to transform
 * @returns A synthetic MouseEvent with equivalent properties, or `undefined` if:
 *          - Multiple touches are detected
 *          - `touchend` still has active touches
 *          - Event type is not recognized
 *
 * @example
 * // Basic usage in a touch handler
 * element.addEventListener('touchstart', (e) => {
 *   const mouseEvent = transformTouchEvent(e)
 *   if (mouseEvent) {
 *     // Handle as mouse event
 *     handleMouseDown(mouseEvent)
 *   }
 * })
 *
 * @example
 * // Unified drag handling for mouse and touch
 * const handleDragStart = (e: MouseEvent) => {
 *   console.log('Drag started at:', e.clientX, e.clientY)
 * }
 *
 * element.addEventListener('mousedown', handleDragStart)
 * element.addEventListener('touchstart', (e) => {
 *   const mouseEvent = transformTouchEvent(e)
 *   if (mouseEvent) {
 *     handleDragStart(mouseEvent)
 *   }
 * })
 *
 * @example
 * // Re-dispatching transformed events
 * element.addEventListener('touchmove', (e) => {
 *   e.preventDefault() // Prevent default touch scrolling
 *   const mouseEvent = transformTouchEvent(e)
 *   if (mouseEvent) {
 *     e.target?.dispatchEvent(mouseEvent)
 *   }
 * })
 *
 * @example
 * // Handling multi-touch rejection
 * element.addEventListener('touchstart', (e) => {
 *   const mouseEvent = transformTouchEvent(e)
 *   if (!mouseEvent) {
 *     console.log('Multi-touch or invalid state - ignoring')
 *     return
 *   }
 *   // Process single touch as mouse event
 * })
 *
 * @example
 * // Integration with calendar drag functionality
 * onmousemove: (mouseEvent: MouseEvent) => {
 *   const pos = getPosAndBoundsFromMouseEvent(mouseEvent)
 *   updateDragPosition(pos)
 * },
 * ontouchmove: (touchEvent: TouchEvent) => {
 *   touchEvent.preventDefault()
 *   const mouseEvent = transformTouchEvent(touchEvent)
 *   if (mouseEvent) {
 *     // Reuse mouse handler logic
 *     touchEvent.target?.dispatchEvent(mouseEvent)
 *   }
 * }
 */
export function transformTouchEvent(event: TouchEvent): MouseEvent | undefined {
	if (event.touches.length > 1 || (event.type === "touchend" && event.touches.length > 0)) {
		return
	}

	let type: "mousedown" | "mousemove" | "mouseup" | "mouseleave"
	let touch: Touch

	switch (event.type) {
		case "touchstart":
			type = "mousedown"
			touch = event.touches[0]
			break
		case "touchmove":
			type = "mousemove"
			touch = event.touches[0]
			break
		case "touchend":
			type = "mouseup"
			touch = event.changedTouches[0]
			break
		case "touchcancel":
			type = "mouseleave"
			touch = event.changedTouches[0]
			break
		default:
			return undefined
	}

	return new MouseEvent(type, {
		bubbles: true,
		cancelable: true,
		view: (event.target as HTMLElement).ownerDocument.defaultView,
		clientX: touch.clientX,
		clientY: touch.clientY,
		detail: 0,
		screenX: touch.screenX,
		screenY: touch.screenY,
		altKey: event.altKey,
		ctrlKey: event.ctrlKey,
		shiftKey: event.shiftKey,
		metaKey: event.metaKey,
		button: 0,
		relatedTarget: null,
	})
}

export function getDetachedDropdownBounds(): PosRect {
	// just putting the move mail dropdown in the left side of the viewport with a bit of margin
	return new DomRectReadOnlyPolyfilled(size.spacing_24, size.spacing_32, 0, 0)
}

export function showWindowCloseConfirmation(message: TranslationKey): Promise<boolean> {
	return Dialog.choice(message, [
		{ value: false, text: "dontQuit_action" },
		{ value: true, text: "quit_action" },
	])
}

export function renderDragElement(name: string, icon: Icons, count: number, subString: string | null = null) {
	const el = document.createElement("div")
	document.body.append(el)
	// TODO: Use theme as soon as we agreed on it.
	const boxShadow = `#D5D5D5 1px 1px 1px`

	m.render(
		el,
		m(
			".rel",
			{
				style: {
					// give some padding so we have the space to put the stack card and counter outside of the
					// primary card
					padding: px(size.spacing_8),
					width: "200px",
					// drag image element has to be in the DOM but we don't want it to be visible, shift it out of
					// the view
					translate: "-100%",
				},
			},
			[
				// when multiple elements are dragged render another card behind to create a "stack"
				// it is offset almost to the edge of the container
				count > 1
					? m(".abs.border-radius-12", {
							style: {
								// TODO: Use theme as soon as we agreed on it.
								background: "#EAEAEA",
								width: `calc(100% - ${size.spacing_8}px * 2)`,
								height: `calc(100% - ${size.spacing_8}px * 2)`,
								right: px(size.spacing_8 / 2),
								bottom: px(size.spacing_8 / 2),
								boxShadow,
							},
						})
					: null,
				m(
					".flex.items-center.overflow-hidden.border-radius-12.rel",
					{
						style: {
							color: theme.on_surface,
							padding: `${size.spacing_16}px ${size.spacing_8}px`,
							background: theme.surface,
							boxShadow,
						},
					},
					m(Icon, {
						icon: icon,
						size: IconSize.PX24,
						style: {
							fill: theme.primary,
							display: "block",
							margin: `0 ${size.core_8}px`,
						},
					}),
					m(".overflow-hidden", [m(".text-ellipsis", name), m(".text-ellipsis", subString ?? null)]),
				),
				// render counter in the corner
				count > 1
					? m(
							".abs.small.text-center",
							{
								style: {
									top: 0,
									right: 0,
									backgroundColor: theme.primary,
									color: theme.on_primary,
									aspectRatio: "1 / 1",
									borderRadius: "100%",
									padding: px(size.base_4),
									lineHeight: rem(font_size.small_em),
									height: `calc(1em + ${size.base_4}px * 2)`,
								},
							},
							count,
						)
					: null,
			],
		),
	)
	return el
}

export function contextDropdown(e: MouseEvent, dropdownAttrs: DropdownButtonAttrs[]): void {
	if (isEmpty(dropdownAttrs) || ClientDetectorSingleton.clientDetector.isMobileDevice()) {
		return
	}
	e.preventDefault()
	e.stopPropagation()
	const dropdown = new Dropdown(() => dropdownAttrs, 300)
	dropdown.setOrigin(new DomRectReadOnlyPolyfilled(e.clientX, e.clientY, 0, 0))
	modal.displayUniqueOverride(dropdown, false)
}

export function keyboardEventFrom(key: KeyPress) {
	return new KeyboardEvent("keydown", {
		key: key.key,
		shiftKey: key.shift,
		ctrlKey: key.ctrl,
		altKey: key.alt,
		metaKey: key.meta,
	})
}
