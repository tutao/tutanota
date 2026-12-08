import { ImportProgressAction } from "../../../common/api/common/utils/ImportProgressAction.js"
import { defer, DeferredObject } from "@tutao/utils"
import { ImportFileMailParams } from "../../../common/api/worker/facades/lazy/ImportMailFacade"

export { ImportProgressAction }

/** The state of an import from files that is running (or paused) in this client. */
export type MailImportSession = {
	mailboxId: Id
	mailGroupId: Id
	/** the id of the ImportFileMailState on the server, set when the import was prepared */
	remoteStateId: IdTuple | null
	/** the source in the desktop client, set when the files were opened */
	sourceId: string | null
	action: ImportProgressAction
	totalMails: number
	successfulMails: number
	failedMails: number
	/** parsed mails that were not imported yet, kept so that they are not lost when the import fails and is resumed */
	pendingBatch: { mails: ImportFileMailParams[]; exhausted: boolean } | null
	/** set while the import loop is running */
	loop: Promise<void> | null
	/** resolved when the import is over (finished, canceled or could not be started) and the session is gone */
	finished: DeferredObject<void>
}

/** What the UI needs to know about an import. */
export type MailImportUiSession = {
	mailboxId: Id
	remoteStateId: IdTuple | null
	action: ImportProgressAction
	totalMails: number
	successfulMails: number
	failedMails: number
}

export function newMailImportSession(mailboxId: Id, mailGroupId: Id): MailImportSession {
	return {
		mailboxId,
		mailGroupId,
		remoteStateId: null,
		sourceId: null,
		action: ImportProgressAction.Continue,
		totalMails: 0,
		successfulMails: 0,
		failedMails: 0,
		pendingBatch: null,
		loop: null,
		finished: defer<void>(),
	}
}
