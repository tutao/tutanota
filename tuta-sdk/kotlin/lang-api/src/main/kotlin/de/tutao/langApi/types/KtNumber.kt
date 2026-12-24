package de.tutao.langApi.types

final class KtNumber(private val inner: Double) {
	companion object {
		fun fromFloat(float: Float): KtNumber {
			return null!!
		}

		fun parseInt(str: KtString): KtNumber {
			return null!!
		}

		fun isNaN(num: KtNumber): Boolean {
			return false
		}

		fun toString(num: KtNumber): KtString {
			return KtString(num.toString())
		}
	}

	constructor(num: Int) : this(num.toDouble())

	fun asKotlinInt(): Int {
		return this.inner.toInt()
	}

	operator fun plus(anotherNumber: KtNumber): KtNumber {
		return KtNumber(this.inner.plus(anotherNumber.inner))
	}

	operator fun minus(anotherNumber: KtNumber): KtNumber {
		return KtNumber(this.inner.minus(anotherNumber.inner))
	}

	operator fun times(other: KtNumber): KtNumber {
		return KtNumber(this.inner.times(other.inner))
	}

	operator fun div(other: KtNumber): KtNumber {
		return KtNumber(this.inner.div(other.inner))
	}

	operator fun rem(other: KtNumber): KtNumber {
		return KtNumber(this.inner.rem(other.inner))
	}

	operator fun unaryMinus(): KtNumber {
		return KtNumber(this.inner.unaryMinus())
	}

	operator fun compareTo(other: KtNumber): Int {
		return this.inner.compareTo(other.inner)
	}

	operator fun inc(): KtNumber {
		return KtNumber(this.inner.inc())
	}

	operator fun dec(): KtNumber {
		return KtNumber(this.inner.dec())
	}

	operator fun inv(): KtNumber {
		return KtNumber(this.inner.toInt().inv())
	}

	infix fun and(other: KtNumber): KtNumber {
		return KtNumber(this.inner.toInt() and other.inner.toInt())
	}

	infix fun or(other: KtNumber): KtNumber {
		return KtNumber(this.inner.toInt() or other.inner.toInt())
	}

	infix fun xor(other: KtNumber): KtNumber {
		return KtNumber(this.inner.toInt() xor other.inner.toInt())
	}

	infix fun shl(other: KtNumber): KtNumber {
		return KtNumber(this.inner.toInt() shl other.inner.toInt())
	}

	infix fun shr(other: KtNumber): KtNumber {
		return KtNumber(this.inner.toInt() shr other.inner.toInt())
	}

	infix fun ushr(other: KtNumber): KtNumber {
		return KtNumber(this.inner.toInt() ushr other.inner.toInt())
	}

	fun toOurString(): KtString {
		return KtString(this.inner.toString())
	}

	/** Same as `===` in JavaScript: 0 equals -0 and NaN doesn't equal itself. */
	override fun equals(other: Any?): Boolean {
		return other is KtNumber && this.inner == other.inner
	}

	override fun hashCode(): Int {
		// adding 0.0 turns -0.0 into 0.0, equal numbers need the same hash code
		return (this.inner + 0.0).hashCode()
	}
}

