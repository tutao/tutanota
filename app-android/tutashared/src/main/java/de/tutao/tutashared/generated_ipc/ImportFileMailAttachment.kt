/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * An attachment of a mail read from a file that is going to be imported.
 */
@Serializable
data class ImportFileMailAttachment(
	val name: String,
	val mimeType: String,
	val cid: String?,
	val data: DataWrapper,
)
