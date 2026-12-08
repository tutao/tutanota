import { Cat, log, timer } from "./utils/Log"
import { layout_size } from "./size"
import { EnvProvider, EnvProviderSingleton } from "../platform-kit/app-env"
import { theme } from "./theme"
import { assertNotNull, neverNull } from "../platform-kit/utils"
import { ThemeController } from "./ThemeController.js"
import { isNull } from "../platform-kit/utils/Utils"
import { ClientDetectorSingleton } from "../platform-kit/app-env/boot/ClientDetector"

EnvProvider.assertMainOrNodeBoot()
export type StyleSheetId = "main" | "outline"

/**
 * Writes all styles to a single dom <style>-tag
 */

export class Styles {
	styles: Map<StyleSheetId, (...args: Array<any>) => any>
	initialized: boolean
	bodyWidth: number
	bodyHeight: number

	private styleSheets = new Map<StyleSheetId, HTMLStyleElement>()

	// theme-color hints web browsers what color to use when decorating their UIs
	private readonly themeColorMeta: HTMLMetaElement | null
	private shadowRoot: ShadowRoot | null = null

	private static singleton: Styles | null = null
	public static get(): Styles {
		if (isNull(Styles.singleton)) {
			Styles.singleton = new Styles()
		}
		return Styles.singleton
	}

	public getShadowRoot(): Readonly<ShadowRoot> | null {
		return this.shadowRoot
	}

	constructor() {
		this.initialized = false
		this.styles = new Map()
		this.bodyWidth = neverNull(document.body).offsetWidth
		this.bodyHeight = neverNull(document.body).offsetHeight

		if (EnvProviderSingleton.envProvider.isTest()) {
			this.themeColorMeta = null
		} else {
			this.themeColorMeta = document.createElement("meta")
			this.themeColorMeta.name = "theme-color"
			this.themeColorMeta.content = theme.surface_container
			document.head.appendChild(this.themeColorMeta)
		}
	}

	init(themeController: ThemeController, shadowRoot: ShadowRoot | null) {
		if (this.initialized) return
		this.initialized = true
		this.shadowRoot = shadowRoot

		this.updateDomStyles()

		themeController.observableThemeId.map(() => {
			this.updateDomStyles()
		})
	}

	getStyleSheetElement(id: StyleSheetId): Node {
		return assertNotNull(this.styleSheets.get(id)).cloneNode(true)
	}

	/**
	 * Provides the information if a (wide) desktop width is used. Please note that there is an intermediate width between mobileLayout and desktopLayout.
	 */
	isDesktopLayout(): boolean {
		return this.bodyWidth >= layout_size.desktop_layout_width
	}

	/**
	 * Provides the information if a (wide) desktop width is used, and the device is using bottom navigation,
	 * most probably because it is a mobile device.
	 */
	isMobileDesktopLayout(): boolean {
		return this.isUsingBottomNavigation() && this.isDesktopLayout()
	}

	/**
	 * Provides the information if a mobile screen (small width) is used. Please note that there is an intermediate width between mobileLayout and desktopLayout.
	 */
	public isMobileLayout() {
		return this.bodyWidth < 640 // 640, inspired by tailwind responsive design system: https://tailwindcss.com/docs/responsive-design
	}

	isSingleColumnLayout(): boolean {
		return this.bodyWidth < layout_size.two_column_layout_width
	}

	isTwoColumnLayout(): boolean {
		return this.bodyWidth >= layout_size.two_column_layout_width && this.bodyWidth < layout_size.desktop_layout_width
	}

	isUsingBottomNavigation(): boolean {
		return !EnvProviderSingleton.envProvider.isAdminClient() && (ClientDetectorSingleton.clientDetector.isMobileDevice() || !this.isDesktopLayout())
	}

	isAppUsingBottomNav(): boolean {
		return ClientDetectorSingleton.clientDetector.isMailApp()
	}

	isAppNotUsingBottomNav(): boolean {
		return ClientDetectorSingleton.clientDetector.isCalendarApp() || ClientDetectorSingleton.clientDetector.isDriveApp()
	}

	registerStyle(id: StyleSheetId, styleCreator: (...args: Array<any>) => Record<string, Partial<CSSStyleDeclaration> | object>) {
		if (!this.initialized && this.styles.has(id)) {
			throw new Error("duplicate style definition: " + id)
		}

		this.styles.set(id, styleCreator)

		if (this.initialized) {
			log(Cat.css, "update style", id, styleCreator(theme))

			this.updateDomStyle(id, styleCreator)
		}
	}

	updateStyle(id: StyleSheetId) {
		if (!this.initialized || !this.styles.has(id)) {
			throw new Error("cannot update nonexistent style " + id)
		}

		const creator = neverNull(this.styles.get(id))
		log(Cat.css, "update style", id, creator(theme))

		this.updateDomStyle(id, creator)
	}

	private updateDomStyles() {
		// This is hacking but we currently import gui stuff from a lot of tested things
		if (EnvProviderSingleton.envProvider.isTest()) {
			return
		}

		let time = timer(Cat.css)
		Array.from(this.styles.entries()).map((entry) => {
			this.updateDomStyle(entry[0], entry[1])
		})

		assertNotNull(this.themeColorMeta).content = theme.surface_container
		log(Cat.css, "creation time", time())
	}

	private updateDomStyle(id: StyleSheetId, styleCreator: (...args: Array<any>) => any) {
		const styleSheet = this.getDomStyleSheet(`css-${id}`)
		let prepend = ""
		if (EnvProviderSingleton.envProvider.isNextCloudPlugin()) {
			// ignore nextcloud styles for our plugin
			prepend = `#nextcloud-tutamail {
				all: unset;
			}`
		}
		styleSheet.textContent = prepend + toCss(styleCreator())
		this.styleSheets.set(id, styleSheet)
	}

	private getDomStyleSheet(id: string): HTMLStyleElement {
		let styleDomElement = this.shadowRoot ? this.shadowRoot.getElementById(id) : document.getElementById(id)

		if (!styleDomElement) {
			styleDomElement = document.createElement("style")
			styleDomElement.setAttribute("type", "text/css")
			styleDomElement.id = id
			if (this.shadowRoot) {
				styleDomElement = this.shadowRoot.appendChild(styleDomElement)
			} else {
				styleDomElement = document.getElementsByTagName("head")[0].appendChild(styleDomElement)
			}
		}

		return styleDomElement as HTMLStyleElement
	}
}

function objectToCss(indent: string, key: string, o: Record<string, string>) {
	let cssString = `${indent} ${key} { \n`
	cssString += indent + toCss(o, indent + "  ")
	cssString += ` \n${indent}} \n`
	return cssString
}

function toCss(obj: Record<string, any>, indent = "") {
	let ret = Object.keys(obj)
		.map((key) => {
			if (obj[key] instanceof Array) {
				return obj[key]
					.map((o: any) => {
						return objectToCss(indent, key, o)
					})
					.join("\n")
			} else if (obj[key] instanceof Object) {
				return objectToCss(indent, key, obj[key])
			} else {
				return `${indent}${key}: ${obj[key]};`
			}
		})
		.join("\n")
	return ret
}
