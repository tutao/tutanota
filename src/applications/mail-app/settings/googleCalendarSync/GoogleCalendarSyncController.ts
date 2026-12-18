import { CalendarEvent, CalendarEventTypeRef } from "@tutao/entities/tutanota"
import {
	BusyInterval,
	GoogleCalendarListEntry,
	GoogleCalendarSyncConfig,
	GoogleCalendarSyncFacade,
	GoogleCalendarSyncSettings,
	GoogleOauthClient,
	OauthFacade,
} from "@tutao/native-bridge/generatedIpc/types"
import type { GoogleCalendarSyncMapping } from "../../../common/api/common/googleCalendarSync/GoogleCalendarSyncTypes"
import { assertNotNull, getFromMap } from "@tutao/utils"
import type { TokenEndpointResponse, TokenEndpointResponseHelpers } from "openid-client"
import { EnvProvider, ProgrammingError, TimeConstants } from "@tutao/app-env"
import { EntityUpdateData, isUpdateForTypeRef, ListenerPriority } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { getEnabledMailAddressesForGroupInfo } from "../../../../platform-kit/network/GroupUtils"
import type { LoginController } from "../../../common/api/main/LoginController"
import type { EventController } from "../../../common/api/main/EventController"
import type { CalendarFacade } from "../../../common/api/worker/facades/lazy/CalendarFacade"
import type { CalendarInfo, CalendarModel } from "../../../calendar-app/calendar/model/CalendarModel"
import type { OauthConfigParams } from "../../../common/api/common/utils/migrationImportUtils/MigrationKnownConfigs"
import { getStartOfDayWithZone, getTimeZone } from "../../../common/calendar/date/CalendarUtils"
import { computeBusyIntervals, mergeIntervals } from "./GoogleCalendarAvailability"
import type { OAuthHandler } from "../migration/oauth/OAuthHandler"

EnvProvider.assertMainOrNode()

const TAG = "[GoogleCalendarSync]"

/** how far into the future availability is published */
export const SYNC_WINDOW_DAYS = 90
/** events are loaded in chunks so that the range limit for short events is not hit */
const LOAD_CHUNK_DAYS = 30
/** collect entity updates for a while instead of syncing for each of them */
const SYNC_DEBOUNCE_MS = 10 * 1000
/** moves the window forward and catches changes made on other devices while the app was idle */
const PERIODIC_SYNC_MS = 30 * 60 * 1000

/**
 * Least privilege: calendarlist.readonly to offer the target calendars, calendar.events to write the busy blocks,
 * openid + email to show which Google account is connected.
 */
export const GOOGLE_CALENDAR_SYNC_SCOPE =
	"openid email https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.events"

export function googleCalendarSyncOauthConfig(clientId: string, clientSecret: string): OauthConfigParams {
	return {
		server: "https://accounts.google.com",
		clientId,
		clientSecret,
		// loopback redirect, requires an OAuth client of type "Desktop app"
		redirectUri: "http://localhost/",
		scope: GOOGLE_CALENDAR_SYNC_SCOPE,
		providerSpecificParams: {
			access_type: "offline", // required for refresh token
			prompt: "consent", // make sure that we get a refresh token again when re-connecting
		},
	}
}

/** mappings that are synced: enabled and with a Google calendar chosen */
export function getActiveMappings(settings: GoogleCalendarSyncSettings): GoogleCalendarSyncMapping[] {
	return settings.mappings.filter((mapping) => mapping.enabled && mapping.googleCalendarId != null)
}

export type GoogleOAuthHandlerFactory = (config: OauthConfigParams) => Promise<OAuthHandler>

/**
 * Publishes the availability (busy times only) of selected Tuta calendars to a Google calendar.
 *
 * The events are read and turned into busy intervals here, only those intervals are sent to the desktop part, which talks to Google.
 * Runs on desktop only, as long as the client is open.
 */
export class GoogleCalendarSyncController {
	private config: GoogleCalendarSyncConfig | null = null
	private debounceTimer: ReturnType<typeof setTimeout> | null = null
	private periodicTimer: ReturnType<typeof setInterval> | null = null
	private runningSync: Promise<void> | null = null
	private syncRequestedWhileRunning = false
	private readonly entityListener = {
		id: "GoogleCalendarSyncController",
		onEntityUpdatesReceived: (updates: ReadonlyArray<EntityUpdateData>, eventOwnerGroupId: Id) => this.onEntityUpdatesReceived(updates, eventOwnerGroupId),
		priority: ListenerPriority.LOW,
	}

	constructor(
		private readonly syncFacade: GoogleCalendarSyncFacade,
		private readonly oauthFacade: OauthFacade,
		private readonly logins: LoginController,
		private readonly eventController: EventController,
		private readonly calendarModel: () => Promise<CalendarModel>,
		private readonly calendarFacade: CalendarFacade,
		private readonly oauthHandlerFactory: GoogleOAuthHandlerFactory,
	) {}

	/** called after a full login */
	async init(): Promise<void> {
		await this.reloadConfig()
		this.eventController.addEntityUpdatesListener(this.entityListener)
		this.periodicTimer = setInterval(() => this.requestSync(0), PERIODIC_SYNC_MS)
		this.requestSync(0)
	}

	dispose(): void {
		this.eventController.removeEntityUpdatesListener(this.entityListener)
		if (this.periodicTimer != null) clearInterval(this.periodicTimer)
		if (this.debounceTimer != null) clearTimeout(this.debounceTimer)
		this.periodicTimer = null
		this.debounceTimer = null
	}

	getConfig(): GoogleCalendarSyncConfig | null {
		return this.config
	}

	async reloadConfig(): Promise<GoogleCalendarSyncConfig> {
		this.config = await this.syncFacade.getConfig(this.userId())
		return this.config
	}

	/**
	 * Runs the OAuth flow with the client entered by the user.
	 * @return false if the user closed the window
	 */
	async connect(clientId: string, clientSecret: string): Promise<boolean> {
		const config = googleCalendarSyncOauthConfig(clientId.trim(), clientSecret.trim())
		const oauthHandler = await this.oauthHandlerFactory(config)
		await oauthHandler.setupOauthLoginParams(false)
		const responseUrl = await this.oauthFacade.openOauthWindow(oauthHandler.buildAuthorizationUrl(), config.redirectUri)
		if (responseUrl == null) return false

		const tokens: TokenEndpointResponse & Partial<TokenEndpointResponseHelpers> = await oauthHandler.getAuthTokens(responseUrl)
		if (tokens.refresh_token == null) {
			throw new ProgrammingError("Google did not return a refresh token")
		}
		const email = tokens.claims?.()?.email
		await this.syncFacade.connect(this.userId(), {
			clientId: config.clientId,
			clientSecret: config.clientSecret!,
			accessToken: tokens.access_token,
			refreshToken: tokens.refresh_token,
			expiresIn: tokens.expires_in ?? null,
			accountEmail: typeof email === "string" ? email : null,
		})
		await this.reloadConfig()
		this.requestSync(0)
		return true
	}

	async disconnect(removeSyncedEvents: boolean): Promise<void> {
		await this.syncFacade.disconnect(this.userId(), removeSyncedEvents)
		await this.reloadConfig()
	}

	async saveSettings(settings: GoogleCalendarSyncSettings): Promise<void> {
		await this.syncFacade.saveSettings(this.userId(), settings)
		await this.reloadConfig()
		this.requestSync(0)
	}

	/** the OAuth client stored on this device, used to prefill the connect form */
	getOauthClient(): Promise<GoogleOauthClient | null> {
		return this.syncFacade.getOauthClient()
	}

	listGoogleCalendars(): Promise<ReadonlyArray<GoogleCalendarListEntry>> {
		return this.syncFacade.listGoogleCalendars(this.userId())
	}

	/** own and shared calendars that can be selected for the sync */
	async getTutaCalendars(): Promise<CalendarInfo[]> {
		const calendarInfos = await (await this.calendarModel()).getCalendarInfos()
		return Array.from(calendarInfos.values())
	}

	/** syncs immediately and waits for the result, errors are thrown */
	async syncNow(): Promise<void> {
		if (this.debounceTimer != null) {
			clearTimeout(this.debounceTimer)
			this.debounceTimer = null
		}
		await this.runSync()
		await this.reloadConfig()
	}

	private requestSync(delay: number = SYNC_DEBOUNCE_MS): void {
		if (this.debounceTimer != null) clearTimeout(this.debounceTimer)
		this.debounceTimer = setTimeout(() => {
			this.debounceTimer = null
			this.runSync()
				.catch((e) => console.warn(TAG, "sync failed", e))
				.finally(() => this.reloadConfig().catch(() => {}))
		}, delay)
	}

	private async runSync(): Promise<void> {
		if (this.runningSync != null) {
			// changes that arrived during the running sync are picked up right after it
			this.syncRequestedWhileRunning = true
			return this.runningSync
		}
		this.runningSync = this.doSync()
		try {
			await this.runningSync
		} finally {
			this.runningSync = null
			if (this.syncRequestedWhileRunning) {
				this.syncRequestedWhileRunning = false
				this.requestSync(0)
			}
		}
	}

	private async doSync(): Promise<void> {
		if (!this.logins.isFullyLoggedIn()) return
		const config = await this.reloadConfig()
		if (!config.connected || config.needsReauthentication) return

		const zone = getTimeZone()
		const windowStart = getStartOfDayWithZone(new Date(), zone).getTime()
		const windowEnd = windowStart + SYNC_WINDOW_DAYS * TimeConstants.DAY_IN_MILLIS
		const window = { start: windowStart, end: windowEnd }
		const activeMappings = getActiveMappings(config.settings)
		const mappingByTutaCalendar = new Map(activeMappings.map((mapping) => [mapping.tutaCalendarId, mapping]))
		const allCalendarInfos = await (await this.calendarModel()).getCalendarInfos()
		const calendarInfos = new Map(Array.from(allCalendarInfos.entries()).filter(([id]) => mappingByTutaCalendar.has(id)))

		// occurrences per Tuta calendar, so that each calendar can be evaluated with its own options
		const occurrencesByCalendar = new Map<Id, CalendarEvent[]>()
		if (calendarInfos.size > 0) {
			for (let chunkStart = windowStart; chunkStart < windowEnd; chunkStart += LOAD_CHUNK_DAYS * TimeConstants.DAY_IN_MILLIS) {
				const chunk = { start: chunkStart, end: Math.min(chunkStart + LOAD_CHUNK_DAYS * TimeConstants.DAY_IN_MILLIS, windowEnd) }
				const daysToEvents = await this.calendarFacade.updateEventMap(chunk, calendarInfos, new Map(), zone)
				for (const wrappers of daysToEvents.values()) {
					for (const { event } of wrappers) {
						const calendarId = event._ownerGroup
						if (calendarId == null) continue
						getFromMap(occurrencesByCalendar, calendarId, () => []).push(event)
					}
				}
			}
		}

		const ownMailAddresses = getEnabledMailAddressesForGroupInfo(this.logins.getUserController().userGroupInfo)
		const intervalsByGoogleCalendar = new Map<string, BusyInterval[]>()
		for (const mapping of activeMappings) {
			const googleCalendarId = assertNotNull(mapping.googleCalendarId)
			const intervals = computeBusyIntervals(
				occurrencesByCalendar.get(mapping.tutaCalendarId) ?? [],
				{
					includeAllDayEvents: mapping.includeAllDayEvents,
					includePendingInvitations: mapping.includePendingInvitations,
					ownMailAddresses,
					zone,
				},
				window,
			)
			getFromMap(intervalsByGoogleCalendar, googleCalendarId, () => []).push(...intervals)
		}

		// several Tuta calendars can be published to the same Google calendar, their busy times are merged.
		// Mapped Google calendars without busy times are sent as well, which removes their busy blocks.
		const calendars = Array.from(intervalsByGoogleCalendar.entries()).map(([googleCalendarId, intervals]) => ({
			googleCalendarId,
			intervals: mergeIntervals(intervals),
		}))
		await this.syncFacade.syncBusyIntervals(this.userId(), windowStart, windowEnd, calendars)
	}

	private async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>, eventOwnerGroupId: Id): Promise<void> {
		const config = this.config
		if (config == null || !config.connected) return
		if (!getActiveMappings(config.settings).some((mapping) => mapping.tutaCalendarId === eventOwnerGroupId)) return
		if (updates.some((update) => isUpdateForTypeRef(CalendarEventTypeRef, update))) {
			this.requestSync()
		}
	}

	private userId(): Id {
		return this.logins.getUserController().userId
	}
}
