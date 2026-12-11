// NO dependencies on purpose: used by the main thread(export) and by desktop(EML parser), see ImportProgressAction.

/** header to mark e-mails as drafts. */
export const TUTA_DRAFT_HEADER = "X-Tuta-Draft"

/**
 * Check if headers indicate a draft eml:
 * Tuta (X-Tuta-Draft: 1), Outlook/Exchange (X-Unsent: 1), Thunderbird (X-Mozilla-Draft-Info), Apple Mail (X-Uniform-Type-Identifier: com.apple.mail-draft)
 * and Gmail takeout (a "Drafts" label in X-Gmail-Labels).
 * @param headers Header array from postal-mime interpreted as readonly array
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
