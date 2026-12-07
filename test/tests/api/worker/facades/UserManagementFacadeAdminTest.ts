import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { UserManagementFacade } from "../../../../../src/applications/common/api/worker/facades/lazy/UserManagementFacade.js"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade.js"
import { GroupManagementFacade } from "../../../../../src/platform-kit/base/facades/lazy/GroupManagementFacade.js"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest.js"
import { KeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
import { Aes256Key, AesKey, CryptoWrapper, KdfNonce, SymmetricCipherUtils } from "../../../../../src/platform-kit/crypto"
import { freshVersioned } from "../../../../../src/platform-kit/utils"
import { AccountType, GroupType } from "../../../../../src/entities/sys/Utils"
import {
	AdminPromotionDemotionService_PUT,
	AdminScopeAssignmentService_DELETE,
	AdminScopeAssignmentService_POST,
	AdminScopeGroupManagementService_DELETE,
	AdminScopeGroupManagementService_POST,
	AdminScopeManagementService_DELETE,
	AdminScopeManagementService_POST,
	createAdminPromotionDemotionPutIn,
	createAdminScopeAssignmentDeleteIn,
	createAdminScopeAssignmentPostIn,
	createAdminScopeGroupManagementDeleteIn,
	createAdminScopeGroupManagementPostIn,
	createAdminScopeManagementDeleteIn,
	createAdminScopeManagementPostOut,
	GroupMembershipTypeRef,
	User,
	UserTypeRef,
} from "@tutao/entities/sys"
import { createTestEntity } from "../../../TestUtils.js"
import { AdminRole, LOCAL_ADMIN_CAPABILITY } from "../../../../../src/applications/common/api/common/utils/UserUtils.js"
import { ServiceEncryptionParams } from "../../../../../src/platform-kit/instance-pipeline/RestClientOptions.js"

const { anything, captor } = matchers

o.spec("UserManagementFacade admin roles and admin scopes", function () {
	const adminGroupId = "adminGroupId"
	const userId = "userId"
	const adminScopeId: IdTuple = ["adminScopeListId", "adminScopeElementId"]

	let userFacade: UserFacade
	let groupManagement: GroupManagementFacade
	let serviceExecutor: IServiceExecutor
	let keyLoaderFacade: KeyLoaderFacade
	let symmetricCipherUtils: SymmetricCipherUtils
	let cryptoWrapper: CryptoWrapper
	let facade: UserManagementFacade

	o.beforeEach(function () {
		userFacade = object()
		groupManagement = object()
		serviceExecutor = object()
		keyLoaderFacade = object()
		symmetricCipherUtils = object()
		cryptoWrapper = object()
		when(userFacade.getGroupId(GroupType.Admin)).thenReturn(adminGroupId)

		facade = new UserManagementFacade(
			userFacade,
			groupManagement,
			object(),
			serviceExecutor,
			object(),
			object(),
			object(),
			keyLoaderFacade,
			object(),
			object(),
			object(),
			object(),
			symmetricCipherUtils,
			object(),
			cryptoWrapper,
			object(),
			object(),
		)
	})

	function makeUser(role: AdminRole): User {
		const memberships = [createTestEntity(GroupMembershipTypeRef, { groupType: GroupType.User, group: "userGroup" })]
		if (role !== AdminRole.None) {
			memberships.push(
				createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.Admin,
					group: adminGroupId,
					capability: role === AdminRole.LocalAdmin ? LOCAL_ADMIN_CAPABILITY : null,
				}),
			)
		}
		return createTestEntity(UserTypeRef, { _id: [null, userId], accountType: AccountType.PAID, memberships })
	}

	o.spec("changeAdminRole", function () {
		o.test("none -> local admin adds the user to the admin group as local admin", async function () {
			const user = makeUser(AdminRole.None)
			await facade.changeAdminRole(user, AdminRole.LocalAdmin)
			verify(groupManagement.addUserToGroup(user, adminGroupId, true))
			verify(serviceExecutor.execute(AdminPromotionDemotionService_PUT, anything(), anything()), { times: 0 })
		})

		o.test("none -> global admin adds the user to the admin group as global admin", async function () {
			const user = makeUser(AdminRole.None)
			await facade.changeAdminRole(user, AdminRole.GlobalAdmin)
			verify(groupManagement.addUserToGroup(user, adminGroupId, false))
		})

		o.test("local admin -> global admin promotes via AdminPromotionDemotionService", async function () {
			const user = makeUser(AdminRole.LocalAdmin)
			await facade.changeAdminRole(user, AdminRole.GlobalAdmin)
			verify(serviceExecutor.execute(AdminPromotionDemotionService_PUT, createAdminPromotionDemotionPutIn({ user: userId, promote: true }), null))
			verify(groupManagement.addUserToGroup(anything(), anything(), anything()), { times: 0 })
			verify(groupManagement.removeUserFromGroup(anything(), anything(), anything()), { times: 0 })
		})

		o.test("global admin -> local admin demotes via AdminPromotionDemotionService", async function () {
			const user = makeUser(AdminRole.GlobalAdmin)
			await facade.changeAdminRole(user, AdminRole.LocalAdmin)
			verify(serviceExecutor.execute(AdminPromotionDemotionService_PUT, createAdminPromotionDemotionPutIn({ user: userId, promote: false }), null))
			verify(groupManagement.removeUserFromGroup(anything(), anything(), anything()), { times: 0 })
		})

		o.test("local admin -> none removes the local admin from the admin group", async function () {
			await facade.changeAdminRole(makeUser(AdminRole.LocalAdmin), AdminRole.None)
			verify(groupManagement.removeUserFromGroup(userId, adminGroupId, true))
		})

		o.test("global admin -> none removes the global admin from the admin group", async function () {
			await facade.changeAdminRole(makeUser(AdminRole.GlobalAdmin), AdminRole.None)
			verify(groupManagement.removeUserFromGroup(userId, adminGroupId, false))
		})

		o.test("unchanged role does nothing", async function () {
			await facade.changeAdminRole(makeUser(AdminRole.LocalAdmin), AdminRole.LocalAdmin)
			verify(groupManagement.addUserToGroup(anything(), anything(), anything()), { times: 0 })
			verify(groupManagement.removeUserFromGroup(anything(), anything(), anything()), { times: 0 })
			verify(serviceExecutor.execute(anything(), anything(), anything()), { times: 0 })
		})
	})

	o.test("setAdminRole", async function () {
		await facade.setAdminRole(userId, true)
		verify(serviceExecutor.execute(AdminPromotionDemotionService_PUT, createAdminPromotionDemotionPutIn({ user: userId, promote: false }), null))
		await facade.setAdminRole(userId, false)
		verify(serviceExecutor.execute(AdminPromotionDemotionService_PUT, createAdminPromotionDemotionPutIn({ user: userId, promote: true }), null))
	})

	o.test("createAdminScope wraps a fresh session key with the current admin group key", async function () {
		const adminGroupKey = freshVersioned(object<AesKey>())
		adminGroupKey.version = 3
		const sessionKey = object<Aes256Key>()
		const ownerEncSessionKey = new Uint8Array([1, 2, 3])
		const kdfNonce = new Uint8Array([4, 5, 6]) as KdfNonce
		const encryptionParams: ServiceEncryptionParams = { ownerKey: adminGroupKey, sessionKeyDecryptor: object(), aeadCipherVersion: object() }
		when(keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)).thenResolve(adminGroupKey)
		when(symmetricCipherUtils.aes256RandomKey()).thenReturn(sessionKey)
		when(symmetricCipherUtils.generateKdfNonce()).thenReturn(kdfNonce)
		when(cryptoWrapper.encryptKeyWithVersionedKey(adminGroupKey, sessionKey)).thenReturn({ key: ownerEncSessionKey, encryptingKeyVersion: 3 })
		when(keyLoaderFacade.assembleServiceEncryptionParamsForPost(adminGroupId)).thenResolve(encryptionParams)
		const createdId: IdTuple = ["scopeList", "newScope"]
		when(serviceExecutor.execute(AdminScopeManagementService_POST, anything(), anything())).thenResolve(
			createAdminScopeManagementPostOut({ adminScope: createdId }),
		)

		const result = await facade.createAdminScope("Berlin office")

		o.check(result).deepEquals(createdId)
		const dataCaptor = captor()
		const paramsCaptor = captor()
		verify(serviceExecutor.execute(AdminScopeManagementService_POST, dataCaptor.capture(), paramsCaptor.capture()))
		const adminScope = dataCaptor.value.adminScope
		o.check(adminScope.name).equals("Berlin office")
		o.check(adminScope._ownerEncSessionKey).equals(ownerEncSessionKey)
		o.check(adminScope._ownerKeyVersion).equals("3")
		o.check(adminScope._kdfNonce).equals(kdfNonce)
		o.check(paramsCaptor.value.ownerKey).equals(encryptionParams.ownerKey)
		o.check(paramsCaptor.value.sessionKeyDecryptor).equals(encryptionParams.sessionKeyDecryptor)
	})

	o.test("deleteAdminScope", async function () {
		await facade.deleteAdminScope(adminScopeId)
		verify(serviceExecutor.execute(AdminScopeManagementService_DELETE, createAdminScopeManagementDeleteIn({ adminScope: adminScopeId }), null))
	})

	o.test("add and remove groups of an admin scope", async function () {
		await facade.addGroupToAdminScope(adminScopeId, "targetGroup")
		verify(
			serviceExecutor.execute(
				AdminScopeGroupManagementService_POST,
				createAdminScopeGroupManagementPostIn({ adminScope: adminScopeId, targetGroup: "targetGroup" }),
				null,
			),
		)
		await facade.removeGroupFromAdminScope(adminScopeId, "targetGroup")
		verify(
			serviceExecutor.execute(
				AdminScopeGroupManagementService_DELETE,
				createAdminScopeGroupManagementDeleteIn({ adminScope: adminScopeId, targetGroup: "targetGroup" }),
				null,
			),
		)
	})

	o.test("assign and revoke local admins", async function () {
		await facade.assignLocalAdminToScope("localAdminUser", adminScopeId)
		verify(
			serviceExecutor.execute(
				AdminScopeAssignmentService_POST,
				createAdminScopeAssignmentPostIn({ adminScope: adminScopeId, localAdminUser: "localAdminUser" }),
				null,
			),
		)
		await facade.revokeLocalAdminFromScope("localAdminUser", adminScopeId)
		verify(
			serviceExecutor.execute(
				AdminScopeAssignmentService_DELETE,
				createAdminScopeAssignmentDeleteIn({ adminScope: adminScopeId, localAdminUser: "localAdminUser" }),
				null,
			),
		)
	})
})
