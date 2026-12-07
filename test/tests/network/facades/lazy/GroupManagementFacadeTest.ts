import o from "@tutao/otest"
import { GroupManagementFacade } from "../../../../../src/platform-kit/base/facades/lazy/GroupManagementFacade.js"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade.js"
import { CounterFacade } from "../../../../../src/platform-kit/network/CounterFacade.js"
import { EntityClient } from "../../../../../src/platform-kit/network/EntityClient.js"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest.js"
import { PQFacade } from "../../../../../src/platform-kit/base/base-crypto/PQFacade.js"
import { KeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
import { CacheManagementFacade } from "../../../../../src/applications/common/api/worker/facades/lazy/CacheManagementFacade.js"
import { matchers, object, verify, when } from "testdouble"

import { AdminKeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/AdminKeyLoaderFacade"
import { IdentityKeyCreator } from "../../../../../src/platform-kit/base/base-crypto/IdentityKeyCreator"
import { freshVersioned } from "../../../../../src/platform-kit/utils"
import { AesKey, PQKeyPairs } from "../../../../../src/platform-kit/crypto"
import { GroupType } from "../../../../../src/entities/sys/Utils"
import {
	createMembershipAddData,
	createMembershipRemoveData,
	CustomerTypeRef,
	GroupInfo,
	GroupInfoTypeRef,
	GroupMembershipTypeRef,
	MembershipService_DELETE,
	MembershipService_POST,
	UserTypeRef,
} from "@tutao/entities/sys"
import { createTestEntity } from "../../../TestUtils.js"
import { CryptoWrapper } from "../../../../../src/platform-kit/crypto/instance-pipeline-crypto/CryptoWrapper"
import { MailGroupService_POST } from "@tutao/entities/tutanota"

const { anything } = matchers

o.spec("GroupManagementFacadeTest", function () {
	let userFacade: UserFacade
	let counters: CounterFacade
	let entityClient: EntityClient
	let serviceExecutor: IServiceExecutor
	let pqFacade: PQFacade
	let keyLoaderFacade: KeyLoaderFacade
	let cacheManagementFacade: CacheManagementFacade
	let cryptoWrapper: CryptoWrapper
	let identityKeyCreator: IdentityKeyCreator
	let adminKeyLoaderFacade: AdminKeyLoaderFacade

	let groupManagementFacade: GroupManagementFacade

	const adminGroupId = "adminGroupId"

	o.beforeEach(function () {
		userFacade = object()
		counters = object()
		entityClient = object()
		serviceExecutor = object()
		pqFacade = object()
		keyLoaderFacade = object()
		cacheManagementFacade = object()
		cryptoWrapper = object()
		identityKeyCreator = object()
		adminKeyLoaderFacade = object()

		groupManagementFacade = new GroupManagementFacade(
			userFacade,
			counters,
			entityClient,
			serviceExecutor,
			pqFacade,
			keyLoaderFacade,
			adminKeyLoaderFacade,
			cacheManagementFacade,
			cryptoWrapper,
			identityKeyCreator,
		)
	})

	o("success admin creates shared mailbox", async function () {
		when(userFacade.getGroupIds(GroupType.Admin)).thenReturn([adminGroupId])
		const adminGroupKey = freshVersioned(object<AesKey>())
		when(keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)).thenResolve(adminGroupKey)

		const newMailGroupKeyPair = new PQKeyPairs(object(), object())
		when(pqFacade.generateKeyPairs()).thenResolve(newMailGroupKeyPair)
		when(cryptoWrapper.encryptKeyWithVersionedKey(anything(), anything())).thenReturn(object())
		let mailGroupId = "sharedMailGroupId"
		when(serviceExecutor.execute(MailGroupService_POST, anything(), null)).thenResolve({ mailGroup: mailGroupId })

		await groupManagementFacade.createSharedMailGroup("some group", "example@tuta.com")

		verify(
			identityKeyCreator.createIdentityKeyPair(
				mailGroupId,
				{
					object: newMailGroupKeyPair,
					version: 0,
				},
				[],
				adminGroupKey,
			),
		)
	})

	o("loadTeamGroupIds - success", async function () {
		when(userFacade.getUser()).thenReturn(object())
		when(entityClient.load(CustomerTypeRef, anything())).thenResolve(object())
		const teamGroupIds = ["teamGroup1", "teamGroup2"]
		when(entityClient.loadAll(GroupInfoTypeRef, anything())).thenResolve(teamGroupIds.map((group) => ({ group })) as GroupInfo[])

		const result = await groupManagementFacade.loadTeamGroupIds()

		o(result).deepEquals(teamGroupIds)
	})

	o.spec("admin group memberships", function () {
		o.test("addUserToGroup passes whether the user becomes a local admin", async function () {
			const user = createTestEntity(UserTypeRef, {
				_id: [null, "userId"],
				userGroup: createTestEntity(GroupMembershipTypeRef, { group: "userGroupId" }),
			})
			const userGroupKey = freshVersioned(object<AesKey>())
			const adminGroupKey = freshVersioned(object<AesKey>())
			when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey("userGroupId")).thenResolve(userGroupKey)
			when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(adminGroupId)).thenResolve(adminGroupKey)
			const symEncGKey = new Uint8Array([1, 2, 3])
			when(cryptoWrapper.encryptKeyWithVersionedKey(userGroupKey, adminGroupKey.object)).thenReturn({ key: symEncGKey, encryptingKeyVersion: 0 })

			await groupManagementFacade.addUserToGroup(user, adminGroupId, true)

			verify(
				serviceExecutor.execute(
					MembershipService_POST,
					createMembershipAddData({
						user: "userId",
						group: adminGroupId,
						symEncGKey,
						groupKeyVersion: "0",
						symKeyVersion: "0",
						isLocalAdmin: true,
					}),
					null,
				),
			)
		})

		o.test("removeUserFromGroup passes whether the user is a local admin", async function () {
			await groupManagementFacade.removeUserFromGroup("userId", adminGroupId, true)
			verify(
				serviceExecutor.execute(
					MembershipService_DELETE,
					createMembershipRemoveData({ user: "userId", group: adminGroupId, isLocalAdmin: true }),
					null,
				),
			)
		})

		o.test("removeUserFromGroup for other groups does not set isLocalAdmin", async function () {
			await groupManagementFacade.removeUserFromGroup("userId", "mailGroupId")
			verify(
				serviceExecutor.execute(
					MembershipService_DELETE,
					createMembershipRemoveData({ user: "userId", group: "mailGroupId", isLocalAdmin: null }),
					null,
				),
			)
		})
	})
})
