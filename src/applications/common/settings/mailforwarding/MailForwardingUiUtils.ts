import m, { Children } from "mithril"
import { MailForwardingRule } from "@tutao/entities/tutanota"
import { MailForwardingRuleStatus } from "../../../../entities/tutanota/Utils.js"
import { lang, Translation, TranslationKey } from "../../../../ui/utils/LanguageViewModel.js"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog.js"
import { Icon, IconSize } from "../../../../ui/base/Icon.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { theme } from "../../../../ui/theme.js"
import { px, size } from "../../../../ui/size.js"
import { BadRequestError, InvalidDataError, isOfflineError, NotAuthorizedError, PreconditionFailedError, TooManyRequestsError } from "@tutao/rest-client/error"
import { getMailForwardingRuleSourceAddress, MailForwardingModel } from "./MailForwardingModel.js"

interface BadgeStyle {
	background: string
	color: string
}

export function renderForwardingBadge(label: TranslationKey, style: BadgeStyle): Children {
	return m(
		"span.small.b.no-wrap.border-radius-8.plr-8",
		{
			style: {
				backgroundColor: style.background,
				color: style.color,
				paddingTop: px(1),
				paddingBottom: px(1),
				lineHeight: "1.4",
				display: "inline-block",
			},
		},
		lang.get(label),
	)
}

export function renderForwardingStatusBadge(status: MailForwardingRuleStatus): Children {
	switch (status) {
		case MailForwardingRuleStatus.ACTIVE:
			return renderForwardingBadge("active_label", {
				background: theme.success_container,
				color: theme.on_success_container,
			})
		case MailForwardingRuleStatus.PENDING:
			return renderForwardingBadge("mailForwardingStatusPending_label", {
				background: theme.warning_container,
				color: theme.on_warning_container,
			})
		case MailForwardingRuleStatus.DISABLED:
		default:
			return renderForwardingBadge("mailForwardingStatusDisabled_label", {
				background: theme.surface_container_high,
				color: theme.on_surface_variant,
			})
	}
}

export function renderForwardingPolicyBadges(model: MailForwardingModel, rule: MailForwardingRule): Children {
	const badges: Children[] = []
	if (model.isBlockedByPolicy(rule)) {
		badges.push(
			renderForwardingBadge("mailForwardingBlockedByPolicy_label", {
				background: theme.error_container,
				color: theme.on_error_container,
			}),
		)
	}
	if (model.isManagedByAdmin(rule)) {
		badges.push(
			renderForwardingBadge("mailForwardingManagedByAdmin_label", {
				background: theme.surface_container_high,
				color: theme.on_surface_variant,
			}),
		)
	}
	return badges
}

export function renderForwardingRoute(sourceAddress: string, targetAddress: string): Children {
	return m(
		".flex.items-center.flex-wrap.selectable",
		{
			style: {
				columnGap: px(size.spacing_8),
				rowGap: px(size.spacing_4),
			},
		},
		[
			m("span.b.text-break", sourceAddress),
			m(Icon, {
				icon: Icons.SimpleArrowRight,
				size: IconSize.PX20,
				style: { fill: theme.on_surface_variant, flexShrink: "0" },
			}),
			m("span.text-break", targetAddress),
		],
	)
}

function isTargetTutaErrorDetails(details: string): boolean {
	return (
		details.includes("internal_target") ||
		details.includes("target_is_tuta") ||
		details.includes("tuta_target") ||
		details.includes("target address must be external") ||
		(details.includes("target") && (details.includes("tuta") || details.includes("internal") || details.includes("non-tuta")))
	)
}

function isCustomDomainSourceErrorDetails(details: string): boolean {
	return details.includes("custom_domain") || details.includes("custom domain") || (details.includes("source") && details.includes("tuta"))
}

export function mapMailForwardingError(error: unknown): Translation {
	if (error instanceof TooManyRequestsError) {
		return lang.getTranslation("mailForwardingCreateRateLimit_msg")
	}
	if (error instanceof NotAuthorizedError) {
		return lang.getTranslation("mailForwardingNotAuthorized_msg")
	}
	if (error instanceof Error && isOfflineError(error)) {
		return lang.getTranslation("offline_label")
	}
	if (error instanceof InvalidDataError || error instanceof BadRequestError) {
		const details = `${(error as PreconditionFailedError).data ?? ""} ${error.message ?? ""}`.toLowerCase()
		if (isCustomDomainSourceErrorDetails(details)) {
			return lang.getTranslation("mailForwardingCustomDomainOnly_msg")
		}
		if (isTargetTutaErrorDetails(details)) {
			return lang.getTranslation("mailForwardingTargetTutaAddressError_msg")
		}
		if (details.includes("invalid") && details.includes("address")) {
			return lang.getTranslation("mailForwardingTargetInvalid_msg")
		}
		return lang.getTranslation("mailForwardingGenericError_msg")
	}
	if (error instanceof PreconditionFailedError) {
		const details = `${error.data ?? ""} ${error.message ?? ""}`.toLowerCase()
		if (isCustomDomainSourceErrorDetails(details)) {
			return lang.getTranslation("mailForwardingCustomDomainOnly_msg")
		}
		if (details.includes("exist") || details.includes("duplicate") || details.includes("already")) {
			return lang.getTranslation("mailForwardingRuleAlreadyExists_msg")
		}
		if (details.includes("policy") || details.includes("allowusermailforwarding") || details.includes("not allowed") || details.includes("disabled by")) {
			return lang.getTranslation("mailForwardingDisabledByPolicy_msg")
		}
		if (isTargetTutaErrorDetails(details)) {
			return lang.getTranslation("mailForwardingTargetTutaAddressError_msg")
		}
		return lang.getTranslation("mailForwardingGenericError_msg")
	}
	return lang.getTranslation("mailForwardingGenericError_msg")
}

/**
 * Prompts for confirmation and deletes the given forwarding rule.
 * @returns true if the rule was deleted, false if cancelled or failed.
 */
export async function confirmAndDeleteForwardingRule(model: MailForwardingModel, rule: MailForwardingRule): Promise<boolean> {
	const sourceAddress = getMailForwardingRuleSourceAddress(rule)
	const confirmed = await Dialog.confirm(
		lang.getTranslation("mailForwardingDeleteConfirm_msg", {
			"{sourceAddress}": sourceAddress,
			"{targetAddress}": rule.targetAddress,
		}),
	)
	if (!confirmed) {
		return false
	}
	try {
		await showProgressDialog("pleaseWait_msg", model.deleteRule(rule))
		return true
	} catch (error) {
		await Dialog.message(mapMailForwardingError(error))
		return false
	}
}
