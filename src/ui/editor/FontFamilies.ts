export interface FontFamilyOption {
	label: string
	value: string | null
}

export const FONT_FAMILIES: ReadonlyArray<FontFamilyOption> = Object.freeze([
	{ label: "Default", value: null },
	{ label: "Sans Serif", value: "Arial, Helvetica, sans-serif" },
	{ label: "Serif", value: 'Georgia, "Times New Roman", serif' },
	{ label: "Monospace", value: '"Courier New", Courier, monospace' },
	{ label: "Verdana", value: "Verdana, Geneva, sans-serif" },
	{ label: "Tahoma", value: "Tahoma, Geneva, sans-serif" },
	{ label: "Trebuchet MS", value: '"Trebuchet MS", Helvetica, sans-serif' },
])
