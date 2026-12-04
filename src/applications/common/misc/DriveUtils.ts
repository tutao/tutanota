import type { LoginController } from "../api/main/LoginController"
import { FeatureType, EnvProviderSingleton } from "../../../platform-kit/app-env"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

export function isDriveSectionAvailable(loginController: LoginController): boolean {
	return (EnvProviderSingleton.envProvider.isBrowser() || EnvProviderSingleton.envProvider.isDesktop() || ClientDetectorSingleton.clientDetector.isDriveApp()) && loginController.isInternalUserLoggedIn()
}

export function isDriveActionAvailable(loginController: LoginController): boolean {
	return (
		(EnvProviderSingleton.envProvider.isBrowser() || EnvProviderSingleton.envProvider.isDesktop() || ClientDetectorSingleton.clientDetector.isDriveApp()) &&
		loginController.isInternalUserLoggedIn() &&
		loginController.getUserController().getDriveGroupRoot() != null
	)
}
