import { CustomCacheHandler } from "../../../../../app-kit/local-store/CustomCacheHandler"
import { elementIdPart, elementIdToId, getElementId, idToElementId, isSameId, isSameSingleId, listIdPart, ListElementEntity, TypeRef } from "@tutao/meta"
import { difference } from "@tutao/utils"
import { SpamClassifierStorageFacade } from "../facades/lazy/SpamClassifierStorageFacade"
import { CacheStorage } from "../../../../../app-kit/local-store/CacheStorage"
import {
	AdministratedGroupTypeRef,
	AdminScope,
	AdminScopeTypeRef,
	GroupInfoTypeRef,
	GroupMemberTypeRef,
	GroupTypeRef,
	User,
	UserTypeRef,
} from "@tutao/entities/sys"
import { GroupType } from "../../../../../entities/sys/Utils"
import { getAdminGroupMembership, LOCAL_ADMIN_CAPABILITY } from "../../common/utils/UserUtils"

/**
 * Handles tracking dropped memberships for users by clearing entities the user no longer has access to.
 */
export class CustomUserCacheHandler implements CustomCacheHandler<User> {
	constructor(
		private readonly storage: CacheStorage,
		private readonly spamClassifierStorageFacade?: SpamClassifierStorageFacade,
	) {}

	async onBeforeCacheUpdate(newUser: User) {
		const id = elementIdToId(newUser._id)
		const currentId = this.storage.getUserId()
		if (isSameSingleId(currentId, id)) {
			const oldUser = await this.storage.get(UserTypeRef, null, id)
			if (oldUser == null) {
				return
			}
			// When we are removed from a group, we just get an update for our user
			// with no membership on it. We need to clean up all the entities that
			// belong to that group since we shouldn't be able to access them anymore,
			// and we won't get any update or another chance to clean them up.
			const removedShips = difference(oldUser.memberships, newUser.memberships, (l, r) => l._id === r._id)
			for (const ship of removedShips) {
				console.log("Lost membership on ", ship._id, ship.groupType)
				await this.storage.deleteAllOwnedBy(ship.group)
				if (ship.groupType === GroupType.Mail) {
					await this.spamClassifierStorageFacade?.deleteSpamClassificationModel(ship.group)
				}
			}

			await this.deleteRevokedAdminScopes(oldUser, newUser)
		}
	}

	/**
	 * A local admin who is removed from an admin scope keeps the admin group membership, so deleteAllOwnedBy() does not apply. We remove the scope
	 * and the instances of the groups that are not administrated through any of the remaining scopes. Only instances that are in the cache can be
	 * found, which is fine because the others do not need to be removed.
	 */
	private async deleteRevokedAdminScopes(oldUser: User, newUser: User) {
		const oldAdminShip = getAdminGroupMembership(oldUser)
		const newAdminShip = getAdminGroupMembership(newUser)
		// a global admin may access all groups, and losing the admin membership is handled by deleteAllOwnedBy()
		if (oldAdminShip == null || newAdminShip == null || newAdminShip.capability !== LOCAL_ADMIN_CAPABILITY) {
			return
		}
		const revokedScopeIds = difference(oldAdminShip.assignedAdminScopes, newAdminShip.assignedAdminScopes, isSameId)
		if (revokedScopeIds.length === 0) {
			return
		}

		const stillAdministrated = new Set<Id>()
		for (const scopeId of newAdminShip.assignedAdminScopes) {
			const scope = await this.storage.get(AdminScopeTypeRef, listIdPart(scopeId), elementIdPart(scopeId))
			if (scope != null) {
				for (const administratedGroup of await this.getAdministratedGroups(scope)) {
					stillAdministrated.add(getElementId(administratedGroup))
				}
			}
		}
		const ownGroups = new Set(newUser.memberships.map((ship) => ship.group).concat(newUser.userGroup.group))

		for (const scopeId of revokedScopeIds) {
			console.log("Lost admin scope ", scopeId)
			const scope = await this.storage.get(AdminScopeTypeRef, listIdPart(scopeId), elementIdPart(scopeId))
			if (scope == null) {
				continue
			}
			for (const administratedGroup of await this.getAdministratedGroups(scope)) {
				// the element id of an AdministratedGroup is the id of the administrated group
				const groupId = getElementId(administratedGroup)
				if (!stillAdministrated.has(groupId) && !ownGroups.has(groupId)) {
					await this.deleteAdministratedGroupInstances(groupId, administratedGroup.groupInfo)
				}
			}
			await this.deleteWholeList(AdministratedGroupTypeRef, scope.administratedUserGroups)
			await this.deleteWholeList(AdministratedGroupTypeRef, scope.administratedMailGroups)
			await this.storage.deleteIfExists(AdminScopeTypeRef, listIdPart(scopeId), elementIdPart(scopeId))
		}
	}

	private async getAdministratedGroups(scope: AdminScope) {
		return [
			...(await this.storage.getWholeList(AdministratedGroupTypeRef, scope.administratedUserGroups)),
			...(await this.storage.getWholeList(AdministratedGroupTypeRef, scope.administratedMailGroups)),
		]
	}

	private async deleteAdministratedGroupInstances(groupId: Id, groupInfoId: IdTuple) {
		const group = await this.storage.get(GroupTypeRef, null, groupId)
		if (group != null) {
			if (group.user != null) {
				await this.storage.deleteIfExists(UserTypeRef, null, group.user)
			}
			await this.deleteWholeList(GroupMemberTypeRef, group.members)
			await this.storage.deleteIfExists(GroupTypeRef, null, groupId)
		}
		await this.deleteListElement(GroupInfoTypeRef, groupInfoId)
	}

	/**
	 * The element still exists on the server, so a cached range containing it would be incomplete without it.
	 */
	private async deleteListElement<T extends ListElementEntity>(typeRef: TypeRef<T>, id: IdTuple) {
		const [listId, elementId] = id
		if (await this.storage.isElementIdInCacheRange(typeRef, listId, elementId)) {
			await this.storage.deleteRange(typeRef, listId)
		}
		await this.storage.deleteIfExists(typeRef, listId, elementId)
	}

	private async deleteWholeList<T extends ListElementEntity>(typeRef: TypeRef<T>, listId: Id) {
		const elements = await this.storage.getWholeList(typeRef, listId)
		await this.storage.deleteRange(typeRef, listId)
		await this.storage.deleteMultiple(
			typeRef,
			elements.map((element) => element._id),
		)
	}
}
