import o from "@tutao/otest"
import { createTestEntity } from "../../../TestUtils"
import { matchers, object, verify, when } from "testdouble"
import { CustomUserCacheHandler } from "../../../../../src/applications/common/api/worker/rest/CustomUserCacheHandler"
import { SpamClassifierStorageFacade } from "../../../../../src/applications/common/api/worker/facades/lazy/SpamClassifierStorageFacade"

import { CacheStorage } from "../../../../../src/app-kit/local-store/CacheStorage"
import {
	AdministratedGroupTypeRef,
	AdminScopeTypeRef,
	GroupInfoTypeRef,
	GroupMembershipTypeRef,
	GroupMemberTypeRef,
	GroupTypeRef,
	UserTypeRef,
} from "@tutao/entities/sys"
import { LOCAL_ADMIN_CAPABILITY } from "../../../../../src/applications/common/api/common/utils/UserUtils"
import { GroupType } from "../../../../../src/entities/sys/Utils"
import { idToElementId } from "../../../../../src/platform-kit/meta"

o.spec("CustomUserCacheHandler", () => {
	let storage: CacheStorage
	let cache: CustomUserCacheHandler
	let spamClassifierStorageFacade: SpamClassifierStorageFacade

	o.beforeEach(async function () {
		storage = object()
		spamClassifierStorageFacade = object()
		cache = new CustomUserCacheHandler(storage, spamClassifierStorageFacade)
	})

	o.test("no membership change does not call deleteAllOwnedBy", async function () {
		const userId = "userId"
		const calendarGroupId = "calendarGroupId"
		const initialUser = createTestEntity(UserTypeRef, {
			_id: idToElementId(userId),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					_id: "mailShipId",
					groupType: GroupType.Mail,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					_id: "calendarShipId",
					group: calendarGroupId,
					groupType: GroupType.Calendar,
				}),
			],
		})

		when(storage.getUserId()).thenReturn(userId)
		when(storage.get(UserTypeRef, null, userId)).thenResolve(initialUser)

		await cache.onBeforeCacheUpdate(initialUser)

		verify(storage.deleteAllOwnedBy(matchers.anything()), { times: 0 })
		verify(spamClassifierStorageFacade.deleteSpamClassificationModel(matchers.anything()), { times: 0 })
	})

	o.test("membership change deletes calls deleteAllOwnedBy", async function () {
		const userId = "userId"
		const calendarGroupId = "calendarGroupId"
		const initialUser = createTestEntity(UserTypeRef, {
			_id: idToElementId(userId),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					_id: "mailShipId",
					groupType: GroupType.Mail,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					_id: "calendarShipId",
					group: calendarGroupId,
					groupType: GroupType.Calendar,
				}),
			],
		})

		const updatedUser = createTestEntity(UserTypeRef, {
			_id: idToElementId(userId),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					_id: "mailShipId",
					groupType: GroupType.Mail,
				}),
			],
		})

		when(storage.getUserId()).thenReturn(userId)
		when(storage.get(UserTypeRef, null, userId)).thenResolve(initialUser)

		await cache.onBeforeCacheUpdate(updatedUser)

		verify(storage.deleteAllOwnedBy(calendarGroupId), { times: 1 })
		verify(spamClassifierStorageFacade.deleteSpamClassificationModel(matchers.anything()), { times: 0 })
	})

	o.test("mail membership change deletes calls deleteSpamClassificationModel", async function () {
		const userId = "userId"
		const mailGroupId = "mailGroupId"
		const initialUser = createTestEntity(UserTypeRef, {
			_id: idToElementId(userId),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					_id: "mailShipId",
					group: mailGroupId,
					groupType: GroupType.Mail,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					_id: "calendarShipId",
					group: "calendarGroupId",
					groupType: GroupType.Calendar,
				}),
			],
		})

		const updatedUser = createTestEntity(UserTypeRef, {
			_id: idToElementId(userId),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					_id: "calendarShipId",
					group: "calendarGroupId",
					groupType: GroupType.Calendar,
				}),
			],
		})

		when(storage.getUserId()).thenReturn(userId)
		when(storage.get(UserTypeRef, null, userId)).thenResolve(initialUser)

		await cache.onBeforeCacheUpdate(updatedUser)

		verify(storage.deleteAllOwnedBy(mailGroupId), { times: 1 })
		verify(spamClassifierStorageFacade.deleteSpamClassificationModel(mailGroupId), { times: 1 })
	})

	o.test("membership change but for another user does nothing", async function () {
		const userId = "userId"
		const calendarGroupId = "calendarGroupId"
		const initialUser = createTestEntity(UserTypeRef, {
			_id: idToElementId(userId),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					_id: "mailShipId",
					groupType: GroupType.Mail,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					_id: "calendarShipId",
					group: calendarGroupId,
					groupType: GroupType.Calendar,
				}),
			],
		})

		const updatedUser = createTestEntity(UserTypeRef, {
			_id: idToElementId(userId),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					_id: "mailShipId",
					groupType: GroupType.Mail,
				}),
			],
		})

		when(storage.getUserId()).thenReturn("anotherUser")
		when(storage.get(UserTypeRef, null, userId)).thenResolve(initialUser)

		await cache.onBeforeCacheUpdate(updatedUser)

		verify(storage.deleteAllOwnedBy(matchers.anything()), { times: 0 })
		verify(spamClassifierStorageFacade.deleteSpamClassificationModel(matchers.anything()), { times: 0 })
	})

	o.spec("local admin removed from an admin scope", function () {
		const userId = "userId"
		const scopeA = createTestEntity(AdminScopeTypeRef, {
			_id: ["scopes", "A"],
			administratedUserGroups: "A-users",
			administratedMailGroups: "A-mail",
		})
		const scopeB = createTestEntity(AdminScopeTypeRef, {
			_id: ["scopes", "B"],
			administratedUserGroups: "B-users",
			administratedMailGroups: "B-mail",
		})

		function administratedGroup(listId: Id, groupId: Id, groupInfo: IdTuple) {
			return createTestEntity(AdministratedGroupTypeRef, { _id: [listId, groupId], groupInfo })
		}

		function makeUser(assignedAdminScopes: IdTuple[], capability: NumberString | null = LOCAL_ADMIN_CAPABILITY, extraGroups: Id[] = []) {
			return createTestEntity(UserTypeRef, {
				_id: idToElementId(userId),
				userGroup: createTestEntity(GroupMembershipTypeRef, { _id: "userShip", group: "ownUserGroup", groupType: GroupType.User }),
				memberships: [
					createTestEntity(GroupMembershipTypeRef, {
						_id: "adminShip",
						group: "adminGroup",
						groupType: GroupType.Admin,
						capability,
						assignedAdminScopes,
					}),
					...extraGroups.map((group) => createTestEntity(GroupMembershipTypeRef, { _id: `${group}Ship`, group, groupType: GroupType.Mail })),
				],
			})
		}

		o.beforeEach(function () {
			when(storage.getUserId()).thenReturn(userId)
			when(storage.getWholeList(matchers.anything(), matchers.anything())).thenResolve([])
			when(storage.get(AdminScopeTypeRef, "scopes", "A")).thenResolve(scopeA)
			when(storage.get(AdminScopeTypeRef, "scopes", "B")).thenResolve(scopeB)
			// user1 and mailbox1 are only in scope A, user2 is in both scopes
			when(storage.getWholeList(AdministratedGroupTypeRef, "A-users")).thenResolve([
				administratedGroup("A-users", "user1Group", ["userGroupInfos", "user1GroupInfo"]),
				administratedGroup("A-users", "user2Group", ["userGroupInfos", "user2GroupInfo"]),
			])
			when(storage.getWholeList(AdministratedGroupTypeRef, "A-mail")).thenResolve([
				administratedGroup("A-mail", "mailbox1Group", ["teamGroupInfos", "mailbox1GroupInfo"]),
			])
			when(storage.getWholeList(AdministratedGroupTypeRef, "B-users")).thenResolve([
				administratedGroup("B-users", "user2Group", ["userGroupInfos", "user2GroupInfo"]),
			])
			when(storage.get(GroupTypeRef, null, "user1Group")).thenResolve(
				createTestEntity(GroupTypeRef, { _id: idToElementId("user1Group"), user: "user1", members: "user1Members" }),
			)
			when(storage.get(GroupTypeRef, null, "mailbox1Group")).thenResolve(
				createTestEntity(GroupTypeRef, { _id: idToElementId("mailbox1Group"), user: null, members: "mailbox1Members" }),
			)
			when(storage.getWholeList(GroupMemberTypeRef, "mailbox1Members")).thenResolve([
				createTestEntity(GroupMemberTypeRef, { _id: ["mailbox1Members", "member1"] }),
			])
		})

		o.test("deletes the revoked scope and the groups that are not administrated through another scope", async function () {
			when(storage.get(UserTypeRef, null, userId)).thenResolve(makeUser([scopeA._id, scopeB._id]))

			await cache.onBeforeCacheUpdate(makeUser([scopeB._id]))

			verify(storage.deleteIfExists(UserTypeRef, null, "user1"))
			verify(storage.deleteIfExists(GroupTypeRef, null, "user1Group"))
			verify(storage.deleteIfExists(GroupInfoTypeRef, "userGroupInfos", "user1GroupInfo"))
			verify(storage.deleteIfExists(GroupTypeRef, null, "mailbox1Group"))
			verify(storage.deleteIfExists(GroupInfoTypeRef, "teamGroupInfos", "mailbox1GroupInfo"))
			verify(storage.deleteRange(GroupMemberTypeRef, "mailbox1Members"))
			verify(storage.deleteMultiple(GroupMemberTypeRef, [["mailbox1Members", "member1"]]))

			verify(storage.deleteRange(AdministratedGroupTypeRef, "A-users"))
			verify(storage.deleteRange(AdministratedGroupTypeRef, "A-mail"))
			verify(storage.deleteIfExists(AdminScopeTypeRef, "scopes", "A"))

			// user2 is still administrated through scope B
			verify(storage.deleteIfExists(GroupTypeRef, null, "user2Group"), { times: 0 })
			verify(storage.deleteIfExists(GroupInfoTypeRef, "userGroupInfos", "user2GroupInfo"), { times: 0 })
			verify(storage.deleteIfExists(AdminScopeTypeRef, "scopes", "B"), { times: 0 })
			verify(storage.deleteAllOwnedBy(matchers.anything()), { times: 0 })
		})

		o.test("drops the cached GroupInfo range if the deleted GroupInfo is part of it", async function () {
			when(storage.get(UserTypeRef, null, userId)).thenResolve(makeUser([scopeA._id, scopeB._id]))
			when(storage.isElementIdInCacheRange(GroupInfoTypeRef, "userGroupInfos", "user1GroupInfo")).thenResolve(true)

			await cache.onBeforeCacheUpdate(makeUser([scopeB._id]))

			verify(storage.deleteRange(GroupInfoTypeRef, "userGroupInfos"))
			verify(storage.deleteRange(GroupInfoTypeRef, "teamGroupInfos"), { times: 0 })
		})

		o.test("does not delete groups the local admin is a member of", async function () {
			when(storage.get(UserTypeRef, null, userId)).thenResolve(makeUser([scopeA._id], LOCAL_ADMIN_CAPABILITY, ["mailbox1Group"]))

			await cache.onBeforeCacheUpdate(makeUser([], LOCAL_ADMIN_CAPABILITY, ["mailbox1Group"]))

			verify(storage.deleteIfExists(GroupTypeRef, null, "mailbox1Group"), { times: 0 })
			verify(storage.deleteIfExists(GroupInfoTypeRef, "teamGroupInfos", "mailbox1GroupInfo"), { times: 0 })
			verify(storage.deleteIfExists(GroupTypeRef, null, "user1Group"))
			verify(storage.deleteIfExists(AdminScopeTypeRef, "scopes", "A"))
		})

		o.test("nothing is deleted when the local admin is promoted to global admin", async function () {
			when(storage.get(UserTypeRef, null, userId)).thenResolve(makeUser([scopeA._id, scopeB._id]))

			await cache.onBeforeCacheUpdate(makeUser([], null))

			verify(storage.deleteIfExists(matchers.anything(), matchers.anything(), matchers.anything()), { times: 0 })
			verify(storage.deleteRange(matchers.anything(), matchers.anything()), { times: 0 })
		})

		o.test("nothing is deleted when no scope is revoked", async function () {
			when(storage.get(UserTypeRef, null, userId)).thenResolve(makeUser([scopeA._id]))

			await cache.onBeforeCacheUpdate(makeUser([scopeA._id, scopeB._id]))

			verify(storage.deleteIfExists(matchers.anything(), matchers.anything(), matchers.anything()), { times: 0 })
			verify(storage.deleteRange(matchers.anything(), matchers.anything()), { times: 0 })
		})
	})
})
