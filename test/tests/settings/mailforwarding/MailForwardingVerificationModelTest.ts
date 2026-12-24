import o from "@tutao/otest"
import { object, verify, when } from "testdouble"
import {
	createMailForwardingVerificationPostOut,
	createMailForwardingVerificationPutOut,
	MailForwardingRule,
	MailForwardingRuleTypeRef,
} from "@tutao/entities/tutanota"
import { MailForwardingRuleStatus, MailForwardingVerificationResult } from "../../../../src/entities/tutanota/Utils.js"
import { MailForwardingModel } from "../../../../src/applications/common/settings/mailforwarding/MailForwardingModel.js"
import {
	MAIL_FORWARDING_FALLBACK_COOLDOWN_MS,
	MailForwardingVerificationModel,
} from "../../../../src/applications/common/settings/mailforwarding/MailForwardingVerificationModel.js"
import { validateForwardingTargetAddress } from "../../../../src/applications/common/settings/mailforwarding/AddMailForwardingRuleDialog.js"
import { mapMailForwardingError } from "../../../../src/applications/common/settings/mailforwarding/MailForwardingUiUtils.js"
import { createTestEntity } from "../../TestUtils.js"
import { stringToBase64UrlCustomId } from "../../../../src/platform-kit/utils"
import { BadRequestError, InvalidDataError, PreconditionFailedError, TooManyRequestsError } from "../../../../src/platform-kit/rest-client/error"

function makePendingRule(overrides: Partial<MailForwardingRule> = {}): MailForwardingRule {
	return createTestEntity(MailForwardingRuleTypeRef, {
		_id: ["list-1", stringToBase64UrlCustomId("alias@tuta.com")],
		targetAddress: "target@external.com",
		status: MailForwardingRuleStatus.PENDING,
		keepCopy: true,
		verificationExpiry: new Date(1_700_000_900_000),
		failedVerificationAttempts: "0",
		lastVerificationSentAt: new Date(1_700_000_000_000),
		createdBy: "user-1",
		...overrides,
	})
}

o.spec("MailForwardingVerificationModel", function () {
	let forwardingModel: MailForwardingModel
	let rule: MailForwardingRule
	let currentTime: number
	let updateCount: number

	function createVerificationModel(initialNextResendAt: Date | null = null): MailForwardingVerificationModel {
		return new MailForwardingVerificationModel(
			forwardingModel,
			rule,
			initialNextResendAt,
			() => {
				updateCount++
			},
			() => currentTime,
		)
	}

	o.beforeEach(function () {
		forwardingModel = object<MailForwardingModel>()
		currentTime = 1_700_000_000_000
		updateCount = 0
		rule = makePendingRule({
			verificationExpiry: new Date(currentTime + 15 * 60 * 1000),
			lastVerificationSentAt: new Date(currentTime),
		})
		when(forwardingModel.canVerifyRule(rule)).thenReturn(true)
		when(forwardingModel.getNextResendAt(rule)).thenReturn(new Date(currentTime + 60 * 1000))
	})

	o.spec("8-digit code validation", function () {
		o("disables submit until exactly 8 digits are entered and trims whitespace", function () {
			const vm = createVerificationModel()
			o(vm.canSubmit()).equals(false)

			vm.setCode("1234567")
			o(vm.isCodeValid()).equals(false)
			o(vm.canSubmit()).equals(false)

			vm.setCode("123456789")
			o(vm.isCodeValid()).equals(false)
			o(vm.canSubmit()).equals(false)

			vm.setCode("1234abcd")
			o(vm.isCodeValid()).equals(false)
			o(vm.canSubmit()).equals(false)

			vm.setCode("  12345678  ")
			o(vm.trimmedCode).equals("12345678")
			o(vm.isCodeValid()).equals(true)
			o(vm.canSubmit()).equals(true)
		})
	})

	o.spec("verification result transitions", function () {
		o("VERIFIED marks verified and returns true", async function () {
			const vm = createVerificationModel()
			vm.setCode(" 87654321 ")

			when(forwardingModel.verifyCode(rule, "87654321")).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.VERIFIED,
					remainingAttempts: null,
				}),
			)

			const verified = await vm.submit()

			o(verified).equals(true)
			o(vm.isVerified).equals(true)
			o(vm.errorMessage).equals(null)
			o(vm.canSubmit()).equals(false)
		})

		o("INVALID_CODE shows inline error with remainingAttempts", async function () {
			const vm = createVerificationModel()
			vm.setCode("11112222")

			when(forwardingModel.verifyCode(rule, "11112222")).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.INVALID_CODE,
					remainingAttempts: "3",
				}),
			)

			const verified = await vm.submit()

			o(verified).equals(false)
			o(vm.isLocked).equals(false)
			o(vm.errorMessage?.testId).equals("mailForwardingInvalidCodeAttempts_msg")
			o(vm.errorMessage?.text.includes("3")).equals(true)
			o(vm.canSubmit()).equals(true)
		})

		o("EXPIRED shows inline expiry error", async function () {
			const vm = createVerificationModel()
			vm.setCode("11112222")

			when(forwardingModel.verifyCode(rule, "11112222")).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.EXPIRED,
					remainingAttempts: null,
				}),
			)

			const verified = await vm.submit()

			o(verified).equals(false)
			o(vm.errorMessage?.testId).equals("mailForwardingCodeExpired_msg")
		})
	})

	o.spec("resend cooldown and lockout recovery", function () {
		o("enforces live countdown based on nextResendAt and enables resend once expired", function () {
			const nextResendAt = new Date(currentTime + 60_000)
			const vm = createVerificationModel(nextResendAt)

			o(vm.getRemainingCooldownSeconds()).equals(60)
			o(vm.canResend()).equals(false)

			currentTime += 25_500
			o(vm.getRemainingCooldownSeconds()).equals(35)
			o(vm.canResend()).equals(false)

			currentTime += 34_500
			o(vm.getRemainingCooldownSeconds()).equals(0)
			o(vm.canResend()).equals(true)
		})

		o("LOCKED disables submission until a new code is resent, then recovers cleanly", async function () {
			const nextResendAt = new Date(currentTime + 60_000)
			const vm = createVerificationModel(nextResendAt)
			vm.setCode("00000000")

			when(forwardingModel.verifyCode(rule, "00000000")).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.LOCKED,
					remainingAttempts: "0",
				}),
			)

			const verified = await vm.submit()

			o(verified).equals(false)
			o(vm.isLocked).equals(true)
			o(vm.errorMessage?.testId).equals("mailForwardingCodeLocked_msg")
			// Submission must remain disabled while locked, even with a valid 8-digit code
			vm.setCode("12345678")
			o(vm.canSubmit()).equals(false)

			// Advance past 60s resend cooldown
			currentTime += 60_000
			o(vm.canResend()).equals(true)

			const newExpiry = new Date(currentTime + 15 * 60 * 1000)
			const newNextResendAt = new Date(currentTime + 60_000)
			when(forwardingModel.resendVerificationCode(rule)).thenResolve(
				createMailForwardingVerificationPostOut({
					verificationExpiry: newExpiry,
					nextResendAt: newNextResendAt,
				}),
			)

			const resent = await vm.resend()

			o(resent).equals(true)
			o(vm.isLocked).equals(false)
			o(vm.errorMessage).equals(null)
			o(vm.infoMessage?.testId).equals("mailForwardingCodeResent_msg")
			o(vm.code).equals("")
			o(vm.verificationExpiry.getTime()).equals(newExpiry.getTime())
			o(vm.nextResendAt?.getTime()).equals(newNextResendAt.getTime())
			o(vm.getRemainingCooldownSeconds()).equals(60)
			o(vm.canResend()).equals(false)

			// Entering a new 8-digit code now works again
			vm.setCode("22223333")
			o(vm.canSubmit()).equals(true)

			when(forwardingModel.verifyCode(rule, "22223333")).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.VERIFIED,
					remainingAttempts: null,
				}),
			)
			const verifiedAfterRecovery = await vm.submit()
			o(verifiedAfterRecovery).equals(true)
			o(vm.isVerified).equals(true)
		})

		o("handles TooManyRequestsError on early resend due to clock skew with fallback cooldown", async function () {
			const vm = createVerificationModel(new Date(currentTime))
			o(vm.canResend()).equals(true)

			when(forwardingModel.resendVerificationCode(rule)).thenDo(() => Promise.reject(new TooManyRequestsError("too soon")))

			const resent = await vm.resend()

			o(resent).equals(false)
			o(vm.errorMessage?.testId).equals("mailForwardingResendRateLimit_msg")
			o(vm.getRemainingCooldownSeconds()).equals(MAIL_FORWARDING_FALLBACK_COOLDOWN_MS / 1000)
			o(vm.canResend()).equals(false)

			currentTime += MAIL_FORWARDING_FALLBACK_COOLDOWN_MS
			o(vm.canResend()).equals(true)
		})

		o("does not resend when rule cannot be verified (blocked by policy)", async function () {
			when(forwardingModel.canVerifyRule(rule)).thenReturn(false)
			const vm = createVerificationModel(new Date(currentTime))

			o(vm.canResend()).equals(false)
			const resent = await vm.resend()
			o(resent).equals(false)
			verify(forwardingModel.resendVerificationCode(rule), { times: 0 })
		})
	})

	o.spec("target address validation", function () {
		o("accepts valid external email addresses and rejects invalid or Tuta addresses", function () {
			o(validateForwardingTargetAddress("someone@example.com")).equals(null)
			o(validateForwardingTargetAddress("  User.Name+tag@company.org  ")).equals(null)
			o(validateForwardingTargetAddress("")).equals("mailForwardingTargetInvalid_msg")
			o(validateForwardingTargetAddress("not-an-email")).equals("mailForwardingTargetInvalid_msg")
			o(validateForwardingTargetAddress("user@tuta.com")).equals("mailForwardingTargetTutaAddressError_msg")
			o(validateForwardingTargetAddress("user@tutanota.com")).equals("mailForwardingTargetTutaAddressError_msg")
			o(validateForwardingTargetAddress("user@tuta.io")).equals("mailForwardingTargetTutaAddressError_msg")
		})
	})

	o.spec("error mapping", function () {
		o("does not misclassify unrelated errors mentioning tuta/internal/external as Tuta target address errors", function () {
			o(mapMailForwardingError(new BadRequestError("tutanota service error")).testId).equals("mailForwardingGenericError_msg")
			o(mapMailForwardingError(new InvalidDataError("internal validation failure")).testId).equals("mailForwardingGenericError_msg")
			o(mapMailForwardingError(new PreconditionFailedError("external dependency unavailable", "unexpected")).testId).equals(
				"mailForwardingGenericError_msg",
			)
		})

		o("maps explicit target-Tuta and source-custom-domain errors accurately", function () {
			o(mapMailForwardingError(new PreconditionFailedError("internal_target", "internal_target")).testId).equals(
				"mailForwardingTargetTutaAddressError_msg",
			)
			o(mapMailForwardingError(new InvalidDataError("target address cannot be a tuta domain")).testId).equals("mailForwardingTargetTutaAddressError_msg")
			o(mapMailForwardingError(new PreconditionFailedError("custom_domain_required", "custom_domain_required")).testId).equals(
				"mailForwardingCustomDomainOnly_msg",
			)
		})
	})
})
