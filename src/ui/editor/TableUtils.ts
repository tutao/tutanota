import { px } from "../size"

const DEFAULT_CELL_STYLE = "border: 1px solid #d0d5dd; padding: 8px 10px; vertical-align: top;"
const DEFAULT_TABLE_STYLE = "border-collapse: collapse; width: 100%; margin: 10px 0;"
const MIN_COL_WIDTH_PX = 36
const MIN_ROW_HEIGHT_PX = 28
const RESIZE_EDGE_THRESHOLD_PX = 5
const RESIZE_EDGE_TOUCH_THRESHOLD_PX = 12

function isPointerEvent(e: PointerEvent | MouseEvent): e is PointerEvent {
	return "pointerId" in e && typeof e.pointerId === "number"
}

export function createTableHtml(rows: number, cols: number): string {
	const safeRows = Math.max(1, Math.min(20, Math.floor(rows)))
	const safeCols = Math.max(1, Math.min(12, Math.floor(cols)))
	const rowHtml: string[] = []
	for (let r = 0; r < safeRows; r++) {
		const cells: string[] = []
		for (let c = 0; c < safeCols; c++) {
			cells.push(`<td style="${DEFAULT_CELL_STYLE}"><br></td>`)
		}
		rowHtml.push(`<tr>${cells.join("")}</tr>`)
	}
	return `<table style="${DEFAULT_TABLE_STYLE}"><tbody>${rowHtml.join("")}</tbody></table><div dir="auto"><br></div>`
}

export function findActiveTableCell(node: Node | null, root: HTMLElement | null): HTMLTableCellElement | null {
	if (!node || !root) {
		return null
	}
	let current: Node | null = node
	while (current && current !== root) {
		if (current instanceof HTMLElement && (current.nodeName === "TD" || current.nodeName === "TH")) {
			return current as HTMLTableCellElement
		}
		current = current.parentNode
	}
	return null
}

function getTableRows(table: HTMLTableElement): HTMLTableRowElement[] {
	return Array.from(table.querySelectorAll("tr"))
}

function createStyledCell(tag: "td" | "th" = "td"): HTMLTableCellElement {
	const cell = document.createElement(tag)
	cell.setAttribute("style", DEFAULT_CELL_STYLE)
	cell.appendChild(document.createElement("br"))
	return cell
}

export interface TableGridCell {
	cell: HTMLTableCellElement
	startRow: number
	startCol: number
	rowSpan: number
	colSpan: number
}

export interface TableGrid {
	rows: HTMLTableRowElement[]
	rowCount: number
	colCount: number
	grid: Array<Array<TableGridCell | null>>
	cellMap: Map<HTMLTableCellElement, TableGridCell>
}

/**
 * Builds a 2D logical grid accounting for `rowSpan` and `colSpan` across all rows of `table`.
 */
export function buildTableGrid(table: HTMLTableElement): TableGrid {
	const rows = getTableRows(table)
	const grid: Array<Array<TableGridCell | null>> = rows.map(() => [])
	const cellMap = new Map<HTMLTableCellElement, TableGridCell>()
	let colCount = 0

	for (let r = 0; r < rows.length; r++) {
		let c = 0
		for (const cell of Array.from(rows[r].cells)) {
			while (grid[r][c] != null) {
				c++
			}
			const rowSpan = Math.max(1, Math.min(cell.rowSpan || 1, rows.length - r))
			const colSpan = Math.max(1, cell.colSpan || 1)
			const entry: TableGridCell = { cell, startRow: r, startCol: c, rowSpan, colSpan }
			cellMap.set(cell, entry)
			for (let dr = 0; dr < rowSpan; dr++) {
				for (let dc = 0; dc < colSpan; dc++) {
					grid[r + dr][c + dc] = entry
				}
			}
			c += colSpan
			colCount = Math.max(colCount, c)
		}
	}

	for (const row of grid) {
		while (row.length < colCount) {
			row.push(null)
		}
	}

	return { rows, rowCount: rows.length, colCount, grid, cellMap }
}

function findDomInsertionRefForCol(row: HTMLTableRowElement, gridRow: Array<TableGridCell | null>, targetCol: number): HTMLTableCellElement | null {
	for (let c = targetCol; c < gridRow.length; c++) {
		const entry = gridRow[c]
		if (entry && entry.cell.parentElement === row && entry.startCol >= targetCol) {
			return entry.cell
		}
	}
	return null
}

function hasVisibleCellContent(cell: HTMLTableCellElement): boolean {
	if (cell.querySelector("img, table, hr")) {
		return true
	}
	return (cell.textContent ?? "").replace(/\u200B/g, "").trim() !== ""
}

function appendCellContent(target: HTMLTableCellElement, source: HTMLTableCellElement, separator: "space" | "break"): void {
	if (!hasVisibleCellContent(source)) {
		return
	}
	if (!hasVisibleCellContent(target)) {
		while (target.firstChild) {
			target.removeChild(target.firstChild)
		}
	} else {
		// Remove trailing placeholder <br> before appending
		if (target.lastChild instanceof HTMLBRElement) {
			target.removeChild(target.lastChild)
		}
		if (separator === "break") {
			target.appendChild(document.createElement("br"))
		} else {
			target.appendChild(document.createTextNode(" "))
		}
	}
	while (source.firstChild) {
		target.appendChild(source.firstChild)
	}
	if (!target.firstChild) {
		target.appendChild(document.createElement("br"))
	}
}

export function canMergeCellRight(cell: HTMLTableCellElement): boolean {
	const table = cell.closest("table")
	if (!table) {
		return false
	}
	const { grid, colCount, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return false
	}
	const rightCol = info.startCol + info.colSpan
	if (rightCol >= colCount) {
		return false
	}
	const neighbor = grid[info.startRow][rightCol]
	return neighbor != null && neighbor.cell !== cell && neighbor.startRow === info.startRow && neighbor.rowSpan === info.rowSpan
}

export function mergeCellRight(cell: HTMLTableCellElement): HTMLTableCellElement | null {
	const table = cell.closest("table")
	if (!table) {
		return null
	}
	const { grid, colCount, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return null
	}
	const rightCol = info.startCol + info.colSpan
	if (rightCol >= colCount) {
		return null
	}
	const neighbor = grid[info.startRow][rightCol]
	if (!neighbor || neighbor.cell === cell || neighbor.startRow !== info.startRow || neighbor.rowSpan !== info.rowSpan) {
		return null
	}
	appendCellContent(cell, neighbor.cell, "space")
	cell.colSpan = info.colSpan + neighbor.colSpan
	neighbor.cell.remove()
	return cell
}

export function canMergeCellDown(cell: HTMLTableCellElement): boolean {
	const table = cell.closest("table")
	if (!table) {
		return false
	}
	const { grid, rowCount, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return false
	}
	const belowRow = info.startRow + info.rowSpan
	if (belowRow >= rowCount) {
		return false
	}
	const neighbor = grid[belowRow][info.startCol]
	return neighbor != null && neighbor.cell !== cell && neighbor.startCol === info.startCol && neighbor.colSpan === info.colSpan
}

export function mergeCellDown(cell: HTMLTableCellElement): HTMLTableCellElement | null {
	const table = cell.closest("table")
	if (!table) {
		return null
	}
	const { grid, rowCount, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return null
	}
	const belowRow = info.startRow + info.rowSpan
	if (belowRow >= rowCount) {
		return null
	}
	const neighbor = grid[belowRow][info.startCol]
	if (!neighbor || neighbor.cell === cell || neighbor.startCol !== info.startCol || neighbor.colSpan !== info.colSpan) {
		return null
	}
	appendCellContent(cell, neighbor.cell, "break")
	cell.rowSpan = info.rowSpan + neighbor.rowSpan
	neighbor.cell.remove()
	return cell
}

export function canSplitCell(cell: HTMLTableCellElement): boolean {
	return (cell.colSpan || 1) > 1 || (cell.rowSpan || 1) > 1
}

export function splitCell(cell: HTMLTableCellElement): HTMLTableCellElement | null {
	const table = cell.closest("table")
	if (!table || !canSplitCell(cell)) {
		return null
	}
	const { rows, grid, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return null
	}
	const tag: "td" | "th" = cell.nodeName === "TH" ? "th" : "td"
	cell.colSpan = 1
	cell.rowSpan = 1

	// Fill vacated horizontal slots on the starting row right after `cell`
	const startRowEl = rows[info.startRow]
	const afterOrigin = cell.nextSibling
	for (let dc = 1; dc < info.colSpan; dc++) {
		startRowEl.insertBefore(createStyledCell(tag), afterOrigin)
	}

	// Fill vacated slots on spanned rows below
	for (let dr = 1; dr < info.rowSpan; dr++) {
		const targetRowIdx = info.startRow + dr
		const targetRowEl = rows[targetRowIdx]
		const refCell = findDomInsertionRefForCol(targetRowEl, grid[targetRowIdx], info.startCol + info.colSpan)
		for (let dc = 0; dc < info.colSpan; dc++) {
			targetRowEl.insertBefore(createStyledCell(tag), refCell)
		}
	}

	return cell
}

export function addTableRow(cell: HTMLTableCellElement, position: "above" | "below"): HTMLTableRowElement | null {
	const table = cell.closest("table")
	const row = cell.parentElement as HTMLTableRowElement | null
	const parent = row?.parentElement
	if (!table || !row || !parent) {
		return null
	}
	const { rows, colCount, grid, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return null
	}

	const insertIdx = position === "above" ? info.startRow : info.startRow + info.rowSpan
	const newRow = document.createElement("tr")
	const expandedSpans = new Set<HTMLTableCellElement>()

	for (let c = 0; c < colCount; c++) {
		// Check if a cell from an earlier row spans across the insertion boundary
		const aboveEntry = insertIdx > 0 ? grid[insertIdx - 1][c] : null
		const belowEntry = insertIdx < rows.length ? grid[insertIdx][c] : null
		if (aboveEntry && belowEntry && aboveEntry.cell === belowEntry.cell) {
			if (!expandedSpans.has(aboveEntry.cell)) {
				aboveEntry.cell.rowSpan = aboveEntry.rowSpan + 1
				expandedSpans.add(aboveEntry.cell)
			}
			continue
		}
		newRow.appendChild(createStyledCell("td"))
	}

	const refRow = insertIdx < rows.length ? rows[insertIdx] : null
	if (refRow && refRow.parentElement) {
		refRow.parentElement.insertBefore(newRow, refRow)
	} else {
		parent.appendChild(newRow)
	}
	return newRow
}

export function deleteTableRow(cell: HTMLTableCellElement): HTMLTableCellElement | null {
	const row = cell.parentElement as HTMLTableRowElement | null
	const table = cell.closest("table")
	if (!row || !table) {
		return null
	}
	const { rows, colCount, grid, cellMap } = buildTableGrid(table)
	if (rows.length <= 1) {
		table.remove()
		return null
	}
	const info = cellMap.get(cell)
	const rowIndex = info ? info.startRow : rows.indexOf(row)
	const colIndex = info ? info.startCol : cell.cellIndex

	// Adjust any cells that span into or out of the deleted row
	const handled = new Set<HTMLTableCellElement>()
	for (let c = 0; c < colCount; c++) {
		const entry = grid[rowIndex][c]
		if (!entry || handled.has(entry.cell)) {
			continue
		}
		handled.add(entry.cell)
		if (entry.rowSpan > 1) {
			if (entry.startRow < rowIndex) {
				entry.cell.rowSpan = entry.rowSpan - 1
			} else if (entry.startRow === rowIndex && rowIndex + 1 < rows.length) {
				// Move the surviving portion of the row-spanning cell into the next row
				const nextRowEl = rows[rowIndex + 1]
				const refCell = findDomInsertionRefForCol(nextRowEl, grid[rowIndex + 1], entry.startCol + entry.colSpan)
				entry.cell.rowSpan = entry.rowSpan - 1
				nextRowEl.insertBefore(entry.cell, refCell)
			}
		}
	}

	rows[rowIndex].remove()
	const remainingRows = getTableRows(table)
	if (remainingRows.length === 0) {
		table.remove()
		return null
	}
	const targetRow = remainingRows[Math.min(rowIndex, remainingRows.length - 1)]
	return targetRow?.cells[Math.min(colIndex, targetRow.cells.length - 1)] ?? null
}

export function addTableColumn(cell: HTMLTableCellElement, position: "before" | "after"): HTMLTableCellElement | null {
	const table = cell.closest("table")
	if (!table) {
		return null
	}
	const { rows, grid, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return null
	}
	const insertCol = position === "before" ? info.startCol : info.startCol + info.colSpan
	const expandedSpans = new Set<HTMLTableCellElement>()
	let insertedInCurrentRow: HTMLTableCellElement | null = null

	for (let r = 0; r < rows.length; r++) {
		const leftEntry = insertCol > 0 ? grid[r][insertCol - 1] : null
		const rightEntry = insertCol < grid[r].length ? grid[r][insertCol] : null
		if (leftEntry && rightEntry && leftEntry.cell === rightEntry.cell) {
			if (!expandedSpans.has(leftEntry.cell)) {
				leftEntry.cell.colSpan = leftEntry.colSpan + 1
				expandedSpans.add(leftEntry.cell)
			}
			continue
		}
		const refEntry = rightEntry ?? leftEntry
		const tag: "td" | "th" = refEntry?.cell.nodeName === "TH" ? "th" : "td"
		const newCell = createStyledCell(tag)
		const refCell = findDomInsertionRefForCol(rows[r], grid[r], insertCol)
		rows[r].insertBefore(newCell, refCell)
		if (r === info.startRow) {
			insertedInCurrentRow = newCell
		}
	}

	return insertedInCurrentRow
}

export function deleteTableColumn(cell: HTMLTableCellElement): HTMLTableCellElement | null {
	const table = cell.closest("table")
	if (!table) {
		return null
	}
	const { rows, colCount, grid, cellMap } = buildTableGrid(table)
	const info = cellMap.get(cell)
	if (!info) {
		return null
	}
	if (colCount <= 1) {
		table.remove()
		return null
	}
	const targetCol = info.startCol
	const handled = new Set<HTMLTableCellElement>()

	for (let r = 0; r < rows.length; r++) {
		const entry = grid[r][targetCol]
		if (!entry || handled.has(entry.cell)) {
			continue
		}
		handled.add(entry.cell)
		if (entry.colSpan > 1) {
			entry.cell.colSpan = entry.colSpan - 1
		} else {
			entry.cell.remove()
		}
	}

	const currentRow = rows[info.startRow]
	if (currentRow && currentRow.cells.length > 0) {
		return currentRow.cells[Math.min(targetCol, currentRow.cells.length - 1)] ?? null
	}
	return table.querySelector("td, th") as HTMLTableCellElement | null
}

export function deleteTable(cell: HTMLTableCellElement): void {
	const table = cell.closest("table")
	table?.remove()
}

export const TABLE_CELL_SHADING_COLORS: ReadonlyArray<{ name: string; value: string }> = Object.freeze([
	{ name: "Light Gray", value: "#f2f4f7" },
	{ name: "Light Blue", value: "#e6f0ff" },
	{ name: "Light Green", value: "#e8f5e9" },
	{ name: "Light Yellow", value: "#fff8db" },
	{ name: "Light Red", value: "#fdecec" },
	{ name: "Light Purple", value: "#f3e8ff" },
])

export function isTableHeaderRow(cell: HTMLTableCellElement): boolean {
	const table = cell.closest("table")
	const firstRow = table?.querySelector("tr")
	if (!firstRow || firstRow.cells.length === 0) {
		return false
	}
	return Array.from(firstRow.cells).every((c) => c.nodeName === "TH")
}

export function toggleTableHeaderRow(cell: HTMLTableCellElement): HTMLTableCellElement | null {
	const table = cell.closest("table")
	const firstRow = table?.querySelector("tr")
	if (!table || !firstRow || firstRow.cells.length === 0) {
		return null
	}
	const makeHeader = !isTableHeaderRow(cell)
	const targetTag: "th" | "td" = makeHeader ? "th" : "td"
	let replacementForActiveCell: HTMLTableCellElement = cell

	for (const oldCell of Array.from(firstRow.cells)) {
		const newCell = document.createElement(targetTag)
		for (const attr of Array.from(oldCell.attributes)) {
			newCell.setAttribute(attr.name, attr.value)
		}
		if (makeHeader) {
			if (!newCell.style.backgroundColor) {
				newCell.style.backgroundColor = "#f2f4f7"
			}
			newCell.style.fontWeight = "600"
			newCell.style.textAlign = newCell.style.textAlign || "left"
		} else {
			if (newCell.style.backgroundColor === "rgb(242, 244, 247)" || newCell.style.backgroundColor === "#f2f4f7") {
				newCell.style.removeProperty("background-color")
			}
			newCell.style.removeProperty("font-weight")
		}
		while (oldCell.firstChild) {
			newCell.appendChild(oldCell.firstChild)
		}
		oldCell.replaceWith(newCell)
		if (oldCell === cell) {
			replacementForActiveCell = newCell
		}
	}

	return replacementForActiveCell
}

export function setTableCellBackground(cell: HTMLTableCellElement, color: string | null): void {
	if (color) {
		cell.style.backgroundColor = color
	} else {
		cell.style.removeProperty("background-color")
	}
}

export function getTableCellBackground(cell: HTMLTableCellElement): string | null {
	return cell.style.backgroundColor || null
}

export function getAdjacentTableCell(cell: HTMLTableCellElement, direction: "next" | "previous"): HTMLTableCellElement | null {
	const table = cell.closest("table")
	if (!table) {
		return null
	}
	const allCells = Array.from(table.querySelectorAll<HTMLTableCellElement>("td, th"))
	const idx = allCells.indexOf(cell)
	if (idx === -1) {
		return null
	}
	return direction === "next" ? (allCells[idx + 1] ?? null) : (allCells[idx - 1] ?? null)
}

export interface TableResizeCallbacks {
	isEditable: () => boolean
	onBeforeResize: () => void
	onAfterResize: () => void
}

interface ActiveResize {
	kind: "col" | "row"
	table: HTMLTableElement
	startCoord: number
	usingPointer: boolean
	pointerId: number | null
	captureTarget: HTMLElement | null
	// Column resize state
	colIndex: number
	nextColIndex: number | null
	initialColWidth: number
	initialNextColWidth: number
	initialTableWidth: number
	colCells: HTMLTableCellElement[]
	nextColCells: HTMLTableCellElement[]
	// Row resize state
	rowEl: HTMLTableRowElement | null
	initialRowHeight: number
}

/**
 * Zero-DOM-pollution interactive column and row resizer for tables inside a contenteditable editor.
 * Uses Pointer Events (with mouse fallback) to detect drags on cell right/bottom borders and updates
 * inline widths/heights so no editor-only handle elements ever leak into sanitized email HTML.
 */
export class TableResizeController {
	private root: HTMLElement | null = null
	private activeResize: ActiveResize | null = null
	private guideEl: HTMLElement | null = null
	private previousCursor: string = ""
	private previousTouchAction: string = ""

	private readonly handleRootPointerMove = (e: PointerEvent | MouseEvent) => {
		if (this.activeResize || !this.root || !this.callbacks.isEditable()) {
			return
		}
		const hit = this.hitTestBorder(e)
		if (hit?.kind === "col") {
			this.root.style.cursor = "col-resize"
		} else if (hit?.kind === "row") {
			this.root.style.cursor = "row-resize"
		} else if (this.root.style.cursor === "col-resize" || this.root.style.cursor === "row-resize") {
			this.root.style.cursor = ""
		}
	}

	private readonly handleRootPointerDown = (e: PointerEvent | MouseEvent) => {
		if (this.activeResize || e.button !== 0 || !this.root || !this.callbacks.isEditable()) {
			return
		}
		const hit = this.hitTestBorder(e)
		if (!hit) {
			return
		}
		e.preventDefault()
		e.stopPropagation()
		this.callbacks.onBeforeResize()

		const table = hit.cell.closest("table")
		if (!table) {
			return
		}

		const usingPointer = isPointerEvent(e)
		const pointerId = usingPointer ? e.pointerId : null
		const captureTarget = this.root
		if (usingPointer && pointerId != null && typeof captureTarget.setPointerCapture === "function") {
			try {
				captureTarget.setPointerCapture(pointerId)
			} catch {
				// Ignore synthetic events without active browser pointer
			}
		}

		if (hit.kind === "col") {
			const { grid, colCount, cellMap } = buildTableGrid(table)
			const info = cellMap.get(hit.cell)
			if (!info) {
				return
			}
			const colIndex = info.startCol + info.colSpan - 1
			const nextColIndex = colIndex + 1 < colCount ? colIndex + 1 : null
			const tableRect = table.getBoundingClientRect()

			// Snapshot all single-column widths before switching to fixed layout so unaffected columns stay put
			const measuredWidths: number[] = new Array(colCount).fill(0)
			for (let c = 0; c < colCount; c++) {
				for (let r = 0; r < grid.length; r++) {
					const entry = grid[r][c]
					if (entry && entry.colSpan === 1) {
						measuredWidths[c] = Math.max(MIN_COL_WIDTH_PX, Math.round(entry.cell.getBoundingClientRect().width))
						break
					}
				}
			}
			table.style.tableLayout = "fixed"
			if (tableRect.width > 0) {
				table.style.width = px(Math.round(tableRect.width))
			}
			for (let c = 0; c < colCount; c++) {
				if (measuredWidths[c] > 0) {
					for (let r = 0; r < grid.length; r++) {
						const entry = grid[r][c]
						if (entry && entry.colSpan === 1 && entry.startRow === r) {
							entry.cell.style.width = px(measuredWidths[c])
						}
					}
				}
			}

			const colCells: HTMLTableCellElement[] = []
			const nextColCells: HTMLTableCellElement[] = []
			for (let r = 0; r < grid.length; r++) {
				const entry = grid[r][colIndex]
				if (entry && entry.colSpan === 1 && entry.startRow === r) {
					colCells.push(entry.cell)
				}
				if (nextColIndex != null) {
					const nextEntry = grid[r][nextColIndex]
					if (nextEntry && nextEntry.colSpan === 1 && nextEntry.startRow === r) {
						nextColCells.push(nextEntry.cell)
					}
				}
			}

			const initialColWidth = measuredWidths[colIndex] || Math.max(MIN_COL_WIDTH_PX, Math.round(hit.cell.getBoundingClientRect().width))
			const initialNextColWidth = nextColIndex != null ? measuredWidths[nextColIndex] || MIN_COL_WIDTH_PX : 0

			this.activeResize = {
				kind: "col",
				table,
				startCoord: e.clientX,
				usingPointer,
				pointerId,
				captureTarget,
				colIndex,
				nextColIndex,
				initialColWidth,
				initialNextColWidth,
				initialTableWidth: Math.round(tableRect.width),
				colCells,
				nextColCells,
				rowEl: null,
				initialRowHeight: 0,
			}
			this.showGuide("col", e.clientX, tableRect)
		} else {
			const rowEl = hit.cell.parentElement as HTMLTableRowElement | null
			if (!rowEl) {
				return
			}
			const rowRect = rowEl.getBoundingClientRect()
			const tableRect = table.getBoundingClientRect()
			this.activeResize = {
				kind: "row",
				table,
				startCoord: e.clientY,
				usingPointer,
				pointerId,
				captureTarget,
				colIndex: -1,
				nextColIndex: null,
				initialColWidth: 0,
				initialNextColWidth: 0,
				initialTableWidth: 0,
				colCells: [],
				nextColCells: [],
				rowEl,
				initialRowHeight: Math.max(MIN_ROW_HEIGHT_PX, Math.round(rowRect.height)),
			}
			this.showGuide("row", e.clientY, tableRect)
		}

		this.previousCursor = document.body.style.cursor
		this.previousTouchAction = this.root.style.touchAction
		document.body.style.cursor = hit.kind === "col" ? "col-resize" : "row-resize"
		this.root.style.touchAction = "none"
		if (usingPointer) {
			window.addEventListener("pointermove", this.handleWindowPointerMove, true)
			window.addEventListener("pointerup", this.handleWindowPointerUp, true)
			window.addEventListener("pointercancel", this.handleWindowPointerUp, true)
		} else {
			window.addEventListener("mousemove", this.handleWindowPointerMove, true)
			window.addEventListener("mouseup", this.handleWindowPointerUp, true)
		}
	}

	private readonly handleWindowPointerMove = (e: PointerEvent | MouseEvent) => {
		const state = this.activeResize
		if (!state) {
			return
		}
		if (state.usingPointer && isPointerEvent(e) && state.pointerId != null && e.pointerId !== state.pointerId) {
			return
		}
		e.preventDefault()
		const tableRect = state.table.getBoundingClientRect()

		if (state.kind === "col") {
			const delta = e.clientX - state.startCoord
			if (state.nextColIndex != null && state.nextColCells.length > 0) {
				const maxDelta = state.initialNextColWidth - MIN_COL_WIDTH_PX
				const minDelta = -(state.initialColWidth - MIN_COL_WIDTH_PX)
				const clamped = Math.max(minDelta, Math.min(maxDelta, delta))
				const newColWidth = Math.round(state.initialColWidth + clamped)
				const newNextWidth = Math.round(state.initialNextColWidth - clamped)
				for (const cell of state.colCells) {
					cell.style.width = px(newColWidth)
				}
				for (const cell of state.nextColCells) {
					cell.style.width = px(newNextWidth)
				}
				this.updateGuide("col", state.startCoord + clamped, tableRect)
			} else {
				const newColWidth = Math.max(MIN_COL_WIDTH_PX, Math.round(state.initialColWidth + delta))
				const appliedDelta = newColWidth - state.initialColWidth
				for (const cell of state.colCells) {
					cell.style.width = px(newColWidth)
				}
				if (state.initialTableWidth > 0) {
					state.table.style.width = px(Math.max(MIN_COL_WIDTH_PX, state.initialTableWidth + appliedDelta))
				}
				this.updateGuide("col", state.startCoord + appliedDelta, tableRect)
			}
		} else if (state.rowEl) {
			const delta = e.clientY - state.startCoord
			const newHeight = Math.max(MIN_ROW_HEIGHT_PX, Math.round(state.initialRowHeight + delta))
			state.rowEl.style.height = px(newHeight)
			for (const cell of Array.from(state.rowEl.cells)) {
				if ((cell.rowSpan || 1) === 1) {
					cell.style.height = px(newHeight)
				}
			}
			this.updateGuide("row", state.startCoord + (newHeight - state.initialRowHeight), tableRect)
		}
	}

	private readonly handleWindowPointerUp = (e: PointerEvent | MouseEvent) => {
		const state = this.activeResize
		if (!state) {
			return
		}
		if (state.usingPointer && isPointerEvent(e) && state.pointerId != null && e.pointerId !== state.pointerId) {
			return
		}
		this.cleanupDrag()
		this.callbacks.onAfterResize()
	}

	constructor(private readonly callbacks: TableResizeCallbacks) {}

	attach(root: HTMLElement): void {
		this.detach()
		this.root = root
		root.addEventListener("pointermove", this.handleRootPointerMove)
		root.addEventListener("pointerdown", this.handleRootPointerDown)
		root.addEventListener("mousemove", this.handleRootPointerMove)
		root.addEventListener("mousedown", this.handleRootPointerDown)
	}

	detach(): void {
		this.cleanupDrag()
		if (this.root) {
			this.root.removeEventListener("pointermove", this.handleRootPointerMove)
			this.root.removeEventListener("pointerdown", this.handleRootPointerDown)
			this.root.removeEventListener("mousemove", this.handleRootPointerMove)
			this.root.removeEventListener("mousedown", this.handleRootPointerDown)
			if (this.root.style.cursor === "col-resize" || this.root.style.cursor === "row-resize") {
				this.root.style.cursor = ""
			}
			this.root = null
		}
	}

	private hitTestBorder(e: PointerEvent | MouseEvent): { kind: "col" | "row"; cell: HTMLTableCellElement } | null {
		const target = e.target as Node | null
		const cell = findActiveTableCell(target, this.root)
		if (!cell) {
			return null
		}
		const rect = cell.getBoundingClientRect()
		if (rect.width === 0 || rect.height === 0) {
			return null
		}
		const threshold = isPointerEvent(e) && e.pointerType === "touch" ? RESIZE_EDGE_TOUCH_THRESHOLD_PX : RESIZE_EDGE_THRESHOLD_PX
		if (Math.abs(rect.right - e.clientX) <= threshold) {
			return { kind: "col", cell }
		}
		if (Math.abs(rect.bottom - e.clientY) <= threshold) {
			return { kind: "row", cell }
		}
		return null
	}

	private showGuide(kind: "col" | "row", coord: number, tableRect: DOMRect): void {
		this.removeGuide()
		const guide = document.createElement("div")
		guide.className = `rich-text-table-resize-guide rich-text-table-resize-guide-${kind}`
		document.body.appendChild(guide)
		this.guideEl = guide
		this.updateGuide(kind, coord, tableRect)
	}

	private updateGuide(kind: "col" | "row", coord: number, tableRect: DOMRect): void {
		if (!this.guideEl) {
			return
		}
		if (kind === "col") {
			this.guideEl.style.left = px(Math.round(coord))
			this.guideEl.style.top = px(Math.round(tableRect.top))
			this.guideEl.style.height = px(Math.max(0, Math.round(tableRect.height)))
		} else {
			this.guideEl.style.left = px(Math.round(tableRect.left))
			this.guideEl.style.top = px(Math.round(coord))
			this.guideEl.style.width = px(Math.max(0, Math.round(tableRect.width)))
		}
	}

	private removeGuide(): void {
		if (this.guideEl) {
			this.guideEl.remove()
			this.guideEl = null
		}
	}

	private cleanupDrag(): void {
		const state = this.activeResize
		if (state?.pointerId != null && state.captureTarget && typeof state.captureTarget.releasePointerCapture === "function") {
			try {
				state.captureTarget.releasePointerCapture(state.pointerId)
			} catch {
				// Ignore if already released
			}
		}
		this.activeResize = null
		this.removeGuide()
		if (typeof document !== "undefined") {
			document.body.style.cursor = this.previousCursor
		}
		if (this.root) {
			this.root.style.touchAction = this.previousTouchAction
		}
		this.previousCursor = ""
		this.previousTouchAction = ""
		if (typeof window !== "undefined") {
			window.removeEventListener("pointermove", this.handleWindowPointerMove, true)
			window.removeEventListener("pointerup", this.handleWindowPointerUp, true)
			window.removeEventListener("pointercancel", this.handleWindowPointerUp, true)
			window.removeEventListener("mousemove", this.handleWindowPointerMove, true)
			window.removeEventListener("mouseup", this.handleWindowPointerUp, true)
		}
	}
}
