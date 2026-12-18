import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { CalendarEventTypeRef } from "@tutao/entities/tutanota"
import { GroupInfoTypeRef } from "@tutao/entities/sys"
import { GoogleCalendarSyncController } from "../../../../src/applications/mail-app/settings/googleCalendarSync/GoogleCalendarSyncController"
import type { GoogleCalendarSyncFacade, OauthFacade } from "../../../../src/app-kit/native-bridge/common/generatedipc/types"
import type { GoogleCalendarSyncMapping } from "../../../../src/applications/common/api/common/googleCalendarSync/GoogleCalendarSyncTypes"
import type { LoginController } from "../../../../src/applications/common/api/main/LoginController"
import type { EventController } from "../../../../src/applications/common/api/main/EventController"
import type { CalendarFacade } from "../../../../src/applications/common/api/worker/facades/lazy/CalendarFacade"
import type { CalendarModel } from "../../../../src/applications/calendar-app/calendar/model/CalendarModel"
import { createTestEntity } from "../../TestUtils.js"

o.spec("GoogleCalendarSyncController", () => {
	const userId = "user1"
	const hour = 60 * 60 * 1000
	// a day inside the sync window, independent of the current date
	const day = new Date(Date.now() + 2 * 24 * hour)
	day.setUTCHours(0, 0, 0, 0)
	const at = (hours: number) => new Date(day.getTime() + hours * hour)

	let syncFacade: GoogleCalendarSyncFacade
	let calendarFacade: CalendarFacade
	let controller: GoogleCalendarSyncController

	function mapping(tutaCalendarId: string, googleCalendarId: string, overrides: Partial<GoogleCalendarSyncMapping> = {}): GoogleCalendarSyncMapping {
		return { tutaCalendarId, googleCalendarId, enabled: true, includeAllDayEvents: false, includePendingInvitations: true, ...overrides }
	}

	function event(calendarId: string, startHour: number, endHour: number, pendingInvitation = false) {
		return { event: createTestEntity(CalendarEventTypeRef, { _ownerGroup: calendarId, startTime: at(startHour), endTime: at(endHour), pendingInvitation }) }
	}

	o.beforeEach(() => {
		syncFacade = object<GoogleCalendarSyncFacade>()
		calendarFacade = object<CalendarFacade>()
		const logins = object<LoginController>()
		when(logins.isFullyLoggedIn()).thenReturn(true)
		when(logins.getUserController()).thenReturn({
			userId,
			userGroupInfo: createTestEntity(GroupInfoTypeRef, { mailAddress: "me@tuta.com", mailAddressAliases: [] }),
		} as any)
		const calendarModel = object<CalendarModel>()
		when(calendarModel.getCalendarInfos()).thenResolve(new Map(["cal1", "cal2", "cal3"].map((id) => [id, { id, name: id } as any])))
		controller = new GoogleCalendarSyncController(
			syncFacade,
			object<OauthFacade>(),
			logins,
			object<EventController>(),
			async () => calendarModel,
			calendarFacade,
			async () => object(),
		)
	})

	o.test("busy times are computed with the options of each calendar and merged per Google calendar", async () => {
		when(syncFacade.getConfig(userId)).thenResolve({
			connected: true,
			needsReauthentication: false,
			accountEmail: null,
			lastSyncTime: null,
			lastError: null,
			settings: {
				mappings: [
					mapping("cal1", "primary", { includePendingInvitations: false }),
					mapping("cal2", "primary"),
					mapping("cal3", "work", { enabled: false }),
				],
			},
		})
		when(calendarFacade.updateEventMap(matchers.anything(), matchers.anything(), matchers.anything(), matchers.anything())).thenResolve(
			new Map([
				[
					day.getTime(),
					[
						event("cal1", 10, 11),
						// excluded by the option of cal1
						event("cal1", 14, 15, true),
						// overlaps with the event of cal1, merged
						event("cal2", 10.5, 11.5),
						// pending is fine for cal2
						event("cal2", 16, 17, true),
						// disabled calendar
						event("cal3", 8, 9),
					],
				],
			]) as any,
		)

		await controller.syncNow()

		verify(
			syncFacade.syncBusyIntervals(userId, matchers.isA(Number), matchers.isA(Number), [
				{
					googleCalendarId: "primary",
					intervals: [
						{ start: at(10).getTime(), end: at(11.5).getTime() },
						{ start: at(16).getTime(), end: at(17).getTime() },
					],
				},
			]),
		)
		// only the active calendars are loaded
		verify(
			calendarFacade.updateEventMap(
				matchers.anything(),
				matchers.argThat((infos: Map<string, unknown>) => Array.from(infos.keys()).join() === "cal1,cal2"),
				matchers.anything(),
				matchers.anything(),
			),
			{ ignoreExtraArgs: false, times: 3 },
		)
	})

	o.test("a mapped Google calendar without busy times is still sent, so that its blocks are removed", async () => {
		when(syncFacade.getConfig(userId)).thenResolve({
			connected: true,
			needsReauthentication: false,
			accountEmail: null,
			lastSyncTime: null,
			lastError: null,
			settings: { mappings: [mapping("cal1", "primary")] },
		})
		when(calendarFacade.updateEventMap(matchers.anything(), matchers.anything(), matchers.anything(), matchers.anything())).thenResolve(new Map())

		await controller.syncNow()

		verify(syncFacade.syncBusyIntervals(userId, matchers.isA(Number), matchers.isA(Number), [{ googleCalendarId: "primary", intervals: [] }]))
	})
})
