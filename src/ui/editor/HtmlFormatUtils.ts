const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"])

const BLOCK_TAGS = new Set([
	"address",
	"article",
	"aside",
	"blockquote",
	"div",
	"dl",
	"dt",
	"dd",
	"figcaption",
	"figure",
	"footer",
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"header",
	"hr",
	"li",
	"main",
	"nav",
	"ol",
	"p",
	"pre",
	"section",
	"table",
	"tbody",
	"td",
	"tfoot",
	"th",
	"thead",
	"tr",
	"ul",
])

const PRESERVE_WHITESPACE_TAGS = new Set(["pre", "textarea", "script", "style"])

const INDENT_UNIT = "  "

/**
 * Pretty-prints an HTML snippet with consistent 2-space indentation for block elements
 * while keeping inline elements and `<pre>` content intact.
 */
export function formatHtmlSource(html: string): string {
	const trimmed = html.trim()
	if (!trimmed) {
		return ""
	}

	const tokens = trimmed.match(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|[^<]+/g)
	if (!tokens) {
		return trimmed
	}

	const lines: string[] = []
	let currentLine = ""
	let indent = 0
	let preserveDepth = 0

	const flushLine = () => {
		if (currentLine.length > 0) {
			lines.push(currentLine)
			currentLine = ""
		}
	}

	const ensureIndent = () => {
		if (currentLine.length === 0) {
			currentLine = INDENT_UNIT.repeat(Math.max(0, indent))
		}
	}

	for (const token of tokens) {
		if (preserveDepth > 0) {
			const closeMatch = /^<\/([a-zA-Z0-9-]+)\s*>$/.exec(token)
			if (closeMatch && PRESERVE_WHITESPACE_TAGS.has(closeMatch[1].toLowerCase())) {
				preserveDepth--
				currentLine += token
				if (preserveDepth === 0) {
					flushLine()
				}
			} else {
				const openMatch = /^<([a-zA-Z0-9-]+)(?:\s[^>]*)?>$/.exec(token)
				if (openMatch && !token.endsWith("/>") && PRESERVE_WHITESPACE_TAGS.has(openMatch[1].toLowerCase())) {
					preserveDepth++
				}
				currentLine += token
			}
			continue
		}

		if (token.startsWith("<!--")) {
			flushLine()
			lines.push(INDENT_UNIT.repeat(Math.max(0, indent)) + token)
			continue
		}

		if (token.startsWith("</")) {
			const match = /^<\/([a-zA-Z0-9-]+)\s*>$/.exec(token)
			const tag = match ? match[1].toLowerCase() : ""
			if (BLOCK_TAGS.has(tag)) {
				indent = Math.max(0, indent - 1)
				flushLine()
				lines.push(INDENT_UNIT.repeat(indent) + token)
			} else {
				ensureIndent()
				currentLine += token
			}
			continue
		}

		if (token.startsWith("<")) {
			const match = /^<([a-zA-Z0-9-]+)/.exec(token)
			const tag = match ? match[1].toLowerCase() : ""
			const isSelfClosing = token.endsWith("/>") || VOID_TAGS.has(tag)

			if (PRESERVE_WHITESPACE_TAGS.has(tag) && !isSelfClosing) {
				flushLine()
				currentLine = INDENT_UNIT.repeat(Math.max(0, indent)) + token
				preserveDepth++
				continue
			}

			if (BLOCK_TAGS.has(tag)) {
				flushLine()
				lines.push(INDENT_UNIT.repeat(Math.max(0, indent)) + token)
				if (!isSelfClosing) {
					indent++
				}
			} else {
				ensureIndent()
				currentLine += token
			}
			continue
		}

		// Plain text token
		const collapsed = token.replace(/\s*\n\s*/g, " ")
		if (collapsed.trim() === "") {
			if (currentLine.trim().length > 0 && !currentLine.endsWith(" ")) {
				currentLine += " "
			}
			continue
		}
		ensureIndent()
		currentLine += currentLine.trim().length === 0 ? collapsed.trimStart() : collapsed
	}

	flushLine()
	return lines.map((line) => line.replace(/[ \t]+$/, "")).join("\n")
}

export interface TextAreaIndentResult {
	value: string
	selectionStart: number
	selectionEnd: number
}

/**
 * Applies Tab / Shift+Tab 2-space indentation to a textarea's current cursor or multi-line selection.
 */
export function applyTextAreaIndent(value: string, selectionStart: number, selectionEnd: number, outdent: boolean): TextAreaIndentResult {
	if (!outdent && selectionStart === selectionEnd) {
		const nextValue = value.slice(0, selectionStart) + INDENT_UNIT + value.slice(selectionEnd)
		const caret = selectionStart + INDENT_UNIT.length
		return { value: nextValue, selectionStart: caret, selectionEnd: caret }
	}

	const lineStart = value.lastIndexOf("\n", Math.max(0, selectionStart - 1)) + 1
	const endBoundary = value.indexOf("\n", selectionEnd)
	const lineEnd = endBoundary === -1 ? value.length : endBoundary
	const block = value.slice(lineStart, lineEnd)
	const lines = block.split("\n")

	let firstLineDelta = 0
	let totalDelta = 0
	const updated = lines.map((line, idx) => {
		if (outdent) {
			if (line.startsWith(INDENT_UNIT)) {
				if (idx === 0) firstLineDelta = -INDENT_UNIT.length
				totalDelta -= INDENT_UNIT.length
				return line.slice(INDENT_UNIT.length)
			}
			if (line.startsWith("\t") || line.startsWith(" ")) {
				if (idx === 0) firstLineDelta = -1
				totalDelta -= 1
				return line.slice(1)
			}
			return line
		} else {
			if (idx === 0) firstLineDelta = INDENT_UNIT.length
			totalDelta += INDENT_UNIT.length
			return INDENT_UNIT + line
		}
	})

	const nextValue = value.slice(0, lineStart) + updated.join("\n") + value.slice(lineEnd)
	const nextStart = Math.max(lineStart, selectionStart + firstLineDelta)
	const nextEnd = Math.max(nextStart, selectionEnd + totalDelta)
	return { value: nextValue, selectionStart: nextStart, selectionEnd: nextEnd }
}

export function normalizeHexColor(color: string | null | undefined): string | null {
	if (!color) {
		return null
	}
	const trimmed = color.trim().toLowerCase()
	if (trimmed.startsWith("#")) {
		if (trimmed.length === 4) {
			return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
		}
		return trimmed
	}
	const rgbMatch = trimmed.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/)
	if (rgbMatch) {
		const toHex = (n: string) =>
			Math.max(0, Math.min(255, parseInt(n, 10)))
				.toString(16)
				.padStart(2, "0")
		return `#${toHex(rgbMatch[1])}${toHex(rgbMatch[2])}${toHex(rgbMatch[3])}`
	}
	return trimmed
}

export function isValidHexColor(color: string): boolean {
	return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.trim())
}
