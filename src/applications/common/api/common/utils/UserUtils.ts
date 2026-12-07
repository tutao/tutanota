import { TimeFormat } from "@tutao/app-env"
import { GroupMembership, User } from "@tutao/entities/sys"
import { AccountType, AdminType, GroupType } from "../../../../../entities/sys/Utils"
import { UserSettingsGroupRoot } from "@tutao/entities/tutanota"

export function getAdminGroupMembership(user: User): GroupMembership | null {
	return user.memberships.find((m) => m.groupType === GroupType.Admin) ?? null
}

/**
 * Global and local admins are both members of the admin group, they are distinguished by {@link GroupMembership.admin} of that membership.
 */
export function getAdminType(user: User): AdminType {
	if (!isInternalUser(user)) {
		return AdminType.No_Admin
	}
	const adminMembership = getAdminGroupMembership(user)
	if (adminMembership == null) {
		return AdminType.No_Admin
	}
	return adminMembership.admin as AdminType
}

/**
 * Checks if the user is a global admin of the customer. Local admins are members of the admin group as well but are not global admins.
 * @return True if the user is a global admin
 */
export function isGlobalAdmin(user: User): boolean {
	return getAdminType(user) === AdminType.Global_Admin
}

export function isLocalAdmin(user: User): boolean {
	return getAdminType(user) === AdminType.Local_Admin
}

export function isAnyAdmin(user: User): boolean {
	return getAdminType(user) !== AdminType.No_Admin
}

/**
 * Provides the information if an internal user is logged in.
 * @return True if an internal user is logged in, false if no user or an external user is logged in.
 */
export function isInternalUser(user: User): boolean {
	return user.accountType !== AccountType.EXTERNAL
}

export function getTimeFormatForUser(userSettingsGroupRoot: UserSettingsGroupRoot): TimeFormat {
	// it's saved as a string, but is a const enum.
	return userSettingsGroupRoot.timeFormat as TimeFormat
}
