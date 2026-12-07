import m, { Children } from "mithril"
import { EnvProvider } from "../../../../platform-kit/app-env"
import {
	AdministratedGroupTypeRef,
	AdminScope,
	AdminScopeTypeRef,
	GroupInfo,
	GroupInfoTypeRef,
	GroupMember,
	GroupMemberTypeRef,
	UserTypeRef,
} from "@tutao/entities/sys"
import { GroupType } from "../../../../entities/sys/Utils"
import { locator } from "../../api/main/CommonLocator.js"
import { lang, TranslationKey } from "../../../../ui/utils/LanguageViewModel.js"
import { ColumnWidth, Table, TableAttrs, TableLineAttrs } from "../../../../ui/base/Table.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { DropDownSelector } from "../../../../ui/base/DropDownSelector.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog.js"
import { LegacyTextField } from "../../../../ui/base/LegacyTextField.js"
import { UpdatableSettingsDetailsViewer } from "../Interfaces.js"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { elementIdPart, elementIdToId, getElementId, isSameId, OperationType } from "../../../../platform-kit/meta"
import { compareGroupInfos, getGroupInfoDisplayName } from "../../../../platform-kit/network/GroupUtils.js"
import { getFirstOrThrow } from "../../../../platform-kit/utils"
import { loadGroupInfosByIds } from "./LocalAdminScopedGroups.js"
import { getAdminGroupMembership, isLocalAdmin } from "../../api/common/utils/UserUtils.js"

EnvProvider.assertMainOrNode()

interface LocalAdminEntry {
	userId: Id
	userGroupInfo: GroupInfo
}

/**
 * Allows global admins to manage an admin scope: add/remove users and shared mailboxes and assign/revoke local admins.
 */
export class AdminScopeDetailsViewer implements UpdatableSettingsDetailsViewer {
	private users: GroupInfo[] | null = null
	private sharedMailboxes: GroupInfo[] | null = null
	private localAdmins: LocalAdminEntry[] | null = null
	private adminGroupMembers: GroupMember[] = []

	constructor(private scope: AdminScope) {
		void this.loadAll()
	}

	renderView(): Children {
		return m("#admin-scope-viewer.fill-absolute.scroll.plr-24.pb-floating", [
			m(".h4.mt-32", lang.getTranslationText("adminScope_label")),
			m(LegacyTextField, {
				label: "name_label",
				value: this.scope.name,
				isReadOnly: true,
			}),
			m(".h4.mt-32.mb-8", lang.getTranslationText("localAdmins_label")),
			m(Table, this.localAdminsTableAttrs()),
			m(".h4.mt-32.mb-8", lang.getTranslationText("adminUserList_label")),
			m(
				Table,
				this.groupTableAttrs(this.users, "addUsers_action", () => this.showAddGroupDialog(GroupType.User)),
			),
			m(".h4.mt-32.mb-8", lang.getTranslationText("sharedMailboxes_label")),
			m(
				Table,
				this.groupTableAttrs(this.sharedMailboxes, "addSharedMailboxToAdminScope_action", () => this.showAddGroupDialog(GroupType.Mail)),
			),
		])
	}

	private localAdminsTableAttrs(): TableAttrs {
		return {
			columnHeading: ["name_label", "mailAddress_label"],
			columnWidths: [ColumnWidth.Largest, ColumnWidth.Largest],
			showActionButtonColumn: true,
			addButtonAttrs: {
				label: "assignLocalAdmin_action",
				icon: Icons.Plus,
				click: () => this.showAssignLocalAdminDialog(),
			},
			lines:
				this.localAdmins?.map(({ userId, userGroupInfo }) => ({
					cells: [userGroupInfo.name, userGroupInfo.mailAddress ?? ""],
					actionButtonAttrs: {
						label: "remove_action",
						icon: Icons.X,
						click: () => showProgressDialog("pleaseWait_msg", locator.userManagementFacade.revokeLocalAdminFromScope(userId, this.scope._id)),
					},
				})) ?? null,
		}
	}

	private groupTableAttrs(groupInfos: GroupInfo[] | null, addLabel: TranslationKey, onAdd: () => unknown): TableAttrs {
		return {
			columnHeading: ["name_label", "mailAddress_label"],
			columnWidths: [ColumnWidth.Largest, ColumnWidth.Largest],
			showActionButtonColumn: true,
			addButtonAttrs: {
				label: addLabel,
				icon: Icons.Plus,
				click: onAdd,
			},
			lines:
				groupInfos?.map(
					(groupInfo): TableLineAttrs => ({
						cells: [groupInfo.name, groupInfo.mailAddress ?? ""],
						actionButtonAttrs: {
							label: "remove_action",
							icon: Icons.X,
							click: () =>
								showProgressDialog("pleaseWait_msg", locator.userManagementFacade.removeGroupFromAdminScope(this.scope._id, groupInfo.group)),
						},
					}),
				) ?? null,
		}
	}

	private async showAddGroupDialog(groupType: GroupType.User | GroupType.Mail) {
		const customer = await locator.logins.getUserController().reloadCustomer()
		const listId = groupType === GroupType.User ? customer.userGroups : customer.teamGroups
		const alreadyAdded = (groupType === GroupType.User ? this.users : this.sharedMailboxes) ?? []
		const candidates = (await locator.entityClient.loadAll(GroupInfoTypeRef, listId))
			.filter((groupInfo) => groupInfo.groupType === groupType && groupInfo.deleted == null)
			.filter((groupInfo) => !alreadyAdded.some((added) => isSameId(added._id, groupInfo._id)))
			.sort(compareGroupInfos)

		showSelectionDialog(
			groupType === GroupType.User ? "addUsers_action" : "addSharedMailboxToAdminScope_action",
			groupType === GroupType.User ? "userColumn_label" : "sharedMailbox_label",
			candidates.map((groupInfo) => ({ name: getGroupInfoDisplayName(groupInfo), value: groupInfo.group })),
			(targetGroup) => locator.userManagementFacade.addGroupToAdminScope(this.scope._id, targetGroup),
		)
	}

	private async showAssignLocalAdminDialog() {
		const unassignedMembers = this.adminGroupMembers.filter((member) => !this.scope.admins.includes(member.user))
		// GroupMember does not tell whether a member is a local admin, only the admin group membership of the User does
		const localAdminUsers = (
			await locator.entityClient.loadMultiple(
				UserTypeRef,
				null,
				unassignedMembers.map((member) => member.user),
			)
		).filter(isLocalAdmin)
		const localAdminMembers = unassignedMembers.filter((member) => localAdminUsers.some((user) => elementIdToId(user._id) === member.user))
		if (localAdminMembers.length === 0) {
			return Dialog.message("noLocalAdminsAvailable_msg")
		}
		const userGroupInfos = await loadGroupInfosByIds(
			locator.entityClient,
			localAdminMembers.map((member) => member.userGroupInfo),
		)
		const items = localAdminMembers
			.map((member) => {
				const userGroupInfo = userGroupInfos.find((groupInfo) => isSameId(groupInfo._id, member.userGroupInfo))
				return { name: userGroupInfo ? getGroupInfoDisplayName(userGroupInfo) : member.user, value: member.user }
			})
			.sort((a, b) => a.name.localeCompare(b.name))

		showSelectionDialog("assignLocalAdmin_action", "localAdmin_label", items, (localAdminUser) =>
			locator.userManagementFacade.assignLocalAdminToScope(localAdminUser, this.scope._id),
		)
	}

	private async loadAll(): Promise<void> {
		await Promise.all([this.loadGroups(GroupType.User), this.loadGroups(GroupType.Mail), this.loadLocalAdmins()])
	}

	private async loadGroups(groupType: GroupType.User | GroupType.Mail): Promise<void> {
		const listId = groupType === GroupType.User ? this.scope.administratedUserGroups : this.scope.administratedTeamGroups
		const administratedGroups = await locator.entityClient.loadAll(AdministratedGroupTypeRef, listId)
		const groupInfos = (
			await loadGroupInfosByIds(
				locator.entityClient,
				administratedGroups.map((administratedGroup) => administratedGroup.groupInfo),
			)
		).sort(compareGroupInfos)
		if (groupType === GroupType.User) {
			this.users = groupInfos
		} else {
			this.sharedMailboxes = groupInfos
		}
		m.redraw()
	}

	private async loadLocalAdmins(): Promise<void> {
		const adminMembership = getAdminGroupMembership(locator.logins.getUserController().user)
		if (adminMembership == null) {
			return
		}
		this.adminGroupMembers = await locator.entityClient.loadAll(GroupMemberTypeRef, adminMembership.groupMember[0])
		const assignedMembers = this.adminGroupMembers.filter((member) => this.scope.admins.includes(member.user))
		const userGroupInfos = await loadGroupInfosByIds(
			locator.entityClient,
			assignedMembers.map((member) => member.userGroupInfo),
		)
		this.localAdmins = assignedMembers
			.flatMap((member) => {
				const userGroupInfo = userGroupInfos.find((groupInfo) => isSameId(groupInfo._id, member.userGroupInfo))
				return userGroupInfo ? [{ userId: member.user, userGroupInfo }] : []
			})
			.sort((a, b) => compareGroupInfos(a.userGroupInfo, b.userGroupInfo))
		m.redraw()
	}

	async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		for (const update of updates) {
			if (isUpdateForTypeRef(AdminScopeTypeRef, update) && update.operation === OperationType.UPDATE && update.instanceId === getElementId(this.scope)) {
				this.scope = await locator.entityClient.load(AdminScopeTypeRef, this.scope._id)
				await this.loadLocalAdmins()
			} else if (isUpdateForTypeRef(AdministratedGroupTypeRef, update)) {
				if (update.instanceListId === this.scope.administratedUserGroups) {
					await this.loadGroups(GroupType.User)
				} else if (update.instanceListId === this.scope.administratedTeamGroups) {
					await this.loadGroups(GroupType.Mail)
				}
			} else if (isUpdateForTypeRef(GroupMemberTypeRef, update)) {
				await this.loadLocalAdmins()
			} else if (isUpdateForTypeRef(GroupInfoTypeRef, update) && update.operation === OperationType.UPDATE) {
				const isShown = [...(this.users ?? []), ...(this.sharedMailboxes ?? []), ...(this.localAdmins ?? []).map((a) => a.userGroupInfo)].some(
					(groupInfo) => elementIdPart(groupInfo._id) === update.instanceId,
				)
				if (isShown) {
					await this.loadAll()
				}
			}
		}
	}
}

function showSelectionDialog<T>(
	title: TranslationKey,
	label: TranslationKey,
	items: ReadonlyArray<{ name: string; value: T }>,
	action: (value: T) => Promise<unknown>,
) {
	if (items.length === 0) {
		Dialog.message("noEntriesToAdd_msg")
		return
	}
	let selected = getFirstOrThrow(items).value
	Dialog.showActionDialog({
		title,
		child: {
			view: () =>
				m(DropDownSelector, {
					label,
					items,
					selectedValue: selected,
					selectionChangedHandler: (value: T) => (selected = value),
					dropdownWidth: 250,
				}),
		},
		allowOkWithReturn: true,
		okAction: (dialog: Dialog) => {
			dialog.close()
			void showProgressDialog("pleaseWait_msg", action(selected))
		},
	})
}
