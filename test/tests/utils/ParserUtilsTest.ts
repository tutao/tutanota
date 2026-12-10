import o from "@tutao/otest"
import { parseSafeIntegerElseNull } from "../../../src/platform-kit/utils/ParserUtils"

o.spec("ParserUtils", function () {
	o.spec("parseSafeIntegerElseNull", function () {
		o.test("Parses single digit integers >= 0", function () {
			o.check(parseSafeIntegerElseNull("0")).equals(0)
			o.check(parseSafeIntegerElseNull("1")).equals(1)
			o.check(parseSafeIntegerElseNull("2")).equals(2)
			o.check(parseSafeIntegerElseNull("3")).equals(3)
			o.check(parseSafeIntegerElseNull("4")).equals(4)
			o.check(parseSafeIntegerElseNull("5")).equals(5)
			o.check(parseSafeIntegerElseNull("6")).equals(6)
			o.check(parseSafeIntegerElseNull("7")).equals(7)
			o.check(parseSafeIntegerElseNull("8")).equals(8)
			o.check(parseSafeIntegerElseNull("9")).equals(9)
		})
		o.test("Parses single digit negative integers < 0", function () {
			o.check(parseSafeIntegerElseNull("-1")).equals(-1)
			o.check(parseSafeIntegerElseNull("-2")).equals(-2)
			o.check(parseSafeIntegerElseNull("-3")).equals(-3)
			o.check(parseSafeIntegerElseNull("-4")).equals(-4)
			o.check(parseSafeIntegerElseNull("-5")).equals(-5)
			o.check(parseSafeIntegerElseNull("-6")).equals(-6)
			o.check(parseSafeIntegerElseNull("-7")).equals(-7)
			o.check(parseSafeIntegerElseNull("-8")).equals(-8)
			o.check(parseSafeIntegerElseNull("-9")).equals(-9)
		})
		o.test("Parses positive integers 0..9999 correctly", function () {
			for (let num = 0; num <= 9999; ++num) {
				o.check(parseSafeIntegerElseNull(num.toString())).equals(num)
			}
		})
		o.test("Parses negative integers -1..-9999 correctly", function () {
			for (let num = -1; num >= -9999; --num) {
				o.check(parseSafeIntegerElseNull(num.toString())).equals(num)
			}
		})
		o.test("Parses Number.MAX_SAFE_INTEGER correctly", function () {
			const num = Number.MAX_SAFE_INTEGER
			o.check(parseSafeIntegerElseNull(num.toString())).equals(num)
		})
		o.test("Parses Number.MIN_SAFE_INTEGER correctly", function () {
			const num = Number.MIN_SAFE_INTEGER
			o.check(parseSafeIntegerElseNull(num.toString())).equals(num)
		})
		o.test("Returns null for Number.MAX_SAFE_INTEGER + 1", function () {
			const num = Number.MAX_SAFE_INTEGER + 1
			o.check(parseSafeIntegerElseNull(num.toString())).equals(null)
		})
		o.test("Returns null Number.MIN_SAFE_INTEGER - 1", function () {
			const num = Number.MIN_SAFE_INTEGER - 1
			o.check(parseSafeIntegerElseNull(num.toString())).equals(null)
		})
		o.test("Returns null for numeric inputs with fractional part", function () {
			o.check(parseSafeIntegerElseNull("1.1".toString())).equals(null)
			o.check(parseSafeIntegerElseNull("1.0".toString())).equals(null)
			o.check(parseSafeIntegerElseNull(".1".toString())).equals(null)
			o.check(parseSafeIntegerElseNull(".1".toString())).equals(null)
		})
		o.test("Returns null for hexidecimal inputs", function () {
			o.check(parseSafeIntegerElseNull("0X1".toString())).equals(null)
			o.check(parseSafeIntegerElseNull("0x1".toString())).equals(null)
		})
		o.test("Returns null for binary inputs", function () {
			o.check(parseSafeIntegerElseNull("0b1".toString())).equals(null)
			o.check(parseSafeIntegerElseNull("0B1".toString())).equals(null)
		})
		o.test("Returns null for octal inputs", function () {
			o.check(parseSafeIntegerElseNull("0o1".toString())).equals(null)
			o.check(parseSafeIntegerElseNull("0O1".toString())).equals(null)
		})
		o.test("Returns null for an empty string input", function () {
			o.check(parseSafeIntegerElseNull("")).equals(null)
		})
		o.test("Returns null for string only containing a minus-sign", function () {
			o.check(parseSafeIntegerElseNull("-")).equals(null)
		})
		o.test("Returns null when input contains a single non-digit character", function () {
			for (let i = 0; i < 1024; ++i) {
				const input = String.fromCharCode(i)
				if ("0" <= input && input <= "9") continue
				o.check(parseSafeIntegerElseNull(input)).equals(null)
			}
		})
		o.test("Returns null when input is prefixed by a non-digit character that is not a minus-sign", function () {
			for (let i = 0; i < 1024; ++i) {
				const prefix = String.fromCharCode(i)
				if (prefix === "-" || ("0" <= prefix && prefix <= "9")) continue
				o.check(parseSafeIntegerElseNull(prefix + "1")).equals(null)
			}
		})
		o.test("Returns null when input is suffixed by a non-digit character", function () {
			for (let i = 0; i < 1024; ++i) {
				const suffix = String.fromCharCode(i)
				if ("0" <= suffix && suffix <= "9") continue
				o.check(parseSafeIntegerElseNull("1" + suffix)).equals(null)
			}
		})
		o.test("Returns null for input 'NaN'", function () {
			o.check(parseSafeIntegerElseNull("NaN")).equals(null)
		})
		o.test("Returns null for input 'Infinity'", function () {
			o.check(parseSafeIntegerElseNull("Infinity")).equals(null)
		})
		o.test("Returns null for input '-Infinity'", function () {
			o.check(parseSafeIntegerElseNull("-Infinity")).equals(null)
		})
		o.test("Returns null for input prefixed by extraneous plus-sign", function () {
			o.check(parseSafeIntegerElseNull("+1")).equals(null)
		})
		o.test("Handles large string inputs without crashing", function () {
			const ones64KiB = "1".repeat(64 * 1024)
			o.check(parseSafeIntegerElseNull(ones64KiB)).equals(null)
			o.check(parseSafeIntegerElseNull("-" + ones64KiB)).equals(null)

			const nines64KiB = "9".repeat(64 * 1024)
			o.check(parseSafeIntegerElseNull(nines64KiB)).equals(null)
			o.check(parseSafeIntegerElseNull("-" + nines64KiB)).equals(null)

			const zeros64KiB = "9".repeat(64 * 1024)
			o.check(parseSafeIntegerElseNull(zeros64KiB)).equals(null)
			o.check(parseSafeIntegerElseNull("-" + zeros64KiB)).equals(null)

			const nonDigit64KiB = "a".repeat(64 * 1024)
			o.check(parseSafeIntegerElseNull(nonDigit64KiB)).equals(null)
			o.check(parseSafeIntegerElseNull("-" + nonDigit64KiB)).equals(null)
		})
	})
})
