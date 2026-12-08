import o from "@tutao/otest"
import { YearMonth } from "../../../src/applications/common/calendar/YearMonth"
import { ProgrammingError } from "../../../src/platform-kit/app-env"

o.spec("YearMonth", function () {
	o.spec("toLocalJSDateAtStartOfDay", function () {
		o.test("Works for years 2025-2035", function () {
			for (let year = 2025; year <= 3035; ++year) {
				for (let month = 1; month <= 12; ++month) {
					const yearMonth = YearMonth.tryCreate(year, month)
					for (let day = 1; day <= 31; ++day) {
						const expectedJSDate = new Date(year, month, day, 0, 0, 0, 0)
						if (expectedJSDate.getMonth() + 1 !== month) {
							continue
						}
						o.check(yearMonth.toLocalJSDateAtStartOfDay(day).getTime()).equals(expectedJSDate.getTime())
					}
				}
			}
		})
		o.test("Throws when passed invalid dayOfMonth that is out of range", function () {
			for (const [year, month, invalidDayOfMonth] of [
				[2026, 1, 32],
				[2026, 1, 0],
				[2026, 2, 29],
				[2028, 2, 30],
				[2026, 1, -9999],
				[2026, 1, 9999],
			]) {
				o.check(() => {
					YearMonth.tryCreate(year, month).toLocalJSDateAtStartOfDay(invalidDayOfMonth)
				}).throws(ProgrammingError)
			}
		})
	})
	o.spec("fromLocalJSDate", function () {
		o.test("Works for years 2025-2035", function () {
			for (let year = 2025; year <= 3035; ++year) {
				for (let month = 1; month <= 12; ++month) {
					for (let day = 1; day <= 31; ++day) {
						const jsDate = new Date(year, month, day, 0, 0, 0, 0)
						if (jsDate.getMonth() + 1 !== month) {
							continue
						}
						const yearMonth = YearMonth.fromLocalJSDate(jsDate)
						o.check(yearMonth.year).equals(year)
						o.check(yearMonth.month).equals(month)
					}
				}
			}
		})
	})
	o.spec("fromUTCJSDate", function () {
		o.test("Works for years 2025-2035", function () {
			for (let year = 2025; year <= 3035; ++year) {
				for (let month = 1; month <= 12; ++month) {
					for (let day = 1; day <= 31; ++day) {
						const jsDate = new Date(Date.UTC(year, month, day, 0, 0, 0, 0))
						if (jsDate.getUTCMonth() + 1 !== month) {
							continue
						}
						const yearMonth = YearMonth.fromUTCJSDate(jsDate)
						o.check(yearMonth.year).equals(year)
						o.check(yearMonth.month).equals(month)
					}
				}
			}
		})
	})
	o.spec("encodeAsNumber", function () {
		o.test("Works for 2026", function () {
			const year = 2026
			for (const [month, expectedNumber] of [
				[1, 202601],
				[2, 202602],
				[3, 202603],
				[4, 202604],
				[5, 202605],
				[6, 202606],
				[7, 202607],
				[8, 202608],
				[9, 202609],
				[10, 202610],
				[11, 202611],
				[12, 202612],
			]) {
				o.check(YearMonth.tryCreate(year, month).encodeAsNumber()).equals(expectedNumber)
			}
		})
		o.test("Works for year with less than 4 digits", function () {
			o.check(YearMonth.tryCreate(99, 1).encodeAsNumber()).equals(9901)
			o.check(YearMonth.tryCreate(99, 12).encodeAsNumber()).equals(9912)
		})
		o.test("Works for year 0", function () {
			o.check(YearMonth.tryCreate(0, 1).encodeAsNumber()).equals(1)
			o.check(YearMonth.tryCreate(0, 12).encodeAsNumber()).equals(12)
		})
		o.test("Works for negative years", function () {
			o.check(YearMonth.tryCreate(-99, 1).encodeAsNumber()).equals(-9901)
			o.check(YearMonth.tryCreate(-99, 12).encodeAsNumber()).equals(-9912)
			o.check(YearMonth.tryCreate(-3333, 1).encodeAsNumber()).equals(-333301)
			o.check(YearMonth.tryCreate(-3333, 12).encodeAsNumber()).equals(-333312)
		})
	})
	o.spec("decodeAsNumber", function () {
		o.test("Works for 2026", function () {
			const expectedYear = 2026
			for (const [expectedMonth, num] of [
				[1, 202601],
				[2, 202602],
				[3, 202603],
				[4, 202604],
				[5, 202605],
				[6, 202606],
				[7, 202607],
				[8, 202608],
				[9, 202609],
				[10, 202610],
				[11, 202611],
				[12, 202612],
			]) {
				const yearMonth = YearMonth.decodeFromNumber(num)
				o.check(yearMonth.year).equals(expectedYear)
				o.check(yearMonth.month).equals(expectedMonth)
			}
		})
		o.test("Works for year with less than 4 digits", function () {
			let yearMonth = YearMonth.decodeFromNumber(9901)
			o.check(yearMonth.year).equals(99)
			o.check(yearMonth.month).equals(1)

			yearMonth = YearMonth.decodeFromNumber(9912)
			o.check(yearMonth.year).equals(99)
			o.check(yearMonth.month).equals(12)
		})
		o.test("Works for year 0", function () {
			let yearMonth = YearMonth.decodeFromNumber(9901)
			o.check(yearMonth.year).equals(99)
			o.check(yearMonth.month).equals(1)

			yearMonth = YearMonth.decodeFromNumber(9912)
			o.check(yearMonth.year).equals(99)
			o.check(yearMonth.month).equals(12)
		})
		o.test("Works for negative years", function () {
			let yearMonth = YearMonth.decodeFromNumber(-9901)
			o.check(yearMonth.year).equals(-99)
			o.check(yearMonth.month).equals(1)

			yearMonth = YearMonth.decodeFromNumber(-9912)
			o.check(yearMonth.year).equals(-99)
			o.check(yearMonth.month).equals(12)

			yearMonth = YearMonth.decodeFromNumber(-333301)
			o.check(yearMonth.year).equals(-3333)
			o.check(yearMonth.month).equals(1)

			yearMonth = YearMonth.decodeFromNumber(-333312)
			o.check(yearMonth.year).equals(-3333)
			o.check(yearMonth.month).equals(12)
		})
	})
	o.spec("isLessThanOrEqual", function () {
		o.test("Test against JS-Date, for years 2027, 2028, 0, -3333", function () {
			const years = [2027, 2028, 0, -3333]
			for (const year1 of years) {
				for (let month1 = 1; month1 <= 12; ++month1) {
					const yearMonth1 = YearMonth.tryCreate(year1, month1)
					const jsDate1 = new Date(0)
					jsDate1.setFullYear(year1, month1 - 1, 1)
					for (const year2 of years) {
						for (let month2 = 1; month2 <= 12; ++month2) {
							const yearMonth2 = YearMonth.tryCreate(year2, month2)
							const jsDate2 = new Date(0)
							jsDate2.setFullYear(year2, month2 - 1, 1)
							o.check(yearMonth1.isLessThanOrEqual(yearMonth2)).equals(jsDate1 <= jsDate2)
						}
					}
				}
			}
		})
	})
	o.spec("isEqual", function () {
		o.test("Returns true when equal", function () {
			for (const [year, month] of [
				[2026, 1],
				[2026, 12],
				[0, 1],
				[0, 12],
				[-99, 1],
				[-99, 12],
				[-3333, 1],
				[-3333, 12],
			]) {
				o.check(YearMonth.tryCreate(year, month).isEqual(YearMonth.tryCreate(year, month))).equals(true)
			}
		})
		o.test("Returns false when months are no equal", function () {
			o.check(YearMonth.tryCreate(2026, 1).isEqual(YearMonth.tryCreate(2026, 2))).equals(false)
		})
		o.test("Returns false when years are no equal", function () {
			o.check(YearMonth.tryCreate(2026, 1).isEqual(YearMonth.tryCreate(2027, 1))).equals(false)
			o.check(YearMonth.tryCreate(2026, 1).isEqual(YearMonth.tryCreate(-2026, 1))).equals(false)
		})
		o.test("Returns false when year and month are not equal", function () {
			o.check(YearMonth.tryCreate(2026, 1).isEqual(YearMonth.tryCreate(2027, 2))).equals(false)
		})
	})
	o.spec("getNumDaysInMonth", function () {
		o.test("Works for 2027 (a non-leap year)", function () {
			o(YearMonth.tryCreate(2027, 1).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2027, 2).getNumDaysInMonth()).equals(28)
			o(YearMonth.tryCreate(2027, 3).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2027, 4).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2027, 5).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2027, 6).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2027, 7).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2027, 8).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2027, 9).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2027, 10).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2027, 11).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2027, 12).getNumDaysInMonth()).equals(31)
		})
		o.test("Works for 2028 (a leap year)", function () {
			o(YearMonth.tryCreate(2028, 1).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2028, 2).getNumDaysInMonth()).equals(29)
			o(YearMonth.tryCreate(2028, 3).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2028, 4).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2028, 5).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2028, 6).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2028, 7).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2028, 8).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2028, 9).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2028, 10).getNumDaysInMonth()).equals(31)
			o(YearMonth.tryCreate(2028, 11).getNumDaysInMonth()).equals(30)
			o(YearMonth.tryCreate(2028, 12).getNumDaysInMonth()).equals(31)
		})
		o.test("Matches JS-Date's last day in month", function () {
			for (let year = -3000; year <= 3000; ++year) {
				for (let month = 1; month <= 12; ++month) {
					const monthIndex = month - 1
					let jsDate = new Date(0)
					// The 0th day of the next month is the last day of the previous month
					jsDate.setFullYear(year, monthIndex + 1, 0)
					let jsDateLastDayOfMonth = jsDate.getDate()
					o.check(YearMonth.tryCreate(year, month).getNumDaysInMonth()).equals(jsDateLastDayOfMonth)(`Failed for ${year}-${month}`)
				}
			}
		})
	})
})
