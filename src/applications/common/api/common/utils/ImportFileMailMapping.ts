import { ImportFileMail } from "@tutao/native-bridge/generatedIpc/types"
import { ImportFileMailParams, MigrationImportDataFile } from "../../worker/facades/lazy/ImportMailFacade"
import { MailMethod, MailState, ReplyType } from "../../../../../entities/tutanota/Utils"

/** Converts the mail that was read by the desktop client to the params of the import. The attachments are always data files. */
export function importFileMailParamsFromIpc(mail: ImportFileMail): ImportFileMailParams {
	const recipients = (list: ImportFileMail["toRecipients"]) => list.map(({ address, name }) => ({ address, name }))
	return {
		sourceId: mail.sourceId,
		subject: mail.subject,
		bodyText: mail.bodyText,
		sentDate: new Date(mail.sentDate),
		receivedDate: new Date(mail.receivedDate),
		state: mail.state as MailState,
		unread: mail.unread,
		messageId: mail.messageId,
		inReplyTo: mail.inReplyTo,
		references: [...mail.references],
		senderMailAddress: mail.senderMailAddress,
		senderName: mail.senderName,
		method: mail.method as MailMethod,
		replyType: mail.replyType as ReplyType,
		differentEnvelopeSender: mail.differentEnvelopeSender,
		headers: mail.headers,
		replyTos: recipients(mail.replyTos),
		toRecipients: recipients(mail.toRecipients),
		ccRecipients: recipients(mail.ccRecipients),
		bccRecipients: recipients(mail.bccRecipients),
		attachments: mail.attachments.map(
			(attachment): MigrationImportDataFile => ({
				_type: "DataFile",
				name: attachment.name,
				mimeType: attachment.mimeType,
				data: attachment.data as Uint8Array<ArrayBuffer>,
				size: attachment.data.byteLength,
				cid: attachment.cid ?? undefined,
				fileHash: null,
			}),
		),
	}
}

/** Converts the params of a mail that was read from a file to what is sent from the desktop client to the worker. */
export function importFileMailToIpc(params: ImportFileMailParams): ImportFileMail {
	const recipients = (list: ImportFileMailParams["toRecipients"]) => list.map(({ address, name }) => ({ address, name: name ?? "" }))
	return {
		sourceId: params.sourceId,
		subject: params.subject,
		bodyText: params.bodyText,
		sentDate: params.sentDate.getTime(),
		receivedDate: params.receivedDate.getTime(),
		state: params.state,
		unread: params.unread,
		messageId: params.messageId,
		inReplyTo: params.inReplyTo,
		references: params.references,
		senderMailAddress: params.senderMailAddress,
		senderName: params.senderName,
		method: params.method,
		replyType: params.replyType,
		differentEnvelopeSender: params.differentEnvelopeSender,
		headers: params.headers,
		replyTos: recipients(params.replyTos),
		toRecipients: recipients(params.toRecipients),
		ccRecipients: recipients(params.ccRecipients),
		bccRecipients: recipients(params.bccRecipients),
		attachments: (params.attachments ?? []).map((attachment) => {
			if (attachment._type !== "DataFile") throw new Error("attachments of mails read from files must be data files")
			return { name: attachment.name, mimeType: attachment.mimeType, cid: attachment.cid ?? null, data: attachment.data }
		}),
	}
}
