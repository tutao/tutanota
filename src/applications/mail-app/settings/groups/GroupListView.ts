import { AdministratedGroupTypeRef, AdminScopeTypeRef, GroupInfo, GroupInfoTypeRef, GroupMemberTypeRef } from "@tutao/entities/sys"
import m, { Children } from "mithril"
import { assertNotNull, LazyLoaded, memoized, noOp } from "../../../../platform-kit/utils"
import { GroupDetailsView } from "../../../common/settings/groups/GroupDetailsView.js"
import * as AddGroupDialog from "./AddGroupDialog.js"
import { Icon } from "../../../../ui/base/Icon.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { locator } from "../../../common/api/main/CommonLocator.js"
import { ListColumnWrapper } from "../../../../ui/ListColumnWrapper.js"
import { EnvProvider, UpgradePromptType } from "../../../../platform-kit/app-env"
import { GroupDetailsModel } from "./GroupDetailsModel.js"
import { SelectableRowContainer, SelectableRowSelectedSetter, setVisibility } from "../../../../ui/SelectableRowContainer.js"
import Stream from "mithril/stream"
import { List, ListAttrs, MultiselectMode, RenderConfig } from "../../../../ui/base/List.js"
import { component_size } from "../../../../ui/size.js"
import { ListElementListModel } from "../../../common/misc/ListElementListModel.js"
import { compareGroupInfos } from "../../../../platform-kit/network/GroupUtils.js"
import { NotFoundError } from "../../../../platform-kit/rest-client/error"
import { listSelectionKeyboardShortcuts, onlySingleSelection, VirtualRow } from "../../../../ui/base/ListUtils.js"
import { KeyManager } from "../../../../ui/utils/KeyManager.js"
import { BaseSearchBar, BaseSearchBarAttrs } from "../../../../ui/base/BaseSearchBar.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import ColumnEmptyMessageBox from "../../../../ui/base/ColumnEmptyMessageBox.js"
import { theme } from "../../../../ui/theme.js"
import { IconButton } from "../../../../ui/base/IconButton.js"
import { ListAutoSelectBehavior } from "../../../common/misc/DeviceConfig.js"
import { UpdatableSettingsViewer } from "../../../common/settings/Interfaces.js"
import { EntityUpdateData, isUpdateFor, isUpdateForTypeRef } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import {
	applyScopedGroupInfoChanges,
	loadAssignedAdminScopes,
	LocalAdminScopedGroups,
	ScopedGroupKind,
} from "../../../common/settings/adminscope/LocalAdminScopedGroups.js"
import { OperationType } from "../../../../platform-kit/meta"

EnvProvider.assertMainOrNode()
const className = "group-list"

/**
 * Displays a list with the shared mailboxes that are available to manage by the current user.
 * Global admins see all shared mailboxes.
 * Local admins see only the shared mailboxes of their assigned admin scopes.
 */
export class GroupListView implements UpdatableSettingsViewer {
	private searchQuery: string = ""
	private listModel: ListElementListModel<GroupInfo>
	private readonly renderConfig: RenderConfig<GroupInfo, GroupRow> = {
		itemHeight: component_size.list_row_height,
		multiselectionAllowed: MultiselectMode.Disabled,
		swipe: null,
		createElement: (dom) => {
			const groupRow = new GroupRow()
			m.render(dom, groupRow.render())
			return groupRow
		},
	}

	private listId: LazyLoaded<Id>
	private listStateSubscription: Stream<unknown> | null = null
	private readonly scopedGroups = new LocalAdminScopedGroups(locator.entityClient, ScopedGroupKind.Team, () =>
		loadAssignedAdminScopes(locator.entityClient, locator.logins.getUserController().user._id),
	)
	private loadedAsLocalAdmin: boolean = false

	constructor(
		private readonly updateDetailsViewer: (viewer: GroupDetailsView | null) => unknown,
		private readonly focusDetailsViewer: () => unknown,
	) {
		this.listModel = this.makeListModel()
		this.listId = new LazyLoaded(() => {
			return locator.logins
				.getUserController()
				.reloadCustomer()
				.then((customer) => {
					return customer.teamGroups
				})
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
						placeholder: lang.get("searchMailboxes_placeholder"),
					} satisfies BaseSearchBarAttrs),
					locator.logins.getUserController().isGlobalAdmin()
						? m(
								".mr-negative-8",
								m(IconButton, {
									label: "createSharedMailbox_label",
									icon: Icons.Plus,
									click: () => this.addButtonClicked(),
								}),
							)
						: null,
				),
			},
			this.listModel.isEmptyAndDone()
				? m(ColumnEmptyMessageBox, {
						color: theme.on_surface_variant,
						icon: Icons.PeopleFilled,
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
					} satisfies ListAttrs<GroupInfo, GroupRow>),
		)
	}

	onremove() {
		KeyManager.get().unregisterShortcuts(this.shortcuts)

		this.listStateSubscription?.end(true)
	}

	async addButtonClicked() {
		if (await locator.logins.getUserController().isNewPaidPlan()) {
			AddGroupDialog.show()
		} else {
			const msg = lang.makeTranslation("upgrade_text", lang.get("newPaidPlanRequired_msg") + " " + lang.get("sharedMailboxesMultiUser_msg"))
			const wizard = await import("../../../common/subscription/UpgradeSubscriptionWizard")
			await wizard.showUpgradeWizard({ upgradePromptType: UpgradePromptType.SHARED_MAILBOX, logins: locator.logins, msg })
		}
	}

	async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		for (const update of updates) {
			if (isUpdateFor(locator.logins.getUserController().user, update)) {
				await this.onLoggedInUserUpdated()
			} else if (this.loadedAsLocalAdmin) {
				await this.processLocalAdminUpdate(update)
			} else if (isUpdateForTypeRef(GroupInfoTypeRef, update) && this.listId.getSync() === update.instanceListId) {
				await this.listModel.onEntityUpdateReceived(assertNotNull(update.instanceListId), update.instanceId, update.operation)
			} else if (isUpdateForTypeRef(GroupMemberTypeRef, update)) {
				this.listModel.reapplyFilter()
			}

			m.redraw()
		}
	}

	private async onLoggedInUserUpdated() {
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
		} else if (isUpdateForTypeRef(GroupMemberTypeRef, update)) {
			this.listModel.reapplyFilter()
		}
	}

	private makeListModel(): ListElementListModel<GroupInfo> {
		const listModel = new ListElementListModel<GroupInfo>({
			sortCompare: compareGroupInfos,
			fetch: async (_lastFetchedEntity, _count) => {
				this.loadedAsLocalAdmin = locator.logins.getUserController().isLocalAdmin()
				if (this.loadedAsLocalAdmin) {
					return { items: await this.scopedGroups.loadGroupInfos(), complete: true }
				}
				// load all entries at once to apply custom sort order
				const listId = await this.listId.getAsync()
				const allGroupInfos = await locator.entityClient.loadAll(GroupInfoTypeRef, listId)

				return { items: allGroupInfos, complete: true }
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

		listModel.setFilter((item: GroupInfo) => this.groupFilter() && this.queryFilter(item))

		this.listStateSubscription?.end(true)
		this.listStateSubscription = listModel.stateStream.map((state) => {
			this.onSelectionChanged(onlySingleSelection(state))
			m.redraw()
		})

		return listModel
	}

	private readonly onSelectionChanged = memoized((item: GroupInfo | null) => {
		if (item) {
			const newSelectionModel = new GroupDetailsModel(item, locator.entityClient, m.redraw)
			this.updateDetailsViewer(new GroupDetailsView(newSelectionModel))
		} else {
			this.updateDetailsViewer(null)
		}
	})

	private queryFilter(gi: GroupInfo) {
		const lowercaseSearch = this.searchQuery.toLowerCase()
		return gi.name.toLowerCase().includes(lowercaseSearch) || (!!gi.mailAddress && gi.mailAddress?.toLowerCase().includes(lowercaseSearch))
	}

	private groupFilter = () => {
		return locator.logins.getUserController().isAnyAdmin()
	}

	private updateQuery(query: string) {
		this.searchQuery = query
		this.listModel.reapplyFilter()
	}
}

export class GroupRow implements VirtualRow<GroupInfo> {
	top: number = 0
	domElement: HTMLElement | null = null // set from List
	entity: GroupInfo | null = null
	private nameDom!: HTMLElement
	private addressDom!: HTMLElement
	private deletedIconDom!: HTMLElement
	private localAdminIconDom!: HTMLElement
	private mailIconDom!: HTMLElement
	private selectionUpdater!: SelectableRowSelectedSetter

	constructor() {}

	update(groupInfo: GroupInfo, selected: boolean): void {
		this.entity = groupInfo

		this.selectionUpdater(selected, false)

		this.nameDom.textContent = groupInfo.name
		this.addressDom.textContent = groupInfo.mailAddress ?? ""
		setVisibility(this.deletedIconDom, groupInfo.deleted != null)

		// mail group or local admin group
		if (groupInfo.mailAddress) {
			this.localAdminIconDom.style.display = "none"
			this.mailIconDom.style.display = ""
		} else {
			this.localAdminIconDom.style.display = ""
			this.mailIconDom.style.display = "none"
		}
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
							icon: Icons.TrashFilled,
							oncreate: (vnode) => (this.deletedIconDom = vnode.dom as HTMLElement),
							class: "svg-list-accent-fg",
							style: {
								display: "none",
							},
						}),
						m(Icon, {
							icon: Icons.GearWheelFilled,
							oncreate: (vnode) => (this.localAdminIconDom = vnode.dom as HTMLElement),
							class: "svg-list-accent-fg",
							style: {
								display: "none",
							},
						}),
						m(Icon, {
							icon: Icons.MailFilled,
							oncreate: (vnode) => (this.mailIconDom = vnode.dom as HTMLElement),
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
