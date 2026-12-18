import m, { Children } from "mithril"
import { EnvProvider } from "@tutao/app-env"
import { GoogleCalendarListEntry, GoogleCalendarSyncConfig } from "@tutao/native-bridge/generatedIpc/types"
import type { GoogleCalendarSyncMapping } from "../../../common/api/common/googleCalendarSync/GoogleCalendarSyncTypes"
import { UpdatableSettingsViewer } from "../../../common/settings/Interfaces"
import { EntityUpdateData } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import type { CalendarInfo } from "../../../calendar-app/calendar/model/CalendarModel"
import type { GoogleCalendarSyncController } from "./GoogleCalendarSyncController"
import { lang } from "../../../../ui/utils/LanguageViewModel"
import { theme } from "../../../../ui/theme"
import { Icons } from "../../../../ui/base/icons/Icons"
import { AllIcons, Icon, IconSize } from "../../../../ui/base/Icon"
import { TitledCard } from "../../../../ui/TitledCard"
import { MenuTitle } from "../../../../ui/titles/MenuTitle"
import { TextField } from "../../../../ui/base/TextField"
import { LegacyTextFieldType } from "../../../../ui/base/LegacyTextField"
import { PrimaryButton, SecondaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { Checkbox } from "../../../../ui/base/Checkbox"
import { Card } from "../../../../ui/base/Card"
import { MessageBanner } from "../../../../ui/base/MessageBanner"
import { Dialog } from "../../../../ui/base/Dialog"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import { formatDateTime } from "../../../../ui/utils/Formatter"
import { component_size, px, size } from "../../../../ui/size"

EnvProvider.assertMainOrNode()

/**
 * Settings for publishing the availability of Tuta calendars to Google Calendar. Desktop only.
 */
export class GoogleCalendarSyncSettingsViewer implements UpdatableSettingsViewer {
	private controller: GoogleCalendarSyncController | null = null
	private googleCalendars: ReadonlyArray<GoogleCalendarListEntry> = []
	private tutaCalendars: ReadonlyArray<CalendarInfo> = []
	private clientId = ""
	private clientSecret = ""
	private loadError: string | null = null

	constructor(controllerProvider: () => Promise<GoogleCalendarSyncController>) {
		this.init(controllerProvider).then(m.redraw)
	}

	private async init(controllerProvider: () => Promise<GoogleCalendarSyncController>): Promise<void> {
		this.controller = await controllerProvider()
		const config = await this.controller.reloadConfig()
		const oauthClient = await this.controller.getOauthClient()
		this.clientId = oauthClient?.clientId ?? ""
		this.clientSecret = oauthClient?.clientSecret ?? ""
		this.tutaCalendars = await this.controller.getTutaCalendars()
		await this.loadGoogleCalendars(config)
	}

	private async loadGoogleCalendars(config: GoogleCalendarSyncConfig): Promise<void> {
		this.googleCalendars = []
		this.loadError = null
		if (this.controller == null || !config.connected || config.needsReauthentication) return
		try {
			this.googleCalendars = await this.controller.listGoogleCalendars()
		} catch (e) {
			console.warn("could not load Google calendars", e)
			this.loadError = e instanceof Error ? e.message : String(e)
		}
	}

	view(): Children {
		const config = this.controller?.getConfig() ?? null
		return m(
			".fill-absolute.plr-24.pb-48.overflow-hidden.overflow-y-scroll-settings-page.scrollbar-gutter-stable-or-fallback",
			{ style: { backgroundColor: theme.surface_container } },
			[
				m(TitledCard, {
					icon: Icons.CalendarOutline,
					title: lang.getTranslationText("googleCalendarSync_label"),
					subTitle: lang.getTranslationText("googleCalendarSync_msg"),
				}),
				config == null ? null : this.renderContent(config),
			],
		)
	}

	async onEntityUpdatesReceived(_: ReadonlyArray<EntityUpdateData>): Promise<void> {
		// calendar changes are handled by the controller
	}

	private renderContent(config: GoogleCalendarSyncConfig): Children {
		const isConnected = config.connected && !config.needsReauthentication
		return [
			m(".mt-24", m(MenuTitle, { content: lang.getTranslationText("googleCalendarSyncAccount_label") })),
			isConnected ? this.renderConnectedAccount(config) : this.renderConnectForm(config),
			isConnected ? this.renderMappings(config) : null,
			isConnected ? this.renderSyncStatus(config) : null,
		]
	}

	private renderConnectForm(config: GoogleCalendarSyncConfig): Children {
		return [
			config.needsReauthentication
				? m(".mt-16", m(MessageBanner, { translation: lang.getTranslation("googleCalendarSyncReconnect_msg"), type: "error" }))
				: null,
			m(TextField, {
				class: "mt-16",
				label: "googleCalendarSyncClientId_label",
				value: this.clientId,
				oninput: (value: string) => (this.clientId = value),
				leadingIcon: { icon: Icons.KeyFilled, color: theme.on_surface_variant },
			}),
			m(TextField, {
				class: "mt-16",
				label: "googleCalendarSyncClientSecret_label",
				value: this.clientSecret,
				type: LegacyTextFieldType.Password,
				oninput: (value: string) => (this.clientSecret = value),
				leadingIcon: { icon: Icons.GenericLockFilled, color: theme.on_surface_variant },
			}),
			m(
				".flex.flex-end.mt-16",
				m(PrimaryButton, {
					label: "googleCalendarSyncConnect_action",
					width: "flex",
					disabled: this.clientId.trim() === "" || this.clientSecret.trim() === "",
					onclick: () => this.connect(),
				}),
			),
		]
	}

	private renderConnectedAccount(config: GoogleCalendarSyncConfig): Children {
		return m(
			".mt-16",
			this.renderCardRow(
				[
					m(".flex-grow.min-width-0", [
						m(".text-ellipsis", lang.get("googleCalendarSyncConnectedAs_msg", { "{account}": config.accountEmail ?? this.clientId })),
					]),
				],
				Icons.Checkmark,
			),
		)
	}

	private renderMappings(config: GoogleCalendarSyncConfig): Children {
		const mappings = config.settings.mappings
		return [
			m(".mt-24", m(MenuTitle, { content: lang.getTranslationText("googleCalendarSyncMapping_label") })),
			this.loadError != null
				? m(".mt-16", m(MessageBanner, { translation: lang.makeTranslation("googleCalendarSyncLoadError", this.loadError), type: "error" }))
				: null,
			this.tutaCalendars.length === 0
				? m(".mt-16", m(MessageBanner, { translation: lang.getTranslation("noEntries_msg"), type: "base" }))
				: m(
						".mt-16.flex.col.gap-8",
						this.tutaCalendars.map((calendarInfo) =>
							this.renderMappingRow(
								config,
								calendarInfo,
								mappings.find((mapping) => mapping.tutaCalendarId === calendarInfo.id),
							),
						),
					),
			m(
				".flex.flex-end.mt-16",
				m(SecondaryButton, {
					label: "googleCalendarSyncEditMapping_action",
					icon: Icons.PenFilled,
					width: "flex",
					disabled: this.googleCalendars.length === 0,
					onclick: () => this.editMapping(config, null),
				}),
			),
		]
	}

	private renderMappingRow(config: GoogleCalendarSyncConfig, calendarInfo: CalendarInfo, mapping: GoogleCalendarSyncMapping | undefined): Children {
		const googleCalendarName = this.googleCalendars.find((calendar) => calendar.id === mapping?.googleCalendarId)?.summary ?? null
		const isSynced = mapping != null && mapping.enabled && mapping.googleCalendarId != null
		return m(
			Card,
			{ style: { padding: `${px(size.spacing_8)} ${px(size.spacing_16)}` } },
			m(".flex.items-center.gap-16", { style: { minHeight: px(component_size.button_height_lg) } }, [
				m(
					".flex-grow.min-width-0",
					m(Checkbox, {
						label: () => calendarInfo.name,
						checked: isSynced,
						disabled: this.googleCalendars.length === 0,
						onChecked: (checked: boolean) => this.setCalendarSynced(config, calendarInfo, mapping, checked),
					}),
				),
				m(".flex.col.items-end.min-width-0.text-right", { style: { maxWidth: "50%" } }, [
					m(
						".text-ellipsis.full-width",
						{ style: { color: isSynced ? theme.on_surface : theme.on_surface_variant } },
						isSynced
							? lang.get("googleCalendarSyncTargetCalendar_msg", { "{calendar}": googleCalendarName ?? mapping.googleCalendarId ?? "" })
							: lang.get("googleCalendarSyncNotSynced_msg"),
					),
					isSynced ? m(".smaller.text-ellipsis.full-width", { style: { color: theme.on_surface_variant } }, this.describeOptions(mapping)) : null,
				]),
			]),
		)
	}

	private describeOptions(mapping: GoogleCalendarSyncMapping): string {
		const included = [
			mapping.includeAllDayEvents ? lang.get("googleCalendarSyncAllDayEvents_label") : null,
			mapping.includePendingInvitations ? lang.get("googleCalendarSyncPendingInvitations_label") : null,
		].filter((option) => option != null)
		return included.length === 0
			? lang.get("googleCalendarSyncOnlyConfirmedEvents_msg")
			: lang.get("googleCalendarSyncAlsoBlocks_msg", { "{options}": included.join(", ") })
	}

	private renderSyncStatus(config: GoogleCalendarSyncConfig): Children {
		const hasActiveMapping = config.settings.mappings.some((mapping) => mapping.enabled && mapping.googleCalendarId != null)
		return [
			m(".mt-24", m(MenuTitle, { content: lang.getTranslationText("googleCalendarSyncStatus_label") })),
			m(
				".mt-16",
				config.lastError != null
					? m(MessageBanner, { translation: lang.getTranslation("googleCalendarSyncError_msg", { "{error}": config.lastError }), type: "error" })
					: this.renderCardRow(
							m(
								".flex-grow",
								config.lastSyncTime != null
									? lang.get("googleCalendarSyncLastSync_msg", { "{time}": formatDateTime(new Date(config.lastSyncTime)) })
									: lang.get("googleCalendarSyncNeverSynced_msg"),
							),
							Icons.Sync,
						),
			),
			m(".flex.flex-end.flex-wrap.gap-8.mt-16", [
				m(SecondaryButton, {
					label: "googleCalendarSyncDisconnect_action",
					width: "flex",
					onclick: () => this.disconnect(),
				}),
				m(PrimaryButton, {
					label: "googleCalendarSyncNow_action",
					icon: Icons.Sync,
					width: "flex",
					disabled: !hasActiveMapping,
					onclick: () => this.runWithProgress(this.controller!.syncNow()),
				}),
			]),
		]
	}

	private renderCardRow(content: Children, icon: AllIcons): Children {
		return m(
			Card,
			{ style: { padding: `0 ${px(size.spacing_16)}` } },
			m(".flex.items-center.gap-16", { style: { minHeight: px(component_size.button_height_lg) } }, [
				m(".flex.items-center", { style: { fill: theme.on_surface_variant } }, m(Icon, { icon, size: IconSize.PX24 })),
				content,
			]),
		)
	}

	private async setCalendarSynced(
		config: GoogleCalendarSyncConfig,
		calendarInfo: CalendarInfo,
		mapping: GoogleCalendarSyncMapping | undefined,
		synced: boolean,
	): Promise<void> {
		if (synced && mapping?.googleCalendarId == null) {
			// the user has to choose a Google calendar first
			await this.editMapping(config, calendarInfo.id)
			return
		}
		const mappings = config.settings.mappings
		const updated: GoogleCalendarSyncMapping[] =
			mapping == null
				? mappings.slice()
				: mappings.map((existing) => (existing.tutaCalendarId === calendarInfo.id ? { ...existing, enabled: synced } : existing))
		await this.runWithProgress(this.controller!.saveSettings({ mappings: updated }))
	}

	private async editMapping(config: GoogleCalendarSyncConfig, enableCalendarId: Id | null): Promise<void> {
		const { showGoogleCalendarMappingWizard } = await import("./GoogleCalendarMappingWizard.js")
		const mappings = await showGoogleCalendarMappingWizard(this.tutaCalendars, this.googleCalendars, config.settings.mappings, enableCalendarId)
		if (mappings != null) {
			await this.runWithProgress(this.controller!.saveSettings({ mappings }))
		}
		m.redraw()
	}

	private async connect(): Promise<void> {
		const controller = this.controller
		if (controller == null) return
		try {
			const connected = await controller.connect(this.clientId, this.clientSecret)
			if (connected) {
				await this.loadGoogleCalendars(controller.getConfig()!)
			}
		} catch (e) {
			console.warn("could not connect Google account", e)
			await Dialog.message("googleCalendarSyncConnectFailed_msg", e instanceof Error ? e.message : undefined)
		}
		m.redraw()
	}

	private async disconnect(): Promise<void> {
		if (!(await Dialog.confirm("googleCalendarSyncDisconnectConfirm_msg"))) return
		await this.runWithProgress(this.controller!.disconnect(true))
		this.googleCalendars = []
	}

	private async runWithProgress(action: Promise<unknown>): Promise<void> {
		try {
			await showProgressDialog("pleaseWait_msg", action)
		} catch (e) {
			console.warn("Google Calendar sync action failed", e)
			// the error is recorded by the desktop part and shown in the status
			await this.controller?.reloadConfig()
		}
		m.redraw()
	}
}
