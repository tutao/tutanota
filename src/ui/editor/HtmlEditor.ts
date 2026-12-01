import m, { Children, Component } from "mithril"
import stream from "mithril/stream"
import { Editor } from "./Editor.js"
import type { MaybeTranslation, TranslationKey } from "../utils/LanguageViewModel"
import { lang } from "../utils/LanguageViewModel"
import { component_size, px, size } from "../size"
import { assertNotNull } from "../../platform-kit/utils"
import { RichTextToolbar, RichTextToolbarAttrs } from "../base/RichTextToolbar.js"
import { HtmlSanitizerInterface } from "../utils/HtmlSanitizerInterface"
import { Checkbox } from "../base/Checkbox"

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
	private _showBorders = false
	private minHeight: number | null = null
	private placeholderId: TranslationKey | null = null
	private placeholderDomElement: HTMLElement | null = null
	private value = stream("")
	private htmlMonospace = true
	private areRelativeLinksAllowed = false
	private toolbarEnabled = false
	private toolbarAttrs: Omit<RichTextToolbarAttrs, "editor"> = {}
	private staticLineAmount: number | null = null // Static amount of lines the editor shall allow at all times
	private isDisplayOnly: boolean = false
	private backgroundClass: string | null = null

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
		this.view = this.view.bind(this)
		this.initializeEditorListeners()
	}

	setBackgroundClass(cssClass: string | null): HtmlEditor {
		this.backgroundClass = cssClass
		return this
	}

	view(): Children {
		let borderClasses =
			(this.mode === HtmlEditorMode.WYSIWYG ? "" : ".mt-16") +
			(this.backgroundClass ? "." + this.backgroundClass : "") +
			(this._showBorders ? (this.active && this.editor.isEnabled() ? ".editor-border-active.border-radius" : ".editor-border.border-radius.") : "")

		const toolbarRow = this.renderToolbarRow(this.injections?.() ?? null)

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
							m(this.editor, {
								oncreate: () => {
									this.editor.initialized.promise.then(() => this.editor.setHTML(this.value()))
								},
								onremove: () => {
									this.value(this.getValue())
								},
							}),
						])
					: m(
							".html",
							m("textarea.input-area.selectable.state-bg-2", {
								oncreate: (vnode) => {
									this.domTextArea = vnode.dom as HTMLTextAreaElement
									if (!this.isEmpty()) {
										this.domTextArea.value = this.value()
									}
								},
								onfocus: () => this.focus(),
								onblur: () => this.blur(),
								oninput: () => {
									if (this.domTextArea) {
										this.domTextArea.style.height = "0px"
										this.domTextArea.style.height = this.domTextArea.scrollHeight + "px"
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
						),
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
		this.initializeEditorListeners()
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

	private initializeEditorListeners() {
		this.editor.initialized.promise.then(() => {
			const dom = assertNotNull(this.editor?.domElement)
			dom.onfocus = () => this.focus()
			dom.onblur = () => this.blur()
		})
	}

	private focus() {
		this.active = true
		m.redraw()
	}

	private blur() {
		this.active = false
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			this.value(this.editor.getValue())
		} else {
			this.value(assertNotNull(this.domTextArea).value)
		}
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
		if (this.mode === HtmlEditorMode.WYSIWYG) {
			this.editor.initialized.promise.then(() => this.editor.setHTML(html))
		} else if (this.domTextArea) {
			this.domTextArea.value = html
		}
		this.value(html)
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
		// either nothing or default squire content
		return this.value() === "" || new RegExp(/^<div( dir=["'][A-z]*["'])?><br><\/div>$/).test(this.value())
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
		this.mode = mode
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
}
