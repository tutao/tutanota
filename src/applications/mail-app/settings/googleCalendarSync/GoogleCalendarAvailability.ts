import { CalendarEvent } from "@tutao/entities/tutanota"
import { CalendarAttendeeStatus } from "../../../../entities/tutanota/Utils"
import { BusyInterval } from "@tutao/native-bridge/generatedIpc/types"
import { findAttendeeInAddresses, isAllDayEvent } from "../../../common/api/common/utils/CommonCalendarUtils"
import { CalendarTimeRange, getEventEnd, getEventStart } from "../../../common/calendar/date/CalendarUtils"

export type AvailabilityOptions = {
	includeAllDayEvents: boolean
	includePendingInvitations: boolean
	/** the mail addresses of the user, to find out how the user responded to an invitation */
	ownMailAddresses: ReadonlyArray<string>
	/** time zone used to place all-day events */
	zone: string
}

/**
 * Turns calendar event occurrences into merged busy intervals.
 *
 * Only start and end times end up in the result. Overlapping and adjacent events are merged, so neither the number of events nor
 * their boundaries inside a busy block can be derived from it. Events that do not intersect the window are dropped, events that
 * intersect it are kept whole so that the intervals stay stable while the window moves.
 */
export function computeBusyIntervals(occurrences: Iterable<CalendarEvent>, options: AvailabilityOptions, window: CalendarTimeRange): BusyInterval[] {
	const intervals: BusyInterval[] = []
	for (const event of occurrences) {
		if (!isBusy(event, options)) continue

		const allDay = isAllDayEvent(event)
		const start = allDay ? getEventStart(event, options.zone).getTime() : event.startTime.getTime()
		const end = allDay ? getEventEnd(event, options.zone).getTime() : event.endTime.getTime()
		if (end <= start || end <= window.start || start >= window.end) continue

		intervals.push({ start, end })
	}
	return mergeIntervals(intervals)
}

function isBusy(event: CalendarEvent, options: AvailabilityOptions): boolean {
	if (!options.includeAllDayEvents && isAllDayEvent(event)) return false

	const ownAttendee = findAttendeeInAddresses(event.attendees, options.ownMailAddresses)
	const ownStatus = ownAttendee?.status as CalendarAttendeeStatus | undefined
	if (ownStatus === CalendarAttendeeStatus.DECLINED) return false

	const isPending = event.pendingInvitation === true || ownStatus === CalendarAttendeeStatus.NEEDS_ACTION
	return !isPending || options.includePendingInvitations
}

export function mergeIntervals(intervals: ReadonlyArray<BusyInterval>): BusyInterval[] {
	const sorted = intervals.slice().sort((a, b) => a.start - b.start)
	const merged: BusyInterval[] = []
	for (const interval of sorted) {
		const last = merged.at(-1)
		if (last != null && interval.start <= last.end) {
			merged[merged.length - 1] = { start: last.start, end: Math.max(last.end, interval.end) }
		} else {
			merged.push({ start: interval.start, end: interval.end })
		}
	}
	return merged
}
