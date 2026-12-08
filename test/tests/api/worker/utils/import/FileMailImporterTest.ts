import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { ImportFileMail, NativeFileMailSourceFacade } from "../../../../../../src/app-kit/native-bridge/common/generatedipc/types"
import { ImportFileMailState, ImportFileMailStateTypeRef } from "@tutao/entities/tutanota"
import { FileMailImporter } from "../../../../../../src/applications/mail-app/workerUtils/import/FileMailImporter"
import { ImportProgressAction } from "../../../../../../src/applications/mail-app/workerUtils/import/MailImportSession"
import { ImportMailFacade } from "../../../../../../src/applications/common/api/worker/facades/lazy/ImportMailFacade"
import { EntityClient } from "../../../../../../src/platform-kit/network/EntityClient"
import { ImportErrorCategories, MailImportError } from "../../../../../../src/applications/common/api/common/error/MailImportError"
import { FileImportStatus } from "../../../../../../src/entities/tutanota/Utils"
import { createTestEntity } from "../../../../TestUtils"

const { anything } = matchers

function mail(sourceId: string): ImportFileMail {
	return {
		sourceId,
		subject: "subject",
		bodyText: "body",
		sentDate: 1700000000000,
		receivedDate: 1700000000000,
		state: "2",
		unread: false,
		messageId: null,
		inReplyTo: null,
		references: [],
		senderMailAddress: "a@b.com",
		senderName: "A",
		method: "0",
		replyType: "0",
		differentEnvelopeSender: null,
		headers: "",
		replyTos: [],
		toRecipients: [{ address: "c@d.com", name: "" }],
		ccRecipients: [],
		bccRecipients: [],
		attachments: [],
	}
}

o.spec("FileMailImporter", function () {
	const mailboxId = "mailboxId"
	const mailGroupId = "mailGroupId"
	const targetFolder: IdTuple = ["folderList", "folder"]
	const remoteStateId: IdTuple = ["stateList", "state"]
	let nativeFacade: NativeFileMailSourceFacade
	let importMailFacade: ImportMailFacade
	let entityClient: EntityClient
	let remoteState: ImportFileMailState
	let importer: FileMailImporter

	o.beforeEach(function () {
		nativeFacade = object()
		importMailFacade = object()
		entityClient = object()
		remoteState = createTestEntity(ImportFileMailStateTypeRef, {
			_id: remoteStateId,
			status: FileImportStatus.Running.toString(),
			successfulMails: "0",
			failedMails: "0",
			totalMails: "0",
		})
		when(entityClient.load(ImportFileMailStateTypeRef, remoteStateId)).thenResolve(remoteState)
		when(entityClient.update(anything())).thenResolve()
		when(nativeFacade.closeMailSource(anything())).thenResolve()
		when(importMailFacade.createFileMailImportState(mailGroupId, targetFolder, anything())).thenResolve(remoteStateId)
		importer = new FileMailImporter(nativeFacade, importMailFacade, entityClient)
	})

	async function waitForSessionsToFinish() {
		// the import runs in the background
		for (let i = 0; i < 50 && importer.getUiSessions().length > 0; i++) {
			await new Promise((resolve) => setTimeout(resolve, 1))
		}
	}

	o("imports all mails of the source in batches and marks the import as finished", async function () {
		when(nativeFacade.openMailSource(["file:///a.eml", "file:///b.eml"])).thenResolve({ sourceId: "source", totalMails: 2 })
		when(nativeFacade.readMails("source", anything())).thenResolve(
			{ mails: [mail("1")], failedCount: 0, exhausted: false },
			{ mails: [mail("2")], failedCount: 1, exhausted: true },
		)

		const id = await importer.startImport(mailboxId, mailGroupId, targetFolder, ["file:///a.eml", "file:///b.eml"])
		await waitForSessionsToFinish()

		o(id).deepEquals(remoteStateId)
		verify(importMailFacade.importFileMails(anything(), mailGroupId, remoteStateId), { times: 2 })
		verify(nativeFacade.closeMailSource("source"))
		o(remoteState.status).equals(FileImportStatus.Finished.toString())
		o(remoteState.successfulMails).equals("2")
		o(remoteState.failedMails).equals("1")
		o(await importer.getResumableImport(mailboxId)).equals(null)
	})

	o("does not start a second import for the same mailbox", async function () {
		when(nativeFacade.openMailSource(anything())).thenResolve({ sourceId: "source", totalMails: 1 })
		// never finishes
		when(nativeFacade.readMails("source", anything())).thenReturn(new Promise(() => {}))
		await importer.startImport(mailboxId, mailGroupId, targetFolder, ["file:///a.eml"])

		const error = await importer.startImport(mailboxId, mailGroupId, targetFolder, ["file:///b.eml"]).catch((e) => e)

		o(error instanceof MailImportError).equals(true)
		o(error.data.category).equals(ImportErrorCategories.ConcurrentImport)
	})

	o("fails and frees the mailbox if there are no mails in the files", async function () {
		when(nativeFacade.openMailSource(anything())).thenResolve({ sourceId: "source", totalMails: 0 })

		const error = await importer.startImport(mailboxId, mailGroupId, targetFolder, ["file:///a.eml"]).catch((e) => e)

		o(error.data.category).equals(ImportErrorCategories.InvalidImportFilesErrors)
		verify(nativeFacade.closeMailSource("source"))
		o(importer.getUiSessions()).deepEquals([])
	})

	o("pauses the import and reports the error if a batch can not be imported, the batch is imported again on resume", async function () {
		when(nativeFacade.openMailSource(anything())).thenResolve({ sourceId: "source", totalMails: 1 })
		when(nativeFacade.readMails("source", anything())).thenResolve({ mails: [mail("1")], failedCount: 0, exhausted: true })
		const serverError = Object.assign(new Error("down"), { name: "ConnectionError" })
		when(importMailFacade.importFileMails(anything(), mailGroupId, remoteStateId)).thenReject(serverError)
		const errorPromise = importer.waitForError(mailboxId)

		await importer.startImport(mailboxId, mailGroupId, targetFolder, ["file:///a.eml"])
		const error = await errorPromise

		o(error.data.category).equals(ImportErrorCategories.ServerCommunicationError)
		o(remoteState.status).equals(FileImportStatus.Paused.toString())
		o(importer.getUiSessions()[0].action).equals(ImportProgressAction.Pause)

		when(importMailFacade.importFileMails(anything(), mailGroupId, remoteStateId)).thenResolve()
		await importer.setProgressAction(mailboxId, ImportProgressAction.Continue)
		await waitForSessionsToFinish()

		verify(nativeFacade.readMails("source", anything()), { times: 1 })
		o(remoteState.status).equals(FileImportStatus.Finished.toString())
		o(remoteState.successfulMails).equals("1")
	})

	o("cancels a paused import", async function () {
		when(nativeFacade.openMailSource(anything())).thenResolve({ sourceId: "source", totalMails: 1 })
		when(nativeFacade.readMails("source", anything())).thenResolve({ mails: [mail("1")], failedCount: 0, exhausted: true })
		when(importMailFacade.importFileMails(anything(), mailGroupId, remoteStateId)).thenReject(Object.assign(new Error("down"), { name: "ConnectionError" }))
		const errorPromise = importer.waitForError(mailboxId)
		await importer.startImport(mailboxId, mailGroupId, targetFolder, ["file:///a.eml"])
		await errorPromise

		await importer.setProgressAction(mailboxId, ImportProgressAction.Stop)

		o(remoteState.status).equals(FileImportStatus.Canceled.toString())
		verify(nativeFacade.closeMailSource("source"))
		o(importer.getUiSessions()).deepEquals([])
	})

	o("waitUntilFinished resolves when the import is over, and right away if there is none", async function () {
		await importer.waitUntilFinished(mailboxId)

		when(nativeFacade.openMailSource(anything())).thenResolve({ sourceId: "source", totalMails: 1 })
		when(nativeFacade.readMails("source", anything())).thenResolve({ mails: [mail("1")], failedCount: 0, exhausted: true })
		await importer.startImport(mailboxId, mailGroupId, targetFolder, ["file:///a.eml"])
		await importer.waitUntilFinished(mailboxId)

		o(remoteState.status).equals(FileImportStatus.Finished.toString())
		o(importer.getUiSessions()).deepEquals([])
	})
})
