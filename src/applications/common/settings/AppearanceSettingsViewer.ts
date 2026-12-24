import m, { Children } from "mithril"
import { DateTime } from "luxon"
import { TimeFormat } from "@tutao/app-env"
import { downcast, noOp, ofClass, promiseMap } from "@tutao/utils"
import type { UpdatableSettingsViewer } from "./Interfaces.js"
import { locator } from "../api/main/CommonLocator"
import * as restError from "@tutao/rest-client/error"
import { LanguageDropdown } from "../gui/LanguageDropdown"
import { DropDownSelector, DropDownSelectorAttrs } from "../../../ui/base/DropDownSelector"
import { DropDownSelectorNew, DropDownSelectorNewAttrs } from "../../../ui/base/DropDownSelectorNew"
import { Icons } from "../../../ui/base/icons/Icons"
import { ThemeId, themeOptions, ThemePreference } from "../../../ui/theme"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { getHourCycle } from "../../../entities/tutanota/Utils"
import { UserSettingsGroupRootTypeRef } from "@tutao/entities/tutanota"
import { deviceConfig } from "../misc/DeviceConfig"
import { idToElementId } from "@tutao/meta"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"
import { allIANATimeZones } from "../calendar/TimeZoneIdentifierData"
import { timeZoneCountryAliases } from "../calendar/TimeZoneCountryData"

function getSupportedTimeZone(timeZone: string | null | undefined): string | null {
	if (timeZone == null) return null
	try {
		const canonicalTimeZone = new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone
		return DateTime.now().setZone(canonicalTimeZone).isValid ? canonicalTimeZone : null
	} catch {
		return null
	}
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

		const now = DateTime.now()
		const selectedMailTimeZone = getSupportedTimeZone(deviceConfig.getMailTimeZone())
		const systemTimeZone = getSupportedTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? DateTime.local().zoneName ?? "UTC"
		const matchingTimeZones = [
			...new Set(
				allIANATimeZones
					.map(getSupportedTimeZone)
					.filter((timeZone): timeZone is string => timeZone != null && timeZone !== "UTC" && timeZone !== systemTimeZone),
			),
		].sort()
		if (systemTimeZone !== "UTC") matchingTimeZones.unshift(systemTimeZone)
		if (selectedMailTimeZone && selectedMailTimeZone !== "UTC" && !matchingTimeZones.includes(selectedMailTimeZone)) {
			matchingTimeZones.unshift(selectedMailTimeZone)
		}
		const mailTimeZoneDropDownAttrs: DropDownSelectorNewAttrs<string | null> = {
			items: [
				{ name: lang.get("mailTimeZoneSystemDefault_label"), value: null },
				{
					name: "UTC",
					value: "UTC",
					icon: Icons.GlobeOutline,
					secondaryTextLine: "Coordinated Universal Time (UTC+00:00)",
				},
				...matchingTimeZones.map((timeZone) => {
					const dateTimeInZone = now.setZone(timeZone)
					const offsetName = dateTimeInZone.offsetNameLong ?? "Time zone"
					const offsetAbbreviation = dateTimeInZone.offsetNameShort ?? ""
					const offset = dateTimeInZone.toFormat("ZZ")
					const [offsetHours, offsetMinutes] = offset.slice(1).split(":")
					const offsetSign = offset.startsWith("-") ? "-" : "+"
					const normalizedHours = String(Number(offsetHours))
					const offsetSearchTerms = [
						"UTC" + offset,
						"GMT" + offset,
						"UTC" + offsetSign + normalizedHours,
						"GMT" + offsetSign + normalizedHours,
						"UTC" + offsetSign + offsetHours,
						"GMT" + offsetSign + offsetHours,
						"UTC" + offsetSign + normalizedHours + ":" + offsetMinutes,
						"GMT" + offsetSign + normalizedHours + ":" + offsetMinutes,
					]
					const aliases = timeZoneCountryAliases[timeZone] ?? ""
					return {
						name: timeZone.replaceAll("_", " "),
						value: timeZone,
						icon: Icons.GlobeOutline,
						secondaryTextLine: `${offsetName} (UTC${offset})`,
						searchableText: offsetName + " " + offsetAbbreviation + " " + offsetSearchTerms.join(" ") + " " + aliases,
					}
				}),
			],
			selectedValue: selectedMailTimeZone,
			selectedValueDisplay: selectedMailTimeZone == null ? lang.get("mailTimeZoneSystemDefault_label") : selectedMailTimeZone.replaceAll("_", " "),
			selectionChangedHandler: (value) => {
				deviceConfig.setMailTimeZone(value == null ? null : getSupportedTimeZone(value))
			},
			dropdownWidth: 420,
			doShowBorder: true,
			style: { background: "transparent" },
		}

		return m(".fill-absolute.scroll.plr-24.pb-48", [
			m("#devicesettings.h4.mt-32", lang.get("settingsForDevice_label")),
			m("#language", m(LanguageDropdown, { variant: "TextField", deviceConfig })),
			this._renderThemeSelector(),
			m("#usersettings.h4.mt-32", lang.get("userSettings_label")),
			m("#hourformat", m(DropDownSelector, hourFormatDropDownAttrs)),
			m("#mailtimezone", [
				m(".small.i.mt-16", lang.get("mailTimeZone_label")),
				m(DropDownSelectorNew, { ...mailTimeZoneDropDownAttrs, class: "mt-4" }),
				m(".small.mt-8", lang.get("mailTimeZoneDescription_msg")),
			]),
		])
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
