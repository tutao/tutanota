import m, { Children } from "mithril"
import { GroupInfo } from "@tutao/entities/sys"
import { SmtpToken } from "@tutao/entities/tutanota"
import { elementIdToId, getElementId } from "@tutao/meta"
import { EnvProvider } from "@tutao/app-env"
import { UpdatableSettingsViewer } from "../../common/settings/Interfaces"
import { EntityUpdateData } from "../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { MailboxDetail, MailboxModel } from "../../common/mailFunctionality/MailboxModel"
import { getMailboxName, isUserMailbox } from "../../common/mailFunctionality/SharedMailUtils"
import { LoginController } from "../../common/api/main/LoginController"
import { SmtpTokenFacade } from "../../common/api/worker/facades/lazy/SmtpTokenFacade"
import { SmtpTokenModel } from "../../common/settings/mailaddress/SmtpTokenModel"
import {
	showCreateSmtpTokenForSendersDialog,
	showDeleteSmtpTokenDialog,
	showSmtpConnectionDialog,
	SmtpTokenSender,
} from "../../common/settings/mailaddress/SmtpTokenDialogs"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { theme } from "../../../ui/theme"
import { TitledCard } from "../../../ui/TitledCard"
import { MenuTitle } from "../../../ui/titles/MenuTitle"
import { MessageBanner } from "../../../ui/base/MessageBanner"
import { Card } from "../../../ui/base/Card"
import { Icon, IconSize } from "../../../ui/base/Icon"
import { Icons } from "../../../ui/base/icons/Icons"
import { IconButton } from "../../../ui/base/IconButton"
import { ButtonSize } from "../../../ui/base/ButtonSize"
import { PrimaryButton } from "../../../ui/base/buttons/VariantButtons"
import { ExpanderButton, ExpanderPanel } from "../../../ui/base/Expander"
import { formatDateTimeFromYesterdayOn } from "../../../ui/utils/Formatter"

EnvProvider.assertMainOrNode()

/** A mailbox the user is a member of, with the group info that holds its addresses. */
type SmtpMailboxSection = {
	mailboxDetail: MailboxDetail
	/** the user group info for the own mailbox, the mail group info for shared mailboxes */
	groupInfo: GroupInfo
	model: SmtpTokenModel
	expanded: boolean
}

/** The user's SMTP tokens (app passwords) for the addresses of their own mailbox and of the shared mailboxes they are a member of. */
export class SmtpSettingsViewer implements UpdatableSettingsViewer {
	private sections: SmtpMailboxSection[] = []

	constructor(
		private readonly mailboxModel: MailboxModel,
		private readonly logins: LoginController,
		private readonly smtpTokenFacade: SmtpTokenFacade,
	) {
		this.view = this.view.bind(this)
		this.init().then(() => m.redraw())
	}

	private async init(): Promise<void> {
		if (!this.isAvailable()) return
		await this.loadSections()
	}

	private isAvailable(): boolean {
		return this.logins.getUserController().isPaidAccount()
	}

	private async loadSections(): Promise<void> {
		const mailboxDetails = await this.mailboxModel.getMailboxDetails()
		// the user's own mailbox first, shared mailboxes below
		const sorted = [...mailboxDetails.filter(isUserMailbox), ...mailboxDetails.filter((detail) => !isUserMailbox(detail))]
		this.sections = sorted.map((mailboxDetail) => ({
			mailboxDetail,
			groupInfo: isUserMailbox(mailboxDetail) ? this.logins.getUserController().userGroupInfo : mailboxDetail.mailGroupInfo,
			model: new SmtpTokenModel(this.smtpTokenFacade, { mailGroupId: elementIdToId(mailboxDetail.mailGroup._id), access: "member" }, this.logins, () =>
				m.redraw(),
			),
			expanded: true,
		}))
		await Promise.all(this.sections.map((section) => section.model.load()))
	}

	view(): Children {
		const isAvailable = this.isAvailable()
		return m(
			".fill-absolute.plr-24.pb-48.flex-v-start",
			{
				style: {
					backgroundColor: theme.surface_container,
				},
			},
			[
				// the content scrolls, the button to create a token stays visible below it
				m(".overflow-hidden.overflow-y-scroll-settings-page.scrollbar-gutter-stable-or-fallback", [
					m(TitledCard, {
						icon: Icons.SendOutline,
						title: lang.getTranslationText("smtpSending_label"),
						subTitle: lang.getTranslationText("smtpSending_msg"),
					}),
					isAvailable
						? this.sections.map((section) => this.renderSection(section))
						: m(".mt-16", m(MessageBanner, { translation: lang.getTranslation("smtpPaidPlanRequired_msg"), type: "warning" })),
				]),
				isAvailable && this.sections.length > 0 ? this.renderCreateButton() : null,
			],
		)
	}

	private renderSection(section: SmtpMailboxSection): Children {
		const hasExpander = this.sections.length > 1
		const title = hasExpander
			? `${lang.getTranslationText("smtpTokens_label")} · ${getMailboxName(this.logins, section.mailboxDetail)}`
			: lang.getTranslationText("smtpTokens_label")
		const tokens = section.model.getTokens()
		const content = m(
			".flex-v-start.mt-12",
			tokens.length === 0
				? m(MessageBanner, { translation: lang.getTranslation("noEntries_msg"), type: "base" })
				: tokens.map((token) => this.renderToken(section, token)),
		)
		return m(
			".mt-24",
			{ key: elementIdToId(section.mailboxDetail.mailGroup._id) },
			hasExpander
				? [
						m(".flex-space-between.items-center", [
							m(MenuTitle, { content: title }),
							m(ExpanderButton, {
								label: "show_action",
								expanded: section.expanded,
								style: { paddingTop: "0" }, // top padding 0 to align with title
								onExpandedChange: (expanded) => (section.expanded = expanded),
							}),
						]),
						m(ExpanderPanel, { expanded: section.expanded }, content),
					]
				: [m(MenuTitle, { content: title }), content],
		)
	}

	private renderToken(section: SmtpMailboxSection, token: SmtpToken): Children {
		const isActive = isEnabledAddress(section.groupInfo, token.senderAddress)
		const statusColor = isActive ? theme.success : theme.warning
		const statusText = lang.getTranslationText(isActive ? "smtpStatusActive_label" : "smtpStatusAliasDisabled_label")
		const lastUsed = token.lastUsedTime
			? lang.getTranslationText("smtpLastUsedAt_msg").replace("{date}", formatDateTimeFromYesterdayOn(token.lastUsedTime))
			: lang.getTranslationText("smtpNotUsedYet_label")
		const nameAndAddress = `${token.name} · ${token.senderAddress}`
		return m(
			".pt-8",
			{ key: getElementId(token) },
			m(
				Card,
				m(".flex.items-center.justify-between", [
					m(".flex.items-center.gap-16.min-width-0.flex-grow", [
						m(
							".flex",
							m(Icon, {
								icon: isActive ? Icons.Checkmark : Icons.ExclamationOutline,
								size: IconSize.PX32,
								style: { fill: statusColor },
							}),
						),
						m(".flex-column.min-width-0.flex-grow", [
							m(".text-ellipsis", { title: nameAndAddress }, nameAndAddress),
							m(".small.text-ellipsis", { title: `${statusText} · ${lastUsed}` }, [
								m("span", { style: { color: statusColor } }, statusText),
								` · ${lastUsed}`,
							]),
						]),
					]),
					m(".flex.ml-16.items-center", [
						m(IconButton, {
							label: "smtpShowConfiguration_action",
							icon: Icons.EyeOutline,
							size: ButtonSize.Normal,
							click: () => showSmtpConnectionDialog(token.name, token.senderAddress, null, null, token),
						}),
						m(IconButton, {
							label: "delete_action",
							icon: Icons.TrashOutline,
							size: ButtonSize.Normal,
							click: () => showDeleteSmtpTokenDialog(section.model, token),
						}),
					]),
				]),
			),
		)
	}

	private renderCreateButton(): Children {
		return m(
			".mt-24.flex-wrap.flex-end.gap-8.mr-8",
			m(PrimaryButton, {
				label: "smtpCreateToken_action",
				width: "flex",
				onclick: () => showCreateSmtpTokenForSendersDialog(this.getSenders()),
			}),
		)
	}

	/** The enabled addresses of all mailboxes, grouped by mailbox in the address selection. */
	private getSenders(): SmtpTokenSender[] {
		return this.sections.flatMap((section) => {
			const group = getMailboxName(this.logins, section.mailboxDetail)
			return getEnabledAddresses(section.groupInfo).map((address) => ({ address, model: section.model, group }))
		})
	}

	async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		await Promise.all(this.sections.map((section) => section.model.entityEventsReceived(updates)))
		m.redraw()
	}
}

function getEnabledAddresses(groupInfo: GroupInfo): string[] {
	const aliases = groupInfo.mailAddressAliases.filter((alias) => alias.enabled).map((alias) => alias.mailAddress)
	return groupInfo.mailAddress ? [groupInfo.mailAddress, ...aliases] : aliases
}

/** Tokens of addresses that were disabled or removed from the mailbox can not be used anymore. */
function isEnabledAddress(groupInfo: GroupInfo, address: string): boolean {
	const normalized = address.toLowerCase()
	return getEnabledAddresses(groupInfo).some((enabled) => enabled.toLowerCase() === normalized)
}
