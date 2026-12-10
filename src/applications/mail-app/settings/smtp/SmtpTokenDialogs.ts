import m, { Children, Component } from "mithril"
import { SmtpToken } from "@tutao/entities/sys"
import { newPromise } from "@tutao/utils"
import { AccessBlockedError, NotAuthenticatedError } from "@tutao/rest-client/error"
import { Dialog, DialogType } from "../../../../ui/base/Dialog"
import { DialogHeaderBar } from "../../../../ui/base/DialogHeaderBar"
import { ButtonType } from "../../../../ui/base/Button"
import { lang, TranslationKey } from "../../../../ui/utils/LanguageViewModel"
import { TextField, TextFieldAttrs } from "../../../../ui/base/TextField"
import { DropDownSelectorNew, SelectorItem } from "../../../../ui/base/DropDownSelectorNew"
import { IconButton } from "../../../../ui/base/IconButton"
import { ButtonSize } from "../../../../ui/base/ButtonSize"
import { AllIcons, Icon, IconSize } from "../../../../ui/base/Icon"
import { Card } from "../../../../ui/base/Card"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { Icons } from "../../../../ui/base/icons/Icons"
import { copyToClipboard } from "../../../../ui/utils/ClipboardUtils"
import { formatDateTimeFromYesterdayOn, formatDateWithMonth } from "../../../../ui/utils/Formatter"
import { Keys } from "../../../../ui/utils/KeyboardKeys"
import { component_size, px, size } from "../../../../ui/size"
import { theme } from "../../../../ui/theme"
import { ToggleButton } from "../../../../ui/base/buttons/ToggleButton"
import { showRequestPasswordDialog } from "../../../common/misc/passwords/PasswordRequestDialog"
import { SmtpTokenFacade } from "../../../common/api/worker/facades/lazy/SmtpTokenFacade"
import { getSmtpMailboxName, SMTP_SUBMISSION_HOST, SMTP_SUBMISSION_PORT, SMTP_SUBMISSION_SECURITY, SmtpMailboxKind, SmtpSenderAddress } from "./SmtpTokenUtils"

function renderCopyButton(text: string): Children {
	return m(IconButton, {
		icon: Icons.CopyOutline,
		label: "copy_action",
		size: ButtonSize.Compact,
		click: () => copyToClipboard(text),
	})
}

function leadingIcon(icon: AllIcons): TextFieldAttrs["leadingIcon"] {
	return { icon, color: theme.on_surface_variant }
}

/** e.g. "Created 12 Mar 2026 · Last used yesterday 14:02" */
function formatTokenUsage(token: SmtpToken): string {
	const created = lang.getTranslationText("smtpCreatedAt_msg").replace("{date}", formatDateWithMonth(token.creationTime))
	const lastUsed = token.lastUsedTime
		? lang.getTranslationText("smtpLastUsedAt_msg").replace("{date}", formatDateTimeFromYesterdayOn(token.lastUsedTime))
		: lang.getTranslationText("smtpNotUsedYet_label")
	return `${created} · ${lastUsed}`
}

/** A row of the server settings card with the label on the left and the value on the right. */
function renderServerRow(label: TranslationKey, value: string, copyable: boolean = false): Children {
	return m(
		".flex.items-center.gap-12",
		{ style: { minHeight: px(component_size.button_height), paddingLeft: px(size.spacing_16), paddingRight: px(size.spacing_8) } },
		[
			m(".flex-grow.min-width-0.text-ellipsis", lang.getTranslationText(label)),
			m(".selectable.text-break.right", value),
			copyable ? renderCopyButton(value) : null,
		],
	)
}

/** A read-only text field with an icon and an optional copy button inside it. */
function renderReadOnlyField(label: TranslationKey, value: string, icon: AllIcons, copyable: boolean = false): Children {
	return m(TextField, {
		label,
		value,
		isReadOnly: true,
		class: "mt-16",
		leadingIcon: leadingIcon(icon),
		injectionsRight: copyable ? () => renderCopyButton(value) : undefined,
	})
}

/**
 * Shows everything needed to configure an SMTP client for the token.
 * @param message shown above the settings, e.g. after the token was created
 * @param token if passed, the details of an existing token are shown as well
 */
export function showSmtpConnectionDialog(
	tokenName: string,
	mailAddress: string,
	secret: string,
	message: TranslationKey | null = null,
	token: SmtpToken | null = null,
): void {
	const dialog = new Dialog(
		DialogType.EditMedium,
		class SmtpConnectionDialog implements Component {
			private isSecretRevealed = false

			view(): Children {
				// the dialog type has no nav background, so the content provides it with the same rounded corners as the dialog
				return m(".flex.col.height-100p.nav-bg.border-radius-8", [
					m(DialogHeaderBar, {
						left: [{ label: "close_alt", click: () => dialog.close(), type: ButtonType.Secondary }],
						middle: "smtpConfiguration_label",
					}),
					// min-height-0 so that it can shrink to its parent's size and not just overflow it
					m(".flex.col.mlr-16.mt-16.mb-16.min-height-0", [
						m(".flex.col.scroll-no-overlay", [
							m(".flex.items-center.gap-12", [
								m(Icon, { icon: Icons.SendOutline, size: IconSize.PX24, style: { fill: theme.on_surface_variant } }),
								m(".flex.col.min-width-0", [
									m(".b.uppercase.text-ellipsis", { title: tokenName }, tokenName),
									token ? m(".small.text-ellipsis", { style: { color: theme.on_surface_variant } }, formatTokenUsage(token)) : null,
								]),
							]),
							message ? m(".mt-16", lang.getTranslationText(message)) : null,
							m(
								".mt-16",
								m(Card, { shouldDivide: true }, [
									renderServerRow("smtpHost_label", SMTP_SUBMISSION_HOST, true),
									renderServerRow("smtpPort_label", String(SMTP_SUBMISSION_PORT), true),
									renderServerRow("smtpConnectionSecurity_label", SMTP_SUBMISSION_SECURITY),
									renderServerRow("smtpAuthenticationMethod_label", "PLAIN / LOGIN"),
								]),
							),
							m(".flex.col", [
								renderReadOnlyField("username_label", mailAddress, Icons.MailFilled, true),
								m(TextField, {
									label: "password_label",
									// read-only text fields render the value as text instead of an input, so the password type would not hide it
									value: this.isSecretRevealed ? secret : "*".repeat(secret.length),
									isReadOnly: true,
									class: "mt-16",
									leadingIcon: leadingIcon(Icons.GenericLockFilled),
									injectionsRight: () => [this.renderRevealIcon(), renderCopyButton(secret)],
								}),
							]),
						]),
					]),
				])
			}

			private renderRevealIcon(): Children {
				return m(ToggleButton, {
					title: this.isSecretRevealed ? "concealPassword_action" : "revealPassword_action",
					toggled: this.isSecretRevealed,
					onToggled: (_, e) => {
						this.isSecretRevealed = !this.isSecretRevealed
						e.stopPropagation()
					},
					icon: this.isSecretRevealed ? Icons.EyeCrossedFilled : Icons.EyeFilled,
					size: ButtonSize.Compact,
				})
			}
		},
	)
	dialog.setCloseHandler(() => dialog.close()).addShortcut({ key: Keys.ESC, exec: () => dialog.close(), help: "close_alt" })
	dialog.show()
}

/** Explanation at the top of the dialog like in the inbox rule dialog. */
function renderExplainer(icon: AllIcons, text: string): Children {
	return m(Card, { classes: ["mt-16", "center"], style: { padding: px(size.spacing_16) } }, [
		m(Icon, { icon, size: IconSize.PX32, style: { fill: theme.on_surface_variant } }),
		m(".smaller.mt-16", text),
	])
}

function renderSubmitButton(label: TranslationKey, onclick: () => unknown): Children {
	return m(".flex-end.wrap.mt-24.gap-16", m(PrimaryButton, { width: "flex", label, onclick }))
}

/**
 * Asks for the password of the logged-in user and runs the action with the derived auth verifier.
 * The dialog stays open with an error message if the password is wrong.
 * @return true if the action succeeded, false if the user cancelled
 */
function showAccountPasswordPrompt(smtpTokenFacade: SmtpTokenFacade, action: (authVerifier: string) => Promise<unknown>): Promise<boolean> {
	return newPromise((resolve, reject) => {
		const dialog = showRequestPasswordDialog({
			messageText: lang.getTranslationText("smtpReauthenticate_msg"),
			action: async (password) => {
				try {
					await action(await smtpTokenFacade.createAuthVerifier(password))
				} catch (e) {
					if (e instanceof NotAuthenticatedError) {
						return lang.getTranslationText("invalidPassword_msg")
					} else if (e instanceof AccessBlockedError) {
						return lang.getTranslationText("tooManyAttempts_msg")
					}
					dialog.close()
					reject(e)
					return ""
				}
				dialog.close()
				resolve(true)
				return ""
			},
			cancel: { textId: "cancel_action", action: () => resolve(false) },
		})
	})
}

export function showCreateSmtpTokenDialog(smtpTokenFacade: SmtpTokenFacade, senderAddresses: ReadonlyArray<SmtpSenderAddress>): void {
	if (senderAddresses.length === 0) {
		void Dialog.message("smtpNoEligibleAddress_msg")
		return
	}
	let name = ""
	let nameValid = true
	let selected: SmtpSenderAddress = senderAddresses[0]
	const items: Array<SelectorItem<SmtpSenderAddress>> = senderAddresses.map((address) => ({
		name: `${address.mailAddress} (${getSmtpMailboxName(address.mailbox)})`,
		value: address,
		group: lang.getTranslationText(address.mailbox.kind === SmtpMailboxKind.Personal ? "smtpPersonalMailboxes_label" : "sharedMailboxes_label"),
	}))

	const dialog = Dialog.showActionDialog({
		title: "smtpCreateToken_action",
		type: DialogType.Popup_M,
		child: {
			view: () => [
				renderExplainer(Icons.SendOutline, lang.getTranslationText("smtpCreateToken_msg")),
				m(".flex.col.mt-16", [
					m(TextField, {
						label: "smtpTokenName_label",
						value: name,
						oninput: (value: string) => {
							name = value
							nameValid = true
						},
						class: nameValid ? "" : "error-text-field",
						doShowBorder: nameValid,
						helpLabel: nameValid ? null : () => lang.getTranslationText("smtpTokenNameMissing_msg"),
					}),
					m(DropDownSelectorNew<SmtpSenderAddress>, {
						label: "smtpSenderAddress_label",
						class: "mt-16",
						items,
						selectedValue: selected,
						selectionChangedHandler: (value) => (selected = value),
					}),
				]),
				renderSubmitButton("add_action", () => create()),
			],
		},
		okAction: null,
	})

	const create = async () => {
		nameValid = name.trim() !== ""
		if (!nameValid) return
		const tokenName = name.trim()
		const sender = selected
		let appPassword = ""
		// the form stays open below the password prompt so that nothing is lost when the prompt is cancelled
		const created = await showAccountPasswordPrompt(smtpTokenFacade, async (authVerifier) => {
			;({ appPassword } = await smtpTokenFacade.createToken(sender.mailbox.groupInfo._id, sender.mailAddress, tokenName, authVerifier))
		})
		if (created) {
			dialog.close()
			showSmtpConnectionDialog(tokenName, sender.mailAddress, appPassword, "smtpTokenCreated_msg")
		}
	}
}

export function showDeleteSmtpTokenDialog(smtpTokenFacade: SmtpTokenFacade, token: SmtpToken): void {
	const dialog = Dialog.showActionDialog({
		title: "delete_action",
		type: DialogType.Popup_M,
		child: {
			view: () => [
				renderExplainer(Icons.TrashOutline, lang.getTranslation("smtpDeleteConfirm_msg", { "{name}": token.name }).text),
				renderSubmitButton("delete_action", () => deleteToken()),
			],
		},
		okAction: null,
	})

	const deleteToken = async () => {
		const deleted = await showAccountPasswordPrompt(smtpTokenFacade, (authVerifier) => smtpTokenFacade.deleteToken(token._id, authVerifier))
		if (deleted) {
			dialog.close()
		}
	}
}
