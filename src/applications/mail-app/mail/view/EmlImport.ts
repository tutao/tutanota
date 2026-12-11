import m from "mithril"
import { ImportedFileMailTypeRef, type ImportFileMailState, ImportFileMailStateTypeRef, type MailSet, MailSetEntryTypeRef } from "@tutao/entities/tutanota"
import { FileImportStatus, MailSetKind } from "../../../../entities/tutanota/Utils.js"
import { UpgradePromptType } from "../../../../platform-kit/app-env"
import { assertNotNull } from "../../../../platform-kit/utils"
import { elementIdPart, elementIdToId } from "../../../../platform-kit/meta"
import { showSnackBar } from "../../../../ui/base/SnackBar.js"
import { ImportErrorCategories, MailImportError } from "../../../common/api/common/error/MailImportError.js"
import type { MailboxDetail } from "../../../common/mailFunctionality/MailboxModel.js"
import { ImportProgressAction } from "../../../common/api/common/utils/ImportProgressAction.js"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import { AvailablePlanType, HighestTierPlans, isHighestTierPlan } from "../../../../entities/sys/Utils.js"
import { showUpgradeWizardOrSwitchSubscriptionDialog } from "../../../common/misc/SubscriptionDialogs.js"
import { mailLocator } from "../../mailLocator.js"
import { isEmlFile } from "./EmlFile.js"
import { type EmlImportTarget, showEmlImportTargetDialog } from "./EmlImportDialog.js"

/**
 * Whether mails can be dropped into the folder. Unlike the import settings and the target dialog this allows the inbox,
 * because a drop is an explicit choice of the user. Scheduled mails are not a place for imported mails.
 */
export function canImportIntoFolder(folder: MailSet): boolean {
	return folder.folderType !== MailSetKind.SCHEDULED
}

/** Dropping more files than this is not imported, the import in the settings is meant for that. */
export const MAX_DROPPED_EML_FILES = 100

/** Splits dropped files into .eml files, which are imported, and everything else. */
export function partitionEmlFiles<T extends { name: string; type: string }>(files: ReadonlyArray<T>): { eml: T[]; other: T[] } {
	const eml: T[] = []
	const other: T[] = []
	for (const file of files) {
		;(isEmlFile(file) ? eml : other).push(file)
	}
	return { eml, other }
}

/**
 * Imports the .eml files into the folder with the importer of the worker and shows a waiting dialog until the import is done.
 * Needs a logged in user.
 * @param fileUris paths of the files on disk
 * @param folder where to import to. The user is asked to choose a folder if there is none.
 * @return the final state of the import or null if it was not started or interrupted
 */
export async function importEmlFilesIntoFolder(fileUris: ReadonlyArray<string>, folder: MailSet | null): Promise<ImportFileMailState | null> {
	const userController = mailLocator.logins.getUserController()
	if (!isHighestTierPlan(await userController.getPlanType())) {
		await showUpgradeWizardOrSwitchSubscriptionDialog(UpgradePromptType.IMPORT, userController, HighestTierPlans as readonly AvailablePlanType[])
		return null
	}

	const target = folder != null ? await targetForFolder(folder) : await showEmlImportTargetDialog()
	if (target == null) return null
	const mailboxId = elementIdToId(target.mailboxDetail.mailbox._id)

	// the settings import is not running in the worker, so it has to be looked up on the server
	if (await hasActiveImport(target.mailboxDetail)) {
		await Dialog.message("importFailedConcurrentImport_msg")
		return null
	}

	const importer = mailLocator.fileMailImporter
	let stateId: IdTuple
	try {
		stateId = await importer.startImport(mailboxId, assertNotNull(target.mailboxDetail.mailbox._ownerGroup), target.folder._id, [...fileUris])
	} catch (e) {
		console.warn("[EmlImport] could not start the import", e)
		if (e instanceof MailImportError) {
			await showImportError(e)
			return null
		}
		throw e
	}

	// an error pauses the import, nobody is there to resume it, so it is stopped
	const outcome = await showProgressDialog(
		"emlImporting_msg",
		Promise.race([
			importer.waitUntilFinished(mailboxId).then(() => null),
			importer.waitForError(mailboxId).then(async (error) => {
				await importer.setProgressAction(mailboxId, ImportProgressAction.Stop)
				return error
			}),
		]),
	)
	if (outcome != null) {
		await showImportError(outcome)
		return null
	}

	const finalState = await mailLocator.entityClient.load(ImportFileMailStateTypeRef, stateId)
	if (parseInt(finalState.failedMails) > 0) showSnackBar({ message: "someMailFailedImport_msg" })
	return finalState
}

/**
 * Shows the mail that was imported from an .eml file in the folder it was imported into.
 * Does nothing unless the import finished and imported a mail.
 */
export async function showImportedMail(finalState: ImportFileMailState): Promise<void> {
	if (parseInt(finalState.status) !== FileImportStatus.Finished || parseInt(finalState.successfulMails) === 0) return

	//As this imports just one state, it is safe to attempt to destructure it and have a loadAll call for the set.
	const [importedMail] = await mailLocator.entityClient.loadAll(ImportedFileMailTypeRef, finalState.importedMails)
	if (importedMail == null) return
	const mailSetEntry = await mailLocator.entityClient.load(MailSetEntryTypeRef, importedMail.mailSetEntry)
	m.route.set("/mail/" + elementIdPart(finalState.targetFolder) + "/" + elementIdPart(mailSetEntry.mail))
}

async function targetForFolder(folder: MailSet): Promise<EmlImportTarget | null> {
	const mailboxDetails = await mailLocator.mailboxModel.getMailboxDetails()
	const mailboxDetail = mailboxDetails.find((detail) => detail.mailbox.mailSets.mailSets === folder._id[0])
	return mailboxDetail ? { mailboxDetail, folder } : null
}

/** an import that was started in the import settings (or another client) is not known to the importer of the worker */
async function hasActiveImport(mailboxDetail: MailboxDetail): Promise<boolean> {
	const states = await mailLocator.entityClient.loadAll(ImportFileMailStateTypeRef, mailboxDetail.mailbox.importFileMailStates)
	return states.some((state) => {
		const status = parseInt(state.status) as FileImportStatus
		return status !== FileImportStatus.Finished && status !== FileImportStatus.Canceled
	})
}

async function showImportError(error: MailImportError): Promise<void> {
	switch (error.data.category) {
		case ImportErrorCategories.ImportFeatureDisabled:
			await Dialog.message("mailImportErrorServiceUnavailable_msg")
			break
		case ImportErrorCategories.ConcurrentImport:
			await Dialog.message("importFailedConcurrentImport_msg")
			break
		case ImportErrorCategories.ImportTargetFolderDeleted:
			showSnackBar({ message: "importTargetFolderDeleted_msg" })
			break
		default:
			showSnackBar({ message: "someMailFailedImport_msg" })
	}
}
