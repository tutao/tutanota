/* generated file, don't edit. */

import { ImportFileMailSource } from "../types/ImportFileMailSource"
import { ImportFileMailBatch } from "../types/ImportFileMailBatch"
/**
 * Facade implemented by the native desktop client that reads and parses .eml/.mbox files so that the web worker can import them with the TypeScript importer (see FileMailImporter). It does not import anything itself.
 */
export interface NativeFileMailSourceFacade {
	/**
	 * Reads the given .eml/.mbox files and prepares the mails in them to be read in batches with readMails. Must be closed with closeMailSource.
	 */
	openMailSource(fileUris: ReadonlyArray<string>): Promise<ImportFileMailSource>

	/**
	 * Parses the next (up to) limit mails of the source. Mails that can not be parsed are skipped and counted as failed. The batch is marked as exhausted when there is nothing left to read.
	 */
	readMails(sourceId: string, limit: number): Promise<ImportFileMailBatch>

	/**
	 * Releases the source.
	 */
	closeMailSource(sourceId: string): Promise<void>
}
