import m from "mithril"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { DropDownSelector, SelectorItemList } from "../../../../ui/base/DropDownSelector.js"
import { assertNotNull, first } from "../../../../platform-kit/utils"
import { MailSet } from "@tutao/entities/tutanota"
import { MailSetKind } from "../../../../entities/tutanota/Utils.js"
import { IndentedMailSet } from "../../../common/api/common/mail/FolderSystem.js"
import { getMailboxName } from "../../../common/mailFunctionality/SharedMailUtils.js"
import { MailboxDetail } from "../../../common/mailFunctionality/MailboxModel.js"
import { getIndentedFolderNameForDropdown, getMailSetName } from "../model/MailUtils.js"
import { mailLocator } from "../../mailLocator.js"

export type EmlImportTarget = { mailboxDetail: MailboxDetail; folder: MailSet }

/**
 * Lets the user choose the mailbox and folder .eml files are imported into.
 * @returns the choice, or null if the user cancelled
 */
export async function showEmlImportTargetDialog(): Promise<EmlImportTarget | null> {
	const mailboxDetails = await mailLocator.mailboxModel.getMailboxDetails()
	const selection: { mailboxDetail: MailboxDetail | null; folder: MailSet | null } = { mailboxDetail: null, folder: null }
	const selectMailbox = (mailboxDetail: MailboxDetail) => {
		selection.mailboxDetail = mailboxDetail
		selection.folder = getFolders(mailboxDetail)?.getSystemFolderByType(MailSetKind.ARCHIVE) ?? null
	}
	const firstMailbox = first(mailboxDetails)
	if (firstMailbox == null) return null
	selectMailbox(firstMailbox)

	return new Promise((resolve) => {
		Dialog.showActionDialog({
			title: "import_action",
			okActionTextId: "import_action",
			child: () => renderTargetSelection(mailboxDetails, selection, selectMailbox),
			// only valid if there is a folder to import into
			validator: async () => (selection.folder == null ? "loading_msg" : null),
			okAction: (dialog) => {
				resolve({ mailboxDetail: assertNotNull(selection.mailboxDetail), folder: assertNotNull(selection.folder) })
				dialog.close()
			},
			// also called when the dialog is closed with escape
			cancelAction: () => resolve(null),
		})
	})
}

function getFolders(mailboxDetail: MailboxDetail) {
	return mailLocator.mailModel.getFolderSystemByGroupId(assertNotNull(mailboxDetail.mailbox._ownerGroup))
}

function renderTargetSelection(
	mailboxes: ReadonlyArray<MailboxDetail>,
	selection: { mailboxDetail: MailboxDetail | null; folder: MailSet | null },
	selectMailbox: (mailboxDetail: MailboxDetail) => void,
) {
	const selectedMailbox = selection.mailboxDetail
	const folders = selectedMailbox ? getFolders(selectedMailbox) : null

	// importing into the inbox is not allowed, same as in the import settings:
	// a folder that gets very many mails at once can be unavailable for live data for a while and we don't want that to block incoming mails.
	const targetFolders: SelectorItemList<MailSet | null> = (folders?.getIndentedList() ?? [])
		.filter((folderInfo) => folderInfo.mailSet.folderType !== MailSetKind.INBOX && folderInfo.mailSet.folderType !== MailSetKind.SCHEDULED)
		.map((folderInfo: IndentedMailSet) => ({ name: getIndentedFolderNameForDropdown(folderInfo), value: folderInfo.mailSet }))

	const selectedFolder = selection.folder
	return [
		mailboxes.length > 1
			? m(DropDownSelector, {
					label: "mailboxToImport_label",
					items: mailboxes.map((mailboxDetail) => ({ name: getMailboxName(mailLocator.logins, mailboxDetail), value: mailboxDetail })),
					selectedValue: selectedMailbox,
					selectionChangedHandler: (mailboxDetail: MailboxDetail) => selectMailbox(mailboxDetail),
					dropdownWidth: 300,
				})
			: null,
		m(DropDownSelector, {
			label: "mailImportTargetFolder_label",
			items: targetFolders,
			selectedValue: selectedFolder,
			selectedValueDisplay: selectedFolder ? getMailSetName(selectedFolder) : "",
			selectionChangedHandler: (newFolder: MailSet | null) => (selection.folder = newFolder),
		}),
	]
}
