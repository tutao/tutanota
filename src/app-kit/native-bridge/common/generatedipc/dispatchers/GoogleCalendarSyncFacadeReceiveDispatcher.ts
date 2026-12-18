/* generated file, don't edit. */

import { GoogleCalendarSyncCredentials } from "../types/GoogleCalendarSyncCredentials"
import { GoogleCalendarSyncSettings } from "../types/GoogleCalendarSyncSettings"
import { GoogleCalendarBusyIntervals } from "../types/GoogleCalendarBusyIntervals"
import { GoogleCalendarSyncFacade } from "@tutao/native-bridge/generatedIpc/types"

export class GoogleCalendarSyncFacadeReceiveDispatcher {
	constructor(private readonly facade: GoogleCalendarSyncFacade) {}
	async dispatch(method: string, arg: Array<any>): Promise<any> {
		switch (method) {
			case "getConfig": {
				const userId: string = arg[0]
				return this.facade.getConfig(userId)
			}
			case "getOauthClient": {
				return this.facade.getOauthClient()
			}
			case "connect": {
				const userId: string = arg[0]
				const credentials: GoogleCalendarSyncCredentials = arg[1]
				return this.facade.connect(userId, credentials)
			}
			case "disconnect": {
				const userId: string = arg[0]
				const removeSyncedEvents: boolean = arg[1]
				return this.facade.disconnect(userId, removeSyncedEvents)
			}
			case "saveSettings": {
				const userId: string = arg[0]
				const settings: GoogleCalendarSyncSettings = arg[1]
				return this.facade.saveSettings(userId, settings)
			}
			case "listGoogleCalendars": {
				const userId: string = arg[0]
				return this.facade.listGoogleCalendars(userId)
			}
			case "syncBusyIntervals": {
				const userId: string = arg[0]
				const windowStart: number = arg[1]
				const windowEnd: number = arg[2]
				const calendars: ReadonlyArray<GoogleCalendarBusyIntervals> = arg[3]
				return this.facade.syncBusyIntervals(userId, windowStart, windowEnd, calendars)
			}
		}
	}
}
