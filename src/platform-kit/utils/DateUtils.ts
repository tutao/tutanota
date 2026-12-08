/**
 * @file DateUtils which do not use Luxon. Used in worker as well as in client parts.
 * As functions here do not use Luxon it cannot be used for calculating things in different time zones, they
 * are dependent on the system time zone.
 */

import { TimeConstants } from "@tutao/app-env"
import { isNotNull, isNull, Nullable } from "./Utils"

/**
 * The minimum length of a calendar year.
 *
 * This should not be used for calculating duration since leap years (which are 97/400 of all years) have 366 days.
 */
export const YEAR_IN_MILLIS: number = TimeConstants.daysToMillis(365)

/**
 * dates from before 1970 have negative timestamps and are currently considered edge cases
 */
export const TIMESTAMP_ZERO_YEAR: number = 0

/**
 * Provides a date representing the beginning of the next day of the given date in local time.
 */
export function getStartOfNextDay(date: Date): Date {
	let d = new Date(date.getTime())
	d.setDate(date.getDate() + 1)
	d.setHours(0, 0, 0, 0) // sets the beginning of the day in local time

	return d
}

/**
 * Provides a date representing the end of the given date in local time.
 */
export function getEndOfDay(date: Date): Date {
	let d = new Date(date.getTime())
	d.setHours(23, 59, 59, 999)
	return d
}

/**
 * Provides a date representing the beginning of the given date in local time.
 */
export function getStartOfDay(date: Date): Date {
	return getHourOfDay(date, 0)
}

/**
 * Provides a date representing the day of the given date at the given hour in local time.
 */
export function getHourOfDay(date: Date, hour: number): Date {
	let d = new Date(date.getTime())
	d.setHours(hour, 0, 0, 0)
	return d
}

export function isStartOfDay(date: Date): boolean {
	return date.getHours() === 0 && date.getMinutes() === 0
}

/**
 * Returns true if the given date is today in local time.
 */
export function isToday(date: Date): boolean {
	return new Date().toDateString() === date.toDateString()
}

/**
 * Returns true if the given dates represent the same day (time of day is ignored).
 */
export function isSameDay(date1: Date, date2: Date): boolean {
	return date1.toDateString() === date2.toDateString()
}

/**
 * Creates new date in with {@param days} added to it as if the days are just fixed
 * periods of time and are not subject to daylight saving.
 */
export function getDayShifted(date: Date, days: number): Date {
	return new Date(date.getTime() + TimeConstants.daysToMillis(days))
}

/**
 * Increment the date in place and return it
 */
export function incrementDate(date: Date, byValue: number): Date {
	date.setDate(date.getDate() + byValue)
	return date
}

export function incrementMonth(d: Date, byValue: number): Date {
	const date = new Date(d)
	date.setMonth(date.getMonth() + byValue)
	return date
}

export function isSameDayOfDate(date1: Nullable<Date>, date2: Nullable<Date>): boolean {
	return (
		(isNull(date1) && isNull(date2)) ||
		(isNotNull(date1) &&
			isNotNull(date2) &&
			date1.getFullYear() === date2.getFullYear() &&
			date1.getMonth() === date2.getMonth() &&
			date1.getDate() === date2.getDate())
	)
}

/**
 * Formats as yyyy-mm-dd
 */
export function formatSortableDate(date: Date): string {
	const month = ("0" + (date.getMonth() + 1)).slice(-2)
	const day = ("0" + date.getDate()).slice(-2)
	return `${date.getFullYear()}-${month}-${day}`
}

/**
 * Formats as yyyy-mm-dd-<hh>h-<mm>m-<ss>
 */
export function formatSortableDateTime(date: Date): string {
	const hours = ("0" + date.getHours()).slice(-2)
	const minutes = ("0" + date.getMinutes()).slice(-2)
	const seconds = ("0" + date.getSeconds()).slice(-2)
	return `${formatSortableDate(date)}-${hours}h${minutes}m${seconds}s`
}

/**
 * @returns {string} sortableDateTime of the current time
 */
export function sortableTimestamp(): string {
	return formatSortableDateTime(new Date())
}

export function isValidDate(date: Date): boolean {
	return !isNaN(date.getTime())
}

/**
 * not interested in any fancy calendar edge cases, only use this where approximation is ok
 */
export function millisToDays(millis: number): number {
	return millis / TimeConstants.DAY_IN_MILLIS
}

export function isLeapYear(year: number) {
	// Leap years are years that are a multiple of 4,
	// except years that are a multiple of 100 but NOT of 400.
	return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
}
