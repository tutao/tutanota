import o from "@tutao/otest"
import { CalendarEventAttendeeTypeRef, CalendarEventTypeRef, EncryptedMailAddressTypeRef } from "@tutao/entities/tutanota"
import { CalendarAttendeeStatus } from "../../../../src/entities/tutanota/Utils"
import { computeBusyIntervals, mergeIntervals } from "../../../../src/applications/mail-app/settings/googleCalendarSync/GoogleCalendarAvailability"
import { createTestEntity } from "../../TestUtils.js"

o.spec("GoogleCalendarAvailability", () => {
	const zone = "Europe/Berlin"
	const window = { start: Date.parse("2026-12-01T00:00:00Z"), end: Date.parse("2026-12-31T00:00:00Z") }
	const options = { includeAllDayEvents: false, includePendingInvitations: true, ownMailAddresses: ["me@tuta.com"], zone }

	function event(start: string, end: string, extra: Record<string, unknown> = {}) {
		return createTestEntity(CalendarEventTypeRef, { startTime: new Date(start), endTime: new Date(end), summary: "secret meeting", ...extra })
	}

	function attendee(address: string, status: CalendarAttendeeStatus) {
		return createTestEntity(CalendarEventAttendeeTypeRef, { address: createTestEntity(EncryptedMailAddressTypeRef, { address, name: "" }), status })
	}

	o.test("only start and end of events end up in the result", () => {
		const result = computeBusyIntervals([event("2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z")], options, window)
		o.check(result).deepEquals([{ start: Date.parse("2026-12-02T10:00:00Z"), end: Date.parse("2026-12-02T11:00:00Z") }])
	})

	o.test("overlapping, adjacent and duplicate events are merged", () => {
		const result = computeBusyIntervals(
			[
				event("2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z"),
				event("2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z"),
				event("2026-12-02T10:30:00Z", "2026-12-02T12:00:00Z"),
				event("2026-12-02T12:00:00Z", "2026-12-02T13:00:00Z"),
				event("2026-12-02T15:00:00Z", "2026-12-02T16:00:00Z"),
			],
			options,
			window,
		)
		o.check(result).deepEquals([
			{ start: Date.parse("2026-12-02T10:00:00Z"), end: Date.parse("2026-12-02T13:00:00Z") },
			{ start: Date.parse("2026-12-02T15:00:00Z"), end: Date.parse("2026-12-02T16:00:00Z") },
		])
	})

	o.test("events outside of the window are dropped, events overlapping its border are kept whole", () => {
		const result = computeBusyIntervals(
			[event("2026-11-20T10:00:00Z", "2026-11-20T11:00:00Z"), event("2026-11-30T23:00:00Z", "2026-12-01T01:00:00Z")],
			options,
			window,
		)
		o.check(result).deepEquals([{ start: Date.parse("2026-11-30T23:00:00Z"), end: Date.parse("2026-12-01T01:00:00Z") }])
	})

	o.test("all-day events are skipped unless enabled and then cover the day in the user's zone", () => {
		const allDay = event("2026-12-05T00:00:00Z", "2026-12-06T00:00:00Z")
		o.check(computeBusyIntervals([allDay], options, window)).deepEquals([])
		o.check(computeBusyIntervals([allDay], { ...options, includeAllDayEvents: true }, window)).deepEquals([
			{ start: Date.parse("2026-12-04T23:00:00Z"), end: Date.parse("2026-12-05T23:00:00Z") },
		])
	})

	o.test("declined invitations are never busy", () => {
		const declined = event("2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z", { attendees: [attendee("me@tuta.com", CalendarAttendeeStatus.DECLINED)] })
		o.check(computeBusyIntervals([declined], options, window)).deepEquals([])
	})

	o.test("pending invitations depend on the option", () => {
		const unanswered = event("2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z", { attendees: [attendee("me@tuta.com", CalendarAttendeeStatus.NEEDS_ACTION)] })
		const ghost = event("2026-12-03T10:00:00Z", "2026-12-03T11:00:00Z", { pendingInvitation: true })
		o.check(computeBusyIntervals([unanswered, ghost], options, window).length).equals(2)
		o.check(computeBusyIntervals([unanswered, ghost], { ...options, includePendingInvitations: false }, window)).deepEquals([])
	})

	o.test("responses of other attendees do not matter", () => {
		const accepted = event("2026-12-02T10:00:00Z", "2026-12-02T11:00:00Z", {
			attendees: [attendee("other@tuta.com", CalendarAttendeeStatus.DECLINED), attendee("me@tuta.com", CalendarAttendeeStatus.ACCEPTED)],
		})
		o.check(computeBusyIntervals([accepted], { ...options, includePendingInvitations: false }, window).length).equals(1)
	})

	o.test("mergeIntervals does not modify its input", () => {
		const input = [
			{ start: 3, end: 5 },
			{ start: 1, end: 4 },
		]
		o.check(mergeIntervals(input)).deepEquals([{ start: 1, end: 5 }])
		o.check(input).deepEquals([
			{ start: 3, end: 5 },
			{ start: 1, end: 4 },
		])
	})
})
