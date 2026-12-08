import m, { Children } from "mithril"
import { EnvProvider } from "../../../../platform-kit/app-env"
import { AdminScope, AdminScopeTypeRef } from "@tutao/entities/sys"
import { locator } from "../../api/main/CommonLocator.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { ColumnWidth, Table, TableLineAttrs } from "../../../../ui/base/Table.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog.js"
import { UpdatableSettingsViewer } from "../Interfaces.js"
import { AdminScopeDetailsViewer } from "./AdminScopeDetailsViewer.js"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { getElementId, isSameId, OperationType } from "../../../../platform-kit/meta"
import { attachDropdown } from "../../../../ui/base/Dropdown"

EnvProvider.assertMainOrNode()

export class AdminScopesSettingsViewer implements UpdatableSettingsViewer {
	private scopes: AdminScope[] | null = null
	private selectedScope: AdminScope | null = null

	constructor(
		private readonly updateDetailsViewer: (viewer: AdminScopeDetailsViewer | null) => unknown,
		private readonly focusDetailsViewer: () => unknown,
	) {
		this.view = this.view.bind(this)
		this.loadScopes()
	}

	view(): Children {
		return m("#admin-scopes-settings.fill-absolute.scroll.plr-24.pb-floating", [
			m(".h4.mt-32", lang.getTranslationText("adminScopes_label")),
			m(".small.mt-8.mb-8", lang.getTranslationText("adminScopesInfo_msg")),
			m(Table, {
				columnHeading: ["name_label"],
				columnWidths: [ColumnWidth.Largest],
				showActionButtonColumn: true,
				addButtonAttrs: {
					label: "createAdminScope_action",
					icon: Icons.Plus,
					click: () => this.createScope(),
				},
				lines: this.scopes?.map((scope) => this.renderScopeLine(scope)) ?? null,
			}),
		])
	}

	private renderScopeLine(scope: AdminScope): TableLineAttrs {
		const selected = this.selectedScope != null && isSameId(this.selectedScope._id, scope._id)
		return {
			cells: () => [
				{
					main: scope.name,
					mainStyle: selected ? ".b" : "",
					click: () => this.selectScope(scope),
				},
			],
			actionButtonAttrs: attachDropdown({
				mainButtonAttrs: { label: "more_label", icon: Icons.More },
				childAttrs: async () => [
					{ label: "edit_action", icon: Icons.PenFilled, click: () => this.editScope(scope) },
					{
						label: "delete_action",
						icon: Icons.TrashFilled,
						click: () => this.deleteScope(scope),
					},
				],
			}),
		}
	}

	private selectScope(scope: AdminScope) {
		this.selectedScope = scope
		this.updateDetailsViewer(new AdminScopeDetailsViewer(scope))
		this.focusDetailsViewer()
	}

	private createScope() {
		Dialog.showProcessTextInputDialog(
			{
				title: "createAdminScope_action",
				label: "name_label",
				inputValidator: (name) => (name.trim() === "" ? "enterName_msg" : null),
			},
			(name) => locator.userManagementFacade.createAdminScope(name.trim()),
		)
	}

	private editScope(scope: AdminScope) {
		Dialog.showProcessTextInputDialog(
			{
				title: "createAdminScope_action",
				label: "name_label",
				inputValidator: (name) => (name.trim() === "" ? "enterName_msg" : null),
			},
			async (name) => {
				scope.name = name
				await locator.entityClient.update(scope)
			},
		)
	}

	private async deleteScope(scope: AdminScope) {
		const confirmed = await Dialog.confirm(lang.getTranslation("deleteAdminScope_msg", { "{name}": scope.name }), "delete_action")
		if (confirmed) {
			await showProgressDialog("pleaseWait_msg", locator.userManagementFacade.deleteAdminScope(scope._id))
		}
	}

	private async loadScopes(): Promise<void> {
		const customer = await locator.logins.getUserController().reloadCustomer()
		const scopes = customer.adminScopes == null ? [] : await locator.entityClient.loadAll(AdminScopeTypeRef, customer.adminScopes)
		this.scopes = scopes.sort((a, b) => a.name.localeCompare(b.name))
		m.redraw()
	}

	async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		let scopesChanged = false
		for (const update of updates) {
			if (isUpdateForTypeRef(AdminScopeTypeRef, update)) {
				scopesChanged = true
				if (this.selectedScope != null && getElementId(this.selectedScope) === update.instanceId && update.operation === OperationType.DELETE) {
					this.selectedScope = null
					this.updateDetailsViewer(null)
				}
			}
		}
		if (scopesChanged) {
			await this.loadScopes()
		}
	}
}
