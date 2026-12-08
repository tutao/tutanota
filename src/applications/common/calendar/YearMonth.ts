import { TimestampRange } from "./date/CalendarUtils"
import { ProgrammingError } from "@tutao/app-env"

/**
 * Represents a month in a specific year as a simple wrapper for the data `{year: number, month: number}`.
 *
 * Months are 1-based. This differs from JS-Date which uses 0-based month indices.
 * For example, January is 1, December is 12.
 */
export class YearMonth {
	private constructor(
		readonly year: number,
		readonly month: number,
	) {}

	/** @throws {ProgrammingError} */
	static tryCreate(year: number, month: number): YearMonth {
		if (Number.isNaN(year) || Number.isNaN(month)) {
			throw new ProgrammingError(`${YearMonth.name}.tryCreate(${year}, ${month}) was passed NaN argument!`)
		}

		let yearInteger = Math.trunc(year)
		let monthInteger = Math.trunc(month)
		if (yearInteger !== year) {
			throw new ProgrammingError(
				`${YearMonth.name}.tryCreate(${year}, ${month}) called with a floating-point year=${year}: Converting to integer year=${yearInteger}`,
			)
		}
		if (monthInteger !== month) {
			new ProgrammingError(
				`${YearMonth.name}.tryCreate(${year}, ${month}) called with a floating-point month=${month}: Converting to integer month=${monthInteger}`,
			)
		}

		if (monthInteger < 1 || monthInteger > 12) {
			throw new ProgrammingError(`new ${YearMonth.name}(${year}, ${month}) called invalid month=${monthInteger} not between 1 and 12!`)
		}

		return new YearMonth(yearInteger, monthInteger)
	}

	/**
	 * Returns a js date at the start of the given day within the year and month of this instance.
	 * @throws ProgrammingError
	 */
	toLocalJSDateAtStartOfDay(dayOfMonth: number): Date {
		if (dayOfMonth < 1 || dayOfMonth > this.getNumDaysInMonth()) {
			throw new ProgrammingError(`${dayOfMonth} is greater than maximum day ${this.getNumDaysInMonth()} in month ${this.year}-${this.month}!`)
		}
		const jsDate = new Date(0)
		// We use setFullYear instead of the Date constructor to avoid years 0-99 being converted to 1900-1999
		jsDate.setFullYear(this.year, this.month - 1, dayOfMonth)
		jsDate.setHours(0, 0, 0, 0)
		return jsDate
	}

	/** @throws {ProgrammingError} */
	static fromLocalJSDate(jsDate: Date): YearMonth {
		const isInvalidJSDate = Number.isNaN(jsDate.valueOf())
		if (isInvalidJSDate) {
			throw new ProgrammingError(`Cannot convert invalid JS-Date to ${YearMonth.name}!`)
		}
		return new YearMonth(jsDate.getFullYear(), jsDate.getMonth() + 1)
	}

	static fromTimestamp(timestamp: number): YearMonth {
		return this.fromLocalJSDate(new Date(timestamp))
	}

	/** @throws {ProgrammingError} */
	static fromUTCJSDate(jsDate: Date): YearMonth {
		const isInvalidJSDate = Number.isNaN(jsDate.valueOf())
		if (isInvalidJSDate) {
			throw new ProgrammingError(`Cannot convert invalid JS-Date to ${YearMonth.name}!`)
		}
		return new YearMonth(jsDate.getUTCFullYear(), jsDate.getUTCMonth() + 1)
	}

	/**
	 * Encodes a year and month as a 6-digit number.
	 *
	 * The digits follow the format YYYYMM where the 4 most-significant digits are the year and the 2 least-significant
	 * digits are the month. Some examples,
	 * * Feb. 2026: `YearMonth(2026, 2).encodeAsNumber() === 202602`
	 * * Dec. 1999: `YearMonth(1999, 12).encodeAsNumber() === 202612`
	 */
	encodeAsNumber(): number {
		return this.year * 100 + this.month
	}

	/** @throws {ProgrammingError} */
	static decodeFromNumber(num: number): YearMonth {
		if (!Number.isSafeInteger(num)) {
			throw new ProgrammingError(`Cannot decode year and month from floating-point number=${num}: must be integer!`)
		}
		const year = Math.floor(num / 100)
		const month = num - year * 100
		if (month < 1 || month > 12) {
			throw new ProgrammingError(
				`Cannot decode number=${num} because the least-significant 2 digits do not contain a valid month in range 1 - 12 (inclusive)!`,
			)
		}
		return new YearMonth(year, month)
	}

	/**
	 * Converts the year and month into a timestamp range where:
	 * the start timestamp is the first day of the month at midnight in the local timezone
	 * the end timestamp is the first day of the next month at midnight in the local timezone
	 */
	toTimestampRange(): TimestampRange {
		return {
			start: this.toLocalJSDateAtStartOfDay(1).getTime(),
			end: this.getNextMonth().toLocalJSDateAtStartOfDay(1).getTime(),
		}
	}

	isLessThanOrEqual(other: YearMonth): boolean {
		return this.encodeAsNumber() <= other.encodeAsNumber()
	}

	isEqual(other: YearMonth): boolean {
		return this.encodeAsNumber() === other.encodeAsNumber()
	}

	getNextMonth(): YearMonth {
		let year = this.year
		let nextMonth = this.month + 1
		if (nextMonth > 12) {
			++year
			nextMonth = 1
		}
		return new YearMonth(year, nextMonth)
	}

	getPreviousMonth(): YearMonth {
		let year = this.year
		let previousMonth = this.month - 1
		if (previousMonth < 1) {
			--year
			previousMonth = 12
		}
		return new YearMonth(year, previousMonth)
	}

	getNumDaysInMonth(): number {
		const jsDateMonthIndex = this.month - 1
		const jsDate = new Date(0)
		// We use setFullYear instead of the Date constructor to avoid years 0-99 being converted to 1900-1999
		jsDate.setFullYear(
			this.year,
			// The 0th day of the next month, is the last day of the previous month, so the return value of
			// getDate() will be equal to the number of days in the month.
			jsDateMonthIndex + 1,
			0,
		)
		return jsDate.getDate()
	}

	toString() {
		return `${YearMonth.name}(${this.year}, ${this.month})`
	}
}

const TAG = "[" + YearMonth.name + "]"
