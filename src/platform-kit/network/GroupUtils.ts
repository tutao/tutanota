import { GroupInfo, GroupMembership, User } from "@tutao/entities/sys"
import { GroupType } from "../../entities/sys/Utils"
import { isNotNull } from "@tutao/utils"

export function getEnabledMailAddressesForGroupInfo(groupInfo: GroupInfo): string[] {
	let aliases = groupInfo.mailAddressAliases.filter((alias) => alias.enabled).map((alias) => alias.mailAddress)
	if (isNotNull(groupInfo.mailAddress)) aliases.unshift(groupInfo.mailAddress)
	return aliases
}

export function isAliasEnabledForGroupInfo(groupInfo: GroupInfo, aliasAddress: string): boolean {
	return (
		(isNotNull(groupInfo.mailAddress) && groupInfo.mailAddress === aliasAddress) ||
		(groupInfo.mailAddressAliases.find((alias) => alias.mailAddress === aliasAddress)?.enabled ?? false)
	)
}

/**
 * Provides the memberships of the user with the given type. In case of area groups all groups are returned.
 */
export function getUserGroupMemberships(user: User, groupType: GroupType): GroupMembership[] {
	if (groupType === GroupType.User) {
		return [user.userGroup]
	} else {
		return user.memberships.filter((m) => m.groupType === groupType)
	}
}

/**
 * Provides the name if available, otherwise the email address if available, otherwise an empty string.
 */
export function getGroupInfoDisplayName(groupInfo: GroupInfo): string {
	if (isNotNull(groupInfo.name) && groupInfo.name !== "") {
		return groupInfo.name
	} else if (isNotNull(groupInfo.mailAddress) && groupInfo.mailAddress !== "") {
		return groupInfo.mailAddress
	} else {
		return ""
	}
}

export function compareGroupInfos(a: GroupInfo, b: GroupInfo): number {
	return getGroupInfoDisplayName(a).localeCompare(getGroupInfoDisplayName(b))
}

export function filterIndexMemberships(user: User): GroupMembership[] {
	return user.memberships.filter(({ groupType }) => groupType === GroupType.Mail || groupType === GroupType.Contact)
}
