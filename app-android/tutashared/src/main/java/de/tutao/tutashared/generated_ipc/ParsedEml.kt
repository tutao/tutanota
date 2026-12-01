/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * A mail parsed from an .eml file for display only. It is not stored anywhere. The body is not sanitized.
 */
@Serializable
data class ParsedEml(
	val subject: String,
	val body: String,
	val headers: String,
	val date: Long?,
	val from: List<ParsedEmlContact>,
	val to: List<ParsedEmlContact>,
	val cc: List<ParsedEmlContact>,
	val bcc: List<ParsedEmlContact>,
	val replyTo: List<ParsedEmlContact>,
	val attachments: List<ParsedEmlAttachment>,
)
