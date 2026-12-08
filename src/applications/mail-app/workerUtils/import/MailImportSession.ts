import { ImportFileMailParams } from "../../../common/api/worker/facades/lazy/ImportMailFacade"

// keep in sync with the napi binding, see FileMailImportController
export const enum ImportProgressAction {
	Continue = 0,
	Pause = 1,
	Stop = 2,
}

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
	}
}
