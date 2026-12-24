import m, { Children, Component, Vnode } from "mithril"
import { Dialog } from "../../../../ui/base/Dialog.js"
import type { TableLineAttrs } from "../../../../ui/base/Table.js"
import { ColumnWidth, Table } from "../../../../ui/base/Table.js"
import { lang, Translation, TranslationKey } from "../../../../ui/utils/LanguageViewModel.js"
import { LimitReachedError, PreconditionFailedError } from "@tutao/rest-client/error"
import { ofClass } from "@tutao/utils"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog.js"
import { ExpanderButton, ExpanderPanel } from "../../../../ui/base/Expander.js"
import { attachDropdown, DropdownButtonAttrs } from "../../../../ui/base/Dropdown.js"
import { showPlanUpgradeRequiredDialog } from "../../misc/SubscriptionDialogs.js"
import { EnvProvider, UnsubscribeFailureReason, UpgradePromptType } from "@tutao/app-env"
import { Icon, IconSize } from "../../../../ui/base/Icon.js"
import { IconButton, IconButtonAttrs } from "../../../../ui/base/IconButton.js"
import { ButtonSize } from "../../../../ui/base/ButtonSize.js"
import { Card } from "../../../../ui/base/Card.js"
import { MenuTitle } from "../../../../ui/titles/MenuTitle.js"
import { theme } from "../../../../ui/theme.js"
import { component_size, px, size } from "../../../../ui/size.js"
import { AddressInfo, AddressStatus, MailAddressTableModel } from "./MailAddressTableModel.js"
import { FAILURE_USER_DISABLED, showAddAliasDialog } from "./AddAliasDialog.js"
import { locator } from "../../api/main/CommonLocator.js"
import { UpgradeRequiredError } from "../../api/main/UpgradeRequiredError.js"
import { NewPaidPlans } from "../../../../entities/sys/Utils"
import { MailForwardingRule } from "@tutao/entities/tutanota"
import { MailForwardingRuleStatus } from "../../../../entities/tutanota/Utils.js"
import { getMailForwardingRuleSourceAddress, MailForwardingModel } from "../mailforwarding/MailForwardingModel.js"
import { showAddMailForwardingRuleDialog } from "../mailforwarding/AddMailForwardingRuleDialog.js"
import { showManageMailForwardingRuleDialog } from "../mailforwarding/ManageMailForwardingRuleDialog.js"
import { showVerifyMailForwardingRuleDialog } from "../mailforwarding/VerifyMailForwardingRuleDialog.js"
import {
	confirmAndDeleteForwardingRule,
	renderForwardingPolicyBadges,
	renderForwardingRoute,
	renderForwardingStatusBadge,
} from "../mailforwarding/MailForwardingUiUtils.js"

EnvProvider.assertMainOrNode()

export type MailAddressTableAttrs = {
	model: MailAddressTableModel
	expanded: boolean
	onExpanded: (expanded: boolean) => unknown
}

/** Shows a table with all aliases and ability to enable/disable them, add more and set names. */
export class MailAddressTable implements Component<MailAddressTableAttrs> {
	view({ attrs }: Vnode<MailAddressTableAttrs>): Children {
		const { model } = attrs
		model.init()

		const addAliasButtonAttrs: IconButtonAttrs | null = model.userCanModifyAliases()
			? {
					label: "addEmailAlias_label",
					click: () => {
						if (model.isGroupActive()) {
							this.onAddAlias(attrs)
						} else {
							Dialog.message("addAliasUserDisabled_msg")
						}
					},
					icon: Icons.Plus,
					size: ButtonSize.Compact,
				}
			: null
		return [
			m(".flex-space-between.items-center.mt-32.mb-8", [
				m(".h4", lang.get("mailAddresses_label")),
				m(ExpanderButton, {
					label: attrs.expanded ? "hide_action" : "show_action",
					expanded: attrs.expanded,
					onExpandedChange: (v) => {
						attrs.onExpanded(v)
					},
				}),
			]),
			m(
				ExpanderPanel,
				{
					expanded: attrs.expanded,
				},
				[
					m(Table, {
						columnHeading: ["mailAddress_label", "state_label"],
						columnWidths: [ColumnWidth.Largest, ColumnWidth.Small],
						showActionButtonColumn: true,
						addButtonAttrs: addAliasButtonAttrs,
						lines: getAliasLineAttrs(attrs),
					}),
					renderOrphanedForwardingRules(model),
					renderForwardingEligibilityNotice(model),
				],
			),
			model.aliasCount
				? [
						m(
							".mt-16",
							lang.get("amountUsedAndActivatedOf_label", {
								"{used}": model.aliasCount.usedAliases,
								"{active}": model.aliasCount.enabledAliases,
								"{totalAmount}": model.aliasCount.totalAliases,
							}),
						),
						m(".small.mt-8.mb-16", lang.get(model.aliasLimitIncludesCustomDomains() ? "mailAddressInfoLegacy_msg" : "mailAddressInfo_msg")),
					]
				: null,
		]
	}

	private async onAddAlias(attrs: MailAddressTableAttrs) {
		const userController = locator.logins.getUserController()
		if (userController.isFreeAccount()) {
			await showPlanUpgradeRequiredDialog(UpgradePromptType.ALIASES, NewPaidPlans).then((upgraded) => {
				if (upgraded) {
					attrs.model.loadAliasCount()
				}
			})
		} else {
			const isNewPaidPlan = await userController.isNewPaidPlan()
			showAddAliasDialog(attrs.model, isNewPaidPlan)
		}
	}
}

function setNameDropdownButton(model: MailAddressTableModel, addressInfo: AddressInfo): DropdownButtonAttrs {
	return {
		label: "setSenderName_action",
		click: () => showSenderNameChangeDialog(model, addressInfo),
	}
}

function addressDropdownButtons(attrs: MailAddressTableAttrs, addressInfo: AddressInfo): DropdownButtonAttrs[] {
	const forwardingButtons = forwardingDropdownButtons(attrs.model, addressInfo)

	if (!attrs.model.isGroupActive()) {
		if (addressInfo.status === AddressStatus.Alias && attrs.model.userCanModifyAliases()) {
			// if the user is deactivated and the alias is somehow active, only give option to deactivate
			return [
				{
					label: "deactivate_action",
					click: () => {
						switchAliasStatus(addressInfo, attrs)
					},
				},
				...forwardingButtons,
			]
		} else {
			return forwardingButtons
		}
	}
	switch (addressInfo.status) {
		case AddressStatus.Primary:
			return [setNameDropdownButton(attrs.model, addressInfo), ...forwardingButtons]
		case AddressStatus.Alias: {
			const buttons = [setNameDropdownButton(attrs.model, addressInfo)]
			if (attrs.model.userCanModifyAliases()) {
				buttons.push({
					label: "deactivate_action",
					click: () => {
						switchAliasStatus(addressInfo, attrs)
					},
				})
				if (attrs.model.canSetPrimaryAddress()) {
					buttons.push({
						label: "setPrimaryMailAddress_label",
						click: () => {
							makeAliasPrimary(addressInfo, attrs.model)
						},
					})
				}
			}
			return [...buttons, ...forwardingButtons]
		}
		case AddressStatus.DisabledAlias: {
			const aliasButtons: DropdownButtonAttrs[] = attrs.model.userCanModifyAliases()
				? [
						{
							label: "activate_action",
							click: () => {
								switchAliasStatus(addressInfo, attrs)
							},
						},
					]
				: []
			return [...aliasButtons, ...forwardingButtons]
		}
		case AddressStatus.Custom: {
			const buttons = [setNameDropdownButton(attrs.model, addressInfo)]
			if (attrs.model.userCanModifyAliases()) {
				buttons.push({
					label: "delete_action",
					click: () => {
						switchAliasStatus(addressInfo, attrs)
					},
				})
				if (attrs.model.canSetPrimaryAddress()) {
					buttons.push({
						label: "setPrimaryMailAddress_label",
						click: () => {
							makeAliasPrimary(addressInfo, attrs.model)
						},
					})
				}
			}
			return [...buttons, ...forwardingButtons]
		}
	}
}

function forwardingDropdownButtons(model: MailAddressTableModel, addressInfo: AddressInfo): DropdownButtonAttrs[] {
	const forwardingModel = model.forwardingModel
	if (forwardingModel == null) {
		return []
	}

	const rule = model.getForwardingRuleForAddress(addressInfo.address)
	if (rule == null) {
		if (model.canCreateForwardingForAddress(addressInfo)) {
			return [
				{
					label: "mailForwardingSetup_action",
					click: () => showAddMailForwardingRuleDialog(forwardingModel, addressInfo.address),
				},
			]
		}
		return []
	}

	const isDisabledAlias = addressInfo.status === AddressStatus.DisabledAlias
	const isGroupActive = model.isGroupActive()
	const canVerify = isGroupActive && !isDisabledAlias && forwardingModel.canVerifyRule(rule)
	const canEdit = isGroupActive && !isDisabledAlias && forwardingModel.canEditRule(rule)
	const canDelete = forwardingModel.canDeleteRule(rule)

	const buttons: DropdownButtonAttrs[] = []
	if (canVerify) {
		buttons.push({
			label: "mailForwardingVerifyForwarding_action",
			click: () => showVerifyMailForwardingRuleDialog(forwardingModel, rule),
		})
	}
	if (canEdit) {
		buttons.push({
			label: "mailForwardingEdit_action",
			click: () => showManageMailForwardingRuleDialog(forwardingModel, rule),
		})
	}
	if (canDelete) {
		buttons.push({
			label: "mailForwardingDelete_action",
			click: () => {
				void confirmAndDeleteForwardingRule(forwardingModel, rule)
			},
		})
	}
	if (buttons.length === 0) {
		buttons.push({
			label: "mailForwardingDetails_action",
			click: () => showManageMailForwardingRuleDialog(forwardingModel, rule),
		})
	}
	return buttons
}

function renderAliasForwardingSummary(model: MailAddressTableModel, addressInfo: AddressInfo): Children | undefined {
	const forwardingModel = model.forwardingModel
	if (forwardingModel == null) {
		return undefined
	}
	const rule = model.getForwardingRuleForAddress(addressInfo.address)
	if (rule == null) {
		return undefined
	}

	const isDisabledAlias = addressInfo.status === AddressStatus.DisabledAlias
	const canQuickVerify = model.isGroupActive() && !isDisabledAlias && rule.status === MailForwardingRuleStatus.PENDING && forwardingModel.canVerifyRule(rule)

	return m(
		".flex.items-center.flex-wrap.mt-4",
		{
			style: {
				columnGap: px(size.spacing_8),
				rowGap: px(size.spacing_4),
			},
		},
		[
			m(
				"span.small.text-break",
				{
					style: {
						color: theme.on_surface_variant,
					},
				},
				`→ ${rule.targetAddress}`,
			),
			renderForwardingStatusBadge(rule.status as MailForwardingRuleStatus),
			renderForwardingPolicyBadges(forwardingModel, rule),
			canQuickVerify
				? m(
						"button.small.b.bg-transparent.hover-ul.click",
						{
							style: {
								color: theme.primary,
								padding: "0",
							},
							onclick: (e: MouseEvent) => {
								e.stopPropagation()
								showVerifyMailForwardingRuleDialog(forwardingModel, rule)
							},
						},
						lang.get("mailForwardingVerify_action"),
					)
				: null,
		],
	)
}

function renderForwardingEligibilityNotice(model: MailAddressTableModel): Children {
	const forwardingModel = model.forwardingModel
	if (forwardingModel == null || !forwardingModel.isLoaded || !model.isGroupActive() || !forwardingModel.isForwardingAllowedForCaller()) {
		return null
	}
	if (forwardingModel.getAvailableSourceAddresses().length > 0) {
		return null
	}
	const messageKey: TranslationKey = forwardingModel.hasEnabledSourceAddresses()
		? "mailForwardingAllCustomDomainsUsed_msg"
		: "mailForwardingCustomDomainOnly_msg"

	return m(
		".flex.items-start.gap-8.small.mt-12",
		{
			style: {
				color: theme.on_surface_variant,
			},
		},
		[
			m(Icon, {
				icon: Icons.InfoOutline,
				size: IconSize.PX20,
				style: {
					fill: theme.on_surface_variant,
					flexShrink: "0",
					marginTop: px(1),
				},
			}),
			m("", lang.get(messageKey)),
		],
	)
}

function renderOrphanedForwardingRules(model: MailAddressTableModel): Children {
	const forwardingModel = model.forwardingModel
	if (forwardingModel == null) {
		return null
	}
	const orphanedRules = model.getOrphanedForwardingRules()
	if (orphanedRules.length === 0) {
		return null
	}

	return [
		m(".mt-16.mb-8", m(MenuTitle, { content: lang.get("mailForwardingOrphaned_label") })),
		m(
			Card,
			{
				classes: ["nav-bg"],
				shouldDivide: true,
			},
			orphanedRules.map((rule) => renderOrphanedRuleRow(forwardingModel, rule)),
		),
	]
}

function renderOrphanedRuleRow(forwardingModel: MailForwardingModel, rule: MailForwardingRule): Children {
	const sourceAddress = getMailForwardingRuleSourceAddress(rule)
	const canDelete = forwardingModel.canDeleteRule(rule)

	return m(
		".flex.items-center.flex-space-between.gap-8.plr-16.pt-8.pb-8",
		{
			style: {
				minHeight: px(component_size.button_height_lg),
			},
		},
		[
			m(
				".flex.items-center.flex-wrap.flex-grow.min-width-0",
				{
					style: {
						columnGap: px(size.spacing_8),
						rowGap: px(size.spacing_4),
					},
				},
				[
					renderForwardingRoute(sourceAddress, rule.targetAddress),
					renderForwardingStatusBadge(rule.status as MailForwardingRuleStatus),
					renderForwardingPolicyBadges(forwardingModel, rule),
				],
			),
			canDelete
				? m(IconButton, {
						icon: Icons.TrashFilled,
						label: "mailForwardingDelete_action",
						size: ButtonSize.Compact,
						click: () => {
							void confirmAndDeleteForwardingRule(forwardingModel, rule)
						},
					})
				: null,
		],
	)
}

function statusLabel(addressInfo: AddressInfo): string {
	switch (addressInfo.status) {
		case AddressStatus.Primary:
			return lang.get("primaryMailAddress_label")
		case AddressStatus.Alias:
		case AddressStatus.Custom:
			return lang.get("activated_label")
		case AddressStatus.DisabledAlias:
			return lang.get("deactivated_label")
	}
}

export function getAliasLineAttrs(attrs: MailAddressTableAttrs): Array<TableLineAttrs> {
	return attrs.model.addresses().map((addressInfo) => {
		const dropdownButtons = addressDropdownButtons(attrs, addressInfo)
		// do not display the "more" button if there are no available actions
		const actionButtonAttrs: IconButtonAttrs | null =
			dropdownButtons.length === 0
				? null
				: attachDropdown({
						mainButtonAttrs: {
							label: "edit_action",
							icon: Icons.More,
							size: ButtonSize.Compact,
						},
						showDropdown: () => true,
						width: 250,
						childAttrs: async () => dropdownButtons,
					})
		return {
			cells: () => [
				{
					main: addressInfo.address,
					info: addressInfo.name ? [addressInfo.name] : undefined,
					infoChildren: renderAliasForwardingSummary(attrs.model, addressInfo),
				},
				{ main: statusLabel(addressInfo) },
			],
			actionButtonAttrs: actionButtonAttrs,
		}
	})
}

async function switchAliasStatus(alias: AddressInfo, attrs: MailAddressTableAttrs) {
	const deactivateOrDeleteAlias = alias.status !== AddressStatus.DisabledAlias
	if (deactivateOrDeleteAlias) {
		// alias from custom domains will be deleted. Tutanota aliases will be deactivated
		const message: TranslationKey = alias.status === AddressStatus.Custom ? "deleteAlias_msg" : "deactivateAlias_msg"
		const confirmed = await Dialog.confirm(
			lang.getTranslation(message, {
				"{1}": alias.address,
			}),
		)
		if (!confirmed) {
			return
		}
	}

	const updateModel = attrs.model
		.setAliasStatus(alias.address, !deactivateOrDeleteAlias)
		.catch(ofClass(PreconditionFailedError, handleSetAliasStatusPreconditionFailed))
		.catch(ofClass(LimitReachedError, () => attrs.model.handleTooManyAliases()))
		.catch(ofClass(UpgradeRequiredError, (e) => showPlanUpgradeRequiredDialog(UpgradePromptType.ALIASES, e.plans, e.message)))
	await showProgressDialog("pleaseWait_msg", updateModel)
}

async function makeAliasPrimary(alias: AddressInfo, model: MailAddressTableModel) {
	await model.setPrimaryAddress(alias.address)
}

function showSenderNameChangeDialog(model: MailAddressTableModel, alias: { address: string; name: string }) {
	Dialog.showTextInputDialog({
		title: "edit_action",
		label: "mailName_label",
		infoMsgId: lang.makeTranslation("alias_addr", alias.address),
		defaultValue: alias.name,
	}).then((newName) => showProgressDialog("pleaseWait_msg", model.setAliasName(alias.address, newName)))
}

function handleSetAliasStatusPreconditionFailed(e: PreconditionFailedError): void {
	const reason = e.data

	if (reason == null) {
		Dialog.message("unknownError_msg")
	} else {
		let detailMsg: Translation

		switch (reason) {
			case UnsubscribeFailureReason.HAS_SCHEDULED_MAILS:
				detailMsg = lang.getTranslation("aliasDeactivationNotPossible_msg", {
					"{detailMsg}": lang.getTranslationText("removeScheduledMails_msg"),
				})

				break

			case FAILURE_USER_DISABLED:
				detailMsg = lang.getTranslation("userAccountDeactivated_msg")
				break

			default:
				throw e
		}

		Dialog.message(detailMsg)
	}
}
