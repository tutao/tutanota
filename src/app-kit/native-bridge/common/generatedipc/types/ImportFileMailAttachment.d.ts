/* generated file, don't edit. */

/**
 * An attachment of a mail read from a file that is going to be imported.
 */
export interface ImportFileMailAttachment {
	readonly name: string
	readonly mimeType: string
	readonly cid: string | null
	readonly data: Uint8Array<ArrayBuffer>
}
