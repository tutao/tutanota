/* generated file, don't edit. */


package de.tutao.tutashared.ipc

import kotlinx.serialization.*
import kotlinx.serialization.json.*


/**
 * A mail read from an .eml or .mbox file, with everything that is needed to import it. Dates are timestamps in milliseconds.
 */
@Serializable
data class ImportFileMail(
	val sourceId: String,
	val subject: String,
	val bodyText: String,
	val sentDate: Long,
	val receivedDate: Long,
	val state: String,
	val unread: Boolean,
	val messageId: String?,
	val inReplyTo: String?,
	val references: List<String>,
	val senderMailAddress: String,
	val senderName: String,
	val method: String,
	val replyType: String,
	val differentEnvelopeSender: String?,
	val headers: String,
	val replyTos: List<ImportFileMailRecipient>,
	val toRecipients: List<ImportFileMailRecipient>,
	val ccRecipients: List<ImportFileMailRecipient>,
	val bccRecipients: List<ImportFileMailRecipient>,
	val attachments: List<ImportFileMailAttachment>,
)
