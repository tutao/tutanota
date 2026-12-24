import m, { Children } from "mithril"
import { EnvProvider } from "@tutao/app-env"
import { Dialog, DialogType } from "../../../../ui/base/Dialog.js"
import { lang, Translation, TranslationKey } from "../../../../ui/utils/LanguageViewModel.js"
import { TextField } from "../../../../ui/base/TextField.js"
import { Autocapitalize } from "../../../../ui/base/LegacyTextField.js"
import { Switch } from "../../../../ui/base/Switch.js"
import { Card } from "../../../../ui/base/Card.js"
import { Icon, IconSize } from "../../../../ui/base/Icon.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { MessageBanner } from "../../../../ui/base/MessageBanner.js"
import { MenuTitle } from "../../../../ui/titles/MenuTitle.js"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons.js"
import { isMailAddress } from "../../../../ui/utils/FormatUtils.js"
import { isTutaMailAddress } from "../../mailFunctionality/SharedMailUtils.js"
import { MailForwardingModel } from "./MailForwardingModel.js"
import { showVerifyMailForwardingRuleDialog } from "./VerifyMailForwardingRuleDialog.js"
import { mapMailForwardingError } from "./MailForwardingUiUtils.js"
import { theme } from "../../../../ui/theme.js"
import { px, size } from "../../../../ui/size.js"

EnvProvider.assertMainOrNode()

export function validateForwardingTargetAddress(targetAddress: string): TranslationKey | null {
	const cleaned = targetAddress.trim().toLowerCase()
	if (cleaned === "" || !isMailAddress(cleaned, false)) {
		return "mailForwardingTargetInvalid_msg"
	}
	if (isTutaMailAddress(cleaned)) {
		return "mailForwardingTargetTutaAddressError_msg"
	}
	return null
}

/**
 * Opens the Create Forwarding Rule Dialog for a specific alias row using Tuta's Popup_S dialog layout.
 * Follows the explainer-card + bare-input + toggle-card patterns from Inbox Rules, Signatures, and Key Verification.
 * On success, closes itself and immediately opens the Verification Code Dialog.
 */
export function showAddMailForwardingRuleDialog(model: MailForwardingModel, sourceAddress: string): void {
	let targetAddress: string = ""
	let keepCopy: boolean = true
	let targetValidationError: TranslationKey | null = null
	let serverError: Translation | null = null
	let isSubmitting: boolean = false

	let dialog: Dialog

	const onSubmit = async () => {
		if (isSubmitting) {
			return
		}
		if (!model.canCreateRuleForAddress(sourceAddress)) {
			serverError = lang.getTranslation("mailForwardingCustomDomainOnly_msg")
			m.redraw()
			return
		}
		targetValidationError = validateForwardingTargetAddress(targetAddress)
		serverError = null
		if (targetValidationError != null) {
			m.redraw()
			return
		}

		isSubmitting = true
		m.redraw()

		try {
			const result = await model.createRule(sourceAddress, targetAddress, keepCopy)
			dialog.close()
			showVerifyMailForwardingRuleDialog(model, result.rule, result.nextResendAt)
		} catch (error) {
			serverError = mapMailForwardingError(error)
		} finally {
			isSubmitting = false
			m.redraw()
		}
	}

	const form = {
		view: (): Children => {
			return [
				m(Card, { classes: ["mt-16", "center"], style: { padding: px(size.spacing_16) } }, [
					m(Icon, {
						icon: Icons.ArrowCurvedForwardFilled,
						size: IconSize.PX32,
						style: { fill: theme.on_surface_variant },
					}),
					m(".smaller.mt-16", lang.get("mailForwardingTargetAddressInfo_msg")),
					m(".smaller.mt-8", lang.get("mailForwardingExternalOnlyNote_msg")),
				]),
				m(".mt-24", m(MenuTitle, { content: lang.get("mailForwardingSourceAddress_label") })),
				m(
					Card,
					{ classes: ["mt-8"], style: { padding: px(size.spacing_16) } },
					m(".flex.items-center.gap-8.selectable", [
						m(Icon, {
							icon: Icons.MailOutline,
							size: IconSize.PX20,
							style: { fill: theme.on_surface_variant, flexShrink: "0" },
						}),
						m(".b.text-break.selectable", sourceAddress),
					]),
				),
				m(TextField, {
					label: "mailForwardingTargetAddress_label",
					value: targetAddress,
					autocapitalize: Autocapitalize.none,
					disabled: isSubmitting,
					oninput: (value) => {
						targetAddress = value
						serverError = null
						if (targetValidationError != null) {
							targetValidationError = validateForwardingTargetAddress(value)
						}
					},
					onblur: () => {
						if (targetAddress.trim() !== "") {
							targetValidationError = validateForwardingTargetAddress(targetAddress)
						}
					},
					doShowBorder: targetValidationError == null,
					class: targetValidationError != null ? "error-text-field mt-16" : "mt-16",
					helpLabel: targetValidationError != null ? () => lang.getTranslationText(targetValidationError!) : null,
					onReturnKeyPressed: () => {
						void onSubmit()
					},
				}),
				m(Card, { classes: ["mt-16"], style: { padding: px(size.spacing_16) } }, [
					m(
						Switch,
						{
							checked: keepCopy,
							disabled: isSubmitting,
							togglePillPosition: "right",
							variant: "expanded",
							ariaLabel: lang.get("mailForwardingKeepCopy_label"),
							onclick: (checked) => {
								keepCopy = checked
							},
						},
						lang.get("mailForwardingKeepCopy_label"),
					),
					m(".small.mt-4", { style: { color: theme.on_surface_variant } }, lang.get("mailForwardingKeepCopyInfo_msg")),
				]),
				serverError != null
					? m(
							".mt-16",
							m(MessageBanner, {
								translation: serverError,
								type: "error",
							}),
						)
					: null,
				m(
					".flex-end.wrap.mt-24.gap-16",
					m(PrimaryButton, {
						label: "save_action",
						width: "flex",
						disabled: isSubmitting,
						onclick: () => {
							void onSubmit()
						},
					}),
				),
			]
		},
	}

	dialog = Dialog.showActionDialog({
		type: DialogType.Popup_S,
		title: "mailForwardingAddTitle_title",
		child: form,
		okAction: null,
	})
}
