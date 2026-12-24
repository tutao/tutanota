import { MailForwardingRule } from "@tutao/entities/tutanota"
import { MailForwardingVerificationResult } from "../../../../entities/tutanota/Utils.js"
import { lang, Translation } from "../../../../ui/utils/LanguageViewModel.js"
import { isOfflineError, NotAuthorizedError, TooManyRequestsError } from "@tutao/rest-client/error"
import { getMailForwardingRuleSourceAddress, MAIL_FORWARDING_VERIFICATION_EXPIRY_MS, MailForwardingModel } from "./MailForwardingModel.js"

export const MAIL_FORWARDING_VERIFICATION_CODE_LENGTH = 8
/** Fallback cooldown applied when the server returns TooManyRequestsError (e.g. minor clock skew). */
export const MAIL_FORWARDING_FALLBACK_COOLDOWN_MS = 10 * 1000

const EIGHT_DIGITS_REGEX = /^\d{8}$/

/**
 * Pure state machine / view-model for the Mail Forwarding Verification Dialog.
 * Encapsulates 8-digit code validation, verification result handling,
 * resend cooldown countdown (with clock-skew resilience), and lockout recovery.
 */
export class MailForwardingVerificationModel {
	code: string = ""
	verificationExpiry: Date
	nextResendAt: Date | null
	isSubmitting: boolean = false
	isResending: boolean = false
	isLocked: boolean = false
	isVerified: boolean = false
	errorMessage: Translation | null = null
	infoMessage: Translation | null = null

	constructor(
		private readonly forwardingModel: MailForwardingModel,
		readonly rule: MailForwardingRule,
		initialNextResendAt: Date | null,
		private readonly onUpdate: () => unknown,
		private readonly now: () => number = () => Date.now(),
	) {
		this.verificationExpiry = rule.verificationExpiry ?? new Date(this.now() + MAIL_FORWARDING_VERIFICATION_EXPIRY_MS)
		this.nextResendAt = initialNextResendAt ?? forwardingModel.getNextResendAt(rule)
	}

	get sourceAddress(): string {
		return getMailForwardingRuleSourceAddress(this.rule)
	}

	get targetAddress(): string {
		return this.rule.targetAddress
	}

	get trimmedCode(): string {
		return this.code.trim()
	}

	setCode(value: string): void {
		this.code = value
		this.onUpdate()
	}

	isCodeValid(): boolean {
		return EIGHT_DIGITS_REGEX.test(this.trimmedCode)
	}

	canSubmit(): boolean {
		return !this.isSubmitting && !this.isLocked && !this.isVerified && this.isCodeValid()
	}

	getRemainingCooldownSeconds(): number {
		if (this.nextResendAt == null) {
			return 0
		}
		const remainingMs = this.nextResendAt.getTime() - this.now()
		if (remainingMs <= 0) {
			return 0
		}
		return Math.ceil(remainingMs / 1000)
	}

	canResend(): boolean {
		return !this.isResending && !this.isVerified && this.getRemainingCooldownSeconds() <= 0 && this.forwardingModel.canVerifyRule(this.rule)
	}

	isCodeExpired(): boolean {
		return this.now() >= this.verificationExpiry.getTime()
	}

	/**
	 * Submits the trimmed 8-digit code.
	 * @returns true if verification succeeded (dialog should close), false otherwise.
	 */
	async submit(): Promise<boolean> {
		if (!this.canSubmit()) {
			return false
		}
		this.isSubmitting = true
		this.errorMessage = null
		this.infoMessage = null
		this.onUpdate()

		try {
			const out = await this.forwardingModel.verifyCode(this.rule, this.trimmedCode)
			switch (out.result) {
				case MailForwardingVerificationResult.VERIFIED:
					this.isVerified = true
					return true
				case MailForwardingVerificationResult.INVALID_CODE:
					this.errorMessage =
						out.remainingAttempts != null
							? lang.getTranslation("mailForwardingInvalidCodeAttempts_msg", { "{count}": out.remainingAttempts })
							: lang.getTranslation("mailForwardingInvalidCode_msg")
					return false
				case MailForwardingVerificationResult.EXPIRED:
					this.errorMessage = lang.getTranslation("mailForwardingCodeExpired_msg")
					return false
				case MailForwardingVerificationResult.LOCKED:
					this.isLocked = true
					this.errorMessage = lang.getTranslation("mailForwardingCodeLocked_msg")
					return false
				default:
					this.errorMessage = lang.getTranslation("mailForwardingGenericError_msg")
					return false
			}
		} catch (error) {
			if (error instanceof TooManyRequestsError) {
				this.errorMessage = lang.getTranslation("mailForwardingCreateRateLimit_msg")
			} else if (error instanceof NotAuthorizedError) {
				this.errorMessage = lang.getTranslation("mailForwardingNotAuthorized_msg")
			} else if (isOfflineError(error)) {
				this.errorMessage = lang.getTranslation("offline_label")
			} else {
				this.errorMessage = lang.getTranslation("mailForwardingGenericError_msg")
			}
			return false
		} finally {
			this.isSubmitting = false
			this.onUpdate()
		}
	}

	/**
	 * Requests a fresh verification code from the server.
	 * On success, clears lockout/error state and updates expiry + cooldown timer.
	 */
	async resend(): Promise<boolean> {
		if (!this.canResend()) {
			return false
		}
		this.isResending = true
		this.errorMessage = null
		this.infoMessage = null
		this.onUpdate()

		try {
			const out = await this.forwardingModel.resendVerificationCode(this.rule)
			this.isLocked = false
			this.code = ""
			this.errorMessage = null
			this.verificationExpiry = out.verificationExpiry
			this.nextResendAt = out.nextResendAt
			this.infoMessage = lang.getTranslation("mailForwardingCodeResent_msg")
			return true
		} catch (error) {
			if (error instanceof TooManyRequestsError) {
				this.errorMessage = lang.getTranslation("mailForwardingResendRateLimit_msg")
				// Handle minor client/server clock skew by applying a short fallback cooldown
				if (this.getRemainingCooldownSeconds() <= 0) {
					this.nextResendAt = new Date(this.now() + MAIL_FORWARDING_FALLBACK_COOLDOWN_MS)
				}
			} else if (error instanceof NotAuthorizedError) {
				this.errorMessage = lang.getTranslation("mailForwardingNotAuthorized_msg")
			} else if (isOfflineError(error)) {
				this.errorMessage = lang.getTranslation("offline_label")
			} else {
				this.errorMessage = lang.getTranslation("mailForwardingGenericError_msg")
			}
			return false
		} finally {
			this.isResending = false
			this.onUpdate()
		}
	}
}
