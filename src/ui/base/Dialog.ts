import m, { Children, Component } from "mithril"
import type { ModalComponent } from "./Modal"
import { modal } from "./Modal"
import { displayOverlay } from "./Overlay"
import { LayerType } from "./RootView"
import { alpha, AlphaEnum, AnimationPromise, animations, DefaultAnimationTime, opacity, transform, TransformEnum } from "../animation/Animations"
import { ease } from "../animation/Easing"
import type { MaybeTranslation, Translation, TranslationKey } from "../utils/LanguageViewModel"
import { lang } from "../utils/LanguageViewModel"
import { focusNext, focusPrevious, keyboardEventToKeyPress, KeyManager, Shortcut } from "../utils/KeyManager"
import { getElevatedBackground, theme, ThemeId } from "../theme"
import { px, size } from "../size"
import { HabReminderImage, Icons } from "./icons/Icons"
import { Button, ButtonAttrs, ButtonColor, ButtonType } from "./Button.js"
import { DialogHeaderBar, DialogHeaderBarAttrs } from "./DialogHeaderBar"
import { LegacyTextField, LegacyTextFieldType } from "./LegacyTextField.js"
import type { DropDownSelectorAttrs, SelectorItemList } from "./DropDownSelector.js"
import { DropDownSelector } from "./DropDownSelector.js"
import { DEFAULT_ERROR, EnvProvider, TabIndex } from "../../platform-kit/app-env"
import { AriaWindow } from "../AriaUtils"
import { Styles } from "../styles"
import { assertNotNull, identity, isNull, lazy, newPromise, noOp, Thunk } from "../../platform-kit/utils"
import { getAsLazy, mapLazily, MaybeLazy } from "./MaybeLazy"
import type { DialogInjectionRightAttrs } from "./DialogInjectionRight"
import { DialogInjectionRight } from "./DialogInjectionRight"
import Stream from "mithril/stream"
import { TextField } from "./TextField"
import { isOfflineError } from "../../platform-kit/rest-client/error"
import { Keys } from "../utils/KeyboardKeys"
import { Checkbox } from "./Checkbox"

EnvProvider.assertMainOrNode()
export const INPUT = "input.text, input.tutaui-text-field, textarea, div[contenteditable='true']"

export const enum DialogType {
	Progress = "Progress",
	Alert = "Alert",
	Reminder = "Reminder",
	Popup_L = "Popup_L",
	EditSmall = "EditSmall",
	EditMedium = "EditMedium",
	EditLarger = "EditLarger",
	EditLarge = "EditLarge",
	MailEditor = "MailEditor",
	SetupWizard = "SetupWizard",
}

type Validator = () => Promise<TranslationKey | null>

export type ActionDialogProps = {
	title: MaybeTranslation
	child: Component | lazy<Children>
	validator?: Validator | null
	okAction: null | ((arg0: Dialog) => unknown)
	allowCancel?: MaybeLazy<boolean>
	allowOkWithReturn?: boolean
	okActionTextId?: MaybeTranslation
	cancelAction?: ((arg0: Dialog) => unknown) | null
	cancelActionTextId?: TranslationKey
	type?: DialogType
}

export interface TextInputDialogParams {
	/** title of the dialog */
	title: MaybeTranslation

	/** label of the text field */
	label: MaybeTranslation

	/** help label of the text field */
	infoMsgId?: MaybeTranslation

	/** initial value, if any */
	defaultValue?: string

	/** Called when "Ok" is clicked receiving the entered text. Must return null if the text is valid or an error messageId if the text is invalid, so an error message is shown. */
	inputValidator?: stringValidator

	/** Text field type to display (determines what keyboard to display on mobile devices) */
	textFieldType?: LegacyTextFieldType

	/** For pre-selecting a range of text when the input field is displayed */
	selectionRange?: [number, number]
}

export interface ChoiceCancellableResult<T> {
	value: T | null
	options: boolean[]
}

export class Dialog implements ModalComponent {
	private static keyboardHeight: number = 0
	view: ModalComponent["view"]
	visible: boolean
	private domDialog: HTMLElement | null = null
	private _shortcuts: Shortcut[]
	private focusOnLoadFunction: (dom: HTMLElement) => void
	private wasFocusOnLoadCalled: boolean
	private closeHandler: Thunk | null = null
	private focusedBeforeShown: HTMLElement | null = null
	private injectionRightAttrs: DialogInjectionRightAttrs<any> | null = null
	private docked: boolean = false
	private closeDockedOverlay: (() => void) | null = null

	constructor(
		private dialogType: DialogType,
		private childComponent: Component | Class<Component>,
	) {
		this.visible = false

		this.focusOnLoadFunction = (domDialog) => this.defaultFocusOnLoad(assertNotNull(domDialog))

		this.wasFocusOnLoadCalled = false
		this._shortcuts = [
			{
				key: Keys.TAB,
				shift: true,
				exec: () => (this.domDialog ? focusPrevious(this.domDialog) : false),
				help: "selectPrevious_action",
			},
			{
				key: Keys.TAB,
				shift: false,
				exec: () => (this.domDialog ? focusNext(this.domDialog) : false),
				help: "selectNext_action",
			},
		]

		this.view = (): Children => {
			const isEditLarge = dialogType === DialogType.EditLarge || dialogType === DialogType.MailEditor
			const isKeyboardOpen = Dialog.keyboardHeight > 0
			const margin = size.spacing_12
			const sidesMargin = Styles.get().isSingleColumnLayout() && isEditLarge ? "4px" : px(margin)
			const bottomMarginForType = isEditLarge ? 0 : margin
			// for android, bottomMarginForType is always applied regardless of whether keyboard is open or not
			const marginBottom = EnvProvider.get().isAndroidApp()
				? `calc(${px(bottomMarginForType)} + ${isKeyboardOpen ? px(Dialog.keyboardHeight) : "var(--safe-area-inset-bottom)"})`
				: px(isKeyboardOpen ? Dialog.keyboardHeight : bottomMarginForType)
			return m(
				this.getDialogWrapperClasses(this.dialogType),
				{
					style: {
						paddingTop: "var(--safe-area-inset-top)",
						paddingLeft: "var(--safe-area-inset-left)",
						paddingRight: "var(--safe-area-inset-right)",
					},
				},
				/** controls vertical alignment
				 * we need overflow-hidden (actually resulting in min-height: 0 instead of auto)
				 * here because otherwise the content of the dialog may make this wrapper grow bigger outside
				 * the window on some browsers, e.g. upgrade reminder on Firefox mobile */
				m(
					".flex.justify-center.align-self-stretch.rel.overflow-hidden" + (isEditLarge ? ".flex-grow" : ".transition-margin"),
					{
						// controls horizontal alignment
						style: {
							marginTop: px(margin),
							marginLeft: sidesMargin,
							marginRight: sidesMargin,
							marginBottom,
						},
					},
					[
						m(
							this.getDialogStyle(this.dialogType),
							{
								role: AriaWindow.Dialog,
								"aria-modal": "true",
								"aria-labelledby": "dialog-title",
								"aria-describedby": "dialog-message",
								onclick: (e: MouseEvent) => e.stopPropagation(),
								// do not propagate clicks on the dialog as the Modal expects all propagated clicks to be clicks on the background
								oncreate: (vnode) => {
									this.domDialog = vnode.dom as HTMLElement
									let animation: AnimationPromise | null = null

									if (isEditLarge) {
										this.domDialog.style.transform = `translateY(${window.innerHeight}px)`
										animation = animations.add(this.domDialog, transform(TransformEnum.TranslateY, window.innerHeight, 0))
									} else {
										const bgcolor = getElevatedBackground()
										const children = Array.from(this.domDialog.children) as Array<HTMLElement>
										for (let child of children) {
											child.style.opacity = "0"
										}
										this.domDialog.style.backgroundColor = `rgba(0, 0, 0, 0)`
										animation = Promise.all([
											animations.add(this.domDialog, alpha(AlphaEnum.BackgroundColor, bgcolor, 0, 1)),
											animations.add(children, opacity(0, 1, true), {
												delay: DefaultAnimationTime / 2,
											}),
										])
									}

									// select first input field. blur first to avoid that users can enter text in the previously focused element while the animation is running
									window.requestAnimationFrame(() => {
										const activeElement = document.activeElement as HTMLElement | null
										if (activeElement && typeof activeElement.blur === "function") {
											activeElement.blur()
										}
									})
									animation.then(() => {
										this.focusOnLoadFunction(assertNotNull(this.domDialog))

										this.wasFocusOnLoadCalled = true

										// Fall back to the CSS classes after completing the opening animation.
										// Because `bgcolor` is only calculated on create and not on theme change.
										if (this.domDialog != null && !isEditLarge) {
											this.domDialog.style.removeProperty("background-color")
										}
									})
								},
							},
							m(this.childComponent),
						),
						this.injectionRightAttrs ? m(DialogInjectionRight, this.injectionRightAttrs) : null,
					],
				),
			)
		}
	}

	setInjectionRight(injectionRightAttrs: DialogInjectionRightAttrs<any>) {
		this.injectionRightAttrs = injectionRightAttrs
	}

	private defaultFocusOnLoad(dom: HTMLElement) {
		const inputs = Array.from(dom.querySelectorAll(INPUT)) as Array<HTMLElement>
		const scrollableWrapper = dom.querySelector(".dialog-container.scroll") as HTMLElement | null

		if (inputs.length > 0) {
			inputs[0].focus()
		} else if (!scrollableWrapper) {
			let button = dom.querySelector("button")

			if (button) {
				button.focus()
			}
		} else {
			scrollableWrapper.tabIndex = Number(TabIndex.Default)
			scrollableWrapper.focus()
		}
	}

	/**
	 * By default, the focus is set on the first text field after this dialog is fully visible.
	 * This behavior can be overwritten by calling this function.
	 * If it has already been called, then calls it instantly
	 */
	setFocusOnLoadFunction(callback: Dialog["focusOnLoadFunction"]): this {
		this.focusOnLoadFunction = callback

		if (this.wasFocusOnLoadCalled) {
			this.focusOnLoadFunction(assertNotNull(this.domDialog))
		}
		return this
	}

	private getDialogWrapperClasses(dialogType: DialogType): string {
		// change direction of axis to handle resize of dialogs (iOS keyboard open changes size)
		let dialogWrapperStyle = ".fill-absolute.flex.items-stretch.flex-column"

		if (dialogType === DialogType.EditLarge || dialogType === DialogType.MailEditor) {
			dialogWrapperStyle += ".flex-start"
		} else {
			dialogWrapperStyle += ".flex-center" // vertical alignment
		}

		return dialogWrapperStyle
	}

	private getDialogStyle(dialogType: DialogType): string {
		let dialogStyle = ".dialog.elevated-bg.flex-grow.border-radius-top-8"

		if (dialogType === DialogType.Progress) {
			dialogStyle += ".dialog-width-s.dialog-progress.border-radius-bottom-8"
		} else if (dialogType === DialogType.Alert) {
			dialogStyle += ".dialog-width-alert.pt-16.border-radius-bottom-8"
		} else if (dialogType === DialogType.Reminder) {
			dialogStyle += ".dialog-width-m.pt-16.flex.flex-column.border-radius-bottom-8"
		} else if (dialogType === DialogType.Popup_L) {
			dialogStyle = ".dialog.flex-grow.border-radius-top-8.dialog-width-l.flex.flex-column.border-radius-bottom-8.nav-bg"
		} else if (dialogType === DialogType.EditSmall) {
			dialogStyle += ".dialog-width-s.flex.flex-column.border-radius-bottom-8"
		} else if (dialogType === DialogType.EditMedium) {
			dialogStyle += ".dialog-width-m.border-radius-bottom-8"
		} else if (dialogType === DialogType.EditLarge || dialogType === DialogType.EditLarger) {
			dialogStyle += ".dialog-width-l.border-radius-bottom-8"
		} else if (dialogType === DialogType.MailEditor) {
			dialogStyle = ".dialog.flex-grow.dialog-width-l.nav-bg.mail-editor-dialog"
		} else if (dialogType === DialogType.SetupWizard) {
			dialogStyle = ".dialog.flex-grow.border-radius-top-8.dialog-width-xl.border-radius-bottom-8.nav-bg"
		}

		return dialogStyle
	}

	addShortcut(shortcut: Shortcut): Dialog {
		this._shortcuts.push(shortcut)

		if (this.visible && !this.closeDockedOverlay) {
			KeyManager.get().registerModalShortcuts([shortcut])
		}

		return this
	}

	isDocked(): boolean {
		return this.docked && !Styles.get().isSingleColumnLayout()
	}

	setDocked(docked: boolean): Dialog {
		if (this.docked === docked) {
			return this
		}
		const wasVisible = this.visible
		if (wasVisible) {
			if (this.closeDockedOverlay) {
				this.closeDockedOverlay()
				this.closeDockedOverlay = null
			} else {
				modal.remove(this)
			}
			this.visible = false
		}
		this.docked = docked
		if (wasVisible) {
			this.show()
		}
		m.redraw()
		return this
	}

	toggleDocked(): Dialog {
		return this.setDocked(!this.docked)
	}

	private handleDockedKeyDown(e: KeyboardEvent): void {
		const keyPress = keyboardEventToKeyPress(e)
		if (keyPress.key.toLowerCase() === Keys.F1.code) {
			return
		}
		// Prevent keystrokes typed inside the non-blocking docked compose window from bubbling
		// to KeyManager's global document listener (which would trigger single-key navigation shortcuts like 's').
		e.stopPropagation()

		if (!keyPress.ctrlOrCmd) {
			return
		}
		const keyCode = keyPress.key.toLowerCase()
		for (const shortcut of this._shortcuts) {
			if (!shortcut.ctrlOrCmd) {
				continue
			}
			if (Boolean(shortcut.shift) !== keyPress.shift || Boolean(shortcut.alt) !== keyPress.alt) {
				continue
			}
			const expected = shortcut.key.code.toLowerCase()
			if (keyCode === expected || (expected === "enter" && keyCode === "enter") || (expected === " " && e.key === " ")) {
				const res = shortcut.exec(keyPress)
				if (res !== true) {
					e.preventDefault()
				}
				return
			}
		}
	}

	/**
	 * Sets a close handler to the dialog. If set the handler will be notified when onClose is called on the dialog.
	 * The handler must is then responsible for closing the dialog.
	 */
	setCloseHandler(closeHandler: (() => unknown) | null): Dialog {
		this.closeHandler = closeHandler
		return this
	}

	shortcuts(): Shortcut[] {
		return this._shortcuts
	}

	/**
	 * @param delay (in ms) Useful when the dialog needs to be shown in a specific layer, but not be immediately visible.
	 * DOES NOT change `visible` boolean, only the UI.
	 */
	show(delay: number = 0): Dialog {
		this.focusedBeforeShown = document.activeElement as HTMLElement

		if (this.isDocked()) {
			if (this.closeDockedOverlay) {
				this.closeDockedOverlay()
				this.closeDockedOverlay = null
			}
			this.visible = true
			this.closeDockedOverlay = displayOverlay(
				() => ({
					bottom: px(0),
					right: px(size.spacing_24),
					width: "min(640px, calc(100vw - 32px))",
					height: "min(700px, calc(100vh - 64px))",
					zIndex: LayerType.ForegroundMenu,
				}),
				{
					view: () =>
						m(
							".dialog.nav-bg.mail-editor-dialog.mail-editor-docked-window.fill-absolute.flex.flex-column",
							{
								role: AriaWindow.Dialog,
								"aria-modal": "false",
								"aria-labelledby": "dialog-title",
								onkeydown: (e: KeyboardEvent) => this.handleDockedKeyDown(e),
								oncreate: (vnode) => {
									this.domDialog = vnode.dom as HTMLElement
									requestAnimationFrame(() => {
										if (this.domDialog) {
											this.focusOnLoadFunction(this.domDialog)
											this.wasFocusOnLoadCalled = true
										}
									})
								},
							},
							m(this.childComponent),
						),
				},
				"slide-bottom",
				undefined,
				"mail-editor-docked-shadow",
			)
			m.redraw()
			return this
		}

		modal.display(this)
		this.visible = true

		// macrotask fun, schedule it after we had redrawn and initialized domDialog
		if (delay > 0) {
			setTimeout(() => {
				if (isNull(this.domDialog)) {
					console.warn("Tried to delay showing dialog, but domDialog is null")
					return
				}

				this.domDialog.classList.add("hidden")

				setTimeout(() => {
					this.domDialog?.classList.remove("hidden")
				}, delay)
			}, 0)
		}

		return this
	}

	/**
	 * Removes the dialog from the current view.
	 */
	close(): void {
		this.visible = false
		if (this.closeDockedOverlay) {
			this.closeDockedOverlay()
			this.closeDockedOverlay = null
		}
		modal.remove(this)
	}

	/**
	 * Should be called to close a dialog. Notifies the closeHandler about the close attempt.
	 */
	onClose(): void {
		if (this.closeHandler) {
			this.closeHandler()
		} else {
			this.close()
		}
	}

	popState(e: Event): boolean {
		this.onClose()
		return false
	}

	callingElement(): HTMLElement | null {
		return this.focusedBeforeShown
	}

	/**
	 * Is invoked from modal as the two animations (background layer opacity and dropdown) should run in parallel
	 * @returns {Promise.<void>}
	 */
	hideAnimation(): Promise<void> {
		let bgcolor =
			this.dialogType === DialogType.MailEditor || this.dialogType === DialogType.Popup_L || this.dialogType === DialogType.SetupWizard
				? theme.surface_container
				: getElevatedBackground()

		if (this.domDialog) {
			return Promise.all([
				animations.add(this.domDialog.children, opacity(1, 0, true)),
				animations.add(this.domDialog, alpha(AlphaEnum.BackgroundColor, bgcolor, 1, 0), {
					delay: DefaultAnimationTime / 2,
					easing: ease.linear,
				}),
			]).then(noOp)
		} else {
			return Promise.resolve()
		}
	}

	backgroundClick(e: MouseEvent) {}

	/**
	 * show a dialog with only a "ok" button
	 *
	 * @param messageIdOrMessageFunction the text to display
	 * @param infoToAppend {?string | lazy<Children>} some text or UI elements to show below the message
	 * @returns {Promise<void>} a promise that resolves after the dialog is fully closed
	 */
	static message(messageIdOrMessageFunction: MaybeTranslation, infoToAppend?: string | lazy<Children>): Promise<void> {
		return newPromise((resolve) => {
			let dialog: Dialog

			const closeAction = () => {
				dialog.close()
				setTimeout(() => resolve(), DefaultAnimationTime)
			}

			let lines = lang.getTranslationText(messageIdOrMessageFunction).split("\n")
			let testId = `dialog:${lang.getTestId(messageIdOrMessageFunction)}`

			if (typeof infoToAppend === "string") {
				lines.push(infoToAppend)
			}

			const buttonAttrs: ButtonAttrs = {
				label: "ok_action",
				click: closeAction,
				type: ButtonType.Primary,
			}
			dialog = new Dialog(DialogType.Alert, {
				view: () => [
					m(
						".dialog-max-height.dialog-contentButtonsBottom.text-break.text-prewrap.selectable.scroll",
						{
							"data-testid": testId,
						},
						[m(".text-break.selectable", lines.join("\n")), typeof infoToAppend === "function" ? infoToAppend() : null],
					),
					m(".flex-center.dialog-buttons", m(Button, buttonAttrs)),
				],
			})
				.setCloseHandler(closeAction)
				.addShortcut({
					key: Keys.RETURN,
					shift: false,
					exec: closeAction,
					help: "close_alt",
				})
				.addShortcut({
					key: Keys.ESC,
					shift: false,
					exec: closeAction,
					help: "close_alt",
				})
				.show()
		})
	}

	/**
	 * fallback for cases where we can't directly download and open a file
	 */
	static legacyDownload(filename: string, url: string): Promise<void> {
		return newPromise((resolve) => {
			let dialog: Dialog

			const closeAction = () => {
				dialog.close()
				setTimeout(() => resolve(), DefaultAnimationTime)
			}

			const closeButtonAttrs: ButtonAttrs = {
				label: "close_alt",
				click: closeAction,
				type: ButtonType.Primary,
			}
			const downloadButtonAttrs: ButtonAttrs = {
				label: "download_action",
				click: () => {
					const popup = open("", "_blank")
					if (popup) {
						popup.location = url
					}
					dialog.close()
					resolve()
				},
				type: ButtonType.Primary,
			}
			dialog = new Dialog(DialogType.Alert, {
				view: () =>
					m("", [
						m(".dialog-contentButtonsBottom.text-break", [m(Button, downloadButtonAttrs), m(".pt-16", lang.get("saveDownloadNotPossibleIos_msg"))]),
						m(".flex-center.dialog-buttons", m(Button, closeButtonAttrs)),
					]),
			})
				.setCloseHandler(closeAction)
				.show()
		})
	}

	/**
	 * Simpler version of {@link Dialog#confirmMultiple} with just two options: no and yes (or another confirmation).
	 * @return Promise, which is resolved with user selection - true for confirm, false for cancel.
	 */
	static confirm(
		messageIdOrMessageFunction: MaybeTranslation,
		confirmId: TranslationKey = "ok_action",
		infoToAppend?: string | lazy<Children>,
	): Promise<boolean> {
		return newPromise((resolve) => {
			const closeAction = (conf: boolean) => {
				dialog.close()
				setTimeout(() => resolve(conf), DefaultAnimationTime)
			}

			const buttonAttrs: Array<ButtonAttrs> = [
				{
					label: "cancel_action",
					click: () => closeAction(false),
					type: ButtonType.Secondary,
				},
				{
					label: confirmId,
					click: () => closeAction(true),
					type: ButtonType.Primary,
				},
			]
			const dialog = Dialog.confirmMultiple(messageIdOrMessageFunction, buttonAttrs, resolve, infoToAppend)
		})
	}

	/**
	 * Show a dialog with multiple selection options below the message.
	 * @param messageIdOrMessageFunction which displayed in the body
	 * @param buttons which are displayed below
	 * @param onclose which is called on shortcut or when dialog is closed any other way (e.g. back navigation). Not called when pressing
	 * one of the buttons.
	 * @param infoToAppend additional UI elements to show below the message
	 */
	static confirmMultiple(
		messageIdOrMessageFunction: MaybeTranslation,
		buttons: ReadonlyArray<ButtonAttrs>,
		onclose?: (positive: boolean) => unknown,
		infoToAppend?: string | lazy<Children>,
	): Dialog {
		let dialog: Dialog

		const closeAction = (positive: boolean) => {
			dialog.close()
			setTimeout(() => onclose && onclose(positive), DefaultAnimationTime)
		}

		// Wrap in a function to ensure that m() is called in every view() update for the infoToAppend
		function getContent(): Children {
			const additionalChild =
				typeof infoToAppend === "string"
					? m(".dialog-contentButtonsBottom.text-break.selectable", infoToAppend)
					: typeof infoToAppend === "function"
						? infoToAppend()
						: null

			return [lang.getTranslationText(messageIdOrMessageFunction), additionalChild]
		}

		dialog = new Dialog(DialogType.Alert, {
			view: () => [
				m("#dialog-message.dialog-max-height.dialog-contentButtonsBottom.text-break.text-prewrap.selectable.scroll", getContent()),
				buttons.length === 0
					? null
					: m(
							".flex-center.dialog-buttons",
							buttons.map((a) => m(Button, { colors: ButtonColor.Dialog, ...a })),
						),
			],
		})
			.setCloseHandler(() => closeAction(false))
			.addShortcut({
				key: Keys.ESC,
				shift: false,
				exec: () => closeAction(false),
				help: "cancel_action",
			})
		dialog.show()
		return dialog
	}

	/** show a dialog with several buttons on the bottom and return the option that was selected.
	 *
	 * never resolves if the user escapes out of the dialog without selecting an option.
	 * */
	static choice<T>(
		message: MaybeTranslation,
		choices: Array<{
			text: MaybeTranslation
			value: T
		}>,
	): Promise<T> {
		return newPromise((resolve) => {
			const choose = (choice: T) => {
				dialog.close()
				setTimeout(() => resolve(choice), DefaultAnimationTime)
			}

			const buttonAttrs = choices.map((choice) => {
				return {
					label: choice.text,
					click: () => choose(choice.value),
					type: ButtonType.Secondary,
				}
			})
			const dialog = Dialog.confirmMultiple(message, buttonAttrs)
		})
	}

	/**
	 * show a dialog with several buttons on the bottom and return the option that was selected.
	 *
	 * @return the choice the user made or null if the user escaped without selecting anything
	 */
	static choiceCancellable<T>(
		message: MaybeTranslation,
		choices: Array<{
			text: MaybeTranslation
			value: T
		}>,
		options?: Array<{
			text: Translation
			value: boolean
		}>,
	): Promise<ChoiceCancellableResult<T>> {
		return newPromise((resolve) => {
			let selection: T | null = null
			let selectionOptions: boolean[] = Array(options?.length ?? 0).fill(false)

			const choose = (choice: T) => {
				selection = choice
				dialog.onClose()
			}

			const buttonAttrs = choices.map((choice) => {
				return {
					label: choice.text,
					click: () => choose(choice.value),
					type: ButtonType.Secondary,
				}
			})

			const dialog = Dialog.confirmMultiple(
				message,
				buttonAttrs,
				() => resolve({ value: selection, options: selectionOptions }),
				() =>
					options
						? options.map((option, index) => {
								return (
									m(Checkbox, {
										label: () => option.text.text,
										class: "mt-16",
										checked: option.value,
										onChecked: (value) => {
											option.value = value
											selectionOptions[index] = option.value
										},
									}) ?? []
								)
							})
						: null,
			)
		})
	}

	/**
	 * Shows a (not-cancellable) multiple-choice dialog.
	 * @returns the selected option.
	 */
	static choiceVertical<T>(
		message: MaybeTranslation,
		choices: Array<{
			text: MaybeTranslation
			value: T
			type?: "primary" | "secondary"
		}>,
	): Promise<T> {
		return newPromise((resolve) => {
			const choose = (choice: T) => {
				dialog.close()
				setTimeout(() => resolve(choice), DefaultAnimationTime)
			}

			const buttonAttrs = choices.map((choice) => {
				return {
					label: choice.text,
					click: () => choose(choice.value),
					type: choice.type === "primary" ? ButtonType.Primary : ButtonType.Secondary,
				}
			})

			// Wrap in a function to ensure that m() is called in every view() update for the infoToAppend
			function getContent(): Children {
				return lang.getTranslationText(message)
			}

			const dialog = new Dialog(DialogType.Alert, {
				view: () =>
					m(".flex.flex-column.pl-24.pr-24.pb-8", [
						m("#dialog-message.dialog-max-height.text-break.text-prewrap.selectable.scroll", getContent()),
						buttonAttrs.length === 0
							? null
							: m(
									".flex.flex-column",
									buttonAttrs.map((a) => m(Button, a)),
								),
					]),
			})
			dialog.show()
		})
	}

	/**
	 * show a dialog (resp. monologue) with no buttons that can not be closed, not even with ESC.
	 */
	static deadEnd(message: MaybeTranslation) {
		const dialog = Dialog.confirmMultiple(message, [])
		dialog.addShortcut({
			key: Keys.ESC,
			shift: false,
			exec: noOp,
			help: "emptyString_msg",
		})
		dialog.addShortcut({
			key: Keys.F1,
			shift: false,
			exec: noOp,
			help: "emptyString_msg",
		})
	}

	// used in admin client
	static save(title: lazy<string>, saveAction: () => Promise<void>, child: Component): Promise<void> {
		return newPromise((resolve) => {
			let saveDialog: Dialog

			const closeAction = () => {
				saveDialog.close()
				setTimeout(() => resolve(), DefaultAnimationTime)
			}

			const onOk = () => {
				saveAction().then(() => {
					saveDialog.close()
					setTimeout(() => resolve(), DefaultAnimationTime)
				})
			}

			const actionBarAttrs: DialogHeaderBarAttrs = {
				left: [
					{
						label: "close_alt",
						click: closeAction,
						type: ButtonType.Secondary,
					},
				],
				right: [
					{
						label: "save_action",
						click: onOk,
						type: ButtonType.Primary,
					},
				],
				middle: lang.makeTranslation("title", title()),
			}
			saveDialog = new Dialog(DialogType.EditMedium, {
				view: () => m("", [m(DialogHeaderBar, actionBarAttrs), m(".plr-24.pb-16.text-break", m(child))]),
			})
				.setCloseHandler(closeAction)
				.show()
		})
	}

	static async updateReminder(allowDefer: boolean, updateConfirm: () => unknown): Promise<void> {
		const { ImageWithOptionsDialog } = await import("../dialogs/ImageWithOptionsDialog")

		return newPromise((resolve) => {
			let dialog: Dialog

			const closeAction = () => {
				dialog.close()
				setTimeout(() => resolve(), DefaultAnimationTime)
			}

			dialog = new Dialog(DialogType.EditMedium, {
				view: () =>
					m(
						".plr-24",
						m(ImageWithOptionsDialog, {
							image: `${EnvProvider.get().getPathPrefix()}/images/dynamic-color-svg/update.svg`,
							titleText: "updateNeeded_msg",
							messageText: allowDefer ? "updateFound_label" : "outdatedClient_msg",
							mainActionText: "update_action",
							mainActionClick: () => {
								updateConfirm()
								closeAction()
							},
							subActionText: allowDefer ? "upgradeReminderCancel_action" : null,
							subActionClick: () => {
								closeAction()
							},
						}),
					),
			})

			if (allowDefer) {
				dialog
					.setCloseHandler(() => closeAction())
					.addShortcut({
						key: Keys.ESC,
						shift: false,
						exec: () => closeAction(),
						help: "cancel_action",
					})
			}
			dialog.show()
		})
	}

	static upgradeReminder(title: string, message: string): Promise<boolean> {
		return newPromise((resolve) => {
			let dialog: Dialog

			const closeAction = (res: boolean) => {
				dialog.close()
				setTimeout(() => resolve(res), DefaultAnimationTime)
			}

			const buttonAttrs: Array<ButtonAttrs> = [
				{
					label: "upgradeReminderCancel_action",
					click: () => closeAction(false),
					type: ButtonType.Secondary,
				},
				{
					label: "showMoreUpgrade_action",
					click: () => closeAction(true),
					type: ButtonType.Primary,
				},
			]
			dialog = this.reminderDialog(title, message, HabReminderImage, buttonAttrs)
			dialog
				.setCloseHandler(() => closeAction(false))
				.addShortcut({
					key: Keys.ESC,
					shift: false,
					exec: () => closeAction(false),
					help: "cancel_action",
				})
				.show()
		})
	}

	static reminderDialog(title: string, message: string | lazy<Children>, image: string, buttonAttrs: Array<ButtonAttrs>): Dialog {
		return new Dialog(DialogType.Reminder, {
			view: () => [
				m(".dialog-contentButtonsBottom.text-break.scroll", [
					m(".h2.pb-16", title),
					m(".flex-direction-change.items-center", [
						m("#dialog-message.pb-16.selectable", typeof message === "function" ? message() : message),
						m("img.dialog-img.mb-16.bg-white.border-radius", {
							style: {
								"min-width": "150px",
							},
							src: image,
						}),
					]),
				]),
				m(
					".flex-center.dialog-buttons.flex-no-grow-no-shrink-auto",
					buttonAttrs.map((a) => m(Button, a)),
				),
			],
		})
	}

	static async showUnsubscribeFinishedDialog(success: boolean): Promise<void> {
		const { ImageWithOptionsDialog } = await import("../dialogs/ImageWithOptionsDialog")
		return newPromise((resolve) => {
			let dialog: Dialog

			const closeAction = () => {
				dialog.close()
				setTimeout(() => resolve(), DefaultAnimationTime)
			}

			dialog = new Dialog(DialogType.EditMedium, {
				view: () =>
					m(
						".plr-48",
						m(ImageWithOptionsDialog, {
							image: success
								? `${EnvProvider.get().getPathPrefix()}/images/newsletter-unsubscribe/unsubscribe_success.svg`
								: `${EnvProvider.get().getPathPrefix()}/images/newsletter-unsubscribe/unsubscribe_failure_${getUnsubscribeImageSuffix(theme.themeId)}.svg`,
							titleText: success ? "unsubscribeSuccessful_title" : "unsubscribeFailed_title",
							messageText: success ? "unsubscribeSuccessful_msg" : "unsubscribeFailed_msg",
							mainActionText: "ok_action",
							mainActionClick: () => {
								closeAction()
							},
							subActionText: null,
							subActionClick: () => {},
						}),
					),
			})
			dialog.show()
		})
	}

	static async showMigrationInitializationSuccessfulDialog(): Promise<void> {
		const { ImageWithOptionsDialog } = await import("../dialogs/ImageWithOptionsDialog")
		return newPromise((resolve) => {
			let dialog: Dialog

			const closeAction = () => {
				dialog.close()
				setTimeout(() => resolve(), DefaultAnimationTime)
			}

			dialog = new Dialog(DialogType.EditMedium, {
				view: () =>
					m(
						".plr-48",
						m(ImageWithOptionsDialog, {
							image: `${EnvProvider.get().getPathPrefix()}/images/imap-import/initialization-success.svg`,
							titleText: "migrationSetupComplete_title",
							messageText: "migrationSetupFinished_msg",
							mainActionText: "ok_action",
							mainActionClick: () => {
								closeAction()
							},
							subActionText: null,
							subActionClick: () => {},
						}),
					),
			})
			dialog.show()
		})
	}

	/**
	 * Shows a dialog with a text field input and ok/cancel buttons.
	 * @param   props.child either a component (object with view function that returns a Children) or a naked view Function
	 * @param   props.validator Called when "Ok" is clicked. Must return null if the input is valid or an error messageID if it is invalid, so an error message is shown.
	 * @param   props.okAction called after successful validation.
	 * @param   props.cancelAction called when allowCancel is true and the cancel button/shortcut was pressed.
	 * @returns the Dialog
	 */
	static showActionDialog(props: ActionDialogProps): Dialog {
		let dialog = this.createActionDialog(props)
		return dialog.show()
	}

	static createActionDialog(props: ActionDialogProps): Dialog {
		let dialog: Dialog
		const { title, child, okAction, validator, allowCancel, allowOkWithReturn, okActionTextId, cancelActionTextId, cancelAction, type } = Object.assign(
			{},
			{
				allowCancel: true,
				allowOkWithReturn: false,
				okActionTextId: "ok_action",
				cancelActionTextId: "cancel_action",
				type: DialogType.EditSmall,
				errorMessageStream: Stream(DEFAULT_ERROR), // No error = errorMessageStream value is an empty string ""
			},
			props,
		)

		const doCancel = () => {
			if (!allowCancel) return

			if (cancelAction) {
				cancelAction(dialog)
			}
			dialog.close()
		}

		const doAction = () => {
			if (!okAction) {
				return
			}

			let validationResult: Promise<TranslationKey | null> | null = null

			if (validator) {
				validationResult = validator()
			}

			let finalizer = Promise.resolve(validationResult).then((error_id) => {
				if (error_id) {
					Dialog.message(error_id)
				} else {
					okAction(dialog)
				}
			})

			if (validationResult instanceof Promise) {
				// breaking hard circular dependency
				import("../dialogs/ProgressDialog").then((module) =>
					module.showProgressDialog("pleaseWait_msg", finalizer, { delayDisplayMillis: 200, minDialogVisibilityMillis: 0 }),
				)
			}
		}

		// only respect first call in 500ms
		let preventAction = false
		const throttledDoAction = () => {
			if (!preventAction) {
				preventAction = true
				doAction()
				setTimeout(() => (preventAction = false), 500)
			}
		}

		const actionBarAttrs: DialogHeaderBarAttrs = {
			left: mapLazily(allowCancel, (allow) =>
				allow
					? [
							{
								label: cancelActionTextId,
								click: doCancel,
								type: ButtonType.Secondary,
							},
						]
					: [],
			),
			right: okAction
				? [
						{
							label: okActionTextId,
							click: throttledDoAction,
							type: ButtonType.Primary,
						},
					]
				: [],
			middle: title,
		}
		dialog = new Dialog(type, {
			view: () => [
				m(DialogHeaderBar, actionBarAttrs),
				m(".dialog-max-height.plr-24.pb-24.text-break.scroll", ["function" === typeof child ? child() : m(child)]),
			],
		}).setCloseHandler(doCancel)
		dialog.addShortcut({
			key: Keys.ESC,
			shift: false,
			exec: mapLazily(allowCancel, (allow) => allow && doCancel()),
			help: "cancel_action",
			enabled: getAsLazy(allowCancel),
		})

		if (allowOkWithReturn) {
			dialog.addShortcut({
				key: Keys.RETURN,
				shift: false,
				exec: throttledDoAction,
				help: "ok_action",
			})
		}
		return dialog
	}

	/**
	 * Shows a dialog with a text field input and ok/cancel buttons.
	 * @returns A promise resolving to the entered text. The returned promise is only resolved if "ok" is clicked.
	 */
	static showTextInputDialog(props: TextInputDialogParams): Promise<string> {
		return newPromise((resolve) => {
			Dialog.showProcessTextInputDialog(props, async (value) => resolve(value))
		})
	}

	/**
	 * Shows a dialog with a text field input and ok/cancel buttons. In contrast to {@link showTextInputDialog} the entered text is not returned but processed in the okAction.
	 */
	static showProcessTextInputDialog(props: TextInputDialogParams, okAction: (action: string) => Promise<unknown>) {
		let textFieldType = props.textFieldType ?? LegacyTextFieldType.Text

		let result = props.defaultValue ?? ""
		let dialog: Dialog
		const wrappedOkAction = async () => {
			try {
				await okAction(result)
				dialog.close()
			} catch (error) {
				if (!isOfflineError(error)) {
					dialog.close()
				}
				throw error
			}
		}
		dialog = Dialog.showActionDialog({
			title: props.title,
			child: () =>
				m(TextField, {
					label: props.label,
					value: result,
					type: textFieldType,
					leadingIcon: {
						icon: Icons.PenFilled,
						color: theme.on_surface_variant,
					},
					onReturnKeyPressed: wrappedOkAction,
					oninput: (newValue) => (result = newValue),
					onDomInputCreated: (dom) => {
						if (props.selectionRange) {
							dom.setSelectionRange(props.selectionRange[0], props.selectionRange[1])
						}
					},
					helpLabel: () => (props.infoMsgId ? lang.getTranslationText(props.infoMsgId) : ""),
				}),
			validator: async () => (props.inputValidator ? props.inputValidator(result) : null),
			allowOkWithReturn: true,
			okAction: wrappedOkAction,
		})
	}

	/**
	 * Shows a dialog with a text area input and ok/cancel buttons.
	 * @param titleId title of the dialog
	 * @param labelIdOrLabelFunction label of the text area
	 * @param infoMsgId help label of the text area
	 * @param value initial value
	 * @returns A promise resolving to the entered text. The returned promise is only resolved if "ok" is clicked.
	 */
	static showTextAreaInputDialog(
		titleId: TranslationKey,
		labelIdOrLabelFunction: MaybeTranslation,
		infoMsgId: TranslationKey | null,
		value: string,
	): Promise<string> {
		return newPromise((resolve) => {
			let result: string = value
			Dialog.showActionDialog({
				title: titleId,
				child: {
					view: () =>
						m(LegacyTextField, {
							label: labelIdOrLabelFunction,
							helpLabel: () => (infoMsgId ? lang.get(infoMsgId) : ""),
							value: result,
							oninput: (newValue) => (result = newValue),
							type: LegacyTextFieldType.Area,
						}),
				},
				okAction: (dialog: Dialog) => {
					resolve(result)
					dialog.close()
				},
			})
		})
	}

	/**
	 * Show a dialog with a dropdown selector
	 * @param titleId title of the dialog
	 * @param label label of the dropdown selector
	 * @param infoMsgId help label of the dropdown selector
	 * @param items selection set
	 * @param initialValue initial value
	 * @param dropdownWidth width of the dropdown
	 * @returns A promise resolving to the selected item. The returned promise is only resolved if "ok" is clicked.
	 */
	static showDropDownSelectionDialog<T>(
		titleId: TranslationKey,
		label: TranslationKey,
		infoMsgId: TranslationKey | null,
		items: SelectorItemList<T>,
		initialValue: T,
		dropdownWidth?: number,
	): Promise<T> {
		let selectedValue: T = initialValue
		return newPromise((resolve) => {
			Dialog.showActionDialog({
				title: titleId,
				child: {
					view: () =>
						// identity as type assertion
						m(
							DropDownSelector,
							identity<DropDownSelectorAttrs<T>>({
								label,
								items,
								selectedValue: selectedValue,
								selectionChangedHandler: (newValue) => (selectedValue = newValue),
							}),
						),
				},
				okAction: (dialog: Dialog) => {
					resolve(selectedValue)
					dialog.close()
				},
			})
		})
	}

	/** @deprecated use editDialog*/
	static largeDialog(headerBarAttrs: DialogHeaderBarAttrs, child: Component): Dialog {
		return new Dialog(DialogType.EditLarge, {
			view: () => {
				return m("", [m(DialogHeaderBar, headerBarAttrs), m(".dialog-container.scroll", m(".fill-absolute.plr-24", m(child)))])
			},
		})
	}

	static editDialog<T extends object>(headerBarAttrs: DialogHeaderBarAttrs, child: Class<Component<T>>, childAttrs: T): Dialog {
		return new Dialog(DialogType.EditLarge, {
			view: () =>
				m("", [
					/** fixed-height header with a title, left and right buttons that's fixed to the top of the dialog's area */
					headerBarAttrs.noHeader ? null : m(DialogHeaderBar, headerBarAttrs),
					/** variable-size child container that may be scrollable. */
					m(".dialog-container.scroll.hide-outline", m(".fill-absolute.plr-24", m(child, childAttrs))),
				]),
		})
	}

	static mailEditorDialog<T extends object>(headerBarAttrs: DialogHeaderBarAttrs, child: Class<Component<T>>, childAttrs: T): Dialog {
		return new Dialog(DialogType.MailEditor, {
			view: () =>
				m("", [
					headerBarAttrs.noHeader
						? null
						: m(DialogHeaderBar, {
								...headerBarAttrs,
								class: `mail-editor-dialog-header ${headerBarAttrs.class ?? ""}`.trim(),
							}),
					m(".dialog-container.scroll.hide-outline.mail-editor-dialog-container", m(".fill-absolute.plr-16", m(child, childAttrs))),
				]),
		}).setDocked(true)
	}

	static editMediumDialog<T extends object>(
		headerBarAttrs: DialogHeaderBarAttrs,
		child: Class<Component<T>>,
		childAttrs: T,
		dialogStyle?: Partial<CSSStyleDeclaration> | object,
		dialogBodyStyle?: Partial<CSSStyleDeclaration> | object,
	): Dialog {
		return new Dialog(DialogType.EditMedium, {
			view: () =>
				m(".flex.col.border-radius", { style: dialogStyle }, [
					/** fixed-height header with a title, left and right buttons that's fixed to the top of the dialog's area */
					headerBarAttrs.noHeader ? null : m(DialogHeaderBar, headerBarAttrs),
					/** variable-size child container that may be scrollable. */
					m(
						".scroll.hide-outline.plr-24.flex-grow",
						{
							style: { "overflow-x": "hidden", ...dialogBodyStyle },
						},
						m(child, {
							...childAttrs,
							onscroll: (event: Event) => {
								// Workaround for bug in iOS scrolling Without this, clicking
								// and dragging text field in iOS will cause modal contents to
								// move left and out of view.
								;(event.target! as HTMLElement).scrollTo({ left: 0 })
							},
						}),
					),
				]),
		})
	}

	static editSmallDialog<T extends object>(headerBarAttrs: DialogHeaderBarAttrs, child: () => Children): Dialog {
		return new Dialog(DialogType.EditSmall, {
			view: () => [
				/** fixed-height header with a title, left and right buttons that's fixed to the top of the dialog's area */
				headerBarAttrs.noHeader ? null : m(DialogHeaderBar, headerBarAttrs),
				/** variable-size child container that may be scrollable. */
				m(".scroll.hide-outline.plr-24", child()),
			],
		})
	}

	static openSetupWizardDialog<T extends object>(headerBarAttrs: DialogHeaderBarAttrs, child: () => Children): Dialog {
		return new Dialog(DialogType.SetupWizard, {
			view: () => [
				/** fixed-height header with a title, left and right buttons that's fixed to the top of the dialog's area */
				headerBarAttrs.noHeader ? null : m(DialogHeaderBar, headerBarAttrs),
				/** variable-size child container that may be scrollable. */
				m(".scroll.hide-outline.plr-24", child()),
			],
		})
	}

	static async viewerDialog<T extends object>(title: MaybeTranslation, child: Class<Component<T>>, childAttrs: T): Promise<void> {
		return newPromise((resolve) => {
			let dialog: Dialog

			const close = () => {
				dialog.close()
				resolve()
			}

			const headerAttrs: DialogHeaderBarAttrs = {
				left: [
					{
						label: "close_alt",
						click: close,
						type: ButtonType.Secondary,
					},
				],
				middle: title,
			}
			dialog = Dialog.editDialog(headerAttrs, child, childAttrs)
				.setCloseHandler(close)
				.addShortcut({
					key: Keys.ESC,
					exec: close,
					help: "close_alt",
				})
				.show()
		})
	}

	static onKeyboardSizeChanged(newSize: number): void {
		Dialog.keyboardHeight = newSize
		m.redraw()
	}
}

export type stringValidator = (arg0: string) => TranslationKey | null

function getUnsubscribeImageSuffix(themeId: string): ThemeId {
	switch (themeId) {
		case "light":
			return "light"
		case "dark":
			return "dark"
		case "light_secondary":
			return "light_secondary"
		case "dark_secondary":
			return "dark_secondary"
		default:
			return "light"
	}
}
