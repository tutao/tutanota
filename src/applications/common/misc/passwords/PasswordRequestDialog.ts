/**
 * Requests a password from the user. Stays open until the caller closes it, the error message returned by the action is shown at the password field.
 * @param props.action will be executed as an attempt to apply new password. Error message is the return value.
 */
import { MaybeTranslation, TranslationKey } from "../../../../ui/utils/LanguageViewModel.js"
import { Dialog, DialogType, INPUT } from "../../../../ui/base/Dialog.js"
import m from "mithril"
import { Autocomplete } from "../../../../ui/base/LegacyTextField.js"
import { Icon } from "../../../../ui/base/Icon.js"
import { Icons } from "../../../../ui/base/icons/Icons"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { PasswordFieldNew } from "./PasswordFieldNew"

export function showRequestPasswordDialog(props: {
	title?: MaybeTranslation
	messageText?: string
	action: (pw: string) => Promise<string>
	cancel: {
		textId: TranslationKey
		action: () => void
	} | null
}): Dialog {
	const title = props.title ? props.title : "enterYourPassword_title"
	let value = ""
	let errorMessage = ""
	let inProgress = false

	const doAction = async () => {
		// the action may take a while (e.g. deriving the key), it must not run twice
		if (inProgress) return
		inProgress = true
		m.redraw()
		try {
			errorMessage = await props.action(value)
		} finally {
			inProgress = false
			m.redraw()
		}
	}

	const dialog = Dialog.showActionDialog({
		title,
		type: DialogType.Popup_M,
		child: {
			view: () =>
				inProgress
					? m(Icon, {
							icon: Icons.Sync,
							class: "icon-32 icon-progress block mt-16 mb-16",
							style: {
								marginLeft: "auto",
								marginRight: "auto",
							},
						})
					: [
							props.messageText ? m(".smaller.mt-16", props.messageText) : null,
							m(
								".mt-16",
								m(PasswordFieldNew, {
									value,
									oninput: (newValue) => {
										value = newValue
										errorMessage = ""
									},
									autocompleteAs: Autocomplete.off,
									onReturnKeyPressed: () => doAction(),
									class: errorMessage ? "error-text-field" : "",
									doShowBorder: errorMessage === "",
									helpLabel: errorMessage ? () => errorMessage : null,
								}),
							),
							m(
								".flex-end.wrap.mt-24.gap-16",
								m(PrimaryButton, {
									width: "flex",
									label: "authenticate_action",
									onclick: () => doAction(),
								}),
							),
						],
		},
		okAction: null,
		allowCancel: props.cancel != null,
		cancelActionTextId: props.cancel?.textId,
		cancelAction: () => props.cancel?.action(),
	})

	// the password field contains some dummy inputs that would be focused by
	// the default focusOnLoad
	dialog.setFocusOnLoadFunction((dom: HTMLElement) => {
		const inputs = Array.from(dom.querySelectorAll(INPUT)) as Array<HTMLElement>
		inputs[inputs.length - 1].focus()
	})
	return dialog
}
