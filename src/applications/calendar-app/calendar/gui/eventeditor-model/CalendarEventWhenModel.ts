import { AdvancedRepeatRule, CalendarEvent, CalendarEventParams, CalendarRepeatRule, createAdvancedRepeatRule } from "@tutao/entities/tutanota"
import { createDateWrapper, createRepeatRule, RepeatRule } from "@tutao/entities/sys"
import {
	CalendarEventTimes,
	getAllDayDateUTC,
	getEventWithDefaultTimes,
	isAllDayEvent,
	normalizeTime,
} from "../../../../common/api/common/utils/CommonCalendarUtils.js"
import { Time } from "../../../../common/calendar/Time.js"
import { DateTime, DurationLikeObject } from "luxon"
import {
	areAllAdvancedRepeatRulesValid,
	areExcludedDatesEqual,
	areRepeatRulesEqual,
	ByRule,
	CalendarEventValidity,
	checkEventDateValidity,
	getAllDayDateUTCFromZone,
	getRepeatEndTimeForDisplay,
	incrementByRepeatPeriod,
} from "../../../../common/calendar/date/CalendarUtils.js"
import { assertNotNull, filterInt, noOp } from "@tutao/utils"
import { clone } from "@tutao/meta"
import { EndType, ProgrammingError, RepeatPeriod, Weekday } from "@tutao/app-env"
import { UserError } from "../../../../common/api/main/UserError.js"
import m from "mithril"

type UiDateTime = {
	year: number
	month: number
	day: number
	hour: number
	minute: number
	timeZone: string | null
}

type ValuesToRestoreWhenToggleAllDayOff = {
	hour: number
	minute: number
	timeZone: string | null
}

export const enum CalendarEventWhenModelInvalidReason {
	InvalidEndBeforeStart,
	TimesInHourSkippedWhenChangingToDST,
}

export class CalendarEventWhenModel {
	private repeatRule: CalendarRepeatRule | null = null
	private _isAllDay: boolean
	private start: UiDateTime
	private end: UiDateTime
	private startValuesToRestoreWhenToggleAllDayOff: ValuesToRestoreWhenToggleAllDayOff
	private endValuesToRestoreWhenToggleAllDayOff: ValuesToRestoreWhenToggleAllDayOff
	private readonly logPrefix: string

	constructor(
		private readonly initialValues: CalendarEventParams,
		public readonly calendarTimeZone: string,
		private readonly uiUpdateCallback: () => void = noOp,
	) {
		let defaultTimes = getEventWithDefaultTimes(initialValues.startTime)
		const initialTimes: CalendarEventTimes = {
			startTime: initialValues.startTime ? normalizeTime(initialValues.startTime) : normalizeTime(defaultTimes.startTime),
			endTime: initialValues.endTime ? normalizeTime(initialValues.endTime) : normalizeTime(defaultTimes.endTime),
		}

		this._isAllDay = isAllDayEvent(initialTimes)
		this.repeatRule = clone(initialValues.repeatRule ?? null)

		this.start = { year: -1, month: -1, day: -1, hour: 0, minute: 0, timeZone: initialValues.startTimeZone }
		this.end = { year: -1, month: -1, day: -1, hour: 0, minute: 0, timeZone: initialValues.endTimeZone }

		if (this._isAllDay) {
			this.start.year = initialTimes.startTime.getUTCFullYear()
			this.start.month = initialTimes.startTime.getUTCMonth() + 1
			this.start.day = initialTimes.startTime.getUTCDate()
			this.start.hour = 0
			this.start.minute = 0
			this.start.timeZone = null

			// -1 from the date because the endDate displayed in editor is inclusive but endDate saved is exclusive
			const eventEndJsDate = new Date(initialTimes.endTime)
			eventEndJsDate.setUTCDate(eventEndJsDate.getUTCDate() - 1)
			this.end.year = eventEndJsDate.getUTCFullYear()
			this.end.month = eventEndJsDate.getUTCMonth() + 1
			this.end.day = eventEndJsDate.getUTCDate()
			this.end.hour = 0
			this.end.minute = 0
			this.end.timeZone = null

			// if the event is all-day, we want to set the start and end times to the default times,
			// when toggling all-day off
			let defaultTimes = getEventWithDefaultTimes()
			this.startValuesToRestoreWhenToggleAllDayOff = {
				hour: defaultTimes.startTime.getHours(),
				minute: defaultTimes.startTime.getMinutes(),
				timeZone: null,
			}
			this.endValuesToRestoreWhenToggleAllDayOff = { hour: defaultTimes.endTime.getHours(), minute: defaultTimes.endTime.getMinutes(), timeZone: null }
		} else {
			const initialStartDateTime = DateTime.fromJSDate(initialTimes.startTime, { zone: this.getEffectiveStartTimeZone() })
			const initialEndDateTime = DateTime.fromJSDate(initialTimes.endTime, { zone: this.getEffectiveEndTimeZone() })

			this.setStartFromDateTime(initialStartDateTime)
			this.setEndFromDateTime(initialEndDateTime)

			this.startValuesToRestoreWhenToggleAllDayOff = { hour: 0, minute: 0, timeZone: null }
			this.endValuesToRestoreWhenToggleAllDayOff = { hour: 0, minute: 0, timeZone: null }
		}

		this.logPrefix = "[" + this.constructor.name + "] "
	}

	/**
	 * @param dateTime This must have the correct timezone already set.
	 * 		For all day events, this must be UTC. For non-all-day events,
	 * 		it's the start time zone, if set. Otherwise, it's the calendar time zone.
	 */
	private setStartFromDateTime(dateTime: DateTime) {
		this.start.year = dateTime.year
		this.start.month = dateTime.month
		this.start.day = dateTime.day
		if (this._isAllDay) {
			if (dateTime.hour !== 0 || dateTime.minute !== 0) {
				this.logWarn(`Tried to set all-day event start from datetime with non-zero hour=${dateTime.hour} and/or non-zero minute=${dateTime.minute}!`)
			}
			this.start.hour = 0
			this.start.minute = 0
		} else {
			this.start.hour = dateTime.hour
			this.start.minute = dateTime.minute
		}
	}

	/**
	 * @param dateTime This must have the correct timezone already set.
	 * 		For all day events, this must be UTC. For non-all-day events,
	 * 		it's the end time zone, if set. Otherwise, it's the calendar time zone.
	 */
	private setEndFromDateTime(dateTime: DateTime) {
		this.end.year = dateTime.year
		this.end.month = dateTime.month
		this.end.day = dateTime.day
		if (this._isAllDay) {
			if (dateTime.hour !== 0 || dateTime.minute !== 0) {
				this.logWarn(`Tried to set all-day event end from datetime with non-zero hour=${dateTime.hour} and/or non-zero minute=${dateTime.minute}!`)
			}
			this.end.hour = 0
			this.end.minute = 0
		} else {
			this.end.hour = dateTime.hour
			this.end.minute = dateTime.minute
		}
	}

	getStartDateTime() {
		return DateTime.fromObject(
			{
				year: this.start.year,
				month: this.start.month,
				day: this.start.day,
				hour: this.start.hour,
				minute: this.start.minute,
			},
			{ zone: this.getEffectiveStartTimeZone() },
		)
	}

	getEndDateTime() {
		return DateTime.fromObject(
			{
				year: this.end.year,
				month: this.end.month,
				day: this.end.day,
				hour: this.end.hour,
				minute: this.end.minute,
			},
			{ zone: this.getEffectiveEndTimeZone() },
		)
	}

	/**
	 * set whether this event should be considered all-day
	 *
	 * will also modify the excluded dates if there are any to still exclude the
	 * same occurrence dates.
	 */
	set isAllDay(value: boolean) {
		if (this._isAllDay === value) return

		this._isAllDay = value
		if (this._isAllDay) {
			// Hour, minute and time zone values need to be cleared when toggling all-day on.
			// We save the values before clearing them, so they can be restored when toggling all-day off.
			this.startValuesToRestoreWhenToggleAllDayOff.hour = this.start.hour
			this.startValuesToRestoreWhenToggleAllDayOff.minute = this.start.minute
			this.startValuesToRestoreWhenToggleAllDayOff.timeZone = this.start.timeZone
			this.endValuesToRestoreWhenToggleAllDayOff.hour = this.end.hour
			this.endValuesToRestoreWhenToggleAllDayOff.minute = this.end.minute
			this.endValuesToRestoreWhenToggleAllDayOff.timeZone = this.end.timeZone
			// clear the values
			this.start.hour = 0
			this.start.minute = 0
			this.start.timeZone = null
			this.end.hour = 0
			this.end.minute = 0
			this.end.timeZone = null
		} else {
			// restore the hours, minutes and timezone values that we saved before toggling all-day on
			this.start.hour = this.startValuesToRestoreWhenToggleAllDayOff.hour
			this.start.minute = this.startValuesToRestoreWhenToggleAllDayOff.minute
			this.start.timeZone = this.startValuesToRestoreWhenToggleAllDayOff.timeZone
			this.end.hour = this.endValuesToRestoreWhenToggleAllDayOff.hour
			this.end.minute = this.endValuesToRestoreWhenToggleAllDayOff.minute
			this.end.timeZone = this.endValuesToRestoreWhenToggleAllDayOff.timeZone
		}

		if (this.repeatRule != null) {
			const previousEndDate = this.repeatEndDateForDisplay
			this.repeatEndDateForDisplay = previousEndDate
			if (this._isAllDay) {
				// we want to keep excluded dates if all we do is switching between all-day and normal event
				this.repeatRule.excludedDates = this.repeatRule.excludedDates.map(({ date }) => createDateWrapper({ date: getAllDayDateUTC(date) }))
			} else {
				const startTime = this.startTime
				this.repeatRule.excludedDates = this.repeatRule.excludedDates.map(({ date }) => createDateWrapper({ date: startTime.toDate(date) }))
			}
		}

		this.uiUpdateCallback()
	}

	get isAllDay() {
		return this._isAllDay
	}

	/**
	 * the current start time (hour:minutes) of the event in the start time zone.
	 * will return 00:00 for all-day events.
	 */
	get startTime(): Time {
		if (this._isAllDay && (this.start.hour !== 0 || this.start.minute !== 0)) {
			throw new ProgrammingError(`Model for all-day event has invalid non-zero start hour=${this.start.hour} and/or minute=${this.start.minute}!`)
		}
		return new Time(this.start.hour, this.start.minute)
	}

	/* consider using rescheduleEventToDate if you want to maintain the correct duration */
	set startTime(v: Time | null) {
		if (v == null || this._isAllDay) {
			return
		}

		let oldHour = this.start.hour
		let oldMinute = this.start.minute
		let newHour = v.hour
		let newMinute = v.minute

		if (newHour !== oldHour || newMinute !== oldMinute) {
			// we do not keep the duration if the event has an invalid start after end to allow the user to recover
			// from the invalid state
			const keepDurationBetweenStartAndEnd = this.getInvalidReason() !== CalendarEventWhenModelInvalidReason.InvalidEndBeforeStart

			this.start.hour = newHour
			this.start.minute = newMinute

			if (keepDurationBetweenStartAndEnd) {
				this.setEndFromDateTime(this.getEndDateTime().plus({ hours: newHour - oldHour, minutes: newMinute - oldMinute }))
				this.uiUpdateCallback()
			}
		}
	}

	/**
	 * the current end time (hour:minutes) of the event in the end time zone.
	 * will return 00:00 for all-day events independently of the time zone.
	 */
	get endTime(): Time {
		if (this._isAllDay && (this.end.hour !== 0 || this.end.minute !== 0)) {
			throw new ProgrammingError(`Model for all-day event has invalid non-zero end hour=${this.end.hour} and/or minute=${this.end.minute}!`)
		}
		return new Time(this.end.hour, this.end.minute)
	}

	/**
	 * set the time portion of the events end time. the date portion will not be modified.
	 *
	 */
	set endTime(newEndTime: Time | null) {
		if (newEndTime == null || this._isAllDay) {
			return
		}
		this.end.hour = newEndTime.hour
		this.end.minute = newEndTime.minute
		this.uiUpdateCallback()
	}

	/** return the duration of the event in minutes */
	get duration(): { minutes: number } {
		return { minutes: this.getEndDateTime().diff(this.getStartDateTime()).as("minutes") }
	}

	/** set the duration of the event in minutes, effectively setting the endDate and endTime. */
	set duration(duration: { minutes: number }) {
		if (duration.minutes < 0) {
			this.logWarn(`Attempted to set invalid negative event duration = ${duration.minutes}mins!`)
			return
		}
		this.setEndFromDateTime(this.getStartDateTime().plus(duration).setZone(this.getEffectiveEndTimeZone()))
	}

	private validateAndCorrectInputDate(date: Date) {
		const validity = checkEventDateValidity(date)
		if (validity === CalendarEventValidity.InvalidDate) {
			throw new ProgrammingError("Attempted to set invalid date!")
		}
		if (validity === CalendarEventValidity.InvalidPre1970) {
			// The custom ID for events is derived from the unix timestamp, and sorting
			// the negative ids is a challenge we decided not to
			// tackle because it is a rare case and only getting rarer.

			const thisYear = new Date().getFullYear()
			this.logWarn(`User attempted to set date before 1970: '${date}' Overwriting year with current year = ${thisYear}!`)
			date.setFullYear(thisYear)
		}
	}

	/**
	 * get the start time of the day this event currently starts in UTC, in local time
	 * for display purposes.
	 *
	 * will always be a start of day in local time.
	 */
	get startDate(): Date {
		return new Date(this.start.year, this.start.month - 1, this.start.day)
	}

	/**
	 * set the date portion of the events end time (value's time component is ignored)
	 *
	 * */
	set startDate(newEndDate: Date) {
		this.validateAndCorrectInputDate(newEndDate)
		const { year: oldY, month: oldM, day: oldD } = this.start
		const [newY, newM, newD] = [newEndDate.getFullYear(), newEndDate.getMonth() + 1, newEndDate.getDate()]
		this.start.year = newY
		this.start.month = newM
		this.start.day = newD
		if (oldY !== newY || oldM !== newM || oldD !== newD) {
			if (this.isValid()) {
				this.logInfo("Setting CalendarEventWhenModel to invalid state: end date before start date")
			}
			this.uiUpdateCallback()
		}
	}

	/**
	 * moves the event to the provided date (time component is ignored)
	 * will also update the end date and move it the same amount of days as the start date was moved.
	 *
	 * setting a date before 1970 will result in the date being set to CURRENT_YEAR
	 * */
	rescheduleEventToDate(date: Date) {
		this.validateAndCorrectInputDate(date)

		const newStartYear = date.getFullYear()
		const newStartMonth = date.getMonth() + 1
		const newStartDay = date.getDate()
		if (newStartYear === this.start.year && newStartMonth === this.start.month && newStartDay === this.start.day) {
			return
		}

		// Save end hour and minute to be restored later
		const originalEndHour = this.end.hour
		const originalEndMinute = this.end.minute

		// Update the start's year, month and day and calculate the difference to the new start.
		// IMPORTANT: This is done in a way that preserves the start's hour and minute values.
		const oldStartDateTime = this.getStartDateTime()
		this.start.year = newStartYear
		this.start.month = newStartMonth
		this.start.day = newStartDay
		const newStartDateTime = this.getStartDateTime()
		const diff = newStartDateTime.diff(oldStartDateTime)

		// Move the end by the same amount as the start
		this.setEndFromDateTime(this.getEndDateTime().plus(diff))

		// Restore end hour and minute
		this.end.hour = originalEndHour
		this.end.minute = originalEndMinute

		this.uiUpdateCallback()
	}

	/**
	 * for display purposes.
	 *
	 * will always be a start of day in local time.
	 */
	get endDate(): Date {
		return new Date(this.end.year, this.end.month - 1, this.end.day)
	}

	/**
	 * set the date portion of the events end time (value's time component is ignored)
	 *
	 * */
	set endDate(newEndDate: Date) {
		this.validateAndCorrectInputDate(newEndDate)
		const { year: oldY, month: oldM, day: oldD } = this.end
		const [newY, newM, newD] = [newEndDate.getFullYear(), newEndDate.getMonth() + 1, newEndDate.getDate()]
		this.end.year = newY
		this.end.month = newM
		this.end.day = newD
		if (oldY !== newY || oldM !== newM || oldD !== newD) {
			if (this.isValid()) {
				this.logInfo("Setting CalendarEventWhenModel to invalid state: end date before start date")
			}
			this.uiUpdateCallback()
		}
	}

	get repeatPeriod(): RepeatPeriod | null {
		return this.repeatRule ? (this.repeatRule.frequency as RepeatPeriod) : null
	}

	get advancedRules(): AdvancedRepeatRule[] {
		return this.repeatRule?.advancedRules ?? []
	}

	set repeatPeriod(repeatPeriod: RepeatPeriod | null) {
		if (this.repeatRule?.frequency === repeatPeriod) {
			// repeat null => we will return if repeatPeriod is null
			// repeat not null => we return if the repeat period did not change.
			return
		} else if (repeatPeriod == null) {
			this.repeatRule = null
		} else if (this.repeatRule != null) {
			this.repeatRule.frequency = repeatPeriod
		} else {
			// new repeat rule, populate with default values.
			this.repeatRule = this.initialValues.repeatRule
				? clone(this.initialValues.repeatRule)
				: createRepeatRule({
						interval: "1",
						endType: EndType.Never,
						endValue: "1",
						frequency: RepeatPeriod.DAILY,
						excludedDates: [],
						timeZone: "",
						advancedRules: [],
					})
			this.repeatRule.frequency = repeatPeriod
		}
		this.uiUpdateCallback()
	}

	set advancedRules(advancedRules: AdvancedRepeatRule[]) {
		if (this.repeatRule && this.repeatRule.advancedRules !== advancedRules) {
			this.repeatRule.advancedRules = advancedRules
		}
	}

	/**
	 * get the current interval this series repeats in.
	 *
	 * if the event is not set to
	 */
	get repeatInterval(): number {
		if (!this.repeatRule?.interval) return 1
		return filterInt(this.repeatRule?.interval)
	}

	/**
	 * set the event to occur on every nth of its repeat period (ie every second, third, fourth day/month/year...).
	 * setting it to something less than 1 will set the interval to 1
	 * @param interval
	 */
	set repeatInterval(interval: number) {
		if (interval < 1) interval = 1
		const stringInterval = String(interval)
		if (this.repeatRule && this.repeatRule?.interval !== stringInterval) {
			this.repeatRule.interval = stringInterval
		}

		this.uiUpdateCallback()
	}

	/**
	 * get the current way for the event series to end.
	 */
	get repeatEndType(): EndType {
		return (this.repeatRule?.endType ?? EndType.Never) as EndType
	}

	/**
	 * set the way the event series will stop repeating. if this causes a change in the event,
	 * the endValue will be set to the default for the selected EndType.
	 *
	 * @param endType
	 */
	set repeatEndType(endType: EndType) {
		if (!this.repeatRule) {
			// event does not repeat, no changes necessary
			return
		}

		if (this.repeatRule.endType === endType) {
			// event series end is already set to the requested value
			return
		}

		this.repeatRule.endType = endType

		switch (endType) {
			case EndType.UntilDate:
				this.repeatRule.endValue = getDefaultEndDateEndValue(this.startDate, this.calendarTimeZone)
				return
			case EndType.Count:
			case EndType.Never:
				this.repeatRule.endValue = getDefaultEndCountValue()
		}

		this.uiUpdateCallback()
	}

	/**
	 * get the current maximum number of repeats. if the event is not set to repeat or
	 * end after number of occurrences, returns the default max repeat number.
	 */
	get repeatEndOccurrences(): number {
		if (this.repeatRule?.endType === EndType.Count && this.repeatRule?.endValue) {
			return filterInt(this.repeatRule?.endValue)
		} else {
			return filterInt(getDefaultEndCountValue())
		}
	}

	/**
	 * set the max number of repeats for the event series. if the event is not set to repeat or
	 * not set to repeat a maximum number of times, this is a no-op.
	 * @param endValue
	 */
	set repeatEndOccurrences(endValue: number) {
		const stringEndValue = String(endValue)
		if (this.repeatRule && this.repeatRule.endType === EndType.Count && this.repeatRule.endValue !== stringEndValue) {
			this.repeatRule.endValue = stringEndValue
		}
		this.uiUpdateCallback()
	}

	/**
	 * get the date after which the event series will stop repeating.
	 *
	 * returns the default value of a month after the start date if the event is not
	 * set to stop repeating after a certain date.
	 */
	get repeatEndDateForDisplay(): Date {
		if (this.repeatRule?.endType === EndType.UntilDate) {
			return getRepeatEndTimeForDisplay(this.repeatRule, this.isAllDay, this.calendarTimeZone)
		} else {
			return new Date(filterInt(getDefaultEndDateEndValue(this.startDate, this.calendarTimeZone)))
		}
	}

	/**
	 * set the date after which the event series ends. if the event does not repeat or the series is
	 * not set to end after a date, this is a no-op.
	 *
	 * @param newRepeatEndDate the new end date, as displayed in local time zone.
	 */
	set repeatEndDateForDisplay(newRepeatEndDate: Date) {
		if (this.repeatRule == null || this.repeatRule.endType !== EndType.UntilDate) {
			return
		}

		const repeatEndDate = incrementByRepeatPeriod(newRepeatEndDate, RepeatPeriod.DAILY, 1, this.getEffectiveEndTimeZone())
		// We pass this.calendarTimeZone because we use it to convert an all-day to local timezone.
		if (repeatEndDate < this.getStartDateTime().toJSDate()) {
			throw new UserError("startAfterEnd_label")
		}

		// We have to save repeatEndDate in the same way we save start/end times because if one is timezone
		// dependent and one is not then we have interesting bugs in edge cases (event created in -11 could
		// end on another date in +12). So for all day events end date is UTC-encoded. all day event and for
		// regular events it is just a timestamp.
		const numberEndDate = (this.isAllDay ? getAllDayDateUTCFromZone(repeatEndDate, this.calendarTimeZone) : repeatEndDate).getTime()
		this.repeatRule.endValue = String(numberEndDate)
		this.uiUpdateCallback()
	}

	get excludedDates(): ReadonlyArray<Date> {
		return this.repeatRule?.excludedDates.map(({ date }) => date) ?? []
	}

	allowsTimeZones() {
		return !this._isAllDay
	}

	setStartTimeZone(startTimeZone: string) {
		this.start.timeZone = startTimeZone
		this.uiUpdateCallback()
	}

	/** Get the actual start time zone that should be used for any datetime calculations, etc. */
	getEffectiveStartTimeZone() {
		if (this._isAllDay) {
			return "UTC"
		} else {
			return this.start.timeZone ?? this.calendarTimeZone
		}
	}

	setEndTimeZone(endTimeZone: string) {
		this.end.timeZone = endTimeZone
		this.uiUpdateCallback()
	}

	/** Get the actual end time zone that should be used for any datetime calculations, etc. */
	getEffectiveEndTimeZone() {
		if (this._isAllDay) {
			return "UTC"
		} else {
			return this.end.timeZone ?? this.calendarTimeZone
		}
	}

	hasSeparateStartAndEndTimeZone(): boolean {
		return this.start.timeZone !== this.end.timeZone
	}

	removeTimeZones() {
		this.start.timeZone = null
		this.end.timeZone = null
	}

	/**
	 * In case we change the Date within the EventEditor, or we Drag & Drop an event to another date, advanced repeat rules will become inconsistent.
	 * Monthly BYDAY Rules are bound to the weekday of the event date, so we have to change the advanced repeat rules accordingly.
	 * This should only be done for valid rules, if unsupported rules exist on the event, the User receives a warning and the rules are purged.
	 * @param date Date that the BYDAY rule shall be moved to
	 */
	resetMonthlyByDayRules(date: Date): void {
		if (areAllAdvancedRepeatRulesValid(this.advancedRules, this.repeatPeriod)) {
			const byDayRules = this.advancedRules.filter((rule) => rule.ruleType === ByRule.BYDAY)
			const weekday: Weekday = Object.values(Weekday)[DateTime.fromJSDate(date).weekday - 1]
			const regex = /^[+-]?\d/g // Regex for extracting the first digit from interval

			if (byDayRules[0]) {
				const interval = Array.from(byDayRules[0].interval.matchAll(regex)).flat()[0] // collect interval

				if (interval) {
					this.advancedRules = this.createAdvancedRulesFromWeekdays([weekday], parseInt(interval))
					m.redraw()
				} else {
					this.advancedRules = []
				}
			}
		} else {
			this.advancedRules = []
		}
	}

	/**
	 * Returns an Array of BYDAY Advanced Repeat Rules for a given set of weekdays.
	 * @param weekdays Either the weekdays a weekly event - or a singular weekday (first, second, ..., last) in a month that a monthly event should repeat on.
	 * @param interval will only be set if weekdays.length() == 1. In this case we are writing a BYDAY Rule for FREQ=MONTHLY, in which case
	 *    we only specify what weekday of the month this event repeats on. (Ex.: BYDAY=2TH = Repeats on second THURSDAY of every month)
	 *    In case weekdays.length() == 0 && interval == 0, no BYDAY Rule shall be written, as the event will repeat on the same DAY every month.
	 */
	createAdvancedRulesFromWeekdays(weekdays: Weekday[], interval?: number): AdvancedRepeatRule[] {
		if (weekdays.length === 0 || interval === 0) return []
		return weekdays.map((wd) => {
			return createAdvancedRepeatRule({
				interval: interval ? interval.toString() + wd : wd,
				ruleType: ByRule.BYDAY,
			})
		})
	}

	/**
	 * calling this adds an exclusion for the event instance starting at dateToExclude to the repeat rule of the event,
	 * which will cause the instance to not be rendered or fire alarms.
	 * Exclusions are the start date/time of the event (as a utc timestamp)
	 *
	 * the list of exclusions is maintained sorted from earliest to latest.
	 */
	excludeDate(date: Date): void {
		if (this.repeatRule == null) {
			this.logWarn("tried to add an exclusion for an event without a repeat rule. should probably delete the event.")
			return
		}
		const timeToInsert = date.getTime()
		let insertionIndex = -1
		for (const [index, { date }] of this.repeatRule.excludedDates.entries()) {
			// the date is already excluded, no need to do anything
			if (date.getTime() === timeToInsert) {
				return
			} else if (date.getTime() > timeToInsert) {
				insertionIndex = index
				break
			}
		}
		// as of now, our maximum repeat frequency is 1/day. this means that we could truncate this to the current day (no time)
		// but then we run into problems with time zones, since we'd like to delete the n-th occurrence of an event, but detect
		// if an event is excluded by the start of the utc day it falls on, which may depend on time zone if it's truncated to the local start of day
		// on which the exclusion is created.
		const wrapperToInsert = createDateWrapper({ date })
		if (insertionIndex < 0) {
			this.repeatRule.excludedDates.push(wrapperToInsert)
		} else {
			this.repeatRule.excludedDates.splice(insertionIndex, 0, wrapperToInsert)
		}
	}

	/**
	 * completely delete all exclusions. will cause the event to be rendered and fire alarms on all
	 * occurrences as dictated by its repeat rule.
	 */
	deleteExcludedDates(): void {
		if (!this.repeatRule) return
		this.repeatRule.excludedDates.length = 0
	}

	/**
	 * change start and end time and dates of the event by a fixed amount.
	 * @param duration an object containing a duration in luxons year/quarter/... format
	 */
	shiftEvent(duration: DurationLikeObject): void {
		this.setStartFromDateTime(this.getStartDateTime().plus(duration))
		this.setEndFromDateTime(this.getEndDateTime().plus(duration))
	}

	getRepeatRuleOrNull(): RepeatRule | null {
		if (this.repeatRule === null) {
			return null
		}
		// we got a stripped repeat rule, so we re-create a fresh one with all fields but overwrite it with our values.
		const repeatRule: RepeatRule = {
			...createRepeatRule({
				timeZone: "",
				excludedDates: [],
				endType: "0",
				endValue: null,
				interval: "0",
				frequency: "0",
				advancedRules: [],
			}),
			...this.repeatRule,
			timeZone: this.start.timeZone ?? this.calendarTimeZone,
		}
		this.deleteExcludedDatesIfNecessary(repeatRule)
		return repeatRule
	}

	getInvalidReason(): CalendarEventWhenModelInvalidReason | null {
		const startDateTime = this.getStartDateTime()
		if (!startDateTime.isValid) {
			throw new ProgrammingError(`Invalid start datetime ${JSON.stringify(startDateTime.toObject())}`)
		}
		// If the time set falls in the time interval that is skipped when setting the clocks forward when
		// transitioning from standard time to daylight saving time, `this.getStartDateTime()` will correct
		// by incrementing the returned datetime by the duration of that time interval. As a result, the corrected
		// hour and minute values will no longer match the values stored on the model allowing us to detect this
		// invalid state.
		if (startDateTime.hour !== this.start.hour || startDateTime.minute !== this.start.minute) {
			return CalendarEventWhenModelInvalidReason.TimesInHourSkippedWhenChangingToDST
		}

		const endDateTime = this.getEndDateTime()
		if (!endDateTime.isValid) {
			throw new ProgrammingError(`Invalid end datetime ${JSON.stringify(endDateTime.toObject())}`)
		}
		if (endDateTime.hour !== this.end.hour || endDateTime.minute !== this.end.minute) {
			return CalendarEventWhenModelInvalidReason.TimesInHourSkippedWhenChangingToDST
		}

		const millisDiff = endDateTime.toMillis() - startDateTime.toMillis()
		if (this._isAllDay ? millisDiff < 0 : millisDiff <= 0) {
			return CalendarEventWhenModelInvalidReason.InvalidEndBeforeStart
		}

		return null
	}

	isValid(): boolean {
		return this.getInvalidReason() === null
	}

	get result() {
		let startDateTime = this.getStartDateTime()
		let endDateTime = this.getEndDateTime()
		if (this._isAllDay) {
			startDateTime = startDateTime.set({ hour: 0, minute: 0, millisecond: 0 })
			endDateTime = endDateTime.plus({ day: 1 }).set({ hour: 0, minute: 0, millisecond: 0 })
		}

		return {
			startTime: startDateTime.toJSDate(),
			endTime: endDateTime.toJSDate(),
			repeatRule: this.getRepeatRuleOrNull(),
			startTimeZone: this.start.timeZone,
			endTimeZone: this.end.timeZone,
		}
	}

	/**
	 * ideally, we want to delete exclusions after an edit operation only when necessary.
	 * @private
	 */
	private deleteExcludedDatesIfNecessary(newRepeat: RepeatRule | null) {
		if (newRepeat == null) return
		const oldRepeat = this.initialValues.repeatRule ?? null
		// if excluded dates have changed,
		if (!areRepeatRulesEqual(newRepeat, oldRepeat) && areExcludedDatesEqual(newRepeat?.excludedDates ?? [], oldRepeat?.excludedDates ?? [])) {
			newRepeat.excludedDates = []
			return
		}

		if (this.initialValues.startTime == null) {
			return
		}

		if (this.getStartDateTime().toMillis() !== this.initialValues.startTime.getTime()) {
			newRepeat.excludedDates = []
			return
		}
	}

	assertHasAValidEndDateCondition() {
		const repeatRule = assertNotNull(this.repeatRule)
		if (repeatRule.endType !== EndType.UntilDate) {
			throw new Error("EndType is different from UntilDate")
		}
		if (!repeatRule.endValue) {
			throw new Error("Missing endValue for RepeatRule of type UntilDate")
		}
		return repeatRule
	}

	public removeRepeatRule() {
		this.repeatRule = null
	}

	private logInfo(message: string) {
		console.info(this.logPrefix + message)
	}

	private logWarn(message: string) {
		console.warn(this.logPrefix + message)
	}
}

/**
 * Create the default repeat end date value for an event series.
 *
 * @param startTime - {@link CalendarEvent} start time
 * @param timeZone - IANA TimeZone to apply to {@link startTime}
 * @return string - Default end date timestamp one month after the event's start time
 */
export function getDefaultEndDateEndValue(startTime: Date, timeZone: string): string {
	return String(incrementByRepeatPeriod(startTime, RepeatPeriod.MONTHLY, 1, timeZone).getTime())
}

/**
 * get the default repeat end for an event series that ends after number of repeats
 */
export function getDefaultEndCountValue(): string {
	return "10"
}

export function repeatRuleWithExcludedAlteredInstances(progenitor: CalendarEvent, recurrenceIds: ReadonlyArray<Date>, timeZone: string): CalendarRepeatRule {
	const whenModel = new CalendarEventWhenModel(progenitor, timeZone)
	for (const recurrenceId of recurrenceIds) {
		whenModel.excludeDate(recurrenceId)
	}
	return assertNotNull(whenModel.getRepeatRuleOrNull(), "tried to exclude altered instance on progenitor without repeat rule!")
}
