package de.tutao.langApi.types

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** The transpiler turns `===` into `==`, so `==` has to give the same result as `===` in JavaScript. */
class EqualityTest {
	@Test
	fun numbersAreComparedByValue() {
		assertTrue(KtNumber(1) == KtNumber(1))
		assertTrue(KtNumber(1) == KtNumber(1.0))
		assertFalse(KtNumber(1) == KtNumber(2))
		assertTrue(KtNumber(1) != KtNumber(2))
	}

	@Test
	fun zeroEqualsNegativeZero() {
		assertTrue(KtNumber(0.0) == KtNumber(-0.0))
		assertEquals(KtNumber(0.0).hashCode(), KtNumber(-0.0).hashCode())
	}

	@Test
	fun nanDoesNotEqualItself() {
		val nan = KtNumber(Double.NaN)
		assertFalse(nan == nan)
		assertFalse(nan == KtNumber(Double.NaN))
	}

	@Test
	fun stringsAreComparedByValue() {
		assertTrue(KtString("a") == KtString("a"))
		assertFalse(KtString("a") == KtString("b"))
		assertFalse(KtString("a") == KtString("A"))
	}

	@Test
	fun composedAndDecomposedCharactersDiffer() {
		assertFalse(KtString("\u00e9") == KtString("e\u0301"))
	}

	@Test
	fun nullableValues() {
		val noNumber: KtNumber? = null
		val noString: KtString? = null
		assertFalse(noNumber == KtNumber(0))
		assertFalse(noString == KtString(""))
	}

	@Test
	fun differentTypesAreNotEqual() {
		assertFalse(KtNumber(1).equals(KtString("1")))
		assertFalse(KtString("1").equals(KtNumber(1)))
	}

	@Test
	fun switchCasesMatch() {
		fun describe(code: KtNumber) =
			when (code) {
				KtNumber(400) -> "bad request"
				else -> "other"
			}
		assertEquals("bad request", describe(KtNumber(400)))
		assertEquals("other", describe(KtNumber(401)))
	}

	@Test
	fun keysOfHashedCollections() {
		assertEquals("one", hashMapOf(KtNumber(1) to "one")[KtNumber(1)])
		assertEquals("a", hashMapOf(KtString("a") to "a")[KtString("a")])
		assertEquals(1, hashSetOf(KtNumber(1), KtNumber(1)).size)
	}

	@Test
	fun arrayIncludes() {
		assertTrue(KtArray(KtNumber(1), KtNumber(2)).includes(KtNumber(2)))
		assertTrue(KtArray(KtString("a")).includes(KtString("a")))
		assertFalse(KtArray(KtString("a")).includes(KtString("b")))
	}
}
