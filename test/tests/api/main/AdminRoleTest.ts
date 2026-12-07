import o from "@tutao/otest"
import { object } from "testdouble"
import { GroupMembershipTypeRef, User, UserTypeRef } from "@tutao/entities/sys"
import { AccountType, GroupType } from "../../../../src/entities/sys/Utils"
import { createTestEntity } from "../../TestUtils.js"
import {
	AdminRole,
	getAdminRole,
	isAnyAdmin,
	isGlobalAdmin,
	isLocalAdmin,
	LOCAL_ADMIN_CAPABILITY,
} from "../../../../src/applications/common/api/common/utils/UserUtils.js"
import { UserController } from "../../../../src/applications/common/api/main/UserController.js"
import { LoginController } from "../../../../src/applications/common/api/main/LoginController.js"
import { downcast } from "../../../../src/platform-kit/utils"
import { SessionType } from "../../../../src/platform-kit/app-env"

function makeUser(adminMembership: "none" | "local" | "global", accountType: AccountType = AccountType.PAID): User {
	const memberships = [createTestEntity(GroupMembershipTypeRef, { groupType: GroupType.User, group: "userGroup" })]
	if (adminMembership !== "none") {
		memberships.push(
			createTestEntity(GroupMembershipTypeRef, {
				groupType: GroupType.Admin,
				group: "adminGroup",
				capability: adminMembership === "local" ? LOCAL_ADMIN_CAPABILITY : null,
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
			const user = makeUser("none")
			o.check(getAdminRole(user)).equals(AdminRole.None)
			o.check(isGlobalAdmin(user)).equals(false)
			o.check(isLocalAdmin(user)).equals(false)
			o.check(isAnyAdmin(user)).equals(false)
		})

		o.test("admin group member with local admin capability is a local admin and not a global admin", function () {
			const user = makeUser("local")
			o.check(getAdminRole(user)).equals(AdminRole.LocalAdmin)
			o.check(isGlobalAdmin(user)).equals(false)
			o.check(isLocalAdmin(user)).equals(true)
			o.check(isAnyAdmin(user)).equals(true)
		})

		o.test("admin group member without capability is a global admin", function () {
			const user = makeUser("global")
			o.check(getAdminRole(user)).equals(AdminRole.GlobalAdmin)
			o.check(isGlobalAdmin(user)).equals(true)
			o.check(isLocalAdmin(user)).equals(false)
			o.check(isAnyAdmin(user)).equals(true)
		})

		o.test("external users are never admins", function () {
			const user = makeUser("global", AccountType.EXTERNAL)
			o.check(getAdminRole(user)).equals(AdminRole.None)
			o.check(isAnyAdmin(user)).equals(false)
		})
	})

	o.spec("UserController", function () {
		o.test("regular user", function () {
			const controller = makeUserController(makeUser("none"))
			o.check(controller.isGlobalAdmin()).equals(false)
			o.check(controller.isLocalAdmin()).equals(false)
			o.check(controller.isAnyAdmin()).equals(false)
		})

		o.test("local admin", function () {
			const controller = makeUserController(makeUser("local"))
			o.check(controller.isGlobalAdmin()).equals(false)
			o.check(controller.isLocalAdmin()).equals(true)
			o.check(controller.isAnyAdmin()).equals(true)
			o.check(controller.getAdminRole()).equals(AdminRole.LocalAdmin)
		})

		o.test("global admin", function () {
			const controller = makeUserController(makeUser("global"))
			o.check(controller.isGlobalAdmin()).equals(true)
			o.check(controller.isLocalAdmin()).equals(false)
			o.check(controller.isAnyAdmin()).equals(true)
			o.check(controller.getAdminRole()).equals(AdminRole.GlobalAdmin)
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
			loginAs(makeUser("none"))
			o.check(loginController.isGlobalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isLocalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isAnyAdminUserLoggedIn()).equals(false)
		})

		o.test("local admin logged in", function () {
			loginAs(makeUser("local"))
			o.check(loginController.isGlobalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isLocalAdminUserLoggedIn()).equals(true)
			o.check(loginController.isAnyAdminUserLoggedIn()).equals(true)
		})

		o.test("global admin logged in", function () {
			loginAs(makeUser("global"))
			o.check(loginController.isGlobalAdminUserLoggedIn()).equals(true)
			o.check(loginController.isLocalAdminUserLoggedIn()).equals(false)
			o.check(loginController.isAnyAdminUserLoggedIn()).equals(true)
		})
	})
})
