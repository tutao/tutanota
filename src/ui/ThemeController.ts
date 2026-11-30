import stream from "mithril/stream"
import Stream from "mithril/stream"
import { AppType, EnvProvider } from "@tutao/app-env"
import { downcast, findAndRemove, LazyLoaded, mapAndFilterNull, typedValues } from "../platform-kit/utils"
import m from "mithril"
import { BaseThemeId, BaseThemeProvider, Theme, ThemeId, ThemePreference } from "./theme"
import { generateThemes } from "./builtinThemes"
import { getWhitelabelCustomizations } from "./utils/WhitelabelUtils"
import { getCalendarLogoSvg, getMailLogoSvg } from "./base/Logo"
import type { WhitelabelThemeGenerator } from "./WhitelabelThemeGenerator"
import { ThemeCustomizations, UnknownThemeCustomizations, WHITELABEL_CUSTOMIZATION_VERSION } from "./WhitelabelCustomizations"
import { HtmlSanitizerInterface } from "./utils/HtmlSanitizerInterface"
import { type ThemeFacade } from "../app-kit/native-bridge/common/generatedipc/types/ThemeFacade"
import { Singletons } from "../platform-kit/singletons/singleton"
import { ClientDetector } from "../platform-kit/app-env/boot/ClientDetector"

EnvProvider.assertMainOrNodeBoot()

export interface ThemeConfigurator {
	getTheme(): ThemePreference
	setTheme(theme: ThemePreference): void
}
export const defaultThemeId = "light" satisfies ThemeId

export class ThemeController implements BaseThemeProvider {
	private readonly theme: Theme
	_themeId: ThemeId
	private _themePreference: ThemePreference
	// Subscribe to this to get theme change events. Cannot be used to update the theme
	readonly observableThemeId: Stream<ThemeId>
	readonly initialized: Promise<any>

	constructor(
		themeSingleton: object,
		private readonly themeFacade: ThemeFacade,
		private readonly htmlSanitizer: () => Promise<HtmlSanitizerInterface>,
		private readonly app: AppType,
		private readonly whitelabelThemeGenerator: WhitelabelThemeGenerator,
		private readonly clientDetector: ClientDetector,
	) {
		// this will be overwritten quickly
		this._themeId = defaultThemeId
		this._themePreference = "auto:light|dark"
		this.theme = Object.assign(themeSingleton, this.getDefaultTheme())
		this.observableThemeId = stream(this.themeId)
		// We run them in parallel to initialize as soon as possible
		this.initialized = Promise.all([this._initializeTheme(), this.updateSavedBuiltinThemes()])
	}

	async _initializeTheme() {
		// If being accessed from a custom domain, the definition of whitelabelCustomizations is added to index.js serverside upon request
		// see RootHandler::applyWhitelabelFileModifications.
		const whitelabelCustomizations = getWhitelabelCustomizations(window)

		if (whitelabelCustomizations && whitelabelCustomizations.theme) {
			// no need to persist anything if we are on whitelabel domain
			const parsedTheme = whitelabelCustomizations.theme
			// in case parsedTheme is old, we generate new theme from old one
			const material3Customizations = await this.getMaterial3Customizations(parsedTheme)

			const assembledTheme = await this.applyCustomizations(material3Customizations, false)
			this._themePreference = assembledTheme.themeId
		} else {
			// It is theme info passed from native to be applied as early as possible.
			// Important! Do not blindly apply location.search, someone could try to do prototype pollution.
			// We check environment and also filter out __proto__
			// mithril's parseQueryString does not follow standard exactly so we try to use the same thing we use on the native side
			const themeJson = window.location.href ? new URL(window.location.href).searchParams.get("theme") : null

			if ((Singletons.envProvider.isApp() || Singletons.envProvider.isDesktop()) && themeJson) {
				const parsedTheme: ThemeCustomizations = this.parseCustomizations(themeJson)

				// We also don't need to save anything in this case
				await this.applyCustomizations(parsedTheme, false)
			}

			// If it's a first start we might get a fallback theme from native. We can apply it for a short time but we should switch to the full, resolved
			// theme after that.
			await this.setThemePreference((await this.themeFacade.getThemePreference()) ?? this._themePreference)
		}
	}

	/**
	 * Color token mapper from the new to the old.
	 * This mapper could be removed after all users who have whitelabel color customization have migrated to the new color tokens.
	 */
	public static mapNewToOldColorTokens(customizations: Partial<ThemeCustomizations>): Record<string, string | number> {
		let mappedCustomizations: Record<string, string | number> = {}

		const colorTokenMap = newToOldColorTokenMap(customizations.base === "light")
		for (const [newToken, hex] of Object.entries(customizations)) {
			if (!newToken || !hex) continue
			const mappedOldTokens = colorTokenMap[newToken as keyof Theme]
			if (mappedOldTokens) {
				for (const oldToken of mappedOldTokens) {
					mappedCustomizations[oldToken] = hex
				}
			}

			// prevent old tokens from being overwritten in the case where customizations include both new and old tokens
			if (mappedCustomizations[newToken] == null) {
				mappedCustomizations[newToken] = hex
			}
		}

		return mappedCustomizations
	}

	/**
	 * Determines if the current theme is a light theme.
	 *
	 * @param {Theme} [theme=locator.themeController.getCurrentTheme()] - The theme to check.
	 * If not provided, the current theme from the `ThemeController` is used.
	 * @returns `true` if the theme is a light theme, otherwise `false`.
	 */
	public isLightTheme = (theme: Theme = this.getCurrentTheme()) => {
		const lightThemes: Array<ThemeId> = ["light", "light_secondary"]
		return lightThemes.includes(theme.themeId)
	}

	private parseCustomizations(stringTheme: string): ThemeCustomizations {
		// Filter out __proto__ to avoid prototype pollution. We use Object.assign() which is not susceptible to it but it doesn't hurt.
		return JSON.parse(stringTheme, (k, v) => (k === "__proto__" ? undefined : v))
	}

	private async updateSavedBuiltinThemes() {
		// In case we change built-in themes we want to save new copy on the device.
		await this.addOrOverwriteSavedThemes(typedValues(generateThemes(this.clientDetector)))

		// Remove blue theme because we don't have it anymore
		const oldThemes = (await this.themeFacade.getThemes()) as Array<Theme>
		findAndRemove(oldThemes, (t) => t.themeId === "blue")
		await this.themeFacade.setThemes(oldThemes)

		// Check if the blue theme was selected and fallback for auto
		const themePreference = await this.themeFacade.getThemePreference()
		if (!themePreference || themePreference !== "blue") return
		await this.setThemePreference("auto:light|dark", true)
	}

	async reloadTheme() {
		const themePreference = await this.themeFacade.getThemePreference()
		if (!themePreference) return
		await this.setThemePreference(themePreference, false)
	}

	get themeId(): ThemeId {
		return this._themeId
	}

	get themePreference(): ThemePreference {
		return this._themePreference
	}

	private async getTheme(themeId: ThemeId): Promise<Theme> {
		if (generateThemes(this.clientDetector)[themeId]) {
			// Make a defensive copy so that original theme definition is not modified.
			return Object.assign({}, generateThemes(this.clientDetector)[themeId])
		} else {
			const loadedThemes = (await this.themeFacade.getThemes()) as ReadonlyArray<Theme>
			const customTheme = loadedThemes.find((t) => t.themeId === themeId)

			if (customTheme) {
				await this.sanitizeTheme(customTheme)
				return customTheme
			} else {
				return this.getDefaultTheme()
			}
		}
	}

	getCurrentTheme(): Theme {
		return Object.assign({}, this.theme)
	}

	/**
	 * Set the theme, if permanent is true then the locally saved theme will be updated
	 */
	async setThemePreference(newThemePreference: ThemePreference, permanent: boolean = true) {
		const themeId = await this.resolveThemePreference(newThemePreference)
		const newTheme = await this.getTheme(themeId)

		this.applyTrustedTheme(newTheme, themeId)
		this._themePreference = newThemePreference

		if (permanent) {
			await this.themeFacade.setThemePreference(newThemePreference)
		}
	}

	private async resolveThemePreference(newThemePreference: ThemePreference): Promise<ThemeId> {
		if (newThemePreference === "auto:light|dark") {
			if (Singletons.envProvider.isNextCloudPlugin()) {
				const nextcloudTheme = document.body.dataset.themes
				if (nextcloudTheme?.includes("default")) {
					return (await this.themeFacade.prefersDark()) ? "dark" : "light"
				} else if (nextcloudTheme?.includes("dark")) {
					return "dark"
				} else {
					return "light"
				}
			}

			return (await this.themeFacade.prefersDark()) ? "dark" : "light"
		} else {
			return newThemePreference
		}
	}

	private applyTrustedTheme(newTheme: Theme, newThemeId: ThemeId) {
		// Theme object is effectively a singleton and is imported everywhere. It must be updated in place.
		// see theme.js

		// Clear all the keys first.
		for (const key of Object.keys(this.theme)) {
			delete downcast(this.theme)[key]
		}
		// Write new keys on it later. First default theme as base (so that optional values are correctly filled in) and then the new theme.
		Object.assign(this.theme, this.getDefaultTheme(), newTheme)
		this._themeId = newThemeId
		this.observableThemeId(newThemeId)
		m.redraw()
	}

	/**
	 * Apply the custom theme, if permanent === true, then the new theme will be saved
	 */
	async applyCustomizations(customizations: ThemeCustomizations, permanent: boolean = true): Promise<Theme> {
		const updatedTheme = this.assembleTheme(customizations)

		// Set no logo until we sanitize it.
		const filledWithoutLogo = Object.assign({}, updatedTheme, {
			logo: "",
		})

		this.applyTrustedTheme(filledWithoutLogo, filledWithoutLogo.themeId)

		await this.sanitizeTheme(updatedTheme)

		// Now apply with the logo
		this.applyTrustedTheme(updatedTheme, filledWithoutLogo.themeId)

		if (permanent) {
			this._themePreference = updatedTheme.themeId
			await this.addOrOverwriteSavedThemes([updatedTheme])
			await this.themeFacade.setThemePreference(updatedTheme.themeId)
		}

		return updatedTheme
	}

	async resetTheme(theme: Theme) {
		this.applyTrustedTheme(theme, theme.themeId)
	}

	async storeCustomThemeForCustomizations(customizations: ThemeCustomizations) {
		const newTheme = this.assembleTheme(customizations)
		await this.addOrOverwriteSavedThemes([newTheme])
	}

	private async sanitizeTheme(theme: Theme) {
		if (theme.logo) {
			const logo = theme.logo
			const htmlSanitizer = await this.htmlSanitizer()
			theme.logo = htmlSanitizer.sanitizeHTML(logo).html
		}
	}

	/**
	 * Save theme to the storage.
	 */
	private async addOrOverwriteSavedThemes(newThemes: Theme[]) {
		const themes = (await this.themeFacade.getThemes()) as Theme[]
		const defaultTheme = generateThemes(this.clientDetector)[defaultThemeId] ?? {}

		for (let newTheme of newThemes) {
			// Use default values for missing fields
			newTheme = { ...defaultTheme, ...newTheme }
			await this.sanitizeTheme(newTheme)
			// Overwrite existing theme with the same themeId, or add to list
			const i = themes.findIndex((theme) => newTheme.themeId === theme.themeId)
			if (i >= 0) themes[i] = newTheme
			else themes.push(newTheme)
		}

		await this.themeFacade.setThemes(themes)
	}

	getDefaultTheme(): Theme {
		return Object.assign({}, generateThemes(this.clientDetector)[defaultThemeId])
	}

	getBaseTheme(baseId: BaseThemeId): Theme {
		// Make a defensive copy so that original theme definition is not modified.
		return Object.assign({}, generateThemes(this.clientDetector)[baseId])
	}

	shouldAllowChangingTheme(): boolean {
		return window.whitelabelCustomizations == null && !Singletons.envProvider.isNextCloudPlugin()
	}

	/**
	 * Assembles a new theme object from customizations.
	 */
	private assembleTheme(customizations: ThemeCustomizations): Theme {
		if (!customizations.base) {
			return Object.assign({}, customizations as Theme)
		} else if (customizations.base && customizations.logo) {
			return Object.assign({}, this.getBaseTheme(customizations.base), customizations)
		} else {
			const themeWithoutLogo = Object.assign({}, this.getBaseTheme(customizations.base), customizations)
			// This is a whitelabel theme where logo has not been overwritten.
			// Generate a logo with muted colors. We do not want to color our logo in
			// some random color.
			const logoDefaultGrey = "#c5c7c7"
			const grayedLogo = this.app === AppType.Calendar ? getCalendarLogoSvg(logoDefaultGrey) : getMailLogoSvg(logoDefaultGrey)
			return { ...themeWithoutLogo, ...{ logo: grayedLogo } }
		}
	}

	async getCustomThemes(): Promise<Array<ThemeId>> {
		return mapAndFilterNull(await this.themeFacade.getThemes(), (theme) => {
			return !(theme.themeId in generateThemes(this.clientDetector)) ? theme.themeId : null
		})
	}

	/**
	 * Get new Material3 theme customizations from old customizations
	 * Could be removed after:
	 * 	- all users who have whitelabel color customization have migrated to the new color tokens.
	 * 	- the client affected by issue#9790 is outdated, and the `version` field is migrated on all affected themes.
	 */
	async getMaterial3Customizations(unknownCustomizations: UnknownThemeCustomizations): Promise<ThemeCustomizations> {
		// the customizations' version was first introduced as number in 5592c691.
		// this number-to-string conversation is band-aid solution to issue#9790 that can be removed once the affected
		// client (310.251002.0) is no longer supported.
		if (typeof unknownCustomizations.version === "number") {
			unknownCustomizations["version"] = unknownCustomizations["version"].toString()
		}

		// version is only null in old customizations
		// for old whitelabel themes, content_accent is only null when there are no color customizations
		if (unknownCustomizations.version != null || unknownCustomizations.content_accent == null) {
			return unknownCustomizations as ThemeCustomizations
		}
		const oldCustomizations = unknownCustomizations as Record<string, string>

		const baseTheme = oldCustomizations.base as BaseThemeId
		const theme = await this.whitelabelThemeGenerator.generateMaterialPalette({
			sourceColor: oldCustomizations.content_accent,
			theme: baseTheme,
		})

		return Object.assign(theme, {
			version: WHITELABEL_CUSTOMIZATION_VERSION,
			base: baseTheme,
			sourceColor: oldCustomizations.content_accent,
			logo: oldCustomizations.logo,
		})
	}
}

export class NativeThemeFacade implements ThemeFacade {
	constructor(private readonly themeFacade: LazyLoaded<ThemeFacade>) {}

	async getThemePreference(): Promise<ThemeId | null> {
		const dispatcher = await this.themeFacade.getAsync()
		return dispatcher.getThemePreference()
	}

	async setThemePreference(theme: ThemeId): Promise<void> {
		const dispatcher = await this.themeFacade.getAsync()
		return dispatcher.setThemePreference(theme)
	}

	async getThemes(): Promise<Array<Theme>> {
		const dispatcher = await this.themeFacade.getAsync()
		return (await dispatcher.getThemes()) as Theme[]
	}

	async setThemes(themes: ReadonlyArray<Theme>): Promise<void> {
		const dispatcher = await this.themeFacade.getAsync()
		return dispatcher.setThemes(themes)
	}

	async prefersDark(): Promise<boolean> {
		const dispatcher = await this.themeFacade.getAsync()
		return dispatcher.prefersDark()
	}
}

export class WebThemeFacade implements ThemeFacade {
	private readonly mediaQuery: MediaQueryList | undefined = window.matchMedia?.("(prefers-color-scheme: dark)")

	constructor(private readonly deviceConfig: ThemeConfigurator) {}

	async getThemePreference(): Promise<ThemeId | null> {
		return this.deviceConfig.getTheme()
	}

	async setThemePreference(theme: ThemeId): Promise<void> {
		return this.deviceConfig.setTheme(theme)
	}

	async getThemes(): Promise<Array<Theme>> {
		// no-op
		return []
	}

	async setThemes(themes: ReadonlyArray<Theme>) {
		// no-op
	}

	async prefersDark(): Promise<boolean> {
		return this.mediaQuery?.matches ?? false
	}

	addDarkListener(listener: () => unknown) {
		this.mediaQuery?.addEventListener("change", listener)
	}
}

function newToOldColorTokenMap(isLightTheme: boolean): Partial<Record<keyof Theme, string[]>> {
	return {
		secondary: [],
		on_secondary: ["navigation_menu_icon"],
		surface: isLightTheme ? ["content_bg", "header_bg", "list_bg", "elevated_bg"] : ["content_bg", "header_bg", "list_bg", "navigation_menu_bg"],
		on_surface: ["content_fg", "button_bubble_fg"],
		on_surface_variant: ["content_button", "header_button", "navigation_button", "content_message_bg", "list_message_bg", "navigation_button_icon_bg"],
		primary: ["content_accent", "content_button_selected", "header_button_selected", "list_accent_fg", "navigation_button_selected"],
		on_primary: ["content_button_icon", "content_button_icon_selected", "navigation_button_icon_selected"],
		outline: ["content_border", "header_box_shadow_bg"],
		surface_container: isLightTheme
			? ["list_alternate_bg", "navigation_bg", "navigation_button_icon"]
			: ["list_alternate_bg", "navigation_bg", "navigation_button_icon", "elevated_bg"],
		surface_container_high: isLightTheme ? ["button_bubble_bg", "navigation_menu_bg"] : ["button_bubble_bg"],
		outline_variant: ["list_border", "navigation_border"],
		scrim: ["modal_bg"],
		error: ["error"],
	} as const
}
