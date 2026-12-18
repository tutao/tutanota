import { DesktopConfigEncKey, DesktopConfigKey } from "@tutao/app-env"
import {
	BusyInterval,
	GoogleCalendarBusyIntervals,
	GoogleCalendarListEntry,
	GoogleCalendarSyncConfig,
	GoogleCalendarSyncCredentials,
	GoogleCalendarSyncFacade,
	GoogleCalendarSyncSettings,
	GoogleOauthClient,
} from "@tutao/native-bridge/generatedIpc/types"
import type { DesktopConfig } from "../config/DesktopConfig"
import { log } from "../DesktopLog"
import {
	GoogleCalendarApiClient,
	GoogleReauthenticationRequiredError,
	getGoogleEventTime,
	refreshGoogleAccessToken,
	revokeGoogleToken,
} from "./GoogleCalendarApiClient"

const TAG = "[GoogleCalendarSync]"
/** refresh the access token if it expires within this time */
const TOKEN_EXPIRY_MARGIN_MS = 60 * 1000

/** Tokens and settings we keep per Tuta user. Stored encrypted with the device key. The OAuth client is stored separately per device. */
export type StoredGoogleCalendarSyncAccount = {
	refreshToken: string
	accessToken: string
	accessTokenExpiresAt: number | null
	accountEmail: string | null
	needsReauthentication: boolean
	settings: GoogleCalendarSyncSettings
	lastSyncTime: number | null
	lastError: string | null
}

type StoredGoogleCalendarSyncState = Record<string, StoredGoogleCalendarSyncAccount>

export type GoogleCalendarApiClientFactory = (getAccessToken: (forceRefresh: boolean) => Promise<string>) => GoogleCalendarApiClient

export const DEFAULT_GOOGLE_CALENDAR_SYNC_SETTINGS: GoogleCalendarSyncSettings = Object.freeze({ mappings: [] })

/** the Google calendars that receive busy blocks according to the settings */
export function getTargetCalendarIds(settings: GoogleCalendarSyncSettings): Set<string> {
	const targets = new Set<string>()
	for (const mapping of settings.mappings) {
		if (mapping.enabled && mapping.googleCalendarId != null) targets.add(mapping.googleCalendarId)
	}
	return targets
}

/**
 * Desktop side of the Google Calendar availability sync.
 *
 * The web part only ever hands over busy intervals (start/end) per Google calendar. This class owns the tokens, which never go back to
 * the web part, and reconciles the busy blocks in the mapped Google calendars with those intervals. All operations are serialized so that
 * concurrent syncs from several windows cannot create duplicates.
 *
 * One instance is shared by all windows.
 */
export class DesktopGoogleCalendarSyncFacade implements GoogleCalendarSyncFacade {
	private queue: Promise<unknown> = Promise.resolve()

	constructor(
		private readonly conf: DesktopConfig,
		/** derives a stable, non-reversible tag from the Tuta user id, used to mark our events in Google */
		private readonly computeSyncTag: (userId: string) => string,
		private readonly fetchFunction: typeof fetch = fetch,
		private readonly apiClientFactory: GoogleCalendarApiClientFactory = (getAccessToken) => new GoogleCalendarApiClient(getAccessToken, fetchFunction),
		private readonly now: () => number = Date.now,
	) {}

	getConfig(userId: string): Promise<GoogleCalendarSyncConfig> {
		return this.serialized(async () => {
			const account = await this.loadAccount(userId)
			if (account == null) {
				return {
					connected: false,
					needsReauthentication: false,
					accountEmail: null,
					settings: DEFAULT_GOOGLE_CALENDAR_SYNC_SETTINGS,
					lastSyncTime: null,
					lastError: null,
				}
			}
			return {
				connected: true,
				needsReauthentication: account.needsReauthentication,
				accountEmail: account.accountEmail,
				settings: account.settings,
				lastSyncTime: account.lastSyncTime,
				lastError: account.lastError,
			}
		})
	}

	async getOauthClient(): Promise<GoogleOauthClient | null> {
		const clientId: string | null = (await this.conf.getVar(DesktopConfigKey.googleCalendarSyncClientId)) ?? null
		const clientSecret: string | null = (await this.conf.getVar(DesktopConfigEncKey.googleCalendarSyncClientSecret)) ?? null
		return clientId != null && clientSecret != null ? { clientId, clientSecret } : null
	}

	connect(userId: string, credentials: GoogleCalendarSyncCredentials): Promise<void> {
		return this.serialized(async () => {
			await this.conf.setVar(DesktopConfigKey.googleCalendarSyncClientId, credentials.clientId)
			await this.conf.setVar(DesktopConfigEncKey.googleCalendarSyncClientSecret, credentials.clientSecret)

			const previous = await this.loadAccount(userId)
			// a re-authentication of the same Google account keeps the mappings, another account has to choose its calendars again
			const sameGoogleAccount = previous != null && previous.accountEmail === credentials.accountEmail
			const settings =
				previous == null
					? DEFAULT_GOOGLE_CALENDAR_SYNC_SETTINGS
					: sameGoogleAccount
						? previous.settings
						: { mappings: previous.settings.mappings.map((mapping) => ({ ...mapping, googleCalendarId: null })) }
			await this.storeAccount(userId, {
				refreshToken: credentials.refreshToken,
				accessToken: credentials.accessToken,
				accessTokenExpiresAt: credentials.expiresIn != null ? this.now() + credentials.expiresIn * 1000 : null,
				accountEmail: credentials.accountEmail,
				needsReauthentication: false,
				settings,
				lastSyncTime: null,
				lastError: null,
			})
		})
	}

	disconnect(userId: string, removeSyncedEvents: boolean): Promise<void> {
		return this.serialized(async () => {
			const account = await this.loadAccount(userId)
			if (account == null) return
			if (removeSyncedEvents && !account.needsReauthentication) {
				for (const calendarId of getTargetCalendarIds(account.settings)) {
					await this.removeAllBusyEvents(userId, calendarId)
				}
			}
			try {
				await revokeGoogleToken(this.fetchFunction, account.refreshToken)
			} catch (e) {
				log.warn(TAG, "could not revoke token", e)
			}
			await this.storeAccount(userId, null)
		})
	}

	saveSettings(userId: string, settings: GoogleCalendarSyncSettings): Promise<void> {
		return this.serialized(async () => {
			const account = await this.requireAccount(userId)
			if (!account.needsReauthentication) {
				const newTargets = getTargetCalendarIds(settings)
				for (const previousTarget of getTargetCalendarIds(account.settings)) {
					if (newTargets.has(previousTarget)) continue
					try {
						await this.removeAllBusyEvents(userId, previousTarget)
					} catch (e) {
						// the calendar might have been deleted or access revoked, the new settings are saved anyway
						log.warn(TAG, "could not clean up previous target calendar", e)
					}
				}
			}
			// re-read, the token might have been refreshed in the meantime
			const current = await this.requireAccount(userId)
			await this.storeAccount(userId, { ...current, settings })
		})
	}

	listGoogleCalendars(userId: string): Promise<ReadonlyArray<GoogleCalendarListEntry>> {
		return this.serialized(async () => {
			await this.requireAccount(userId)
			return this.runWithAccount(userId, (client) => client.listWritableCalendars())
		})
	}

	syncBusyIntervals(userId: string, windowStart: number, windowEnd: number, calendars: ReadonlyArray<GoogleCalendarBusyIntervals>): Promise<void> {
		return this.serialized(async () => {
			const account = await this.loadAccount(userId)
			if (account == null || account.needsReauthentication) return

			// only calendars from the stored mapping are written to, mapped calendars that are missing in the request are cleared
			const intervalsByCalendar = new Map(calendars.map((calendar) => [calendar.googleCalendarId, calendar.intervals]))
			let firstError: unknown = null
			for (const calendarId of getTargetCalendarIds(account.settings)) {
				try {
					await this.reconcileCalendar(userId, calendarId, windowStart, windowEnd, intervalsByCalendar.get(calendarId) ?? [])
				} catch (e) {
					log.warn(TAG, "could not sync calendar", e)
					firstError ??= e
					// without valid credentials the other calendars fail as well
					if (e instanceof GoogleReauthenticationRequiredError) break
				}
			}
			if (firstError != null) {
				await this.updateAccount(userId, { lastError: firstError instanceof Error ? firstError.message : String(firstError) })
				throw firstError
			}
			await this.updateAccount(userId, { lastSyncTime: this.now(), lastError: null })
		})
	}

	private async reconcileCalendar(
		userId: string,
		calendarId: string,
		windowStart: number,
		windowEnd: number,
		intervals: ReadonlyArray<BusyInterval>,
	): Promise<void> {
		const syncTag = this.computeSyncTag(userId)
		await this.runWithAccount(userId, async (client) => {
			const existing = await client.listAvailabilityEvents(calendarId, syncTag, windowStart, windowEnd)
			const toInsert = new Map<string, BusyInterval>()
			for (const interval of intervals) {
				toInsert.set(intervalKey(interval.start, interval.end), interval)
			}
			const toDelete: string[] = []
			for (const event of existing) {
				const key = intervalKey(getGoogleEventTime(event.start), getGoogleEventTime(event.end))
				if (toInsert.has(key)) {
					// already there, also makes sure that duplicates of it are deleted
					toInsert.delete(key)
				} else {
					toDelete.push(event.id)
				}
			}
			for (const eventId of toDelete) {
				await client.deleteEvent(calendarId, eventId)
			}
			for (const interval of toInsert.values()) {
				await client.insertBusyEvent(calendarId, syncTag, interval)
			}
			log.debug(TAG, `synced availability: ${toInsert.size} added, ${toDelete.length} removed`)
		})
	}

	private async removeAllBusyEvents(userId: string, calendarId: string): Promise<void> {
		const syncTag = this.computeSyncTag(userId)
		await this.runWithAccount(userId, async (client) => {
			const events = await client.listAvailabilityEvents(calendarId, syncTag, null, null)
			for (const event of events) {
				await client.deleteEvent(calendarId, event.id)
			}
		})
	}

	/** runs the action with an api client for the account, marking the account for re-authentication if Google rejects the credentials */
	private async runWithAccount<T>(userId: string, action: (client: GoogleCalendarApiClient) => Promise<T>): Promise<T> {
		const client = this.apiClientFactory((forceRefresh) => this.getAccessToken(userId, forceRefresh))
		try {
			return await action(client)
		} catch (e) {
			if (e instanceof GoogleReauthenticationRequiredError) {
				await this.updateAccount(userId, { needsReauthentication: true, lastError: e.message })
			}
			throw e
		}
	}

	private async getAccessToken(userId: string, forceRefresh: boolean): Promise<string> {
		const account = await this.requireAccount(userId)
		const isValid = account.accessTokenExpiresAt == null || account.accessTokenExpiresAt - TOKEN_EXPIRY_MARGIN_MS > this.now()
		if (isValid && !forceRefresh) {
			return account.accessToken
		}
		// accounts stored by an earlier development version kept the client in the account
		const legacy = account as Partial<GoogleOauthClient>
		const client =
			(await this.getOauthClient()) ?? (legacy.clientId && legacy.clientSecret ? { clientId: legacy.clientId, clientSecret: legacy.clientSecret } : null)
		if (client == null) {
			throw new GoogleReauthenticationRequiredError("No OAuth client configured")
		}
		const refreshed = await refreshGoogleAccessToken(this.fetchFunction, client.clientId, client.clientSecret, account.refreshToken)
		await this.updateAccount(userId, {
			accessToken: refreshed.accessToken,
			accessTokenExpiresAt: refreshed.expiresIn != null ? this.now() + refreshed.expiresIn * 1000 : null,
		})
		return refreshed.accessToken
	}

	private serialized<T>(action: () => Promise<T>): Promise<T> {
		const result = this.queue.then(action, action)
		this.queue = result.catch(() => {})
		return result
	}

	private async loadState(): Promise<StoredGoogleCalendarSyncState> {
		return ((await this.conf.getVar(DesktopConfigEncKey.googleCalendarSync)) as StoredGoogleCalendarSyncState | null) ?? {}
	}

	private async loadAccount(userId: string): Promise<StoredGoogleCalendarSyncAccount | null> {
		const account = (await this.loadState())[userId]
		if (account == null) return null
		return Array.isArray(account.settings?.mappings) ? account : { ...account, settings: convertLegacySettings(account.settings) }
	}

	private async requireAccount(userId: string): Promise<StoredGoogleCalendarSyncAccount> {
		const account = await this.loadAccount(userId)
		if (account == null) throw new Error("Google Calendar sync is not connected")
		return account
	}

	private async updateAccount(userId: string, changes: Partial<StoredGoogleCalendarSyncAccount>): Promise<void> {
		const account = await this.loadAccount(userId)
		// the account may have been removed by a disconnect in the meantime
		if (account != null) await this.storeAccount(userId, { ...account, ...changes })
	}

	private async storeAccount(userId: string, account: StoredGoogleCalendarSyncAccount | null): Promise<void> {
		const state = { ...(await this.loadState()) }
		if (account == null) {
			delete state[userId]
		} else {
			state[userId] = account
		}
		await this.conf.setVar(DesktopConfigEncKey.googleCalendarSync, Object.keys(state).length === 0 ? null : state)
	}
}

/** settings stored by an earlier development version had a single target calendar and global options instead of mappings */
function convertLegacySettings(legacy: any): GoogleCalendarSyncSettings {
	const tutaCalendarIds: unknown = legacy?.tutaCalendarIds
	if (!Array.isArray(tutaCalendarIds)) return DEFAULT_GOOGLE_CALENDAR_SYNC_SETTINGS
	return {
		mappings: tutaCalendarIds.map((tutaCalendarId: string) => ({
			tutaCalendarId,
			googleCalendarId: legacy.targetCalendarId ?? null,
			enabled: true,
			includeAllDayEvents: legacy.includeAllDayEvents ?? false,
			includePendingInvitations: legacy.includePendingInvitations ?? true,
		})),
	}
}

function intervalKey(start: number, end: number): string {
	return `${start}-${end}`
}
