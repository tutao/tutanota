import type { ImportFileMailState, MailSet } from "@tutao/entities/tutanota"
import { MailSetKind } from "../../../../entities/tutanota/Utils.js"
import { UpgradePromptType } from "../../../../platform-kit/app-env"
import { defer } from "../../../../platform-kit/utils"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import { AvailablePlanType, HighestTierPlans, isHighestTierPlan } from "../../../../entities/sys/Utils.js"
import { showUpgradeWizardOrSwitchSubscriptionDialog } from "../../../common/misc/SubscriptionDialogs.js"
import { mailLocator } from "../../mailLocator.js"
import { isEmlFile, isMboxFile } from "./EmlFile.js"
import { showEmlImportTargetDialog } from "./EmlImportDialog.js"

/**
 * Whether mails can be dropped into the folder. Unlike the import settings and the target dialog this allows the inbox,
 * because a drop is an explicit choice of the user. Scheduled mails are not a place for imported mails.
 */
export function canImportIntoFolder(folder: MailSet): boolean {
	return folder.folderType !== MailSetKind.SCHEDULED
}

/** Dropping more files than this is not imported, the import in the settings is meant for that. */
export const MAX_DROPPED_EML_FILES = 100

/** Splits dropped files into .eml and .mbox files, which are imported, and everything else. */
export function partitionEmlFiles<T extends { name: string; type: string }>(files: ReadonlyArray<T>): { eml: T[]; other: T[] } {
	const eml: T[] = []
	const other: T[] = []
	for (const file of files) {
		;(isEmlFile(file) || isMboxFile(file) ? eml : other).push(file)
	}
	return { eml, other }
}

/**
 * Imports the .eml files into the folder and shows a waiting dialog until the import is done.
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

	const importer = mailLocator.getMailImporter()
	await importer.initImportMailStates()
	if (!importer.shouldRenderStartButton()) {
		await Dialog.message("importFailedConcurrentImport_msg")
		return null
	}
	if (folder != null) {
		importer.selectedTargetFolder = folder
	} else if (!(await showEmlImportTargetDialog(importer))) {
		return null
	}

	const finished = defer<ImportFileMailState | null>()
	await importer.onStartBtnClick([...fileUris], (finalState) => finished.resolve(finalState))
	// the importer reports errors itself and goes back to the initial state, so only wait if the import was started
	if (importer.shouldRenderStartButton()) return null

	return showProgressDialog("emlImporting_msg", finished.promise)
}
