import m from "mithril"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { DropDownSelector, SelectorItemList } from "../../../../ui/base/DropDownSelector.js"
import { elementIdToId } from "../../../../platform-kit/meta"
import { MailSet } from "@tutao/entities/tutanota"
import { MailSetKind } from "../../../../entities/tutanota/Utils.js"
import { IndentedMailSet } from "../../../common/api/common/mail/FolderSystem.js"
import { getMailboxName } from "../../../common/mailFunctionality/SharedMailUtils.js"
import { MailboxDetail } from "../../../common/mailFunctionality/MailboxModel.js"
import { getIndentedFolderNameForDropdown, getMailSetName } from "../model/MailUtils.js"
import { FileMailImportController } from "../import/FileMailImportController.js"
import { mailLocator } from "../../mailLocator.js"

/**
 * Lets the user choose the mailbox and folder an .eml file is imported into. The choice is stored in the {@link FileMailImportController}.
 * @returns true if the user confirmed the choice, false if they cancelled
 */
export function showEmlImportTargetDialog(importer: FileMailImportController): Promise<boolean> {
	return new Promise((resolve) => {
		Dialog.showActionDialog({
			title: "import_action",
			okActionTextId: "import_action",
			child: () => renderTargetSelection(importer),
			// only valid if there is a folder to import into
			validator: async () => (importer.selectedTargetFolder == null ? "loading_msg" : null),
			okAction: (dialog) => {
				resolve(true)
				dialog.close()
			},
			// also called when the dialog is closed with escape
			cancelAction: () => resolve(false),
		})
	})
}

function renderTargetSelection(importer: FileMailImportController) {
	const mailboxes = importer.mailboxDetails
	const selectedMailbox = importer.selectedMailBoxDetail
	const folders = selectedMailbox ? importer.mailboxToFolders.get(elementIdToId(selectedMailbox.mailbox._id)) : null

	// importing into the inbox is not allowed, same as in the import settings:
	// a folder that gets very many mails at once can be unavailable for live data for a while and we don't want that to block incoming mails.
	const targetFolders: SelectorItemList<MailSet | null> = (folders?.getIndentedList() ?? [])
		.filter((folderInfo) => folderInfo.mailSet.folderType !== MailSetKind.INBOX && folderInfo.mailSet.folderType !== MailSetKind.SCHEDULED)
		.map((folderInfo: IndentedMailSet) => ({ name: getIndentedFolderNameForDropdown(folderInfo), value: folderInfo.mailSet }))

	const selectedFolder = importer.selectedTargetFolder
	return [
		mailboxes.length > 1
			? m(DropDownSelector, {
					label: "mailboxToImport_label",
					items: mailboxes.map((mailboxDetail) => ({ name: getMailboxName(mailLocator.logins, mailboxDetail), value: mailboxDetail })),
					selectedValue: selectedMailbox,
					selectionChangedHandler: (mailboxDetail: MailboxDetail) => importer.onNewMailboxSelected(mailboxDetail),
					dropdownWidth: 300,
				})
			: null,
		m(DropDownSelector, {
			label: "mailImportTargetFolder_label",
			items: targetFolders,
			selectedValue: selectedFolder,
			selectedValueDisplay: selectedFolder ? getMailSetName(selectedFolder) : "",
			selectionChangedHandler: (newFolder: MailSet | null) => (importer.selectedTargetFolder = newFolder),
		}),
	]
}
