import m, { Children, Component, Vnode } from "mithril"
import { lang } from "../../../ui/utils/LanguageViewModel.js"
import { DropDownSelector } from "../../../ui/base/DropDownSelector.js"
import { ExpandableTable } from "./ExpandableTable.js"
import { showProgressDialog } from "../../../ui/dialogs/ProgressDialog.js"
import { SettingsExpander } from "./SettingsExpander.js"
import { PrimaryButton } from "../../../ui/base/buttons/VariantButtons.js"
import { showLeavingUserSurveyWizard } from "../subscription/LeavingUserSurveyWizard.js"
import { SURVEY_VERSION_NUMBER } from "../subscription/LeavingUserSurveyConstants.js"
import { showDeleteAccountDialog } from "../subscription/DeleteAccountDialog.js"
import stream from "mithril/stream"
import Stream from "mithril/stream"
import { ColumnWidth, TableAttrs, TableLineAttrs } from "../../../ui/base/Table.js"
import { LazyLoaded, neverNull, noOp, ofClass, promiseMap } from "@tutao/utils"
import { ButtonSize } from "../../../ui/base/ButtonSize.js"
import { formatDateTime, formatDateTimeFromYesterdayOn } from "../../../ui/utils/Formatter.js"
import { Icons } from "../../../ui/base/icons/Icons.js"
import { NotAuthorizedError } from "@tutao/rest-client/error"
import { Dialog } from "../../../ui/base/Dialog.js"
import { locator } from "../api/main/CommonLocator.js"
import {
	AuditLogEntry,
	AuditLogEntryTypeRef,
	createSurveyData,
	Customer,
	CustomerInfo,
	CustomerPropertiesTypeRef,
	CustomerServerProperties,
	CustomerTypeRef,
	GroupInfo,
	GroupInfoTypeRef,
} from "@tutao/entities/sys"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { GENERATED_MAX_ID, idToElementId } from "@tutao/meta"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

export type AccountMaintenanceUpdateNotifier = (updates: ReadonlyArray<EntityUpdateData>) => void

export interface AccountMaintenanceSettingsAttrs {
	customerServerProperties: stream<Readonly<CustomerServerProperties>>
	setOnUpdateHandler: (fn: AccountMaintenanceUpdateNotifier) => void
}

export class AccountMaintenanceSettings implements Component<AccountMaintenanceSettingsAttrs> {
	private requirePasswordUpdateAfterReset = false
	private saveIpAddress = false
	private readonly usageDataExpanded = stream(false)
	private readonly deleteAccountExpanded = stream(false)
	private auditLogLines: ReadonlyArray<TableLineAttrs> = []
	private auditLogLoaded = false

	private customer: Customer | null = null
	private readonly customerInfo = new LazyLoaded<CustomerInfo>(() => locator.logins.getUserController().loadCustomerInfo())
	private readonly customerProperties = new LazyLoaded(() =>
		locator.entityClient
			.load(CustomerTypeRef, idToElementId(neverNull(locator.logins.getUserController().user.customer)))
			.then((customer) => locator.entityClient.load(CustomerPropertiesTypeRef, idToElementId(neverNull(customer.properties)))),
	)

	constructor(vnode: Vnode<AccountMaintenanceSettingsAttrs>) {
		vnode.attrs.customerServerProperties.map((props) => {
			this.requirePasswordUpdateAfterReset = props.requirePasswordUpdateAfterReset
			this.saveIpAddress = props.saveEncryptedIpAddressInSession
		})

		this.customerProperties.getAsync().then(m.redraw)
		vnode.attrs.setOnUpdateHandler((updates: EntityUpdateData[]) => this.handleEventUpdates(updates))
		this.view = this.view.bind(this)
		this.updateAuditLog()
	}

	view({ attrs }: Vnode<AccountMaintenanceSettingsAttrs>) {
		const auditLogTableAttrs: TableAttrs = {
			columnHeading: ["action_label", "modified_label", "time_label"],
			columnWidths: [ColumnWidth.Largest, ColumnWidth.Largest, ColumnWidth.Small],
			showActionButtonColumn: true,
			lines: this.auditLogLines,
			addButtonAttrs: {
				label: "refresh_action",
				click: () => showProgressDialog("loading_msg", this.updateAuditLog()).then(() => m.redraw()),
				icon: Icons.Sync,
				size: ButtonSize.Compact,
			},
		}

		return [
			m(".mt-32", [
				m(".h4", lang.get("security_title")),
				this.renderSaveEncryptedIpAddress(attrs),
				this.renderEnforcePasswordChange(attrs),
				this.renderEnforce2fa(),
				this.renderAuditLog(auditLogTableAttrs),
			]),
			this.renderUsageData(),
			this.renderDeleteAccount(),
		]
	}

	private renderUsageData(): Children {
		if (locator.logins.getUserController().isPaidAccount()) {
			return m(
				SettingsExpander,
				{
					title: "usageData_label",
					expanded: this.usageDataExpanded,
				},
				this.customerProperties.isLoaded()
					? m(DropDownSelector, {
							label: "customerUsageDataOptOut_label",
							items: [
								{
									name: lang.get("customerUsageDataGloballyDeactivated_label"),
									value: true,
								},
								{
									name: lang.get("customerUsageDataGloballyPossible_label"),
									value: false,
								},
							],
							selectedValue: this.customerProperties.getSync()!.usageDataOptedOut,
							selectionChangedHandler: (v) => {
								if (this.customerProperties.isLoaded()) {
									const customerProps = this.customerProperties.getSync()!
									customerProps.usageDataOptedOut = v as boolean
									locator.entityClient.update(customerProps)
								}
							},
							dropdownWidth: 250,
						})
					: null,
			)
		}
	}

	private renderDeleteAccount() {
		return m(
			".mb-32",
			m(
				SettingsExpander,
				{
					title: "adminDeleteAccount_action",
					buttonText: "adminDeleteAccount_action",
					expanded: this.deleteAccountExpanded,
				},
				m(
					".flex-center",
					m(
						"",
						{
							style: {
								width: "200px",
							},
						},
						m(PrimaryButton, {
							label: "adminDeleteAccount_action",
							onclick: () => {
								const isPremium = locator.logins.getUserController().isPaidAccount()
								showLeavingUserSurveyWizard(isPremium, false).then((reason) => {
									if (reason.submitted && reason.category && reason.reason) {
										const surveyData = createSurveyData({
											category: reason.category,
											details: reason.details,
											reason: reason.reason,
											version: SURVEY_VERSION_NUMBER,
											clientVersion: env.versionNumber,
											clientPlatform: ClientDetectorSingleton.clientDetector.getClientPlatform().valueOf().toString(),
										})
										showDeleteAccountDialog(surveyData)
									} else {
										showDeleteAccountDialog()
									}
								})
							},
						}),
					),
				),
			),
		)
	}

	private renderAuditLog(auditLogTableAttrs: TableAttrs): Children {
		if (this.customer != null) {
			return m(
				".mt-32",
				m(ExpandableTable, {
					title: "auditLog_title",
					table: auditLogTableAttrs,
					infoMsg: "auditLogInfo_msg",
					onExpand: () => {
						// if the user did not load this when the view was created (i.e. due to a lost connection), attempt to reload it
						if (!this.auditLogLoaded) {
							showProgressDialog("loading_msg", this.updateAuditLog()).then(() => m.redraw())
						}
					},
				}),
			)
		}
	}

	private renderSaveEncryptedIpAddress(attrs: AccountMaintenanceSettingsAttrs): Children {
		return m(DropDownSelector, {
			label: "saveEncryptedIpAddress_title",
			helpLabel: () => lang.get("saveEncryptedIpAddress_label"),
			selectedValue: this.saveIpAddress,
			selectionChangedHandler: (value) => {
				const newProps = Object.assign({}, attrs.customerServerProperties(), {
					saveEncryptedIpAddressInSession: value,
				})
				locator.entityClient.update(newProps)
			},
			items: [
				{
					name: lang.get("yes_label"),
					value: true,
				},
				{
					name: lang.get("no_label"),
					value: false,
				},
			],
			dropdownWidth: 250,
		})
	}

	private renderEnforcePasswordChange(attrs: AccountMaintenanceSettingsAttrs): Children {
		if (locator.logins.getUserController().isPaidAccount()) {
			return m(DropDownSelector, {
				label: "enforcePasswordUpdate_title",
				helpLabel: () => lang.get("enforcePasswordUpdate_msg"),
				selectedValue: this.requirePasswordUpdateAfterReset,
				selectionChangedHandler: (value) => {
					const newProps: CustomerServerProperties = Object.assign({}, attrs.customerServerProperties(), {
						requirePasswordUpdateAfterReset: value,
					})
					locator.entityClient.update(newProps)
				},
				items: [
					{
						name: lang.get("yes_label"),
						value: true,
					},
					{
						name: lang.get("no_label"),
						value: false,
					},
				],
				dropdownWidth: 250,
			})
		}
	}

	private renderEnforce2fa(): Children {
		const customerProperties = this.customerProperties.getSync()
		if (customerProperties == null || !locator.logins.getUserController().isPaidAccount()) {
			return
		}

		return m(DropDownSelector, {
			label: "enforceTwoFactor_title",
			helpLabel: () => lang.getTranslation("enforceTwoFactor_label").text,
			selectedValue: customerProperties.requireTwoFactor,
			selectionChangedHandler: (value) => {
				const customerProps = this.customerProperties.getSync()
				if (customerProps != null) {
					customerProps.requireTwoFactor = value as boolean
					locator.entityClient.update(customerProps)
				}
			},
			items: [
				{
					name: lang.getTranslation("yes_label").text,
					value: true,
				},
				{
					name: lang.getTranslation("no_label").text,
					value: false,
				},
			],
			dropdownWidth: 250,
		})
	}

	private updateAuditLog(): Promise<void> {
		return locator.logins
			.getUserController()
			.reloadCustomer()
			.then((customer) => {
				this.customer = customer

				return locator.entityClient
					.loadRange(AuditLogEntryTypeRef, neverNull(customer.auditLog).items, GENERATED_MAX_ID, 200, true)
					.then((auditLog) => {
						this.auditLogLoaded = true // indicate that we do not need to reload the list again when we expand
						this.auditLogLines = auditLog.map((auditLogEntry) => {
							return {
								cells: [auditLogEntry.action, auditLogEntry.modifiedEntity, formatDateTimeFromYesterdayOn(auditLogEntry.date)],
								actionButtonAttrs: {
									label: "showMore_action",
									icon: Icons.More,
									click: () => this.showAuditLogDetails(auditLogEntry, customer),
									size: ButtonSize.Compact,
								},
							}
						})
					})
					.finally(m.redraw)
			})
	}

	private showAuditLogDetails(entry: AuditLogEntry, customer: Customer) {
		let modifiedGroupInfo: Stream<GroupInfo> = stream()
		let groupInfo = stream<GroupInfo>()
		let groupInfoLoadingPromises: Promise<unknown>[] = []

		if (entry.modifiedGroupInfo) {
			groupInfoLoadingPromises.push(
				locator.entityClient
					.load(GroupInfoTypeRef, entry.modifiedGroupInfo)
					.then((gi) => {
						modifiedGroupInfo(gi)
					})
					.catch(
						ofClass(NotAuthorizedError, () => {
							// If the admin is removed from the free group, he does not have the permission to access the groupinfo of that group anymore
						}),
					),
			)
		}

		if (entry.groupInfo) {
			groupInfoLoadingPromises.push(
				locator.entityClient
					.load(GroupInfoTypeRef, entry.groupInfo)
					.then((gi) => {
						groupInfo(gi)
					})
					.catch(
						ofClass(NotAuthorizedError, () => {
							// If the admin is removed from the free group, he does not have the permission to access the groupinfo of that group anymore
						}),
					),
			)
		}

		Promise.all(groupInfoLoadingPromises).then(() => {
			const groupInfoValue = groupInfo()
			let dialog = Dialog.showActionDialog({
				title: "auditLog_title",
				child: {
					view: () =>
						m("table.pt-16", [
							m("tr", [m("td", lang.get("action_label")), m("td.pl-12", entry.action)]),
							m("tr", [m("td", lang.get("actor_label")), m("td.pl-12", entry.actorMailAddress)]),
							m("tr", [m("td", lang.get("IpAddress_label")), m("td.pl-12", entry.actorIpAddress ? entry.actorIpAddress : "")]),
							m("tr", [
								m("td", lang.get("modified_label")),
								m(
									"td.pl-12",
									modifiedGroupInfo() && this.getGroupInfoDisplayText(modifiedGroupInfo())
										? this.getGroupInfoDisplayText(modifiedGroupInfo())
										: entry.modifiedEntity,
								),
							]),
							groupInfoValue
								? m("tr", [
										m("td", lang.get("group_label")),
										m(
											"td.pl-12",
											customer.adminGroup === groupInfoValue.group
												? lang.get("globalAdmin_label")
												: this.getGroupInfoDisplayText(groupInfoValue),
										),
									])
								: null,
							m("tr", [m("td", lang.get("time_label")), m("td.pl-12", formatDateTime(entry.date))]),
						]),
				},
				allowOkWithReturn: true,
				okAction: () => dialog.close(),
				allowCancel: false,
			})
		})
	}

	private getGroupInfoDisplayText(groupInfo: GroupInfo): string {
		if (groupInfo.name && groupInfo.mailAddress) {
			return groupInfo.name + " <" + groupInfo.mailAddress + ">"
		} else if (groupInfo.mailAddress) {
			return groupInfo.mailAddress
		} else {
			return groupInfo.name
		}
	}

	handleEventUpdates(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		return promiseMap(updates, (update) => {
			if (isUpdateForTypeRef(AuditLogEntryTypeRef, update)) {
				return this.updateAuditLog()
			} else if (isUpdateForTypeRef(CustomerPropertiesTypeRef, update)) {
				this.customerProperties.reset()
				this.customerProperties.getAsync().then(m.redraw)
			}
			return Promise.resolve()
		}).then(noOp)
	}
}
