/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * A mail of the mailbox as it was loaded in an app window, to be shown in a pop-out window. The body is not sanitized.
 */
@Serializable
data class PopoutMail(
	val subject: String,
	val body: String,
	val headers: String?,
	val date: Long?,
	val from: List<ParsedEmlContact>,
	val to: List<ParsedEmlContact>,
	val cc: List<ParsedEmlContact>,
	val bcc: List<ParsedEmlContact>,
	val replyTo: List<ParsedEmlContact>,
	val attachments: List<PopoutMailAttachment>,
)
