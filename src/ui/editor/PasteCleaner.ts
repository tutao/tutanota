const STRIPPED_STYLE_PROPERTIES = new Set([
	"box-sizing",
	"caret-color",
	"orphans",
	"widows",
	"position",
	"top",
	"right",
	"bottom",
	"left",
	"z-index",
	"float",
	"clear",
	"overflow",
	"overflow-x",
	"overflow-y",
	"line-height",
	"letter-spacing",
	"word-spacing",
	"text-indent",
	"font-variant-ligatures",
	"font-variant-caps",
	"font-variant-numeric",
	"font-variant-east-asian",
	"font-variant-alternates",
	"font-variant-position",
	"text-size-adjust",
	"outline",
	"outline-color",
	"outline-style",
	"outline-width",
	"box-shadow",
	"text-shadow",
	"cursor",
	"user-select",
	"pointer-events",
])

const MARGIN_PADDING_PROPS = new Set([
	"margin",
	"margin-top",
	"margin-right",
	"margin-bottom",
	"margin-left",
	"padding",
	"padding-top",
	"padding-right",
	"padding-bottom",
	"padding-left",
])

const BORDER_PROPS = new Set([
	"border",
	"border-top",
	"border-right",
	"border-bottom",
	"border-left",
	"border-color",
	"border-style",
	"border-width",
	"border-radius",
])

const SIZE_PROPS = new Set(["width", "height", "min-width", "max-width", "min-height", "max-height"])

const IGNORED_BACKGROUND_VALUES = new Set(["transparent", "initial", "inherit", "none", "white", "#fff", "#ffffff", "rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"])

const DISALLOWED_PASTE_TAGS = new Set(["META", "LINK", "STYLE", "TITLE", "SCRIPT", "O:P"])

const TABLE_OR_QUOTE_TAGS = new Set(["TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "BLOCKQUOTE"])

function isIgnoredBackground(value: string): boolean {
	const normalized = value.trim().toLowerCase().replace(/\s+/g, " ")
	if (IGNORED_BACKGROUND_VALUES.has(normalized)) {
		return true
	}
	// Transparent rgba(..., 0)
	if (/^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0(?:\.0+)?\s*\)$/.test(normalized)) {
		return true
	}
	return false
}

function unwrapElement(el: Element): void {
	const parent = el.parentNode
	if (!parent) {
		return
	}
	while (el.firstChild) {
		parent.insertBefore(el.firstChild, el)
	}
	parent.removeChild(el)
}

function cleanElementStyles(el: HTMLElement): void {
	const style = el.style
	if (!style || style.length === 0) {
		return
	}
	const tag = el.nodeName
	const isTableOrQuote = TABLE_OR_QUOTE_TAGS.has(tag)
	const isMedia = tag === "IMG" || tag === "TABLE" || tag === "TD" || tag === "TH"
	const isCode = tag === "PRE" || tag === "CODE"
	const isIndented = el.classList.contains("tutanota_indented")

	const propsToRemove: string[] = []
	for (let i = 0; i < style.length; i++) {
		const prop = style.item(i)
		const lower = prop.toLowerCase()
		if (
			lower.startsWith("mso-") ||
			lower.startsWith("--") ||
			lower.startsWith("-webkit-") ||
			lower.startsWith("-moz-") ||
			STRIPPED_STYLE_PROPERTIES.has(lower)
		) {
			propsToRemove.push(prop)
			continue
		}
		if (!isCode && lower === "white-space") {
			propsToRemove.push(prop)
			continue
		}
		if (!isMedia && SIZE_PROPS.has(lower)) {
			propsToRemove.push(prop)
			continue
		}
		if (!isTableOrQuote && !isIndented && MARGIN_PADDING_PROPS.has(lower)) {
			propsToRemove.push(prop)
			continue
		}
		if (!isTableOrQuote && tag !== "HR" && BORDER_PROPS.has(lower)) {
			propsToRemove.push(prop)
			continue
		}
		if (lower === "background-color" || lower === "background") {
			const val = style.getPropertyValue(prop)
			if (isIgnoredBackground(val)) {
				propsToRemove.push(prop)
			}
		}
	}

	for (const prop of propsToRemove) {
		style.removeProperty(prop)
	}
	if (el.getAttribute("style")?.trim() === "") {
		el.removeAttribute("style")
	}
}

function cleanNodeTree(root: Node): void {
	// Snapshot children since we may unwrap or remove nodes during traversal
	const children = Array.from(root.childNodes)
	for (const child of children) {
		if (child.nodeType === Node.COMMENT_NODE) {
			child.parentNode?.removeChild(child)
			continue
		}
		if (child.nodeType !== Node.ELEMENT_NODE) {
			continue
		}
		const el = child as HTMLElement
		const tag = el.nodeName.toUpperCase()

		if (DISALLOWED_PASTE_TAGS.has(tag)) {
			el.parentNode?.removeChild(el)
			continue
		}

		// Clean children bottom-up before deciding whether to unwrap wrappers
		cleanNodeTree(el)

		// Google Docs wraps pasted content in <b id="docs-internal-guid-..." style="font-weight:normal">
		if (tag === "B") {
			const fw = el.style?.fontWeight?.trim().toLowerCase()
			if (fw === "normal" || fw === "400") {
				unwrapElement(el)
				continue
			}
		}

		// Strip Google Docs / Word / web noise attributes
		el.removeAttribute("id")
		for (const attr of Array.from(el.attributes)) {
			if (attr.name.toLowerCase().startsWith("data-")) {
				el.removeAttribute(attr.name)
			}
		}

		cleanElementStyles(el)

		// Unwrap redundant spans/fonts that no longer carry any meaningful attributes
		if ((tag === "SPAN" || tag === "FONT") && el.attributes.length === 0) {
			unwrapElement(el)
		}
	}
}

/**
 * Cleans pasted HTML fragments from Word, Google Docs, and web pages while preserving
 * semantic structure (headings, lists, tables, links, inline formatting, intentional colors).
 */
export function cleanPastedFragment(fragment: DocumentFragment): DocumentFragment {
	cleanNodeTree(fragment)
	return fragment
}
