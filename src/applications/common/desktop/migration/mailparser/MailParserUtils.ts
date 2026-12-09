import { MigrationMailbox } from "../../../api/common/utils/migrationImportUtils/MigrationMailbox"
import {
	MigrationMail,
	MigrationMailAddress,
	MigrationMailAttachment,
	MigrationMailAttachmentDisposition,
	MigrationMailBody,
	MigrationMailEnvelope,
} from "../../../api/common/utils/migrationImportUtils/MigrationMail"
import { RFC822Parser } from "./RFC822Parser"
import { ProgrammingError } from "@tutao/app-env"
import { FetchMessageObject } from "imapflow"
import { GraphApiMessageResource, GraphApiRecipient } from "../m365sync/GraphApiClient"
import { GmailApiMessageResource } from "../gmailsync/GmailApiClient"
import { guessFilenameBasedOnMimeType, importFileMailParamsFromParsedMail } from "../../../api/common/utils/migrationImportUtils/MigrationImportUtils"
import { plainTextToHtml } from "../../../api/common/utils/migrationImportUtils/PlainTextToHtmlConverter"
import type { ParsedEml, ParsedEmlContact } from "@tutao/native-bridge/generatedIpc/types"
import type { ImportFileMailParams } from "../../../api/worker/facades/lazy/ImportMailFacade"

const SEEN_FLAG = "\\Seen"
const FLAGGED_FLAG = "\\Flagged"
const DRAFT_FLAG = "\\Draft"

export async function migrationMailFromImapFlowFetchMessageObject(mail: FetchMessageObject, belongsToMailbox: MigrationMailbox): Promise<MigrationMail> {
	if (mail.source === undefined) {
		throw new ProgrammingError(`IMAP mail source not available.`)
	}

	const rfc822Parser = new RFC822Parser()
	const parsedMailRFC822 = await rfc822Parser.parseSource(mail.source)

	const migrationMail: MigrationMail = {
		imapUid: mail.uid,
		sourceId: mail.uid.toString(),
		belongsToMailbox,
		modSeq: mail.modseq,
		size: mail.size,
		internalDate: typeof mail.internalDate === "string" ? new Date(Date.parse(mail.internalDate)) : mail.internalDate,
		flags: mail.flags,
		labels: mail.labels,
		headers: parsedMailRFC822.parsedHeaders,
		rfc822Source: mail.source,
	}

	if (parsedMailRFC822.parsedEnvelope) {
		migrationMail.envelope = parsedMailRFC822.parsedEnvelope
	}

	if (parsedMailRFC822.parsedBody) {
		migrationMail.body = parsedMailRFC822.parsedBody
	}

	if (parsedMailRFC822.parsedAttachments) {
		migrationMail.attachments = parsedMailRFC822.parsedAttachments
	}

	return migrationMail
}

export async function migrationMailFromGmailMessage(message: GmailApiMessageResource, belongsToMailbox: MigrationMailbox): Promise<MigrationMail> {
	const source = Buffer.from(message.raw ?? "", "base64url")
	const parsedMailRFC822 = await new RFC822Parser().parseSource(source)

	const labelIds = message.labelIds ?? []
	const flags = new Set<string>()
	if (!labelIds.includes("UNREAD")) {
		flags.add(SEEN_FLAG)
	}
	if (labelIds.includes("STARRED")) {
		flags.add(FLAGGED_FLAG)
	}
	if (labelIds.includes("DRAFT")) {
		flags.add(DRAFT_FLAG)
	}

	return {
		sourceId: message.id,
		size: source.length,
		internalDate: message.internalDate ? new Date(Number(message.internalDate)) : undefined,
		flags,
		labels: new Set(labelIds),
		envelope: parsedMailRFC822.parsedEnvelope,
		body: parsedMailRFC822.parsedBody,
		attachments: parsedMailRFC822.parsedAttachments,
		headers: parsedMailRFC822.parsedHeaders,
		belongsToMailbox,
		rfc822Source: source,
	}
}

/**
 * Parses the source of a single mail from an .eml file (or one mail of an .mbox file) so that it can be imported with ImportMailFacade.importFileMails().
 * @param source the rfc822 source of the mail
 * @param sourceId identifies the mail in the import, must be unique for all mails of one import (attachments of a batch are keyed by it)
 */
export async function importFileMailParamsFromEmlSource(source: Buffer, sourceId: string): Promise<ImportFileMailParams> {
	const parsedMailRFC822 = await new RFC822Parser().parseSource(source)
	return importFileMailParamsFromParsedMail({
		sourceId,
		size: source.length,
		// there is no internal date in a file, the date of the mail is the best we know
		internalDate: parsedMailRFC822.parsedEnvelope?.date,
		envelope: parsedMailRFC822.parsedEnvelope,
		body: parsedMailRFC822.parsedBody,
		attachments: parsedMailRFC822.parsedAttachments,
		headers: parsedMailRFC822.parsedHeaders,
		isDraft: parsedMailRFC822.parsedIsDraft,
		rfc822Source: source,
	})
}

/**
 * Parses the source of an .eml file so that it can be displayed. Nothing is imported or stored, the body is not sanitized.
 * @throws if the source can not be parsed
 */
export async function parsedEmlFromSource(source: Buffer): Promise<ParsedEml> {
	const { parsedEnvelope: envelope, parsedBody: body, parsedHeaders: headers, parsedAttachments: attachments } = await new RFC822Parser().parseSource(source)
	const contacts = (addresses: MigrationMailAddress[] | undefined): ParsedEmlContact[] =>
		(addresses ?? []).flatMap(({ address, name }) => (address ? [{ mailAddress: address, name: name ?? "" }] : []))
	const date = envelope?.date?.getTime()
	return {
		subject: envelope?.subject ?? "",
		body: body?.html.trim() || (body?.plaintext.trim() ? plainTextToHtml(body.plaintext) : ""),
		headers: headers ?? "",
		date: date != null && !Number.isNaN(date) ? date : null,
		from: contacts(envelope?.from),
		to: contacts(envelope?.to),
		cc: contacts(envelope?.cc),
		bcc: contacts(envelope?.bcc),
		replyTo: contacts(envelope?.replyTo),
		attachments: (attachments ?? []).map((attachment) => ({
			fileName: attachment.filename ?? guessFilenameBasedOnMimeType(attachment.mimeType),
			mimeType: attachment.mimeType,
			contentId: attachment.cid ?? null,
			content: new Uint8Array(attachment.content),
		})),
	}
}

export function migrationMailFromGraphMessage(message: GraphApiMessageResource, belongsToMailbox: MigrationMailbox): MigrationMail {
	const envelope: MigrationMailEnvelope = {
		date: message.sentDateTime ? new Date(message.sentDateTime) : undefined,
		subject: message.subject,
		messageId: message.internetMessageId,
		from: message.from ? [migrationMailAddressFromGraphRecipient(message.from)] : undefined,
		sender: message.sender ? [migrationMailAddressFromGraphRecipient(message.sender)] : undefined,
		to: message.toRecipients?.map(migrationMailAddressFromGraphRecipient),
		cc: message.ccRecipients?.map(migrationMailAddressFromGraphRecipient),
		bcc: message.bccRecipients?.map(migrationMailAddressFromGraphRecipient),
		replyTo: message.replyTo?.map(migrationMailAddressFromGraphRecipient),
	}

	const isHtml = message.body?.contentType?.toLowerCase() === "html"
	const body: MigrationMailBody = {
		html: isHtml ? (message.body?.content ?? "") : "",
		plaintext: isHtml ? "" : (message.body?.content ?? ""),
	}

	const flags = new Set<string>()
	if (message.isRead) {
		flags.add(SEEN_FLAG)
	}

	const attachments: MigrationMailAttachment[] = (message.attachments ?? [])
		.filter((attachment) => attachment.contentBytes !== undefined)
		.map((attachment) => ({
			size: attachment.size ?? 0,
			mimeType: attachment.contentType ?? "application/octet-stream",
			content: Buffer.from(attachment.contentBytes!, "base64"),
			disposition: attachment.isInline ? MigrationMailAttachmentDisposition.Inline : MigrationMailAttachmentDisposition.Attachment,
			filename: attachment.name,
			cid: attachment.contentId,
		}))

	return {
		sourceId: message.id,
		internalDate: message.receivedDateTime ? new Date(message.receivedDateTime) : undefined,
		flags,
		envelope,
		body,
		attachments,
		headers: reconstructHeadersFromGraphMessageHeaders(message.internetMessageHeaders),
		belongsToMailbox,
	}
}

function migrationMailAddressFromGraphRecipient(recipient: GraphApiRecipient): MigrationMailAddress {
	return { name: recipient.emailAddress?.name, address: recipient.emailAddress?.address }
}

function reconstructHeadersFromGraphMessageHeaders(headers?: { name: string; value: string }[]): string | undefined {
	if (!headers || headers.length === 0) {
		return undefined
	}
	return headers.map((header) => `${header.name}: ${header.value}`).join("\r\n")
}
