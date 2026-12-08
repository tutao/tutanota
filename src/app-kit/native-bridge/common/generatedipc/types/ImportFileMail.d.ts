/* generated file, don't edit. */

import { ImportFileMailRecipient } from "./ImportFileMailRecipient.js"
import { ImportFileMailAttachment } from "./ImportFileMailAttachment.js"
/**
 * A mail read from an .eml or .mbox file, with everything that is needed to import it. Dates are timestamps in milliseconds.
 */
export interface ImportFileMail {
	readonly sourceId: string
	readonly subject: string
	readonly bodyText: string
	readonly sentDate: number
	readonly receivedDate: number
	readonly state: string
	readonly unread: boolean
	readonly messageId: string | null
	readonly inReplyTo: string | null
	readonly references: ReadonlyArray<string>
	readonly senderMailAddress: string
	readonly senderName: string
	readonly method: string
	readonly replyType: string
	readonly differentEnvelopeSender: string | null
	readonly headers: string
	readonly replyTos: ReadonlyArray<ImportFileMailRecipient>
	readonly toRecipients: ReadonlyArray<ImportFileMailRecipient>
	readonly ccRecipients: ReadonlyArray<ImportFileMailRecipient>
	readonly bccRecipients: ReadonlyArray<ImportFileMailRecipient>
	readonly attachments: ReadonlyArray<ImportFileMailAttachment>
}
