package de.tutao.langApi.types

open class KtError(message: KtString, cause: Throwable? = null) : Throwable(message.asPrimitive(), cause)
