import type { DataFile, FileReference } from "../../../../entities/tutanota/Utils.js"
import type { NativeMailImportFacade, ParsedEmlContact, PopoutMail } from "@tutao/native-bridge/generatedIpc/types"
import type { HtmlSanitizer } from "../../../common/misc/HtmlSanitizer.js"
import type { MailBundleRecipient } from "../../../common/mailFunctionality/SharedMailUtils.js"
import { createDataFile } from "../../../common/api/worker/utils/DataFile.js"

/** A mail read from an .eml file. It is only displayed and is not stored in any mailbox. */
export type EmlMail = {
	subject: string
	/** sanitized html, external content (e.g. remote images) is blocked */
	body: string
	/** sanitized html with the external content that is blocked in {@link body} */
	bodyWithExternalContent: string
	/** whether {@link bodyWithExternalContent} differs from {@link body} */
	hasExternalContent: boolean
	headers: string
	date: Date | null
	from: MailBundleRecipient[]
	to: MailBundleRecipient[]
	cc: MailBundleRecipient[]
	bcc: MailBundleRecipient[]
	replyTo: MailBundleRecipient[]
	/** the bytes of the attachments of a mail from a file, a mail from a mailbox only has a reference whose location is the id of the attachment */
	attachments: Array<DataFile | FileReference>
}

/**
 * Turns the contents of an .eml file into a mail that can be displayed without being stored in a mailbox.
 *
 * The desktop implementation delegates to the native (Rust) mail parser. Other implementations (e.g. a TypeScript MIME parser) can be
 * swapped in by changing where the instance is created in the locator, nothing else depends on how the parsing is done.
 * Implementations must return a sanitized body.
 */
export interface EmlParser {
	/** whether {@link parse} can be used on this platform */
	isSupported(): boolean

	parse(file: DataFile): Promise<EmlMail>

	/** Prepares a mail that is already loaded in another window to be displayed like a mail from a file. */
	fromPopoutMail(mail: PopoutMail): Promise<EmlMail>
}

/** Used where no parser is available, e.g. in the web app. */
export class UnsupportedEmlParser implements EmlParser {
	isSupported(): boolean {
		return false
	}

	parse(_file: DataFile): Promise<EmlMail> {
		return Promise.reject(new Error("parsing .eml files is not supported on this platform"))
	}

	fromPopoutMail(_mail: PopoutMail): Promise<EmlMail> {
		return Promise.reject(new Error("pop-out windows are not supported on this platform"))
	}
}

/** Parses with the native mail parser that is also used for importing mails, desktop only. */
export class NativeEmlParser implements EmlParser {
	constructor(
		private readonly nativeMailImportFacade: Pick<NativeMailImportFacade, "parseEml">,
		private readonly getSanitizer: () => Promise<HtmlSanitizer>,
	) {}

	isSupported(): boolean {
		return true
	}

	async parse(file: DataFile): Promise<EmlMail> {
		const [parsed, sanitizer] = await Promise.all([this.nativeMailImportFacade.parseEml(file.data), this.getSanitizer()])
		return {
			...toEmlMail(parsed, sanitizer),
			attachments: parsed.attachments.map((attachment) =>
				createDataFile(attachment.fileName, attachment.mimeType, attachment.content, attachment.contentId ?? undefined),
			),
		}
	}

	async fromPopoutMail(mail: PopoutMail): Promise<EmlMail> {
		return {
			...toEmlMail({ ...mail, headers: mail.headers ?? "" }, await this.getSanitizer()),
			attachments: mail.attachments.map(
				(attachment): FileReference => ({
					_type: "FileReference",
					name: attachment.name,
					mimeType: attachment.mimeType,
					size: attachment.size,
					location: attachment.id,
				}),
			),
		}
	}
}

type MailContent = Pick<PopoutMail, "subject" | "body" | "date" | "from" | "to" | "cc" | "bcc" | "replyTo"> & { headers: string }

/** Sanitizes the body and maps everything but the attachments, which are different depending on where the mail comes from. */
function toEmlMail(parsed: MailContent, sanitizer: HtmlSanitizer): Omit<EmlMail, "attachments"> {
	const toRecipient = ({ mailAddress, name }: ParsedEmlContact): MailBundleRecipient => ({ address: mailAddress, name: name === "" ? undefined : name })
	const sanitizeConfig = { allowRelativeLinks: false, usePlaceholderForInlineImages: false }
	// nothing is loaded from the internet unless the user asks for it
	const blocked = sanitizer.sanitizeHTML(parsed.body, { ...sanitizeConfig, blockExternalContent: true })
	const bodyWithExternalContent =
		blocked.blockedExternalContent > 0 ? sanitizer.sanitizeHTML(parsed.body, { ...sanitizeConfig, blockExternalContent: false }).html : blocked.html
	return {
		subject: parsed.subject,
		body: blocked.html,
		bodyWithExternalContent,
		hasExternalContent: blocked.blockedExternalContent > 0,
		headers: parsed.headers,
		date: parsed.date != null ? new Date(parsed.date) : null,
		from: parsed.from.map(toRecipient),
		to: parsed.to.map(toRecipient),
		cc: parsed.cc.map(toRecipient),
		bcc: parsed.bcc.map(toRecipient),
		replyTo: parsed.replyTo.map(toRecipient),
	}
}
