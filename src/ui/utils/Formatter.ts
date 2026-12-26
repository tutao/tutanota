import { lang } from "./LanguageViewModel"
import { isSameDay, isSameDayOfDate } from "@tutao/utils"
import { EnvProvider } from "@tutao/app-env"
import { cleanMailAddress } from "./FormatUtils"

EnvProvider.assertMainOrNodeBoot()

export function formatMonthWithYear(date: Date): string {
	return lang.formats.monthWithYear.format(date)
}

/**
 * Returns the given date formatted in mm/yy
 */
export function formatShortMonthYear2Digit(date: Date): string {
	return lang.formats.shortMonthYear2Digit.format(date)
}

export function formatMonthWithFullYear(date: Date): string {
	return lang.formats.monthWithFullYear.format(date)
}

export function formatDate(date: Date): string {
	return lang.formats.simpleDate.format(date)
}

export function formatDateWithMonth(date: Date, timeZone?: Intl.DateTimeFormatOptions["timeZone"]): string {
	if (timeZone == null) return lang.formats.dateWithMonth.format(date)
	return new Intl.DateTimeFormat(lang.languageTag, {
		...lang.formats.dateWithMonth.resolvedOptions(),
		timeZone,
	} as Intl.DateTimeFormatOptions).format(date)
}

export function formatDateWithWeekday(date: Date, timeZone?: Intl.DateTimeFormatOptions["timeZone"]): string {
	if (timeZone == null) {
		if (date.getFullYear() === new Date().getFullYear()) {
			return lang.formats.dateWithWeekday.format(date)
		} else {
			return lang.formats.dateWithWeekdayAndYear.format(date)
		}
	}

	const yearFormat = new Intl.DateTimeFormat(lang.languageTag, { year: "numeric", timeZone })
	const dateFormat = yearFormat.format(date) === yearFormat.format(new Date()) ? lang.formats.dateWithWeekday : lang.formats.dateWithWeekdayAndYear
	return new Intl.DateTimeFormat(lang.languageTag, { ...dateFormat.resolvedOptions(), timeZone } as Intl.DateTimeFormatOptions).format(date)
}

export function formatDateWithWeekdayAndYear(date: Date, timeZone?: Intl.DateTimeFormatOptions["timeZone"]): string {
	if (timeZone == null) return lang.formats.dateWithWeekdayAndYear.format(date)
	return new Intl.DateTimeFormat(lang.languageTag, {
		...lang.formats.dateWithWeekdayAndYear.resolvedOptions(),
		timeZone,
	} as Intl.DateTimeFormatOptions).format(date)
}

export function formatDateWithWeekdayAndYearLong(date: Date): string {
	return lang.formats.dateWithWeekdayAndYearLong.format(date)
}

export function formatDateTimeFromYesterdayOn(date: Date): string {
	let dateString
	let startOfToday = new Date().setHours(0, 0, 0, 0)
	let startOfYesterday = startOfToday - 1000 * 60 * 60 * 24

	if (date.getTime() >= startOfToday) {
		dateString = ""
	} else if (startOfToday > date.getTime() && date.getTime() >= startOfYesterday) {
		dateString = lang.get("yesterday_label")
	} else {
		dateString = formatDateWithWeekday(date)
	}

	return (dateString + " " + formatTime(date)).trim()
}

function getDatePartsInTimeZone(date: Date, timeZone: string): { year: number; month: number; day: number } {
	const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", timeZone }).formatToParts(date)
	return {
		year: Number(parts.find((part) => part.type === "year")!.value),
		month: Number(parts.find((part) => part.type === "month")!.value),
		day: Number(parts.find((part) => part.type === "day")!.value),
	}
}

export function formatTimeOrDateOrYesterday(date: Date, timeZone?: Intl.DateTimeFormatOptions["timeZone"], now: Date = new Date()): string {
	if (timeZone == null) {
		const startOfToday = new Date(now).setHours(0, 0, 0, 0)
		if (date.getTime() >= startOfToday) {
			return formatTime(date)
		}
		const yesterday = new Date(startOfToday)
		yesterday.setDate(yesterday.getDate() - 1)
		if (isSameDayOfDate(date, yesterday)) {
			return lang.get("yesterday_label")
		} else if (date.getFullYear() === now.getFullYear()) {
			return lang.formats.dateWithoutYear.format(date)
		} else {
			return lang.formats.dateWithMonth.format(date)
		}
	}

	const dateParts = getDatePartsInTimeZone(date, timeZone)
	const nowParts = getDatePartsInTimeZone(now, timeZone)
	const dateKey = Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day)
	const todayKey = Date.UTC(nowParts.year, nowParts.month - 1, nowParts.day)

	if (dateKey === todayKey) return formatTime(date, timeZone)
	if (dateKey === todayKey - 24 * 60 * 60 * 1000) return lang.get("yesterday_label")
	if (dateParts.year === nowParts.year) {
		return new Intl.DateTimeFormat(lang.languageTag, { ...lang.formats.dateWithoutYear.resolvedOptions(), timeZone } as Intl.DateTimeFormatOptions).format(
			date,
		)
	}
	return formatDateWithMonth(date, timeZone)
}

/**
 * Formats a string to represent the time information according to the user settings, optionally applying a timezone
 * @param date
 * @param timeZone - Timezone to apply
 */
export function formatTime(date: Date, timeZone?: Intl.DateTimeFormatOptions["timeZone"]): string {
	const currentOptions = lang.formats.time.resolvedOptions()
	const options: Intl.DateTimeFormatOptions = {
		day: currentOptions.day,
		month: currentOptions.month,
		year: currentOptions.year,
		hour: currentOptions.hour,
		minute: currentOptions.minute,
		hourCycle: currentOptions.hourCycle,
		timeZone,
	} as Intl.DateTimeFormatOptions

	const timeFormat = new Intl.DateTimeFormat(lang.languageTag, options)

	return timeFormat.format(date)
}

export function formatShortTime(date: Date): string {
	return lang.formats.shortTime.format(date)
}

/**
 * Formats a string to represent the date and time information according to the user settings, optionally applying a timezone
 * @param date
 * @param timeZone - Timezone to apply
 */
export function formatDateTime(date: Date, timeZone?: Intl.DateTimeFormatOptions["timeZone"]): string {
	const currentOptions = lang.formats.dateTime.resolvedOptions()
	const options: Intl.DateTimeFormatOptions = {
		day: currentOptions.day,
		month: currentOptions.month,
		year: currentOptions.year,
		hour: currentOptions.hour,
		minute: currentOptions.minute,
		hourCycle: currentOptions.hourCycle,
		timeZone,
	} as Intl.DateTimeFormatOptions

	const dateTimeFormat = new Intl.DateTimeFormat(lang.languageTag, options)

	return dateTimeFormat.format(date)
}

export function formatDateTimeShort(date: Date): string {
	return lang.formats.dateTimeShort.format(date)
}

export function formatDateWithWeekdayAndTime(date: Date): string {
	return lang.formats.dateWithWeekdayAndTime.format(date)
}

export function formatDateWithTimeIfNotEven(date: Date): string {
	if (
		(date.getHours() === 0 && date.getMinutes() === 0) || // If it's beginning of the day
		(date.getHours() === 23 && date.getMinutes() === 59 && date.getSeconds() === 59)
	) {
		// or the end of the day
		return formatDate(date)
	} else {
		return formatDateTimeShort(date)
	}
}

export function formatWeekdayShort(date: Date): string {
	return lang.formats.weekdayShort.format(date)
}

export function formatWeekdayNarrow(date: Date): string {
	return lang.formats.weekdayNarrow.format(date)
}

export function dateWithWeekdayWoMonth(date: Date): string {
	return lang.formats.dateWithWeekdayWoMonth.format(date)
}

export function formatMonthShortWithFullYear(date: Date): string {
	return lang.formats.monthShortWithFullYear.format(date)
}
// returns time in "1h 2m 3s" format
export function formatDurationNarrow(totalSeconds: number): string {
	const hours = Math.round(totalSeconds / 3600)
	const minutes = Math.round((totalSeconds % 3600) / 60)
	const seconds = Math.round(totalSeconds % 60)
	const time = lang.formats.durationNarrow.format({ hours, minutes, seconds: minutes === 0 ? seconds : undefined })
	return time
}

/**
 * Formats the given size in bytes to a better human readable string using B, KB, MB, GB, TB.
 */
export function formatStorageSize(sizeInBytes: number): string {
	const units = ["B", "kB", "MB", "GB", "TB"]
	const narrowNoBreakSpace = " " // this space is the special unicode narrow no-break character

	let unitIndex = 0

	while (sizeInBytes >= 1000) {
		sizeInBytes /= 1000 // we use 1000 instead of 1024

		unitIndex++
	}

	// round to 1 digit after comma
	sizeInBytes = Math.floor(sizeInBytes * 10) / 10
	return sizeInBytes + narrowNoBreakSpace + units[unitIndex]
}

export function formatMailAddressFromParts(name: string, domain: string): string {
	return cleanMailAddress(`${name}@${domain}`)
}

export function formatNotificationForDisplay(eventStartTime: Date, summary: string, isAllDay: boolean): { title: string; body: string } {
	let dateString: string

	if (isAllDay) {
		dateString = formatDateWithWeekday(eventStartTime)
	} else if (isSameDay(eventStartTime, new Date())) {
		dateString = formatTime(eventStartTime)
	} else {
		dateString = formatDateWithWeekdayAndTime(eventStartTime)
	}

	const body = `${dateString} ${summary}`

	return { body, title: body }
}
