import m, { Children } from "mithril"
import { MailForwardingRule } from "@tutao/entities/tutanota"
import { MailForwardingRuleStatus } from "../../../../entities/tutanota/Utils.js"
import { EnvProvider } from "@tutao/app-env"
import { Dialog, DialogType } from "../../../../ui/base/Dialog.js"
import { lang, Translation } from "../../../../ui/utils/LanguageViewModel.js"
import { Card } from "../../../../ui/base/Card.js"
import { Switch } from "../../../../ui/base/Switch.js"
import { MessageBanner } from "../../../../ui/base/MessageBanner.js"
import { PrimaryButton, SecondaryButton } from "../../../../ui/base/buttons/VariantButtons.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { theme } from "../../../../ui/theme.js"
import { getMailForwardingRuleSourceAddress, MailForwardingModel } from "./MailForwardingModel.js"
import { showVerifyMailForwardingRuleDialog } from "./VerifyMailForwardingRuleDialog.js"
import {
	confirmAndDeleteForwardingRule,
	mapMailForwardingError,
	renderForwardingPolicyBadges,
	renderForwardingRoute,
	renderForwardingStatusBadge,
} from "./MailForwardingUiUtils.js"

EnvProvider.assertMainOrNode()

/**
 * Opens the Manage / Edit Forwarding Rule Dialog (or read-only Forwarding Details Dialog)
 * using Tuta's Popup_S dialog layout and divided Card sections matching Key Verification and Signatures.
 */
export function showManageMailForwardingRuleDialog(model: MailForwardingModel, rule: MailForwardingRule): void {
	const sourceAddress = getMailForwardingRuleSourceAddress(rule)
	const isPending = rule.status === MailForwardingRuleStatus.PENDING
	const initialEnabled = rule.status === MailForwardingRuleStatus.ACTIVE
	const initialKeepCopy = rule.keepCopy

	const isAliasDisabled = model.isSourceAddressDisabled(rule)
	const canEdit = model.canEditRule(rule) && !isAliasDisabled
	const canDelete = model.canDeleteRule(rule)
	const canVerify = model.canVerifyRule(rule)
	const canEnable = model.canEnableRule(rule)
	const canDisable = model.canDisableRule(rule)
	const hasMutatingActions = canEdit || canDelete || canVerify

	let enabled = initialEnabled
	let keepCopy = initialKeepCopy
	let isSubmitting = false
	let errorMessage: Translation | null = null

	let dialog: Dialog

	const hasChanges = () => keepCopy !== initialKeepCopy || (!isPending && enabled !== initialEnabled)

	const onSave = async () => {
		if (isSubmitting || !canEdit || !hasChanges()) {
			return
		}
		isSubmitting = true
		errorMessage = null
		m.redraw()

		try {
			const nextKeepCopy = keepCopy !== initialKeepCopy ? keepCopy : null
			const nextEnabled = !isPending && enabled !== initialEnabled ? enabled : null
			await model.updateRule(rule, nextKeepCopy, nextEnabled)
			dialog.close()
		} catch (error) {
			errorMessage = mapMailForwardingError(error)
		} finally {
			isSubmitting = false
			m.redraw()
		}
	}

	const onDelete = async () => {
		if (isSubmitting || !canDelete) {
			return
		}
		const deleted = await confirmAndDeleteForwardingRule(model, rule)
		if (deleted) {
			dialog.close()
		}
	}

	const onVerify = () => {
		if (isSubmitting || !canVerify) {
			return
		}
		dialog.close()
		showVerifyMailForwardingRuleDialog(model, rule)
	}

	const form = {
		view: (): Children => {
			// When rule started ACTIVE and canDisable is true, allow toggling between false and its initial true before saving.
			// When rule started DISABLED, only allow enabling if canEnable is true.
			const enabledToggleDisabled = isSubmitting || (initialEnabled ? !canDisable : !canEnable)

			return [
				m(Card, { classes: ["mt-16"], shouldDivide: true }, [
					m(".p-16", [
						renderForwardingRoute(sourceAddress, rule.targetAddress),
						m(".flex.items-center.flex-wrap.gap-8.mt-12", [
							renderForwardingStatusBadge(rule.status as MailForwardingRuleStatus),
							renderForwardingPolicyBadges(model, rule),
						]),
					]),
					m(
						".p-16.smaller",
						{ style: { color: theme.on_surface_variant } },
						lang.get(
							canEdit
								? "mailForwardingTargetImmutable_msg"
								: rule.keepCopy
									? "mailForwardingKeepCopyYes_label"
									: "mailForwardingKeepCopyNo_label",
						),
					),
				]),
				canEdit
					? m(Card, { classes: ["mt-16"], shouldDivide: true }, [
							!isPending
								? m(
										".p-16",
										m(
											Switch,
											{
												checked: enabled,
												disabled: enabledToggleDisabled,
												togglePillPosition: "right",
												variant: "expanded",
												ariaLabel: lang.get(enabled ? "mailForwardingDisableRule_action" : "mailForwardingEnableRule_action"),
												onclick: (checked) => {
													enabled = checked
													errorMessage = null
												},
											},
											lang.get("mailForwardingEnabled_label"),
										),
									)
								: null,
							m(".p-16", [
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
											errorMessage = null
										},
									},
									lang.get("mailForwardingKeepCopy_label"),
								),
								m(".small.mt-4", { style: { color: theme.on_surface_variant } }, lang.get("mailForwardingKeepCopyInfo_msg")),
							]),
						])
					: null,
				errorMessage != null
					? m(
							".mt-16",
							m(MessageBanner, {
								translation: errorMessage,
								type: "error",
							}),
						)
					: null,
				hasMutatingActions
					? m(".flex.flex-space-between.items-center.wrap.mt-24.gap-12", [
							m(".flex.items-center.gap-8.flex-wrap", [
								canDelete
									? m(SecondaryButton, {
											label: "delete_action",
											icon: Icons.TrashFilled,
											width: "flex",
											disabled: isSubmitting,
											onclick: () => {
												void onDelete()
											},
										})
									: null,
								isPending && canVerify
									? m(SecondaryButton, {
											label: "mailForwardingVerify_action",
											width: "flex",
											disabled: isSubmitting,
											onclick: onVerify,
										})
									: null,
							]),
							canEdit
								? m(PrimaryButton, {
										label: "save_action",
										width: "flex",
										disabled: isSubmitting || !hasChanges(),
										onclick: () => {
											void onSave()
										},
									})
								: null,
						])
					: null,
			]
		},
	}

	dialog = Dialog.showActionDialog({
		type: DialogType.Popup_S,
		title: hasMutatingActions ? "mailForwardingEditTitle_title" : "mailForwardingDetailsTitle_title",
		child: form,
		okAction: null,
		cancelActionTextId: canEdit ? "cancel_action" : "close_alt",
	})
}
