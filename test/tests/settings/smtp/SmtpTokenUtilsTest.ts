import o from "@tutao/otest"
import { GroupInfoTypeRef, MailAddressAliasTypeRef, SmtpTokenTypeRef } from "@tutao/entities/sys"
import { createTestEntity } from "../../TestUtils.js"
import { getElementId } from "../../../../src/platform-kit/meta/index.js"
import {
	getEligibleSenderAddresses,
	resolveSmtpTokenStatus,
	SmtpMailbox,
	SmtpMailboxKind,
	SmtpTokenStatus,
} from "../../../../src/applications/mail-app/settings/smtp/SmtpTokenUtils.js"

function alias(mailAddress: string, enabled: boolean) {
	return createTestEntity(MailAddressAliasTypeRef, { mailAddress, enabled })
}

function mailbox(
	groupInfoElementId: Id,
	kind: SmtpMailboxKind,
	mailAddress: string,
	aliases: Array<{ mailAddress: string; enabled: boolean }> = [],
	deleted: Date | null = null,
): SmtpMailbox {
	return {
		kind,
		groupInfo: createTestEntity(GroupInfoTypeRef, {
			_id: ["groupInfoList", groupInfoElementId],
			mailAddress,
			mailAddressAliases: aliases.map((a) => alias(a.mailAddress, a.enabled)),
			deleted,
		}),
	}
}

function token(senderAddress: string, groupInfoElementId = "groupInfo") {
	return createTestEntity(SmtpTokenTypeRef, { senderAddress, groupInfo: ["groupInfoList", groupInfoElementId] })
}

o.spec("SmtpTokenUtils", () => {
	o.spec("resolveSmtpTokenStatus", () => {
		const box = mailbox("groupInfo", SmtpMailboxKind.Personal, "primary@custom.com", [
			{ mailAddress: "enabled@tuta.com", enabled: true },
			{ mailAddress: "disabled@custom.com", enabled: false },
		])

		o.test("primary address is active", () => {
			o(resolveSmtpTokenStatus(token("primary@custom.com"), box)).equals(SmtpTokenStatus.Active)
		})

		o.test("enabled alias on a Tuta domain is active", () => {
			o(resolveSmtpTokenStatus(token("enabled@tuta.com"), box)).equals(SmtpTokenStatus.Active)
		})

		o.test("address comparison is case insensitive", () => {
			const otherBox = mailbox("groupInfo", SmtpMailboxKind.Shared, "Team@other.org")
			o(resolveSmtpTokenStatus(token("team@OTHER.org"), otherBox)).equals(SmtpTokenStatus.Active)
		})

		o.test("disabled alias is alias disabled", () => {
			o(resolveSmtpTokenStatus(token("disabled@custom.com"), box)).equals(SmtpTokenStatus.AliasDisabled)
		})

		o.test("address that was removed from the mailbox is alias disabled", () => {
			o(resolveSmtpTokenStatus(token("removed@custom.com"), box)).equals(SmtpTokenStatus.AliasDisabled)
		})

		o.test("disabled mailbox is mailbox disabled", () => {
			const deletedBox = mailbox("groupInfo", SmtpMailboxKind.Personal, "primary@custom.com", [], new Date())
			o(resolveSmtpTokenStatus(token("primary@custom.com"), deletedBox)).equals(SmtpTokenStatus.MailboxDisabled)
		})

		o.test("unknown mailbox is mailbox disabled", () => {
			o(resolveSmtpTokenStatus(token("primary@custom.com"), null)).equals(SmtpTokenStatus.MailboxDisabled)
		})
	})

	o.spec("getEligibleSenderAddresses", () => {
		o.test("includes primary addresses and enabled aliases of personal and shared mailboxes on any domain", () => {
			const shared = mailbox("shared", SmtpMailboxKind.Shared, "team@other.org", [
				{ mailAddress: "support@custom.com", enabled: true },
				{ mailAddress: "old@custom.com", enabled: false },
			])
			const personal = mailbox("personal", SmtpMailboxKind.Personal, "user@tuta.com", [
				{ mailAddress: "user@custom.com", enabled: true },
				{ mailAddress: "user@tutanota.de", enabled: true },
			])

			const result = getEligibleSenderAddresses([shared, personal])

			// personal mailboxes come first
			o(result.map((a) => [a.mailAddress, getElementId(a.mailbox.groupInfo)])).deepEquals([
				["user@tuta.com", "personal"],
				["user@custom.com", "personal"],
				["user@tutanota.de", "personal"],
				["team@other.org", "shared"],
				["support@custom.com", "shared"],
			])
		})

		o.test("excludes disabled mailboxes", () => {
			const disabled = mailbox(
				"disabled",
				SmtpMailboxKind.Personal,
				"gone@custom.com",
				[{ mailAddress: "gone-alias@custom.com", enabled: true }],
				new Date(),
			)
			const active = mailbox("active", SmtpMailboxKind.Shared, "team@tuta.com")

			o(getEligibleSenderAddresses([disabled, active]).map((a) => a.mailAddress)).deepEquals(["team@tuta.com"])
		})
	})
})
