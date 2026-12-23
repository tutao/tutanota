import m, { Children } from "mithril"
import { MailSubmissionCredential } from "@tutao/entities/tutanota"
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
import { Switch } from "../../../../ui/base/Switch"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { Icons } from "../../../../ui/base/icons/Icons"
import { copyToClipboard } from "../../../../ui/utils/ClipboardUtils"
import { formatDateTimeFromYesterdayOn, formatDateWithMonth } from "../../../../ui/utils/Formatter"
import { component_size, px, size } from "../../../../ui/size"
import { theme } from "../../../../ui/theme"
import { ToggleButton } from "../../../../ui/base/buttons/ToggleButton"
import { MessageBanner } from "../../../../ui/base/MessageBanner"
import { showRequestPasswordDialog } from "../../misc/passwords/PasswordRequestDialog"
import { MailSubmissionCredentialModel } from "./MailSubmissionCredentialModel"
import { clone, elementIdPart, isSameId } from "@tutao/meta"

export const SMTP_SUBMISSION_HOST = "smtp.tuta.com"
export const SMTP_SUBMISSION_PORT = 587
export const SMTP_SUBMISSION_SECURITY = "STARTTLS"

type MailSubmissionCredentialDetails = {
	name: string
	senderAddress: string
	secret: string
	saveToSentFolder: boolean
	credential: MailSubmissionCredential | null
}

function renderCopyButton(text: string): Children {
	return m(IconButton, {
		icon: Icons.CopyOutline,
		label: "copy_action",
		size: ButtonSize.Compact,
		click: () => copyToClipboard(text),
	})
}

function formatCredentialUsage(credential: MailSubmissionCredential): string {
	const created = lang.getTranslationText("mailSubmissionCreatedAt_msg").replace("{date}", formatDateWithMonth(credential.creationTime))
	const lastUsed = credential.lastUsedTime
		? lang.getTranslationText("mailSubmissionLastUsedAt_msg").replace("{date}", formatDateTimeFromYesterdayOn(credential.lastUsedTime))
		: lang.getTranslationText("mailSubmissionNotUsedYet_label")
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

function renderSaveToSentFolderSwitch(checked: boolean, onclick: (checked: boolean) => unknown, disabled: boolean = false): Children {
	const label = lang.getTranslationText("mailSubmissionSaveToSentFolder_label")
	return m(
		Card,
		{ classes: ["mt-16"], style: { padding: px(size.spacing_16) } },
		m(
			Switch,
			{
				checked,
				onclick,
				disabled,
				ariaLabel: label,
				togglePillPosition: "right",
				variant: "expanded",
			},
			label,
		),
	)
}

export function showMailSubmissionCredentialDialog(model: MailSubmissionCredentialModel, credential: MailSubmissionCredential): void {
	openMailSubmissionCredentialDialog(model, {
		name: credential.name,
		senderAddress: credential.senderAddress,
		secret: credential.secret,
		saveToSentFolder: credential.saveToSentFolder,
		credential,
	})
}

function openMailSubmissionCredentialDialog(
	model: MailSubmissionCredentialModel,
	details: MailSubmissionCredentialDetails,
	message: TranslationKey | null = null,
): void {
	let isSecretRevealed = false
	let isUpdating = false

	const getCurrentCredential = (): MailSubmissionCredential | null =>
		details.credential != null
			? (model.credentialsForAddress(details.senderAddress).find((c) => isSameId(c._id, details.credential!._id)) ?? details.credential)
			: (model.credentialsForAddress(details.senderAddress).find((c) => c.secret === details.secret) ?? null)

	const updateSaveToSentFolder = async (checked: boolean) => {
		const currentCredential = getCurrentCredential()
		if (currentCredential == null || isUpdating) return
		isUpdating = true
		m.redraw()
		try {
			const updated = clone(currentCredential)
			updated.saveToSentFolder = checked
			await model.updateCredential(updated)
			details.credential = updated
		} finally {
			isUpdating = false
			m.redraw()
		}
	}

	Dialog.showActionDialog({
		title: "mailSubmissionConfiguration_label",
		type: DialogType.Popup_M,
		child: () => {
			const currentCredential = getCurrentCredential()
			const secret = currentCredential?.secret ?? details.secret
			const saveToSentFolder = currentCredential?.saveToSentFolder ?? details.saveToSentFolder
			return [
				m(".flex.items-center.gap-12.mt-16", [
					m(Icon, { icon: Icons.SendOutline, size: IconSize.PX24, style: { fill: theme.on_surface_variant } }),
					m(".flex.col.min-width-0", [
						m(".b.uppercase.text-ellipsis", { title: details.name }, details.name),
						currentCredential
							? m(".small.text-ellipsis", { style: { color: theme.on_surface_variant } }, formatCredentialUsage(currentCredential))
							: null,
					]),
				]),
				message ? m(".mt-16", lang.getTranslationText(message)) : null,
				m(Card, { classes: ["mt-16"], shouldDivide: true }, [
					renderServerRow("mailSubmissionHost_label", SMTP_SUBMISSION_HOST, true),
					renderServerRow("mailSubmissionPort_label", String(SMTP_SUBMISSION_PORT), true),
					renderServerRow("mailSubmissionConnectionSecurity_label", SMTP_SUBMISSION_SECURITY),
					renderServerRow("mailSubmissionAuthenticationMethod_label", "PLAIN / LOGIN"),
				]),
				renderReadOnlyField("username_label", details.senderAddress, Icons.MailFilled, true),
				m(TextField, {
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
				}),
				renderSaveToSentFolderSwitch(saveToSentFolder, updateSaveToSentFolder, currentCredential == null || isUpdating),
			]
		},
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

function showAccountPasswordPrompt(model: MailSubmissionCredentialModel, action: (authVerifier: string) => Promise<unknown>): Promise<boolean> {
	return newPromise((resolve, reject) => {
		const dialog = showRequestPasswordDialog({
			messageText: lang.getTranslationText("mailSubmissionReauthenticate_msg"),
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

export function showMailSubmissionCredentialsDialog(model: MailSubmissionCredentialModel, senderAddress: string): void {
	Dialog.showActionDialog({
		title: "mailSubmissionCredentials_label",
		type: DialogType.Popup_M,
		child: () => {
			const credentials = model.credentialsForAddress(senderAddress)
			return [
				m(".mt-16.text-ellipsis", { title: senderAddress }, senderAddress),
				credentials.length === 0
					? m(MessageBanner, { translation: lang.getTranslation("noEntries_msg"), type: "base" })
					: credentials.map((credential) => renderCredentialCard(model, credential)),
				renderSubmitButton("createMailSubmissionCredential_action", () => showCreateMailSubmissionCredentialDialog(model, senderAddress)),
			]
		},
		okAction: null,
		cancelActionTextId: "close_alt",
	})
}

function renderCredentialCard(model: MailSubmissionCredentialModel, credential: MailSubmissionCredential): Children {
	return m(
		".mt-8",
		{ key: elementIdPart(credential._id) },
		m(
			Card,
			m(".flex.items-center.justify-between", [
				m(".flex-column.min-width-0.ml-8", [
					m(".text-ellipsis", { title: credential.name }, credential.name),
					m(".small.text-ellipsis", { style: { color: theme.on_surface_variant } }, formatCredentialUsage(credential)),
				]),
				m(".flex.ml-16.items-center", [
					m(IconButton, {
						label: "mailSubmissionShowConfiguration_action",
						icon: Icons.EyeOutline,
						size: ButtonSize.Normal,
						click: () => showMailSubmissionCredentialDialog(model, credential),
					}),
					m(IconButton, {
						label: "delete_action",
						icon: Icons.TrashOutline,
						size: ButtonSize.Normal,
						click: () => showDeleteMailSubmissionCredentialDialog(model, credential),
					}),
				]),
			]),
		),
	)
}

// An address that a mail submission credential can be created for, with the model of the mailbox it belongs to.
export type MailSubmissionCredentialSender = {
	address: string
	model: MailSubmissionCredentialModel
	group?: string // the name of the mailbox if there are multiple to choose from
}

export function showCreateMailSubmissionCredentialDialog(model: MailSubmissionCredentialModel, senderAddress: string): void {
	showCreateMailSubmissionCredentialForSendersDialog([{ address: senderAddress, model }])
}

export function showCreateMailSubmissionCredentialForSendersDialog(senders: ReadonlyArray<MailSubmissionCredentialSender>): void {
	if (senders.length === 0) return
	let name = ""
	let nameValid = true
	let saveToSentFolder = true
	let selected: MailSubmissionCredentialSender = senders[0]
	const items: Array<SelectorItem<MailSubmissionCredentialSender>> = senders.map((sender) => ({ name: sender.address, value: sender, group: sender.group }))

	const create = async () => {
		nameValid = name.trim() !== ""
		if (!nameValid) return
		const credentialName = name.trim()
		const sender = selected
		let appPassword = ""
		const created = await showAccountPasswordPrompt(sender.model, async (authVerifier) => {
			appPassword = await sender.model.createCredential(sender.address, credentialName, saveToSentFolder, authVerifier)
		})
		if (created) {
			dialog.close()
			const createdCredential = sender.model.credentialsForAddress(sender.address).find((credential) => credential.secret === appPassword) ?? null
			openMailSubmissionCredentialDialog(
				sender.model,
				{
					name: credentialName,
					senderAddress: sender.address,
					secret: appPassword,
					saveToSentFolder,
					credential: createdCredential,
				},
				"mailSubmissionCredentialCreated_msg",
			)
		}
	}

	const dialog = Dialog.showActionDialog({
		title: "createMailSubmissionCredential_action",
		type: DialogType.Popup_M,
		child: () => [
			renderExplainer(Icons.SendOutline, lang.getTranslation("createMailSubmissionCredential_msg", { "{address}": selected.address }).text),
			m(TextField, {
				label: "mailSubmissionCredentialName_label",
				value: name,
				oninput: (value: string) => {
					name = value
					nameValid = true
				},
				class: nameValid ? "mt-16" : "mt-16 error-text-field",
				doShowBorder: nameValid,
				helpLabel: nameValid ? null : () => lang.getTranslationText("mailSubmissionCredentialNameMissing_msg"),
			}),
			senders.length > 1
				? m(DropDownSelectorNew<MailSubmissionCredentialSender>, {
						label: "mailSubmissionSenderAddress_label",
						class: "mt-16",
						items,
						selectedValue: selected,
						selectionChangedHandler: (value) => (selected = value),
					})
				: renderReadOnlyField("mailSubmissionSenderAddress_label", selected.address, Icons.MailFilled),
			renderSaveToSentFolderSwitch(saveToSentFolder, (checked) => (saveToSentFolder = checked)),
			renderSubmitButton("add_action", create),
		],
		okAction: null,
	})
}

export function showDeleteMailSubmissionCredentialDialog(model: MailSubmissionCredentialModel, credential: MailSubmissionCredential): void {
	const deleteCredential = async () => {
		const deleted = await showAccountPasswordPrompt(model, (authVerifier) => model.deleteCredential(credential, authVerifier))
		if (deleted) {
			dialog.close()
		}
	}

	const dialog = Dialog.showActionDialog({
		title: "delete_action",
		type: DialogType.Popup_M,
		child: () => [
			renderExplainer(Icons.TrashOutline, lang.getTranslation("deleteMailSubmissionCredentialConfirm_msg", { "{name}": credential.name }).text),
			renderSubmitButton("delete_action", deleteCredential),
		],
		okAction: null,
	})
}
