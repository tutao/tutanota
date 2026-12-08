/* generated file, don't edit. */

import { ImportFileMail } from "./ImportFileMail.js"
/**
 * The next mails read from an import source.
 */
export interface ImportFileMailBatch {
	readonly mails: ReadonlyArray<ImportFileMail>
	readonly failedCount: number
	readonly exhausted: boolean
}
