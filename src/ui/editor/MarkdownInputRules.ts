export type BlockMarkdownMatch =
	| { kind: "heading"; level: 1 | 2 | 3 }
	| { kind: "ul" }
	| { kind: "ol" }
	| { kind: "blockquote" }
	| { kind: "codeblock" }
	| { kind: "hr" }

export interface InlineMarkdownMatch {
	tag: "B" | "I" | "S" | "CODE"
	/** Start index of the full markdown expression (including opening delimiter) within textBeforeCursor */
	matchStart: number
	/** End index (length of textBeforeCursor) */
	matchEnd: number
	/** Inner text to keep inside the formatted tag */
	content: string
}

export interface MarkdownLinkMatch {
	/** Start index of `[label](url)` within textBeforeCursor */
	matchStart: number
	/** End index (length of textBeforeCursor) */
	matchEnd: number
	/** Link display text */
	label: string
	/** Raw URL inside parentheses */
	rawUrl: string
}

const ZERO_WIDTH_SPACE = /\u200B/g

/**
 * Matches block-level Markdown prefixes typed at the start of a line before pressing Space or Enter.
 */
export function matchBlockMarkdownRule(blockText: string, trigger: "space" | "enter"): BlockMarkdownMatch | null {
	const text = blockText.replace(ZERO_WIDTH_SPACE, "").trimEnd()
	if (trigger === "enter") {
		if (text === "```") {
			return { kind: "codeblock" }
		}
		if (text === "---" || text === "***") {
			return { kind: "hr" }
		}
		return null
	}

	switch (text) {
		case "#":
			return { kind: "heading", level: 1 }
		case "##":
			return { kind: "heading", level: 2 }
		case "###":
			return { kind: "heading", level: 3 }
		case "-":
		case "*":
			return { kind: "ul" }
		case "1.":
			return { kind: "ol" }
		case ">":
			return { kind: "blockquote" }
		case "```":
			return { kind: "codeblock" }
		case "---":
		case "***":
			return { kind: "hr" }
		default:
			return null
	}
}

interface InlinePattern {
	tag: InlineMarkdownMatch["tag"]
	regex: RegExp
}

// Ordered from most specific (multi-char delimiters) to single-char delimiters.
// All patterns require a start-of-string or whitespace boundary before the opening delimiter
// and non-whitespace immediately inside the delimiters to avoid false positives (e.g. `2 * 3 * 4`, `foo_bar_baz`).
const INLINE_PATTERNS: ReadonlyArray<InlinePattern> = [
	{ tag: "CODE", regex: /(?:^|[\s(])(`([^`\s][^`]*?[^`\s]|[^`\s])`)$/ },
	{ tag: "B", regex: /(?:^|[\s(])(\*\*([^\s*][^*]*?[^\s*]|[^\s*])\*\*)$/ },
	{ tag: "S", regex: /(?:^|[\s(])(~~([^\s~][^~]*?[^\s~]|[^\s~])~~)$/ },
	{ tag: "I", regex: /(?:^|[\s(])(\*([^\s*][^*]*?[^\s*]|[^\s*])\*)$/ },
	{ tag: "I", regex: /(?:^|[\s(])(_([^\s_][^_]*?[^\s_]|[^\s_])_)$/ },
]

/**
 * Matches an inline Markdown pattern ending right at the cursor position (triggered on Space).
 */
export function matchInlineMarkdownRule(textBeforeCursor: string): InlineMarkdownMatch | null {
	const clean = textBeforeCursor.replace(ZERO_WIDTH_SPACE, "")
	if (clean.length < 3) {
		return null
	}

	for (const pattern of INLINE_PATTERNS) {
		const m = clean.match(pattern.regex)
		if (m && m[1] && m[2]) {
			const fullExpr = m[1]
			const content = m[2]
			const matchStart = textBeforeCursor.length - fullExpr.length
			if (matchStart >= 0 && textBeforeCursor.slice(matchStart) === fullExpr) {
				return {
					tag: pattern.tag,
					matchStart,
					matchEnd: textBeforeCursor.length,
					content,
				}
			}
		}
	}

	return null
}

// Matches `[label](url)` at the end of textBeforeCursor, excluding image syntax `![alt](url)`.
const MARKDOWN_LINK_REGEX = /(?:^|[\s(])(\[([^\]\n]+)\]\(([^)\s]+)\))$/

/**
 * Matches an inline Markdown hyperlink `[label](url)` ending right at the cursor position (triggered on Space).
 */
export function matchInlineMarkdownLink(textBeforeCursor: string): MarkdownLinkMatch | null {
	const clean = textBeforeCursor.replace(ZERO_WIDTH_SPACE, "")
	if (clean.length < 5) {
		return null
	}
	const match = clean.match(MARKDOWN_LINK_REGEX)
	if (!match || !match[1] || !match[2] || !match[3]) {
		return null
	}
	const fullExpr = match[1]
	const label = match[2].trim()
	const rawUrl = match[3].trim()
	if (!label || !rawUrl) {
		return null
	}
	const matchStart = textBeforeCursor.length - fullExpr.length
	if (matchStart < 0 || textBeforeCursor.slice(matchStart) !== fullExpr) {
		return null
	}
	// Avoid converting Markdown image syntax `![alt](src)` into a link
	if (matchStart > 0 && textBeforeCursor[matchStart - 1] === "!") {
		return null
	}
	return {
		matchStart,
		matchEnd: textBeforeCursor.length,
		label,
		rawUrl,
	}
}
