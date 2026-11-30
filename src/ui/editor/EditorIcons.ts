import m, { Children, Component, Vnode } from "mithril"
import { ButtonColor, getColors } from "../base/Button.js"
import { IconSize } from "../base/Icon.js"
import { px, size } from "../size"

export const enum EditorIcons {
	Undo = "Undo",
	Redo = "Redo",
	Strikethrough = "Strikethrough",
	TextColor = "TextColor",
	HighlightColor = "HighlightColor",
	Blockquote = "Blockquote",
	Indent = "Indent",
	Outdent = "Outdent",
	HorizontalRule = "HorizontalRule",
	Subscript = "Subscript",
	Superscript = "Superscript",
	CodeBlock = "CodeBlock",
	DirectionLtr = "DirectionLtr",
	DirectionRtl = "DirectionRtl",
	FontFamily = "FontFamily",
	Table = "Table",
	ExpandWindow = "ExpandWindow",
	DockWindow = "DockWindow",
}

export const EditorIconsSvg: Readonly<Record<EditorIcons, string>> = Object.freeze({
	Undo: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M12.5 8c-2.65 0-5.05.99-6.9 2.6L2 7v9h9l-3.62-3.62c1.39-1.16 3.16-1.88 5.12-1.88 3.54 0 6.55 2.31 7.6 5.5l2.37-.78C21.08 11.03 17.15 8 12.5 8z"/></svg>`,
	Redo: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M18.4 10.6C16.55 8.99 14.15 8 11.5 8c-4.65 0-8.58 3.03-9.96 7.22L3.9 16c1.05-3.19 4.05-5.5 7.6-5.5 1.95 0 3.73.72 5.12 1.88L13 16h9V7l-3.6 3.6z"/></svg>`,
	Strikethrough: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M10 19h4v-3h-4v3zM5 4v3h5v3h4V7h5V4H5zM3 14h18v-2H3v2z"/></svg>`,
	TextColor: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M11 3L5.5 17h2.25l1.12-3h6.25l1.12 3h2.25L13 3h-2zm-1.38 9L12 5.67 14.38 12H9.62z"/></svg>`,
	HighlightColor: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M15.24 2.75l-7.8 7.8a1.5 1.5 0 0 0-.38.68l-1.01 4.04-2.05 2.05V20h2.68l2.05-2.05 4.04-1.01a1.5 1.5 0 0 0 .68-.38l7.8-7.8a1.5 1.5 0 0 0 0-2.12l-3.89-3.89a1.5 1.5 0 0 0-2.12 0zm-4.53 12.1l-2.83.71.71-2.83 6.55-6.55 2.12 2.12-6.55 6.55z"/></svg>`,
	Blockquote: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M6 17h3l2-4V7H5v6h3l-2 4zm8 0h3l2-4V7h-6v6h3l-2 4z"/></svg>`,
	Indent: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M3 21h18v-2H3v2zM3 8v8l4-4-4-4zm8 9h10v-2H11v2zM3 3v2h18V3H3zm8 6h10V7H11v2zm0 4h10v-2H11v2z"/></svg>`,
	Outdent: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M11 17h10v-2H11v2zm-8-5l4 4V8l-4 4zm0 9h18v-2H3v2zM3 3v2h18V3H3zm8 6h10V7H11v2zm0 4h10v-2H11v2z"/></svg>`,
	HorizontalRule: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 11h16v2H4z"/></svg>`,
	Subscript: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M22 18h-2v1h3v1h-4v-2c0-.55.45-1 1-1h2v-1h-3v-1h3c.55 0 1 .45 1 1v1c0 .55-.45 1-1 1zM5.88 18h2.66l3.4-5.42h.12l3.4 5.42h2.66l-4.65-7.27L17.81 4h-2.68l-3.07 4.99h-.12L8.85 4H6.19l4.32 6.73L5.88 18z"/></svg>`,
	Superscript: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M22 7h-2v1h3v1h-4V7c0-.55.45-1 1-1h2V5h-3V4h3c.55 0 1 .45 1 1v1c0 .55-.45 1-1 1zM5.88 20h2.66l3.4-5.42h.12l3.4 5.42h2.66l-4.65-7.27L17.81 6h-2.68l-3.07 4.99h-.12L8.85 6H6.19l4.32 6.73L5.88 20z"/></svg>`,
	CodeBlock: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v12h14V6H5zm4.7 3.3L7 12l2.7 2.7-1.4 1.4L4.2 12l4.1-4.1 1.4 1.4zm4.6 0l1.4-1.4 4.1 4.1-4.1 4.1-1.4-1.4L17 12l-2.7-2.7z"/></svg>`,
	DirectionLtr: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9 10v5h2V4h2v11h2V4h2V2H9C6.79 2 5 3.79 5 6s1.79 4 4 4zm12 8l-4-4v3H5v2h12v3l4-4z"/></svg>`,
	DirectionRtl: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M10 10v5h2V4h2v11h2V4h2V2h-8C7.79 2 6 3.79 6 6s1.79 4 4 4zm-2 7v-3l-4 4 4 4v-3h12v-2H8z"/></svg>`,
	FontFamily: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M9.93 13.5h4.14L12 7.98 9.93 13.5zM20 2H4c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-4.05 16.5l-1.14-3H9.17l-1.12 3H5.96l5.11-13h1.86l5.11 13h-2.09z"/></svg>`,
	Table: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v3h16V6H4zm0 5v3h7v-3H4zm9 0v3h7v-3h-7zm-9 5v2h7v-2H4zm9 0v2h7v-2h-7z"/></svg>`,
	ExpandWindow: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M14 4h6v6h-2V7.41l-4.29 4.3-1.42-1.42L16.59 6H14V4zM10 20H4v-6h2v2.59l4.29-4.3 1.42 1.42L7.41 18H10v2z"/></svg>`,
	DockWindow: `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M19.29 3.29L15 7.59V5h-2v6h6V9h-2.59l4.3-4.29-1.42-1.42zM5 13v2h2.59l-4.3 4.29 1.42 1.42L9 16.41V19h2v-6H5z"/></svg>`,
})

export interface EditorIconAttrs {
	icon: EditorIcons
	size?: IconSize
	colors?: ButtonColor
	style?: Record<string, string>
	class?: string
	indicatorColor?: string | null
}

function iconPx(iconSize?: IconSize): number {
	switch (iconSize) {
		case IconSize.PX12:
			return size.icon_12
		case IconSize.PX20:
			return size.icon_20
		case IconSize.PX24:
			return size.icon_24
		case IconSize.PX32:
			return size.icon_32
		default:
			return size.icon_24
	}
}

export class EditorIcon implements Component<EditorIconAttrs> {
	view({ attrs }: Vnode<EditorIconAttrs>): Children {
		const dimension = px(iconPx(attrs.size))
		const fill = attrs.style?.fill ?? getColors(attrs.colors ?? ButtonColor.Content).button
		const svg = EditorIconsSvg[attrs.icon]
		const iconEl = m(
			"span.icon.center-h.rel",
			{
				class: attrs.class,
				style: {
					display: "inline-flex",
					"align-items": "center",
					"justify-content": "center",
					width: dimension,
					height: dimension,
					fill,
					...attrs.style,
				},
				"aria-hidden": "true",
			},
			[
				m.trust(svg),
				attrs.indicatorColor !== undefined
					? m(".rich-text-color-indicator", {
							style: {
								"background-color": attrs.indicatorColor ?? fill,
							},
						})
					: null,
			],
		)
		return iconEl
	}
}
