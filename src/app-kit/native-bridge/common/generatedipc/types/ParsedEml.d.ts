/* generated file, don't edit. */

import { ParsedEmlContact } from "./ParsedEmlContact.js"
import { ParsedEmlAttachment } from "./ParsedEmlAttachment.js"
/**
 * A mail parsed from an .eml file for display only. It is not stored anywhere. The body is not sanitized.
 */
export interface ParsedEml {
	readonly subject: string
	readonly body: string
	readonly headers: string
	readonly date: number | null
	readonly from: ReadonlyArray<ParsedEmlContact>
	readonly to: ReadonlyArray<ParsedEmlContact>
	readonly cc: ReadonlyArray<ParsedEmlContact>
	readonly bcc: ReadonlyArray<ParsedEmlContact>
	readonly replyTo: ReadonlyArray<ParsedEmlContact>
	readonly attachments: ReadonlyArray<ParsedEmlAttachment>
}
