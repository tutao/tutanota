import m from "mithril"
import { px } from "../size"
import { Icons } from "../base/icons/Icons"
import { IconButton } from "../base/IconButton.js"
import { ButtonSize } from "../base/ButtonSize.js"
import { lang, TranslationKey } from "../utils/LanguageViewModel"
import { canMergeCellDown, canMergeCellRight, canSplitCell, getTableCellBackground, isTableHeaderRow, TABLE_CELL_SHADING_COLORS } from "./TableUtils.js"
import { normalizeHexColor } from "./HtmlFormatUtils.js"

export interface TablePopoverActions {
	onAddRowBelow: (cell: HTMLTableCellElement) => void
	onAddColumnAfter: (cell: HTMLTableCellElement) => void
	onDeleteRow: (cell: HTMLTableCellElement) => void
	onDeleteColumn: (cell: HTMLTableCellElement) => void
	onMergeRight: (cell: HTMLTableCellElement) => void
	onMergeDown: (cell: HTMLTableCellElement) => void
	onSplitCell: (cell: HTMLTableCellElement) => void
	onToggleHeaderRow: (cell: HTMLTableCellElement) => void
	onSetCellBackground: (cell: HTMLTableCellElement, color: string | null) => void
	onDeleteTable: (cell: HTMLTableCellElement) => void
}

/**
 * Lightweight non-modal floating contextual toolbar anchored above the active `<table>`
 * while the cursor is inside a table cell.
 */
export class TablePopoverController {
	private portal: HTMLElement | null = null
	private activeCell: HTMLTableCellElement | null = null

	private readonly handleViewportChange = () => {
		if (!this.activeCell) {
			return
		}
		if (!this.activeCell.isConnected) {
			this.hide()
			return
		}
		this.render()
	}

	constructor(private readonly actions: TablePopoverActions) {}

	isVisible(): boolean {
		return this.activeCell != null && this.portal != null
	}

	show(cell: HTMLTableCellElement): void {
		this.activeCell = cell
		if (!this.portal) {
			this.portal = document.createElement("div")
			this.portal.className = "rich-text-table-popover-portal"
			document.body.appendChild(this.portal)
			window.addEventListener("scroll", this.handleViewportChange, true)
			window.visualViewport?.addEventListener("resize", this.handleViewportChange)
			window.visualViewport?.addEventListener("scroll", this.handleViewportChange)
		}
		this.render()
	}

	hide(): void {
		this.activeCell = null
		if (this.portal) {
			m.render(this.portal, null)
			this.portal.remove()
			this.portal = null
			window.removeEventListener("scroll", this.handleViewportChange, true)
			window.visualViewport?.removeEventListener("resize", this.handleViewportChange)
			window.visualViewport?.removeEventListener("scroll", this.handleViewportChange)
		}
	}

	private render(): void {
		if (!this.portal || !this.activeCell) {
			return
		}
		const cell = this.activeCell
		const table = cell.closest("table")
		if (!table || !table.isConnected) {
			this.hide()
			return
		}

		const rect = table.getBoundingClientRect()
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const maxWidth = Math.min(540, viewportWidth - 16)
		const estimatedHeight = 40
		const left = Math.max(8, Math.min(rect.left, viewportWidth - maxWidth - 8))
		const openBelow = rect.top - estimatedHeight - 8 < 8 && rect.bottom + estimatedHeight + 8 <= viewportHeight
		const top = openBelow ? rect.bottom + 6 : Math.max(8, rect.top - estimatedHeight - 6)

		const headerActive = isTableHeaderRow(cell)
		const mergeRight = canMergeCellRight(cell)
		const mergeDown = canMergeCellDown(cell)
		const split = canSplitCell(cell)
		const activeBg = normalizeHexColor(getTableCellBackground(cell))

		const pillBtn = (text: string, labelKey: TranslationKey, onclick: () => void, selected: boolean = false) =>
			m(
				"button.rich-text-table-bar-btn.state-bg",
				{
					type: "button",
					class: selected ? "selected" : "",
					"aria-label": lang.get(labelKey),
					title: lang.get(labelKey),
					onclick: (e: MouseEvent) => {
						e.preventDefault()
						e.stopPropagation()
						onclick()
					},
				},
				text,
			)

		m.render(
			this.portal,
			m(
				".rich-text-table-popover.elevated-bg.dropdown-shadow.flex.items-center",
				{
					role: "toolbar",
					"aria-label": lang.get("editorTableOptions_label"),
					onmousedown: (e: MouseEvent) => e.preventDefault(),
					style: {
						position: "fixed",
						left: px(left),
						top: px(top),
						"max-width": px(maxWidth),
					},
				},
				[
					pillBtn("+Row", "editorTableInsertRowBelow_action", () => this.actions.onAddRowBelow(cell)),
					pillBtn("+Col", "editorTableInsertColumnRight_action", () => this.actions.onAddColumnAfter(cell)),
					pillBtn("−Row", "editorTableDeleteRow_action", () => this.actions.onDeleteRow(cell)),
					pillBtn("−Col", "editorTableDeleteColumn_action", () => this.actions.onDeleteColumn(cell)),
					mergeRight || mergeDown || split ? m(".rich-text-toolbar-divider") : null,
					mergeRight ? pillBtn("Merge →", "editorTableMergeRight_action", () => this.actions.onMergeRight(cell)) : null,
					mergeDown ? pillBtn("Merge ↓", "editorTableMergeDown_action", () => this.actions.onMergeDown(cell)) : null,
					split ? pillBtn("Split", "editorTableSplitCell_action", () => this.actions.onSplitCell(cell)) : null,
					m(".rich-text-toolbar-divider"),
					pillBtn("TH", "editorTableHeaderRow_action", () => this.actions.onToggleHeaderRow(cell), headerActive),
					m(".rich-text-toolbar-divider"),
					m(
						".rich-text-table-swatches.flex.items-center",
						{
							"aria-label": lang.get("editorTableCellShading_label"),
						},
						[
							m("button.rich-text-table-swatch.rich-text-table-swatch-clear", {
								type: "button",
								title: lang.get("editorTableClearShading_action"),
								"aria-label": lang.get("editorTableClearShading_action"),
								class: activeBg == null ? "selected" : "",
								onclick: (e: MouseEvent) => {
									e.preventDefault()
									e.stopPropagation()
									this.actions.onSetCellBackground(cell, null)
								},
							}),
							...TABLE_CELL_SHADING_COLORS.map((swatch) => {
								const selected = activeBg === normalizeHexColor(swatch.value)
								return m("button.rich-text-table-swatch", {
									type: "button",
									title: swatch.name,
									"aria-label": swatch.name,
									class: selected ? "selected" : "",
									style: { "background-color": swatch.value },
									onclick: (e: MouseEvent) => {
										e.preventDefault()
										e.stopPropagation()
										this.actions.onSetCellBackground(cell, swatch.value)
									},
								})
							}),
						],
					),
					m(".rich-text-toolbar-divider"),
					m(IconButton, {
						label: "editorTableDelete_action",
						icon: Icons.TrashOutline,
						size: ButtonSize.Compact,
						click: (e) => {
							e.stopPropagation()
							this.hide()
							this.actions.onDeleteTable(cell)
						},
					}),
				],
			),
		)
	}
}
