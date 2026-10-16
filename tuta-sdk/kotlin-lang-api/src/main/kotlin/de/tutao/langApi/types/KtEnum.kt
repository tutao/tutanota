package de.tutao.langApi.types

interface NumberBasedEnum {
	val __ts_value: Int
}

interface StringBasedEnum {
	val __ts_value: String
}

class LangApiEnum {
	companion object {
		fun <E : StringBasedEnum> getStringEnumValue(value: E): KtString {
			return KtString(value.__ts_value)
		}

		fun <E : NumberBasedEnum> getNumericEnumValue(value: E): KtNumber {
			return KtNumber(value.__ts_value)
		}
	}
}
