import m, { Children } from "mithril"
import type { ModalComponent } from "../../../../ui/base/Modal"
import { modal } from "../../../../ui/base/Modal"
import { px } from "../../../../ui/size"
import type { Shortcut } from "../../../../ui/utils/KeyManager"
import { isKeyPressed } from "../../../../ui/utils/KeyManager"
import type Stream from "mithril/stream"
import stream from "mithril/stream"
import { ShareCapability } from "../../../../platform-kit/app-env"
import { TemplatePopupResultRow } from "./TemplatePopupResultRow.js"
import { Icons } from "../../../../ui/base/icons/Icons"
import { TemplateExpander } from "./TemplateExpander.js"
import type { LanguageCode } from "../../../../ui/utils/LanguageViewModel"
import { lang, languageByCode } from "../../../../ui/utils/LanguageViewModel"
import { WindowFacadeSingleton } from "../../../common/misc/WindowFacade"
import type { ButtonAttrs } from "../../../../ui/base/Button.js"
import { Button, ButtonColor, ButtonType } from "../../../../ui/base/Button.js"
import { SELECT_NEXT_TEMPLATE, SELECT_PREV_TEMPLATE, TEMPLATE_SHORTCUT_PREFIX, TemplatePopupModel } from "../model/TemplatePopupModel.js"
import { attachDropdown, DomRectReadOnlyPolyfilled } from "../../../../ui/base/Dropdown.js"
import { debounce, downcast, neverNull } from "../../../../platform-kit/utils"
import { locator } from "../../../common/api/main/CommonLocator"
import { TemplateSearchBar } from "./TemplateSearchBar.js"
import { Editor } from "../../../../ui/editor/Editor"
import { getSharedGroupName } from "../../../common/sharing/GroupUtils"
import { createInitialTemplateListIfAllowed } from "../TemplateGroupUtils.js"
import { getConfirmation } from "../../../../ui/base/GuiUtils"
import { ScrollSelectList } from "../../../../ui/ScrollSelectList"
import { IconButton, IconButtonAttrs } from "../../../../ui/base/IconButton.js"
import { TEMPLATE_LIST_ENTRY_WIDTH, TEMPLATE_POPUP_HEIGHT, TEMPLATE_POPUP_TWO_COLUMN_MIN_WIDTH } from "./TemplateConstants.js"

import { PosRect } from "../../../../ui/utils/PosRect"
import { WindowSizeListener } from "../../../../ui/utils/WindowUtils"
import { EmailTemplate, TemplateGroupRoot, TemplateGroupRootTypeRef } from "@tutao/entities/tutanota"
import { hasCapabilityOnGroup } from "../../../../entities/sys/Utils"
import { idToElementId } from "@tutao/meta"
import { Keys } from "../../../../ui/utils/KeyboardKeys"

/**
 *    Creates a Modal/Popup that allows user to paste templates directly into the MailEditor.
 *    Also allows user to change desired language when pasting.
 */
export function showTemplatePopupInEditor(templateModel: TemplatePopupModel, editor: Editor, template: EmailTemplate | null, highlightedText: string) {
	const initialSearchString = template ? TEMPLATE_SHORTCUT_PREFIX + template.tag : highlightedText
	const cursorRect = editor.getCursorPosition()
	const editorRect = editor.getDOM().getBoundingClientRect()

	const onSelect = (text: string) => {
		editor.insertHTML(text)
		editor.focus()
	}

	let rect
	const availableHeightBelowCursor = window.innerHeight - cursorRect.bottom
	const popUpHeight = TEMPLATE_POPUP_HEIGHT + 10 // height + 10px offset for space from the bottom of the screen

	// By default the popup is shown below the cursor. If there is not enough space move the popup above the cursor
	const popUpWidth = editorRect.right - editorRect.left

	if (availableHeightBelowCursor < popUpHeight) {
		const diff = popUpHeight - availableHeightBelowCursor
		rect = new DomRectReadOnlyPolyfilled(editorRect.left, cursorRect.bottom - diff, popUpWidth, cursorRect.height)
	} else {
		rect = new DomRectReadOnlyPolyfilled(editorRect.left, cursorRect.bottom, popUpWidth, cursorRect.height)
	}

	const popup = new TemplatePopup(templateModel, rect, onSelect, initialSearchString, () => editor.focus())
	templateModel.search(initialSearchString)
	popup.show()
}

export class TemplatePopup implements ModalComponent {
	private _rect: PosRect
	private _shortcuts: Shortcut[]
	private _onSelect: (_: string) => void
	private _initialWindowWidth: number
	private _resizeListener: WindowSizeListener
	private _redrawStream: Stream<any>
	private readonly _templateModel: TemplatePopupModel
	private readonly _searchBarValue: Stream<string>
	private _selectTemplateButtonAttrs: ButtonAttrs
	private _inputDom: HTMLElement | null = null
	private _debounceFilter: (_: string) => void
	private focusedBeforeShown: HTMLElement | null = null

	constructor(
		templateModel: TemplatePopupModel,
		rect: PosRect,
		onSelect: (arg0: string) => void,
		initialSearchString: string,
		private readonly restoreEditorFocus?: () => void,
	) {
		this._rect = rect
		this._onSelect = onSelect
		this._initialWindowWidth = window.innerWidth

		this._resizeListener = () => {
			this._close()
		}

		this._searchBarValue = stream(initialSearchString)
		this._templateModel = templateModel
		this._shortcuts = [
			{
				key: Keys.ESC,
				enabled: () => true,
				exec: () => {
					this.restoreEditorFocus?.()

					this._close()

					m.redraw()
				},
				help: "closeTemplate_action",
			},
			{
				key: Keys.RETURN,
				enabled: () => true,
				exec: () => {
					const selectedContent = this._templateModel.getSelectedContent()

					if (selectedContent) {
						this._onSelect(selectedContent.text)

						this._close()
					}
				},
				help: "insertTemplate_action",
			},
			{
				key: Keys.UP,
				enabled: () => true,
				exec: () => {
					this._templateModel.selectNextTemplate(SELECT_PREV_TEMPLATE)
				},
				help: "selectPreviousTemplate_action",
			},
			{
				key: Keys.DOWN,
				enabled: () => true,
				exec: () => {
					this._templateModel.selectNextTemplate(SELECT_NEXT_TEMPLATE)
				},
				help: "selectNextTemplate_action",
			},
		]
		this._redrawStream = templateModel.searchResults.map((results) => {
			m.redraw()
		})
		this._selectTemplateButtonAttrs = {
			label: "selectTemplate_action",
			click: () => {
				const selected = this._templateModel.getSelectedContent()

				if (selected) {
					this._onSelect(selected.text)

					this._close()
				}
			},
			type: ButtonType.Primary,
		}
		this._debounceFilter = debounce(200, (value: string) => {
			templateModel.search(value)
		})

		this._debounceFilter(initialSearchString)
	}

	view: () => Children = () => {
		const showTwoColumns = this._isScreenWideEnough()

		return m(
			".flex.flex-column.abs.elevated-bg.border-radius.dropdown-shadow",
			{
				// Main Wrapper
				style: {
					width: px(this._rect.width),
					height: px(TEMPLATE_POPUP_HEIGHT),
					top: px(this._rect.top),
					left: px(this._rect.left),
				},
				onclick: (e: MouseEvent) => {
					this._inputDom?.focus()

					e.stopPropagation()
				},
				oncreate: () => {
					WindowFacadeSingleton.windowFacade.addResizeListener(this._resizeListener)
				},
				onremove: () => {
					WindowFacadeSingleton.windowFacade.removeResizeListener(this._resizeListener)
				},
			},
			[
				this._renderHeader(),
				m(".flex.flex-grow.scroll.mb-8", [
					m(
						".flex.flex-column.scroll" + (showTwoColumns ? ".pr-12" : ""),
						{
							style: {
								flex: "1 1 40%",
							},
						},
						this._renderList(),
					),
					showTwoColumns
						? m(
								".flex.flex-column.flex-grow-shrink-half",
								{
									style: {
										flex: "1 1 60%",
									},
								},
								this._renderRightColumn(),
							)
						: null,
				]),
			],
		)
	}

	_renderHeader(): Children {
		const selectedTemplate = this._templateModel.getSelectedTemplate()

		return m(".flex-space-between.center-vertically.pl-12.pr-4", [
			m(".flex-start", [m(".flex.center-vertically", this._renderSearchBar()), this._renderAddButton()]),
			m(".flex-end", [
				selectedTemplate
					? this._renderEditButtons(selectedTemplate) // Right header wrapper
					: null,
			]),
		])
	}

	_renderSearchBar: () => Children = () => {
		return m(TemplateSearchBar, {
			value: this._searchBarValue,
			placeholder: "filter_label",
			keyHandler: (keyPress) => {
				if (isKeyPressed(keyPress.key, Keys.DOWN, Keys.UP)) {
					// This duplicates the listener set in this._shortcuts
					// because the input consumes the event
					this._templateModel.selectNextTemplate(isKeyPressed(keyPress.key, Keys.UP) ? SELECT_PREV_TEMPLATE : SELECT_NEXT_TEMPLATE)

					return false
				} else {
					return true
				}
			},
			oninput: (value) => {
				this._debounceFilter(value)
			},
			oncreate: (vnode) => {
				this._inputDom = vnode.dom.firstElementChild as HTMLElement // firstElementChild is the input field of the input wrapper
			},
		})
	}

	_renderAddButton(): Children {
		const attrs = this._createAddButtonAttributes()

		return m(
			"",
			{
				onkeydown: (e: KeyboardEvent) => {
					// prevents tabbing into the background of the modal
					if (isKeyPressed(e.key, Keys.TAB) && !this._templateModel.getSelectedTemplate()) {
						this._inputDom?.focus()

						e.preventDefault()
					}
				},
			},
			attrs ? m(IconButton, attrs as IconButtonAttrs) : null,
		)
	}

	_createAddButtonAttributes(): IconButtonAttrs | null {
		const templateGroupInstances = this._templateModel.getTemplateGroupInstances()

		const writeableGroups = templateGroupInstances.filter((instance) =>
			hasCapabilityOnGroup(locator.logins.getUserController().user, instance.group, ShareCapability.Write),
		)

		if (templateGroupInstances.length === 0) {
			return {
				label: "createTemplate_action",
				click: () => {
					createInitialTemplateListIfAllowed().then((groupRoot) => {
						if (groupRoot) {
							this.showTemplateEditor(null, groupRoot)
						}
					})
				},
				icon: Icons.Plus,
				colors: ButtonColor.DrawerNav,
			}
		} else if (writeableGroups.length === 1) {
			return {
				label: "createTemplate_action",
				click: () => this.showTemplateEditor(null, writeableGroups[0].groupRoot),
				icon: Icons.Plus,
				colors: ButtonColor.DrawerNav,
			}
		} else if (writeableGroups.length > 1) {
			return attachDropdown({
				mainButtonAttrs: {
					label: "createTemplate_action",
					icon: Icons.Plus,
					colors: ButtonColor.DrawerNav,
				},
				childAttrs: async () =>
					writeableGroups.map((groupInstances) => {
						return {
							label: lang.makeTranslation(
								"group_name",
								getSharedGroupName(groupInstances.groupInfo, locator.logins.getUserController().userSettingsGroupRoot, true),
							),
							click: () => this.showTemplateEditor(null, groupInstances.groupRoot),
						}
					}),
			})
		} else {
			return null
		}
	}

	_renderEditButtons(selectedTemplate: EmailTemplate): Children {
		const selectedContent = this._templateModel.getSelectedContent()

		const selectedGroup = this._templateModel.getSelectedTemplateGroupInstance()

		const canEdit = !!selectedGroup && hasCapabilityOnGroup(locator.logins.getUserController().user, selectedGroup.group, ShareCapability.Write)
		return [
			m(".flex.flex-column.justify-center.mr-24", selectedContent ? m("", lang.get(languageByCode[selectedContent.languageCode].textId)) : ""),
			m(
				IconButton,
				attachDropdown({
					mainButtonAttrs: {
						label: "chooseLanguage_action",
						icon: Icons.Language,
					},
					childAttrs: async () =>
						selectedTemplate.contents.map((content) => {
							const langCode: LanguageCode = downcast(content.languageCode)
							return {
								label: languageByCode[langCode].textId,
								click: (e: MouseEvent) => {
									e.stopPropagation()
									this._templateModel.setSelectedContentLanguage(langCode)
									this._inputDom?.focus()
								},
							}
						}),
				}),
			),
			canEdit
				? [
						m(IconButton, {
							label: "editTemplate_action",
							click: () =>
								locator.entityClient
									.load(TemplateGroupRootTypeRef, idToElementId(neverNull(selectedTemplate._ownerGroup)))
									.then((groupRoot) => this.showTemplateEditor(selectedTemplate, groupRoot)),
							icon: Icons.PenFilled,
							colors: ButtonColor.DrawerNav,
						}),
						m(IconButton, {
							label: "remove_action",
							click: () => {
								getConfirmation("deleteTemplate_msg").confirmed(() => locator.entityClient.erase(selectedTemplate))
							},
							icon: Icons.TrashFilled,
							colors: ButtonColor.DrawerNav,
						}),
					]
				: null,
			m(".pr-4", m(".nav-bar-spacer")),
			m(
				"",
				{
					onkeydown: (e: KeyboardEvent) => {
						// prevents tabbing into the background of the modal
						if (isKeyPressed(e.key, Keys.TAB)) {
							this._inputDom?.focus()

							e.preventDefault()
						}
					},
				},
				m(Button, this._selectTemplateButtonAttrs),
			),
		]
	}

	_renderList(): Children {
		return m(ScrollSelectList, {
			items: this._templateModel.searchResults(),
			selectedItem: this._templateModel.selectedTemplate(),
			onItemSelected: this._templateModel.selectedTemplate,
			emptyListMessage: () => (this._templateModel.isLoaded() ? "nothingFound_label" : "loadingTemplates_label"),
			width: TEMPLATE_LIST_ENTRY_WIDTH,
			renderItem: (template: EmailTemplate) =>
				m(TemplatePopupResultRow, {
					template: template,
				}),
			onItemDoubleClicked: (_: EmailTemplate) => {
				const selected = this._templateModel.getSelectedContent()

				if (selected) {
					this._onSelect(selected.text)

					this._close()
				}
			},
		})
	}

	_renderRightColumn(): Children {
		const template = this._templateModel.getSelectedTemplate()

		if (template) {
			return [
				m(TemplateExpander, {
					template: template,
					model: this._templateModel,
				}),
			]
		} else {
			return null
		}
	}

	_isScreenWideEnough(): boolean {
		return window.innerWidth > TEMPLATE_POPUP_TWO_COLUMN_MIN_WIDTH
	}

	_getWindowWidthChange(): number {
		return window.innerWidth - this._initialWindowWidth
	}

	show() {
		this.focusedBeforeShown = document.activeElement as HTMLElement
		modal.display(this, false)
	}

	_close(): void {
		modal.remove(this)
	}

	backgroundClick(e: MouseEvent): void {
		this.restoreEditorFocus?.()
		this._close()
	}

	hideAnimation(): Promise<void> {
		return Promise.resolve()
	}

	onClose(): void {
		this._redrawStream.end(true)
	}

	shortcuts(): Shortcut[] {
		return this._shortcuts
	}

	popState(e: Event): boolean {
		return true
	}

	callingElement(): HTMLElement | null {
		return this.focusedBeforeShown
	}

	showTemplateEditor(templateToEdit: EmailTemplate | null, groupRoot: TemplateGroupRoot) {
		import("../../settings/TemplateEditor.js").then((editor) => {
			editor.showTemplateEditor(templateToEdit, groupRoot)
		})
	}
}
