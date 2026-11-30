import m, { Children, Component } from "mithril"
import stream from "mithril/stream"
import { Editor, ImagePasteEvent, isEmptyHtml } from "./Editor.js"
import type { MaybeTranslation, TranslationKey } from "../utils/LanguageViewModel"
import { lang } from "../utils/LanguageViewModel"
import { component_size, px, size } from "../size"
import { assertNotNull } from "../../platform-kit/utils"
import { RichTextToolbar, RichTextToolbarAttrs } from "./RichTextToolbar.js"
import { HtmlSanitizerInterface } from "../utils/HtmlSanitizerInterface"
import { Checkbox } from "../base/Checkbox"
import { createEditorFindTarget, createTextAreaFindTarget, FindReplaceBar, FindReplaceTarget } from "./FindReplaceBar.js"
import { applyTextAreaIndent, formatHtmlSource } from "./HtmlFormatUtils.js"
import { BaseButton } from "../base/buttons/BaseButton.js"
import { IconButton } from "../base/IconButton.js"
import { Icons } from "../base/icons/Icons"
import { ButtonSize } from "../base/ButtonSize.js"

export enum HtmlEditorMode {
	HTML = "html",
	WYSIWYG = "what you see is what you get",
}

export const HTML_EDITOR_LINE_HEIGHT: number = 24 // Height required for one line in the HTML editor

export class HtmlEditor implements Component {
	editor: Editor
	private mode = HtmlEditorMode.WYSIWYG
	private active = false
	private domTextArea: HTMLTextAreaElement | null = null
	private attachedEditorDom: HTMLElement | null = null
	private _showBorders = false
	private minHeight: number | null = null
	private placeholderId: TranslationKey | null = null
	private placeholderDomElement: HTMLElement | null = null
	private value = stream("")
	private valueVersion = 0
	private htmlMonospace = true
	private areRelativeLinksAllowed = false
	private toolbarEnabled = false
	private toolbarAttrs: Omit<RichTextToolbarAttrs, "editor"> = {}
	private imagePasteEnabled: boolean | null = null
	private imagePasteHandler: ((files: File[], editor: Editor) => unknown) | null = null
	private staticLineAmount: number | null = null // Static amount of lines the editor shall allow at all times
	private isDisplayOnly: boolean = false
	private backgroundClass: string | null = null
	private findBarVisible = false
	private findBarShowReplace = false
	private findBarInitialQuery = ""
	private findBarInstanceKey = 0
	private readonly wysiwygFindTarget: FindReplaceTarget
	private readonly htmlFindTarget: FindReplaceTarget

	private readonly handleFocus = () => this.focus()
	private readonly handleBlur = () => this.blur()
	private readonly handleWysiwygInput = () => {
		if (this.editor.isAttached()) {
			this.value(this.editor.getValue())
		}
	}
	private readonly handlePasteImage = (event: ImagePasteEvent) => {
		if (!this.editor.isEditable()) {
			return
		}
		const allowPaste = this.imagePasteEnabled ?? (this.imagePasteHandler != null || this.toolbarAttrs.imageButtonClickHandler != null)
		if (!allowPaste) {
			return
		}
		const items = Array.from(event.detail?.clipboardData?.items ?? [])
		const imageFiles = items
			.filter((item) => /^image\//.test(item.type))
			.map((item) => item.getAsFile())
			.filter((file): file is File => file != null)
		if (imageFiles.length === 0) {
			return
		}
		if (this.imagePasteHandler) {
			this.imagePasteHandler(imageFiles, this.editor)
			return
		}
		for (const file of imageFiles) {
			const reader = new FileReader()
			reader.onload = () => {
				if (typeof reader.result === "string" && this.editor.isAttached()) {
					this.editor.insertImage(reader.result, { style: "max-width: 100%; height: auto;" })
					this.value(this.editor.getValue())
					m.redraw()
				}
			}
			reader.readAsDataURL(file)
		}
	}

	constructor(
		private readonly htmlSanitizer: HtmlSanitizerInterface,
		private label?: MaybeTranslation,
		private readonly injections?: () => Children,
	) {
		this.editor = new Editor(
			null,
			(html) =>
				this.htmlSanitizer.sanitizeFragment(html, {
					blockExternalContent: false,
					allowRelativeLinks: this.areRelativeLinksAllowed,
				}).fragment,
			null,
		)
		if (label) {
			this.editor.setAriaLabel(lang.getTranslationText(label))
		}
		this.wysiwygFindTarget = createEditorFindTarget(this.editor)
		this.htmlFindTarget = createTextAreaFindTarget(
			() => this.domTextArea,
			(newValue) => {
				this.value(newValue)
				this.resizeTextArea()
			},
			() => !this.editor.isEditable(),
		)
		this.editor.setFindReplaceHandler((showReplace, initialQuery) => {
			this.openFindReplace(showReplace, initialQuery)
		})
		this.view = this.view.bind(this)
	}

	setBackgroundClass(cssClass: string | null): HtmlEditor {
		this.backgroundClass = cssClass
		return this
	}

	view(): Children {
		let borderClasses =
			(this.mode === HtmlEditorMode.WYSIWYG ? "" : ".mt-16") +
			(this.backgroundClass ? "." + this.backgroundClass : "") +
			(this._showBorders ? (this.active && this.editor.isEnabled() ? ".editor-border-active.border-radius" : ".editor-border.border-radius") : "")

		const toolbarRow = this.renderToolbarRow(this.injections?.() ?? null)
		const labelText = this.label ? lang.getTranslationText(this.label) : ""

		const getPlaceholder = () =>
			!this.active && this.isEmpty()
				? m(
						".abs.text-ellipsis.noselect.z1.i.pr-4",
						{
							oncreate: (vnode) => (this.placeholderDomElement = vnode.dom as HTMLElement),
							onclick: () =>
								this.mode === HtmlEditorMode.WYSIWYG ? assertNotNull(this.editor.domElement).focus() : assertNotNull(this.domTextArea).focus(),
						},
						this.placeholderId ? lang.get(this.placeholderId) : "",
					)
				: null

		return m(".html-editor" + (this.mode === HtmlEditorMode.WYSIWYG ? ".text-break" : ""), { class: this.editor.isEnabled() ? "" : "disabled" }, [
			this.label ? m(".small.mt-24.mb-8", lang.getTranslationText(this.label)) : null,
			m(borderClasses, [
				getPlaceholder(),
				toolbarRow,
				this.mode === HtmlEditorMode.WYSIWYG
					? m(".wysiwyg.rel.overflow-hidden.selectable", [
							this.findBarVisible
								? m(FindReplaceBar, {
										instanceKey: this.findBarInstanceKey,
										target: this.wysiwygFindTarget,
										showReplace: this.findBarShowReplace,
										initialQuery: this.findBarInitialQuery,
										onClose: () => this.closeFindReplace(),
									})
								: null,
							m(this.editor, {
								oncreate: () => {
									this.attachWysiwygListeners()
								},
								onremove: () => {
									this.detachWysiwygListeners()
								},
							}),
						])
					: m(".html", [
							this.editor.isEnabled()
								? m(".rich-text-html-bar", [
										m("span.small", lang.get("editorLineCount_label", { "{count}": this.getHtmlLineCount() })),
										m(".flex.items-center", [
											m(
												BaseButton,
												{
													label: "editorFormatHtml_action",
													class: "rich-text-html-action state-bg",
													onclick: (e: MouseEvent) => {
														e.stopPropagation()
														this.formatCurrentHtml()
													},
												},
												lang.get("editorFormatHtml_action"),
											),
											m(IconButton, {
												label: "editorFindReplace_action",
												icon: Icons.Search,
												size: ButtonSize.Compact,
												click: (e) => {
													e.stopPropagation()
													this.openFindReplace(false)
												},
											}),
										]),
									])
								: null,
							this.findBarVisible
								? m(FindReplaceBar, {
										instanceKey: this.findBarInstanceKey,
										target: this.htmlFindTarget,
										showReplace: this.findBarShowReplace,
										initialQuery: this.findBarInitialQuery,
										onClose: () => this.closeFindReplace(),
									})
								: null,
							m("textarea.input-area.selectable.state-bg-2", {
								"aria-label": labelText,
								oncreate: (vnode) => {
									this.domTextArea = vnode.dom as HTMLTextAreaElement
									this.domTextArea.value = this.value()
									this.resizeTextArea()
								},
								onremove: () => {
									if (this.domTextArea) {
										this.value(this.domTextArea.value)
										this.domTextArea = null
									}
								},
								onfocus: () => this.focus(),
								onblur: () => this.blur(),
								onkeydown: (e: KeyboardEvent) => this.handleHtmlTextAreaKeyDown(e),
								oninput: () => {
									if (this.domTextArea) {
										this.value(this.domTextArea.value)
										this.resizeTextArea()
									}
								},
								style: {
									...(this.staticLineAmount
										? {
												"max-height": px(this.staticLineAmount * HTML_EDITOR_LINE_HEIGHT),
												"min-height": px(this.staticLineAmount * HTML_EDITOR_LINE_HEIGHT),
												overflow: "scroll",
											}
										: {
												"font-family": this.htmlMonospace ? "monospace" : "inherit",
												"min-height": this.minHeight ? px(this.minHeight) : "initial",
											}),
									...(this.isDisplayOnly && {
										"pointer-events": "none",
									}),
								},
								disabled: !this.editor.isEnabled(),
								readonly: this.editor.isReadOnly(),
							}),
						]),
			]),
		])
	}

	private renderToolbarRow(renderedInjections: Children): Children {
		if (!this.editor.isEnabled() || !(this.toolbarEnabled || renderedInjections)) {
			return null
		}
		return [
			m(".flex.sticky.pb-4", { style: { minHeight: px(component_size.button_height_compact + size.spacing_4 * 2 + size.spacing_4) } }, [
				this.renderHtmlEditingCheckbox(),
				m(".flex-end", { style: { marginLeft: "auto" } }, [
					this.toolbarEnabled && this.mode === HtmlEditorMode.WYSIWYG
						? m(RichTextToolbar, Object.assign({ editor: this.editor }, this.toolbarAttrs))
						: null,
					renderedInjections,
				]),
			]),
			m("hr.hr.mb-8"),
		]
	}

	private renderHtmlEditingCheckbox(): Children {
		return m("label.flex.items-center.align-self-center.gap-8.mr-8.small.click.flash.noselect", { style: { whiteSpace: "nowrap" } }, [
			m(Checkbox, {
				label: () => lang.getTranslationText("editAsHtml_action"),
				checked: this.mode === HtmlEditorMode.HTML,
				onChecked: (checked) => this.setHtmlEditing(checked),
			}),
		])
	}

	private setHtmlEditing(enabled: boolean) {
		this.mode = enabled ? HtmlEditorMode.HTML : HtmlEditorMode.WYSIWYG
		this.setValue(this.value())
	}

	insertAtCursor(text: string): this {
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			if (!this.active) {
				this.editor.domElement?.focus()
			}
			this.editor.insertHTML(text)
		} else if (this.domTextArea) {
			const textArea = this.domTextArea
			textArea.focus()
			textArea.setRangeText(text, textArea.selectionStart, textArea.selectionEnd, "end")
			this.value(textArea.value)
		}
		return this
	}

	removeText(text: string): this {
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			const html = this.editor.getHTML().split(text).join("")
			this.editor.initialized.promise.then(() => this.editor.setHTML(html))
			this.value(html)
		} else if (this.domTextArea) {
			this.domTextArea.value = this.domTextArea.value.split(text).join("")
			this.value(this.domTextArea.value)
		}
		return this
	}

	private attachWysiwygListeners() {
		const version = this.valueVersion
		this.editor.initialized.promise.then(() => {
			if (this.mode !== HtmlEditorMode.WYSIWYG || !this.editor.isAttached()) {
				return
			}
			// Only apply the stored value if no newer setValue() superseded it while awaiting init
			if (version === this.valueVersion) {
				this.editor.setHTML(this.value())
			}
			const dom = this.editor.domElement
			if (dom && this.attachedEditorDom !== dom) {
				this.detachDomFocusListeners()
				dom.addEventListener("focus", this.handleFocus)
				dom.addEventListener("blur", this.handleBlur)
				this.attachedEditorDom = dom
			}
			this.editor.removeChangeListener(this.handleWysiwygInput)
			this.editor.addChangeListener(this.handleWysiwygInput)
			this.editor.removeEventListener("pasteImage", this.handlePasteImage)
			this.editor.addEventListener("pasteImage", this.handlePasteImage)
		})
	}

	private detachWysiwygListeners() {
		if (this.editor.isAttached()) {
			this.value(this.editor.getValue())
			this.editor.removeChangeListener(this.handleWysiwygInput)
			this.editor.removeEventListener("pasteImage", this.handlePasteImage)
		}
		this.detachDomFocusListeners()
	}

	private detachDomFocusListeners() {
		if (this.attachedEditorDom) {
			this.attachedEditorDom.removeEventListener("focus", this.handleFocus)
			this.attachedEditorDom.removeEventListener("blur", this.handleBlur)
			this.attachedEditorDom = null
		}
	}

	private resizeTextArea() {
		if (this.domTextArea && !this.staticLineAmount) {
			this.domTextArea.style.height = "0px"
			this.domTextArea.style.height = this.domTextArea.scrollHeight + "px"
		}
	}

	private focus() {
		this.active = true
		m.redraw()
	}

	private blur() {
		this.active = false
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			if (this.editor.isAttached()) {
				this.value(this.editor.getValue())
			}
		} else if (this.domTextArea) {
			this.value(this.domTextArea.value)
		}
		m.redraw()
	}

	showBorders(): HtmlEditor {
		this._showBorders = true
		return this
	}

	setAreRelativeLinksAllowed(allowed: boolean): HtmlEditor {
		this.areRelativeLinksAllowed = allowed
		this.editor.setAreRelativeLinksAllowed(allowed)
		return this
	}

	setMinHeight(height: number): HtmlEditor {
		this.minHeight = height
		this.editor.setMinHeight(height)
		return this
	}

	/**
	 * Sets a static amount 'n' of lines the Editor should always render/allow.
	 * When using n+1 lines, the editor will instead begin to be scrollable.
	 * Currently, this overwrites min-height.
	 */
	setStaticNumberOfLines(numberOfLines: number): HtmlEditor {
		this.staticLineAmount = numberOfLines
		this.editor.setStaticNumberOfLines(numberOfLines)
		return this
	}

	setPlaceholderId(placeholderId: TranslationKey): HtmlEditor {
		this.placeholderId = placeholderId
		return this
	}

	getValue(): string {
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			if (this.editor.isAttached()) {
				return this.editor.getHTML()
			} else {
				return this.value()
			}
		} else {
			if (this.domTextArea) {
				return this.htmlSanitizer.sanitizeHTML(this.domTextArea.value, {
					blockExternalContent: false,
					allowRelativeLinks: this.areRelativeLinksAllowed,
				}).html
			} else {
				return this.value()
			}
		}
	}

	/**
	 * squire HTML editor usually has some HTML when appearing empty, sometimes we don't want that content.
	 */
	getTrimmedValue(): string {
		return this.isEmpty() ? "" : this.getValue()
	}

	setValue(html: string): HtmlEditor {
		const version = ++this.valueVersion
		this.value(html)
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			if (this.editor.isAttached()) {
				this.editor.setHTML(html)
			} else {
				this.editor.initialized.promise.then(() => {
					if (version === this.valueVersion && this.mode === HtmlEditorMode.WYSIWYG && this.editor.isAttached()) {
						this.editor.setHTML(html)
					}
				})
			}
		} else if (this.domTextArea) {
			this.domTextArea.value = html
			this.resizeTextArea()
		}
		return this
	}

	setShowOutline(show: boolean) {
		this.editor.setShowOutline(show)
		return this
	}

	isActive(): boolean {
		return this.active
	}

	isEmpty(): boolean {
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			return this.editor.isAttached() ? this.editor.isEmpty() : isEmptyHtml(this.value())
		} else {
			const raw = this.domTextArea ? this.domTextArea.value : this.value()
			return raw.trim() === ""
		}
	}

	/** set whether the dialog should be editable.*/
	setEnabled(enabled: boolean): HtmlEditor {
		this.editor.setEnabled(enabled)
		if (this.domTextArea) {
			this.domTextArea.disabled = !enabled
		}
		return this
	}

	//Only display the content, disables cursor events
	displayOnly() {
		this.isDisplayOnly = true
		return this
	}

	setReadOnly(readOnly: boolean): this {
		this.editor.setReadOnly(readOnly)
		if (this.domTextArea) {
			this.domTextArea.readOnly = readOnly
		}
		return this
	}

	setMode(mode: HtmlEditorMode): HtmlEditor {
		if (mode !== this.mode) {
			this.value(this.getValue())
			this.mode = mode
		}
		return this
	}

	setHtmlMonospace(monospace: boolean): HtmlEditor {
		this.htmlMonospace = monospace
		return this
	}

	/** show the rich text toolbar */
	enableToolbar(): this {
		this.toolbarEnabled = true
		return this
	}

	isToolbarEnabled(): boolean {
		return this.toolbarEnabled
	}

	/** toggle the visibility of the rich text toolbar */
	toggleToolbar(): this {
		this.toolbarEnabled = !this.toolbarEnabled
		return this
	}

	setToolbarOptions(attrs: Omit<RichTextToolbarAttrs, "editor">): this {
		this.toolbarAttrs = attrs
		return this
	}

	setImagePasteEnabled(enabled: boolean): this {
		this.imagePasteEnabled = enabled
		return this
	}

	setImagePasteHandler(handler: ((files: File[], editor: Editor) => unknown) | null): this {
		this.imagePasteHandler = handler
		return this
	}

	openFindReplace(showReplace: boolean = false, initialQuery: string = ""): void {
		this.findBarVisible = true
		this.findBarShowReplace = showReplace
		this.findBarInitialQuery = initialQuery
		this.findBarInstanceKey++
		m.redraw()
	}

	closeFindReplace(): void {
		if (this.findBarVisible) {
			this.findBarVisible = false
			this.wysiwygFindTarget.clearHighlights()
			this.htmlFindTarget.clearHighlights()
			m.redraw()
		}
	}

	isFindReplaceOpen(): boolean {
		return this.findBarVisible
	}

	formatCurrentHtml(): void {
		const raw = this.domTextArea ? this.domTextArea.value : this.value()
		const formatted = formatHtmlSource(raw)
		this.value(formatted)
		if (this.domTextArea) {
			this.domTextArea.value = formatted
			this.resizeTextArea()
		}
	}

	private getHtmlLineCount(): number {
		const raw = this.domTextArea ? this.domTextArea.value : this.value()
		return raw === "" ? 1 : raw.split("\n").length
	}

	private handleHtmlTextAreaKeyDown(e: KeyboardEvent): void {
		const mod = e.ctrlKey || e.metaKey
		if (mod) {
			const lower = e.key.toLowerCase()
			if (lower === "f" || lower === "h") {
				e.preventDefault()
				const selected = this.domTextArea ? this.domTextArea.value.slice(this.domTextArea.selectionStart, this.domTextArea.selectionEnd) : ""
				const initialQuery = selected.length > 0 && selected.length <= 120 && !selected.includes("\n") ? selected : ""
				this.openFindReplace(lower === "h", initialQuery)
				return
			}
		}

		if (e.key === "Tab" && this.domTextArea && this.editor.isEditable()) {
			e.preventDefault()
			const result = applyTextAreaIndent(this.domTextArea.value, this.domTextArea.selectionStart, this.domTextArea.selectionEnd, e.shiftKey)
			this.domTextArea.value = result.value
			this.domTextArea.setSelectionRange(result.selectionStart, result.selectionEnd)
			this.value(result.value)
			this.resizeTextArea()
		}
	}
}
