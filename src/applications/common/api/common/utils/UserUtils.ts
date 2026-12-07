import { TimeFormat } from "@tutao/app-env"
import { GroupMembership, User } from "@tutao/entities/sys"
import { AccountType, GroupType } from "../../../../../entities/sys/Utils"
import { UserSettingsGroupRoot } from "@tutao/entities/tutanota"

/**
 * Value of {@link GroupMembership.capability} / {@link GroupMember.capability} on the membership in customer.adminGroup that marks a
 * local admin (as opposed to a global admin, whose admin group membership has no such capability).
 */
export const LOCAL_ADMIN_CAPABILITY: NumberString = "3"

export const enum AdminRole {
	None = "none",
	LocalAdmin = "localAdmin",
	GlobalAdmin = "globalAdmin",
}

export function getAdminGroupMembership(user: User): GroupMembership | null {
	return user.memberships.find((m) => m.groupType === GroupType.Admin) ?? null
}

export function getAdminRoleForCapability(capability: NumberString | null): AdminRole.LocalAdmin | AdminRole.GlobalAdmin {
	return capability === LOCAL_ADMIN_CAPABILITY ? AdminRole.LocalAdmin : AdminRole.GlobalAdmin
}

export function getAdminRole(user: User): AdminRole {
	if (!isInternalUser(user)) {
		return AdminRole.None
	}
	const adminMembership = getAdminGroupMembership(user)
	return adminMembership == null ? AdminRole.None : getAdminRoleForCapability(adminMembership.capability)
}

/**
 * Checks if the user is a global admin of the customer. Local admins are members of the admin group as well but are not global admins.
 * @return True if the user is a global admin
 */
export function isGlobalAdmin(user: User): boolean {
	return getAdminRole(user) === AdminRole.GlobalAdmin
}

export function isLocalAdmin(user: User): boolean {
	return getAdminRole(user) === AdminRole.LocalAdmin
}

export function isAnyAdmin(user: User): boolean {
	return getAdminRole(user) !== AdminRole.None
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
