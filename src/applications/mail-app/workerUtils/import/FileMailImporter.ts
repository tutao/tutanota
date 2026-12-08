import { NativeFileMailSourceFacade } from "@tutao/native-bridge/generatedIpc/types"
import { ImportFileMailState, ImportFileMailStateTypeRef } from "@tutao/entities/tutanota"
import { assertNotNull, defer, DeferredObject } from "@tutao/utils"
import { EntityClient } from "../../../../platform-kit/network/EntityClient"
import { FileImportStatus } from "../../../../entities/tutanota/Utils"
import { ImportMailFacade } from "../../../common/api/worker/facades/lazy/ImportMailFacade"
import { ImportErrorCategories, MailImportError } from "../../../common/api/common/error/MailImportError"
import { importFileMailParamsFromIpc } from "../../../common/api/common/utils/ImportFileMailMapping"
import { ImportProgressAction, MailImportSession, MailImportUiSession, newMailImportSession } from "./MailImportSession"

/** how many mails are read from the desktop client and imported together */
const IMPORT_BATCH_SIZE = 10

const PRECONDITION_IMPORT_DISABLED = "import.disabled"
const PRECONDITION_IMPORT_TARGET_FOLDER_DELETED = "import.target_folder_deleted"

/**
 * Imports mails from .eml/.mbox files into a folder of a mailbox.
 *
 * The files are read and parsed by the desktop client (see NativeFileMailSourceFacade), the mails are imported with the ImportMailFacade.
 * The state of the import is kept on the server in an ImportFileMailState, which is also how the UI gets informed about the progress.
 * There is at most one import per mailbox. The imports only live as long as the client is running.
 */
export class FileMailImporter {
	// key is the id of the mailbox
	private readonly sessions: Map<Id, MailImportSession> = new Map()
	private readonly errorListeners: Map<Id, DeferredObject<MailImportError>[]> = new Map()

	constructor(
		private readonly nativeFileMailSourceFacade: NativeFileMailSourceFacade,
		private readonly importMailFacade: ImportMailFacade,
		private readonly entityClient: EntityClient,
	) {}

	/**
	 * Starts to import the mails of the given files into the target folder.
	 * @return the id of the ImportFileMailState of the import
	 * @throws MailImportError if there is an import running for the mailbox already, or the import can not be started
	 */
	async startImport(mailboxId: Id, mailGroupId: Id, targetFolder: IdTuple, fileUris: ReadonlyArray<string>): Promise<IdTuple> {
		if (this.sessions.has(mailboxId)) {
			throw new MailImportError({ category: ImportErrorCategories.ConcurrentImport })
		}
		// reserve the mailbox, so that a second import can not start while the files are read
		const session = newMailImportSession(mailboxId, mailGroupId)
		this.sessions.set(mailboxId, session)
		try {
			const source = await this.nativeFileMailSourceFacade.openMailSource(fileUris)
			session.sourceId = source.sourceId
			session.totalMails = source.totalMails
			if (source.totalMails === 0) {
				throw new MailImportError({ category: ImportErrorCategories.InvalidImportFilesErrors, source: "NotAValidEmailFile" })
			}
			session.remoteStateId = await this.importMailFacade.createFileMailImportState(mailGroupId, targetFolder, source.totalMails)
		} catch (e) {
			console.warn("[FileMailImporter] could not start the import", e)
			await this.discardSession(session)
			throw this.toMailImportError(e)
		}
		this.runImport(session)
		return session.remoteStateId
	}

	/** Pauses, resumes (continues) or stops the import of the mailbox. Does nothing if there is no import. */
	async setProgressAction(mailboxId: Id, action: ImportProgressAction): Promise<void> {
		const session = this.sessions.get(mailboxId)
		if (session == null) return
		session.action = action
		switch (action) {
			case ImportProgressAction.Continue:
				if (session.loop == null) this.runImport(session)
				break
			case ImportProgressAction.Stop:
				// a running loop notices and stops, otherwise there is nothing running that could do it
				if (session.loop == null) await this.finishImport(session, FileImportStatus.Canceled)
				break
			case ImportProgressAction.Pause:
				// a running loop notices
				break
		}
	}

	/** @return the id of the import that is not finished for the mailbox, so that it can be paused or resumed, or null */
	async getResumableImport(mailboxId: Id): Promise<IdTuple | null> {
		return this.sessions.get(mailboxId)?.remoteStateId ?? null
	}

	/** Resolves when the import of the mailbox is over, i.e. finished, canceled or failed to start. Resolves right away if there is no import. */
	async waitUntilFinished(mailboxId: Id): Promise<void> {
		await this.sessions.get(mailboxId)?.finished.promise
	}

	/** Resolves when there is an error in the import of the mailbox that must be handled by the user, the import is paused then. */
	waitForError(mailboxId: Id): Promise<MailImportError> {
		const deferred = defer<MailImportError>()
		const listeners = this.errorListeners.get(mailboxId) ?? []
		listeners.push(deferred)
		this.errorListeners.set(mailboxId, listeners)
		return deferred.promise
	}

	getUiSessions(): MailImportUiSession[] {
		return Array.from(this.sessions.values()).map((session) => ({
			mailboxId: session.mailboxId,
			remoteStateId: session.remoteStateId,
			action: session.action,
			totalMails: session.totalMails,
			successfulMails: session.successfulMails,
			failedMails: session.failedMails,
		}))
	}

	private runImport(session: MailImportSession) {
		const loop: Promise<void> = this.importLoop(session)
			.catch((e) => this.pauseWithError(session, e))
			.finally(() => {
				// a new loop might have been started already, see pauseWithError
				if (session.loop === loop) session.loop = null
			})
		session.loop = loop
	}

	private async importLoop(session: MailImportSession): Promise<void> {
		await this.updateRemoteState(session, FileImportStatus.Running)
		while (true) {
			switch (session.action) {
				case ImportProgressAction.Pause:
					await this.updateRemoteState(session, FileImportStatus.Paused)
					return
				case ImportProgressAction.Stop:
					await this.finishImport(session, FileImportStatus.Canceled)
					return
				case ImportProgressAction.Continue:
					break
			}

			if (session.pendingBatch == null) {
				// parsing errors do not stop the import, the mail is counted as failed
				const batch = await this.nativeFileMailSourceFacade.readMails(assertNotNull(session.sourceId), IMPORT_BATCH_SIZE)
				session.failedMails += batch.failedCount
				session.pendingBatch = { mails: batch.mails.map(importFileMailParamsFromIpc), exhausted: batch.exhausted }
			}
			const { mails, exhausted } = session.pendingBatch
			if (mails.length > 0) {
				// when this fails, the batch stays in the session and is imported again when the import is resumed
				await this.importMailFacade.importFileMails(mails, session.mailGroupId, assertNotNull(session.remoteStateId))
				session.successfulMails += mails.length
			}
			session.pendingBatch = null
			if (exhausted) {
				await this.finishImport(session, FileImportStatus.Finished)
				return
			}
			await this.updateRemoteState(session, FileImportStatus.Running)
		}
	}

	private async pauseWithError(session: MailImportSession, error: unknown) {
		console.warn("[FileMailImporter] import interrupted by an error", error)
		session.action = ImportProgressAction.Pause
		try {
			await this.updateRemoteState(session, FileImportStatus.Paused)
		} catch (e) {
			console.warn("[FileMailImporter] could not set the import to paused", e)
		}
		// the import can be continued or stopped from the moment the error is reported
		session.loop = null
		const importError = this.toMailImportError(error)
		const listeners = this.errorListeners.get(session.mailboxId) ?? []
		this.errorListeners.delete(session.mailboxId)
		for (const listener of listeners) {
			listener.resolve(importError)
		}
	}

	private async finishImport(session: MailImportSession, status: FileImportStatus.Finished | FileImportStatus.Canceled) {
		try {
			await this.updateRemoteState(session, status)
		} finally {
			await this.discardSession(session)
		}
	}

	private async discardSession(session: MailImportSession) {
		this.sessions.delete(session.mailboxId)
		session.finished.resolve()
		if (session.sourceId != null) {
			await this.nativeFileMailSourceFacade
				.closeMailSource(session.sourceId)
				.catch((e) => console.warn("[FileMailImporter] could not close the source", e))
		}
	}

	/** writes the status and the counters of the session to the state on the server */
	private async updateRemoteState(session: MailImportSession, status: FileImportStatus) {
		const remoteStateId = session.remoteStateId
		if (remoteStateId == null) return
		const state: ImportFileMailState = await this.entityClient.load(ImportFileMailStateTypeRef, remoteStateId)
		const newStatus = status.toString()
		const newSuccessful = session.successfulMails.toString()
		const newFailed = session.failedMails.toString()
		if (state.status === newStatus && state.successfulMails === newSuccessful && state.failedMails === newFailed) return
		state.status = newStatus
		state.successfulMails = newSuccessful
		state.failedMails = newFailed
		await this.entityClient.update(state)
	}

	private toMailImportError(error: unknown): MailImportError {
		if (error instanceof MailImportError) return error
		const { name, data } = error as { name?: string; data?: unknown }
		if (name === "PreconditionFailedError" && data === PRECONDITION_IMPORT_DISABLED) {
			return new MailImportError({ category: ImportErrorCategories.ImportFeatureDisabled })
		} else if (name === "PreconditionFailedError" && data === PRECONDITION_IMPORT_TARGET_FOLDER_DELETED) {
			return new MailImportError({ category: ImportErrorCategories.ImportTargetFolderDeleted, source: name })
		} else if (name === "ConnectionError" || name === "SuspensionError" || name === "InsufficientStorageError" || name === "LockedError") {
			return new MailImportError({ category: ImportErrorCategories.ServerCommunicationError, source: name })
		}
		return new MailImportError({ category: ImportErrorCategories.LocalSdkError, source: name ?? "unknown" })
	}
}
