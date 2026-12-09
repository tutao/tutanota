import o from "@tutao/otest"
import { MailState } from "../../../../../src/entities/tutanota/Utils"
import {
	importFileMailParamsFromEmlSource,
	parsedEmlFromSource,
	migrationMailFromGmailMessage,
	migrationMailFromGraphMessage,
	migrationMailFromImapFlowFetchMessageObject,
} from "../../../../../src/applications/common/desktop/migration/mailparser/MailParserUtils"
import { FetchMessageObject } from "imapflow"
import { MigrationMailAttachmentDisposition } from "../../../../../src/applications/common/api/common/utils/migrationImportUtils/MigrationMail"
import { MigrationMailboxSpecialUse } from "../../../../../src/applications/common/api/common/utils/migrationImportUtils/MigrationMailbox"

// See ImapMailRFC822ParserTest for more info.

o.spec("MailParserUtils", function () {
	o("migrationMailFromImapFlowFetchMessageObject correctly parses expected values", async function () {
		const source = Buffer.from(new Uint8Array())
		const date = new Date(2015, 5, 30)
		const testMail = {
			source,
			uid: 123,
			modseq: BigInt(10),
			size: 12345,
			internalDate: date,
			flags: new Set<string>(),
		} as FetchMessageObject
		const result = await migrationMailFromImapFlowFetchMessageObject(testMail, { sourceId: "INBOX" })
		o(result.modSeq).equals(BigInt(10))
		o(result.size).equals(12345)
		o(result.internalDate).equals(date)
		o(result.flags?.size).equals(0)
		o(result.labels).equals(undefined)
		o(result.rfc822Source).equals(source)
	})

	o.spec("importFileMailParamsFromEmlSource", () => {
		const eml = Buffer.from(
			"From: Alice <a@b.com>\r\nTo: c@d.com\r\nSubject: Hello\r\nDate: Tue, 14 Nov 2023 22:13:20 +0000\r\nMessage-ID: <1@b.com>\r\n\r\nbody",
		)

		o("imports as read received mail with the date of the mail", async function () {
			const result = await importFileMailParamsFromEmlSource(eml, "file:///a.eml")

			o(result.sourceId).equals("file:///a.eml")
			o(result.subject).equals("Hello")
			o(result.senderMailAddress).equals("a@b.com")
			o(result.senderName).equals("Alice")
			o(result.unread).equals(false)
			o(result.state).equals(MailState.RECEIVED)
			o(result.sentDate.getTime()).equals(1700000000000)
			o(result.receivedDate.getTime()).equals(1700000000000)
			o(result.messageId).equals("<1@b.com>")
			o(result.toRecipients.map((r) => r.address)).deepEquals(["c@d.com"])
		})

		const emlWithHeader = (header: string) => Buffer.from(header + "\r\n" + eml.toString())

		o("imports mails with a draft marker as drafts", async function () {
			const draftHeaders = [
				"X-Tuta-Draft: 1",
				"x-unsent: 1",
				"X-Mozilla-Draft-Info: internal/draft; vcard=0; receipt=0; DSN=0; uuencode=0",
				"X-Uniform-Type-Identifier: com.apple.mail-draft",
				"X-Gmail-Labels: Inbox,Drafts,Important",
			]
			for (const header of draftHeaders) {
				const result = await importFileMailParamsFromEmlSource(emlWithHeader(header), "file:///a.eml")
				o(result.state).equals(MailState.DRAFT)(header)
				o(result.unread).equals(false)(header)
				o(result.subject).equals("Hello")(header)
			}
		})

		o("imports mails without a draft marker as received", async function () {
			const otherHeaders = ["X-Unsent: 0", "X-Gmail-Labels: Inbox,Drafts-old", "X-Tuta-Draft: 0", "X-Uniform-Type-Identifier: com.apple.mail-note"]
			for (const header of otherHeaders) {
				const result = await importFileMailParamsFromEmlSource(emlWithHeader(header), "file:///a.eml")
				o(result.state).equals(MailState.RECEIVED)(header)
			}
		})
	})

	o.spec("parsedEmlFromSource", () => {
		o("parses the headers, the recipients and the date", async function () {
			const eml = Buffer.from(
				"From: Alice <a@b.com>\r\nTo: Bob <c@d.com>, e@f.com\r\nCc: g@h.com\r\nReply-To: i@j.com\r\nSubject: Hello\r\nDate: Tue, 14 Nov 2023 22:13:20 +0000\r\n\r\nbody",
			)

			const result = await parsedEmlFromSource(eml)

			o(result.subject).equals("Hello")
			o(result.date).equals(1700000000000)
			o(result.from).deepEquals([{ mailAddress: "a@b.com", name: "Alice" }])
			o(result.to).deepEquals([
				{ mailAddress: "c@d.com", name: "Bob" },
				{ mailAddress: "e@f.com", name: "" },
			])
			o(result.cc).deepEquals([{ mailAddress: "g@h.com", name: "" }])
			o(result.bcc).deepEquals([])
			o(result.replyTo).deepEquals([{ mailAddress: "i@j.com", name: "" }])
			o(result.headers.includes("Subject: Hello")).equals(true)
			o(result.attachments).deepEquals([])
		})

		o("has no date when the mail has none, and converts a text body to html", async function () {
			const result = await parsedEmlFromSource(Buffer.from("From: a@b.com\r\nSubject: s\r\n\r\nHi Bob"))

			o(result.date).equals(null)
			o(result.body.includes("Hi Bob")).equals(true)
			o(result.body.includes("<")).equals(true)
		})

		o("returns the attachments with their content", async function () {
			const eml = Buffer.from(
				'From: a@b.com\r\nTo: c@d.com\r\nSubject: s\r\nMIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="b"\r\n\r\n--b\r\nContent-Type: text/plain\r\n\r\nbody\r\n--b\r\nContent-Type: text/csv; name="a.csv"\r\nContent-Disposition: attachment; filename="a.csv"\r\n\r\n1,2\r\n--b--\r\n',
			)

			const result = await parsedEmlFromSource(eml)

			o(result.attachments.length).equals(1)
			o(result.attachments[0].fileName).equals("a.csv")
			o(result.attachments[0].mimeType).equals("text/csv")
			o(Buffer.from(result.attachments[0].content).toString().trim()).equals("1,2")
		})
	})

	o.spec("migrationMailFromGmailMessage", () => {
		const raw = Buffer.from("From: a@b.com\r\nTo: c@d.com\r\nSubject: Hello\r\nMessage-ID: <1@b.com>\r\n\r\nbody").toString("base64url")
		const mailbox = { sourceId: "[Gmail]/All Mail", specialUse: MigrationMailboxSpecialUse.ALL }

		o("parses the raw source and takes the date and the id of Gmail", async function () {
			const result = await migrationMailFromGmailMessage({ id: "18c3", raw, internalDate: "1700000000000" }, mailbox)

			o(result.sourceId).equals("18c3")
			o(result.envelope?.subject).equals("Hello")
			o(result.internalDate?.getTime()).equals(1700000000000)
			o(result.size).equals(Buffer.from(raw, "base64url").length)
			o(result.belongsToMailbox).equals(mailbox)
			o(result.rfc822Source?.toString()).equals(Buffer.from(raw, "base64url").toString())
		})

		o("derives the flags from the labels", async function () {
			const unreadStarredDraft = await migrationMailFromGmailMessage({ id: "1", raw, labelIds: ["UNREAD", "STARRED", "DRAFT"] }, mailbox)
			const read = await migrationMailFromGmailMessage({ id: "2", raw, labelIds: ["INBOX"] }, mailbox)

			o(Array.from(unreadStarredDraft.flags ?? []).sort()).deepEquals(["\\Draft", "\\Flagged"])
			o(Array.from(read.flags ?? [])).deepEquals(["\\Seen"])
		})

		o("references system labels by their special use and user labels by their name, ignoring other labels", async function () {
			const result = await migrationMailFromGmailMessage(
				{ id: "1", raw, labelIds: ["INBOX", "SENT", "LabelId_1", "CATEGORY_SOCIAL", "UNREAD", "Label_unknown"] },
				mailbox,
			)

			o(Array.from(result.labels ?? []).sort()).deepEquals(["INBOX", "SENT", "LabelId_1", "CATEGORY_SOCIAL", "UNREAD", "Label_unknown"].sort())
		})
	})

	o.spec("migrationMailFromGraphMessage", () => {
		const mailbox = { sourceId: "Inbox" }

		o("converts the envelope, the html body, the flags and the headers", function () {
			const result = migrationMailFromGraphMessage(
				{
					id: "graph-1",
					internetMessageId: "<1@x>",
					subject: "Hello",
					from: { emailAddress: { name: "A", address: "a@x.com" } },
					toRecipients: [{ emailAddress: { name: "C", address: "c@x.com" } }],
					sentDateTime: "2024-01-02T03:04:05Z",
					receivedDateTime: "2024-01-02T03:04:06Z",
					isRead: true,
					body: { contentType: "html", content: "<b>hi</b>" },
					internetMessageHeaders: [
						{ name: "X-A", value: "1" },
						{ name: "X-B", value: "2" },
					],
				},
				mailbox,
			)

			o(result.sourceId).equals("graph-1")
			o(result.envelope?.subject).equals("Hello")
			o(result.envelope?.messageId).equals("<1@x>")
			o(result.envelope?.from).deepEquals([{ name: "A", address: "a@x.com" }])
			o(result.envelope?.to).deepEquals([{ name: "C", address: "c@x.com" }])
			o(result.envelope?.date?.toISOString()).equals("2024-01-02T03:04:05.000Z")
			o(result.internalDate?.toISOString()).equals("2024-01-02T03:04:06.000Z")
			o(result.body).deepEquals({ html: "<b>hi</b>", plaintext: "" })
			o(Array.from(result.flags ?? [])).deepEquals(["\\Seen"])
			o(result.headers).equals("X-A: 1\r\nX-B: 2")
			o(result.belongsToMailbox).equals(mailbox)
		})

		o("converts a text body and unread mails, and only takes attachments that have content", function () {
			const result = migrationMailFromGraphMessage(
				{
					id: "graph-2",
					isRead: false,
					body: { contentType: "text", content: "hi" },
					attachments: [
						{ id: "a1", name: "file.txt", contentType: "text/plain", contentBytes: Buffer.from("data").toString("base64"), size: 4 },
						{ id: "a2", name: "inline.png", isInline: true, contentBytes: "AAAA", contentId: "cid1" },
						{ id: "a3", name: "reference-attachment" },
					],
				},
				mailbox,
			)

			o(result.body).deepEquals({ html: "", plaintext: "hi" })
			o(result.flags?.size).equals(0)
			o(result.headers).equals(undefined)
			o(result.attachments?.length).equals(2)
			o(result.attachments?.[0].content.toString()).equals("data")
			o(result.attachments?.[0].disposition).equals(MigrationMailAttachmentDisposition.Attachment)
			o(result.attachments?.[1].disposition).equals(MigrationMailAttachmentDisposition.Inline)
			o(result.attachments?.[1].cid).equals("cid1")
			o(result.attachments?.[1].mimeType).equals("application/octet-stream")
		})
	})
})
