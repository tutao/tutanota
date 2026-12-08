/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * The mails of a set of .eml/.mbox files that were opened to be read in batches.
 */
@Serializable
data class ImportFileMailSource(
	val sourceId: String,
	val totalMails: Long,
)
