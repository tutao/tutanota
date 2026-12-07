import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { AdministratedGroup, AdministratedGroupTypeRef, AdminScope, AdminScopeTypeRef, GroupInfo, GroupInfoTypeRef } from "@tutao/entities/sys"
import { EntityClient } from "../../../src/platform-kit/network/EntityClient.js"
import {
	applyScopedGroupInfoChanges,
	LocalAdminScopedGroups,
	ScopedGroupKind,
} from "../../../src/applications/common/settings/adminscope/LocalAdminScopedGroups.js"
import { GroupType } from "../../../src/entities/sys/Utils"
import { createTestEntity } from "../TestUtils.js"
import { EntityUpdateData } from "../../../src/platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { elementIdPart, getElementId, OperationType, TypeRef } from "../../../src/platform-kit/meta"
import { ListElementListModel } from "../../../src/applications/common/misc/ListElementListModel.js"
import { ListAutoSelectBehavior } from "../../../src/applications/common/misc/DeviceConfig.js"
import { NotFoundError } from "../../../src/platform-kit/rest-client/error"

const { anything } = matchers

const USER_GROUP_INFOS = "userGroupInfos"
const MAIL_GROUP_INFOS = "teamGroupInfos"
const SCOPES = "adminScopes"

function makeScope(name: string): AdminScope {
	return createTestEntity(AdminScopeTypeRef, {
		_id: [SCOPES, name],
		name,
		administratedUserGroups: `${name}-users`,
		administratedTeamGroups: `${name}-team`,
		admins: [],
	})
}

function makeAdministratedGroup(listId: Id, groupInfoId: IdTuple, groupType: GroupType): AdministratedGroup {
	return createTestEntity(AdministratedGroupTypeRef, { _id: [listId, `group-${elementIdPart(groupInfoId)}`], groupInfo: groupInfoId, groupType })
}

function makeGroupInfo(id: IdTuple): GroupInfo {
	return createTestEntity(GroupInfoTypeRef, { _id: id, name: elementIdPart(id), group: `group-${elementIdPart(id)}`, mailAddressAliases: [] })
}

function makeUpdate(typeRef: TypeRef<any>, instanceListId: Id | null, instanceId: Id, operation: OperationType): EntityUpdateData {
	return downcastUpdate({ typeRef, instanceListId, instanceId, operation, instance: null, blobInstance: null, patches: null })
}

function downcastUpdate(update: Partial<EntityUpdateData>): EntityUpdateData {
	return update as EntityUpdateData
}

function elementIds(ids: ReadonlyArray<IdTuple>): Id[] {
	return ids.map(elementIdPart).sort()
}

o.spec("LocalAdminScopedGroups", function () {
	const user1: IdTuple = [USER_GROUP_INFOS, "user1"]
	const user2: IdTuple = [USER_GROUP_INFOS, "user2"]
	const user3: IdTuple = [USER_GROUP_INFOS, "user3"]
	const user4: IdTuple = [USER_GROUP_INFOS, "user4"]
	const mailbox1: IdTuple = [MAIL_GROUP_INFOS, "mailbox1"]
	const mailbox2: IdTuple = [MAIL_GROUP_INFOS, "mailbox2"]

	let entityClient: EntityClient
	let assignedScopes: IdTuple[]
	let scopeA: AdminScope
	let scopeB: AdminScope
	let scopeC: AdminScope
	let administratedGroups: Map<Id, AdministratedGroup[]>

	o.beforeEach(function () {
		entityClient = object()
		scopeA = makeScope("A")
		scopeB = makeScope("B")
		scopeC = makeScope("C")
		assignedScopes = [scopeA._id, scopeB._id]
		administratedGroups = new Map([
			// user2 and mailbox1 are part of both scopes A and B
			[
				scopeA.administratedUserGroups,
				[makeAdministratedGroup("A-users", user1, GroupType.User), makeAdministratedGroup("A-users", user2, GroupType.User)],
			],
			[
				scopeB.administratedUserGroups,
				[makeAdministratedGroup("B-users", user2, GroupType.User), makeAdministratedGroup("B-users", user3, GroupType.User)],
			],
			[
				scopeC.administratedUserGroups,
				[makeAdministratedGroup("C-users", user3, GroupType.User), makeAdministratedGroup("C-users", user4, GroupType.User)],
			],
			[scopeA.administratedTeamGroups, [makeAdministratedGroup("A-team", mailbox1, GroupType.Mail)]],
			[
				scopeB.administratedTeamGroups,
				[makeAdministratedGroup("B-team", mailbox1, GroupType.Mail), makeAdministratedGroup("B-team", mailbox2, GroupType.Mail)],
			],
			[scopeC.administratedTeamGroups, []],
		])

		for (const scope of [scopeA, scopeB, scopeC]) {
			when(entityClient.load(AdminScopeTypeRef, scope._id)).thenResolve(scope)
		}
		when(entityClient.loadAll(AdministratedGroupTypeRef, anything())).thenDo(async (_, listId: Id) => administratedGroups.get(listId) ?? [])
		when(entityClient.loadMultiple(GroupInfoTypeRef, anything(), anything())).thenDo(async (_, listId: Id, ids: Id[]) =>
			ids.map((id) => makeGroupInfo([listId, id])),
		)
	})

	function makeScopedGroups(kind: ScopedGroupKind): LocalAdminScopedGroups {
		return new LocalAdminScopedGroups(entityClient, kind, async () => assignedScopes)
	}

	o.spec("loading", function () {
		o.test("loads the users of all assigned scopes without duplicates", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)

			const groupInfos = await scopedGroups.loadGroupInfos()

			o.check(groupInfos.map(getElementId).sort()).deepEquals(["user1", "user2", "user3"])
			verify(entityClient.loadMultiple(GroupInfoTypeRef, USER_GROUP_INFOS, anything()), { times: 1 })
			o.check(scopedGroups.contains(user2)).equals(true)
			o.check(scopedGroups.contains(user4)).equals(false)
		})

		o.test("loads the shared mailboxes of all assigned scopes without duplicates", async function () {
			const groupInfos = await makeScopedGroups(ScopedGroupKind.Team).loadGroupInfos()
			o.check(groupInfos.map(getElementId).sort()).deepEquals(["mailbox1", "mailbox2"])
		})

		o.test("ignores groups of the wrong type", async function () {
			administratedGroups.get(scopeA.administratedUserGroups)!.push(makeAdministratedGroup("A-users", mailbox2, GroupType.Mail))
			const groupInfos = await makeScopedGroups(ScopedGroupKind.User).loadGroupInfos()
			o.check(groupInfos.map(getElementId).sort()).deepEquals(["user1", "user2", "user3"])
		})

		o.test("skips scopes that can not be loaded anymore", async function () {
			when(entityClient.load(AdminScopeTypeRef, scopeB._id)).thenReject(new NotFoundError("deleted"))
			const groupInfos = await makeScopedGroups(ScopedGroupKind.User).loadGroupInfos()
			o.check(groupInfos.map(getElementId).sort()).deepEquals(["user1", "user2"])
		})

		o.test("no assigned scopes", async function () {
			assignedScopes = []
			const groupInfos = await makeScopedGroups(ScopedGroupKind.User).loadGroupInfos()
			o.check(groupInfos).deepEquals([])
		})
	})

	o.spec("AdministratedGroup updates", function () {
		o.test("removing a group that is in two scopes only removes it once it is in none of them", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			const firstRemoval = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "A-users", "group-user2", OperationType.DELETE))
			o.check(firstRemoval).deepEquals({ added: [], removed: [] })
			o.check(scopedGroups.contains(user2)).equals(true)

			const secondRemoval = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "B-users", "group-user2", OperationType.DELETE))
			o.check(secondRemoval).deepEquals({ added: [], removed: [user2] })
			o.check(scopedGroups.contains(user2)).equals(false)
		})

		o.test("removing a group that is only in one scope removes it", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			const changes = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "A-users", "group-user1", OperationType.DELETE))
			o.check(changes).deepEquals({ added: [], removed: [user1] })
		})

		o.test("adding a new group to a scope makes it visible", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()
			const newGroup = makeAdministratedGroup("A-users", user4, GroupType.User)
			when(entityClient.load(AdministratedGroupTypeRef, newGroup._id)).thenResolve(newGroup)

			const changes = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "A-users", "group-user4", OperationType.CREATE))

			o.check(changes).deepEquals({ added: [user4], removed: [] })
			o.check(scopedGroups.contains(user4)).equals(true)
		})

		o.test("adding an already visible group to another scope does not add it again but keeps it when removed from the first scope", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()
			const newGroup = makeAdministratedGroup("B-users", user1, GroupType.User)
			when(entityClient.load(AdministratedGroupTypeRef, newGroup._id)).thenResolve(newGroup)

			const added = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "B-users", "group-user1", OperationType.CREATE))
			o.check(added).deepEquals({ added: [], removed: [] })

			const removed = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "A-users", "group-user1", OperationType.DELETE))
			o.check(removed).deepEquals({ added: [], removed: [] })
			o.check(scopedGroups.contains(user1)).equals(true)
		})

		o.test("groups of the wrong type are ignored", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()
			const mailGroup = makeAdministratedGroup("A-users", mailbox2, GroupType.Mail)
			when(entityClient.load(AdministratedGroupTypeRef, mailGroup._id)).thenResolve(mailGroup)

			const changes = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "A-users", "group-mailbox2", OperationType.CREATE))
			o.check(changes).deepEquals({ added: [], removed: [] })
		})

		o.test("updates for scopes that are not assigned are ignored", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			const changes = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "C-users", "group-user4", OperationType.CREATE))

			o.check(changes).deepEquals({ added: [], removed: [] })
			verify(entityClient.load(AdministratedGroupTypeRef, anything()), { times: 0 })
		})

		o.test("updates of the mail groups list are ignored when tracking users", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			const changes = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "A-team", "group-mailbox1", OperationType.DELETE))
			o.check(changes).deepEquals({ added: [], removed: [] })
		})

		o.test("shared mailbox in two scopes", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.Team)
			await scopedGroups.loadGroupInfos()

			o.check(await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "B-team", "group-mailbox1", OperationType.DELETE))).deepEquals({
				added: [],
				removed: [],
			})
			o.check(await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "A-team", "group-mailbox1", OperationType.DELETE))).deepEquals({
				added: [],
				removed: [mailbox1],
			})
		})
	})

	o.spec("assigned scope updates", function () {
		o.test("revoking a scope only removes the groups that are not part of another assigned scope", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			assignedScopes = [scopeB._id]
			const changes = await scopedGroups.syncAssignedScopes()

			o.check(changes).deepEquals({ added: [], removed: [user1] })
			o.check(scopedGroups.contains(user2)).equals(true)
			o.check(scopedGroups.contains(user3)).equals(true)
		})

		o.test("assigning a new scope adds the groups that were not visible before", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			assignedScopes = [scopeA._id, scopeB._id, scopeC._id]
			const changes = await scopedGroups.syncAssignedScopes()

			// user3 is already visible through scope B
			o.check(changes).deepEquals({ added: [user4], removed: [] })

			// after revoking B, user3 is still visible through C
			assignedScopes = [scopeA._id, scopeC._id]
			o.check(await scopedGroups.syncAssignedScopes()).deepEquals({ added: [], removed: [] })
		})

		o.test("AdministratedGroup updates of a newly assigned scope are processed", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()
			assignedScopes = [scopeC._id]
			const changes = await scopedGroups.syncAssignedScopes()
			o.check({ added: elementIds(changes.added), removed: elementIds(changes.removed) }).deepEquals({
				added: ["user4"],
				removed: ["user1", "user2"],
			})

			const removal = await scopedGroups.onEntityUpdate(makeUpdate(AdministratedGroupTypeRef, "C-users", "group-user4", OperationType.DELETE))
			o.check(removal).deepEquals({ added: [], removed: [user4] })
		})

		o.test("deleting an assigned scope removes its groups", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			const changes = await scopedGroups.onEntityUpdate(makeUpdate(AdminScopeTypeRef, SCOPES, "B", OperationType.DELETE))
			o.check(changes).deepEquals({ added: [], removed: [user3] })
		})

		o.test("deleting a scope that is not assigned is ignored", async function () {
			const scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			await scopedGroups.loadGroupInfos()

			const changes = await scopedGroups.onEntityUpdate(makeUpdate(AdminScopeTypeRef, SCOPES, "C", OperationType.DELETE))
			o.check(changes).deepEquals({ added: [], removed: [] })
		})
	})

	o.spec("applyScopedGroupInfoChanges", function () {
		let scopedGroups: LocalAdminScopedGroups
		let listModel: ListElementListModel<GroupInfo>

		o.beforeEach(async function () {
			scopedGroups = makeScopedGroups(ScopedGroupKind.User)
			listModel = new ListElementListModel<GroupInfo>({
				fetch: async () => ({ items: await scopedGroups.loadGroupInfos(), complete: true }),
				loadSingle: async (listId, elementId) => makeGroupInfo([listId, elementId]),
				sortCompare: (a, b) => a.name.localeCompare(b.name),
				autoSelectBehavior: () => ListAutoSelectBehavior.NONE,
			})
			await listModel.loadInitial()
		})

		o.test("removes the groups that are not visible anymore and deselects them", async function () {
			const selected = listModel.state.items.find((groupInfo) => getElementId(groupInfo) === "user1")!
			listModel.onSingleSelection(selected)
			o.check(listModel.getSelectedAsArray().length).equals(1)

			await applyScopedGroupInfoChanges(scopedGroups, listModel, { added: [], removed: [user1] })

			o.check(listModel.state.items.map(getElementId)).deepEquals(["user2", "user3"])
			o.check(listModel.getSelectedAsArray()).deepEquals([])
		})

		o.test("inserts the groups that became visible", async function () {
			assignedScopes = [scopeA._id, scopeB._id, scopeC._id]
			const changes = await scopedGroups.syncAssignedScopes()

			await applyScopedGroupInfoChanges(scopedGroups, listModel, changes)

			o.check(listModel.state.items.map(getElementId)).deepEquals(["user1", "user2", "user3", "user4"])
		})
	})
})
