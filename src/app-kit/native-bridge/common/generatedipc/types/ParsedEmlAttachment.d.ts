/* generated file, don't edit. */

/**
 * An attachment of a mail parsed from an .eml file.
 */
export interface ParsedEmlAttachment {
	readonly fileName: string
	readonly mimeType: string
	readonly contentId: string | null
	readonly content: Uint8Array<ArrayBuffer>
}
