import { ImportFileMail, ImportFileMailBatch, ImportFileMailSource, NativeFileMailSourceFacade } from "@tutao/native-bridge/generatedIpc/types"
import path from "node:path"
import fs from "node:fs"
import { fileURLToPath } from "node:url"
import { randomUUID } from "node:crypto"
import { ImportErrorCategories, MailImportError } from "../../api/common/error/MailImportError.js"
import { importFileMailParamsFromEmlSource } from "../migration/mailparser/MailParserUtils.js"
import { importFileMailToIpc } from "../../api/common/utils/ImportFileMailMapping.js"
import { splitMbox } from "./MboxSplitter.js"
import { ProgrammingError } from "@tutao/app-env"

const TAG = "[DesktopFileMailSourceFacade]"

const MBOX_EXTENSION = ".mbox"

/** One mail that is yet to be parsed. The sources are read from the files when the import is opened and parsed lazily, batch by batch. */
type PendingMail = { sourceId: string; source: Buffer }

type OpenSource = {
	pendingMails: PendingMail[]
	nextIndex: number
}

/**
 * Lives in the node main process. Reads and parses the .eml/.mbox files for the import, which is done by the web worker, see FileMailImporter.
 */
export class DesktopFileMailSourceFacade implements NativeFileMailSourceFacade {
	private readonly openSources: Map<string, OpenSource> = new Map()

	async openMailSource(fileUris: ReadonlyArray<string>): Promise<ImportFileMailSource> {
		const pendingMails: PendingMail[] = []
		for (const fileUri of fileUris) {
			const filePath = fileURLToPath(fileUri)
			let content: Buffer
			try {
				content = await fs.promises.readFile(filePath)
			} catch (e) {
				console.warn(TAG, "could not read file to import", e)
				throw new MailImportError({ category: ImportErrorCategories.InvalidImportFilesErrors, source: "FileReadError" })
			}
			// everything that is not an mbox is handled as one mail
			if (path.extname(filePath).toLowerCase() === MBOX_EXTENSION) {
				splitMbox(content).forEach((source, index) => pendingMails.push({ sourceId: `${fileUri}#${index}`, source }))
			} else {
				pendingMails.push({ sourceId: fileUri, source: content })
			}
		}
		const sourceId = randomUUID()
		this.openSources.set(sourceId, { pendingMails, nextIndex: 0 })
		return { sourceId, totalMails: pendingMails.length }
	}

	async readMails(sourceId: string, limit: number): Promise<ImportFileMailBatch> {
		const openSource = this.openSources.get(sourceId)
		if (openSource == null) throw new ProgrammingError(`unknown mail source ${sourceId}`)
		const mails: ImportFileMail[] = []
		let failedCount = 0
		const end = Math.min(openSource.nextIndex + limit, openSource.pendingMails.length)
		for (; openSource.nextIndex < end; openSource.nextIndex++) {
			const { sourceId: mailSourceId, source } = openSource.pendingMails[openSource.nextIndex]
			// release the memory as soon as the mail is parsed
			;(openSource.pendingMails[openSource.nextIndex] as PendingMail).source = Buffer.alloc(0)
			try {
				mails.push(importFileMailToIpc(await importFileMailParamsFromEmlSource(source, mailSourceId)))
			} catch (e) {
				console.warn(TAG, `could not parse mail ${mailSourceId}`, e)
				failedCount++
			}
		}
		return { mails, failedCount, exhausted: openSource.nextIndex >= openSource.pendingMails.length }
	}

	async closeMailSource(sourceId: string): Promise<void> {
		this.openSources.delete(sourceId)
	}
}
