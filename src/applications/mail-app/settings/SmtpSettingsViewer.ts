import m, { Children } from "mithril"
import { GroupInfo } from "@tutao/entities/sys"
import { MailSubmissionCredential } from "@tutao/entities/tutanota"
import { elementIdToId, getElementId } from "@tutao/meta"
import { EnvProvider, UpgradePromptType } from "@tutao/app-env"
import { UpdatableSettingsViewer } from "../../common/settings/Interfaces"
import { EntityUpdateData } from "../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { MailboxDetail, MailboxModel } from "../../common/mailFunctionality/MailboxModel"
import { getMailboxName, isUserMailbox } from "../../common/mailFunctionality/SharedMailUtils"
import { LoginController } from "../../common/api/main/LoginController"
import { MailSubmissionCredentialFacade } from "../../common/api/worker/facades/lazy/MailSubmissionCredentialFacade"
import { isSmtpAvailable, MailSubmissionCredentialModel, SmtpPlans } from "../../common/settings/mailaddress/MailSubmissionCredentialModel"
import {
	MailSubmissionCredentialSender,
	showCreateMailSubmissionCredentialForSendersDialog,
	showDeleteMailSubmissionCredentialDialog,
	showMailSubmissionCredentialDialog,
} from "../../common/settings/mailaddress/MailSubmissionCredentialDialogs"
import { showPlanUpgradeRequiredDialog } from "../../common/misc/SubscriptionDialogs"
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
import { neverNull } from "@tutao/utils"

EnvProvider.assertMainOrNode()

// A mailbox the user is a member of, with the group info that holds its addresses.
type SmtpMailboxSection = {
	mailboxDetail: MailboxDetail
	// the user group info for the own mailbox, the mail group info for shared mailboxes
	groupInfo: GroupInfo
	model: MailSubmissionCredentialModel
	expanded: boolean
}

export class SmtpSettingsViewer implements UpdatableSettingsViewer {
	private sections: SmtpMailboxSection[] = []

	constructor(
		private readonly mailboxModel: MailboxModel,
		private readonly logins: LoginController,
		private readonly mailSubmissionCredentialFacade: MailSubmissionCredentialFacade,
	) {
		this.view = this.view.bind(this)
		this.loadSections().then(() => m.redraw())
	}

	private async loadSections(): Promise<void> {
		const mailboxDetails = await this.mailboxModel.getMailboxDetails()
		// the user's own mailbox first, shared mailboxes below
		const sorted = [...mailboxDetails.filter(isUserMailbox), ...mailboxDetails.filter((detail) => !isUserMailbox(detail))]
		this.sections = sorted.map((mailboxDetail) => ({
			mailboxDetail,
			groupInfo: isUserMailbox(mailboxDetail) ? this.logins.getUserController().userGroupInfo : mailboxDetail.mailGroupInfo,
			model: new MailSubmissionCredentialModel(
				this.mailSubmissionCredentialFacade,
				{ mailGroupId: elementIdToId(mailboxDetail.mailGroup._id), access: "member" },
				this.logins,
				() => m.redraw(),
			),
			expanded: isUserMailbox(mailboxDetail),
		}))
		await Promise.all(this.sections.map((section) => section.model.load()))
	}

	private async onCreateCredential(): Promise<void> {
		if (!(await isSmtpAvailable(this.logins.getUserController()))) {
			const upgraded = await showPlanUpgradeRequiredDialog(UpgradePromptType.SMTP_SENDING, SmtpPlans)
			if (upgraded) {
				await Promise.all(this.sections.map((section) => section.model.load()))
				m.redraw()
			}
			return
		}
		showCreateMailSubmissionCredentialForSendersDialog(this.getSenders())
	}

	view(): Children {
		return m(
			".fill-absolute.plr-24.pb-48.flex-v-start",
			{
				style: {
					backgroundColor: theme.surface_container,
				},
			},
			[
				m(".overflow-hidden.overflow-y-scroll-settings-page.scrollbar-gutter-stable-or-fallback", [
					m(TitledCard, {
						icon: Icons.SendOutline,
						title: lang.getTranslationText("mailSubmission_label"),
						subTitle: lang.getTranslationText("mailSubmission_msg"),
					}),
					this.sections.map((section) => this.renderSection(section)),
				]),
				this.sections.length > 0 ? this.renderCreateButton() : null,
			],
		)
	}

	private renderSection(section: SmtpMailboxSection): Children {
		const hasExpander = this.sections.length > 1
		const title = hasExpander
			? `${lang.getTranslationText("mailSubmissionCredentials_label")} · ${getMailboxName(this.logins, section.mailboxDetail)}`
			: lang.getTranslationText("mailSubmissionCredentials_label")
		const credentials = section.model.getCredentials()
		const content = m(
			".flex-v-start.mt-12",
			credentials.length === 0
				? m(MessageBanner, { translation: lang.getTranslation("noEntries_msg"), type: "base" })
				: credentials.map((credential) => this.renderCredential(section, credential)),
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
								style: { paddingTop: "0" },
								onExpandedChange: (expanded) => (section.expanded = expanded),
							}),
						]),
						m(ExpanderPanel, { expanded: section.expanded }, content),
					]
				: [m(MenuTitle, { content: title }), content],
		)
	}

	private renderCredential(section: SmtpMailboxSection, credential: MailSubmissionCredential): Children {
		const isActive = isEnabledAddress(section.groupInfo, credential.senderAddress)
		const statusColor = isActive ? theme.success : theme.warning
		const statusText = lang.getTranslationText(isActive ? "mailSubmissionStatusActive_label" : "mailSubmissionStatusAliasDisabled_label")
		const lastUsed = credential.lastUsedTime
			? lang.getTranslationText("mailSubmissionLastUsedAt_msg").replace("{date}", formatDateTimeFromYesterdayOn(credential.lastUsedTime))
			: lang.getTranslationText("mailSubmissionNotUsedYet_label")
		const nameAndAddress = `${credential.name} · ${credential.senderAddress}`
		return m(
			".pt-8",
			{ key: getElementId(credential) },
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
							label: "mailSubmissionShowConfiguration_action",
							icon: Icons.EyeOutline,
							size: ButtonSize.Normal,
							click: () => showMailSubmissionCredentialDialog(section.model, credential),
						}),
						m(IconButton, {
							label: "delete_action",
							icon: Icons.TrashOutline,
							size: ButtonSize.Normal,
							click: () => showDeleteMailSubmissionCredentialDialog(section.model, credential),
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
				label: "createMailSubmissionCredential_action",
				width: "flex",
				onclick: () => this.onCreateCredential(),
			}),
		)
	}

	private getSenders(): MailSubmissionCredentialSender[] {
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
	return [neverNull(groupInfo.mailAddress)].concat(aliases)
}

function isEnabledAddress(groupInfo: GroupInfo, address: string): boolean {
	const normalized = address.toLowerCase()
	return getEnabledAddresses(groupInfo).some((enabled) => enabled.toLowerCase() === normalized)
}
