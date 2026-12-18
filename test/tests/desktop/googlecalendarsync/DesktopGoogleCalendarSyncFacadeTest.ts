import o, { assertThrows } from "@tutao/otest"
import { DesktopConfigEncKey, DesktopConfigKey } from "../../../../src/platform-kit/app-env"
import { BusyInterval, GoogleCalendarListEntry, GoogleCalendarSyncCredentials } from "../../../../src/app-kit/native-bridge/common/generatedipc/types"
import {
	DesktopGoogleCalendarSyncFacade,
	StoredGoogleCalendarSyncAccount,
} from "../../../../src/applications/common/desktop/googlecalendarsync/DesktopGoogleCalendarSyncFacade"
import {
	GoogleCalendarApiClient,
	GoogleCalendarEvent,
	GoogleReauthenticationRequiredError,
} from "../../../../src/applications/common/desktop/googlecalendarsync/GoogleCalendarApiClient"
import type { GoogleCalendarSyncMapping } from "../../../../src/applications/common/api/common/googleCalendarSync/GoogleCalendarSyncTypes"
import { DesktopConfig } from "../../../../src/applications/common/desktop/config/DesktopConfig"
import { json, mockedFetch } from "../migration/ApiClientTestUtils"

/** in-memory Google calendar, records what the facade does */
class FakeGoogleCalendar {
	events: Array<GoogleCalendarEvent & { calendarId: string; tag: string }> = []
	inserted: BusyInterval[] = []
	deleted: string[] = []
	tokens: string[] = []
	failListFor: string | null = null
	private nextId = 0

	client(getAccessToken: (force: boolean) => Promise<string>): GoogleCalendarApiClient {
		return {
			listWritableCalendars: async (): Promise<GoogleCalendarListEntry[]> => {
				this.tokens.push(await getAccessToken(false))
				return [{ id: "primary@gmail.com", summary: "Me", primary: true }]
			},
			listAvailabilityEvents: async (calendarId: string, tag: string, timeMin: number | null, timeMax: number | null) => {
				this.tokens.push(await getAccessToken(false))
				if (this.failListFor === calendarId) throw new Error("boom")
				return this.events.filter(
					(e) =>
						e.calendarId === calendarId &&
						e.tag === tag &&
						(timeMin == null || Date.parse(e.end.dateTime!) > timeMin) &&
						(timeMax == null || Date.parse(e.start.dateTime!) < timeMax),
				)
			},
			insertBusyEvent: async (calendarId: string, tag: string, interval: BusyInterval) => {
				this.inserted.push(interval)
				this.add(calendarId, tag, interval.start, interval.end)
			},
			deleteEvent: async (calendarId: string, eventId: string) => {
				this.deleted.push(eventId)
				this.events = this.events.filter((e) => e.id !== eventId)
			},
		} as unknown as GoogleCalendarApiClient
	}

	add(calendarId: string, tag: string, start: number, end: number): string {
		const id = `ev${this.nextId++}`
		this.events.push({ id, calendarId, tag, start: { dateTime: new Date(start).toISOString() }, end: { dateTime: new Date(end).toISOString() } })
		return id
	}
}

function fakeConfig(): DesktopConfig & { values: Record<string, any> } {
	const values: Record<string, any> = {}
	return {
		values,
		getVar: async (key: string) => (values[key] === undefined ? null : structuredClone(values[key])),
		setVar: async (key: string, value: any) => {
			values[key] = structuredClone(value)
		},
	} as unknown as DesktopConfig & { values: Record<string, any> }
}

o.spec("DesktopGoogleCalendarSyncFacade", () => {
	const userId = "user1"
	const tag = "tag-user1"
	const now = Date.parse("2026-12-18T10:00:00Z")
	const primary = "primary@gmail.com"
	const work = "work@gmail.com"
	const credentials: GoogleCalendarSyncCredentials = {
		clientId: "client",
		clientSecret: "secret",
		accessToken: "access",
		refreshToken: "refresh",
		expiresIn: 3600,
		accountEmail: "me@gmail.com",
	}
	const windowStart = Date.parse("2026-12-18T00:00:00Z")
	const windowEnd = Date.parse("2027-03-18T00:00:00Z")

	let conf: ReturnType<typeof fakeConfig>
	let google: FakeGoogleCalendar
	let fetchMock: ReturnType<typeof mockedFetch>
	let facade: DesktopGoogleCalendarSyncFacade

	function createFacade(...responses: Response[]) {
		fetchMock = mockedFetch(...responses)
		facade = new DesktopGoogleCalendarSyncFacade(
			conf,
			(id) => `tag-${id}`,
			fetchMock.fetchFunction,
			(getAccessToken) => google.client(getAccessToken),
			() => now,
		)
	}

	function mapping(tutaCalendarId: string, googleCalendarId: string | null, enabled = true): GoogleCalendarSyncMapping {
		return { tutaCalendarId, googleCalendarId, enabled, includeAllDayEvents: false, includePendingInvitations: true }
	}

	function stored(): StoredGoogleCalendarSyncAccount {
		return conf.values[DesktopConfigEncKey.googleCalendarSync][userId]
	}

	function interval(day: number, hour: number): BusyInterval {
		const start = Date.UTC(2026, 11, day, hour)
		return { start, end: start + 60 * 60 * 1000 }
	}

	async function connectWithMappings(...mappings: GoogleCalendarSyncMapping[]) {
		await facade.connect(userId, credentials)
		await facade.saveSettings(userId, { mappings: mappings.length > 0 ? mappings : [mapping("cal1", primary)] })
	}

	o.beforeEach(() => {
		conf = fakeConfig()
		google = new FakeGoogleCalendar()
		createFacade()
	})

	o.test("not connected returns defaults and does nothing on sync", async () => {
		const config = await facade.getConfig(userId)
		o.check(config.connected).equals(false)
		o.check(config.settings.mappings).deepEquals([])

		await facade.syncBusyIntervals(userId, windowStart, windowEnd, [{ googleCalendarId: primary, intervals: [interval(20, 10)] }])
		o.check(google.inserted).deepEquals([])
	})

	o.test("connect stores the OAuth client in the desktop config, the secret in an encrypted key", async () => {
		o.check(await facade.getOauthClient()).equals(null)
		await connectWithMappings()

		o.check(conf.values[DesktopConfigKey.googleCalendarSyncClientId]).equals("client")
		o.check(conf.values[DesktopConfigEncKey.googleCalendarSyncClientSecret]).equals("secret")
		o.check(await facade.getOauthClient()).deepEquals({ clientId: "client", clientSecret: "secret" })
		// the account record does not contain the client anymore
		o.check(JSON.stringify(stored()).includes("secret")).equals(false)
	})

	o.test("the OAuth client is kept after disconnecting", async () => {
		await connectWithMappings()
		createFacade(json(200))
		await facade.disconnect(userId, false)
		o.check(await facade.getOauthClient()).deepEquals({ clientId: "client", clientSecret: "secret" })
	})

	o.test("tokens are never returned to the web part", async () => {
		await connectWithMappings()
		const config = await facade.getConfig(userId)
		o.check(config.connected).equals(true)
		o.check(config.accountEmail).equals("me@gmail.com")
		o.check(JSON.stringify(config).includes("refresh")).equals(false)
		o.check(JSON.stringify(config).includes("access")).equals(false)
		o.check(stored().accessTokenExpiresAt).equals(now + 3600 * 1000)
	})

	o.test("sync inserts missing, keeps matching and deletes stale busy blocks", async () => {
		await connectWithMappings()
		const keep = interval(20, 10)
		const add = interval(21, 10)
		const keptId = google.add(primary, tag, keep.start, keep.end)
		const duplicateId = google.add(primary, tag, keep.start, keep.end)
		const staleId = google.add(primary, tag, interval(22, 10).start, interval(22, 10).end)
		// not ours: different tag
		const foreignId = google.add(primary, "someone-else", interval(23, 10).start, interval(23, 10).end)

		await facade.syncBusyIntervals(userId, windowStart, windowEnd, [{ googleCalendarId: primary, intervals: [keep, add] }])

		o.check(google.inserted).deepEquals([add])
		o.check(google.deleted).deepEquals([duplicateId, staleId])
		o.check(google.events.map((e) => e.id).includes(keptId)).equals(true)
		o.check(google.events.map((e) => e.id).includes(foreignId)).equals(true)
		o.check(stored().lastSyncTime).equals(now)
		o.check(stored().lastError).equals(null)
	})

	o.test("each mapped Google calendar gets its own intervals", async () => {
		await connectWithMappings(mapping("cal1", primary), mapping("cal2", work))

		await facade.syncBusyIntervals(userId, windowStart, windowEnd, [
			{ googleCalendarId: primary, intervals: [interval(20, 10)] },
			{ googleCalendarId: work, intervals: [interval(21, 10)] },
		])

		o.check(google.events.filter((e) => e.calendarId === primary).map((e) => Date.parse(e.start.dateTime!))).deepEquals([interval(20, 10).start])
		o.check(google.events.filter((e) => e.calendarId === work).map((e) => Date.parse(e.start.dateTime!))).deepEquals([interval(21, 10).start])
	})

	o.test("mapped calendars missing in the request are cleared, unmapped calendars are never written", async () => {
		await connectWithMappings(mapping("cal1", primary), mapping("cal2", work))
		const staleId = google.add(work, tag, interval(22, 10).start, interval(22, 10).end)

		await facade.syncBusyIntervals(userId, windowStart, windowEnd, [
			{ googleCalendarId: primary, intervals: [] },
			{ googleCalendarId: "unmapped@gmail.com", intervals: [interval(20, 10)] },
		])

		o.check(google.deleted).deepEquals([staleId])
		o.check(google.inserted).deepEquals([])
	})

	o.test("disabled mappings and mappings without a Google calendar are not synced", async () => {
		await connectWithMappings(mapping("cal1", primary, false), mapping("cal2", null))
		await facade.syncBusyIntervals(userId, windowStart, windowEnd, [{ googleCalendarId: primary, intervals: [interval(20, 10)] }])
		o.check(google.inserted).deepEquals([])
	})

	o.test("a second sync with the same intervals changes nothing", async () => {
		await connectWithMappings()
		const calendars = [{ googleCalendarId: primary, intervals: [interval(20, 10)] }]
		await facade.syncBusyIntervals(userId, windowStart, windowEnd, calendars)
		await facade.syncBusyIntervals(userId, windowStart, windowEnd, calendars)
		o.check(google.inserted.length).equals(1)
		o.check(google.deleted).deepEquals([])
	})

	o.test("Google calendars that are no longer a target are cleaned up, still used ones are kept", async () => {
		await connectWithMappings(mapping("cal1", primary), mapping("cal2", primary), mapping("cal3", work))
		const pastId = google.add(work, tag, Date.parse("2026-01-01T10:00:00Z"), Date.parse("2026-01-01T11:00:00Z"))
		const futureId = google.add(work, tag, interval(20, 10).start, interval(20, 10).end)
		const primaryId = google.add(primary, tag, interval(20, 10).start, interval(20, 10).end)

		// cal1 is disabled but cal2 still publishes to primary, work is not used anymore
		await facade.saveSettings(userId, { mappings: [mapping("cal1", primary, false), mapping("cal2", primary), mapping("cal3", primary)] })

		o.check(google.deleted).deepEquals([pastId, futureId])
		o.check(google.events.map((e) => e.id)).deepEquals([primaryId])
		o.check(stored().settings.mappings.length).equals(3)
	})

	o.test("disconnect removes the busy blocks of all target calendars, revokes the token and forgets the account", async () => {
		await connectWithMappings(mapping("cal1", primary), mapping("cal2", work))
		const id1 = google.add(primary, tag, interval(20, 10).start, interval(20, 10).end)
		const id2 = google.add(work, tag, interval(21, 10).start, interval(21, 10).end)
		createFacade(json(200))

		await facade.disconnect(userId, true)

		o.check(google.deleted).deepEquals([id1, id2])
		o.check(fetchMock.requests[0].url).equals("https://oauth2.googleapis.com/revoke")
		o.check(conf.values[DesktopConfigEncKey.googleCalendarSync]).equals(null)
	})

	o.test("an expired access token is refreshed with the client from the desktop config", async () => {
		await connectWithMappings()
		conf.values[DesktopConfigEncKey.googleCalendarSync][userId].accessTokenExpiresAt = now - 1
		createFacade(json(200, { access_token: "fresh", expires_in: 100 }))

		await facade.listGoogleCalendars(userId)

		o.check(google.tokens).deepEquals(["fresh"])
		o.check(fetchMock.requests[0].url).equals("https://oauth2.googleapis.com/token")
		o.check(String(fetchMock.requests[0].init.body).includes("client_id=client")).equals(true)
		o.check(String(fetchMock.requests[0].init.body).includes("client_secret=secret")).equals(true)
		o.check(stored().accessToken).equals("fresh")
		o.check(stored().accessTokenExpiresAt).equals(now + 100 * 1000)
	})

	o.test("a rejected refresh token marks the account for re-authentication and stops syncing", async () => {
		await connectWithMappings(mapping("cal1", primary), mapping("cal2", work))
		conf.values[DesktopConfigEncKey.googleCalendarSync][userId].accessTokenExpiresAt = now - 1
		createFacade(json(400, { error: "invalid_grant", error_description: "Token has been expired or revoked." }))

		await assertThrows(GoogleReauthenticationRequiredError, () => facade.syncBusyIntervals(userId, windowStart, windowEnd, []))

		const config = await facade.getConfig(userId)
		o.check(config.needsReauthentication).equals(true)
		o.check(config.lastError).equals("Token has been expired or revoked.")
		// the second calendar was not tried with the rejected credentials
		o.check(fetchMock.requests.length).equals(1)

		await facade.syncBusyIntervals(userId, windowStart, windowEnd, [])
		o.check(fetchMock.requests.length).equals(1)
	})

	o.test("reconnecting the same Google account keeps the mappings, another account has to choose its calendars again", async () => {
		await connectWithMappings(mapping("cal1", primary))
		await facade.connect(userId, credentials)
		o.check(stored().settings.mappings).deepEquals([mapping("cal1", primary)])
		o.check(stored().needsReauthentication).equals(false)

		await facade.connect(userId, { ...credentials, accountEmail: "other@gmail.com" })
		o.check(stored().settings.mappings).deepEquals([mapping("cal1", null)])
	})

	o.test("settings and client of an earlier version are converted", async () => {
		conf.values[DesktopConfigEncKey.googleCalendarSync] = {
			[userId]: {
				clientId: "oldClient",
				clientSecret: "oldSecret",
				refreshToken: "refresh",
				accessToken: "access",
				accessTokenExpiresAt: now - 1,
				accountEmail: "me@gmail.com",
				needsReauthentication: false,
				settings: { targetCalendarId: primary, tutaCalendarIds: ["cal1"], includeAllDayEvents: true, includePendingInvitations: false },
				lastSyncTime: null,
				lastError: null,
			},
		}
		createFacade(json(200, { access_token: "fresh", expires_in: 100 }))

		const config = await facade.getConfig(userId)
		o.check(config.settings.mappings).deepEquals([
			{ tutaCalendarId: "cal1", googleCalendarId: primary, enabled: true, includeAllDayEvents: true, includePendingInvitations: false },
		])
		await facade.listGoogleCalendars(userId)
		o.check(String(fetchMock.requests[0].init.body).includes("client_id=oldClient")).equals(true)
	})

	o.test("errors are recorded, the other calendars are still synced and syncs stay serialized after a failure", async () => {
		await connectWithMappings(mapping("cal1", primary), mapping("cal2", work))
		google.failListFor = primary
		const first = facade.syncBusyIntervals(userId, windowStart, windowEnd, [{ googleCalendarId: work, intervals: [interval(20, 10)] }])
		const second = facade.getConfig(userId)
		await assertThrows(Error, () => first)
		o.check(google.inserted).deepEquals([interval(20, 10)])
		o.check((await second).lastError).equals("boom")
	})
})
