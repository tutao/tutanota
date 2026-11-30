import m, { Children } from "mithril"
import { Dialog, DialogType } from "../base/Dialog.js"
import { LegacyTextField, LegacyTextFieldType } from "../base/LegacyTextField.js"
import { Button, ButtonType } from "../base/Button.js"
import { IconButton } from "../base/IconButton.js"
import { ButtonSize } from "../base/ButtonSize.js"
import { Icons } from "../base/icons/Icons"
import { lang } from "../utils/LanguageViewModel"
import { px } from "../size"
import { Keys } from "../utils/KeyboardKeys"
import { isSafeOpenableUrl, isValidLinkUrl } from "./LinkUtils.js"

export interface LinkDialogOptions {
	initialUrl?: string
	initialText?: string
	allowRelativeLinks: boolean
	isEditing: boolean
	onSubmit: (result: { url: string; text: string }) => void
	onRemove?: () => void
	onCancel?: () => void
}

export function showLinkEditorDialog(options: LinkDialogOptions): Dialog {
	let url = options.initialUrl ?? ""
	let text = options.initialText ?? ""
	let submitted = false

	const dialog = Dialog.showActionDialog({
		title: options.isEditing ? "edit_action" : "makeLink_action",
		type: DialogType.EditSmall,
		allowOkWithReturn: true,
		child: {
			view: (): Children =>
				m("", [
					m(LegacyTextField, {
						label: "editorLinkDisplayText_label",
						value: text,
						oninput: (val) => {
							text = val
						},
					}),
					m(LegacyTextField, {
						label: "url_label",
						type: LegacyTextFieldType.Url,
						value: url,
						oninput: (val) => {
							url = val
						},
					}),
					options.isEditing && options.onRemove
						? m(
								".mt-8.flex-start",
								m(Button, {
									label: "breakLink_action",
									type: ButtonType.Secondary,
									click: () => {
										submitted = true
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
			submitted = true
			dlg.close()
			options.onSubmit({ url: url.trim(), text: text.trim() })
		},
		cancelAction: () => {
			if (!submitted) {
				options.onCancel?.()
			}
		},
	})
	return dialog
}

export interface LinkPopoverActions {
	onEdit: (anchor: HTMLAnchorElement) => void
	onRemove: (anchor: HTMLAnchorElement) => void
	onDismiss?: () => void
}

/**
 * Lightweight non-modal floating popover anchored to a clicked `<a>` element inside the editor.
 * Does not block typing or clicking elsewhere in the editor.
 */
export class LinkPopoverController {
	private portal: HTMLElement | null = null
	private activeAnchor: HTMLAnchorElement | null = null
	private copied = false
	private copyResetTimer: ReturnType<typeof setTimeout> | null = null

	private readonly handleDocumentMouseDown = (e: MouseEvent) => {
		const target = e.target as Node | null
		if (!target) return
		if (this.portal?.contains(target) || this.activeAnchor?.contains(target)) {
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
		if (this.activeAnchor) {
			if (!this.activeAnchor.isConnected) {
				this.hide()
				return
			}
			this.render()
		}
	}

	constructor(private readonly actions: LinkPopoverActions) {}

	isVisible(): boolean {
		return this.activeAnchor != null && this.portal != null
	}

	getActiveAnchor(): HTMLAnchorElement | null {
		return this.activeAnchor
	}

	show(anchor: HTMLAnchorElement): void {
		this.activeAnchor = anchor
		this.copied = false
		if (!this.portal) {
			this.portal = document.createElement("div")
			this.portal.className = "rich-text-link-popover-portal"
			document.body.appendChild(this.portal)
			window.addEventListener("mousedown", this.handleDocumentMouseDown, true)
			window.addEventListener("keydown", this.handleDocumentKeyDown, true)
			window.addEventListener("scroll", this.handleScroll, true)
			window.visualViewport?.addEventListener("resize", this.handleScroll)
			window.visualViewport?.addEventListener("scroll", this.handleScroll)
		}
		this.render()
	}

	hide(): void {
		if (this.copyResetTimer != null) {
			clearTimeout(this.copyResetTimer)
			this.copyResetTimer = null
		}
		this.activeAnchor = null
		this.copied = false
		if (this.portal) {
			m.render(this.portal, null)
			this.portal.remove()
			this.portal = null
			window.removeEventListener("mousedown", this.handleDocumentMouseDown, true)
			window.removeEventListener("keydown", this.handleDocumentKeyDown, true)
			window.removeEventListener("scroll", this.handleScroll, true)
			window.visualViewport?.removeEventListener("resize", this.handleScroll)
			window.visualViewport?.removeEventListener("scroll", this.handleScroll)
		}
	}

	private copyHref(href: string): void {
		if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
			void navigator.clipboard.writeText(href).catch(() => {})
		}
		this.copied = true
		this.render()
		if (this.copyResetTimer != null) {
			clearTimeout(this.copyResetTimer)
		}
		this.copyResetTimer = setTimeout(() => {
			this.copied = false
			if (this.isVisible()) {
				this.render()
			}
		}, 1500)
	}

	private render(): void {
		if (!this.portal || !this.activeAnchor) {
			return
		}
		const anchor = this.activeAnchor
		const href = anchor.getAttribute("href") ?? ""
		const rect = anchor.getBoundingClientRect()
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const maxWidth = 340
		const left = Math.max(8, Math.min(rect.left, viewportWidth - maxWidth - 8))
		const estimatedHeight = 42
		const openAbove = rect.bottom + estimatedHeight + 8 > viewportHeight && rect.top > estimatedHeight + 8
		const top = openAbove ? Math.max(8, rect.top - estimatedHeight - 6) : rect.bottom + 6
		const canOpen = isSafeOpenableUrl(href)

		m.render(
			this.portal,
			m(
				".rich-text-link-popover.elevated-bg.dropdown-shadow.flex.items-center",
				{
					role: "dialog",
					"aria-label": lang.get("url_label"),
					onmousedown: (e: MouseEvent) => e.preventDefault(),
					style: {
						position: "fixed",
						left: px(left),
						top: px(top),
						"max-width": px(maxWidth),
					},
				},
				[
					canOpen
						? m(
								"a.rich-text-link-popover-url.text-ellipsis",
								{
									href,
									target: "_blank",
									rel: "noopener noreferrer",
									title: href,
								},
								href,
							)
						: m("span.rich-text-link-popover-url.text-ellipsis", { title: href }, href),
					canOpen
						? m(IconButton, {
								label: "open_action",
								icon: Icons.OpenOutline,
								size: ButtonSize.Compact,
								click: (e) => {
									e.stopPropagation()
									window.open(href, "_blank", "noopener,noreferrer")
								},
							})
						: null,
					m(IconButton, {
						label: "edit_action",
						icon: Icons.PenOutline,
						size: ButtonSize.Compact,
						click: (e) => {
							e.stopPropagation()
							this.hide()
							this.actions.onEdit(anchor)
						},
					}),
					m(IconButton, {
						label: this.copied ? "copied_msg" : "copy_action",
						icon: this.copied ? Icons.Checkmark : Icons.CopyOutline,
						size: ButtonSize.Compact,
						click: (e) => {
							e.stopPropagation()
							this.copyHref(href)
						},
					}),
					m(IconButton, {
						label: "breakLink_action",
						icon: Icons.TrashOutline,
						size: ButtonSize.Compact,
						click: (e) => {
							e.stopPropagation()
							this.hide()
							this.actions.onRemove(anchor)
						},
					}),
				],
			),
		)
	}
}
