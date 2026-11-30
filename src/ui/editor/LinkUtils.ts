import { isMailAddress } from "../../platform-kit/utils"

const DANGEROUS_PROTOCOL_REGEX = /^\s*(javascript|data|vbscript):/i
const ALLOWED_EXPLICIT_PROTOCOL_REGEX = /^(https?:\/\/|mailto:|tel:|tutatemplate:|\{)/i
const PASTEABLE_URL_REGEX = /^(?:https?:\/\/[^\s]+|mailto:[^\s@]+@[^\s@]+\.[^\s@]+|www\.[^\s.]+\.[^\s]+)$/i
const SAFE_OPENABLE_URL_REGEX = /^(https?:\/\/|mailto:|tel:)/i

export function isValidLinkUrl(rawUrl: string, allowRelativeLinks: boolean): boolean {
	const trimmed = rawUrl.trim()
	if (trimmed === "") {
		return false
	}
	if (DANGEROUS_PROTOCOL_REGEX.test(trimmed)) {
		return false
	}
	if (allowRelativeLinks) {
		return true
	}
	return true
}

export function normalizeLinkUrl(rawUrl: string, allowRelativeLinks: boolean): string {
	const trimmed = rawUrl.trim()
	if (trimmed === "" || DANGEROUS_PROTOCOL_REGEX.test(trimmed)) {
		return ""
	}
	if (isMailAddress(trimmed, false)) {
		return "mailto:" + trimmed
	}
	if (allowRelativeLinks || ALLOWED_EXPLICIT_PROTOCOL_REGEX.test(trimmed)) {
		return trimmed
	}
	return "https://" + trimmed
}

/**
 * Returns true if the given plain-text string is a single clean URL suitable for
 * turning a non-collapsed text selection into a hyperlink on paste.
 */
export function isPasteableUrl(text: string): boolean {
	const trimmed = text.trim()
	if (trimmed === "" || /\s/.test(trimmed)) {
		return false
	}
	if (DANGEROUS_PROTOCOL_REGEX.test(trimmed)) {
		return false
	}
	return PASTEABLE_URL_REGEX.test(trimmed)
}

export function isSafeOpenableUrl(url: string): boolean {
	return SAFE_OPENABLE_URL_REGEX.test(url.trim())
}
