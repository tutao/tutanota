import { type File, type Mail, MailTypeRef } from "@tutao/entities/tutanota"
import type { ParsedEmlContact, PopoutMail } from "@tutao/native-bridge/generatedIpc/types"
import { getDisplayedSender, getMailBodyText, type MailAddressAndName } from "../../../common/api/common/CommonMailUtils.js"
import { DownloadPostProcessing } from "../../../common/file/FileController.js"
import { mailLocator } from "../../mailLocator.js"
import { loadMailHeaders } from "../model/MailUtils.js"
import { loadMailDetails } from "./MailViewerUtils.js"
import { assertNotNull } from "../../../../platform-kit/utils"

/**
 * Pops the mail out of the app window into a standalone window that does not need a login.
 * Only what the mail viewer has loaded is sent (the details of the mail and the list of attachments), the content of the attachments stays here
 * and is loaded when it is opened in the new window, see {@link openPopoutAttachment}.
 */
export async function openMailInNewWindow(mail: Mail): Promise<void> {
	const mailDetails = await loadMailDetails(mailLocator.mailFacade, mail)
	const attachments = await loadAttachments(mail)
	const toContact = ({ address, name }: MailAddressAndName): ParsedEmlContact => ({ mailAddress: address, name })
	const popoutMail: PopoutMail = {
		subject: mail.subject,
		body: getMailBodyText(mailDetails.body),
		headers: loadMailHeaders(mailDetails),
		date: mailDetails.sentDate.getTime(),
		from: [toContact(getDisplayedSender(mail))],
		to: mailDetails.recipients.toRecipients.map(toContact),
		cc: mailDetails.recipients.ccRecipients.map(toContact),
		bcc: mailDetails.recipients.bccRecipients.map(toContact),
		replyTo: mailDetails.replyTos.map(toContact),
		attachments: attachments.map((file) => ({
			id: attachmentId(mail, file),
			name: file.name,
			mimeType: file.mimeType ?? "application/octet-stream",
			size: Number(file.size),
		})),
	}
	await mailLocator.desktopSystemFacade.openMailInNewWindow(popoutMail)
}

/** Opens or saves an attachment of a mail that was popped out of this window. */
export async function openPopoutAttachment(id: string, save: boolean): Promise<void> {
	const [mailListId, mailElementId, fileListId, fileElementId] = id.split(",")
	const mail = await mailLocator.entityClient.load(MailTypeRef, [mailListId, mailElementId])
	const files = await loadAttachments(mail)
	const file = assertNotNull(
		files.find((f) => f._id[0] === fileListId && f._id[1] === fileElementId),
		"attachment of the popped out mail is gone",
	)
	const { AttachmentDownloader } = await import("./MailGuiUtils.js")
	const downloader = new AttachmentDownloader(
		mailLocator.fileController,
		mailLocator.fileApp,
		mailLocator.transferProgressDispatcher,
		await mailLocator.driveModel(),
		(action) => mailLocator.showDriveDestinationPickerDialog(action),
	)
	await downloader.openOrDownloadAttachment(file, save ? DownloadPostProcessing.Write : DownloadPostProcessing.Open)
}

async function loadAttachments(mail: Mail): Promise<File[]> {
	return mailLocator.cryptoFacade.enforceSessionKeyUpdateIfNeeded(mail, await mailLocator.mailFacade.loadAttachments(mail))
}

/** mail and file id, neither contains a comma */
function attachmentId(mail: Mail, file: File): string {
	return [...mail._id, ...file._id].join(",")
}
