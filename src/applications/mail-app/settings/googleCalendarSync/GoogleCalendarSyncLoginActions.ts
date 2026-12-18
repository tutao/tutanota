import { LoggedInEvent, PostLoginAction } from "../../../../app-kit/native-bridge/common/PostLoginAction"
import { PreLogoutAction } from "../../../../app-kit/native-bridge/common/PreLogoutAction"
import type { GoogleCalendarSyncController } from "./GoogleCalendarSyncController"

/** Starts publishing availability to Google once the user is fully logged in (desktop only). */
export class GoogleCalendarSyncPostLoginAction implements PostLoginAction {
	constructor(private readonly controller: () => Promise<GoogleCalendarSyncController>) {}

	async onPartialLoginSuccess(_: LoggedInEvent): Promise<void> {}

	async onFullLoginSuccess(_: LoggedInEvent): Promise<void> {
		// do not block the login
		this.controller()
			.then((controller) => controller.init())
			.catch((e) => console.warn("[GoogleCalendarSync] could not start", e))
	}
}

export class GoogleCalendarSyncPreLogoutAction implements PreLogoutAction {
	constructor(private readonly controller: () => Promise<GoogleCalendarSyncController>) {}

	async onBeforeLogout(): Promise<void> {
		;(await this.controller()).dispose()
	}
}
