import o from "@tutao/otest"
import { object } from "testdouble"
import { GroupMembershipTypeRef, User, UserTypeRef } from "@tutao/entities/sys"
import { AccountType, AdminType, GroupType } from "../../../../src/entities/sys/Utils"
import { createTestEntity } from "../../TestUtils.js"
import { getAdminType, isAnyAdmin, isGlobalAdmin, isLocalAdmin } from "../../../../src/applications/common/api/common/utils/UserUtils.js"
import { UserController } from "../../../../src/applications/common/api/main/UserController.js"
import { LoginController } from "../../../../src/applications/common/api/main/LoginController.js"
import { downcast } from "../../../../src/platform-kit/utils"
import { SessionType } from "../../../../src/platform-kit/app-env"

function makeUser(adminMembership: AdminType, accountType: AccountType = AccountType.PAID): User {
	const memberships = [createTestEntity(GroupMembershipTypeRef, { groupType: GroupType.User, group: "userGroup" })]
	if (adminMembership !== AdminType.No_Admin) {
		memberships.push(
			createTestEntity(GroupMembershipTypeRef, {
				groupType: GroupType.Admin,
				group: "adminGroup",
				admin: adminMembership === AdminType.Local_Admin ? AdminType.Local_Admin : AdminType.Global_Admin,
			}),
		)
	}
	return createTestEntity(UserTypeRef, { _id: [null, "userId"], accountType, memberships })
}

function makeUserController(user: User): UserController {
	return new UserController(
		user,
		object(),
		["sessionListId", "sessionId"],
		object(),
		"accessToken",
		object(),
		SessionType.Login,
		"user@example.com",
		object(),
		object(),
		null,
		null,
	)
}

o.spec("AdminRoleTest", function () {
	o.spec("UserUtils", function () {
		o.test("regular user is no admin", function () {
			const user = makeUser(AdminType.No_Admin)
			o.check(getAdminType(user)).equals(AdminType.No_Admin)
			o.check(isGlobalAdmin(user)).equals(false)
			o.check(isLocalAdmin(user)).equals(false)
			o.check(isAnyAdmin(user)).equals(false)
		})

		o.test("admin group member with local admin type is a local admin and not a global admin", function () {
			const user = makeUser(AdminType.Local_Admin)
			o.check(getAdminType(user)).equals(AdminType.Local_Admin)
			o.check(isGlobalAdmin(user)).equals(false)
			o.check(isLocalAdmin(user)).equals(true)
			o.check(isAnyAdmin(user)).equals(true)
		})

		o.test("admin group member with global admin type is a global admin", function () {
			const user = makeUser(AdminType.Global_Admin)
			o.check(getAdminType(user)).equals(AdminType.Global_Admin)
			o.check(isGlobalAdmin(user)).equals(true)
			o.check(isLocalAdmin(user)).equals(false)
			o.check(isAnyAdmin(user)).equals(true)
		})

		o.test("admin group member with no admin type is no admin", function () {
			const user = makeUser(AdminType.Global_Admin)
			user.memberships.find((m) => m.groupType === GroupType.Admin)!.admin = AdminType.No_Admin
			o.check(getAdminType(user)).equals(AdminType.No_Admin)
			o.check(isGlobalAdmin(user)).equals(false)
			o.check(isLocalAdmin(user)).equals(false)
			o.check(isAnyAdmin(user)).equals(false)
		})

		o.test("external users are never admins", function () {
			const user = makeUser(AdminType.Global_Admin, AccountType.EXTERNAL)
			o.check(getAdminType(user)).equals(AdminType.No_Admin)
			o.check(isAnyAdmin(user)).equals(false)
		})
	})

	o.spec("UserController", function () {
		o.test("regular user", function () {
			const controller = makeUserController(makeUser(AdminType.No_Admin))
			o.check(controller.isGlobalAdmin()).equals(false)
			o.check(controller.isLocalAdmin()).equals(false)
			o.check(controller.isAnyAdmin()).equals(false)
		})

		o.test("local admin", function () {
			const controller = makeUserController(makeUser(AdminType.Local_Admin))
			o.check(controller.isGlobalAdmin()).equals(false)
			o.check(controller.isLocalAdmin()).equals(true)
			o.check(controller.isAnyAdmin()).equals(true)
			o.check(controller.getAdminType()).equals(AdminType.Local_Admin)
		})

		o.test("global admin", function () {
			const controller = makeUserController(makeUser(AdminType.Global_Admin))
			o.check(controller.isGlobalAdmin()).equals(true)
			o.check(controller.isLocalAdmin()).equals(false)
			o.check(controller.isAnyAdmin()).equals(true)
			o.check(controller.getAdminType()).equals(AdminType.Global_Admin)
		})
	})

	o.spec("LoginController", function () {
		let loginController: LoginController
		o.beforeEach(function () {
			loginController = new LoginController(object(), object(), object(), object())
		})

		function loginAs(user: User) {
			downcast<{ userController: UserController }>(loginController).userController = makeUserController(user)
		}

		o.test("nobody logged in", function () {
			o.check(loginController.isGlobalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isLocalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isAnyAdminUserLoggedIn()).equals(false)
		})

		o.test("regular user logged in", function () {
			loginAs(makeUser(AdminType.No_Admin))
			o.check(loginController.isGlobalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isLocalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isAnyAdminUserLoggedIn()).equals(false)
		})

		o.test("local admin logged in", function () {
			loginAs(makeUser(AdminType.Local_Admin))
			o.check(loginController.isGlobalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isLocalAdminUserLoggedIn()).equals(true)
			o.check(loginController.isAnyAdminUserLoggedIn()).equals(true)
		})

		o.test("global admin logged in", function () {
			loginAs(makeUser(AdminType.Global_Admin))
			o.check(loginController.isGlobalAdminUserLoggedIn()).equals(true)
			o.check(loginController.isLocalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isAnyAdminUserLoggedIn()).equals(true)
		})
	})
})
