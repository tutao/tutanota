import o from "@tutao/otest"
import { createTestEntity } from "../../TestUtils"
import { EndType, RepeatPeriod } from "../../../../src/platform-kit/app-env"
import { DateTime } from "luxon"
import {
	IcsCalendarEvent,
	parseCalendarEvents,
	parseCalendarStringData,
	ParsedCalendarData,
	ParsedEventAlarmTuple,
	parseDuration,
	parseExDates,
	parseICalendar,
	parseProperty,
	parsePropertyKeyValue,
	parseRecurrenceId,
	parseTime,
	parseUntilRruleTime,
	propertySequenceParser,
	repeatPeriodToIcalFrequency,
} from "../../../../src/applications/calendar-app/calendar/export/CalendarParser"
import { AlarmInfo, AlarmInfoTypeRef, createDateWrapper, createRepeatRule, UserAlarmInfo, UserAlarmInfoTypeRef } from "@tutao/entities/sys"
import { serializeCalendar, serializeEvent } from "../../../../src/applications/calendar-app/calendar/export/CalendarExporter"
import { CalendarEvent, CalendarEventTypeRef, createCalendarEventAttendee, createEncryptedMailAddress } from "@tutao/entities/tutanota"
import { CalendarAttendeeStatus } from "../../../../src/entities/tutanota/Utils"
import { getAllDayDateUTCFromZone } from "../../../../src/applications/common/calendar/date/CalendarUtils"
import { makeCalendarEventFromIcsCalendarEvent } from "../../../../src/applications/common/calendar/import/ImportExportUtils"
import { getAllDayDateUTC } from "../../../../src/applications/common/api/common/utils/CommonCalendarUtils"
import { ParserError, StringIterator } from "../../../../src/applications/common/misc/parsing/ParserCombinator"
import { getDateInUTC } from "../CalendarTestUtils"

o.spec("CalendarParser", function () {
	const zone = "Europe/Berlin"
	const now = new Date("2019-08-13T14:01:00.630Z")

	o.spec("propertySequenceParser", function () {
		o("simple value", function () {
			o(propertySequenceParser(new StringIterator("DTSTART:20190531T083000Z"))).deepEquals(["DTSTART", null, ":", "20190531T083000Z"])
		})

		o("simple value, property parameter", function () {
			o(propertySequenceParser(new StringIterator("DTSTART;VALUE=DATE:20190607"))).deepEquals([
				"DTSTART",
				[";", [["VALUE", "=", "DATE"]]],
				":",
				"20190607",
			])
		})

		o("simple value, multiple property parameters", function () {
			o(propertySequenceParser(new StringIterator('DTSTART;VALUE=DATE;ANOTHER=VALUE;QUOTED="IN ; QUOTES":20190607'))).deepEquals([
				"DTSTART",
				[
					";",
					[
						["VALUE", "=", "DATE"],
						["ANOTHER", "=", "VALUE"],
						["QUOTED", "=", "IN ; QUOTES"],
					],
				],
				":",
				"20190607",
			])
		})

		o("key-value value", function () {
			o(propertySequenceParser(new StringIterator("RRULE:FREQ=WEEKLY;BYDAY=SA"))).deepEquals(["RRULE", null, ":", "FREQ=WEEKLY;BYDAY=SA"])
		})
	})

	o.spec("parseProperty", function () {
		o("simple value", function () {
			o(parseProperty("DTSTART:20190531T083000Z")).deepEquals({
				name: "DTSTART",
				params: {},
				value: "20190531T083000Z",
			})
		})
		o("simple value, property parameter", function () {
			o(parseProperty("DTSTART;VALUE=DATE:20190607")).deepEquals({
				name: "DTSTART",
				params: {
					VALUE: "DATE",
				},
				value: "20190607",
			})
		})
		o("value with colon", function () {
			o(parseProperty("DTSTART:https://stuff")).deepEquals({
				name: "DTSTART",
				params: {},
				value: "https://stuff",
			})
		})
		o("value with semicolon", function () {
			o(parseProperty("DTSTART:some\\;things")).deepEquals({
				name: "DTSTART",
				params: {},
				value: "some;things",
			})
		})
		o("accept malformed custom property", function () {
			o(parseProperty("CUSTOM_PROP:some value")).deepEquals({
				name: "CUSTOM_PROP",
				params: {},
				value: "some value",
			})
		})
	})

	o("parsePropertyKeyValue", function () {
		o(parsePropertyKeyValue("KEY=VALUE")).deepEquals({
			KEY: "VALUE",
		})
		o(parsePropertyKeyValue("KEY=VALUE;ANOTHERKEY=ANOTHERVALUE")).deepEquals({
			KEY: "VALUE",
			ANOTHERKEY: "ANOTHERVALUE",
		})
	})

	o.spec("parseDuration", function () {
		o.test("works", function () {
			o(parseDuration("P")).deepEquals({
				days: 0,
				hours: 0,
				minutes: 0,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("P8W")).deepEquals({
				days: 0,
				hours: 0,
				minutes: 0,
				seconds: 0,
				weeks: 8,
			})
			o(parseDuration("-P11W6D")).deepEquals({
				days: -6,
				hours: 0,
				minutes: 0,
				seconds: 0,
				weeks: -11,
			})
			o(parseDuration("P36WT21H")).deepEquals({
				days: 0,
				hours: 21,
				minutes: 0,
				seconds: 0,
				weeks: 36,
			})
			o(parseDuration("P1WT1M")).deepEquals({
				days: 0,
				hours: 0,
				minutes: 1,
				seconds: 0,
				weeks: 1,
			})
			o(parseDuration("-P11W6DT15H")).deepEquals({
				days: -6,
				hours: -15,
				minutes: 0,
				seconds: 0,
				weeks: -11,
			})
			o(parseDuration("P2W5DT30M")).deepEquals({
				days: 5,
				hours: 0,
				minutes: 30,
				seconds: 0,
				weeks: 2,
			})
			o(parseDuration("-P11WT15H15M")).deepEquals({
				days: 0,
				hours: -15,
				minutes: -15,
				seconds: 0,
				weeks: -11,
			})
			o(parseDuration("-P5W4DT3H18M")).deepEquals({
				days: -4,
				hours: -3,
				minutes: -18,
				seconds: 0,
				weeks: -5,
			})
			o(parseDuration("P0D")).deepEquals({
				days: 0,
				hours: 0,
				minutes: 0,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("P3D")).deepEquals({
				days: 3,
				hours: 0,
				minutes: 0,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("P22DT60H")).deepEquals({
				days: 22,
				hours: 60,
				minutes: 0,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("P4DT20M")).deepEquals({
				days: 4,
				hours: 0,
				minutes: 20,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("P40DT60H120M")).deepEquals({
				days: 40,
				hours: 60,
				minutes: 120,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("-PT4H")).deepEquals({
				days: 0,
				hours: -4,
				minutes: 0,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("PT3H15M")).deepEquals({
				days: 0,
				hours: 3,
				minutes: 15,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("PT18M")).deepEquals({
				days: 0,
				hours: 0,
				minutes: 18,
				seconds: 0,
				weeks: 0,
			})
			o(parseDuration("P60DT15M05S")).deepEquals({
				days: 60,
				hours: 0,
				minutes: 15,
				seconds: 5,
				weeks: 0,
			})
		})
		o.test("M unit NOT after T causes error because it could be the spec-incompliant, unsupported month unit", function () {
			o.check(() => parseDuration("P8W15M")).throws(ParserError)
		})
		o.test("too large integer value causes error", function () {
			o.check(() => parseDuration("P9999999999999999D")).throws(ParserError)
		})
		o.test("exhaustively test spec-compliant duration values", function () {
			let signString = ""
			let isNegative = false
			let daysString = ""
			let days = 0
			let hoursString = ""
			let hours = 0
			let minutesString = ""
			let minutes = 0
			let secondsString = ""
			let seconds = 0
			let weeksString = ""
			let weeks = 0
			let duration = ""
			// test sign ("-"/"+"/empty)
			for ([signString, isNegative] of [
				["", false],
				["-", true],
				["+", false],
			] as [string, boolean][]) {
				// test days
				for ([daysString, days] of [
					["1D", 1],
					["365D", 365],
					["0D", 0],
					["01D", 1],
					["", 0],
				] as [string, number][]) {
					if (daysString) {
						if (isNegative) {
							days = -days
						}
						duration = `${signString}P${daysString}`
						// console.log(duration)
						o.check(parseDuration(duration)).deepEquals({
							days,
							hours: 0,
							minutes: 0,
							seconds: 0,
							weeks: 0,
						})
					}
					// test hours
					for ([hoursString, hours] of [
						["1H", 1],
						["12H", 12],
						["0H", 0],
						["23H", 23],
						["01H", 1],
						["00H", 0],
						["", 0],
					] as [string, number][]) {
						if (hoursString) {
							if (isNegative) {
								hours = -hours
							}
							duration = `${signString}P${daysString}T${hoursString}`
							// console.log(duration)
							o.check(parseDuration(duration)).deepEquals({
								days,
								hours,
								minutes: 0,
								seconds: 0,
								weeks: 0,
							})
						}
						// test minutes
						for ([minutesString, minutes] of [
							["1M", 1],
							["30M", 30],
							["60M", 60],
							["120M", 120],
							["0M", 0],
							["01M", 1],
							["00M", 0],
							["", 0],
						] as [string, number][]) {
							if (minutesString) {
								if (isNegative) {
									minutes = -minutes
								}
								duration = `${signString}P${daysString}T${hoursString}${minutesString}`
								// console.log(duration)
								o.check(parseDuration(duration)).deepEquals({
									days,
									hours,
									minutes,
									seconds: 0,
									weeks: 0,
								})
							}
							// test seconds
							for ([secondsString, seconds] of [
								["1S", 1],
								["30S", 30],
								["60S", 60],
								["120S", 120],
								["0S", 0],
								["01S", 1],
								["00S", 0],
								["", 0],
							] as [string, number][]) {
								if (secondsString && (!hoursString || minutesString)) {
									if (isNegative) {
										seconds = -seconds
									}
									duration = `${signString}P${daysString}T${hoursString}${minutesString}${secondsString}`
									// console.log(duration)
									o.check(parseDuration(duration)).deepEquals({
										days,
										hours,
										minutes,
										seconds,
										weeks,
									})
								}
							}
						}
					}
				}
				// test weeks
				for ([weeksString, weeks] of [
					["1W", 1],
					["2W", 2],
					["4W", 4],
					["52W", 52],
					["53W", 53],
					["0W", 0],
					["01W", 1],
					["00W", 0],
				] as [string, number][]) {
					if (isNegative) {
						weeks = -weeks
					}
					duration = `${signString}P${weeksString}`
					// console.log(duration)
					o.check(parseDuration(duration)).deepEquals({
						days: 0,
						hours: 0,
						minutes: 0,
						seconds: 0,
						weeks,
					})
				}
			}
		})
	})

	o.spec("parseTime", function () {
		o.test("time with UTC indicator", function () {
			o(parseTime("20180115T214000Z", null)).deepEquals({
				date: new Date(Date.UTC(2018, 0, 15, 21, 40, 0)),
				allDay: false,
			})
		})

		o.test("time with timezone", function () {
			o(parseTime("20180115T214000", zone)).deepEquals({
				date: new Date(Date.UTC(2018, 0, 15, 20, 40, 0)),
				allDay: false,
			})
		})

		o.test("All day event doens't care about timezones", function () {
			o(parseTime("20180115T", zone)).deepEquals({
				date: new Date(Date.UTC(2018, 0, 15, 0, 0, 0)),
				allDay: true,
			})
		})

		o.test("Invalid month throws error", function () {
			o(() => parseTime("20180015T214000Z", "Europe/Berlin")).throws(ParserError)
		})
	})

	o.spec("parseCalendarEvents: fix illegal end times", function () {
		const makeEvent = ({ start, end }) =>
			parseICalendar(
				"BEGIN:VCALENDAR\n" +
					"VERSION:2.0\n" +
					"BEGIN:VEVENT\n" +
					"UID:0c838926-f826-43c9-9f17-4836c565eece\n" +
					"DTSTAMP:20220106T214416Z\n" +
					"SUMMARY;LANGUAGE=de:Gelber Sack\n" +
					`DTSTART:${start}\n` +
					`DTEND:${end}\n` +
					"DESCRIPTION:Gelber Sack\n" +
					"LOCATION:test\n" +
					"END:VEVENT\n" +
					"END:VCALENDAR",
			)

		const testParseIllegalCalendarEvents = ({ start, end, expect }) => {
			const event = makeEvent({ start, end })
			const { icsCalendarEvent } = parseCalendarEvents(event, "Europe/Berlin").contents[0]
			o(icsCalendarEvent.endTime.getTime()).equals(expect)
		}

		o("allday equal", function () {
			testParseIllegalCalendarEvents({ start: "20220315T", end: "20220315T", expect: parseTime("20220316T", "Europe/Berlin").date.getTime() })
		})
		o("allday flipped", function () {
			testParseIllegalCalendarEvents({ start: "20220315T", end: "20220314T", expect: parseTime("20220316T", "Europe/Berlin").date.getTime() })
		})
		o("allday with an endTime that has hours/minutes/seconds", function () {
			testParseIllegalCalendarEvents({ start: "20220315T", end: "20220314T225915Z", expect: parseTime("20220316T", "Europe/Berlin").date.getTime() })
		})

		o("endTime equal", function () {
			testParseIllegalCalendarEvents({ start: "20220315T225900Z", end: "20220315T225900Z", expect: new Date("2022-03-15T22:59:01.000Z").getTime() })
		})
		o("endTime flipped", function () {
			testParseIllegalCalendarEvents({ start: "20220315T225900Z", end: "20220315T225800Z", expect: new Date("2022-03-15T22:59:01.000Z").getTime() })
		})
	})

	o.spec("parseUntilRruleTime", function () {
		o("when given full UTC date it gives the beginning of the next day in the start time zone", function () {
			// will take start of the next date because that's how we do it internally: end range is "exclusive" while it's questionable how it for ical but
			// mostly "inclusive"
			const startTzId = "Asia/Krasnoyarsk"
			o(parseUntilRruleTime("20190919T235959Z", startTzId)).deepEquals(
				DateTime.fromObject({ year: 2019, month: 9, day: 20 }, { zone: startTzId }).toJSDate(),
			)
		})
	})

	o.spec("parseExcludedDates", function () {
		o("are excluded dates deduplicated", function () {
			const parsedDates = parseExDates([{ name: "EXDATES", params: {}, value: "20230308T230000Z,20230308T230000Z,20230309T230000Z" }], zone)
			o(parsedDates).deepEquals([
				createDateWrapper({ date: new Date("2023-03-08T23:00:00Z") }),
				createDateWrapper({ date: new Date("2023-03-09T23:00:00Z") }),
			])
		})
		o("are excluded dates sorted", function () {
			const parsedDates = parseExDates([{ name: "EXDATES", params: {}, value: "20230313T230000Z,20230309T230000Z" }], zone)
			o(parsedDates).deepEquals([
				createDateWrapper({ date: new Date("2023-03-09T23:00:00Z") }),
				createDateWrapper({ date: new Date("2023-03-13T23:00:00Z") }),
			])
		})
		o("multiple exdates in separate lines are parsed", function () {
			const parsedDates = parseExDates(
				[
					{ name: "EXDATES", params: {}, value: "20230309T230000Z" },
					{
						name: "EXDATES",
						params: {},
						value: "20230203T230000Z",
					},
				],
				zone,
			)
			o(parsedDates).deepEquals([
				createDateWrapper({ date: new Date("2023-02-03T23:00:00Z") }),
				createDateWrapper({ date: new Date("2023-03-09T23:00:00Z") }),
			])
		})
		o("deduplication over multiple lines works", function () {
			const parsedDates = parseExDates(
				[
					{ name: "EXDATES", params: {}, value: "20230309T230000Z,20230302T230000Z" },
					{
						name: "EXDATES",
						params: {},
						value: "20230309T230000Z,20230114T230000Z",
					},
				],
				zone,
			)
			o(parsedDates).deepEquals([
				createDateWrapper({ date: new Date("2023-01-14T23:00:00Z") }),
				createDateWrapper({ date: new Date("2023-03-02T23:00:00Z") }),
				createDateWrapper({ date: new Date("2023-03-09T23:00:00Z") }),
			])
		})
		o("is timezone parsed", function () {
			const parsedDates = parseExDates([{ name: "EXDATES", params: { TZID: "Europe/Berlin" }, value: "20230309T230000,20230302T230000" }], zone)
			o(parsedDates).deepEquals([
				createDateWrapper({ date: new Date("2023-03-02T22:00:00Z") }),
				createDateWrapper({ date: new Date("2023-03-09T22:00:00Z") }),
			])
		})
		o(" deduplication over different timezones", function () {
			const parsedDates = parseExDates(
				[
					{ name: "EXDATES", params: { TZID: "Europe/Berlin" }, value: "20230309T230000" },
					{ name: "EXDATES", params: { TZID: "Europe/Sofia" }, value: "20230310T000000" },
				],
				zone,
			)
			o(parsedDates).deepEquals([createDateWrapper({ date: new Date("2023-03-09T22:00:00Z") })])
		})
	})

	o.spec("parseRecurrenceId", function () {
		o("it uses UTC for absolute time", function () {
			const parsedId = parseRecurrenceId({ name: "RECURRENCE-ID", params: { VALUE: "DATETIME" }, value: "20230809T060000Z" }, zone, zone)
			o(parsedId).deepEquals(getDateInUTC("2023-08-09T06:00"))
		})

		o("it uses TZID from param for relative time", function () {
			const parsedId = parseRecurrenceId(
				{ name: "RECURRENCE-ID", params: { VALUE: "DATETIME", TZID: "Europe/Sofia" }, value: "20230310T000000" },
				zone,
				zone,
			)
			o(parsedId).deepEquals(getDateInUTC("2023-03-09T22:00:00Z"))
		})

		o("it uses TZID from param when none are in the value", function () {
			const parsedId = parseRecurrenceId({ name: "RECURRENCE-ID", params: { VALUE: "DATETIME" }, value: "20230310T000000" }, "Europe/Sofia", zone)
			o(parsedId).deepEquals(getDateInUTC("2023-03-09T22:00:00Z"))
		})
	})

	o.spec("parseICalendar - line folding", function () {
		o("handles empty lines between tags correctly", function () {
			const calendar =
				"BEGIN:VCALENDAR\n" +
				"VERSION:2.0\n" +
				"BEGIN:VEVENT\n" +
				"UID:test-123\n" +
				"DTSTART:20250110T100000Z\n" +
				"DTEND:20250110T110000Z\n" +
				"SUMMARY:Test Event\n" +
				"END:VEVENT\n" +
				"\n" + // Empty line before END:VCALENDAR
				"END:VCALENDAR"

			const result = parseICalendar(calendar)
			o(result.type).equals("VCALENDAR")
			o(result.children.length).equals(1)
			o(result.children[0].type).equals("VEVENT")
		})

		o("handles properly folded lines", function () {
			const calendar =
				"BEGIN:VCALENDAR\n" +
				"VERSION:2.0\n" +
				"BEGIN:VEVENT\n" +
				"UID:test-123\n" +
				"DTSTART:20250110T100000Z\n" +
				"DTEND:20250110T110000Z\n" +
				"SUMMARY:This is a very long summary that is folded across multiple li\n" +
				" nes according to RFC 5545\n" + // Space at beginning indicates continuation
				"END:VEVENT\n" +
				"END:VCALENDAR"

			const result = parseICalendar(calendar)
			o(result.type).equals("VCALENDAR")
			const summary = result.children[0].properties.find((p) => p.name === "SUMMARY")
			o(summary?.value).equals("This is a very long summary that is folded across multiple lines according to RFC 5545")
		})
	})

	o.spec("parseCalendarStringData", function () {
		let expectedParsedCalendarData: ParsedCalendarData

		o.beforeEach(function () {
			expectedParsedCalendarData = {
				method: "PUBLISH",
				contents: [
					{
						icsCalendarEvent: {
							summary: "s",
							description: "",
							startTime: DateTime.fromObject(
								{
									year: 2019,
									month: 8,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							endTime: DateTime.fromObject(
								{
									year: 2019,
									month: 9,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							location: "",
							uid: "test@tuta.com",
							sequence: "0",
							recurrenceId: null,
							repeatRule: null,
							attendees: [],
							organizer: null,
							startTimeZone: null,
							endTimeZone: null,
						},
						alarms: [],
					},
				],
				parseEventErrors: [],
			}
		})

		o.spec("Events with Repeat Rules", function () {
			o("regular event", function () {
				const actual = parseCalendarStringData(
					"BEGIN:VCALENDAR\r\n" +
						"PRODID:-//Tutao GmbH//Tutanota 3.57.6Yup//EN\r\n" +
						"VERSION:2.0\r\n" +
						"CALSCALE:GREGORIAN\r\n" +
						"METHOD:PUBLISH\r\n" +
						"BEGIN:VEVENT\r\n" +
						'DTSTART;TZID="W. Europe Standard Time":20190813T050600\r\n' +
						'DTEND;TZID="W. Europe Standard Time":20190913T050600\r\n' +
						"DTSTAMP:20190813T140100Z\r\n" +
						"UID:test@tuta.com\r\n" +
						"SEQUENCE:0\r\n" +
						"SUMMARY:Word \\N \\\\ \\;\\, \\n\r\n" +
						"RRULE:FREQ=WEEKLY;INTERVAL=3\r\n" +
						"END:VEVENT\r\n" +
						"END:VCALENDAR",
					zone,
				)

				expectedParsedCalendarData.contents[0].icsCalendarEvent.summary = "Word \n \\ ;, \n"
				expectedParsedCalendarData.contents[0].icsCalendarEvent.repeatRule = createRepeatRule({
					endType: EndType.Never,
					interval: "3",
					frequency: RepeatPeriod.WEEKLY,
					timeZone: zone,
					advancedRules: [],
					excludedDates: [],
					endValue: null,
				})
				expectedParsedCalendarData.contents[0].icsCalendarEvent.startTimeZone = zone
				expectedParsedCalendarData.contents[0].icsCalendarEvent.endTimeZone = zone

				testParsedCalendarDataEquality(actual, expectedParsedCalendarData)
			})

			for (const supportedRepeatFrequency of ["DAILY", "WEEKLY", "MONTHLY", "YEARLY"]) {
				o(`Accepts events with supported ${supportedRepeatFrequency} repeat frequency`, function () {
					const result = parseCalendarStringData(
						"BEGIN:VCALENDAR\r\n" +
							"PRODID:-//Tutao GmbH//Tutanota 42//EN\r\n" +
							"VERSION:2.0\r\n" +
							"CALSCALE:GREGORIAN\r\n" +
							"METHOD:PUBLISH\r\n" +
							"BEGIN:VEVENT\r\n" +
							"DTSTART;TZID=Europe/Berlin:20000101T020000\r\n" +
							"DTEND;TZID=Europe/Berlin:20100107T020000\r\n" +
							"DTSTAMP:20190813T140100Z\r\n" +
							"UID:test@tuta.com\r\n" +
							"SEQUENCE:0\r\n" +
							"SUMMARY:Hourly repeating event\r\n" +
							`RRULE:FREQ=${supportedRepeatFrequency}\r\n` +
							"END:VEVENT\r\n" +
							"END:VCALENDAR",
						zone,
					)
					const repeatRule = result.contents[0].icsCalendarEvent.repeatRule
					o(repeatPeriodToIcalFrequency((repeatRule?.frequency ?? "") as unknown as RepeatPeriod) as string).equals(supportedRepeatFrequency)
				})
			}

			for (const unsupportedRepeatFrequency of ["HOURLY", "MINUTELY", "SECONDLY"]) {
				o(`Rejects events with unsupported ${unsupportedRepeatFrequency} repeat frequency`, function () {
					const result = parseCalendarStringData(
						"BEGIN:VCALENDAR\r\n" +
							"PRODID:-//Tutao GmbH//Tutanota 42//EN\r\n" +
							"VERSION:2.0\r\n" +
							"CALSCALE:GREGORIAN\r\n" +
							"METHOD:PUBLISH\r\n" +
							"BEGIN:VEVENT\r\n" +
							"DTSTART;TZID=Europe/Berlin:20000101T020000\r\n" +
							"DTEND;TZID=Europe/Berlin:20000107T020000\r\n" +
							"DTSTAMP:20190813T140100Z\r\n" +
							"UID:test@tuta.com\r\n" +
							"SEQUENCE:0\r\n" +
							"SUMMARY:Hourly repeating event\r\n" +
							`RRULE:FREQ=${unsupportedRepeatFrequency}\r\n` +
							"END:VEVENT\r\n" +
							"END:VCALENDAR",
						zone,
					)
					o(result.contents.length).equals(0)
					o(result.parseEventErrors.length).equals(1)
					o(result.parseEventErrors[0].message).equals(`Unsupported ICal frequency: ${unsupportedRepeatFrequency}`)
				})
			}

			o("Repeat rule with UNTIL causes repeatRule.endValue to be set to the start of the next day in the start time zone", function () {
				const result = parseCalendarStringData(
					"BEGIN:VCALENDAR\r\n" +
						"PRODID:-//Tutao GmbH//Tutanota 42//EN\r\n" +
						"VERSION:2.0\r\n" +
						"CALSCALE:GREGORIAN\r\n" +
						"METHOD:PUBLISH\r\n" +
						"BEGIN:VEVENT\r\n" +
						"DTSTART;TZID=Europe/Berlin:20000101T010000\r\n" +
						"DTEND;TZID=Europe/Berlin:20000107T010000\r\n" +
						"DTSTAMP:20190813T140100Z\r\n" +
						"UID:test\r\n" +
						"SEQUENCE:0\r\n" +
						"SUMMARY:Hourly repeating event\r\n" +
						"RRULE:FREQ=DAILY;UNTIL=20000107T000000Z\r\n" +
						"END:VEVENT\r\n" +
						"END:VCALENDAR",
					zone,
				)
				const repeatRule = result.contents[0].icsCalendarEvent.repeatRule
				o(repeatRule?.endType).equals(EndType.UntilDate)
				const dateTime = DateTime.fromJSDate(new Date(parseInt(repeatRule?.endValue ?? "")), { zone: "Europe/Berlin" })
				o(dateTime.day).equals(8)
				o(dateTime.hour).equals(0)
				o(dateTime.minute).equals(0)
			})

			o.spec("INTERVAL values", function () {
				function createICalStringWithIntervalValue(intervalValue: string): string {
					return (
						"BEGIN:VCALENDAR\r\n" +
						"BEGIN:VEVENT\r\n" +
						"DTSTART:20001122T001122Z\r\n" +
						"DTEND:20001122T112233Z\r\n" +
						"UID:uid\r\n" +
						"SEQUENCE:0\r\n" +
						"SUMMARY:Event with invalid INTERVAL\r\n" +
						`RRULE:FREQ=DAILY;INTERVAL=${intervalValue}\r\n` +
						"END:VEVENT\r\n" +
						"END:VCALENDAR"
					)
				}

				o.test("INTERVAL=1 is parsed", function () {
					const parsedEvent = parseCalendarStringData(createICalStringWithIntervalValue("1"), zone).contents[0]!.icsCalendarEvent
					o.check(parsedEvent.repeatRule?.interval).equals("1")
				})

				o.test("INTERVAL values 2..1000 are parsed", function () {
					for (let i = 2; i <= 1000; ++i) {
						const intervalValue = i.toString()
						const parsedEvent = parseCalendarStringData(createICalStringWithIntervalValue(intervalValue), zone).contents[0]!.icsCalendarEvent
						o.check(parsedEvent.repeatRule?.interval).equals(intervalValue)
					}
				})

				o.test("Recovers from non-RFC-conformant INTERVAL values in repeat rules by replacing interval with INTERVAL=1", function () {
					for (const invalidIntervalValue of [
						// RFC 5545 https://www.rfc-editor.org/info/rfc5545/ specifies the format for INTERVAL values
						// as part of the "recur-rule-part" production rule:
						//
						// 		recur-rule-part = ... / ( "INTERVAL" "=" 1*DIGIT ) / ...
						//
						// See grammar definition on page 39 of RFC, written in Augmented Backus-Naur form (ABNF)
						"", // Empty string
						"3.0", // Fractional values
						".1",
						"NaN",
						"Infinity",
						"-Infinity",
						"1e1", // Exponential form
						"0x1", // Hexidecimal
						"0X1",
						"0o1", // Octal
						"0O1",
						"0b1", // Binary
						"0B1",
						"a", // Non-numeric
						"1a", // Non-numeric suffix
					]) {
						const parsedEvent = parseCalendarStringData(createICalStringWithIntervalValue(invalidIntervalValue), zone).contents[0]!.icsCalendarEvent
						o.check(parsedEvent.repeatRule?.interval).equals("1")
					}
				})
				o.test("Recovers from INTERVAL=0 in repeat rules by replacing interval with INTERVAL=1", function () {
					const parsedEvent = parseCalendarStringData(createICalStringWithIntervalValue("0"), zone).contents[0]!.icsCalendarEvent
					o.check(parsedEvent.repeatRule?.interval).equals("1")
				})
				o.test("Recovers from negative INTERVAL in repeat rules by replacing interval with INTERVAL=1", function () {
					const parsedEvent = parseCalendarStringData(createICalStringWithIntervalValue("-1"), zone).contents[0]!.icsCalendarEvent
					o.check(parsedEvent.repeatRule?.interval).equals("1")
				})
				o.test("Recovers from too-large INTERVAL in repeat rules by replacing interval with INTERVAL=1", function () {
					const tooLargeIntervalValue = (Number.MAX_SAFE_INTEGER + 1).toString()
					const parsedEvent = parseCalendarStringData(createICalStringWithIntervalValue(tooLargeIntervalValue), zone).contents[0]!.icsCalendarEvent
					o.check(parsedEvent.repeatRule?.interval).equals("1")
				})
			})

			o.spec("COUNT values", function () {
				function createICalStringWithCountValue(countValue: string): string {
					return (
						"BEGIN:VCALENDAR\r\n" +
						"BEGIN:VEVENT\r\n" +
						"DTSTART:20001122T001122Z\r\n" +
						"DTEND:20001122T112233Z\r\n" +
						"UID:uid\r\n" +
						"SEQUENCE:0\r\n" +
						"SUMMARY:Event with invalid INTERVAL\r\n" +
						`RRULE:FREQ=DAILY;COUNT=${countValue}\r\n` +
						"END:VEVENT\r\n" +
						"END:VCALENDAR"
					)
				}

				o.test("COUNT values 1..1000 are parsed", function () {
					for (let i = 1; i <= 1000; ++i) {
						const countValue = i.toString()
						const parsedEvent = parseCalendarStringData(createICalStringWithCountValue(countValue), zone).contents[0]!.icsCalendarEvent
						o.check(parsedEvent.repeatRule?.endType).equals(EndType.Count)
						o.check(parsedEvent.repeatRule?.endValue).equals(countValue)
					}
				})

				o.test("Recovers from non-RFC-conformant COUNT values in repeat rules by dropping count", function () {
					for (const invalidCountValue of [
						// RFC 5545 https://www.rfc-editor.org/info/rfc5545/ specifies the format for COUNT values
						// as part of the "recur-rule-part" production rule:
						//
						// 		recur-rule-part = ... / ( "COUNT" "=" 1*DIGIT ) / ...
						//
						// See grammar definition on page 39 of RFC, written in Augmented Backus-Naur form (ABNF)
						"3.0", // Fractional values
						".1",
						"NaN",
						"Infinity",
						"-Infinity",
						"1e1", // Exponential form
						"0x1", // Hexadecimal
						"0X1",
						"0o1", // Octal
						"0O1",
						"0b1", // Binary
						"0B1",
						"aa", // Non-numeric
						"1a", // Non-numeric suffix
						"-100",
						"0",
						(Number.MAX_SAFE_INTEGER + 1).toString(),
					]) {
						const parsedEvent = parseCalendarStringData(createICalStringWithCountValue(invalidCountValue), zone).contents[0]!.icsCalendarEvent
						o.check(parsedEvent.repeatRule?.endType).equals(EndType.Never)(invalidCountValue)
						o.check(parsedEvent.repeatRule?.endValue).equals(null)(invalidCountValue)
					}
				})
			})
		})

		o("recurrence id on event without UID will be deleted", async function () {
			const parsedEvent = parseCalendarStringData(
				[
					"BEGIN:VCALENDAR",
					"PRODID:-//Tutao GmbH//Tutanota 3.115.0//EN",
					"VERSION:2.0",
					"CALSCALE:GREGORIAN",
					"METHOD:PUBLISH",
					"BEGIN:VEVENT",
					"DTSTART:20230704T150000Z",
					"DTEND:20230704T153000Z",
					"DTSTAMP:20230712T142825Z",
					"SEQUENCE:1",
					"SUMMARY:s",
					"RECURRENCE-ID:20230704T170000",
					"END:VEVENT",
					"END:VCALENDAR",
				].join("\r\n"),
				zone,
			).contents[0]

			const icsCalendarEvent = expectedParsedCalendarData.contents[0].icsCalendarEvent
			icsCalendarEvent.sequence = "1"
			icsCalendarEvent.startTime = new Date("2023-07-04T15:00:00.000Z")
			icsCalendarEvent.endTime = new Date("2023-07-04T15:30:00.000Z")

			o(parsedEvent.icsCalendarEvent.uid).notEquals(null)
			// assigning uid so we can test that the other fields are the same.
			parsedEvent.icsCalendarEvent.uid = "test@tuta.com"
			testParsedEventEquality(parsedEvent, expectedParsedCalendarData.contents[0])
		})

		o.spec("With attendee", function () {
			o("simple case", async function () {
				const parsedEvent = parseCalendarStringData(
					[
						"BEGIN:VCALENDAR",
						"PRODID:-//Tutao GmbH//Tutanota 3.57.6Yup//EN",
						"VERSION:2.0",
						"CALSCALE:GREGORIAN",
						"METHOD:PUBLISH",
						"BEGIN:VEVENT",
						`DTSTART;TZID="W. Europe Standard Time":20190813T050600`,
						`DTEND;TZID="W. Europe Standard Time":20190913T050600`,
						`DTSTAMP:20190813T140100Z`,
						`UID:test@tuta.com`,
						"SEQUENCE:0",
						"SUMMARY:s",
						"ORGANIZER:mailto:organizer@tuta.com",
						"ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:test@example.com",
						"END:VEVENT",
						"END:VCALENDAR",
					].join("\r\n"),
					zone,
				)
				expectedParsedCalendarData.contents[0].icsCalendarEvent.organizer = createEncryptedMailAddress({
					name: "",
					address: "organizer@tuta.com",
				})
				expectedParsedCalendarData.contents[0].icsCalendarEvent.attendees = [
					createCalendarEventAttendee({
						address: createEncryptedMailAddress({
							name: "",
							address: "test@example.com",
						}),
						status: CalendarAttendeeStatus.NEEDS_ACTION,
					}),
				]
				expectedParsedCalendarData.contents[0].icsCalendarEvent.startTimeZone = zone
				expectedParsedCalendarData.contents[0].icsCalendarEvent.endTimeZone = zone

				testParsedCalendarDataEquality(parsedEvent, expectedParsedCalendarData)
			})
			o("uppercase mailto", async function () {
				// GMX does this
				const parsedEvent = parseCalendarStringData(
					[
						"BEGIN:VCALENDAR",
						"PRODID:-//Tutao GmbH//Tutanota 3.57.6Yup//EN",
						"VERSION:2.0",
						"CALSCALE:GREGORIAN",
						"METHOD:PUBLISH",
						"BEGIN:VEVENT",
						`DTSTART;TZID="W. Europe Standard Time":20190813T050600`,
						`DTEND;TZID="W. Europe Standard Time":20190913T050600`,
						`DTSTAMP:20190813T140100Z`,
						`UID:test@tuta.com`,
						"SEQUENCE:0",
						"SUMMARY:s",
						"ORGANIZER:MAILTO:organizer@tuta.com",
						"ATTENDEE;PARTSTAT=NEEDS-ACTION:MAILTO:test@example.com",
						"END:VEVENT",
						"END:VCALENDAR",
					].join("\r\n"),
					zone,
				)
				expectedParsedCalendarData.contents[0].icsCalendarEvent.organizer = createEncryptedMailAddress({
					name: "",
					address: "organizer@tuta.com",
				})
				expectedParsedCalendarData.contents[0].icsCalendarEvent.attendees = [
					createCalendarEventAttendee({
						address: createEncryptedMailAddress({
							name: "",
							address: "test@example.com",
						}),
						status: CalendarAttendeeStatus.NEEDS_ACTION,
					}),
				]
				expectedParsedCalendarData.contents[0].icsCalendarEvent.startTimeZone = zone
				expectedParsedCalendarData.contents[0].icsCalendarEvent.endTimeZone = zone

				testParsedCalendarDataEquality(parsedEvent, expectedParsedCalendarData)
			})
			o("without PARTSTAT", async function () {
				// Outlook 16 does this
				// RFC says NEEDS-ACTION is default
				// https://tools.ietf.org/html/rfc5545#section-3.2.12
				const parsedEvent = parseCalendarStringData(
					[
						"BEGIN:VCALENDAR",
						"PRODID:-//Tutao GmbH//Tutanota 3.57.6Yup//EN",
						"VERSION:2.0",
						"CALSCALE:GREGORIAN",
						"METHOD:PUBLISH",
						"BEGIN:VEVENT",
						`DTSTART;TZID="W. Europe Standard Time":20190813T050600`,
						`DTEND;TZID="W. Europe Standard Time":20190913T050600`,
						`DTSTAMP:20190813T140100Z`,
						`UID:test@tuta.com`,
						"SEQUENCE:0",
						"SUMMARY:s",
						"ORGANIZER:MAILTO:organizer@tuta.com",
						"ATTENDEE:mailto:test@example.com",
						"END:VEVENT",
						"END:VCALENDAR",
					].join("\r\n"),
					zone,
				)
				expectedParsedCalendarData.contents[0].icsCalendarEvent.organizer = createEncryptedMailAddress({
					name: "",
					address: "organizer@tuta.com",
				})
				expectedParsedCalendarData.contents[0].icsCalendarEvent.attendees = [
					createCalendarEventAttendee({
						address: createEncryptedMailAddress({
							name: "",
							address: "test@example.com",
						}),
						status: CalendarAttendeeStatus.NEEDS_ACTION,
					}),
				]

				expectedParsedCalendarData.contents[0].icsCalendarEvent.startTimeZone = zone
				expectedParsedCalendarData.contents[0].icsCalendarEvent.endTimeZone = zone

				testParsedCalendarDataEquality(parsedEvent, expectedParsedCalendarData)
			})
		})

		o.spec("All day events", function () {
			o.beforeEach(function () {
				const icsCalendarEvent = expectedParsedCalendarData.contents[0].icsCalendarEvent
				icsCalendarEvent.summary = "Labor Day / May Day"
				icsCalendarEvent.startTime = getAllDayDateUTCFromZone(
					DateTime.fromObject(
						{
							year: 2020,
							month: 5,
							day: 1,
						},
						{ zone },
					).toJSDate(),
					zone,
				)
				icsCalendarEvent.endTime = getAllDayDateUTCFromZone(
					DateTime.fromObject(
						{
							year: 2020,
							month: 5,
							day: 2,
						},
						{ zone },
					).toJSDate(),
					zone,
				)
				icsCalendarEvent.uid = "5e528f277e20e1582468903@calendarlabs.com"
				icsCalendarEvent.description = "Some description"
				icsCalendarEvent.location = "Brazil"
			})
			o("simple event", async function () {
				testParsedEventEquality(
					parseCalendarStringData(
						[
							"BEGIN:VCALENDAR",
							"PRODID:-//Tutao GmbH//Tutanota 3.57.6Yup//EN",
							"VERSION:2.0",
							"CALSCALE:GREGORIAN",
							"METHOD:PUBLISH",
							"BEGIN:VEVENT",
							"SUMMARY:Labor Day / May Day",
							"DTSTART;VALUE=DATE:20200501",
							"DTEND;VALUE=DATE:20200502",
							"LOCATION:Brazil",
							"DESCRIPTION:Some description",
							"UID:5e528f277e20e1582468903@calendarlabs.com",
							"DTSTAMP:20200223T144143Z",
							"STATUS:CONFIRMED",
							"TRANSP:TRANSPARENT",
							"SEQUENCE:0",
							"END:VEVENT",
							"END:VCALENDAR",
						].join("\r\n"),
						zone,
					).contents[0],
					expectedParsedCalendarData.contents[0],
				)
			})
			o("with invalid DTEND is assumed to lasts a day", async function () {
				testParsedEventEquality(
					parseCalendarStringData(
						[
							"BEGIN:VCALENDAR",
							"PRODID:-//Tutao GmbH//Tutanota 3.57.6Yup//EN",
							"VERSION:2.0",
							"CALSCALE:GREGORIAN",
							"METHOD:PUBLISH",
							"BEGIN:VEVENT",
							"SUMMARY:Labor Day / May Day",
							"DTSTART;VALUE=DATE:20200501",
							"DTEND;VALUE=DATE:20200501",
							"LOCATION:Brazil",
							"DESCRIPTION:Some description",
							"UID:5e528f277e20e1582468903@calendarlabs.com",
							"DTSTAMP:20200223T144143Z",
							"STATUS:CONFIRMED",
							"TRANSP:TRANSPARENT",
							"SEQUENCE:0",
							"END:VEVENT",
							"END:VCALENDAR",
						].join("\r\n"),
						zone,
					).contents[0],
					expectedParsedCalendarData.contents[0],
				)
			})
		})

		o.spec("With alarms", function () {
			o("with relative non-standard alarm", async function () {
				expectedParsedCalendarData.contents[0].alarms = [
					{
						trigger: "15D",
						alarmIdentifier: "",
					},
				]
				expectedParsedCalendarData.contents[0].icsCalendarEvent.startTimeZone = zone
				expectedParsedCalendarData.contents[0].icsCalendarEvent.endTimeZone = zone

				testParsedCalendarDataEquality(
					parseCalendarStringData(
						[
							"BEGIN:VCALENDAR",
							"PRODID:-//Tutao GmbH//Tutanota 3.57.6//EN",
							"VERSION:2.0",
							"CALSCALE:GREGORIAN",
							"METHOD:PUBLISH",
							"BEGIN:VEVENT",
							`DTSTART;TZID="W. Europe Standard Time":20190813T050600`,
							`DTEND;TZID="W. Europe Standard Time":20190913T050600`,
							`DTSTAMP:20190813T140100Z`,
							`UID:test@tuta.com`,
							"SUMMARY:s",
							"BEGIN:VALARM",
							"ACTION:DISPLAY",
							"TRIGGER:-P15D",
							"END:VALARM",
							"END:VEVENT",
							"END:VCALENDAR",
						].join("\r\n"),
						zone,
					),
					expectedParsedCalendarData,
				)
			})
			o("with absolute alarm", async function () {
				expectedParsedCalendarData.contents[0].alarms = [
					{
						trigger: "66M",
						alarmIdentifier: "",
					},
				]
				expectedParsedCalendarData.contents[0].icsCalendarEvent.startTimeZone = zone
				expectedParsedCalendarData.contents[0].icsCalendarEvent.endTimeZone = zone

				testParsedCalendarDataEquality(
					parseCalendarStringData(
						[
							"BEGIN:VCALENDAR",
							"PRODID:-//Tutao GmbH//Tutanota 3.57.6//EN",
							"VERSION:2.0",
							"CALSCALE:GREGORIAN",
							"METHOD:PUBLISH",
							"BEGIN:VEVENT",
							`DTSTART;TZID="W. Europe Standard Time":20190813T050600`,
							`DTEND;TZID="W. Europe Standard Time":20190913T050600`,
							`DTSTAMP:20190813T140100Z`,
							`UID:test@tuta.com`,
							"SUMMARY:s",
							"BEGIN:VALARM",
							"ACTION:DISPLAY",
							// 20190813T050600 Europe/Berlin is 20190813T030600 in UTC
							// 1H and 6M before
							"TRIGGER;VALUE=DATE-TIME:20190813T020000Z",
							"END:VALARM",
							"END:VEVENT",
							"END:VCALENDAR",
						].join("\r\n"),
						zone,
					),
					expectedParsedCalendarData,
				)
			})
			o("with alarm in the future", async function () {
				testParsedCalendarDataEquality(
					parseCalendarStringData(
						[
							"BEGIN:VCALENDAR",
							"PRODID:-//Tutao GmbH//Tutanota 3.57.6//EN",
							"VERSION:2.0",
							"CALSCALE:GREGORIAN",
							"METHOD:PUBLISH",
							"BEGIN:VEVENT",
							`DTSTART;TZID="W. Europe Standard Time":20190813T050600`,
							`DTEND;TZID="W. Europe Standard Time":20190913T050600`,
							`DTSTAMP:20190813T140100Z`,
							`UID:test@tuta.com`,
							"SUMMARY:Word \\\\ \\; \\n",
							"BEGIN:VALARM",
							"ACTION:DISPLAY",
							"TRIGGER:P1D",
							"END:VALARM",
							"END:VEVENT",
							"END:VCALENDAR",
						].join("\r\n"),
						zone,
					),
					{
						method: "PUBLISH",
						contents: [
							{
								icsCalendarEvent: {
									recurrenceId: null,
									description: "",
									sequence: "0",
									location: "",
									organizer: null,
									attendees: [],
									summary: "Word \\ ; \n",
									startTime: DateTime.fromObject(
										{
											year: 2019,
											month: 8,
											day: 13,
											hour: 5,
											minute: 6,
										},
										{ zone },
									).toJSDate(),
									endTime: DateTime.fromObject(
										{
											year: 2019,
											month: 9,
											day: 13,
											hour: 5,
											minute: 6,
										},
										{ zone },
									).toJSDate(),
									uid: "test@tuta.com",
									repeatRule: null,
									startTimeZone: zone,
									endTimeZone: zone,
								},
								alarms: [
									{
										alarmIdentifier: "",
										trigger: "-1D",
									},
								],
							},
						],
						parseEventErrors: [],
					},
				)
			})
		})

		o.spec("Interaction with export operations", function () {
			o("ics-import and re-export descriptions exported from outlook", async function () {
				const text = `BEGIN:VCALENDAR
VERSION:2.0
CALSCALE:GREGORIAN
METHOD:REPLY
BEGIN:VEVENT
DTSTART:20221026T210000Z
DTEND:20221026T220000Z
DTSTAMP:20221018T202558Z
UID:040000008200E00074C5B7101A82E00800000000B073543805E3D801000000000000000010000000EA368AA63E095848BAEEE25C239F56C6
SEQUENCE:0
SUMMARY:App Feedback Session
DESCRIPTION:\\n________________________________________________________________________________\\nMicrosoft Teams meeting\\nJoin on your computer\\, mobile app or room device\\nUnited States\\, Minneapolis\\nPhone Conference ID: 000 000 000
LOCATION:Microsoft Teams Meeting
ORGANIZER;EMAIL=Mary.Doe@example.com:mailto:Mary.Doe@example.com
ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=TRUE;CN="Dack";EMAIL=dack@example.com:mailto:dack@example.com
END:VEVENT
END:VCALENDAR`

				const parsed = parseCalendarStringData(text, zone)
				const calendarEvent = makeCalendarEventFromIcsCalendarEvent(parsed.contents[0].icsCalendarEvent)
				const serialized = [
					"BEGIN:VCALENDAR",
					`VERSION:2.0`,
					`CALSCALE:GREGORIAN`,
					`METHOD:REPLY`,
					...serializeEvent(calendarEvent, [], new Date(), zone),
					"END:VCALENDAR",
				].join("\n")
				const parsedAgain = parseCalendarStringData(serialized, zone)
				o(parsedAgain.contents[0].icsCalendarEvent.description).equals(
					"\n________________________________________________________________________________\nMicrosoft Teams meeting\nJoin on your computer, mobile app or room device\nUnited States, Minneapolis\nPhone Conference ID: 000 000 000",
				)
			})
			o("roundtrip export -> ics-import", async function () {
				const alarmOne = createTestEntity(UserAlarmInfoTypeRef, {
					alarmInfo: createTestEntity(AlarmInfoTypeRef, {
						trigger: "1D",
					}),
				})
				const alarmTwo = createTestEntity(UserAlarmInfoTypeRef, {
					alarmInfo: createTestEntity(AlarmInfoTypeRef, {
						trigger: "30M",
					}),
				})
				const events: Array<{
					event: CalendarEvent
					alarms: Array<UserAlarmInfo>
				}> = [
					{
						event: createTestEntity(CalendarEventTypeRef, {
							attendees: [],
							organizer: null,
							repeatRule: null,
							recurrenceId: null,
							location: "",
							alarmInfos: [],
							invitedConfidentially: null,
							_id: ["123", "456"],
							summary: "Word \\ ; \n simple",
							pendingInvitation: null,
							sender: null,
							startTime: DateTime.fromObject(
								{
									year: 2019,
									month: 1,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							endTime: DateTime.fromObject(
								{
									year: 2019,
									month: 9,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							description: "Descr \\ ; \n",
							uid: "test@tuta.com",
							hashedUid: null,
							sequence: "1",
							startTimeZone: null,
							endTimeZone: null,
						}),
						alarms: [],
					},
					{
						event: createTestEntity(CalendarEventTypeRef, {
							attendees: [],
							organizer: null,
							repeatRule: null,
							recurrenceId: null,
							location: "",
							alarmInfos: [],
							invitedConfidentially: null,
							description: "",
							_id: ["123", "456"],
							_ownerGroup: "ownerId",
							summary: "Word \\ ; \n alarms",
							pendingInvitation: null,
							sender: null,
							startTime: DateTime.fromObject(
								{
									year: 2019,
									month: 8,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							endTime: DateTime.fromObject(
								{
									year: 2019,
									month: 9,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							sequence: "2",
							uid: "test@tuta.com",
							hashedUid: null,
							startTimeZone: null,
							endTimeZone: null,
						}),
						alarms: [alarmOne, alarmTwo],
					},
					{
						event: createTestEntity(CalendarEventTypeRef, {
							attendees: [],
							organizer: null,
							recurrenceId: null,
							location: "",
							alarmInfos: [],
							invitedConfidentially: null,
							description: "",
							sequence: "0",
							_id: ["123", "456"],
							_ownerGroup: "ownerId",
							summary: "Word \\ ; \n",
							pendingInvitation: null,
							sender: null,
							startTime: DateTime.fromObject(
								{
									year: 2019,
									month: 8,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							endTime: DateTime.fromObject(
								{
									year: 2019,
									month: 9,
									day: 13,
									hour: 5,
									minute: 6,
								},
								{ zone },
							).toJSDate(),
							uid: "test@tuta.com",
							hashedUid: null,
							repeatRule: createRepeatRule({
								endType: EndType.UntilDate,
								interval: "3",
								frequency: RepeatPeriod.MONTHLY,
								endValue: String(
									DateTime.fromObject(
										{
											year: 2019,
											month: 9,
											day: 20,
										},
										{ zone },
									).toMillis(),
								),
								timeZone: zone,
								excludedDates: [],
								advancedRules: [],
							}),
							startTimeZone: zone,
							endTimeZone: zone,
						}),
						alarms: [],
					},
					{
						event: createTestEntity(CalendarEventTypeRef, {
							attendees: [],
							organizer: null,
							recurrenceId: null,
							location: "",
							alarmInfos: [],
							invitedConfidentially: null,
							sequence: "0",
							description: "",
							_id: ["123", "456"],
							_ownerGroup: "ownerId",
							summary: "Word \\ ; \n",
							pendingInvitation: null,
							sender: null,
							startTime: getAllDayDateUTC(
								DateTime.fromObject({
									year: 2019,
									month: 8,
									day: 13,
								}).toJSDate(),
							),
							endTime: getAllDayDateUTC(
								DateTime.fromObject({
									year: 2019,
									month: 8,
									day: 15,
								}).toJSDate(),
							),
							uid: "b64lookingValue==",
							hashedUid: null,
							repeatRule: createRepeatRule({
								endType: EndType.UntilDate,
								interval: "3",
								frequency: RepeatPeriod.MONTHLY,
								// Beginning of 20th will be displayed to the user as 19th
								endValue: String(
									getAllDayDateUTC(
										DateTime.fromObject(
											{
												year: 2019,
												month: 9,
												day: 20,
											},
											{ zone },
										).toJSDate(),
									).getTime(),
								),
								advancedRules: [],
								timeZone: "",
								excludedDates: [],
							}),
							startTimeZone: null,
							endTimeZone: null,
						}),
						alarms: [],
					},
				]
				const versionNumber = "3.57.6"
				const serializedEvents = serializeCalendar(versionNumber, events, now, zone)

				const actualImportedEvents = parseCalendarStringData(serializedEvents, zone)
				const expectedImportedEvents: Array<ParsedEventAlarmTuple> = events.map(({ event, alarms }) => {
					return {
						icsCalendarEvent: {
							summary: event.summary,
							description: event.description,
							startTime: event.startTime,
							endTime: event.endTime,
							location: event.location,
							uid: event.uid!,
							sequence: event.sequence,
							recurrenceId: event.recurrenceId,
							repeatRule: event.repeatRule,
							attendees: event.attendees,
							organizer: event.organizer,
							startTimeZone: event.startTimeZone,
							endTimeZone: event.endTimeZone,
						},
						alarms: alarms.map((a) => ({
							trigger: a.alarmInfo.trigger,
							alarmIdentifier: a.alarmInfo.alarmIdentifier,
						})),
					}
				})

				o(actualImportedEvents.method).equals("PUBLISH")("wrong method")
				for (const i in expectedImportedEvents) {
					testParsedEventEquality(actualImportedEvents.contents[i], expectedImportedEvents[i], `event ${i}`)
				}
			})
			o("roundtrip ics-import -> export", async function () {
				const text = `BEGIN:VCALENDAR
PRODID:-//Tutao GmbH//Tutanota 3.57.6//EN
VERSION:2.0
CALSCALE:GREGORIAN
METHOD:PUBLISH
BEGIN:VEVENT
DTSTART:20190813T030600Z
DTEND:20190913T030600Z
DTSTAMP:20190813T140100Z
UID:test@tuta.com
SEQUENCE:1
SUMMARY:Word \\\\ \\; \\n simple
DESCRIPTION:Descr \\\\ \\; \\n
END:VEVENT
BEGIN:VEVENT
DTSTART:20190813T030600Z
DTEND:20190913T030600Z
DTSTAMP:20190813T140100Z
UID:123456@tuta.com
SEQUENCE:0
SUMMARY:Word \\\\ \\; \\n alarms
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:This is an event reminder
TRIGGER:-P1D
END:VALARM
BEGIN:VALARM
ACTION:DISPLAY
DESCRIPTION:This is an event reminder
TRIGGER:-PT30M
END:VALARM
END:VEVENT
BEGIN:VEVENT
DTSTART;TZID=Europe/Berlin:20190813T050600
DTEND;TZID=Europe/Berlin:20190913T050600
DTSTAMP:20190813T140100Z
UID:123456@tuta.com
SEQUENCE:2
SUMMARY:Word \\\\ \\; \\n repeating
RRULE:FREQ=MONTHLY;INTERVAL=3;UNTIL=20190919T215959Z
END:VEVENT
BEGIN:VEVENT
DTSTART;VALUE=DATE:20190813
DTEND;VALUE=DATE:20190815
DTSTAMP:20190813T140100Z
UID:b64lookingValue==
SEQUENCE:0
SUMMARY:Word \\\\ \\; \\n
RRULE:FREQ=MONTHLY;INTERVAL=3;UNTIL=20190919
END:VEVENT
END:VCALENDAR`
					.split("\n")
					.join("\r\n")
				const zone = "Europe/Berlin"
				const versionNumber = "3.57.6"
				const parsed = parseCalendarStringData(text, zone)
				const serialized = serializeCalendar(
					versionNumber,
					parsed.contents.map(({ icsCalendarEvent, alarms }) => {
						const calendarEvent = makeCalendarEventFromIcsCalendarEvent(icsCalendarEvent)
						return {
							event: Object.assign({}, calendarEvent, {
								_id: ["123", "456"],
							}),
							alarms: alarms.map((alarmInfo) =>
								createTestEntity(UserAlarmInfoTypeRef, {
									alarmInfo: alarmInfo as AlarmInfo,
								}),
							),
						}
					}),
					now,
					zone,
				)
				o(serialized).equals(text)
			})
		})
	})

	o.spec("Handles TZID property parameter", () => {
		o("event with TZID=UTC and Z suffix does not cause error", async function () {
			const result = parseCalendarStringData(
				[
					"BEGIN:VCALENDAR",
					"PRODID:-//Tutao GmbH//Tutanota 3.57.6Yup//EN",
					"VERSION:2.0",
					"CALSCALE:GREGORIAN",
					"METHOD:PUBLISH",
					"BEGIN:VEVENT",
					`DTSTART;TZID=UTC:20190813T050600Z`,
					`DTEND;TZID=UTC:20190913T050600Z`,
					`DTSTAMP:20190813T140100Z`,
					`UID:test@tuta.com`,
					"SEQUENCE:0",
					"SUMMARY:VERY UTC",
					"END:VEVENT",
					"END:VCALENDAR",
				].join("\r\n"),
				zone,
			)
			// this is failing because the value is being sorted out as an error/failure but it shouldnt be.
			o(result.contents[0].icsCalendarEvent.startTime.toISOString()).equals("2019-08-13T05:06:00.000Z")
			o(result.contents[0].icsCalendarEvent.endTime.toISOString()).equals("2019-09-13T05:06:00.000Z")

			o(result.contents[0].icsCalendarEvent.startTimeZone).equals("UTC")
			o(result.contents[0].icsCalendarEvent.endTimeZone).equals("UTC")
		})

		o.test("Handles valid time zones", () => {
			for (const [tzIdValue, expectedTimeZone] of [
				// Valid IANA time zones and/or alias (so-called "Links" in the tzdb)
				["Europe/Berlin", "Europe/Berlin"],
				["Europe/Stockholm", "Europe/Stockholm"],
				["America/Buenos_Aires", "America/Buenos_Aires"],
				["America/Argentina/Buenos_Aires", "America/Buenos_Aires"],

				// Windows time zones
				["Argentina Standard Time", "America/Buenos_Aires"],
				["Central Europe Standard Time", "Europe/Budapest"],
				["GMT Standard Time", "Europe/London"],

				// Windows UTC[+-]<offset> time zones.
				//
				//    Beware, 'Etc/GMT+<offset>' flip the sign of the GMT-offset because they were standardized
				//    in an old POSIX standard; i.e. Etc/GMT+1 != UTC+1 && Etc/GMT+1 == UTC-1!
				["UTC+1", "Etc/GMT-1"],
				["UTC-1", "Etc/GMT+1"],
				["UTC-02", "Etc/GMT+2"],

				// UTC offset that can come from outlook
				["UTC-02", "Etc/GMT+2"],
				["UTC-08", "Etc/GMT+8"],
				["UTC-09", "Etc/GMT+9"],
				["UTC-11", "Etc/GMT+11"],
				["UTC+12", "Etc/GMT-12"],
				["UTC+13", "Etc/GMT-13"],

				// Irregular ETC/UTC timezones that we don't let users select but are technically correct.
				["UTC+13", "Etc/GMT-13"],
				["GMT+13", "Etc/GMT-13"],
				["UTC-11", "Etc/GMT+11"],
				["GMT-11", "Etc/GMT+11"],

				// Handles irregular hour/minute offsets.  Intl API cannot handle minute offsets so those are always 00 in these tests.
				["UTC+0200", "Etc/GMT-2"],
				["GMT-0900", "Etc/GMT+9"],
				["GMT+400", "Etc/GMT-4"],
				["UTC-1100", "Etc/GMT+11"],
				["GMT+0000", "UTC"],
				["UTC+0000", "UTC"],
				["UTC-0000", "UTC"],
				["GMT+00", "UTC"],
				["GMT+000", "UTC"],
				["GMT-000", "UTC"],

				["GMT-1200", "Etc/GMT+12"], // min offset
				["GMT+1400", "Etc/GMT-14"], // max offset

				// handles irregular casing for robustness
				["gMt", "UTC"],
				["GmT", "UTC"],
				["uTc", "UTC"],
			]) {
				const calendar =
					"BEGIN:VCALENDAR\n" +
					"VERSION:2.0\n" +
					"BEGIN:VEVENT\n" +
					"UID:test-123\n" +
					`DTSTART;TZID=${tzIdValue}:20260101T120000\n` +
					"DTEND:20260101T123000\n" +
					"SUMMARY:Test TZID\n" +
					"END:VEVENT\n" +
					"END:VCALENDAR"
				const result = parseCalendarStringData(calendar, zone)
				const calendarEvent: IcsCalendarEvent | undefined = result.contents[0]?.icsCalendarEvent
				o(calendarEvent?.startTimeZone).equals(expectedTimeZone)(result.parseEventErrors.toString())
			}
		})
		o.test("use the user's time zone as a fallback when TZID is invalid", () => {
			for (const tzIdValue of [
				"Bogus/Time_Zone",
				"ICP",
				"GMOS",
				"UTC+40",
				"GMT+40",
				"UTC-40",
				"GMT-40",
				"GMT+4000",
				"GMT+00000",
				"GMT-00000",
				"GMT-1300", // below min offset
				"GMT+1500", // above max offset
			]) {
				const calendar =
					"BEGIN:VCALENDAR\n" +
					"VERSION:2.0\n" +
					"BEGIN:VEVENT\n" +
					"UID:test-123\n" +
					`DTSTART;TZID=${tzIdValue}:20260101T120000\n` +
					"DTEND:20260101T123000\n" +
					"SUMMARY:Test TZID\n" +
					"END:VEVENT\n" +
					"END:VCALENDAR"

				const usersTimeZone = "Europe/Berlin" // Must be a real zone that Luxon understands
				const parseResult = parseCalendarStringData(calendar, usersTimeZone)
				o.check(parseResult.contents.length).equals(1)
				o.check(parseResult.contents[0].icsCalendarEvent.startTimeZone).equals(usersTimeZone)
			}
		})
		o.test("Produces error when given a TZID that is not UTC and has a Z-Suffix", function () {
			const invalidDtStartTzidWithDate = "Europe/Berlin:20260101T120000Z"
			const calendarInvalidDtStart =
				"BEGIN:VCALENDAR\n" +
				"VERSION:2.0\n" +
				"BEGIN:VEVENT\n" +
				"UID:test-123\n" +
				`DTSTART;TZID=${invalidDtStartTzidWithDate}` +
				"DTEND:20260101T123000\n" +
				"SUMMARY:Test TZID\n" +
				"END:VEVENT\n" +
				"END:VCALENDAR"

			const parsedDtStartResult = parseCalendarStringData(calendarInvalidDtStart, zone)
			o(parsedDtStartResult.contents.length).equals(0)(`Parsing ${invalidDtStartTzidWithDate} succeeded, but should have failed.`)
			o(parsedDtStartResult.parseEventErrors.length).equals(1)(`ParserError not produced for ${invalidDtStartTzidWithDate}.`)

			const invalidDtEndTzidWithDate = "Europe/Berlin:20260101T123000Z"
			const calendarInvalidDtEnd =
				"BEGIN:VCALENDAR\n" +
				"VERSION:2.0\n" +
				"BEGIN:VEVENT\n" +
				"UID:test-123\n" +
				"DTSTART:20260101T120000\n" +
				`DTEND;TZID=${invalidDtEndTzidWithDate}` +
				"SUMMARY:Test TZID\n" +
				"END:VEVENT\n" +
				"END:VCALENDAR"

			const parsedDtEndResult = parseCalendarStringData(calendarInvalidDtEnd, zone)
			o(parsedDtEndResult.contents.length).equals(0)(`Parsing ${invalidDtEndTzidWithDate} succeeded, but should have failed.`)
			o(parsedDtEndResult.parseEventErrors.length).equals(1)(`ParserError not produced for ${invalidDtEndTzidWithDate}.`)
		})
	})

	o.spec("handles VALARM TRIGGER property", function () {
		const createCalendarWithTrigger = (triggerValue: string) =>
			"BEGIN:VCALENDAR\r\n" +
			"PRODID:-//Tutao GmbH//Tutanota 360.260922.0//EN\r\n" +
			"VERSION:2.0\r\n" +
			"CALSCALE:GREGORIAN\r\n" +
			"METHOD:PUBLISH\r\n" +
			"BEGIN:VEVENT\r\n" +
			"DTSTART:20260929T083000Z\r\n" +
			"DTEND:20260929T090000Z\r\n" +
			"DTSTAMP:20260929T082951Z\r\n" +
			"UID:uid\r\n" +
			"SEQUENCE:0\r\n" +
			"SUMMARY:test alarm triggers\r\n" +
			"BEGIN:VALARM\r\n" +
			"ACTION:DISPLAY\r\n" +
			"DESCRIPTION:This is an event reminder\r\n" +
			`TRIGGER:${triggerValue}\r\n` +
			"END:VALARM\r\n" +
			"END:VEVENT\r\n" +
			"END:VCALENDAR"

		o.test("alarm triggers with offsets specified by negative durations convert to positive database values", function () {
			// Database values have the reversed sign because we previously only accepted alarm triggers for before the start of the event
			for (const [triggerLine, expectedDatabaseTrigger] of [
				["-PT5H30M", "330M"],
				["-PT5H0M", "5H"],
				["-P1DT5H0M", "29H"],

				["-PT1M", "1M"],
				["-PT2H1M", "121M"],
				["-P3DT2H1M", "4441M"],
				["-P4W3DT2H1M", "44761M"],
				["-PT1H", "1H"],
				["-P2DT1H", "49H"],
				["-P3W2DT1H", "553H"],
				["-P1D", "1D"],
				["-P2W1D", "15D"],
				["-P1W", "1W"],
			]) {
				const calendar = createCalendarWithTrigger(triggerLine)
				const parseResult = parseCalendarStringData(calendar, zone)
				const alarms = parseResult.contents[0].alarms
				o.check(alarms.length).equals(1)
				o.check(alarms[0].trigger).equals(expectedDatabaseTrigger)
			}
		})
		o.test("alarm triggers with offsets specified by positive durations convert to negative database values", function () {
			// Database values have the reversed sign because we previously only accepted alarm triggers for before the start of the event
			for (const [triggerLine, expectedDatabaseTrigger] of [
				["PT5H30M", "-330M"],
				["PT5H0M", "-5H"],
				["P1DT5H0M", "-29H"],

				["PT1M", "-1M"],
				["PT2H1M", "-121M"],
				["P3DT2H1M", "-4441M"],
				["P4W3DT2H1M", "-44761M"],
				["PT1H", "-1H"],
				["P2DT1H", "-49H"],
				["P3W2DT1H", "-553H"],
				["P1D", "-1D"],
				["P2W1D", "-15D"],
				["P1W", "-1W"],
			]) {
				const calendar = createCalendarWithTrigger(triggerLine)
				const parseResult = parseCalendarStringData(calendar, zone)
				const alarms = parseResult.contents[0].alarms
				o.check(alarms.length).equals(1)
				o.check(alarms[0].trigger).equals(expectedDatabaseTrigger)
			}
		})
		o.test("alarm triggers with offsets specified with zero-durations are converted to the database value '0M'", function () {
			for (const [triggerLine, expectedDatabaseTrigger] of [
				["P0D", "0M"],
				["PT0H", "0M"],
				["PT0M", "0M"],
				["PT0S", "0M"],
				["P0DT0M", "0M"],
				["-P0D", "0M"],
				["-PT0H", "0M"],
				["-PT0M", "0M"],
				["-PT0S", "0M"],
				["-P0DT0M", "0M"],
			]) {
				const calendar = createCalendarWithTrigger(triggerLine)
				const parseResult = parseCalendarStringData(calendar, zone)
				const alarms = parseResult.contents[0].alarms
				o.check(alarms.length).equals(1)
				o.check(alarms[0].trigger).equals(expectedDatabaseTrigger)
			}
		})
		o.test("seconds are dropped from alarm trigger value when converting to database value", function () {
			// NOTE: We may want to change this behviour in the future
			for (const [triggerLine, expectedDatabaseTrigger] of [
				["-PT5H30M20S", "330M"],
				["PT5H30M20S", "-330M"],
			]) {
				const calendar = createCalendarWithTrigger(triggerLine)
				const parseResult = parseCalendarStringData(calendar, zone)
				const alarms = parseResult.contents[0].alarms
				o.check(alarms.length).equals(1)
				o.check(alarms[0].trigger).equals(expectedDatabaseTrigger)
			}
		})
	})
})

function testParsedCalendarDataEquality(actual: ParsedCalendarData, expected: ParsedCalendarData, message?: string): void {
	o.check(actual).deepEquals(expected)(message ?? "")
}

function testParsedEventEquality(actual: ParsedEventAlarmTuple, expected: ParsedEventAlarmTuple, message?: string): void {
	o.check(actual).deepEquals(expected)(message ?? "")
}
