// This module has no dependencies on purpose: it is used by the export (main thread) and by the EML parser (desktop), see ImportProgressAction.

/** Written by the Tuta EML export for mails that are drafts, so that they can be imported as drafts again. */
export const TUTA_DRAFT_HEADER = "X-Tuta-Draft"

/**
 * Whether the headers of an .eml mail say that the mail is a draft. Known markers:
 * Tuta (X-Tuta-Draft: 1), Outlook/Exchange (X-Unsent: 1), Thunderbird (X-Mozilla-Draft-Info), Apple Mail (X-Uniform-Type-Identifier: com.apple.mail-draft)
 * and Gmail takeout (a "Drafts" label in X-Gmail-Labels).
 * @param headers the keys are compared case-insensitively
 */
export function isDraftFromHeaders(headers: ReadonlyArray<{ key: string; value: string }>): boolean {
	return headers.some(({ key, value }) => {
		const trimmedValue = value.trim()
		switch (key.toLowerCase()) {
			case "x-tuta-draft":
			case "x-unsent":
				return trimmedValue === "1"
			case "x-mozilla-draft-info":
				return true
			case "x-uniform-type-identifier":
				return trimmedValue.toLowerCase() === "com.apple.mail-draft"
			case "x-gmail-labels":
				return trimmedValue.split(",").some((label) => label.trim() === "Drafts")
			default:
				return false
		}
	})
}
