import m, { Children, ClassComponent } from "mithril"
import { MailForwardingRule } from "@tutao/entities/tutanota"
import { EnvProvider } from "@tutao/app-env"
import { Dialog, DialogType } from "../../../../ui/base/Dialog.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { TextField } from "../../../../ui/base/TextField.js"
import { Autocapitalize } from "../../../../ui/base/LegacyTextField.js"
import { Card } from "../../../../ui/base/Card.js"
import { Icon, IconSize } from "../../../../ui/base/Icon.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { MessageBanner } from "../../../../ui/base/MessageBanner.js"
import { PrimaryButton, SecondaryButton } from "../../../../ui/base/buttons/VariantButtons.js"
import { formatTime } from "../../../../ui/utils/Formatter.js"
import { theme } from "../../../../ui/theme.js"
import { MailForwardingModel } from "./MailForwardingModel.js"
import { MAIL_FORWARDING_VERIFICATION_CODE_LENGTH, MailForwardingVerificationModel } from "./MailForwardingVerificationModel.js"
import { renderForwardingRoute } from "./MailForwardingUiUtils.js"

EnvProvider.assertMainOrNode()

/**
 * Opens the Verification Code Dialog for a pending MailForwardingRule using Tuta's Popup_S dialog layout.
 * Uses a divided Card summary (matching Key Verification) and a bare TextField on the dialog surface (matching Inbox Rules / Signatures).
 */
export function showVerifyMailForwardingRuleDialog(model: MailForwardingModel, rule: MailForwardingRule, initialNextResendAt: Date | null = null): void {
	const verificationModel = new MailForwardingVerificationModel(model, rule, initialNextResendAt, () => m.redraw())

	let dialog: Dialog

	const handleSubmit = async () => {
		const verified = await verificationModel.submit()
		if (verified) {
			dialog.close()
		}
	}

	const handleResend = async () => {
		await verificationModel.resend()
	}

	let timerId: ReturnType<typeof setInterval> | null = null
	const stopTimer = () => {
		if (timerId != null) {
			clearInterval(timerId)
			timerId = null
		}
	}

	const contentComponent: ClassComponent = {
		oncreate: () => {
			timerId = setInterval(() => {
				m.redraw()
			}, 1000)
		},
		onremove: () => {
			stopTimer()
		},
		view: (): Children => {
			const cooldownSeconds = verificationModel.getRemainingCooldownSeconds()
			const isExpired = verificationModel.isCodeExpired()

			const resendLabel =
				cooldownSeconds > 0
					? lang.getTranslation("mailForwardingResendCodeCountdown_action", { "{seconds}": cooldownSeconds })
					: lang.getTranslation("mailForwardingResendCode_action")

			return [
				m(Card, { classes: ["mt-16"], shouldDivide: true }, [
					m(".p-16", [
						renderForwardingRoute(verificationModel.sourceAddress, verificationModel.targetAddress),
						m(
							".smaller.mt-8",
							{ style: { color: theme.on_surface_variant } },
							lang.get("mailForwardingVerifyInfo_msg", {
								"{sourceAddress}": verificationModel.sourceAddress,
								"{targetAddress}": verificationModel.targetAddress,
							}),
						),
					]),
					m(
						".plr-16.pt-12.pb-12.flex.items-center.gap-8.small",
						{
							style: {
								color: isExpired ? theme.error : theme.on_surface_variant,
							},
						},
						[
							m(Icon, {
								icon: Icons.ClockOutlines,
								size: IconSize.PX20,
								style: {
									fill: isExpired ? theme.error : theme.on_surface_variant,
									flexShrink: "0",
								},
							}),
							m(
								"",
								isExpired
									? lang.get("mailForwardingCodeExpired_msg")
									: lang.get("mailForwardingCodeExpiresAt_msg", {
											"{time}": formatTime(verificationModel.verificationExpiry),
										}),
							),
						],
					),
				]),
				m(TextField, {
					label: "mailForwardingVerificationCode_label",
					class: "mt-16",
					value: verificationModel.code,
					autocapitalize: Autocapitalize.none,
					disabled: verificationModel.isLocked || verificationModel.isSubmitting,
					oninput: (value) => verificationModel.setCode(value),
					onDomInputCreated: (dom) => {
						dom.inputMode = "numeric"
						dom.maxLength = MAIL_FORWARDING_VERIFICATION_CODE_LENGTH + 4
					},
					onReturnKeyPressed: () => {
						if (verificationModel.canSubmit()) {
							void handleSubmit()
						}
					},
				}),
				verificationModel.errorMessage != null
					? m(
							".mt-16",
							m(MessageBanner, {
								translation: verificationModel.errorMessage,
								type: "error",
							}),
						)
					: null,
				verificationModel.infoMessage != null
					? m(
							".mt-16",
							m(MessageBanner, {
								translation: verificationModel.infoMessage,
								type: "success",
							}),
						)
					: null,
				m(".flex-end.wrap.mt-24.gap-12", [
					m(SecondaryButton, {
						label: resendLabel,
						width: "flex",
						disabled: !verificationModel.canResend(),
						onclick: () => {
							void handleResend()
						},
					}),
					m(PrimaryButton, {
						label: "mailForwardingVerify_action",
						width: "flex",
						disabled: !verificationModel.canSubmit(),
						onclick: () => {
							void handleSubmit()
						},
					}),
				]),
			]
		},
	}

	dialog = Dialog.showActionDialog({
		type: DialogType.Popup_S,
		title: "mailForwardingVerifyTitle_title",
		child: contentComponent,
		okAction: null,
		cancelActionTextId: "close_alt",
		cancelAction: () => {
			stopTimer()
		},
	})
}
