/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * An attachment of a mail parsed from an .eml file.
 */
@Serializable
data class ParsedEmlAttachment(
	val fileName: String,
	val mimeType: String,
	val contentId: String?,
	val content: DataWrapper,
)
