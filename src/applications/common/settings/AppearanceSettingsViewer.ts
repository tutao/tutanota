import m, { Children } from "mithril"
import { TimeFormat } from "@tutao/app-env"
import { downcast, noOp, ofClass, promiseMap } from "@tutao/utils"
import type { UpdatableSettingsViewer } from "./Interfaces.js"
import { locator } from "../api/main/CommonLocator"
import * as restError from "@tutao/rest-client/error"
import { LanguageDropdown } from "../gui/LanguageDropdown"
import { DropDownSelector, DropDownSelectorAttrs } from "../../../ui/base/DropDownSelector"
import { theme, themeOptions, ThemeId, ThemePreference } from "../../../ui/theme"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { getHourCycle } from "../../../entities/tutanota/Utils"
import { UserSettingsGroupRootTypeRef } from "@tutao/entities/tutanota"
import { deviceConfig } from "../misc/DeviceConfig"
import { idToElementId } from "@tutao/meta"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"
import { availableIANATimeZones } from "../calendar/TimeZoneData"
import { DateTime } from "luxon"
import { getTimeZoneGmtOffset, getTimeZoneName, getTimeZoneOffsetLongName } from "../../calendar-app/calendar/gui/DateTimeTextFormatterUtils"

function getSupportedTimeZone(timeZone: string | null | undefined): string | null {
	if (timeZone == null) return null
	try {
		return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone
	} catch {
		return null
	}
}

function createTimeZoneOffsetLine(dateTime: DateTime, timeZone: string): string {
	return `${getTimeZoneOffsetLongName(dateTime, timeZone)} (${getTimeZoneGmtOffset(dateTime, timeZone)})`
}

export class AppearanceSettingsViewer implements UpdatableSettingsViewer {
	private _customThemes: Array<ThemeId> | null = null

	oncreate() {
		locator.themeController.getCustomThemes().then((themes) => {
			this._customThemes = themes
			m.redraw()
		})
	}

	view(): Children {
		const userSettingsGroupRoot = locator.logins.getUserController().userSettingsGroupRoot
		const hourFormatDropDownAttrs: DropDownSelectorAttrs<TimeFormat> = {
			label: "timeFormat_label",
			items: [
				{
					name: lang.get("timeFormatTwentyFourHour_label"),
					value: TimeFormat.TWENTY_FOUR_HOURS,
				},
				{
					name: lang.get("timeFormatTwelveHour_label"),
					value: TimeFormat.TWELVE_HOURS,
				},
			],
			selectedValue: downcast(userSettingsGroupRoot.timeFormat),
			selectionChangedHandler: (value) => {
				userSettingsGroupRoot.timeFormat = value
				locator.entityClient.update(userSettingsGroupRoot).catch(ofClass(restError.LockedError, noOp))
			},
		}

		return m(".fill-absolute.scroll.plr-24.pb-48", [
			m("#devicesettings.h4.mt-32", lang.get("settingsForDevice_label")),
			m("#language", m(LanguageDropdown, { variant: "TextField", deviceConfig })),
			this._renderThemeSelector(),
			m("#mailtimezone", this._renderMailTimeZoneSelector()),
			m("hr.border-radius.mt-32", {
				style: {
					border: "none",
					borderTop: `1px solid ${theme.outline_variant}`,
					margin: "0",
				},
			}),
			m("#usersettings.h4.mt-32", lang.get("userSettings_label")),
			m("#hourformat", m(DropDownSelector, hourFormatDropDownAttrs)),
		])
	}

	private _renderMailTimeZoneSelector(): Children {
		const now = DateTime.now()
		const selectedMailTimeZone = getSupportedTimeZone(deviceConfig.getMailTimeZone())
		const systemTimeZone = getSupportedTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC"

		const mailTimeZoneDropDownAttrs: DropDownSelectorAttrs<string | null> = {
			label: "mailTimeZone_label",
			items: [
				{
					name: `${lang.get("mailTimeZoneSystemDefault_label")} — ${createTimeZoneOffsetLine(now, systemTimeZone)}`,
					value: null,
				},
				...availableIANATimeZones.map((timeZone) => ({
					name: `${getTimeZoneName(timeZone)} — ${createTimeZoneOffsetLine(now, timeZone)}`,
					value: timeZone,
				})),
			],
			selectedValue: selectedMailTimeZone,
			selectedValueDisplay: selectedMailTimeZone == null ? lang.get("mailTimeZoneSystemDefault_label") : getTimeZoneName(selectedMailTimeZone),
			selectionChangedHandler: (value) => {
				deviceConfig.setMailTimeZone(value == null ? null : getSupportedTimeZone(value))
				m.redraw()
			},
			dropdownWidth: 420,
		}

		return m(DropDownSelector, mailTimeZoneDropDownAttrs)
	}

	_renderThemeSelector(): Children {
		if (!locator.themeController.shouldAllowChangingTheme() || this._customThemes == null) {
			return null
		}

		const customOptions = this._customThemes.map((themeId) => {
			return {
				name: themeId,
				value: themeId,
			}
		})

		const themeDropDownAttrs: DropDownSelectorAttrs<ThemePreference> = {
			label: "switchColorTheme_action",
			items: [
				...themeOptions(ClientDetectorSingleton.clientDetector.isCalendarApp()).map(({ name, value }) => ({
					name: lang.get(name),
					value: value,
				})),
				...customOptions,
			],
			selectedValue: locator.themeController.themePreference,
			selectionChangedHandler: (value) => locator.themeController.setThemePreference(value),
			dropdownWidth: 300,
		}
		return m("#colortheme", m(DropDownSelector, themeDropDownAttrs))
	}

	onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>): Promise<void> {
		return promiseMap(updates, (update) => {
			if (isUpdateForTypeRef(UserSettingsGroupRootTypeRef, update)) {
				return locator.entityClient.load(UserSettingsGroupRootTypeRef, idToElementId(update.instanceId)).then((settings) => {
					lang.updateFormats({
						hourCycle: getHourCycle(settings),
					})
					m.redraw()
				})
			}
			return Promise.resolve()
		}).then(noOp)
	}
}
