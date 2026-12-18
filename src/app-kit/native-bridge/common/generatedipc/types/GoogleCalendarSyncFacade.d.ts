/* generated file, don't edit. */

import { GoogleCalendarSyncConfig } from "../types/GoogleCalendarSyncConfig"
import { GoogleOauthClient } from "../types/GoogleOauthClient"
import { GoogleCalendarSyncCredentials } from "../types/GoogleCalendarSyncCredentials"
import { GoogleCalendarSyncSettings } from "../types/GoogleCalendarSyncSettings"
import { GoogleCalendarListEntry } from "../types/GoogleCalendarListEntry"
import { GoogleCalendarBusyIntervals } from "../types/GoogleCalendarBusyIntervals"
/**
 * Implemented by the desktop client. Keeps the Google OAuth credentials of the availability sync and pushes busy intervals (never event details) to a Google calendar.
 */
export interface GoogleCalendarSyncFacade {
	/**
	 * Returns the non-secret state of the Google Calendar availability sync for the given Tuta user.
	 */
	getConfig(userId: string): Promise<GoogleCalendarSyncConfig>

	/**
	 * Returns the OAuth client (client id and secret) stored in the desktop config of this device, if any.
	 */
	getOauthClient(): Promise<GoogleOauthClient | null>

	/**
	 * Stores the OAuth tokens obtained in the web part and saves the OAuth client to the desktop config. Replaces an existing connection.
	 */
	connect(userId: string, credentials: GoogleCalendarSyncCredentials): Promise<void>

	/**
	 * Removes the stored credentials, optionally deleting all busy blocks this client created in Google first.
	 */
	disconnect(userId: string, removeSyncedEvents: boolean): Promise<void>

	/**
	 * Stores the calendar mappings. Busy blocks are removed from Google calendars that are no longer a sync target.
	 */
	saveSettings(userId: string, settings: GoogleCalendarSyncSettings): Promise<void>

	/**
	 * Lists the Google calendars the connected account can write to.
	 */
	listGoogleCalendars(userId: string): Promise<ReadonlyArray<GoogleCalendarListEntry>>

	/**
	 * Makes the busy blocks in each mapped Google calendar that overlap [windowStart, windowEnd) match the given intervals. Mapped calendars missing from the list are cleared.
	 */
	syncBusyIntervals(userId: string, windowStart: number, windowEnd: number, calendars: ReadonlyArray<GoogleCalendarBusyIntervals>): Promise<void>
}
