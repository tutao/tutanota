import m, { Children, Component, Vnode, VnodeDOM } from "mithril"
import { Icons } from "./icons/Icons"
import type { Editor, Listing, Style } from "../editor/Editor"
import { Alignment } from "../editor/Editor"
import { isEmpty, isNotEmpty, numberRange } from "../../platform-kit/utils"
import { font_size, px } from "../size"
import { createDropdown, DropdownButtonAttrs } from "./Dropdown.js"
import { lang, MaybeTranslation, TranslationKey } from "../utils/LanguageViewModel"
import { animations, height, opacity } from "../animation/Animations"
import { BrowserType } from "../../platform-kit/app-env/boot/ClientConstants"
import { ToggleButton } from "./buttons/ToggleButton.js"
import { IconButton, IconButtonAttrs } from "./IconButton.js"
import { ButtonSize } from "./ButtonSize.js"
import { Dialog } from "./Dialog.js"
import { ColorPickerView } from "./colorPicker/ColorPickerView.js"
import { theme } from "../theme"
import { ClientDetectorSingleton } from "../../platform-kit/app-env/boot/ClientDetector"

export interface RichTextToolbarAttrs {
	editor: Editor
	imageButtonClickHandler?: ((ev: Event, editor: Editor) => unknown) | null
	alignmentEnabled?: boolean
	fontSizeEnabled?: boolean
	leadingButtonAttrs?: Array<IconButtonAttrs>
	customButtonAttrs?: Array<IconButtonAttrs>
	isNonElevatedBackground?: boolean
}

export class RichTextToolbar implements Component<RichTextToolbarAttrs> {
	selectedSize = font_size.base
	recentTextColors: string[] = []
	constructor({ attrs }: Vnode<RichTextToolbarAttrs>) {
		try {
			this.selectedSize = parseInt(attrs.editor.squire!.getFontInfo()?.size!.slice(0, -2))
		} catch (e) {
			this.selectedSize = font_size.base
		}
	}

	oncreate(vnode: VnodeDOM<any>): void {
		const dom = vnode.dom as HTMLElement
		dom.style.height = "0"
		animateToolbar(dom, true)
	}

	onbeforeremove(vnode: VnodeDOM<any>): Promise<void> {
		return animateToolbar(vnode.dom as HTMLElement, false)
	}

	view({ attrs }: Vnode<RichTextToolbarAttrs>): Children {
		return m(
			`${attrs.isNonElevatedBackground ? "" : ".elevated-bg"}.overflow-hidden`,
			{
				style: {
					top: "0px",
					position:
						ClientDetectorSingleton.clientDetector.browser === BrowserType.SAFARI
							? ClientDetectorSingleton.clientDetector.isMacOS
								? "-webkit-sticky" // safari on macos
								: "inherit" // sticky changes the rendering order on iOS
							: "sticky", // normal browsers
				},
			},
			[
				m(
					".flex-end.wrap.items-center.mb-4.mt-4.ml-between-4",
					(attrs.leadingButtonAttrs ?? []).map((attrs) => m(IconButton, attrs)),
					this.renderStyleButtons(attrs),
					this.renderCustomButtons(attrs),
					this.renderAlignDropDown(attrs),
					this.renderSizeButtons(attrs),
					this.renderTextColorButton(attrs),
					this.renderRemoveFormattingButton(attrs),
				),
			],
		)
	}

	private renderStyleButtons(attrs: RichTextToolbarAttrs): Children {
		const { editor, imageButtonClickHandler } = attrs

		return [
			this.renderStyleToggleButton("b", lang.get("formatTextBold_msg") + " (Ctrl + B)", Icons.Bold, editor),
			this.renderStyleToggleButton("i", lang.get("formatTextItalic_msg") + " (Ctrl + I)", Icons.Italic, editor),
			this.renderStyleToggleButton("u", lang.get("formatTextUnderline_msg") + " (Ctrl + U)", Icons.Underline, editor),
			this.renderStyleToggleButton("c", lang.get("formatTextMonospace_msg"), Icons.Code, editor),
			this.renderStyleToggleButton("a", editor.hasStyle("a") ? lang.get("breakLink_action") : lang.get("makeLink_action"), Icons.Chainlink, editor),
			this.renderListToggleButton("ol", lang.get("formatTextOl_msg") + " (Ctrl + Shift + 9)", Icons.OrderedList, editor),
			this.renderListToggleButton("ul", lang.get("formatTextUl_msg") + " (Ctrl + Shift + 8)", Icons.UnorderedList, editor),
			imageButtonClickHandler
				? m(IconButton, {
						label: "insertImage_action",
						click: (ev) => imageButtonClickHandler(ev, editor),
						icon: Icons.PictureFilled,
						size: ButtonSize.Compact,
					})
				: null,
		]
	}

	private renderStyleToggleButton(style: Style, title: string, icon: Icons, editor: Editor): Children {
		return this.renderToggleButton(
			lang.makeTranslation(title, title),
			icon,
			() => editor.setStyle(!editor.hasStyle(style), style),
			() => editor.hasStyle(style),
		)
	}

	private renderListToggleButton(listing: Listing, title: string, icon: Icons, editor: Editor): Children {
		return this.renderToggleButton(
			lang.makeTranslation(title, title),
			icon,
			() =>
				editor.styles.listing === listing
					? editor.squire!.removeList()
					: listing === "ul"
						? editor.squire!.makeUnorderedList()
						: editor.squire!.makeOrderedList(),
			() => editor.styles.listing === listing,
		)
	}

	private renderToggleButton(title: MaybeTranslation, icon: Icons, click: () => void, isSelected: () => boolean): Children {
		return m(ToggleButton, {
			title: title,
			onToggled: click,
			icon: icon,
			toggled: isSelected(),
			size: ButtonSize.Compact,
		})
	}

	private renderCustomButtons(attrs: RichTextToolbarAttrs): Children {
		return (attrs.customButtonAttrs ?? []).map((attrs) => m(IconButton, attrs))
	}

	private renderAlignDropDown(attrs: RichTextToolbarAttrs): Children {
		if (attrs.alignmentEnabled === false) {
			return null
		}

		const alignButtonAttrs = (alignment: Alignment, title: TranslationKey, icon: Icons): DropdownButtonAttrs => {
			return {
				label: title,
				click: () => {
					attrs.editor.squire!.setTextAlignment(alignment)
					setTimeout(() => attrs.editor.squire!.focus(), 100) // blur for the editor is fired after the handler for some reason
					m.redraw()
				},
				icon: icon,
			}
		}

		return m(IconButton, {
			// label: () => "▼",
			label: "formatTextAlignment_msg",
			icon: this.alignIcon(attrs),
			size: ButtonSize.Compact,
			click: (e, dom) => {
				e.stopPropagation()
				createDropdown({
					width: 200,
					lazyButtons: () => [
						alignButtonAttrs("left", "formatTextLeft_msg", Icons.TextAlignLeft),
						alignButtonAttrs("center", "formatTextCenter_msg", Icons.TextAlignCenter),
						alignButtonAttrs("right", "formatTextRight_msg", Icons.TextAlignRight),
						alignButtonAttrs("justify", "formatTextJustify_msg", Icons.TextAlignJustify),
					],
				})(e, dom)
			},
		})
	}

	private alignIcon(attrs: RichTextToolbarAttrs) {
		switch (attrs.editor.styles.alignment) {
			case "left":
				return Icons.TextAlignLeft

			case "center":
				return Icons.TextAlignCenter

			case "right":
				return Icons.TextAlignRight

			case "justify":
				return Icons.TextAlignJustify
		}
	}

	private renderSizeButtons({ editor }: RichTextToolbarAttrs): Children {
		return m(IconButton, {
			label: "formatTextFontSize_msg",
			icon: Icons.TextHeight,
			size: ButtonSize.Compact,
			click: (e, dom) => {
				e.stopPropagation()
				createDropdown({
					lazyButtons: () =>
						numberRange(8, 144).map((n) => {
							return {
								label: lang.makeTranslation("font_size_" + n, n.toString()),
								click: () => {
									editor.squire!.setFontSize(px(n))
									this.selectedSize = n
									setTimeout(() => editor.squire!.focus(), 100) // blur for the editor is fired after the handler for some reason
									m.redraw()
								},
							}
						}),
				})(e, dom)
			},
		})
	}

	private renderTextColorButton({ editor }: RichTextToolbarAttrs): Children {
		const MAX_RECENT_COLORS = 8
		return m(IconButton, {
			label: "formatTextColor_action",
			icon: Icons.TextColor,
			size: ButtonSize.Compact,
			click: (e) => {
				e.stopPropagation()
				let color = ""
				editor.squire!.focus()
				const applyColor = (value: string) => {
					this.recentTextColors.splice(
						0,
						this.recentTextColors.length,
						...[value, ...this.recentTextColors.filter((recent) => recent !== value)].slice(0, MAX_RECENT_COLORS),
					)
					editor.squire!.setTextColor(value)
				}
				const dialog = Dialog.showActionDialog({
					title: "formatTextColor_action",
					child: () => [
						isNotEmpty(this.recentTextColors)
							? m(".mt-16", [
									m(".small.mb-8", lang.getTranslationText("recentTextColors_label")),
									m(
										".flex.wrap.gap-8",
										this.recentTextColors.map((recent) =>
											m("button.border-radius.flash", {
												"aria-label": recent,
												style: {
													width: px(30),
													height: px(30),
													backgroundColor: recent,
													border: `1px solid ${theme.outline}`,
													cursor: "pointer",
												},
												onclick: () => {
													dialog.close()
													applyColor(recent)
												},
											}),
										),
									),
								])
							: null,
						m(
							`${isEmpty(this.recentTextColors) ? ".mt-32" : ".mt-16"}`,
							m(ColorPickerView, {
								value: color,
								onselect: (newColor) => {
									color = newColor
								},
							}),
						),
					],
					okAction: (dialog) => {
						dialog.close()
						applyColor(color)
					},
				})
			},
		})
	}

	private renderRemoveFormattingButton(attrs: RichTextToolbarAttrs): Children {
		if (attrs.fontSizeEnabled === false) {
			return null
		}

		return m(IconButton, {
			label: "removeFormatting_action",
			icon: Icons.FormatClear,
			click: (e) => {
				e.stopPropagation()
				attrs.editor.squire!.removeAllFormatting()
			},
			size: ButtonSize.Compact,
		})
	}
}

export function animateToolbar(dom: HTMLElement, appear: boolean): Promise<void> {
	let childHeight = Array.from(dom.children)
		.map((domElement) => (domElement as HTMLElement).offsetHeight)
		.reduce((current: number, previous: number) => Math.max(current, previous), 0)
	return animations.add(dom, [height(appear ? 0 : childHeight, appear ? childHeight : 0), appear ? opacity(0, 1, false) : opacity(1, 0, false)]).then(() => {
		if (appear) {
			dom.style.height = ""
		}
	})
}
