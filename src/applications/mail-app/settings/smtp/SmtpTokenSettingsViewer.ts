import m, { Children } from "mithril"
import { lang, TranslationKey } from "../../../../ui/utils/LanguageViewModel"
import { UpdatableSettingsViewer } from "../../../common/settings/Interfaces"
import { EntityUpdateData } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { mailLocator } from "../../mailLocator"
import { SmtpAvailability, SmtpTokenGroup, SmtpTokenRow, SmtpTokenSettingsModel } from "./SmtpTokenSettingsModel"
import { SmtpToken } from "@tutao/entities/sys"
import { getSmtpMailboxName, SmtpMailboxKind, SmtpTokenStatus } from "./SmtpTokenUtils"
import { showCreateSmtpTokenDialog, showDeleteSmtpTokenDialog, showSmtpConnectionDialog } from "./SmtpTokenDialogs"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { ExpanderButton, ExpanderPanel } from "../../../../ui/base/Expander"
import { Card } from "../../../../ui/base/Card"
import { AllIcons, Icon, IconSize } from "../../../../ui/base/Icon"
import { IconButton } from "../../../../ui/base/IconButton"
import { Icons } from "../../../../ui/base/icons/Icons"
import { ButtonSize } from "../../../../ui/base/ButtonSize"
import { MessageBanner } from "../../../../ui/base/MessageBanner"
import { TitledCard } from "../../../../ui/TitledCard"
import { MenuTitle } from "../../../../ui/titles/MenuTitle"
import { formatDateTimeFromYesterdayOn } from "../../../../ui/utils/Formatter"
import { DropdownButtonAttrs } from "../../../../ui/base/Dropdown"
import { contextDropdown } from "../../../../ui/base/GuiUtils"
import { theme } from "../../../../ui/theme"
import { getElementId } from "@tutao/meta"
import { EnvProvider } from "@tutao/app-env"

EnvProvider.assertMainOrNode()

const STATUS_LABELS: Record<SmtpTokenStatus, TranslationKey> = {
	[SmtpTokenStatus.Active]: "smtpStatusActive_label",
	[SmtpTokenStatus.AliasDisabled]: "smtpStatusAliasDisabled_label",
	[SmtpTokenStatus.MailboxDisabled]: "smtpStatusMailboxDisabled_label",
}

/** status colors like on the email migration page, resolved on render so that they follow theme changes */
function getStatusColor(status: SmtpTokenStatus): string {
	switch (status) {
		case SmtpTokenStatus.Active:
			return theme.success
		case SmtpTokenStatus.AliasDisabled:
			return theme.warning
		case SmtpTokenStatus.MailboxDisabled:
			return theme.error
	}
}

const STATUS_ICONS: Record<SmtpTokenStatus, AllIcons> = {
	[SmtpTokenStatus.Active]: Icons.Checkmark,
	[SmtpTokenStatus.AliasDisabled]: Icons.ExclamationOutline,
	[SmtpTokenStatus.MailboxDisabled]: Icons.FailureFilled,
}

/** Admin settings to manage the SMTP sending tokens (app passwords) of all mailboxes of the customer. */
export class SmtpTokenSettingsViewer implements UpdatableSettingsViewer {
	private readonly model: SmtpTokenSettingsModel
	/** mail group ids of the mailbox sections that are collapsed */
	private readonly collapsedMailboxes = new Set<Id>()

	constructor() {
		this.view = this.view.bind(this)
		this.model = new SmtpTokenSettingsModel(mailLocator.entityClient, mailLocator.logins, mailLocator.smtpTokenFacade, () => m.redraw())
		void this.model.init()
	}

	view(): Children {
		const isAvailable = this.model.availability === SmtpAvailability.Available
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
					this.model.availability === SmtpAvailability.PaidPlanRequired
						? m(".mt-16", m(MessageBanner, { translation: lang.getTranslation("smtpPaidPlanRequired_msg"), type: "warning" }))
						: null,
					isAvailable ? this.renderTokens() : null,
				]),
				isAvailable ? this.renderCreateButton() : null,
			],
		)
	}

	private renderTokens(): Children {
		const groups = this.model.getTokenGroups()
		if (groups.length === 0) {
			return [
				m(".mt-24", m(MenuTitle, { content: lang.getTranslationText("smtpTokens_label") })),
				m(".mt-16", m(MessageBanner, { translation: lang.getTranslation("noEntries_msg"), type: "base" })),
			]
		}
		const hasExpander = groups.length > 1
		return groups.map((group) => this.renderMailboxSection(group, hasExpander))
	}

	private renderMailboxSection(group: SmtpTokenGroup, hasExpander: boolean): Children {
		const mailboxName = group.mailbox ? getSmtpMailboxName(group.mailbox) : lang.getTranslationText("smtpUnknownMailbox_label")
		const kindLabel = group.mailbox
			? lang.getTranslationText(group.mailbox.kind === SmtpMailboxKind.Personal ? "smtpPersonalMailbox_label" : "sharedMailbox_label")
			: null
		const title = `${lang.getTranslationText("smtpTokens_label")} · ${mailboxName}${kindLabel ? ` (${kindLabel})` : ""}`
		const content = m(
			".flex-v-start.mt-12",
			group.rows.map((row) => this.renderToken(row)),
		)
		const expanded = !this.collapsedMailboxes.has(group.groupInfoId)
		return m(
			".mt-24",
			{ key: group.groupInfoId },
			hasExpander
				? [
						m(".flex-space-between.items-center", [
							m(MenuTitle, { content: title }),
							m(ExpanderButton, {
								label: "show_action",
								expanded,
								style: { paddingTop: "0" }, // top padding 0 to align with title
								onExpandedChange: (value) =>
									value ? this.collapsedMailboxes.delete(group.groupInfoId) : this.collapsedMailboxes.add(group.groupInfoId),
							}),
						]),
						m(ExpanderPanel, { expanded }, content),
					]
				: [m(MenuTitle, { content: title }), content],
		)
	}

	private renderToken({ token, status }: SmtpTokenRow): Children {
		const facade = this.model.smtpTokenFacade
		const lastUsed = token.lastUsedTime
			? lang.getTranslationText("smtpLastUsedAt_msg").replace("{date}", formatDateTimeFromYesterdayOn(token.lastUsedTime))
			: lang.getTranslationText("smtpNotUsedYet_label")
		const statusColor = getStatusColor(status)
		const statusText = lang.getTranslationText(STATUS_LABELS[status])
		const nameAndAddress = `${token.name} · ${token.senderAddress}`
		return m(
			".pt-8",
			{
				key: getElementId(token),
				// show the actions on right click as well, unless text is selected so that it can be copied
				oncontextmenu: (e: MouseEvent) => {
					if (window.getSelection()?.toString() === "") {
						contextDropdown(e, this.getTokenActions(token))
					}
				},
			},
			m(
				Card,
				m(".flex.items-center.justify-between", [
					m(".flex.items-center.gap-16.min-width-0.flex-grow", [
						m(".flex", m(Icon, { icon: STATUS_ICONS[status], size: IconSize.PX32, style: { fill: statusColor } })),
						m(".flex-column.min-width-0.flex-grow", [
							m(".text-ellipsis", { title: nameAndAddress }, nameAndAddress),
							m(".small.text-ellipsis", { title: `${statusText} · ${lastUsed}` }, [
								m("span", { style: { color: statusColor } }, statusText),
								` · ${lastUsed}`,
							]),
						]),
					]),
					m(".flex.ml-16.items-center.flex", [
						m(IconButton, {
							label: "smtpShowConfiguration_action",
							icon: Icons.EyeOutline,
							size: ButtonSize.Normal,
							click: () => this.showConfiguration(token),
						}),
						m(IconButton, {
							label: "delete_action",
							icon: Icons.TrashOutline,
							size: ButtonSize.Normal,
							click: () => showDeleteSmtpTokenDialog(facade, token),
						}),
					]),
				]),
			),
		)
	}

	/** the same actions as the buttons on the card, for the context menu */
	private getTokenActions(token: SmtpToken): DropdownButtonAttrs[] {
		return [
			{ label: "smtpShowConfiguration_action", icon: Icons.EyeOutline, click: () => this.showConfiguration(token) },
			{ label: "delete_action", icon: Icons.TrashOutline, click: () => showDeleteSmtpTokenDialog(this.model.smtpTokenFacade, token) },
		]
	}

	private showConfiguration(token: SmtpToken): void {
		showSmtpConnectionDialog(token.name, token.senderAddress, token.secret, null, token)
	}

	private renderCreateButton(): Children {
		return m(
			".mt-24.flex-wrap.flex-end.gap-8.mr-8",
			m(PrimaryButton, {
				label: "smtpCreateToken_action",
				width: "flex",
				onclick: () => showCreateSmtpTokenDialog(this.model.smtpTokenFacade, this.model.getEligibleSenderAddresses()),
			}),
		)
	}

	async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		await this.model.entityEventsReceived(updates)
	}
}
