import type { LoginController } from "../api/main/LoginController"
import { Mode } from "../../../platform-kit/app-env"
import { ClientDetector } from "../../../platform-kit/app-env/boot/ClientDetector.js"

export function isDriveSectionAvailable(loginController: LoginController): boolean {
	return (env.mode === Mode.Browser || env.mode === Mode.Desktop || ClientDetector.get().isDriveApp()) && loginController.isInternalUserLoggedIn()
}

export function isDriveActionAvailable(loginController: LoginController): boolean {
	return (
		(env.mode === Mode.Browser || env.mode === Mode.Desktop || ClientDetector.get().isDriveApp()) &&
		loginController.isInternalUserLoggedIn() &&
		loginController.getUserController().getDriveGroupRoot() != null
	)
}
