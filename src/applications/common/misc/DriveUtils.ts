import type { LoginController } from "../api/main/LoginController"
import { FeatureType, EnvProviderSingleton } from "../../../platform-kit/app-env"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"
import { PreconditionFailedError } from "@tutao/http-client/error"
import { UserError } from "../api/main/UserError"
import { lang } from "../../../ui/utils/LanguageViewModel"

export function isDriveSectionAvailable(loginController: LoginController): boolean {
	return (
		(EnvProviderSingleton.envProvider.isBrowser() || EnvProviderSingleton.envProvider.isDesktop() || ClientDetectorSingleton.clientDetector.isDriveApp()) &&
		loginController.isInternalUserLoggedIn()
	)
}

export const enum DrivePreconditionReason {
	DRIVE_NOT_ENABLED = "drive.not-enabled",
	UPLOAD_DISABLED = "upload.disabled",
	ACCOUNT_NOT_APPROVED = "account.not-approved",
	UNSUPPORTED_PLAN = "plan.not-supported",
}

export function drivePreconditionAsUserError(error: PreconditionFailedError): UserError {
	switch (error.data) {
		case DrivePreconditionReason.DRIVE_NOT_ENABLED:
		case DrivePreconditionReason.ACCOUNT_NOT_APPROVED:
		case DrivePreconditionReason.UNSUPPORTED_PLAN:
			return new UserError(
				lang.getTranslation("driveInvalidSubscriptionError_msg", {
					"{reason}": error.data,
				}),
			)
		case DrivePreconditionReason.UPLOAD_DISABLED:
			return new UserError("serviceUnavailable_msg")
		default:
			return new UserError(lang.makeTranslation("unknownError_msg", lang.getTranslationText("unknownError_msg") + "\n\n" + error.data))
	}
}
