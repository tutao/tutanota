import {
	AdvancedRepeatRuleParams,
	CalendarEventAttendee,
	createCalendarEventAttendee,
	createEncryptedMailAddress,
	EncryptedMailAddress,
	EncryptedMailAddressParams,
} from "@tutao/entities/tutanota"
import { CalendarAttendeeStatus, CalendarMethod, DataFile } from "../../../../entities/tutanota/Utils"
import {
	CalendarAdvancedRepeatRule,
	createCalendarAdvancedRepeatRule,
	createDateWrapper,
	createRepeatRule,
	DateWrapper,
	DateWrapperParams,
	RepeatRule,
} from "@tutao/entities/sys"
import { filterInt, neverNull, utf8Uint8ArrayToString } from "@tutao/utils"
import { DateTime, Duration } from "luxon"
import type { Parser } from "../../../common/misc/parsing/ParserCombinator"
import {
	combineParsers,
	makeCharacterParser,
	makeEitherParser,
	makeNotCharacterParser,
	makeSeparatedByParser,
	makeZeroOrMoreParser,
	mapParser,
	maybeParse,
	ParserError,
	StringIterator,
} from "../../../common/misc/parsing/ParserCombinator"
import { EndType, ProgrammingError, RepeatPeriod, TimeConstants } from "@tutao/app-env"
import { reverse } from "../../../common/misc/EnumUtils"
import { AlarmInterval, AlarmIntervalUnit, BYRULE_MAP, getTimeZone, getSafeRepeatRuleInterval } from "../../../common/calendar/date/CalendarUtils.js"
import { AlarmInfoTemplate } from "../../../common/api/worker/facades/lazy/CalendarFacade.js"
import { serializeAlarmInterval } from "../../../common/api/common/utils/CommonCalendarUtils.js"
import { availableIANATimeZones, windowsToIANATimeZones } from "../../../common/calendar/TimeZoneData"
import { isMailAddress } from "../../../../ui/utils/FormatUtils"
import { parseSafePositiveIntegerElseNull } from "../../../../platform-kit/utils/ParserUtils"

const TAG = "[CalendarParser]"

type PropertyParamValue = string
type Property = {
	name: string
	params: Record<string, PropertyParamValue>
	value: string
}
type ICalObject = {
	type: string
	properties: Array<Property>
	children: Array<ICalObject>
}

/**
 * This type is based on {@link CalendarEvent} and should have the basic values to create one using values
 * from an ics file
 */
export type IcsCalendarEvent = {
	summary: string
	description: string
	startTime: Date
	endTime: Date
	location: string
	uid: string
	sequence: NumberString
	recurrenceId: null | Date
	repeatRule: StrippedRepeatRule | null
	attendees: Array<StrippedCalendarEventAttendee> | null
	organizer: EncryptedMailAddressParams | null
	startTimeZone: string | null
	endTimeZone: string | null
}
export type ParsedEventAlarmTuple = {
	icsCalendarEvent: IcsCalendarEvent
	alarms: Array<AlarmInfoTemplate>
}
export type ParsedCalendarData = {
	method: string
	contents: ParsedEventAlarmTuple[]
	parseEventErrors: ParserError[]
}
export type StrippedCalendarEventAttendee = {
	status: NumberString
	address: EncryptedMailAddressParams
}

export type StrippedRepeatRule = {
	frequency: NumberString
	endType: NumberString
	endValue: null | NumberString
	interval: NumberString
	timeZone: string

	excludedDates: DateWrapperParams[]
	advancedRules: AdvancedRepeatRuleParams[]
}

function getProp(obj: ICalObject, tag: string, optional: false): Property
function getProp(obj: ICalObject, tag: string, optional: true): Property | null | undefined
function getProp(obj: ICalObject, tag: string, optional: boolean): Property | null | undefined
function getProp(obj: ICalObject, tag: string, optional: boolean): Property | null | undefined {
	const prop = obj.properties.find((p) => p.name === tag)
	if (!optional && prop == null) throw new ParserError(`Missing prop ${tag}`)
	return prop
}

function getPropStringValue(obj: ICalObject, tag: string, optional: false): string
function getPropStringValue(obj: ICalObject, tag: string, optional: true): string | null | undefined
function getPropStringValue(obj: ICalObject, tag: string, optional: boolean): string | null | undefined {
	const prop = getProp(obj, tag, optional)
	if (!optional && typeof prop?.value !== "string") throw new ParserError(`value of ${tag} is not of type string, got ${JSON.stringify(prop)}`)
	return prop?.value
}

// Left side of the semicolon
const parameterStringValueParser: Parser<string> = (iterator) => {
	let value = ""

	let next
	while ((next = iterator.peek()) && /[:;,]/.test(next) === false) {
		value += neverNull(iterator.next().value)
	}

	return value
}

const escapedStringValueParser: Parser<string> = (iterator: StringIterator) => {
	if (iterator.next().value !== '"') {
		throw new ParserError("Not a quoted value")
	}

	let value = ""

	while (iterator.peek() && iterator.peek() !== '"') {
		value += neverNull(iterator.next().value)
	}

	if (!(iterator.peek() === '"')) {
		throw new Error("Not a quoted value, does not end with quote: " + value)
	}

	iterator.next()
	return value
}

const propertyParametersKeyValueParser: Parser<[string, string, string]> = combineParsers(
	parsePropertyName,
	makeCharacterParser("="),
	makeEitherParser(escapedStringValueParser, parameterStringValueParser),
)

const parsePropertyParameters = combineParsers(
	makeCharacterParser(";"),
	makeSeparatedByParser(/*separator*/ makeCharacterParser(";"), /*value*/ propertyParametersKeyValueParser),
)

// make sure the slashes are _always_ replaced first
// unless you're using an actual parser for this.
// otherwise we get fun stuff like ";\" -> "\;\" -> "\\;\\"
// instead of ";\" -> ";\\" -> "\;\\"
export const iCalReplacements = {
	"\\": "\\\\",
	";": "\\;",
	",": "\\,",
	"\n": "\\n",
}

const revICalReplacements = reverse(iCalReplacements)

// Right side of the semicolon

/**
 * Parses everything until the end of the string and unescapes what it should
 */
const anyStringUnescapeParser: Parser<string> = (iterator) => {
	let value = ""
	let lastCharacter: string | null = null

	while (iterator.peek()) {
		lastCharacter = iterator.next().value

		if (lastCharacter === "\\") {
			const next = iterator.peek()
			if (next != null && next in iCalReplacements) {
				continue
			} else if (iterator.peek() === "n") {
				iterator.next()
				value += "\n"
				continue
			}
		}

		value += neverNull(lastCharacter)
	}

	return value
}

/**
 * Parses everything until the semicolon character
 */
const propertyStringValueParser: Parser<string> = (iterator) => {
	let value = ""

	let next
	while ((next = iterator.peek()) && /[;]/.test(next) === false) {
		value += neverNull(iterator.next().value)
	}

	return value
}

/**
 * Parses values separated by commas
 */
const separatedByCommaParser: Parser<Array<string>> = makeSeparatedByParser(
	makeCharacterParser(","),
	mapParser(makeZeroOrMoreParser(makeNotCharacterParser(",")), (arr) => arr.join("")),
)

/**
 * Parses the whole property (both sides)
 */
export const propertySequenceParser: Parser<[string, [string, Array<[string, string, string]>] | null, string, string]> = combineParsers(
	parsePropertyName,
	maybeParse(parsePropertyParameters),
	makeCharacterParser(":"),
	anyStringUnescapeParser,
)

export function parseProperty(data: string): Property | null {
	try {
		const sequence = propertySequenceParser(new StringIterator(data))
		const name = sequence[0]
		const params: Record<string, string> = {}

		if (sequence[1]) {
			for (const [name, _eq, value] of sequence[1][1]) {
				params[name] = value
			}
		}

		const value = sequence[3]
		return {
			name,
			params,
			value,
		}
	} catch (e) {
		return null // Returning null to avoid raising parser errors so we can ignore the current broken data/property
	}
}

/**
 * Parses single key=value pair on the right side of the semicolon (value side)
 */
const propertyKeyValueParser: Parser<[string, string, string]> = combineParsers(parsePropertyName, makeCharacterParser("="), propertyStringValueParser)

/**
 * Parses multiple key=value pair on the right side of the semicolon (value side)
 */
const valuesSeparatedBySemicolonParser: Parser<Array<[string, string, string]>> = makeSeparatedByParser(makeCharacterParser(";"), propertyKeyValueParser)

/**
 * Parses multiple key=value pair on the right side of the semicolon (value side)
 */
export function parsePropertyKeyValue(data: string): Record<string, string> {
	const values = valuesSeparatedBySemicolonParser(new StringIterator(data))
	const result: Record<string, string> = {}
	for (const [key, _eq, value] of values) {
		result[key] = value
	}
	return result
}

function parseIcalObject(tag: string, iterator: Iterator<string>): ICalObject {
	let iteration = iterator.next()
	let properties: Property[] = []
	let children: ICalObject[] = []

	while (!iteration.done && iteration.value) {
		const property = parseProperty(iteration.value)

		if (!property) {
			// Ignoring broken properties, if there is any mandatory properties missing the function getContents will raise an error later
			iteration = iterator.next()
			continue
		}

		if (property.name === "END" && property.value === tag) {
			return {
				type: tag,
				properties,
				children,
			}
		}

		if (property.name === "BEGIN") {
			if (typeof property.value !== "string") throw new ParserError("BEGIN with array value")
			children.push(parseIcalObject(property.value, iterator))
		} else {
			properties.push(property)
		}

		iteration = iterator.next()
	}

	throw new ParserError("no end for tag " + tag)
}

export function parseICalendar(stringData: string): ICalObject {
	const withFoldedLines = stringData
		.replace(/\r?\n[ \t]/g, "")
		.split(/\r?\n/)
		.filter((e) => e !== "")
	const iterator = withFoldedLines.values()
	const firstLine = iterator.next()

	if (firstLine.value !== "BEGIN:VCALENDAR") {
		throw new ParserError("Not a VCALENDAR: " + String(firstLine.value))
	}

	return parseIcalObject("VCALENDAR", iterator)
}

function parseAlarm(alarmObject: ICalObject, startTime: Date): AlarmInfoTemplate {
	const triggerValue = getPropStringValue(alarmObject, "TRIGGER", false)

	let value: number
	let unit: AlarmIntervalUnit
	// Absolute time
	if (triggerValue.length > 0 && triggerValue[triggerValue.length - 1] === "Z") {
		// For absolute time we just convert the trigger to minutes. There might be a bigger unit that can express it but we don't have to take care about time
		// zones or daylight saving in this case and it's simpler this way.
		const triggerTime = parseTime(triggerValue, null).date
		const millisDiff = triggerTime.getTime() - startTime.getTime()
		value = Math.round(millisDiff / (60 * 1000))
		unit = AlarmIntervalUnit.MINUTE
	} else {
		const duration = parseDuration(triggerValue)
		// If we have relative trigger expressed in units we want to find the smallest unit that will fit. Unlike iCal we do not support multiple units so
		// we have to pick one.
		if (duration.minutes) {
			value = duration.minutes + 60 * (duration.hours + 24 * (duration.days + 7 * duration.weeks))
			unit = AlarmIntervalUnit.MINUTE
		} else if (duration.hours) {
			value = duration.hours + 24 * (duration.days + 7 * duration.weeks)
			unit = AlarmIntervalUnit.HOUR
		} else if (duration.days) {
			value = duration.days + 7 * duration.weeks
			unit = AlarmIntervalUnit.DAY
		} else if (duration.weeks) {
			value = duration.weeks
			unit = AlarmIntervalUnit.WEEK
		} else {
			value = 0
			unit = AlarmIntervalUnit.MINUTE
		}
	}
	return { trigger: `${-value}${unit}`, alarmIdentifier: "" }
}

export function parseRrule(rawRruleValue: string, startTzId: string | null): RepeatRule {
	let rruleValue

	try {
		rruleValue = parsePropertyKeyValue(rawRruleValue)
	} catch (e) {
		if (e instanceof ParserError) {
			throw new ParserError("RRULE is not an object " + e.message)
		} else {
			throw e
		}
	}

	let endType: EndType
	let endValue: string | null
	if ("UNTIL" in rruleValue) {
		if ("COUNT" in rruleValue) {
			console.warn("RRULE has both UNTIL and COUNT, choosing UNTIL")
			delete rruleValue["COUNT"]
		}
		endType = EndType.UntilDate
		endValue = parseUntilRruleTime(rruleValue["UNTIL"], startTzId).getTime().toString()
	} else if ("COUNT" in rruleValue) {
		const endValueInteger = parseSafePositiveIntegerElseNull(rruleValue["COUNT"])
		if (endValueInteger && endValueInteger > 0) {
			endType = EndType.Count
			endValue = endValueInteger.toString()
		} else {
			console.warn(`Invalid RRULE COUNT=${rruleValue["COUNT"]}! Dropping count.`)
			endType = EndType.Never
			endValue = null
		}
	} else {
		endType = EndType.Never
		endValue = null
	}
	const frequency = icalFrequencyToRepeatPeriod(rruleValue["FREQ"])
	const interval = getSafeRepeatRuleInterval(rruleValue["INTERVAL"]).toString()
	const repeatRule = createRepeatRule({
		endValue,
		endType,
		interval,
		frequency,
		excludedDates: [],
		timeZone: "",
		advancedRules: parseAdvancedRule(rruleValue),
	})

	if (typeof startTzId === "string") {
		repeatRule.timeZone = startTzId
	}

	return repeatRule
}

export function parseAdvancedRule(rrule: Record<string, string>): CalendarAdvancedRepeatRule[] {
	const advancedRepeatRules: CalendarAdvancedRepeatRule[] = []
	for (const rruleKey in rrule) {
		if (!BYRULE_MAP.has(rruleKey)) {
			continue
		}

		for (const interval of rrule[rruleKey].split(",")) {
			if (interval === "") {
				continue
			}

			advancedRepeatRules.push(
				createCalendarAdvancedRepeatRule({
					ruleType: BYRULE_MAP.get(rruleKey)!.toString(),
					interval,
				}),
			)
		}
	}
	return advancedRepeatRules
}

export function parseExDates(excludedDatesProps: Property[], userCalendarTimeZone: string): DateWrapper[] {
	// it's possible that we have duplicated entries since this data comes from whereever, this deduplicates it.
	const allExDates: Map<number, DateWrapper> = new Map<number, DateWrapper>()
	for (let excludedDatesProp of excludedDatesProps) {
		const tzId: string | null = getTzId(excludedDatesProp, userCalendarTimeZone)
		const values = separatedByCommaParser(new StringIterator(excludedDatesProp.value))
		for (let value of values) {
			const { date: exDate } = parseTime(value, tzId)
			allExDates.set(exDate.getTime(), createDateWrapper({ date: exDate }))
		}
	}
	return [...allExDates.values()].sort((dateWrapper1, dateWrapper2) => dateWrapper1.date.getTime() - dateWrapper2.date.getTime())
}

export function parseRecurrenceId(recurrenceIdProp: Property, tzId: string | null, userCalendarTimeZone: string): Date {
	const result = parseDateTime(recurrenceIdProp.value, getTzId(recurrenceIdProp, userCalendarTimeZone), tzId ?? null)
	return toValidJSDate(result.dateTime, recurrenceIdProp.value, tzId)
}

/**
 * @returns new end time
 */
function parseEventDuration(durationValue: string, startTime: Date): Date {
	const duration = parseDuration(durationValue)
	let durationInMillis = 0

	if (duration.weeks) {
		durationInMillis += TimeConstants.DAY_IN_MILLIS * 7 * duration.weeks
	}

	if (duration.days) {
		durationInMillis += TimeConstants.DAY_IN_MILLIS * duration.days
	}

	if (duration.hours) {
		durationInMillis += 1000 * 60 * 60 * duration.hours
	}

	if (duration.minutes) {
		durationInMillis += 1000 * 60 * duration.minutes
	}

	return new Date(startTime.getTime() + durationInMillis)
}

function getTzId(prop: Property, userCalendarTimeZone: string): string | null {
	let tzIdValue: string = prop.params["TZID"]
	if (!tzIdValue) {
		return null
	}
	tzIdValue = tzIdValue.trim()

	if (availableIANATimeZones.includes(tzIdValue)) {
		return tzIdValue
	}

	const timeZoneFromWindowsMap = windowsToIANATimeZones[tzIdValue]
	if (timeZoneFromWindowsMap) {
		return timeZoneFromWindowsMap
	}

	let warningMessage: string | null = null

	// Special-case handling for time zone IDs starting with GMT/UTC, followed by an optional offset: +/-h[h][mm]
	// We throw an error if the seconds value is non-zero, because we have no easy way to map them to an IANA time zone
	// using the Intl API.
	const threeCharPrefix = tzIdValue.length >= 3 ? tzIdValue.slice(0, 3).toUpperCase() : null
	if (threeCharPrefix !== null && (threeCharPrefix === "UTC" || threeCharPrefix === "GMT")) {
		if (tzIdValue.length === 3) {
			return "UTC"
		}

		const regexMatches = tzIdValue.slice(3).match(/^([+-]\d\d?)(\d\d)?$/)
		if (regexMatches === null) {
			warningMessage = `iCal parameter "TZID=${tzIdValue}", in property "${prop.name}", has unexpected characters after "${threeCharPrefix}".`
		} else {
			const [_, hourString, minuteString] = regexMatches
			let hour = parseInt(hourString)
			if (hour === 0) {
				return "UTC"
			}
			if (-12 <= hour && hour <= 14) {
				const minute = minuteString ? parseInt(minuteString) : 0
				if (minute === 0) {
					// Etc/UTC is the reverse of normal UTC.  Same with GMT.  (See: https://data.iana.org/time-zones/tzdb/etcetera)
					return `Etc/GMT${hour < 0 ? "+" : "-"}${Math.abs(hour)}`
				} else {
					// our system cannot currently handle minute offsets.
					warningMessage = `iCal parameter "TZID=${tzIdValue}", in property "${prop.name}", has unsupported minute offset.`
				}
			} else {
				warningMessage = `iCal parameter "TZID=${tzIdValue}", in property "${prop.name}", has invalid hour offset.`
			}
		}
	}

	try {
		return Intl.DateTimeFormat("en-US", { timeZone: tzIdValue }).resolvedOptions().timeZone
	} catch (e) {
		if (e instanceof RangeError) {
			if (!warningMessage) {
				warningMessage = `iCal parameter "TZID=${tzIdValue}", in property "${prop.name}", is not known to the client's implementation of the Intl API.`
			}
		} else {
			throw e
		}
	}

	if (!warningMessage) {
		warningMessage = `iCal parameter "TZID=${tzIdValue}", in property "${prop.name}", is Invalid.`
	}
	console.warn(TAG + " " + warningMessage + ` Using user's calendar time zone = "${userCalendarTimeZone}" as fallback.`)
	return userCalendarTimeZone
}

function oneDayDurationEnd(startTime: Date, allDay: boolean, tzId: string | null, zone: string): Date {
	return DateTime.fromJSDate(startTime, {
		zone: allDay ? "UTC" : tzId || zone,
	})
		.plus({
			day: 1,
		})
		.toJSDate()
}

const MAILTO_PREFIX_REGEX = /^mailto:(.*)/i

function parseMailtoValue(value: string) {
	const match = value.match(MAILTO_PREFIX_REGEX)
	return match && match[1]
}

export const calendarAttendeeStatusToParstat: Record<CalendarAttendeeStatus, string> = {
	// WE map ADDED to NEEDS-ACTION for sending out invites
	[CalendarAttendeeStatus.ADDED]: "NEEDS-ACTION",
	[CalendarAttendeeStatus.NEEDS_ACTION]: "NEEDS-ACTION",
	[CalendarAttendeeStatus.ACCEPTED]: "ACCEPTED",
	[CalendarAttendeeStatus.DECLINED]: "DECLINED",
	[CalendarAttendeeStatus.TENTATIVE]: "TENTATIVE",
}
const parstatToCalendarAttendeeStatus: Record<string, CalendarAttendeeStatus> = reverse(calendarAttendeeStatusToParstat)

export function parseCalendarStringData(value: string, userCalendarTimeZone: string): ParsedCalendarData {
	const tree = parseICalendar(value)
	return parseCalendarEvents(tree, userCalendarTimeZone)
}

/** given an ical datafile, get the parsed calendar events with their alarms as well as the ical method */
export function parseCalendarFile(file: DataFile): ParsedCalendarData {
	try {
		const stringData = utf8Uint8ArrayToString(file.data)
		return parseCalendarStringData(stringData, getTimeZone())
	} catch (e) {
		if (e instanceof ParserError) {
			throw new ParserError(e.message, file.name)
		} else {
			throw e
		}
	}
}

export function parseCalendarEvents(icalObject: ICalObject, userCalendarTimeZone: string): ParsedCalendarData {
	const methodProp = getProp(icalObject, "METHOD", true)
	const method = methodProp ? methodProp.value : CalendarMethod.PUBLISH
	const eventObjects = icalObject.children.filter((obj) => obj.type === "VEVENT")
	const [contents, parseEventErrors] = getContents(eventObjects, userCalendarTimeZone)

	return {
		method,
		contents,
		parseEventErrors,
	}
}

function getContents(eventObjects: ICalObject[], userCalendarTimeZone: string): [ParsedEventAlarmTuple[], ParserError[]] {
	const contents: ParsedEventAlarmTuple[] = []
	const errors: ParserError[] = []
	for (let i = 0; i < eventObjects.length; ++i) {
		try {
			contents.push(parseEventObject(eventObjects[i], i, userCalendarTimeZone))
		} catch (e) {
			if (e instanceof ParserError) {
				errors.push(e)
			} else {
				throw e
			}
		}
	}
	return [contents, errors]
}

function parseEventObject(eventObj: ICalObject, index: number, userCalendarTimeZone: string) {
	const startProp = getProp(eventObj, "DTSTART", false)
	const startTzId: string | null = getTzId(startProp, userCalendarTimeZone)
	const { date: startTime, allDay } = parseTime(startProp.value, startTzId)

	// start time and tzid is sorted, so we can worry about event identity now before proceeding...
	let hasValidUid = false
	let uid: string | null = null
	try {
		uid = getPropStringValue(eventObj, "UID", false)
		hasValidUid = true
	} catch (e) {
		if (e instanceof ParserError) {
			// Also parse event and create new UID if none is set
			uid = `import-${Date.now()}-${index}@tuta.com`
		} else {
			throw e
		}
	}

	const recurrenceIdProp = getProp(eventObj, "RECURRENCE-ID", true)
	let recurrenceId: Date | null = null
	if (recurrenceIdProp != null && hasValidUid) {
		// if we generated the UID, we have no way of knowing which event series this recurrenceId refers to.
		// in that case, we just don't add the recurrenceId and import the event as a standalone.
		recurrenceId = parseRecurrenceId(recurrenceIdProp, startTzId, userCalendarTimeZone)
	}

	const endProp = getProp(eventObj, "DTEND", true)
	const endTzId = endProp ? getTzId(endProp, userCalendarTimeZone) : null
	const endTime = parseEndTime(eventObj, allDay, startTime, startTzId, userCalendarTimeZone)

	let summary: string = ""
	const maybeSummary = parseICalText(eventObj, "SUMMARY")
	if (maybeSummary) summary = maybeSummary

	let location: string = ""
	const maybeLocation = parseICalText(eventObj, "LOCATION")
	if (maybeLocation) location = maybeLocation

	const rruleProp = getPropStringValue(eventObj, "RRULE", true)
	const excludedDateProps = eventObj.properties.filter((p) => p.name === "EXDATE")

	let repeatRule: RepeatRule | null = null
	if (rruleProp != null) {
		repeatRule = parseRrule(rruleProp, startTzId)
		repeatRule.excludedDates = parseExDates(excludedDateProps, userCalendarTimeZone)
	}

	const description = parseICalText(eventObj, "DESCRIPTION") ?? ""

	const sequenceProp = getProp(eventObj, "SEQUENCE", true)
	let sequence: string = "0"
	if (sequenceProp) {
		const sequenceNumber = filterInt(sequenceProp.value)

		if (Number.isNaN(sequenceNumber)) {
			throw new ParserError("SEQUENCE value is not a number")
		}

		// Convert it back to NumberString. Could use original one but this feels more robust.
		sequence = String(sequenceNumber)
	}

	const attendees = getAttendees(eventObj)

	const organizerProp = getProp(eventObj, "ORGANIZER", true)
	let organizer: EncryptedMailAddress | null = null
	if (organizerProp) {
		const organizerAddress = parseMailtoValue(organizerProp.value)

		if (organizerAddress && isMailAddress(organizerAddress, false)) {
			organizer = createEncryptedMailAddress({
				address: organizerAddress,
				name: organizerProp.params["name"] || "",
			})
		} else {
			console.log("organizer has no address or address is invalid, ignoring: ", organizerAddress)
		}
	}

	const icsCalendarEvent: IcsCalendarEvent = {
		summary,
		description,
		startTime,
		endTime,
		location,
		uid,
		sequence,
		recurrenceId,
		repeatRule,
		attendees,
		organizer,
		startTimeZone: allDay ? null : startTzId,
		endTimeZone: allDay ? null : endTzId,
	}

	let alarms: AlarmInfoTemplate[] = []

	try {
		alarms = getAlarms(eventObj, startTime)
	} catch (e) {
		console.log("alarm is invalid for event: ", icsCalendarEvent.summary, icsCalendarEvent.startTime)
	}

	return {
		icsCalendarEvent,
		alarms,
	}
}

function getAttendees(eventObj: ICalObject) {
	let attendees: CalendarEventAttendee[] = []
	for (const property of eventObj.properties) {
		if (property.name === "ATTENDEE") {
			const attendeeAddress = parseMailtoValue(property.value)

			if (!attendeeAddress || !isMailAddress(attendeeAddress, false)) {
				console.log("attendee has no address or address is invalid, ignoring: ", attendeeAddress)
				continue
			}

			const partStatString = property.params["PARTSTAT"]
			const status = partStatString ? parstatToCalendarAttendeeStatus[partStatString] : CalendarAttendeeStatus.NEEDS_ACTION

			if (!status) {
				console.log(`attendee has invalid partsat: ${partStatString}, ignoring`)
				continue
			}

			attendees.push(
				createCalendarEventAttendee({
					address: createEncryptedMailAddress({
						address: attendeeAddress,
						name: property.params["CN"] || "",
					}),
					status,
				}),
			)
		}
	}
	return attendees
}

function getAlarms(eventObj: ICalObject, startTime: Date): AlarmInfoTemplate[] {
	const alarms: AlarmInfoTemplate[] = []
	for (const alarmChild of eventObj.children) {
		if (alarmChild.type !== "VALARM") continue

		const alarm = parseAlarm(alarmChild, startTime)
		if (!alarm) continue

		// Once we support other types of reminders, e.g via email, this has to be improved
		const isDuplicate = alarms.some((existing) => existing.trigger === alarm.trigger)

		if (!isDuplicate) {
			alarms.push(alarm)
		}
	}
	return alarms
}

/**
 * Parses text properties according to the iCal standard.
 * https://icalendar.org/iCalendar-RFC-5545/3-3-11-text.html
 * @param eventObj
 * @param tag
 */
function parseICalText(eventObj: ICalObject, tag: string) {
	let text = getPropStringValue(eventObj, tag, true)
	for (const rawEscape in revICalReplacements) {
		if (rawEscape === "\\n") {
			text = text?.replace("\\N", revICalReplacements[rawEscape])
		}
		text = text?.replace(rawEscape, revICalReplacements[rawEscape])
	}
	return text
}

function parseEndTime(eventObj: ICalObject, allDay: boolean, startTime: Date, startTzId: string | null, userCalendarTimeZone: string): Date {
	const endProp = getProp(eventObj, "DTEND", true)

	if (endProp) {
		if (typeof endProp.value !== "string") {
			throw new ParserError("DTEND value is not a string")
		}

		const parseEndDateResult = parseDateTime(endProp.value, getTzId(endProp, userCalendarTimeZone), startTzId)

		const endTime = parseEndDateResult.dateTime.toJSDate()
		if (endTime > startTime) {
			return endTime
		}

		// as per RFC, these are _technically_ illegal: https://tools.ietf.org/html/rfc5545#section-3.8.2.2
		if (allDay) {
			// if the startTime indicates an all-day event, we want to preserve that.
			// we'll assume a 1-day duration.
			return DateTime.fromJSDate(startTime).plus({ day: 1 }).toJSDate()
		} else {
			// we make a best effort to deliver alarms at the set interval before startTime and set the
			// event duration to be 1 second
			// as of now:
			// * this displays as ending the same minute it starts in the tutanota calendar
			// * gets exported with a duration of 1 second
			return DateTime.fromJSDate(startTime).plus({ second: 1 }).toJSDate()
		}
	} else {
		const durationValue = getPropStringValue(eventObj, "DURATION", true)

		if (durationValue) {
			return parseEventDuration(durationValue, startTime)
		} else {
			// >For cases where a "VEVENT" calendar component specifies a "DTSTART" property with a DATE value type but no "DTEND" nor
			// "DURATION" property, the event's duration is taken to be one day.
			//
			// https://tools.ietf.org/html/rfc5545#section-3.6.1
			return oneDayDurationEnd(startTime, allDay, startTzId, userCalendarTimeZone)
		}
	}
}

function icalFrequencyToRepeatPeriod(value: string): RepeatPeriod {
	switch (value) {
		case "DAILY":
			return RepeatPeriod.DAILY
		case "WEEKLY":
			return RepeatPeriod.WEEKLY
		case "MONTHLY":
			return RepeatPeriod.MONTHLY
		case "YEARLY":
			return RepeatPeriod.ANNUALLY

		case "HOURLY":
		case "MINUTELY":
		case "SECONDLY":
			throw new ParserError("Unsupported ICal frequency: " + value)
		default:
			throw new ParserError("Invalid ICal frequency: " + value)
	}
}

export function repeatPeriodToIcalFrequency(repeatPeriod: RepeatPeriod) {
	switch (repeatPeriod) {
		case RepeatPeriod.DAILY:
			return "DAILY"
		case RepeatPeriod.WEEKLY:
			return "WEEKLY"
		case RepeatPeriod.MONTHLY:
			return "MONTHLY"
		case RepeatPeriod.ANNUALLY:
			return "YEARLY"
		default:
			throw new ProgrammingError(`Invalid RepeatPeriod=${repeatPeriod}!`)
	}
}

/** parse a time */
export function parseDateTime(
	value: string,
	tzId: string | null,
	fallbackZone: string | null,
): {
	dateTime: DateTime
	isAllDay: boolean
	hasZSuffix: boolean
} {
	const matchGroups = value.trim().match(/^(\d\d\d\d)(\d\d)(\d\d)(?:T|T(\d\d)(\d\d)\d\d(Z?))?$/)
	if (matchGroups === null) {
		throw new ParserError("Failed to parse time: " + value.trim())
	}
	const year = parseInt(matchGroups[1])
	const month = parseInt(matchGroups[2])
	const day = parseInt(matchGroups[3])
	let hour = parseInt(matchGroups[4])
	let minute = parseInt(matchGroups[5])
	const hasZSuffix = matchGroups[6] === "Z"
	const isAllDay = Number.isNaN(hour)
	if (isAllDay) {
		hour = 0
		minute = 0
	}
	let zone: string | undefined
	if (isAllDay) {
		zone = "UTC"
	} else if (hasZSuffix) {
		if (tzId !== null && tzId !== "UTC") {
			throw new ParserError(`Failed to parse time from ${value}, due to conflicting time zone representation. Event has a TZID ${tzId} and UTC time.`)
		}
		zone = "UTC"
	} else if (tzId) {
		zone = tzId
	} else if (fallbackZone) {
		zone = fallbackZone
	} else {
		console.warn(TAG + " zone is undefined.  Event time will appear the same in all time zones.")
	}
	const dateTime = DateTime.fromObject({ year, month, day, hour, minute }, { zone })
	if (!dateTime.isValid) {
		throw new ParserError(`Failed to parse time from "${value}": Luxon: ${dateTime.invalidReason} ${dateTime.invalidExplanation}`)
	}
	return { isAllDay, dateTime, hasZSuffix }
}

export function parseUntilRruleTime(value: string, startTzId: string | null): Date {
	const parseDateTimeResult = parseDateTime(
		value,
		// We don't use the zone from the components (RRULE) but the one from start time if it was given.
		// Don't ask me why but that's how it is.
		null,
		startTzId,
	)
	let dateTime = parseDateTimeResult.dateTime
	dateTime = dateTime
		.plus({ day: 1 }) // rrule until is inclusive in ical but exclusive in Tutanota
		.startOf("day")
	if (startTzId) {
		// If the value has a Z suffix, indicating it's a UTC date time, the time zone of parseDateTimeResult.dateTime
		// will be UTC. However, our current behavior expects the start of the day in the start time zone, so we
		// convert it here. This does not seem like the correct behavior and is likely A SOURCE OF BUGS, but we may
		// rely on it for view logic... TO BE INVESTIGATED!
		dateTime = dateTime.setZone(startTzId, { keepLocalTime: true })
	}
	return toValidJSDate(dateTime, value, startTzId)
}

/**
 * parse a ical time string and return a JS Date object along with a flag that determines
 * whether the time should be considered part of an all-day event
 * @param value {string} the time string to be parsed
 * @param eventTzId {string} the TZID used in this {@link value}
 */
export function parseTime(
	value: string,
	eventTzId: string | null,
): {
	date: Date
	allDay: boolean
} {
	const result = parseDateTime(value, eventTzId, null)
	return { date: result.dateTime.toJSDate(), allDay: result.isAllDay }
}

function toValidJSDate(dateTime: DateTime, value: string, zone: string | null): Date {
	if (!dateTime.isValid) {
		throw new ParserError(`Date value ${value} is invalid in zone ${String(zone)}`)
	}

	return dateTime.toJSDate()
}

function parsePropertyName(iterator: StringIterator): string {
	let text = ""

	let next
	while ((next = iterator.peek()) && /[a-zA-Z0-9-_]/.test(next)) {
		text += neverNull(iterator.next().value)
	}

	if (text === "") {
		throw new ParserError("could not parse property name: " + iterator.peek())
	}

	return text
}

export function parseDuration(value: string): { days: number; hours: number; minutes: number; seconds: number; weeks: number } {
	const result = { days: 0, hours: 0, minutes: 0, seconds: 0, weeks: 0 }

	// The format specified RFC 5545, Section 3.3.6 https://www.rfc-editor.org/info/rfc5545/#section-3.3.6
	// is as follows, in augmented Backus Naur form:
	//
	// dur-value  = (["+"] / "-") "P" (dur-date / dur-time / dur-week)
	//
	// dur-date   = dur-day [dur-time]
	// dur-time   = "T" (dur-hour / dur-minute / dur-second)
	// dur-week   = 1*DIGIT "W"
	// dur-hour   = 1*DIGIT "H" [dur-minute]
	// dur-minute = 1*DIGIT "M" [dur-second]
	// dur-second = 1*DIGIT "S"
	// dur-day    = 1*DIGIT "D"

	let offset = 0

	// parse sign
	let isNegative = false
	if (offset < value.length && value[offset] === "+") {
		++offset
	} else if (offset < value.length && value[offset] === "-") {
		isNegative = true
		++offset
	}

	// parse 'P' character
	let lastChar: string
	if (offset < value.length && (lastChar = value[offset]) === "P") {
		++offset
	} else {
		throw new ParserError(`No "P"/"+P"/"-P" at start of iCal DURATION "${value}"!`)
	}

	while (offset < value.length) {
		// parse 'T' character
		if (offset < value.length && value[offset] === "T") {
			lastChar = "T"
			++offset
		}

		// parse integer value
		let integer = 0
		const integerStart = offset
		while (offset < value.length) {
			const ZERO_CHAR_CODE = 0x30
			const digit = value.charCodeAt(offset) - ZERO_CHAR_CODE
			if (digit < 0 || digit > 9) {
				break
			}
			integer = 10 * integer + digit
			if (integer > Number.MAX_SAFE_INTEGER) {
				throw new ParserError(`Integer value too large in iCal DURATION "${value.slice(0, offset)}..."!`)
			}
			++offset
		}
		if (offset === integerStart) {
			throw new ParserError(`Expected an integer at offset=${offset} in iCal DURATION "${value}"!`)
		}
		const signedInteger = isNegative ? -integer : integer

		// parse duration unit
		if (offset >= value.length) {
			throw new ParserError(`Expected duration unit character 'D'/'W'/'M'/'S' before end of iCal DURATION "${value}"!`)
		}
		const currentChar = value[offset]
		switch (currentChar) {
			case "D":
				// We're intentionally spec-non-compiliant here to interoperate with spec-non-compiliant calendars.
				// As per spec, the days component, ending in "D", must come directly after "P".
				result.days = signedInteger
				break
			case "H":
				// We're intentionally spec-non-compiliant here to interoperate with spec-non-compiliant calendars.
				// As per spec, the hours component, ending in "H", must come directly after "T".
				result.hours = signedInteger
				break
			case "M":
				if (lastChar !== "T" && lastChar !== "H") {
					throw new ParserError(
						`'M' not after 'T' time introducer character nor after hour unit 'H' in iCal DURATION "${value}" leaving it ambiguous whether 'M' unit is for minute or month!`,
					)
				}
				result.minutes = signedInteger
				break
			case "S":
				// We're intentionally spec-non-compiliant here to interoperate with spec-non-compiliant calendars.
				// As per spec, the seconds component can only appear after a "T", "H" or "M" character.
				result.seconds = signedInteger
				break
			case "W":
				// We're intentionally spec-non-compiliant here to interoperate with spec-non-compiliant calendars.
				// As per spec, the weeks component can only appear after a "P" character.
				result.weeks = signedInteger
				break
			case "Y":
				throw new ParserError(`Spec-incompliant, unsupported year unit in iCal DURATION "${value}"!`)
			default:
				throw new ParserError(`Unexpected character='${value[offset]}' in iCal DURATION "${value}"!`)
		}
		lastChar = currentChar
		++offset
	}
	return result
}
