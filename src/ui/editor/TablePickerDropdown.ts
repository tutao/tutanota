import m, { Children } from "mithril"
import { modal, ModalComponent } from "../base/Modal.js"
import { PosRect } from "../utils/PosRect"
import { Keys } from "../utils/KeyboardKeys"
import { Shortcut } from "../utils/KeyManager"
import { px } from "../size"
import { AriaRole } from "../AriaUtils.js"
import { lang } from "../utils/LanguageViewModel"

const GRID_ROWS = 6
const GRID_COLS = 6

export interface TablePickerDropdownAttrs {
	onSelect: (rows: number, cols: number) => void
	callingElement?: HTMLElement | null
}

export class TablePickerDropdown implements ModalComponent {
	private readonly origin: PosRect
	private readonly focusedBeforeShown: HTMLElement | null
	private readonly attrs: TablePickerDropdownAttrs
	private readonly _shortcuts: Array<Shortcut>
	private domPanel: HTMLElement | null = null
	private hoverRows = 2
	private hoverCols = 2

	constructor(origin: PosRect, attrs: TablePickerDropdownAttrs) {
		this.origin = origin
		this.attrs = attrs
		this.focusedBeforeShown = attrs.callingElement ?? (document.activeElement as HTMLElement | null)
		this._shortcuts = [
			{
				key: Keys.ESC,
				exec: () => this.onClose(),
				help: "close_alt",
			},
		]
	}

	private handleCellKeyDown(e: KeyboardEvent, r: number, c: number): void {
		let nextR = r
		let nextC = c
		switch (e.key) {
			case "ArrowRight":
				nextC = Math.min(GRID_COLS, c + 1)
				break
			case "ArrowLeft":
				nextC = Math.max(1, c - 1)
				break
			case "ArrowDown":
				nextR = Math.min(GRID_ROWS, r + 1)
				break
			case "ArrowUp":
				nextR = Math.max(1, r - 1)
				break
			case "Enter":
			case " ":
				e.preventDefault()
				e.stopPropagation()
				this.close()
				this.attrs.onSelect(r, c)
				return
			default:
				return
		}
		e.preventDefault()
		e.stopPropagation()
		this.hoverRows = nextR
		this.hoverCols = nextC
		const targetIndex = (nextR - 1) * GRID_COLS + (nextC - 1)
		const buttons = this.domPanel?.querySelectorAll<HTMLButtonElement>(".rich-text-table-cell")
		buttons?.[targetIndex]?.focus()
	}

	view(): Children {
		const panelWidth = 180
		const viewportWidth = typeof window !== "undefined" ? (window.visualViewport?.width ?? window.innerWidth) : 1024
		const viewportHeight = typeof window !== "undefined" ? (window.visualViewport?.height ?? window.innerHeight) : 768
		const left = Math.max(8, Math.min(this.origin.left, viewportWidth - panelWidth - 8))
		const estimatedHeight = 204
		const openUpward = this.origin.bottom + estimatedHeight > viewportHeight && this.origin.top > estimatedHeight
		const top = openUpward ? Math.max(8, this.origin.top - estimatedHeight - 6) : this.origin.bottom + 6

		const cells: Children[] = []
		for (let r = 1; r <= GRID_ROWS; r++) {
			for (let c = 1; c <= GRID_COLS; c++) {
				const active = r <= this.hoverRows && c <= this.hoverCols
				cells.push(
					m("button.rich-text-table-cell", {
						type: "button",
						class: active ? "active" : "",
						"aria-label": lang.get("editorTableSize_label", { "{rows}": r, "{cols}": c }),
						onmouseenter: () => {
							this.hoverRows = r
							this.hoverCols = c
						},
						onfocus: () => {
							this.hoverRows = r
							this.hoverCols = c
						},
						onkeydown: (e: KeyboardEvent) => this.handleCellKeyDown(e, r, c),
						onclick: (e: MouseEvent) => {
							e.stopPropagation()
							this.close()
							this.attrs.onSelect(r, c)
						},
					}),
				)
			}
		}

		return m(
			".elevated-bg.dropdown-shadow.rich-text-popover-panel.rich-text-table-picker",
			{
				role: AriaRole.Menu,
				"aria-label": lang.get("editorInsertTable_action"),
				oncreate: (vnode) => {
					this.domPanel = vnode.dom as HTMLElement
				},
				onmousedown: (e: MouseEvent) => e.preventDefault(),
				style: {
					position: "fixed",
					left: px(left),
					top: px(top),
					width: px(panelWidth),
				},
			},
			[
				m(".rich-text-table-picker-label.small.text-center", lang.get("editorTableSize_label", { "{rows}": this.hoverRows, "{cols}": this.hoverCols })),
				m(".rich-text-table-grid", cells),
			],
		)
	}

	hideAnimation(): Promise<void> {
		return Promise.resolve()
	}

	onClose(): void {
		this.close()
	}

	close(): void {
		modal.remove(this)
	}

	shortcuts(): Array<Shortcut> {
		return this._shortcuts
	}

	backgroundClick(e: MouseEvent): void {
		if (!this.domPanel || !this.domPanel.contains(e.target as Node)) {
			this.onClose()
		}
	}

	popState(_e: Event): boolean {
		this.onClose()
		return false
	}

	callingElement(): HTMLElement | null {
		return this.focusedBeforeShown
	}
}

export function showTablePickerDropdown(origin: PosRect, attrs: TablePickerDropdownAttrs): TablePickerDropdown {
	const picker = new TablePickerDropdown(origin, attrs)
	modal.displayUniqueOverride(picker, false)
	return picker
}
