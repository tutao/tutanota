package de.tutao.langApi.types

interface NumberBasedEnum {
	val __ts_value: KtNumber
}

interface StringBasedEnum {
	val __ts_value: KtString
}

class LangApiEnum {
	companion object {
		fun <E : StringBasedEnum> getStringEnumValue(value: E): KtString {
			return value.__ts_value
		}

		fun <E : NumberBasedEnum> getNumericEnumValue(value: E): KtNumber {
			return value.__ts_value
		}
	}
}
