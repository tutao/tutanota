import m, { Children } from "mithril"
import { SmtpToken } from "@tutao/entities/tutanota"
import { newPromise } from "@tutao/utils"
import { AccessBlockedError, NotAuthenticatedError } from "@tutao/rest-client/error"
import { Dialog, DialogType } from "../../../../ui/base/Dialog"
import { lang, TranslationKey } from "../../../../ui/utils/LanguageViewModel"
import { TextField } from "../../../../ui/base/TextField"
import { DropDownSelectorNew, SelectorItem } from "../../../../ui/base/DropDownSelectorNew"
import { IconButton } from "../../../../ui/base/IconButton"
import { ButtonSize } from "../../../../ui/base/ButtonSize"
import { Icon, IconSize } from "../../../../ui/base/Icon"
import { Card } from "../../../../ui/base/Card"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { Icons } from "../../../../ui/base/icons/Icons"
import { copyToClipboard } from "../../../../ui/utils/ClipboardUtils"
import { formatDateTimeFromYesterdayOn, formatDateWithMonth } from "../../../../ui/utils/Formatter"
import { component_size, px, size } from "../../../../ui/size"
import { theme } from "../../../../ui/theme"
import { ToggleButton } from "../../../../ui/base/buttons/ToggleButton"
import { MessageBanner } from "../../../../ui/base/MessageBanner"
import { showRequestPasswordDialog } from "../../misc/passwords/PasswordRequestDialog"
import { SmtpTokenModel } from "./SmtpTokenModel"
import { elementIdPart } from "@tutao/meta"

export const SMTP_SUBMISSION_HOST = "smtp.tuta.com"
export const SMTP_SUBMISSION_PORT = 587
export const SMTP_SUBMISSION_SECURITY = "STARTTLS"

function renderCopyButton(text: string): Children {
	return m(IconButton, {
		icon: Icons.CopyOutline,
		label: "copy_action",
		size: ButtonSize.Compact,
		click: () => copyToClipboard(text),
	})
}

function formatTokenUsage(token: SmtpToken): string {
	const created = lang.getTranslationText("smtpCreatedAt_msg").replace("{date}", formatDateWithMonth(token.creationTime))
	const lastUsed = token.lastUsedTime
		? lang.getTranslationText("smtpLastUsedAt_msg").replace("{date}", formatDateTimeFromYesterdayOn(token.lastUsedTime))
		: lang.getTranslationText("smtpNotUsedYet_label")
	return `${created} · ${lastUsed}`
}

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

function renderReadOnlyField(label: TranslationKey, value: string, icon: Icons, copyable: boolean = false): Children {
	return m(TextField, {
		label,
		value,
		isReadOnly: true,
		leadingIcon: { icon, color: theme.on_surface_variant },
		injectionsRight: copyable ? () => renderCopyButton(value) : undefined,
	})
}

export function showSmtpConnectionDialog(
	tokenName: string,
	mailAddress: string,
	secret: string | null,
	message: TranslationKey | null = null,
	token: SmtpToken | null = null,
): void {
	let isSecretRevealed = false

	Dialog.showActionDialog({
		title: "smtpConfiguration_label",
		type: DialogType.Popup_M,
		child: () => [
			m(".flex.items-center.gap-12.mt-16", [
				m(Icon, { icon: Icons.SendOutline, size: IconSize.PX24, style: { fill: theme.on_surface_variant } }),
				m(".flex.col.min-width-0", [
					m(".b.uppercase.text-ellipsis", { title: tokenName }, tokenName),
					token ? m(".small.text-ellipsis", { style: { color: theme.on_surface_variant } }, formatTokenUsage(token)) : null,
				]),
			]),
			message ? m(".mt-16", lang.getTranslationText(message)) : null,
			m(Card, { classes: ["mt-16"], shouldDivide: true }, [
				renderServerRow("smtpHost_label", SMTP_SUBMISSION_HOST, true),
				renderServerRow("smtpPort_label", String(SMTP_SUBMISSION_PORT), true),
				renderServerRow("smtpConnectionSecurity_label", SMTP_SUBMISSION_SECURITY),
				renderServerRow("smtpAuthenticationMethod_label", "PLAIN / LOGIN"),
			]),
			renderReadOnlyField("username_label", mailAddress, Icons.MailFilled, true),
			secret != null
				? m(TextField, {
						label: "password_label",
						value: isSecretRevealed ? secret : "*".repeat(secret.length),
						isReadOnly: true,
						leadingIcon: { icon: Icons.GenericLockFilled, color: theme.on_surface_variant },
						injectionsRight: () => [
							m(ToggleButton, {
								title: isSecretRevealed ? "concealPassword_action" : "revealPassword_action",
								toggled: isSecretRevealed,
								onToggled: (_, e) => {
									isSecretRevealed = !isSecretRevealed
									e.stopPropagation()
								},
								icon: isSecretRevealed ? Icons.EyeCrossedFilled : Icons.EyeFilled,
								size: ButtonSize.Compact,
							}),
							renderCopyButton(secret),
						],
					})
				: m(MessageBanner, { translation: lang.getTranslation("smtpPasswordShownOnce_msg"), type: "base" }),
		],
		okAction: null,
		cancelActionTextId: "close_alt",
	})
}

function renderExplainer(icon: Icons, text: string): Children {
	return m(Card, { classes: ["mt-16", "center"], style: { padding: px(size.spacing_16) } }, [
		m(Icon, { icon, size: IconSize.PX32, style: { fill: theme.on_surface_variant } }),
		m(".smaller.mt-16", text),
	])
}

function renderSubmitButton(label: TranslationKey, onclick: () => unknown): Children {
	return m(".flex-end.wrap.mt-24.gap-16", m(PrimaryButton, { width: "flex", label, onclick }))
}

function showAccountPasswordPrompt(model: SmtpTokenModel, action: (authVerifier: string) => Promise<unknown>): Promise<boolean> {
	return newPromise((resolve, reject) => {
		const dialog = showRequestPasswordDialog({
			messageText: lang.getTranslationText("smtpReauthenticate_msg"),
			action: async (password) => {
				try {
					await action(await model.createAuthVerifier(password))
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

export function showSmtpTokensDialog(model: SmtpTokenModel, senderAddress: string): void {
	Dialog.showActionDialog({
		title: "smtpTokens_label",
		type: DialogType.Popup_M,
		child: () => {
			const tokens = model.tokensForAddress(senderAddress)
			return [
				m(".mt-16.text-ellipsis", { title: senderAddress }, senderAddress),
				tokens.length === 0
					? m(MessageBanner, { translation: lang.getTranslation("noEntries_msg"), type: "base" })
					: tokens.map((token) => renderTokenCard(model, token)),
				renderSubmitButton("smtpCreateToken_action", () => showCreateSmtpTokenDialog(model, senderAddress)),
			]
		},
		okAction: null,
		cancelActionTextId: "close_alt",
	})
}

function renderTokenCard(model: SmtpTokenModel, token: SmtpToken): Children {
	return m(
		".mt-8",
		{ key: elementIdPart(token._id) },
		m(
			Card,
			m(".flex.items-center.justify-between", [
				m(".flex-column.min-width-0.ml-8", [
					m(".text-ellipsis", { title: token.name }, token.name),
					m(".small.text-ellipsis", { style: { color: theme.on_surface_variant } }, formatTokenUsage(token)),
				]),
				m(".flex.ml-16.items-center", [
					m(IconButton, {
						label: "smtpShowConfiguration_action",
						icon: Icons.EyeOutline,
						size: ButtonSize.Normal,
						click: () => showSmtpConnectionDialog(token.name, token.senderAddress, null, null, token),
					}),
					m(IconButton, {
						label: "delete_action",
						icon: Icons.TrashOutline,
						size: ButtonSize.Normal,
						click: () => showDeleteSmtpTokenDialog(model, token),
					}),
				]),
			]),
		),
	)
}

// An address that a token can be created for, with the model of the mailbox it belongs to.
export type SmtpTokenSender = {
	address: string
	model: SmtpTokenModel
	group?: string // the name of the mailbox if there are multiple to choose from
}

export function showCreateSmtpTokenDialog(model: SmtpTokenModel, senderAddress: string): void {
	showCreateSmtpTokenForSendersDialog([{ address: senderAddress, model }])
}

export function showCreateSmtpTokenForSendersDialog(senders: ReadonlyArray<SmtpTokenSender>): void {
	if (senders.length === 0) return
	let name = ""
	let nameValid = true
	let selected: SmtpTokenSender = senders[0]
	const items: Array<SelectorItem<SmtpTokenSender>> = senders.map((sender) => ({ name: sender.address, value: sender, group: sender.group }))

	const create = async () => {
		nameValid = name.trim() !== ""
		if (!nameValid) return
		const tokenName = name.trim()
		const sender = selected
		let appPassword = ""
		const created = await showAccountPasswordPrompt(sender.model, async (authVerifier) => {
			appPassword = await sender.model.createToken(sender.address, tokenName, authVerifier)
		})
		if (created) {
			dialog.close()
			// the password is not stored, this is the only time it can be shown
			showSmtpConnectionDialog(tokenName, sender.address, appPassword, "smtpTokenCreated_msg")
		}
	}

	const dialog = Dialog.showActionDialog({
		title: "smtpCreateToken_action",
		type: DialogType.Popup_M,
		child: () => [
			renderExplainer(Icons.SendOutline, lang.getTranslation("smtpCreateToken_msg", { "{address}": selected.address }).text),
			m(TextField, {
				label: "smtpTokenName_label",
				value: name,
				oninput: (value: string) => {
					name = value
					nameValid = true
				},
				class: nameValid ? "mt-16" : "mt-16 error-text-field",
				doShowBorder: nameValid,
				helpLabel: nameValid ? null : () => lang.getTranslationText("smtpTokenNameMissing_msg"),
			}),
			senders.length > 1
				? m(DropDownSelectorNew<SmtpTokenSender>, {
						label: "smtpSenderAddress_label",
						class: "mt-16",
						items,
						selectedValue: selected,
						selectionChangedHandler: (value) => (selected = value),
					})
				: renderReadOnlyField("smtpSenderAddress_label", selected.address, Icons.MailFilled),
			renderSubmitButton("add_action", create),
		],
		okAction: null,
	})
}

export function showDeleteSmtpTokenDialog(model: SmtpTokenModel, token: SmtpToken): void {
	const deleteToken = async () => {
		const deleted = await showAccountPasswordPrompt(model, (authVerifier) => model.deleteToken(token, authVerifier))
		if (deleted) {
			dialog.close()
		}
	}

	const dialog = Dialog.showActionDialog({
		title: "delete_action",
		type: DialogType.Popup_M,
		child: () => [
			renderExplainer(Icons.TrashOutline, lang.getTranslation("smtpDeleteConfirm_msg", { "{name}": token.name }).text),
			renderSubmitButton("delete_action", deleteToken),
		],
		okAction: null,
	})
}
