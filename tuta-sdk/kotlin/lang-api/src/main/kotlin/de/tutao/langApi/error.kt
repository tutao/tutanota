package de.tutao.langApi

import de.tutao.langApi.types.KtError
import de.tutao.langApi.types.KtString

interface TutanotaErrorWithData<Data> {
	val data: Data
}

open class TutanotaError(
	val name: KtString,
	val errMessage: KtString = KtString("Unspecified error message")
) : KtError(errMessage)

open class ProgrammingError(msg: KtString?) :
	TutanotaError(KtString("ProgrammingError"), msg ?: KtString("Unknown Programming Error")) {

}
