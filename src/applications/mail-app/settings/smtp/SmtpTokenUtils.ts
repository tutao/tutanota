import { GroupInfo, SmtpToken } from "@tutao/entities/sys"
import { getGroupInfoDisplayName } from "../../../../platform-kit/network/GroupUtils"

export const SMTP_SUBMISSION_HOST = "smtp.tuta.com"
/** implicit TLS: the connection is encrypted from the start, there is no STARTTLS upgrade */
export const SMTP_SUBMISSION_PORT = 465
export const SMTP_SUBMISSION_SECURITY = "TLS"

export const enum SmtpTokenStatus {
	Active = "active",
	AliasDisabled = "aliasDisabled",
	MailboxDisabled = "mailboxDisabled",
}

export const enum SmtpMailboxKind {
	Personal = "personal",
	Shared = "shared",
}

/**
 * A mailbox that SMTP tokens can be bound to, tokens reference it by its group info.
 * For personal mailboxes this is the user group info, for shared mailboxes the group info of the mail group.
 */
export type SmtpMailbox = {
	/** holds the primary mail address and the aliases of the mailbox */
	groupInfo: GroupInfo
	kind: SmtpMailboxKind
}

export type SmtpSenderAddress = {
	mailAddress: string
	mailbox: SmtpMailbox
}

export function getSmtpMailboxName(mailbox: SmtpMailbox): string {
	return getGroupInfoDisplayName(mailbox.groupInfo)
}

/**
 * Computes the status of the token from the current state of its mailbox.
 * @param mailbox the mailbox of the token's mail group or null if it could not be found (e.g. it was removed)
 */
export function resolveSmtpTokenStatus(token: SmtpToken, mailbox: SmtpMailbox | null): SmtpTokenStatus {
	if (mailbox == null || mailbox.groupInfo.deleted != null) {
		return SmtpTokenStatus.MailboxDisabled
	}
	const address = token.senderAddress.toLowerCase()
	if (mailbox.groupInfo.mailAddress?.toLowerCase() === address) {
		return SmtpTokenStatus.Active
	}
	const alias = mailbox.groupInfo.mailAddressAliases.find((a) => a.mailAddress.toLowerCase() === address)
	// an address that is no longer assigned to the mailbox cannot be used either, so it is treated like a disabled alias
	return alias?.enabled ? SmtpTokenStatus.Active : SmtpTokenStatus.AliasDisabled
}

/**
 * Collects all addresses that a new token can be bound to: the primary address and enabled aliases of every enabled mailbox.
 * Personal mailboxes come before shared ones.
 */
export function getEligibleSenderAddresses(mailboxes: ReadonlyArray<SmtpMailbox>): Array<SmtpSenderAddress> {
	const result: Array<SmtpSenderAddress> = []
	for (const kind of [SmtpMailboxKind.Personal, SmtpMailboxKind.Shared]) {
		for (const mailbox of mailboxes) {
			if (mailbox.kind !== kind || mailbox.groupInfo.deleted != null) continue
			const addresses = [
				mailbox.groupInfo.mailAddress,
				...mailbox.groupInfo.mailAddressAliases.filter((alias) => alias.enabled).map((alias) => alias.mailAddress),
			]
			for (const mailAddress of addresses) {
				if (mailAddress != null && mailAddress !== "") {
					result.push({ mailAddress, mailbox })
				}
			}
		}
	}
	return result
}
