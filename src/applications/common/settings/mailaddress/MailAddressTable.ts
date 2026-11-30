import m, { Children, Component, Vnode } from "mithril"
import { Dialog, DialogType } from "../../../../ui/base/Dialog.js"
import type { TableLineAttrs } from "../../../../ui/base/Table.js"
import { ColumnWidth, Table } from "../../../../ui/base/Table.js"
import { lang, Translation, TranslationKey } from "../../../../ui/utils/LanguageViewModel.js"
import { LimitReachedError, PreconditionFailedError } from "@tutao/rest-client/error"
import { Card } from "../../../../ui/base/Card.js"
import { Icon, IconSize } from "../../../../ui/base/Icon.js"
import { TextField } from "../../../../ui/base/TextField.js"
import { theme } from "../../../../ui/theme.js"
import { px, size } from "../../../../ui/size.js"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons.js"
import { ofClass } from "@tutao/utils"
import { isMailAddress } from "../../../../platform-kit/utils/FormatUtils.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog.js"
import { ExpanderButton, ExpanderPanel } from "../../../../ui/base/Expander.js"
import { attachDropdown, DropdownButtonAttrs } from "../../../../ui/base/Dropdown.js"
import { showPlanUpgradeRequiredDialog } from "../../misc/SubscriptionDialogs.js"
import { EnvProvider, UnsubscribeFailureReason, UpgradePromptType } from "@tutao/app-env"
import { IconButtonAttrs } from "../../../../ui/base/IconButton.js"
import { ButtonSize } from "../../../../ui/base/ButtonSize.js"
import { AddressInfo, AddressStatus, MailAddressTableModel } from "./MailAddressTableModel.js"
import { FAILURE_USER_DISABLED, showAddAliasDialog } from "./AddAliasDialog.js"
import { locator } from "../../api/main/CommonLocator.js"
import { UpgradeRequiredError } from "../../api/main/UpgradeRequiredError.js"
import { NewPaidPlans } from "../../../../entities/sys/Utils"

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
				m(Table, {
					columnHeading: ["mailAddress_label", "state_label"],
					columnWidths: [ColumnWidth.Largest, ColumnWidth.Small],
					showActionButtonColumn: true,
					addButtonAttrs: addAliasButtonAttrs,
					lines: getAliasLineAttrs(attrs),
				}),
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
			]
		} else {
			return []
		}
	}
	switch (addressInfo.status) {
		case AddressStatus.Primary:
			return [setNameDropdownButton(attrs.model, addressInfo)]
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
			return buttons
		}
		case AddressStatus.DisabledAlias: {
			return attrs.model.userCanModifyAliases()
				? [
						{
							label: "activate_action",
							click: () => {
								switchAliasStatus(addressInfo, attrs)
							},
						},
					]
				: []
		}
		case AddressStatus.Custom: {
			const buttons = [setNameDropdownButton(attrs.model, addressInfo)]
			if (attrs.model.userCanModifyForwarding()) {
				buttons.push(
					addressInfo.forwardingEnabled
						? { label: "disableForwarding_action", click: () => disableForwarding(addressInfo, attrs.model) }
						: { label: "enableForwarding_action", click: () => enableForwarding(addressInfo, attrs.model) },
				)
			}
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
			return buttons
		}
	}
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
				{ main: addressInfo.address, info: [addressInfo.name] },
				{
					main: statusLabel(addressInfo),
					info: addressInfo.forwardingEnabled ? [lang.getTranslationText("forwardingEnabled_label")] : undefined,
				},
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

async function enableForwarding(alias: AddressInfo, model: MailAddressTableModel) {
	const forwardingAddress = await showForwardingAddressDialog()
	await showProgressDialog("pleaseWait_msg", model.enableForwarding(alias.address, forwardingAddress))
}

function showForwardingAddressDialog(): Promise<string> {
	return new Promise((resolve) => {
		let forwardingAddress = ""
		const dialog = Dialog.showActionDialog({
			title: "enableForwarding_action",
			type: DialogType.Popup_L,
			child: {
				view: () => [
					m(Card, { classes: ["mt-16", "center"], style: { padding: px(size.spacing_16) } }, [
						m(Icon, { icon: Icons.LockOpenOutline, size: IconSize.PX32, style: { fill: theme.on_surface_variant } }),
						m(".smaller.mt-16", lang.getTranslationText("forwardingNotEncrypted_msg")),
					]),
					m(TextField, {
						label: "forwardingAddress_label",
						value: forwardingAddress,
						oninput: (value) => (forwardingAddress = value),
					}),
					m(
						".flex-end.wrap.mt-24.gap-16",
						m(PrimaryButton, {
							width: "flex",
							label: "save_action",
							onclick: () => {
								const trimmed = forwardingAddress.trim()
								if (!isMailAddress(trimmed, true)) {
									void Dialog.message("mailAddressInvalid_msg")
									return
								}
								dialog.close()
								resolve(trimmed)
							},
						}),
					),
				],
			},
			okAction: null,
		})
	})
}

async function disableForwarding(alias: AddressInfo, model: MailAddressTableModel) {
	await showProgressDialog("pleaseWait_msg", model.disableForwarding(alias.address))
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
