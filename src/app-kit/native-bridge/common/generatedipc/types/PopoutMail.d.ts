/* generated file, don't edit. */

import { ParsedEmlContact } from "./ParsedEmlContact.js"
import { PopoutMailAttachment } from "./PopoutMailAttachment.js"
/**
 * A mail of the mailbox as it was loaded in an app window, to be shown in a pop-out window. The body is not sanitized.
 */
export interface PopoutMail {
	readonly subject: string
	readonly body: string
	readonly headers: string | null
	readonly date: number | null
	readonly from: ReadonlyArray<ParsedEmlContact>
	readonly to: ReadonlyArray<ParsedEmlContact>
	readonly cc: ReadonlyArray<ParsedEmlContact>
	readonly bcc: ReadonlyArray<ParsedEmlContact>
	readonly replyTo: ReadonlyArray<ParsedEmlContact>
	readonly attachments: ReadonlyArray<PopoutMailAttachment>
}
