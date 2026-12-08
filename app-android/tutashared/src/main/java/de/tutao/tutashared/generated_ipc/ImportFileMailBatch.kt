/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * The next mails read from an import source.
 */
@Serializable
data class ImportFileMailBatch(
	val mails: List<ImportFileMail>,
	val failedCount: Long,
	val exhausted: Boolean,
)
