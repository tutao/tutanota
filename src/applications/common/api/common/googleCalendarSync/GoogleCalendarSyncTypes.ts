// Types exchanged between the web part and the desktop part of the Google Calendar availability sync.
// Referenced as typerefs from ipc-schema/types/*.json, so the facade in generatedipc uses these definitions.

/** How one Tuta calendar is published to Google. */
export type GoogleCalendarSyncMapping = {
	/** group id of the Tuta calendar */
	readonly tutaCalendarId: string
	/** the Google calendar receiving the busy blocks, null if not chosen yet */
	readonly googleCalendarId: string | null
	/** whether the calendar is synced at all. Kept separately so that the mapping survives disabling it. */
	readonly enabled: boolean
	readonly includeAllDayEvents: boolean
	readonly includePendingInvitations: boolean
}

/** User selection for the Google Calendar availability sync. */
export type GoogleCalendarSyncSettings = {
	readonly mappings: ReadonlyArray<GoogleCalendarSyncMapping>
}

/** Non-secret state of the Google Calendar availability sync of one Tuta user on this device. */
export type GoogleCalendarSyncConfig = {
	readonly connected: boolean
	readonly needsReauthentication: boolean
	readonly accountEmail: string | null
	readonly settings: GoogleCalendarSyncSettings
	readonly lastSyncTime: number | null
	readonly lastError: string | null
}

/** The OAuth client configured on this device, stored in the desktop config. */
export type GoogleOauthClient = {
	readonly clientId: string
	readonly clientSecret: string
}

/** OAuth client and token data for the Google Calendar availability sync. */
export type GoogleCalendarSyncCredentials = {
	readonly clientId: string
	readonly clientSecret: string
	readonly accessToken: string
	readonly refreshToken: string
	/** seconds */
	readonly expiresIn: number | null
	readonly accountEmail: string | null
}

/** A Google calendar that busy blocks can be written to. */
export type GoogleCalendarListEntry = {
	readonly id: string
	readonly summary: string
	readonly primary: boolean
}

/** A time span in which the user is busy, as milliseconds since epoch. Carries no event data. */
export type BusyInterval = {
	readonly start: number
	readonly end: number
}

/** The merged busy intervals for one Google calendar. */
export type GoogleCalendarBusyIntervals = {
	readonly googleCalendarId: string
	readonly intervals: ReadonlyArray<BusyInterval>
}
