import m from "mithril"
import { Dialog, DialogType } from "../base/Dialog.js"
import { LegacyTextField, LegacyTextFieldType } from "../base/LegacyTextField.js"
import { Button, ButtonType } from "../base/Button.js"
import { IconButton } from "../base/IconButton.js"
import { ButtonSize } from "../base/ButtonSize.js"
import { Icons } from "../base/icons/Icons"
import { lang } from "../utils/LanguageViewModel"
import { px } from "../size"
import { Keys } from "../utils/KeyboardKeys"
import { isValidLinkUrl, normalizeLinkUrl } from "./LinkUtils.js"

export type ImageSizePreset = "small" | "medium" | "large" | "original"
export type ImageAlignment = "left" | "center" | "right"
export type ResizeCorner = "nw" | "ne" | "sw" | "se"

const SIZE_PRESET_WIDTHS: Readonly<Record<Exclude<ImageSizePreset, "original">, string>> = Object.freeze({
	small: "25%",
	medium: "50%",
	large: "75%",
})

const FIGURE_STYLE = "margin: 8px 0; display: inline-block; max-width: 100%;"
const FIGCAPTION_STYLE = "font-size: 0.88em; color: #666666; margin-top: 4px; text-align: center;"

export function applyImageSize(img: HTMLImageElement, preset: ImageSizePreset): void {
	img.style.maxWidth = "100%"
	img.style.height = "auto"
	if (preset === "original") {
		img.style.removeProperty("width")
	} else {
		img.style.width = SIZE_PRESET_WIDTHS[preset]
	}
}

export function getImageSizePreset(img: HTMLImageElement): ImageSizePreset {
	const width = img.style.width.trim()
	if (width === "25%") return "small"
	if (width === "50%") return "medium"
	if (width === "75%") return "large"
	return "original"
}

export function applyImageAlignment(img: HTMLImageElement, alignment: ImageAlignment): void {
	const targetEl: HTMLElement = img.closest("figure") ?? img
	if (alignment === "center") {
		targetEl.style.display = "block"
		targetEl.style.marginLeft = "auto"
		targetEl.style.marginRight = "auto"
	} else if (alignment === "right") {
		targetEl.style.display = "block"
		targetEl.style.marginLeft = "auto"
		targetEl.style.marginRight = "0px"
	} else {
		if (targetEl.nodeName === "FIGURE") {
			targetEl.style.display = "inline-block"
			targetEl.style.marginLeft = "0px"
			targetEl.style.marginRight = "0px"
		} else {
			targetEl.style.removeProperty("display")
			targetEl.style.removeProperty("margin-left")
			targetEl.style.removeProperty("margin-right")
		}
	}
}

export function getImageAlignment(img: HTMLImageElement): ImageAlignment {
	const targetEl: HTMLElement = img.closest("figure") ?? img
	if (targetEl.style.display === "block") {
		if (targetEl.style.marginLeft === "auto" && targetEl.style.marginRight === "auto") {
			return "center"
		}
		if (targetEl.style.marginLeft === "auto") {
			return "right"
		}
	}
	return "left"
}

export function getImageLink(img: HTMLImageElement): HTMLAnchorElement | null {
	return img.parentElement instanceof HTMLAnchorElement ? img.parentElement : null
}

export function applyImageLink(img: HTMLImageElement, rawUrl: string, allowRelativeLinks: boolean = false): HTMLAnchorElement | null {
	const normalized = normalizeLinkUrl(rawUrl, allowRelativeLinks)
	if (!normalized) {
		return null
	}
	const existing = getImageLink(img)
	if (existing) {
		existing.setAttribute("href", normalized)
		return existing
	}
	const parent = img.parentNode
	if (!parent) {
		return null
	}
	const anchor = document.createElement("a")
	anchor.setAttribute("href", normalized)
	parent.insertBefore(anchor, img)
	anchor.appendChild(img)
	return anchor
}

export function removeImageLink(img: HTMLImageElement): void {
	const existing = getImageLink(img)
	if (!existing || !existing.parentNode) {
		return
	}
	existing.parentNode.insertBefore(img, existing)
	if (existing.childNodes.length === 0) {
		existing.remove()
	}
}

export function getImageCaption(img: HTMLImageElement): string {
	const figure = img.closest("figure")
	const figcaption = figure?.querySelector("figcaption")
	return figcaption?.textContent?.trim() ?? ""
}

export function applyImageCaption(img: HTMLImageElement, caption: string): void {
	const trimmed = caption.trim()
	const existingFigure = img.closest("figure")
	const contentNode: Node = getImageLink(img) ?? img

	if (!trimmed) {
		if (existingFigure && existingFigure.parentNode) {
			existingFigure.parentNode.insertBefore(contentNode, existingFigure)
			existingFigure.remove()
		}
		return
	}

	if (existingFigure) {
		let figcaption = existingFigure.querySelector("figcaption")
		if (!figcaption) {
			figcaption = document.createElement("figcaption")
			figcaption.setAttribute("style", FIGCAPTION_STYLE)
			existingFigure.appendChild(figcaption)
		}
		figcaption.textContent = trimmed
		return
	}

	const parent = contentNode.parentNode
	if (!parent) {
		return
	}
	const figure = document.createElement("figure")
	figure.setAttribute("style", FIGURE_STYLE)
	const figcaption = document.createElement("figcaption")
	figcaption.setAttribute("style", FIGCAPTION_STYLE)
	figcaption.textContent = trimmed
	parent.insertBefore(figure, contentNode)
	figure.appendChild(contentNode)
	figure.appendChild(figcaption)
}

export function showImageLinkDialog(options: {
	initialUrl: string
	allowRelativeLinks: boolean
	onSubmit: (url: string) => void
	onRemove?: () => void
}): Dialog {
	let url = options.initialUrl
	const isEditing = options.initialUrl.trim() !== ""
	const dialog = Dialog.showActionDialog({
		title: isEditing ? "editorImageEditLink_action" : "editorImageLink_action",
		type: DialogType.EditSmall,
		allowOkWithReturn: true,
		child: {
			view: () =>
				m("", [
					m(LegacyTextField, {
						label: "url_label",
						type: LegacyTextFieldType.Url,
						value: url,
						oninput: (val) => {
							url = val
						},
					}),
					isEditing && options.onRemove
						? m(
								".mt-8.flex-start",
								m(Button, {
									label: "breakLink_action",
									type: ButtonType.Secondary,
									click: () => {
										dialog.close()
										options.onRemove?.()
									},
								}),
							)
						: null,
				]),
		},
		validator: async () => {
			if (!isValidLinkUrl(url, options.allowRelativeLinks)) {
				return "invalidLink_msg"
			}
			return null
		},
		okAction: (dlg: Dialog) => {
			dlg.close()
			options.onSubmit(url.trim())
		},
	})
	return dialog
}

export interface ImagePopoverActions {
	onBeforeMutate: () => void
	onAfterMutate: () => void
	onRemove: (img: HTMLImageElement) => void
	onDismiss?: () => void
	allowRelativeLinks?: () => boolean
}

const MIN_IMAGE_WIDTH_PX = 48

function isPointerEvent(e: PointerEvent | MouseEvent): e is PointerEvent {
	return "pointerId" in e && typeof e.pointerId === "number"
}

/**
 * Lightweight non-modal floating popover + 4-corner Pointer Event drag-resize overlay anchored to a clicked `<img>`
 * element inside the editor for resizing (presets or corner drag), alignment, links, captions, alt text, and removal.
 */
export class ImagePopoverController {
	private portal: HTMLElement | null = null
	private activeImage: HTMLImageElement | null = null
	private isMutatingImage = false
	private suppressNextClick = false
	private previousBodyUserSelect = ""
	private previousBodyCursor = ""
	private dragState: {
		corner: ResizeCorner
		startX: number
		startWidth: number
		maxWidth: number
		didDrag: boolean
		usingPointer: boolean
		pointerId: number | null
		captureTarget: HTMLElement | null
	} | null = null

	private readonly handleDocumentPointerDown = (e: PointerEvent | MouseEvent) => {
		if (this.dragState) {
			return
		}
		const target = e.target as Node | null
		if (!target) return
		if (this.portal?.contains(target) || this.activeImage === target) {
			return
		}
		this.hide()
	}

	private readonly handleDocumentKeyDown = (e: KeyboardEvent) => {
		if (e.key.toLowerCase() === Keys.ESC.code) {
			e.preventDefault()
			e.stopPropagation()
			e.stopImmediatePropagation()
			this.hide()
			this.actions.onDismiss?.()
		}
	}

	private readonly handleScroll = () => {
		if (this.activeImage) {
			if (!this.activeImage.isConnected) {
				this.hide()
				return
			}
			this.render()
		}
	}

	private readonly handleDragMove = (e: PointerEvent | MouseEvent) => {
		const state = this.dragState
		if (!state || !this.activeImage) {
			return
		}
		if (state.usingPointer && isPointerEvent(e) && state.pointerId != null && e.pointerId !== state.pointerId) {
			return
		}
		e.preventDefault()
		const rawDeltaX = e.clientX - state.startX
		const deltaX = state.corner === "nw" || state.corner === "sw" ? -rawDeltaX : rawDeltaX
		if (!state.didDrag && Math.abs(deltaX) < 2) {
			return
		}
		if (!state.didDrag) {
			state.didDrag = true
			this.actions.onBeforeMutate()
		}
		const nextWidth = Math.round(Math.max(MIN_IMAGE_WIDTH_PX, Math.min(state.maxWidth, state.startWidth + deltaX)))
		this.activeImage.style.width = px(nextWidth)
		this.activeImage.style.maxWidth = "100%"
		this.activeImage.style.height = "auto"
		this.render()
	}

	private readonly handleDragEnd = (e: PointerEvent | MouseEvent) => {
		const state = this.dragState
		if (!state) {
			return
		}
		if (state.usingPointer && isPointerEvent(e) && state.pointerId != null && e.pointerId !== state.pointerId) {
			return
		}
		e.preventDefault()
		const didDrag = state.didDrag
		this.cleanupDragListeners(state)
		this.dragState = null
		this.restoreBodyDragStyles()
		if (didDrag) {
			this.suppressNextClick = true
			setTimeout(() => {
				this.suppressNextClick = false
			}, 0)
			this.runMutation(() => {
				this.actions.onAfterMutate()
			})
		}
		if (this.isVisible()) {
			this.render()
		}
	}

	private cleanupDragListeners(state: NonNullable<ImagePopoverController["dragState"]>): void {
		if (state.pointerId != null && state.captureTarget && typeof state.captureTarget.releasePointerCapture === "function") {
			try {
				state.captureTarget.releasePointerCapture(state.pointerId)
			} catch {
				// Ignore if capture was already released
			}
		}
		window.removeEventListener("pointermove", this.handleDragMove, true)
		window.removeEventListener("pointerup", this.handleDragEnd, true)
		window.removeEventListener("pointercancel", this.handleDragEnd, true)
		window.removeEventListener("mousemove", this.handleDragMove, true)
		window.removeEventListener("mouseup", this.handleDragEnd, true)
	}

	private restoreBodyDragStyles(): void {
		if (typeof document !== "undefined" && document.body) {
			document.body.style.userSelect = this.previousBodyUserSelect
			document.body.style.cursor = this.previousBodyCursor
		}
	}

	private runMutation(fn: () => void): void {
		this.isMutatingImage = true
		try {
			fn()
		} finally {
			// Keep the guard active across the current microtask turn so Squire's MutationObserver
			// (which fires an async `input` event on style attribute changes) does not dismiss the popover.
			Promise.resolve().then(() => {
				this.isMutatingImage = false
			})
		}
	}

	constructor(private readonly actions: ImagePopoverActions) {}

	isVisible(): boolean {
		return this.activeImage != null && this.portal != null
	}

	isInteracting(): boolean {
		return this.dragState != null || this.isMutatingImage
	}

	consumePostDragClick(): boolean {
		if (this.suppressNextClick) {
			this.suppressNextClick = false
			return true
		}
		return false
	}

	getActiveImage(): HTMLImageElement | null {
		return this.activeImage
	}

	show(img: HTMLImageElement): void {
		this.activeImage = img
		if (!this.portal) {
			this.portal = document.createElement("div")
			this.portal.className = "rich-text-image-popover-portal"
			document.body.appendChild(this.portal)
			window.addEventListener("pointerdown", this.handleDocumentPointerDown, true)
			window.addEventListener("mousedown", this.handleDocumentPointerDown, true)
			window.addEventListener("keydown", this.handleDocumentKeyDown, true)
			window.addEventListener("scroll", this.handleScroll, true)
			window.visualViewport?.addEventListener("resize", this.handleScroll)
			window.visualViewport?.addEventListener("scroll", this.handleScroll)
		}
		this.render()
	}

	hide(): void {
		if (this.dragState) {
			this.cleanupDragListeners(this.dragState)
			this.dragState = null
			this.restoreBodyDragStyles()
		}
		this.isMutatingImage = false
		this.suppressNextClick = false
		this.activeImage = null
		if (this.portal) {
			m.render(this.portal, null)
			this.portal.remove()
			this.portal = null
			window.removeEventListener("pointerdown", this.handleDocumentPointerDown, true)
			window.removeEventListener("mousedown", this.handleDocumentPointerDown, true)
			window.removeEventListener("keydown", this.handleDocumentKeyDown, true)
			window.removeEventListener("scroll", this.handleScroll, true)
			window.visualViewport?.removeEventListener("resize", this.handleScroll)
			window.visualViewport?.removeEventListener("scroll", this.handleScroll)
		}
	}

	private startCornerResize(e: PointerEvent | MouseEvent, img: HTMLImageElement, corner: ResizeCorner): void {
		if (this.dragState) {
			return
		}
		if (e.button !== 0) {
			return
		}
		e.preventDefault()
		e.stopPropagation()
		e.stopImmediatePropagation()
		const rect = img.getBoundingClientRect()
		const parentWidth = img.closest(".text_editor")?.getBoundingClientRect().width || window.innerWidth - 32
		const startWidth = rect.width > 0 ? rect.width : parseInt(img.style.width, 10) || 200
		const usingPointer = isPointerEvent(e)
		const captureTarget = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
		const pointerId = usingPointer ? e.pointerId : null
		if (usingPointer && captureTarget && pointerId != null && typeof captureTarget.setPointerCapture === "function") {
			try {
				captureTarget.setPointerCapture(pointerId)
			} catch {
				// Ignore synthetic events without active browser pointer
			}
		}
		this.dragState = {
			corner,
			startX: e.clientX,
			startWidth,
			maxWidth: Math.max(MIN_IMAGE_WIDTH_PX, Math.floor(parentWidth)),
			didDrag: false,
			usingPointer,
			pointerId,
			captureTarget,
		}
		if (typeof document !== "undefined" && document.body) {
			this.previousBodyUserSelect = document.body.style.userSelect
			this.previousBodyCursor = document.body.style.cursor
			document.body.style.userSelect = "none"
			document.body.style.cursor = corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize"
		}
		if (usingPointer) {
			window.addEventListener("pointermove", this.handleDragMove, true)
			window.addEventListener("pointerup", this.handleDragEnd, true)
			window.addEventListener("pointercancel", this.handleDragEnd, true)
		} else {
			window.addEventListener("mousemove", this.handleDragMove, true)
			window.addEventListener("mouseup", this.handleDragEnd, true)
		}
		this.render()
	}

	private editLink(img: HTMLImageElement): void {
		const existing = getImageLink(img)
		const allowRelative = this.actions.allowRelativeLinks?.() ?? false
		this.hide()
		showImageLinkDialog({
			initialUrl: existing?.getAttribute("href") ?? "",
			allowRelativeLinks: allowRelative,
			onSubmit: (url) => {
				this.actions.onBeforeMutate()
				applyImageLink(img, url, allowRelative)
				this.actions.onAfterMutate()
			},
			onRemove: existing
				? () => {
						this.actions.onBeforeMutate()
						removeImageLink(img)
						this.actions.onAfterMutate()
					}
				: undefined,
		})
	}

	private editCaption(img: HTMLImageElement): void {
		this.hide()
		Dialog.showTextInputDialog({
			title: "editorImageCaption_title",
			label: "editorImageCaption_label",
			defaultValue: getImageCaption(img),
		})
			.then((captionText) => {
				this.actions.onBeforeMutate()
				applyImageCaption(img, captionText)
				this.actions.onAfterMutate()
			})
			.catch(() => {
				// User cancelled
			})
	}

	private editAltText(img: HTMLImageElement): void {
		this.hide()
		Dialog.showTextInputDialog({
			title: "editorImageAltText_title",
			label: "editorImageAltText_label",
			defaultValue: img.getAttribute("alt") ?? "",
		})
			.then((altText) => {
				this.actions.onBeforeMutate()
				const trimmed = altText.trim()
				if (trimmed) {
					img.setAttribute("alt", trimmed)
				} else {
					img.removeAttribute("alt")
				}
				this.actions.onAfterMutate()
			})
			.catch(() => {
				// User cancelled
			})
	}

	private render(): void {
		if (!this.portal || !this.activeImage) {
			return
		}
		const img = this.activeImage
		const rect = img.getBoundingClientRect()
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const maxWidth = 440
		const left = Math.max(8, Math.min(rect.left, viewportWidth - maxWidth - 8))
		const estimatedHeight = 42
		const openAbove = rect.bottom + estimatedHeight + 8 > viewportHeight && rect.top > estimatedHeight + 8
		const top = openAbove ? Math.max(8, rect.top - estimatedHeight - 6) : rect.bottom + 6

		const currentSize = getImageSizePreset(img)
		const currentAlign = getImageAlignment(img)
		const hasLink = getImageLink(img) != null
		const hasCaption = getImageCaption(img) !== ""
		const showResizeOverlay = rect.width > 0 && rect.height > 0
		const corners: ReadonlyArray<ResizeCorner> = ["nw", "ne", "sw", "se"]

		const sizeButton = (preset: ImageSizePreset, label: string) =>
			m(
				"button.rich-text-image-size-btn.state-bg",
				{
					type: "button",
					class: currentSize === preset ? "selected" : "",
					"aria-pressed": String(currentSize === preset),
					title: lang.get("editorImageSizePreset_label", { "{size}": label }),
					onclick: (e: MouseEvent) => {
						e.stopPropagation()
						this.runMutation(() => {
							this.actions.onBeforeMutate()
							applyImageSize(img, preset)
							this.actions.onAfterMutate()
						})
						this.render()
					},
				},
				label,
			)

		const alignButton = (alignment: ImageAlignment, icon: Icons, labelKey: "formatTextLeft_msg" | "formatTextCenter_msg" | "formatTextRight_msg") =>
			m(IconButton, {
				label: labelKey,
				icon,
				size: ButtonSize.Compact,
				style: currentAlign === alignment ? { background: "var(--rich-text-active-bg, rgba(128, 128, 128, 0.2))" } : undefined,
				click: (e) => {
					e.stopPropagation()
					this.runMutation(() => {
						this.actions.onBeforeMutate()
						applyImageAlignment(img, alignment)
						this.actions.onAfterMutate()
					})
					this.render()
				},
			})

		m.render(
			this.portal,
			m.fragment({}, [
				showResizeOverlay
					? m(
							".rich-text-image-resize-box",
							{
								style: {
									left: px(rect.left),
									top: px(rect.top),
									width: px(rect.width),
									height: px(rect.height),
								},
							},
							[
								...corners.map((corner) =>
									m(`div.rich-text-image-resize-handle.rich-text-image-resize-handle-${corner}`, {
										"data-corner": corner,
										title: lang.get("editorImageResizeHandle_label"),
										"aria-label": lang.get("editorImageResizeHandle_label"),
										onpointerdown: (e: PointerEvent) => this.startCornerResize(e, img, corner),
										onmousedown: (e: MouseEvent) => this.startCornerResize(e, img, corner),
									}),
								),
								this.dragState?.didDrag
									? m(".rich-text-image-resize-badge", `${Math.round(rect.width)} × ${Math.round(rect.height)} px`)
									: null,
							],
						)
					: null,
				m(
					".rich-text-image-popover.elevated-bg.dropdown-shadow.flex.items-center",
					{
						role: "toolbar",
						"aria-label": lang.get("editorImageOptions_label"),
						onmousedown: (e: MouseEvent) => e.preventDefault(),
						style: {
							position: "fixed",
							left: px(left),
							top: px(top),
							"max-width": px(maxWidth),
						},
					},
					[
						sizeButton("small", "25%"),
						sizeButton("medium", "50%"),
						sizeButton("large", "75%"),
						sizeButton("original", "100%"),
						m(".rich-text-toolbar-divider"),
						alignButton("left", Icons.TextAlignLeft, "formatTextLeft_msg"),
						alignButton("center", Icons.TextAlignCenter, "formatTextCenter_msg"),
						alignButton("right", Icons.TextAlignRight, "formatTextRight_msg"),
						m(".rich-text-toolbar-divider"),
						m(IconButton, {
							label: hasLink ? "editorImageEditLink_action" : "editorImageLink_action",
							icon: Icons.Chainlink,
							size: ButtonSize.Compact,
							style: hasLink ? { background: "var(--rich-text-active-bg, rgba(128, 128, 128, 0.2))" } : undefined,
							click: (e) => {
								e.stopPropagation()
								this.editLink(img)
							},
						}),
						m(IconButton, {
							label: "editorImageCaption_action",
							icon: Icons.TextHeight,
							size: ButtonSize.Compact,
							style: hasCaption ? { background: "var(--rich-text-active-bg, rgba(128, 128, 128, 0.2))" } : undefined,
							click: (e) => {
								e.stopPropagation()
								this.editCaption(img)
							},
						}),
						m(IconButton, {
							label: "editorImageAltShort_action",
							icon: Icons.PenOutline,
							size: ButtonSize.Compact,
							click: (e) => {
								e.stopPropagation()
								this.editAltText(img)
							},
						}),
						m(IconButton, {
							label: "remove_action",
							icon: Icons.TrashOutline,
							size: ButtonSize.Compact,
							click: (e) => {
								e.stopPropagation()
								this.hide()
								this.actions.onRemove(img)
							},
						}),
					],
				),
			]),
		)
	}
}
