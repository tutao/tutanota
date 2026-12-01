import { AttachmentType, getAttachmentType } from "../../../../ui/AttachmentBubble.js"

/** An .mbox file holds any number of mails, it is imported like .eml files. */
export function isMboxFile(file: { name: string; type: string }): boolean {
	return file.type === "application/mbox" || file.name.toLowerCase().trim().endsWith(".mbox")
}

/** The mime type is often empty for files dropped from the OS, so fall back to the extension. */
export function isEmlFile(file: { name: string; type: string }): boolean {
	return getAttachmentType(file.type, file.name) === AttachmentType.MAIL || file.name.toLowerCase().trim().endsWith(".eml")
}
