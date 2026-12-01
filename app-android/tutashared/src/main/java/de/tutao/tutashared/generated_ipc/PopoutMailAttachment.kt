/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * An attachment of a mail that is shown in a pop-out window. The content stays in the app window that the mail was popped out of.
 */
@Serializable
data class PopoutMailAttachment(
	val id: String,
	val name: String,
	val mimeType: String,
	val size: Long,
)
