import { Nullable, TypeChecks } from "@tutao/lang-api"

const ZERO_CHAR_CODE = 0x30

/**
 * Parses an integer >= 0 from a string input.
 *
 * Provides a stricter and less error-prone way to parse integers than the APIs provided by JavaScript.
 *
 * The function returns null for noninteger inputs strings. Valid inputs are strings containing only digits matching the
 * regex ^\d+$.
 * Additionally, null is returned for inputs outside the range [0;Number.MAX_SAFE_INTEGER] (usually [0; 2^53 - 1])
 * because these values may lose precision when converted to IEEE754 floating-point representation.
 *
 * As compared to built-in JavaScript APIs, this function also returns null for the following:
 * - Inputs containing fractional digits or a decimal point, e.g. "1.1", "1.0", ".0"
 * - Hexidecimal, octal and binary inputs prefixed by "0x", "0b", "0o", "0X", "0B", "0O"
 * - Inputs followed by non-digit characters (before the end of the string)
 * - Inputs written in exponential notation, e.g. "1e10", "-1E10"
 * - Inputs prefixed by a plus- or minus-sign "+"/"-"
 *
 * @throws TypeError - Throws TypeError if the 1st input argument is not a string
 */
export function parseSafePositiveIntegerElseNull(input: string): Nullable<number> {
	const inputType = TypeChecks.getTypeOf(input)
	if (inputType !== "string") {
		throw new TypeError(`parseSafePositiveIntegerElseNull got non-string input of type=${inputType}!`)
	}

	if (input.length === 0) {
		return null
	}

	let result = 0
	for (let i = 0; i < input.length; ++i) {
		const digit = input.charCodeAt(i) - ZERO_CHAR_CODE
		if (digit < 0 || digit > 9) {
			return null
		}
		result = 10 * result + digit
		if (result > Number.MAX_SAFE_INTEGER) {
			return null
		}
	}

	return result
}

/**
 * Parses positive and negative integers from a string input.
 *
 * Provides a stricter and less error-prone way to parse integers than the APIs provided by JavaScript.
 *
 * The function returns null for noninteger inputs strings. Valid inputs are strings containing only digits matching the
 * regex ^\d+$.
 * Additionally, null is returned for inputs outside the range
 * [Number.MIN_SAFE_INTEGER;Number.MAX_SAFE_INTEGER] (usually [-2^53 + 1; 2^53 - 1])
 * because these values may lose precision when converted to IEEE754 floating-point representation.
 *
 * As compared to built-in JavaScript APIs, this function also returns null for the following:
 * - Inputs containing fractional digits or a decimal point, e.g. "1.1", "1.0", ".0"
 * - Hexidecimal, octal and binary inputs prefixed by "0x", "0b", "0o", "0X", "0B", "0O"
 * - Inputs followed by non-digit characters (before the end of the string)
 * - Inputs written in exponential notation, e.g. "1e10", "-1E10"
 * - Inputs prefixed by an extraneous plus-sign "+"
 *
 * @throws TypeError - Throws TypeError if the 1st input argument is not a string
 */
export function parseSafeIntegerElseNull(input: string): Nullable<number> {
	const inputType = TypeChecks.getTypeOf(input)
	if (inputType !== "string") {
		throw new TypeError(`parseSafeIntegerElseNull got non-string input of type=${inputType}!`)
	}

	let result = 0
	if (input[0] === "-") {
		if (input.length === 1) {
			return null
		}

		for (let i = 1; i < input.length; ++i) {
			const digit = input.charCodeAt(i) - ZERO_CHAR_CODE
			if (digit < 0 || digit > 9) {
				return null
			}
			result = 10 * result - digit
			if (result < Number.MIN_SAFE_INTEGER) {
				return null
			}
		}
	} else {
		return parseSafePositiveIntegerElseNull(input)
	}

	return result
}
