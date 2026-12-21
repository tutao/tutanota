import m, { Children } from "mithril"
import { WizardPageAttrs, WizardPageN } from "../../../../../ui/base/WizardDialog.js"
import { lang, TranslationKey } from "../../../../../ui/utils/LanguageViewModel.js"
import { RadioSelector, RadioSelectorAttrs } from "../../../../../ui/base/RadioSelector.js"
import { themeOptions, ThemePreference } from "../../../../../ui/theme.js"
import { SetupPageLayout } from "./SetupPageLayout.js"
import { locator } from "../../../api/main/CommonLocator.js"
import { type RadioSelectorOption } from "../../../../../ui/base/RadioSelectorItem"
import { ClientDetectorSingleton } from "../../../../../platform-kit/app-env/boot/ClientDetector"

export class SetupThemePage implements WizardPageN<SetupThemePageAttrs> {
	// The whitelabel themes formatted as `RadioSelectorOption`s.
	private customThemes: Array<RadioSelectorOption<string>> | null = null

	oninit() {
		// Get the whitelabel themes from the theme controller and map them to `RadioSelector` options.
		locator.themeController.getCustomThemes().then((customThemes) => {
			this.customThemes = customThemes.map((themeId) => {
				return { name: lang.makeTranslation(themeId, themeId), value: themeId }
			})
			m.redraw()
		})
	}

	view(): Children {
		return m(
			SetupPageLayout,
			{
				image: "images/dynamic-color-svg/appearance.svg",
			},
			m("p.full-width", lang.get("theme_title")),
			// We need to await the promise from `themeController.getCustomThemes()`, so we delay rendering the `RadioSelector` until it does.

			m(
				".mb-16",
				this.customThemes == null
					? null
					: m(RadioSelector, {
							groupName: "theme_label",
							options: [...themeOptions(ClientDetectorSingleton.clientDetector.isCalendarApp()), ...this.customThemes],
							selectedOption: locator.themeController.themePreference,
							onOptionSelected: (option) => {
								locator.themeController.setThemePreference(option, true)
							},
						} satisfies RadioSelectorAttrs<ThemePreference>),
			),
		)
	}
}

export class SetupThemePageAttrs implements WizardPageAttrs<null> {
	hidePagingButtonForPage = false
	data: null = null

	headerTitle(): TranslationKey {
		return "appearanceSettings_label"
	}

	nextAction(showDialogs: boolean): Promise<boolean> {
		// next action not available for this page
		return Promise.resolve(true)
	}

	isSkipAvailable(): boolean {
		return false
	}

	isEnabled(): boolean {
		return true
	}
}
