import m, { Children } from "mithril"
import { NotFoundError } from "../../../platform-kit/rest-client/error"
import { component_size } from "../../../ui/size.js"
import { elementIdPart, OperationType } from "../../../platform-kit/meta"
import { applyScopedGroupInfoChanges, loadAssignedAdminScopes, LocalAdminScopedGroups, ScopedGroupKind } from "./adminscope/LocalAdminScopedGroups.js"
import { assertNotNull, contains, LazyLoaded, noOp } from "../../../platform-kit/utils"
import { UserViewer } from "./UserViewer.js"
import { EnvProvider, FeatureType } from "../../../platform-kit/app-env"
import { Icon } from "../../../ui/base/Icon.js"
import { Icons } from "../../../ui/base/icons/Icons.js"
import { compareGroupInfos } from "../../../platform-kit/network/GroupUtils.js"
import { ListColumnWrapper } from "../../../ui/ListColumnWrapper.js"
import { locator } from "../api/main/CommonLocator.js"
import Stream from "mithril/stream"
import * as AddUserDialog from "./AddUserDialog.js"
import { SelectableRowContainer, SelectableRowSelectedSetter, setVisibility } from "../../../ui/SelectableRowContainer.js"
import { List, ListAttrs, MultiselectMode, RenderConfig } from "../../../ui/base/List.js"
import { listSelectionKeyboardShortcuts, VirtualRow } from "../../../ui/base/ListUtils.js"
import ColumnEmptyMessageBox from "../../../ui/base/ColumnEmptyMessageBox.js"
import { theme } from "../../../ui/theme.js"
import { BaseSearchBar, BaseSearchBarAttrs } from "../../../ui/base/BaseSearchBar.js"
import { IconButton } from "../../../ui/base/IconButton.js"
import { attachDropdown } from "../../../ui/base/Dropdown.js"
import { lang } from "../../../ui/utils/LanguageViewModel.js"
import { KeyManager } from "../../../ui/utils/KeyManager.js"
import { ListAutoSelectBehavior } from "../misc/DeviceConfig.js"
import { UpdatableSettingsViewer } from "./Interfaces.js"
import { ListElementListModel } from "../misc/ListElementListModel"
import { AdministratedGroupTypeRef, AdminScopeTypeRef, GroupInfo, GroupInfoTypeRef, GroupMemberTypeRef } from "@tutao/entities/sys"
import { GroupType } from "../../../entities/sys/Utils"
import { EntityUpdateData, isUpdateFor, isUpdateForTypeRef } from "../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"

EnvProvider.assertMainOrNode()

/**
 * Displays a list with users that are available to manage by the current user.
 * Global admins see all users.
 * Local admins see only the users of their assigned admin scopes.
 */
export class UserListView implements UpdatableSettingsViewer {
	private searchQuery: string = ""
	private listModel: ListElementListModel<GroupInfo>
	private readonly renderConfig: RenderConfig<GroupInfo, UserRow> = {
		createElement: (dom) => {
			const row = new UserRow((groupInfo) => this.isAdmin(groupInfo))
			m.render(dom, row.render())
			return row
		},
		itemHeight: component_size.list_row_height,
		swipe: null,
		multiselectionAllowed: MultiselectMode.Disabled,
	}

	private readonly listId: LazyLoaded<Id>
	private adminUserGroupInfoIds: Id[] = []
	private listStateSubscription: Stream<unknown> | null = null
	private listSelectionSubscription: Stream<unknown> | null = null
	private readonly scopedGroups = new LocalAdminScopedGroups(locator.entityClient, ScopedGroupKind.User, () =>
		loadAssignedAdminScopes(locator.entityClient, locator.logins.getUserController().user._id),
	)
	private loadedAsLocalAdmin: boolean = false

	constructor(
		private readonly updateDetailsViewer: (viewer: UserViewer | null) => unknown,
		private readonly focusDetailsViewer: () => unknown,
		private readonly canImportUsers: () => boolean,
		private readonly onImportUsers: () => unknown,
		private readonly onExportUsers: () => unknown,
	) {
		// doing it after "onSelectionChanged" is initialized
		this.listModel = this.makeListModel()
		this.listId = new LazyLoaded(async () => {
			const customer = await locator.logins.getUserController().reloadCustomer()
			return customer.userGroups
		})

		this.listModel.loadInitial()

		this.oncreate = this.oncreate.bind(this)
		this.onremove = this.onremove.bind(this)
		this.view = this.view.bind(this)
	}

	private readonly shortcuts = listSelectionKeyboardShortcuts(MultiselectMode.Disabled, () => this.listModel)

	oncreate() {
		KeyManager.get().registerShortcuts(this.shortcuts)
	}

	view(): Children {
		if (locator.logins.isEnabled(FeatureType.WhitelabelChild)) {
			return null
		}

		return m(
			ListColumnWrapper,
			{
				headerContent: m(
					".flex.flex-space-between.center-vertically.plr-24",
					m(BaseSearchBar, {
						text: this.searchQuery,
						onInput: (text) => this.updateQuery(text),
						busy: false,
						onKeyDown: (e) => e.stopPropagation(),
						onClear: () => {
							this.searchQuery = ""
							this.listModel.reapplyFilter()
						},
						placeholder: lang.get("searchUsers_placeholder"),
					} satisfies BaseSearchBarAttrs),
					locator.logins.getUserController().isGlobalAdmin()
						? m(
								".mr-negative-8",
								m(IconButton, {
									label: "addUsers_action",
									icon: Icons.Plus,
									click: () => this.addButtonClicked(),
								}),
								this.renderImportButton(),
							)
						: null,
				),
			},
			this.listModel.isEmptyAndDone()
				? m(ColumnEmptyMessageBox, {
						color: theme.on_surface_variant,
						icon: Icons.PersonFilled,
						message: "noEntries_msg",
					})
				: m(List, {
						renderConfig: this.renderConfig,
						state: this.listModel.state,
						onLoadMore: () => this.listModel.loadMore(),
						onRetryLoading: () => this.listModel.retryLoading(),
						onStopLoading: () => this.listModel.stopLoading(),
						onSingleSelection: (item: GroupInfo) => {
							this.listModel.onSingleSelection(item)
							this.focusDetailsViewer()
						},
						onSingleTogglingMultiselection: noOp,
						onRangeSelectionTowards: noOp,
					} satisfies ListAttrs<GroupInfo, UserRow>),
		)
	}

	private renderImportButton() {
		if (this.canImportUsers()) {
			return m(
				IconButton,
				attachDropdown({
					mainButtonAttrs: {
						label: "more_label",
						icon: Icons.More,
					},
					childAttrs: async () => [
						{
							label: "importUsers_action",
							click: () => {
								this.onImportUsers()
							},
						},
						{
							label: "exportUsers_action",
							click: () => {
								this.onExportUsers()
							},
						},
					],
				}),
			)
		} else {
			return null
		}
	}

	onremove() {
		KeyManager.get().unregisterShortcuts(this.shortcuts)

		this.listStateSubscription?.end(true)
		this.listSelectionSubscription?.end(true)
	}

	private async loadAdmins(): Promise<void> {
		const adminGroupMembership = locator.logins.getUserController().user.memberships.find((gm) => gm.groupType === GroupType.Admin)
		if (adminGroupMembership == null) {
			return
		}
		const members = await locator.entityClient.loadAll(GroupMemberTypeRef, adminGroupMembership.groupMember[0])
		this.adminUserGroupInfoIds = members.map((adminGroupMember) => elementIdPart(adminGroupMember.userGroupInfo))
	}

	private isAdmin(userGroupInfo: GroupInfo): boolean {
		return contains(this.adminUserGroupInfoIds, userGroupInfo._id[1])
	}

	private addButtonClicked() {
		AddUserDialog.show()
	}

	async onEntityUpdatesReceived<T>(updates: ReadonlyArray<EntityUpdateData>, eventOwnerGroupId: Id): Promise<void> {
		for (const update of updates) {
			if (locator.logins.getUserController().isUpdateForLoggedInUserInstance(update, eventOwnerGroupId)) {
				await this.onLoggedInUserUpdated()
			} else if (this.loadedAsLocalAdmin) {
				await this.processLocalAdminUpdate(update)
			} else if (isUpdateForTypeRef(GroupInfoTypeRef, update) && this.listId.getSync() === update.instanceListId) {
				await this.listModel.onEntityUpdateReceived(assertNotNull(update.instanceListId), update.instanceId, update.operation)
			}
			m.redraw()
		}
	}

	private async onLoggedInUserUpdated() {
		await this.loadAdmins()
		const isLocalAdmin = locator.logins.getUserController().isLocalAdmin()
		if (isLocalAdmin !== this.loadedAsLocalAdmin) {
			await this.listModel.reload()
		} else if (isLocalAdmin) {
			await applyScopedGroupInfoChanges(this.scopedGroups, this.listModel, await this.scopedGroups.syncAssignedScopes())
		}
		this.listModel.reapplyFilter()
	}

	private async processLocalAdminUpdate(update: EntityUpdateData) {
		if (isUpdateForTypeRef(GroupInfoTypeRef, update)) {
			if (update.operation === OperationType.UPDATE && this.scopedGroups.contains([assertNotNull(update.instanceListId), update.instanceId])) {
				await this.listModel.onEntityUpdateReceived(assertNotNull(update.instanceListId), update.instanceId, update.operation)
			}
		} else if (isUpdateForTypeRef(AdministratedGroupTypeRef, update) || isUpdateForTypeRef(AdminScopeTypeRef, update)) {
			await applyScopedGroupInfoChanges(this.scopedGroups, this.listModel, await this.scopedGroups.onEntityUpdate(update))
		}
	}

	private makeListModel(): ListElementListModel<GroupInfo> {
		const listModel = new ListElementListModel<GroupInfo>({
			sortCompare: compareGroupInfos,
			fetch: async (_lastFetchedEntity) => {
				await this.loadAdmins()
				this.loadedAsLocalAdmin = locator.logins.getUserController().isLocalAdmin()
				if (this.loadedAsLocalAdmin) {
					return { items: await this.scopedGroups.loadGroupInfos(), complete: true }
				}
				const listId = await this.listId.getAsync()
				const allUserGroupInfos = await locator.entityClient.loadAll(GroupInfoTypeRef, listId)

				return { items: allUserGroupInfos, complete: true }
			},
			loadSingle: async (listId: Id, elementId: Id) => {
				try {
					return await locator.entityClient.load<GroupInfo>(GroupInfoTypeRef, [listId, elementId])
				} catch (e) {
					if (e instanceof NotFoundError) {
						// we return null if the GroupInfo does not exist
						return null
					} else {
						throw e
					}
				}
			},
			autoSelectBehavior: () => ListAutoSelectBehavior.OLDER,
		})

		listModel.setFilter((gi) => this.groupFilter() && this.queryFilter(gi))

		this.listStateSubscription?.end(true)
		this.listStateSubscription = listModel.stateStream.map((state) => {
			m.redraw()
		})

		this.listSelectionSubscription?.end(true)
		this.listSelectionSubscription = listModel.differentItemsSelected.map((newSelection) => {
			let detailsViewer: UserViewer | null
			if (newSelection.size === 0) {
				detailsViewer = null
			} else {
				const item = newSelection.values().next().value
				detailsViewer = new UserViewer(item, this.isAdmin(item))
			}
			this.updateDetailsViewer(detailsViewer)
			m.redraw()
		})
		return listModel
	}

	private queryFilter(gi: GroupInfo) {
		const lowercaseSearch = this.searchQuery.toLowerCase()
		return (
			gi.name.toLowerCase().includes(lowercaseSearch) ||
			(!!gi.mailAddress && gi.mailAddress?.toLowerCase().includes(lowercaseSearch)) ||
			gi.mailAddressAliases.some((mai) => mai.mailAddress.toLowerCase().includes(lowercaseSearch))
		)
	}

	private groupFilter = () => {
		return locator.logins.getUserController().isAnyAdmin()
	}

	private updateQuery(query: string) {
		this.searchQuery = query
		this.listModel.reapplyFilter()
	}
}

export class UserRow implements VirtualRow<GroupInfo> {
	top: number = 0
	domElement: HTMLElement | null = null // set from List
	entity: GroupInfo | null = null
	private nameDom!: HTMLElement
	private addressDom!: HTMLElement
	private adminIconDom!: HTMLElement
	private deletedIconDom!: HTMLElement
	private selectionUpdater!: SelectableRowSelectedSetter

	constructor(private readonly isAdmin: (groupInfo: GroupInfo) => boolean) {}

	update(groupInfo: GroupInfo, selected: boolean): void {
		this.entity = groupInfo

		this.selectionUpdater(selected, false)

		this.nameDom.textContent = groupInfo.name
		this.addressDom.textContent = groupInfo.mailAddress ? groupInfo.mailAddress : ""

		setVisibility(this.adminIconDom, this.isAdmin(groupInfo))
		setVisibility(this.deletedIconDom, groupInfo.deleted != null)
	}

	/**
	 * Only the structure is managed by mithril. We set all contents on our own (see update) in order to avoid the vdom overhead (not negligible on mobiles)
	 */
	render(): Children {
		return m(
			SelectableRowContainer,
			{
				class: "pt-12 pb-12 pl-12 pr-12 items-end",
				onSelectedChangeRef: (updater) => (this.selectionUpdater = updater),
			},
			m(".flex.col.flex-grow", [
				m(".badge-line-height", [
					m("", {
						oncreate: (vnode) => (this.nameDom = vnode.dom as HTMLElement),
					}),
				]),
				m(".flex-space-between.mt-4", [
					m(".smaller", {
						oncreate: (vnode) => (this.addressDom = vnode.dom as HTMLElement),
					}),
					m(".icons.flex", [
						m(Icon, {
							icon: Icons.GearWheelFilled,
							oncreate: (vnode) => (this.adminIconDom = vnode.dom as HTMLElement),
							class: "svg-list-accent-fg",
							style: {
								display: "none",
							},
						}),
						m(Icon, {
							icon: Icons.TrashFilled,
							oncreate: (vnode) => (this.deletedIconDom = vnode.dom as HTMLElement),
							class: "svg-list-accent-fg",
							style: {
								display: "none",
							},
						}),
					]),
				]),
			]),
		)
	}
}
