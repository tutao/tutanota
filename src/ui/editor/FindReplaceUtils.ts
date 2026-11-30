export interface FindOptions {
	caseSensitive?: boolean
}

export interface TextMatch {
	startNode: Text
	startOffset: number
	endNode: Text
	endOffset: number
}

export interface TextAreaMatch {
	start: number
	end: number
}

const BLOCK_TAGS = new Set([
	"ADDRESS",
	"ARTICLE",
	"ASIDE",
	"BLOCKQUOTE",
	"BR",
	"DD",
	"DIV",
	"DL",
	"DT",
	"FIGCAPTION",
	"FIGURE",
	"FOOTER",
	"H1",
	"H2",
	"H3",
	"H4",
	"H5",
	"H6",
	"HEADER",
	"HR",
	"LI",
	"MAIN",
	"NAV",
	"OL",
	"P",
	"PRE",
	"SECTION",
	"TABLE",
	"TBODY",
	"TD",
	"TFOOT",
	"TH",
	"THEAD",
	"TR",
	"UL",
])

const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT"])

interface TextSegment {
	node: Text
	start: number
	end: number
}

function collectTextGroups(root: HTMLElement): Text[][] {
	const groups: Text[][] = []
	let currentGroup: Text[] = []

	const flush = () => {
		if (currentGroup.length > 0) {
			groups.push(currentGroup)
			currentGroup = []
		}
	}

	const walk = (node: Node) => {
		if (node.nodeType === Node.TEXT_NODE) {
			const textNode = node as Text
			if (textNode.data.length > 0) {
				currentGroup.push(textNode)
			}
			return
		}
		if (node.nodeType !== Node.ELEMENT_NODE) {
			return
		}
		const el = node as Element
		if (SKIP_TAGS.has(el.nodeName)) {
			return
		}
		const isBlock = el !== root && BLOCK_TAGS.has(el.nodeName)
		if (isBlock) {
			flush()
		}
		for (let child = el.firstChild; child != null; child = child.nextSibling) {
			walk(child)
		}
		if (isBlock) {
			flush()
		}
	}

	walk(root)
	flush()
	return groups
}

function findOffsetInSegments(segments: TextSegment[], flatOffset: number, isEnd: boolean): { node: Text; offset: number } | null {
	for (const seg of segments) {
		if (isEnd) {
			if (flatOffset > seg.start && flatOffset <= seg.end) {
				return { node: seg.node, offset: flatOffset - seg.start }
			}
		} else {
			if (flatOffset >= seg.start && flatOffset < seg.end) {
				return { node: seg.node, offset: flatOffset - seg.start }
			}
		}
	}
	return null
}

/**
 * Finds all non-overlapping text matches within `root`, supporting matches across
 * inline formatting boundaries (e.g. `<b>hel</b>lo`) without crossing block boundaries.
 */
export function findTextMatches(root: HTMLElement, query: string, options: FindOptions = {}): TextMatch[] {
	if (!query) {
		return []
	}
	const needle = options.caseSensitive ? query : query.toLowerCase()
	const matches: TextMatch[] = []

	for (const group of collectTextGroups(root)) {
		const segments: TextSegment[] = []
		let combined = ""
		for (const node of group) {
			const start = combined.length
			combined += node.data
			segments.push({ node, start, end: combined.length })
		}
		const haystack = options.caseSensitive ? combined : combined.toLowerCase()
		let searchFrom = 0
		while (searchFrom <= haystack.length - needle.length) {
			const idx = haystack.indexOf(needle, searchFrom)
			if (idx === -1) {
				break
			}
			const startPos = findOffsetInSegments(segments, idx, false)
			const endPos = findOffsetInSegments(segments, idx + needle.length, true)
			if (startPos && endPos) {
				matches.push({
					startNode: startPos.node,
					startOffset: startPos.offset,
					endNode: endPos.node,
					endOffset: endPos.offset,
				})
			}
			searchFrom = idx + Math.max(1, needle.length)
		}
	}

	return matches
}

export function createMatchRange(match: TextMatch): Range {
	const range = document.createRange()
	range.setStart(match.startNode, match.startOffset)
	range.setEnd(match.endNode, match.endOffset)
	return range
}

/**
 * Replaces a single TextMatch in-place while preserving surrounding inline formatting
 * when the match lives inside a single text node.
 */
export function replaceTextMatch(match: TextMatch, replacement: string): Range {
	const range = document.createRange()
	if (match.startNode === match.endNode) {
		const node = match.startNode
		const before = node.data.slice(0, match.startOffset)
		const after = node.data.slice(match.endOffset)
		node.data = before + replacement + after
		const endOffset = before.length + replacement.length
		range.setStart(node, endOffset)
		range.collapse(true)
		return range
	}

	const matchRange = createMatchRange(match)
	matchRange.deleteContents()
	const inserted = document.createTextNode(replacement)
	matchRange.insertNode(inserted)
	range.setStart(inserted, inserted.data.length)
	range.collapse(true)
	return range
}

/**
 * Replaces all matches in `root` in reverse document order so earlier offsets stay valid.
 */
export function replaceAllTextMatches(root: HTMLElement, query: string, replacement: string, options: FindOptions = {}): number {
	const matches = findTextMatches(root, query, options)
	for (let i = matches.length - 1; i >= 0; i--) {
		replaceTextMatch(matches[i], replacement)
	}
	return matches.length
}

export function findTextAreaMatches(text: string, query: string, options: FindOptions = {}): TextAreaMatch[] {
	if (!query) {
		return []
	}
	const haystack = options.caseSensitive ? text : text.toLowerCase()
	const needle = options.caseSensitive ? query : query.toLowerCase()
	const matches: TextAreaMatch[] = []
	let pos = 0
	while (pos <= haystack.length - needle.length) {
		const idx = haystack.indexOf(needle, pos)
		if (idx === -1) {
			break
		}
		matches.push({ start: idx, end: idx + needle.length })
		pos = idx + Math.max(1, needle.length)
	}
	return matches
}

export function replaceAllInString(text: string, query: string, replacement: string, options: FindOptions = {}): { value: string; count: number } {
	const matches = findTextAreaMatches(text, query, options)
	if (matches.length === 0) {
		return { value: text, count: 0 }
	}
	let out = ""
	let cursor = 0
	for (const match of matches) {
		out += text.slice(cursor, match.start) + replacement
		cursor = match.end
	}
	out += text.slice(cursor)
	return { value: out, count: matches.length }
}

const FIND_HIGHLIGHT_NAME = "tuta-editor-find"
const FIND_ACTIVE_HIGHLIGHT_NAME = "tuta-editor-find-active"

type HighlightRegistry = {
	set(name: string, highlight: unknown): void
	delete(name: string): void
}

function getHighlightRegistry(): { registry: HighlightRegistry; HighlightCtor: new (...ranges: Range[]) => unknown } | null {
	const css = (globalThis as unknown as { CSS?: { highlights?: HighlightRegistry } }).CSS
	const HighlightCtor = (globalThis as unknown as { Highlight?: new (...ranges: Range[]) => unknown }).Highlight
	if (css?.highlights && typeof HighlightCtor === "function") {
		return { registry: css.highlights, HighlightCtor }
	}
	return null
}

/**
 * Highlights matches using the CSS Custom Highlight API when supported (zero DOM mutation,
 * so highlight markup can never leak into sanitized email HTML).
 */
export function applyCssHighlights(matches: ReadonlyArray<TextMatch>, activeIndex: number): void {
	const api = getHighlightRegistry()
	if (!api) {
		return
	}
	if (matches.length === 0) {
		clearCssHighlights()
		return
	}
	const allRanges: Range[] = []
	let activeRange: Range | null = null
	for (let i = 0; i < matches.length; i++) {
		const range = createMatchRange(matches[i])
		if (i === activeIndex) {
			activeRange = range
		} else {
			allRanges.push(range)
		}
	}
	if (allRanges.length > 0) {
		api.registry.set(FIND_HIGHLIGHT_NAME, new api.HighlightCtor(...allRanges))
	} else {
		api.registry.delete(FIND_HIGHLIGHT_NAME)
	}
	if (activeRange) {
		api.registry.set(FIND_ACTIVE_HIGHLIGHT_NAME, new api.HighlightCtor(activeRange))
	} else {
		api.registry.delete(FIND_ACTIVE_HIGHLIGHT_NAME)
	}
}

export function clearCssHighlights(): void {
	const api = getHighlightRegistry()
	if (!api) {
		return
	}
	api.registry.delete(FIND_HIGHLIGHT_NAME)
	api.registry.delete(FIND_ACTIVE_HIGHLIGHT_NAME)
}
