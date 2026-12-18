import m, { Children, Vnode } from "mithril"
import { EnvProvider } from "@tutao/app-env"
import { GoogleCalendarListEntry } from "@tutao/native-bridge/generatedIpc/types"
import type { GoogleCalendarSyncMapping } from "../../../common/api/common/googleCalendarSync/GoogleCalendarSyncTypes"
import type { CalendarInfo } from "../../../calendar-app/calendar/model/CalendarModel"
import { createWizardDialog, emitWizardEvent, WizardEventType, WizardPageAttrs, WizardPageN, wizardPageWrapper } from "../../../../ui/base/WizardDialog"
import { DialogType } from "../../../../ui/base/Dialog"
import { WindowFacadeSingleton } from "../../../common/misc/WindowFacade"
import { lang, MaybeTranslation, TranslationKey } from "../../../../ui/utils/LanguageViewModel"
import { TitledCard } from "../../../../ui/TitledCard"
import { Icons } from "../../../../ui/base/icons/Icons"
import { theme } from "../../../../ui/theme"
import { px, size } from "../../../../ui/size"
import { IconButton } from "../../../../ui/base/IconButton"
import { TextField } from "../../../../ui/base/TextField"
import { Icon, IconSize } from "../../../../ui/base/Icon"
import { DropDownSelectorNew, DropDownSelectorNewAttrs } from "../../../../ui/base/DropDownSelectorNew"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { Card } from "../../../../ui/base/Card"
import { Checkbox } from "../../../../ui/base/Checkbox"
import { MessageBanner } from "../../../../ui/base/MessageBanner"

EnvProvider.assertMainOrNode()

type MappingRow = {
	readonly tutaCalendar: CalendarInfo
	googleCalendarId: string | null
	enabled: boolean
	includeAllDayEvents: boolean
	includePendingInvitations: boolean
}

type GoogleCalendarMappingWizardData = {
	readonly rows: MappingRow[]
	readonly googleCalendars: ReadonlyArray<GoogleCalendarListEntry>
	/** set when the user finishes the wizard, closing it in any other way discards the changes */
	confirmed: boolean
}

const DEFAULT_INCLUDE_ALL_DAY_EVENTS = false
const DEFAULT_INCLUDE_PENDING_INVITATIONS = true

/**
 * Shows a wizard to map Tuta calendars to Google calendars and choose the busy time options per calendar.
 *
 * @param enableCalendarId a Tuta calendar to enable right away, e.g. when the user selected an unmapped calendar
 * @return the new mappings or null if the wizard was cancelled
 */
export function showGoogleCalendarMappingWizard(
	tutaCalendars: ReadonlyArray<CalendarInfo>,
	googleCalendars: ReadonlyArray<GoogleCalendarListEntry>,
	mappings: ReadonlyArray<GoogleCalendarSyncMapping>,
	enableCalendarId: Id | null = null,
): Promise<GoogleCalendarSyncMapping[] | null> {
	const primaryCalendarId = googleCalendars.find((calendar) => calendar.primary)?.id ?? null
	const rows: MappingRow[] = tutaCalendars.map((tutaCalendar) => {
		const mapping = mappings.find((m) => m.tutaCalendarId === tutaCalendar.id)
		const enabled = mapping?.enabled === true || tutaCalendar.id === enableCalendarId
		return {
			tutaCalendar,
			googleCalendarId: mapping?.googleCalendarId ?? (enabled ? primaryCalendarId : null),
			enabled,
			includeAllDayEvents: mapping?.includeAllDayEvents ?? DEFAULT_INCLUDE_ALL_DAY_EVENTS,
			includePendingInvitations: mapping?.includePendingInvitations ?? DEFAULT_INCLUDE_PENDING_INVITATIONS,
		}
	})
	const data: GoogleCalendarMappingWizardData = { rows, googleCalendars, confirmed: false }

	return new Promise((resolve) => {
		const wizard = createWizardDialog({
			data,
			pages: [
				wizardPageWrapper(GoogleCalendarMappingPage, new GoogleCalendarWizardPageAttrs(data, "googleCalendarSyncMappingStep_title")),
				wizardPageWrapper(GoogleCalendarBusyOptionsPage, new GoogleCalendarWizardPageAttrs(data, "googleCalendarSyncOptionsStep_title", true)),
			],
			closeAction: async () => {
				if (!data.confirmed) {
					resolve(null)
					return
				}
				const mappedIds = new Set(rows.map((row) => row.tutaCalendar.id))
				resolve([
					...rows.map((row) => ({
						tutaCalendarId: row.tutaCalendar.id,
						googleCalendarId: row.googleCalendarId,
						enabled: row.enabled && row.googleCalendarId != null,
						includeAllDayEvents: row.includeAllDayEvents,
						includePendingInvitations: row.includePendingInvitations,
					})),
					// keep mappings of calendars that are currently not available, e.g. not loaded
					...mappings.filter((mapping) => !mappedIds.has(mapping.tutaCalendarId)),
				])
			},
			dialogType: DialogType.SetupWizard,
			windowFacade: WindowFacadeSingleton.windowFacade,
		})
		wizard.dialog.show()
	})
}

class GoogleCalendarWizardPageAttrs implements WizardPageAttrs<GoogleCalendarMappingWizardData> {
	constructor(
		readonly data: GoogleCalendarMappingWizardData,
		readonly stepTitle: TranslationKey,
		private readonly isLastPage: boolean = false,
	) {}

	headerTitle(): MaybeTranslation {
		return "googleCalendarSync_label"
	}

	async nextAction(_: boolean): Promise<boolean> {
		if (this.isLastPage) this.data.confirmed = true
		return true
	}

	isSkipAvailable(): boolean {
		return false
	}

	isEnabled(): boolean {
		return true
	}
}

function isMappingComplete(data: GoogleCalendarMappingWizardData): boolean {
	return data.rows.every((row) => !row.enabled || row.googleCalendarId != null)
}

function getGoogleCalendarName(data: GoogleCalendarMappingWizardData, googleCalendarId: string | null): string | null {
	return data.googleCalendars.find((calendar) => calendar.id === googleCalendarId)?.summary ?? null
}

function renderInfoCard(subTitle: string): Children {
	return m(
		".mt-16",
		m(TitledCard, {
			icon: Icons.CalendarFilled,
			iconOptions: { color: theme.on_surface_variant },
			title: "",
			subTitle,
			contentStyle: { borderRadius: px(size.radius_16) },
		}),
	)
}

function renderNextButton(label: TranslationKey, disabled: boolean): Children {
	return m(
		".flex-center.full-width.justify-end.pt-32.mb-32",
		m(
			"",
			{ style: { width: "260px" } },
			m(PrimaryButton, {
				label,
				class: "wizard-next-button",
				disabled,
				onclick: (_, dom) => emitWizardEvent(dom, WizardEventType.SHOW_NEXT_PAGE),
			}),
		),
	)
}

/** Step 1: which Tuta calendars are synced and to which Google calendar. Laid out like the folder mapping of the migration. */
class GoogleCalendarMappingPage implements WizardPageN<GoogleCalendarMappingWizardData> {
	view(vnode: Vnode<WizardPageAttrs<GoogleCalendarMappingWizardData>>): Children {
		const data = vnode.attrs.data
		return m(".mt-24", [
			renderInfoCard(lang.getTranslationText("googleCalendarSyncMapping_msg")),
			m(
				".mt-16",
				data.rows.map((row) => this.renderRow(data, row)),
			),
			renderNextButton("continue_action", !isMappingComplete(data)),
		])
	}

	private renderRow(data: GoogleCalendarMappingWizardData, row: MappingRow): Children {
		const googleCalendarName = getGoogleCalendarName(data, row.googleCalendarId)
		const isMissingTarget = row.enabled && row.googleCalendarId == null
		return m(".flex.gap-8.items-center.mt-8", [
			m(IconButton, {
				icon: row.enabled ? Icons.CheckboxChecked : Icons.CheckboxEmpty,
				label: row.enabled ? "googleCalendarSyncDisable_action" : "googleCalendarSyncEnable_action",
				click: () => {
					row.enabled = !row.enabled
					if (row.enabled && row.googleCalendarId == null) {
						row.googleCalendarId = data.googleCalendars.find((calendar) => calendar.primary)?.id ?? null
					}
				},
			}),
			m(TextField, {
				class: "m-0 flex-grow",
				value: row.tutaCalendar.name,
				isReadOnly: true,
				leadingIcon: { icon: Icons.CalendarFilled, color: row.tutaCalendar.color ? `#${row.tutaCalendar.color}` : theme.on_surface_variant },
			}),
			m(Icon, {
				icon: Icons.SimpleArrowRight,
				size: IconSize.PX24,
				class: "pr-4 flex items-center",
				style: { fill: theme.on_surface },
			}),
			m(DropDownSelectorNew, {
				class: "flex-grow",
				selectedValue: row.googleCalendarId,
				selectedValueDisplay: row.enabled
					? (googleCalendarName ?? lang.getTranslationText("googleCalendarSyncChooseCalendar_msg"))
					: lang.getTranslationText("googleCalendarSyncNotSynced_msg"),
				items: data.googleCalendars.map((calendar) => ({
					name: calendar.summary,
					secondaryTextLine: calendar.primary ? lang.getTranslationText("googleCalendarSyncPrimary_label") : undefined,
					value: calendar.id,
				})),
				style: isMissingTarget ? { background: theme.warning_container, color: theme.on_warning_container } : {},
				icon: { icon: Icons.CalendarFilled, color: theme.on_surface_variant },
				selectionChangedHandler: (googleCalendarId: string) => (row.googleCalendarId = googleCalendarId),
				disabled: !row.enabled,
			} satisfies DropDownSelectorNewAttrs<string>),
		])
	}
}

/** Step 2: which events count as busy, per synced calendar. */
class GoogleCalendarBusyOptionsPage implements WizardPageN<GoogleCalendarMappingWizardData> {
	view(vnode: Vnode<WizardPageAttrs<GoogleCalendarMappingWizardData>>): Children {
		const data = vnode.attrs.data
		const enabledRows = data.rows.filter((row) => row.enabled && row.googleCalendarId != null)
		return m(".mt-24", [
			renderInfoCard(lang.getTranslationText("googleCalendarSyncOptionsInfo_msg")),
			enabledRows.length === 0
				? m(".mt-16", m(MessageBanner, { translation: lang.getTranslation("googleCalendarSyncNoCalendarSelected_msg"), type: "base" }))
				: enabledRows.map((row) => this.renderOptions(data, row)),
			renderNextButton("save_action", false),
		])
	}

	private renderOptions(data: GoogleCalendarMappingWizardData, row: MappingRow): Children {
		return m(
			".mt-16",
			m(Card, { style: { padding: px(size.spacing_16) } }, [
				m(".flex.items-center.gap-8", [
					m(".b.text-ellipsis", row.tutaCalendar.name),
					m(Icon, { icon: Icons.SimpleArrowRight, size: IconSize.PX20, style: { fill: theme.on_surface_variant } }),
					m(".text-ellipsis.smaller", { style: { color: theme.on_surface_variant } }, getGoogleCalendarName(data, row.googleCalendarId) ?? ""),
				]),
				m(
					".mt-8",
					m(Checkbox, {
						label: () => lang.getTranslationText("googleCalendarSyncIncludeAllDay_label"),
						checked: row.includeAllDayEvents,
						onChecked: (checked: boolean) => (row.includeAllDayEvents = checked),
					}),
				),
				m(
					".mt-8",
					m(Checkbox, {
						label: () => lang.getTranslationText("googleCalendarSyncIncludePending_label"),
						checked: row.includePendingInvitations,
						onChecked: (checked: boolean) => (row.includePendingInvitations = checked),
					}),
				),
			]),
		)
	}
}
