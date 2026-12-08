import { AttachmentType, getAttachmentType } from "../../../../ui/AttachmentBubble.js"

/** The mime type is often empty for files dropped from the OS, so fall back to the extension. */
export function isEmlFile(file: { name: string; type: string }): boolean {
	return getAttachmentType(file.type, file.name) === AttachmentType.MAIL || file.name.toLowerCase().trim().endsWith(".eml")
}
