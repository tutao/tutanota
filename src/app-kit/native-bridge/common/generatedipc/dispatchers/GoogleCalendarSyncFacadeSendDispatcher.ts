/* generated file, don't edit. */

import { GoogleCalendarSyncFacade } from "@tutao/native-bridge/generatedIpc/types"

interface NativeInterface {
	invokeNative(requestType: string, args: unknown[]): Promise<any>
}
export class GoogleCalendarSyncFacadeSendDispatcher implements GoogleCalendarSyncFacade {
	constructor(private readonly transport: NativeInterface) {}
	async getConfig(...args: Parameters<GoogleCalendarSyncFacade["getConfig"]>) {
		return this.transport.invokeNative("ipc", ["GoogleCalendarSyncFacade", "getConfig", ...args])
	}
	async getOauthClient(...args: Parameters<GoogleCalendarSyncFacade["getOauthClient"]>) {
		return this.transport.invokeNative("ipc", ["GoogleCalendarSyncFacade", "getOauthClient", ...args])
	}
	async connect(...args: Parameters<GoogleCalendarSyncFacade["connect"]>) {
		return this.transport.invokeNative("ipc", ["GoogleCalendarSyncFacade", "connect", ...args])
	}
	async disconnect(...args: Parameters<GoogleCalendarSyncFacade["disconnect"]>) {
		return this.transport.invokeNative("ipc", ["GoogleCalendarSyncFacade", "disconnect", ...args])
	}
	async saveSettings(...args: Parameters<GoogleCalendarSyncFacade["saveSettings"]>) {
		return this.transport.invokeNative("ipc", ["GoogleCalendarSyncFacade", "saveSettings", ...args])
	}
	async listGoogleCalendars(...args: Parameters<GoogleCalendarSyncFacade["listGoogleCalendars"]>) {
		return this.transport.invokeNative("ipc", ["GoogleCalendarSyncFacade", "listGoogleCalendars", ...args])
	}
	async syncBusyIntervals(...args: Parameters<GoogleCalendarSyncFacade["syncBusyIntervals"]>) {
		return this.transport.invokeNative("ipc", ["GoogleCalendarSyncFacade", "syncBusyIntervals", ...args])
	}
}
