import {
	AdministratedGroup,
	AdministratedGroupTypeRef,
	AdminScope,
	AdminScopeTypeRef,
	GroupInfo,
	GroupInfoTypeRef,
	User,
	UserTypeRef,
} from "@tutao/entities/sys"
import { GroupType } from "../../../../entities/sys/Utils"
import { EntityClient } from "../../../../platform-kit/network/EntityClient.js"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { elementIdPart, getElementId, listIdPart, OperationType } from "../../../../platform-kit/meta"
import { groupByAndMap, promiseMap } from "../../../../platform-kit/utils"
import { NotAuthorizedError, NotFoundError } from "../../../../platform-kit/rest-client/error"
import { ListElementListModel } from "../../misc/ListElementListModel.js"
import { getAdminGroupMembership } from "../../api/common/utils/UserUtils.js"

export const enum ScopedGroupKind {
	User = "user",
	Team = "team",
}

export interface ScopedGroupInfoChanges {
	added: IdTuple[]
	removed: IdTuple[]
}

interface ScopeState {
	readonly administratedGroupsListId: Id
	readonly groupInfos: Map<Id, IdTuple>
}

const NO_CHANGES: ScopedGroupInfoChanges = Object.freeze({ added: [], removed: [] })

/**
 * Keeps track of the users or shared mailboxes a local admin may manage.
 *
 * A local admin may be assigned to multiple admin scopes and a group may be part of several of these scopes, so we keep track of the scopes that
 * contain each group. A group is only removed once it is not part of any assigned scope anymore.
 */
export class LocalAdminScopedGroups {
	private readonly scopes: Map<Id, ScopeState> = new Map()
	/** GroupInfo element id -> AdminScope element ids of all assigned scopes containing the group */
	private readonly scopesByGroupInfo: Map<Id, Set<Id>> = new Map()
	private readonly groupInfoIds: Map<Id, IdTuple> = new Map()

	constructor(
		private readonly entityClient: EntityClient,
		private readonly kind: ScopedGroupKind,
		private readonly loadAssignedAdminScopes: () => Promise<ReadonlyArray<IdTuple>>,
	) {}

	async loadGroupInfos(): Promise<GroupInfo[]> {
		this.scopes.clear()
		this.scopesByGroupInfo.clear()
		this.groupInfoIds.clear()

		const assignedScopes = await this.loadAssignedAdminScopes()
		await promiseMap(assignedScopes, (scopeId) => this.addScope(scopeId), { concurrency: 5 })
		return loadGroupInfosByIds(this.entityClient, Array.from(this.groupInfoIds.values()))
	}

	contains(groupInfoId: IdTuple): boolean {
		const knownId = this.groupInfoIds.get(elementIdPart(groupInfoId))
		return knownId != null && listIdPart(knownId) === listIdPart(groupInfoId)
	}

	/**
	 * Must be called when the scopes assigned to the local admin might have changed (the assigned scopes are part of the admin group membership,
	 * so this is the case when the local admin's User is updated).
	 */
	async syncAssignedScopes(): Promise<ScopedGroupInfoChanges> {
		const assignedScopes = await this.loadAssignedAdminScopes()
		const assignedScopeElementIds = new Set(assignedScopes.map(elementIdPart))
		const changes: ScopedGroupInfoChanges = { added: [], removed: [] }

		// add the new scopes first so that groups which are part of a new and a revoked scope are not removed and added again
		for (const scopeId of assignedScopes) {
			if (!this.scopes.has(elementIdPart(scopeId))) {
				changes.added.push(...(await this.addScope(scopeId)))
			}
		}
		for (const scopeElementId of Array.from(this.scopes.keys())) {
			if (!assignedScopeElementIds.has(scopeElementId)) {
				changes.removed.push(...this.removeScope(scopeElementId))
			}
		}
		return changes
	}

	async onEntityUpdate(update: EntityUpdateData): Promise<ScopedGroupInfoChanges> {
		if (isUpdateForTypeRef(AdministratedGroupTypeRef, update) && update.instanceListId != null) {
			const scopeElementId = this.findScopeByAdministratedGroupsList(update.instanceListId)
			if (scopeElementId == null) {
				return NO_CHANGES
			}
			if (update.operation === OperationType.CREATE) {
				const administratedGroup = await this.loadAdministratedGroup([update.instanceListId, update.instanceId])
				if (administratedGroup == null || !this.isTrackedGroupType(administratedGroup)) {
					return NO_CHANGES
				}
				const added = this.addAdministratedGroup(scopeElementId, administratedGroup)
				return { added: added ? [administratedGroup.groupInfo] : [], removed: [] }
			} else if (update.operation === OperationType.DELETE) {
				const removed = this.removeAdministratedGroup(scopeElementId, update.instanceId)
				return { added: [], removed: removed ? [removed] : [] }
			}
		} else if (isUpdateForTypeRef(AdminScopeTypeRef, update) && update.operation === OperationType.DELETE && this.scopes.has(update.instanceId)) {
			return { added: [], removed: this.removeScope(update.instanceId) }
		}
		return NO_CHANGES
	}

	loadMultipleGroupInfos(groupInfoIds: ReadonlyArray<IdTuple>): Promise<GroupInfo[]> {
		return loadGroupInfosByIds(this.entityClient, groupInfoIds)
	}

	private async addScope(scopeId: IdTuple): Promise<IdTuple[]> {
		let scope: AdminScope
		let administratedGroups: AdministratedGroup[]
		try {
			scope = await this.entityClient.load(AdminScopeTypeRef, scopeId)
			const listId = this.getAdministratedGroupsListId(scope)
			administratedGroups = await this.entityClient.loadAll(AdministratedGroupTypeRef, listId)
		} catch (e) {
			if (e instanceof NotFoundError || e instanceof NotAuthorizedError) {
				console.log("could not load admin scope", scopeId, e)
				return []
			}
			throw e
		}

		const scopeElementId = getElementId(scope)
		if (this.scopes.has(scopeElementId)) {
			return []
		}
		this.scopes.set(scopeElementId, { administratedGroupsListId: this.getAdministratedGroupsListId(scope), groupInfos: new Map() })
		const added: IdTuple[] = []
		for (const administratedGroup of administratedGroups) {
			if (this.isTrackedGroupType(administratedGroup) && this.addAdministratedGroup(scopeElementId, administratedGroup)) {
				added.push(administratedGroup.groupInfo)
			}
		}
		return added
	}

	private removeScope(scopeElementId: Id): IdTuple[] {
		const scope = this.scopes.get(scopeElementId)
		if (scope == null) {
			return []
		}
		const removed: IdTuple[] = []
		for (const administratedGroupElementId of Array.from(scope.groupInfos.keys())) {
			const removedGroupInfo = this.removeAdministratedGroup(scopeElementId, administratedGroupElementId)
			if (removedGroupInfo) {
				removed.push(removedGroupInfo)
			}
		}
		this.scopes.delete(scopeElementId)
		return removed
	}

	/**
	 * @return true if the group was not part of any other assigned scope before (became visible)
	 */
	private addAdministratedGroup(scopeElementId: Id, administratedGroup: AdministratedGroup): boolean {
		const scope = this.scopes.get(scopeElementId)
		if (scope == null) {
			return false
		}
		const groupInfoElementId = elementIdPart(administratedGroup.groupInfo)
		scope.groupInfos.set(getElementId(administratedGroup), administratedGroup.groupInfo)

		let containingScopes = this.scopesByGroupInfo.get(groupInfoElementId)
		const newlyVisible = containingScopes == null || containingScopes.size === 0
		if (containingScopes == null) {
			containingScopes = new Set()
			this.scopesByGroupInfo.set(groupInfoElementId, containingScopes)
		}
		containingScopes.add(scopeElementId)
		this.groupInfoIds.set(groupInfoElementId, administratedGroup.groupInfo)
		return newlyVisible
	}

	/**
	 * @return the id of the GroupInfo if it is not part of any assigned scope anymore, null otherwise
	 */
	private removeAdministratedGroup(scopeElementId: Id, administratedGroupElementId: Id): IdTuple | null {
		const scope = this.scopes.get(scopeElementId)
		const groupInfoId = scope?.groupInfos.get(administratedGroupElementId)
		if (scope == null || groupInfoId == null) {
			return null
		}
		scope.groupInfos.delete(administratedGroupElementId)

		const groupInfoElementId = elementIdPart(groupInfoId)
		const containingScopes = this.scopesByGroupInfo.get(groupInfoElementId)
		if (containingScopes == null) {
			return null
		}
		// the same group might be referenced by another AdministratedGroup of the same scope
		const stillInScope = Array.from(scope.groupInfos.values()).some((id) => elementIdPart(id) === groupInfoElementId)
		if (!stillInScope) {
			containingScopes.delete(scopeElementId)
		}
		if (containingScopes.size === 0) {
			this.scopesByGroupInfo.delete(groupInfoElementId)
			this.groupInfoIds.delete(groupInfoElementId)
			return groupInfoId
		}
		return null
	}

	private async loadAdministratedGroup(id: IdTuple): Promise<AdministratedGroup | null> {
		try {
			return await this.entityClient.load(AdministratedGroupTypeRef, id)
		} catch (e) {
			if (e instanceof NotFoundError || e instanceof NotAuthorizedError) {
				return null
			}
			throw e
		}
	}

	private findScopeByAdministratedGroupsList(listId: Id): Id | null {
		for (const [scopeElementId, scope] of this.scopes) {
			if (scope.administratedGroupsListId === listId) {
				return scopeElementId
			}
		}
		return null
	}

	private getAdministratedGroupsListId(scope: AdminScope): Id {
		return this.kind === ScopedGroupKind.User ? scope.administratedUserGroups : scope.administratedTeamGroups
	}

	private isTrackedGroupType(administratedGroup: AdministratedGroup): boolean {
		return administratedGroup.groupType === (this.kind === ScopedGroupKind.User ? GroupType.User : GroupType.Mail)
	}
}

export async function loadGroupInfosByIds(entityClient: EntityClient, groupInfoIds: ReadonlyArray<IdTuple>): Promise<GroupInfo[]> {
	const byListId = groupByAndMap(groupInfoIds, listIdPart, elementIdPart)
	const result: GroupInfo[] = []
	for (const [listId, elementIds] of byListId) {
		result.push(...(await entityClient.loadMultiple(GroupInfoTypeRef, listId, elementIds)))
	}
	return result
}

export async function applyScopedGroupInfoChanges(
	scopedGroups: LocalAdminScopedGroups,
	listModel: ListElementListModel<GroupInfo>,
	changes: ScopedGroupInfoChanges,
): Promise<void> {
	for (const removed of changes.removed) {
		await listModel.onEntityUpdateReceived(listIdPart(removed), elementIdPart(removed), OperationType.DELETE)
	}
	if (changes.added.length > 0) {
		const added = await scopedGroups.loadMultipleGroupInfos(changes.added)
		// the group might have been removed again while we were loading
		await listModel.insertItems(added.filter((groupInfo) => scopedGroups.contains(groupInfo._id)))
	}
}

export async function loadAssignedAdminScopes(entityClient: EntityClient, userId: User["_id"]): Promise<IdTuple[]> {
	const user = await entityClient.load(UserTypeRef, userId)
	return getAdminGroupMembership(user)?.assignedAdminScopes ?? []
}
