import { Styles } from "./styles"
import { component_size, font_size, layout_size, px, rem, size } from "./size"
import { EnvProvider } from "@tutao/app-env"
import { lang } from "./utils/LanguageViewModel"
import { noselect, position_absolute } from "./mixins"
import { BaseThemeProvider, getElevatedBackground, getNavigationMenuBg, isLightTheme, theme } from "./theme"
import { hexToRGBAString } from "./base/Color"
import { goEuropeanBlue } from "./builtinThemes"
import { DefaultAnimationTime } from "./animation/Animations"
import { FontIcons } from "./base/icons/FontIcons"
import type { IWindowFacade } from "./IWindowFacade.js"
import { ClientDetector } from "../platform-kit/app-env/boot/ClientDetector"
import { downcast } from "@tutao/utils"

EnvProvider.assertMainOrNode()

export function getFonts(): string {
	// see https://bitsofco.de/the-new-system-font-stack/
	const fonts: Array<string> = [
		"-apple-system",
		"system-ui",
		"BlinkMacSystemFont",
		"Segoe UI",
		"Roboto",
		"Helvetica Neue",
		"Helvetica",
		"Arial",
		"sans-serif",
	]
	// workaround for incorrect Japanese font see https://github.com/tutao/tutanota/issues/1909
	if (env.platformId === "win32" && lang.code === "ja") fonts.push("SimHei", "黑体")
	fonts.push("Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol")
	return fonts.join(", ")
}

export const boxShadowInline = `0 0 20px rgba(0,0,0,0.20), 0 0 6px rgba(0,0,0,0.20)`
export const boxShadowHigh = `0 10px 20px rgba(0,0,0,0.10), 0 6px 6px rgba(0,0,0,0.10)`
export const boxShadowMedium = "0px 0px 4px 2px rgba(0, 0, 0, 0.12)"
export const boxShadowLow = "0px 2px 4px rgb(0, 0, 0, 0.08)"

const scrollbarWidthHeight = px(18)

async function loadFonts() {
	if (!EnvProvider.get().isNextCloudPlugin()) return

	const fonts = [
		new FontFace("Ionicons", `url('${EnvProvider.get().env.shadowDomAppRoot}/images/font.ttf')`),
		new FontFace("MDIO", `url('${EnvProvider.get().env.shadowDomAppRoot}/images/MDIO-Semibold.woff2')`),
	]
	for (const font of fonts) {
		font.load().then((loadedFont) => downcast(document.fonts).add(loadedFont))
	}
}

export class MainStyles {
	constructor(
		private readonly baseThemeProvider: BaseThemeProvider,
		private readonly windowFacade: IWindowFacade,
	) {}
	public init() {
		this.windowFacade.addResizeListener((width: number, height: number) => {
			Styles.get().bodyWidth = width
			Styles.get().bodyHeight = height
		})

		Styles.get().registerStyle("main", () => {
			const lightTheme = this.baseThemeProvider.getBaseTheme("light")
			loadFonts()
			return {
				"#link-tt":
					EnvProvider.get().isDesktop() || EnvProvider.get().isAdminClient()
						? {
								"pointer-events": "none",
								"font-size": rem(font_size.smaller_em),
								"padding-left": px(size.spacing_4),
								"padding-right": px(size.spacing_4),
								"padding-top": px(size.spacing_4),
								position: "fixed",
								bottom: px(size.spacing_4),
								left: px(size.spacing_4),
								"text-align": "center",
								color: theme.surface,
								"text-decoration": "none",
								"background-color": theme.on_surface,
								border: "1px solid " + theme.surface,
								opacity: 0,
								transition: "opacity .1s linear",
								"font-family": "monospace",
							}
						: {},
				"#link-tt.reveal":
					EnvProvider.get().isDesktop() || EnvProvider.get().isAdminClient()
						? {
								opacity: 1,
								transition: "opacity .1s linear",
								"z-index": 9999,
							}
						: {},
				"*:not(input):not(textarea)": EnvProvider.get().isAdminClient()
					? {}
					: {
							"user-select": "none",

							/* disable selection/Copy for UI elements*/
							"-ms-user-select": "none",
							"-webkit-user-select": "none",
							"-moz-user-select": "none",
							"-webkit-touch-callout": "none",

							/* disable the IOS popup when long-press on a link */
							"-webkit-tap-highlight-color": "rgba(0, 0, 0, 0)",
						},
				"*:not(input):not(textarea):not([draggable='true'])": {
					"-webkit-user-drag": "none",
				},
				// Disable outline for mouse and touch navigation
				":where(.mouse-nav) *, :where(.touch-nav) *": {
					outline: "none",
				},
				".selectable": {
					cursor: "text",
					"user-select": "text !important",
					"-ms-user-select": "text !important",
					"-webkit-user-select": "text !important",
					"-moz-user-select": "text !important",
					"-webkit-touch-callout": "default !important",
				},
				".selectable *": {
					"user-select": "text !important",
					"-ms-user-select": "text !important",
					"-webkit-user-select": "text !important",
					"-moz-user-select": "text !important",
					"-webkit-touch-callout": "default !important",
				},
				"@font-face": {
					"font-family": "'Ionicons'",
					src: `url('/images/font.ttf') format('truetype')`,
					"font-weight": "normal",
					"font-style": "normal",
				},
				" @font-face": {
					"font-family": "'MDIO'",
					src: `url('/images/MDIO-Semibold.woff2') format('woff2'), url('/images/MDIO-Semibold.woff') format('woff'), url('/images/MDIO-Semibold.otf') format('opentype')`,
					"font-style": "normal",
					"font-weight": 600,
					"font-display": "block",
				},
				".font-mdio": {
					"font-family": "'MDIO'",
				},
				// Allow long-click contextual actions for iOS
				".touch-callout *": {
					"-webkit-touch-callout": "default !important",
				},

				/*
     Box Sizing
     */
				[`html, body, div, article, section, main, footer, header, form, fieldset, legend,
            pre, code, p, a, h1, h2, h3, h4, h5, h6, ul, ol, li, dl, dt, dd, textarea,
            input[type="email"], input[type="number"], input[type="password"],
            input[type="tel"], input[type="text"], input[type="url"], .border-box`]: {
					"box-sizing": "border-box",
				},
				a: {
					color: "inherit",
				},
				":root": {
					// We need it because we can't get env() value from JS directly
					// environment-variables return 0px on Android, that's why we are using var for Android
					"--safe-area-inset-bottom": EnvProvider.get().isAndroidApp() ? "var(--safe-area-inset-bottom)" : "env(safe-area-inset-bottom)",
					"--safe-area-inset-top": EnvProvider.get().isAndroidApp() ? "var(--safe-area-inset-top)" : "env(safe-area-inset-top)",
					"--safe-area-inset-right": EnvProvider.get().isAndroidApp() ? "var(--safe-area-inset-right)" : "env(safe-area-inset-right)",
					"--safe-area-inset-left": EnvProvider.get().isAndroidApp() ? "var(--safe-area-inset-left)" : "env(safe-area-inset-left)",

					// Setting "color-scheme" ensures that browser input dialogs -- such as those for date and time
					// inputs -- do not get rendered as white-on-black or black-on-white when the browser or system
					// theme does not match the Tuta theme.
					//
					// Unfortunately, as of writing, Firefox does not seem to respect "color-scheme" when rendering its
					// inputs.
					//
					// On Android, input dialogs are not styled by the WebView and they must set to light- or dark-mode
					// separately, such as by calling `AppCompatDelegate.setDefaultNightMode` (see AndroidThemeFacade.kt).
					"color-scheme": isLightTheme() ? "light" : "dark",
				},
				"html, body": {
					height: "100%",
					margin: 0,
					width: "100%",
				},
				"@supports (font: -apple-system-body)": {
					html: {
						font: "-apple-system-body !important",
					},
				},
				html: {
					"-webkit-font-smoothing": "subpixel-antialiased",
				},
				// define font-smoothing for css animation in safari
				body: {
					position: "fixed",
					// Fix body for iOS & Safari
					// It is inlined to "transparent" in HTML so we have to overwrite it.
					"background-color": `${theme.surface} !important`,
				},
				"button, textarea": {
					padding: 0,
					"text-align": "left",
				},
				button: {
					background: "transparent", // removes default browser style for buttons
				},
				"button:disabled": {
					cursor: "default",
				},
				"body, button": {
					// Yes we have to tell buttons separately because browser button styles override general body ones
					overflow: "hidden",
					// see: https://www.smashingmagazine.com/2015/11/using-system-ui-fonts-practical-guide/ and github
					"font-family": getFonts(),
					"font-size": rem(font_size.base_em),
					"line-height": font_size.line_height,
					color: theme.on_surface,
					"-webkit-text-size-adjust": "none", // fix for safari browser
				},
				"small, .small": {
					"font-size": rem(font_size.small_em),
					"line-height": "1.2",
				},
				".smaller": {
					"font-size": rem(font_size.smaller_em),
				},
				".normal-font-size": {
					"font-size": rem(font_size.base_em),
				},
				".b": {
					"font-weight": "bold",
				},
				".font-weight-500": {
					"font-weight": "500",
				},
				".font-weight-600": {
					"font-weight": "600",
				},
				".font-weight-700": {
					"font-weight": "700",
				},
				".i": {
					"font-style": "italic",
				},
				".click": {
					cursor: "pointer",
					"-webkit-tap-highlight-color": "rgba(255, 255, 255, 0)",
				},
				".click-disabled": {
					cursor: "default",
				},
				".text": {
					cursor: "text",
				},
				".overflow-hidden": {
					overflow: "hidden",
				},
				".overflow-x-hidden": {
					"overflow-x": "hidden",
				},
				".overflow-y-hidden": {
					"overflow-y": "hidden",
				},
				".overflow-y-visible": {
					"overflow-y": "visible !important",
				},
				".overflow-y-scroll": {
					"overflow-y": "scroll",
					"webkit-overflow-scrolling": "touch",
				},
				".overflow-y-scroll-settings-page": {
					// The scrollbar is always there with "overflow-y": "scroll",
					// but displays little scrollbar arrows even when there is no scroll bar, which is not visually appealing
					// this differs from ".scroll" as there is no hyphen in front of webkit
					"overflow-y": ClientDetector.get().overflowAuto,
					"webkit-overflow-scrolling": "touch",
				},
				".overflow-visible": {
					overflow: "visible",
				},
				"h1, h2, h3, h4, h5, h6": {
					margin: 0,
					"font-weight": "normal",
				},
				".navigation-menu-bg": {
					background: theme.surface_container_high,
				},
				".navigation-menu-icon-bg": {
					background: theme.on_secondary,
				},
				".nota-bg": {
					background: theme.tuta_color_nota,
				},
				".border-color-accent": {
					"border-color": theme.primary,
				},
				".border-color-container-high": {
					"border-color": theme.surface_container_high,
				},
				".border-sm": {
					"border-style": "solid",
					"border-width": "2px",
				},
				".border-md": {
					"border-style": "solid",
					"border-width": "4px",
				},
				".border-bottom-none": {
					"border-bottom": "none",
				},
				".border-right-none": {
					"border-right": "none",
				},
				".border-top-none": {
					"border-top": "none",
				},
				".border-left-none": {
					"border-left": "none",
				},
				".border-left-sm": {
					"border-left-style": "solid",
					"border-left-width": "2px",
				},
				".big": {
					"font-size": rem(2.5),
				},
				"h1, .h1": {
					"font-size": rem(2),
				},
				"h2, .h2": {
					"font-size": rem(1.8),
				},
				"h3, .h3": {
					"font-size": rem(1.6),
				},
				"h4, .h4": {
					"font-size": rem(1.4),
				},
				"h5, .h5": {
					"font-size": rem(1.2),
				},
				"h6, .h6": {
					"font-size": rem(1.1),
				},
				"input, button, select, textarea": {
					"font-family": "inherit",
					"font-size": "inherit",
					"line-height": "inherit",
				},
				".hr": {
					margin: 0,
					border: "none",
					height: "1px",
					"background-color": theme.outline_variant,
				},
				".border": {
					border: `1px solid ${theme.outline}`,
				},
				".border-top": {
					"border-top": `1px solid ${theme.outline_variant}`,
				},
				".outline": {
					outline: `1px solid ${theme.outline}`,
				},
				"#shadow-mail-body": {
					"container-type": "inline-size",
				},
				"#shadow-mail-body.break-pre pre": {
					"white-space": "pre-wrap",
					"word-break": "normal",
					"overflow-wrap": "anywhere",
				},
				".white-space-pre": {
					"white-space": "pre",
				},
				".white-space": {
					"white-space": "normal",
				},
				".min-content": {
					width: "min-content",
					height: "min-content",
				},
				".width-min-content": {
					width: "min-content",
				},
				// margins
				".m-0": {
					margin: 0,
				},
				".mtb-0": {
					"margin-top": px(0),
					"margin-bottom": px(0),
				},
				".mt-4": {
					"margin-top": px(size.spacing_4),
				},
				".mt-8": {
					"margin-top": px(size.spacing_8),
				},
				".mt-12": {
					"margin-top": px(size.spacing_12),
				},
				".mt-16": {
					"margin-top": px(size.spacing_16),
				},
				".mt-24": {
					"margin-top": px(size.spacing_24),
				},
				".mt-32": {
					"margin-top": px(size.spacing_32),
				},
				".mt-48": {
					"margin-top": px(size.spacing_48),
				},
				".mt-64": {
					"margin-top": px(size.spacing_64),
				},
				".mb-0": {
					"margin-bottom": 0,
				},
				".mb-4": {
					"margin-bottom": px(size.spacing_4),
				},
				".mb-8": {
					"margin-bottom": px(size.spacing_8),
				},
				".mb-12": {
					"margin-bottom": px(size.spacing_12),
				},
				".mb-16": {
					"margin-bottom": px(size.spacing_16),
				},
				".mb-24": {
					"margin-bottom": px(size.spacing_24),
				},
				".mb-32": {
					"margin-bottom": px(size.spacing_32),
				},
				".mb-48": {
					"margin-bottom": px(size.spacing_48),
				},
				".mb-64": {
					"margin-bottom": px(size.spacing_64),
				},
				".mlr-4": {
					"margin-left": px(size.spacing_4),
					"margin-right": px(size.spacing_4),
				},
				".mlr-8": {
					"margin-left": px(size.spacing_8),
					"margin-right": px(size.spacing_8),
				},
				".mlr-12": {
					"margin-left": px(size.spacing_12),
					"margin-right": px(size.spacing_12),
				},
				".mlr-16": {
					"margin-left": px(size.spacing_16),
					"margin-right": px(size.spacing_16),
				},
				".mlr-24": {
					"margin-left": px(size.spacing_24),
					"margin-right": px(size.spacing_24),
				},
				".mlr-32": {
					"margin-left": px(size.spacing_32),
					"margin-right": px(size.spacing_32),
				},
				".mlr-48": {
					"margin-left": px(size.spacing_48),
					"margin-right": px(size.spacing_48),
				},
				".mlr-64": {
					"margin-left": px(size.spacing_64),
					"margin-right": px(size.spacing_64),
				},
				".mr-4": {
					"margin-right": px(size.spacing_4),
				},
				".mr-8": {
					"margin-right": px(size.spacing_8),
				},
				".mr-12": {
					"margin-right": px(size.spacing_12),
				},
				".mr-16": {
					"margin-right": px(size.spacing_16),
				},
				".mr-24": {
					"margin-right": px(size.spacing_24),
				},
				".mr-32": {
					"margin-right": px(size.spacing_32),
				},
				".mr-48": {
					"margin-right": px(size.spacing_48),
				},
				".mr-64": {
					"margin-right": px(size.spacing_64),
				},
				".ml-4": {
					"margin-left": px(size.spacing_4),
				},
				".ml-8": {
					"margin-left": px(size.spacing_8),
				},
				".ml-12": {
					"margin-left": px(size.spacing_12),
				},
				".ml-16": {
					"margin-left": px(size.spacing_16),
				},
				".ml-24": {
					"margin-left": px(size.spacing_24),
				},
				".ml-32": {
					"margin-left": px(size.spacing_32),
				},
				".ml-48": {
					"margin-left": px(size.spacing_48),
				},
				".ml-64": {
					"margin-left": px(size.spacing_64),
				},
				".mt-negative-8": {
					"margin-top": px(-size.spacing_8),
				},
				".mt-negative-24": {
					"margin-top": px(-size.spacing_24),
				},
				".mb-negative-12": {
					"margin-bottom": px(-size.spacing_12),
				},
				".mr-negative-4": {
					"margin-right": px(-size.spacing_4),
				},
				".mr-negative-8": {
					"margin-right": px(-size.spacing_8),
				},
				".mr-negative-24": {
					"margin-right": px(-size.spacing_24),
				},
				".ml-negative-4": {
					"margin-left": px(-size.spacing_4),
				},
				".ml-negative-8": {
					"margin-left": px(-size.spacing_8),
				},
				".ml-negative-24": {
					"margin-left": px(-size.spacing_24),
				},
				// paddings
				".p0": {
					padding: "0",
				},
				".p-4": {
					padding: px(size.spacing_4),
				},
				".p-8": {
					padding: px(size.spacing_8),
				},
				".p-12": {
					padding: px(size.spacing_12),
				},
				".p-16": {
					padding: px(size.spacing_16),
				},
				".p-24": {
					padding: px(size.spacing_24),
				},
				".p-32": {
					padding: px(size.spacing_32),
				},
				".p-48": {
					padding: px(size.spacing_48),
				},
				".p-64": {
					padding: px(size.spacing_64),
				},
				".pt-0": {
					"padding-top": 0,
				},
				".pt-4": {
					"padding-top": px(size.spacing_4),
				},
				".pt-8": {
					"padding-top": px(size.spacing_8),
				},
				".pt-12": {
					"padding-top": px(size.spacing_12),
				},
				".pt-16": {
					"padding-top": px(size.spacing_16),
				},
				".pt-24": {
					"padding-top": px(size.spacing_24),
				},
				".pt-32": {
					"padding-top": px(size.spacing_32),
				},
				".pt-48": {
					"padding-top": px(size.spacing_48),
				},
				".pt-64": {
					"padding-top": px(size.spacing_64),
				},
				".pb-0": {
					"padding-bottom": 0,
				},
				".pb-4": {
					"padding-bottom": px(size.spacing_4),
				},
				".pb-8": {
					"padding-bottom": px(size.spacing_8),
				},
				".pb-12": {
					"padding-bottom": px(size.spacing_12),
				},
				".pb-16": {
					"padding-bottom": px(size.spacing_16),
				},
				".pb-24": {
					"padding-bottom": px(size.spacing_24),
				},
				".pb-32": {
					"padding-bottom": px(size.spacing_32),
				},
				".pb-48": {
					"padding-bottom": px(size.spacing_48),
				},
				".pb-64": {
					"padding-bottom": px(size.spacing_64),
				},
				".pb-floating": {
					"padding-bottom": px(component_size.button_floating_size + size.spacing_24),
				},
				".plr-4": {
					"padding-left": px(size.spacing_4),
					"padding-right": px(size.spacing_4),
				},
				".plr-8": {
					"padding-left": px(size.spacing_8),
					"padding-right": px(size.spacing_8),
				},
				".plr-12": {
					"padding-left": px(size.spacing_12),
					"padding-right": px(size.spacing_12),
				},
				".plr-16": {
					"padding-left": px(size.spacing_16),
					"padding-right": px(size.spacing_16),
				},
				".plr-24": {
					"padding-left": px(size.spacing_24),
					"padding-right": px(size.spacing_24),
				},
				".plr-32": {
					"padding-left": px(size.spacing_32),
					"padding-right": px(size.spacing_32),
				},
				".plr-48": {
					"padding-left": px(size.spacing_48),
					"padding-right": px(size.spacing_48),
				},
				".plr-64": {
					"padding-left": px(size.spacing_64),
					"padding-right": px(size.spacing_64),
				},
				".pl-4": {
					"padding-left": px(size.spacing_4),
				},
				".pl-8": {
					"padding-left": px(size.spacing_8),
				},
				".pl-12": {
					"padding-left": px(size.spacing_12),
				},
				".pl-16": {
					"padding-left": px(size.spacing_16),
				},
				".pl-24": {
					"padding-left": px(size.spacing_24),
				},
				".pl-32": {
					"padding-left": px(size.spacing_32),
				},
				".pl-48": {
					"padding-left": px(size.spacing_48),
				},
				".pl-64": {
					"padding-left": px(size.spacing_64),
				},
				".pr-4": {
					"padding-right": px(size.spacing_4),
				},
				".pr-8": {
					"padding-right": px(size.spacing_8),
				},
				".pr-12": {
					"padding-right": px(size.spacing_12),
				},
				".pr-16": {
					"padding-right": px(size.spacing_16),
				},
				".pr-24": {
					"padding-right": px(size.spacing_24),
				},
				".pr-32": {
					"padding-right": px(size.spacing_32),
				},
				".pr-48": {
					"padding-right": px(size.spacing_48),
				},
				".pr-64": {
					"padding-right": px(size.spacing_64),
				},
				".drag": {
					"touch-action": "auto",
				},
				".fixed-bottom-right": {
					position: "fixed",
					bottom: px(size.spacing_12),
					right: px(size.spacing_24),
				},
				// common setting
				".text-ellipsis": {
					overflow: "hidden",
					"text-overflow": "ellipsis",
					"min-width": 0,
					"white-space": "nowrap",
				},
				".text-ellipsis-multi-line": {
					/*
					 * The `-webkit-line-clamp` property is standardized and supported by all major browsers.
					 * It will likely be replaced by a property called `line-clamp` in the future.
					 * See: https://developer.mozilla.org/en-US/docs/Web/CSS/-webkit-line-clamp
					 */
					display: "-webkit-box",
					"-webkit-line-clamp": 3,
					"-webkit-box-orient": "vertical",
					overflow: " hidden",
					"text-overflow": "ellipsis",
				},
				".text-clip": {
					overflow: "hidden",
					"text-overflow": "clip",
					"min-width": 0,
					"white-space": "nowrap",
				},
				".w-auto": {
					width: "auto",
				},
				".min-width-l": {
					"min-width": px(component_size.icon_segment_control_button_width),
				},
				".min-width-0": {
					"min-width": 0,
				},
				".min-width-fit": {
					"min-width": "fit-content",
				},
				".min-width-full": {
					"min-width": "100%",
				},
				// used to enable text ellipsis in flex child elements see https://css-tricks.com/flexbox-truncated-text/
				".text-break": {
					overflow: "hidden",
					"word-break": "normal",
					"overflow-wrap": "anywhere",
				},
				".break-word": {
					"word-break": "normal",
					"overflow-wrap": "break-word",
					hyphens: "auto",
				},
				".break-all": {
					"word-break": "break-all",
				},
				".break-word-links a": {
					"overflow-wrap": "anywhere",
				},
				".text-prewrap": {
					"white-space": "pre-wrap",
				},
				".text-preline": {
					"white-space": "pre-line",
				},
				".text-pre": {
					"white-space": "pre",
				},
				".uppercase": {
					"text-transform": "uppercase",
				},
				".lowercase": {
					"text-transform": "lowercase",
				},
				".line-break-anywhere": {
					"line-break": "anywhere",
				},
				".z1": {
					"z-index": "1",
				},
				".z2": {
					"z-index": "2",
				},
				".z3": {
					"z-index": "3",
				},
				".z4": {
					"z-index": "4",
				},
				".noselect": noselect,
				".no-wrap": {
					"white-space": "nowrap",
				},
				".height-100p": {
					height: "100%",
				},
				".view-columns": {
					overflow: "hidden",
				},
				".grid-auto-columns": {
					"grid-auto-columns": "1fr",
				},
				".view-column": {
					"will-change": "transform",
				},
				".will-change-alpha": {
					"will-change": "alpha",
				},
				// borders
				".border-bottom": {
					"border-bottom": `1px solid ${theme.outline_variant}`,
				},
				".border-right": {
					"border-right": `1px solid ${theme.outline_variant}`,
				},
				".border-left": {
					"border-left": `1px solid ${theme.outline_variant}`,
				},
				// colors
				".bg-transparent": {
					"background-color": "transparent",
				},
				".bg-white": {
					"background-color": "white",
				},
				".bg-fix-quoted blockquote.tutanota_quote": {
					"background-color": "white",
					color: "black",
					// make the border thicker so it is easier to see
					"border-width": "4px",
				},
				".content-black": {
					color: "black",
				},
				".provider-selector": {
					"box-sizing": "border-box",
				},
				".provider-selector > button": {
					color: theme.on_surface,
				},
				".content-fg": {
					color: theme.on_surface,
				},
				".content-accent-fg": {
					color: theme.primary,
				},
				".content-accent-accent": {
					"accent-color": theme.primary,
				},
				".icon-accent svg": {
					fill: theme.primary,
				},
				".svg-content-fg path": {
					fill: theme.on_surface,
				},
				".content-bg": {
					"background-color": theme.surface,
				},
				".nav-bg": {
					"background-color": theme.surface_container,
				},
				".content-hover:hover": {
					color: theme.primary,
				},
				".no-hover": {
					"pointer-events": "none",
				},
				".elevated-bg": {
					"background-color": getElevatedBackground(),
				},
				".list-bg": {
					"background-color": theme.surface,
				},
				".list-accent-fg": {
					color: theme.primary,
				},
				".svg-list-accent-fg path": {
					fill: theme.primary,
				},
				".bg-accent-fg": {
					"background-color": theme.primary,
				},
				".list-border-bottom": {
					"border-bottom": `1px solid ${theme.outline_variant}`,
				},
				".disabled-button": {
					background: `${hexToRGBAString(theme.on_surface, 0.1)}`,
					color: `${hexToRGBAString(theme.on_surface, 0.38)}`,
					"pointer-events": "none",
				},
				".accent-bg": {
					"background-color": theme.primary,
					color: theme.on_primary,
				},
				".go-european-button": {
					"background-color": "#FEDC59",
					color: theme.themeId === "light" || theme.themeId === "light_secondary" ? goEuropeanBlue : "#232323",
					"font-weight": "700",
					display: "flex",
					"justify-content": "center",
					"align-items": "center",
					height: "54px !important",
					gap: px(size.spacing_8),
				},
				".go-european-button-legacy": {
					"background-color": "#FEDC59",
					color: theme.themeId === "light" || theme.themeId === "light_secondary" ? goEuropeanBlue : "#232323",
					"font-weight": "700",
					display: "flex",
					"justify-content": "center",
					"align-items": "center",
					gap: px(size.spacing_8),
				},
				"go-european-button-icon": {
					display: "inline-block",
					width: px(30),
					height: px(30),
				},
				".accent-fg": {
					color: theme.on_primary,
				},
				".accent-fg path": {
					fill: theme.on_primary,
				},
				".red": {
					"background-color": "#840010",
				},
				".swipe-spacer": {
					color: "#ffffff",
				},
				".swipe-spacer path": {
					fill: "#ffffff",
				},
				".blue": {
					"background-color": "#2196F3",
				},
				".underline": {
					"text-decoration": "underline",
				},
				".hover-ul:hover": {
					"text-decoration": EnvProvider.get().isApp() ? "none" : "underline",
				},
				// positioning1
				".fill-absolute": {
					position: "absolute",
					top: 0,
					bottom: 0,
					left: 0,
					right: 0,
				},
				".fill-flex": {
					"flex-basis": "100%",
					"flex-shrink": 0,
				},
				".abs": {
					position: "absolute",
				},
				".abs-center-horizontally": {
					left: 0,
					right: 0,
					margin: "0 auto",
				},
				".fixed": {
					position: "fixed",
				},
				".rel": {
					position: "relative",
				},
				".max-width-s": {
					"max-width": px(360),
				},
				".max-width-m": {
					"max-width": px(450),
				},
				".max-width-l": {
					"max-width": px(800),
				},
				".max-width-200": {
					"max-width": px(200),
				},
				".scroll": {
					"overflow-y": ClientDetector.get().overflowAuto,
					"-webkit-overflow-scrolling": "touch",
				},
				".scroll-no-overlay": {
					"overflow-y": "auto",
					"-webkit-overflow-scrolling": "touch",
				},
				".scroll-x": {
					"overflow-x": "auto",
					"-webkit-overflow-scrolling": "touch",
				},
				"*": {
					"scrollbar-color": `${theme.on_surface_variant} transparent`,
					"scrollbar-width": !ClientDetector.get().isMobileDevice() ? "thin" : "none",
				},
				"::-webkit-scrollbar": !ClientDetector.get().isMobileDevice()
					? {
							background: "transparent",
							width: scrollbarWidthHeight, // width of vertical scrollbar
							height: scrollbarWidthHeight, // width of horizontal scrollbar
						}
					: {},
				"::-webkit-scrollbar-thumb": !ClientDetector.get().isMobileDevice()
					? {
							background: theme.on_surface_variant,
							// reduce the background
							"border-left": "15px solid transparent",
							"background-clip": "padding-box",
						}
					: {},
				"*::-webkit-scrollbar-thumb:hover": {
					"border-left": "8px solid transparent",
				},
				// scrollbar will be disabled for mobile devices, even with .scroll applied,
				// apply this class if you need it to show
				".visible-scrollbar::-webkit-scrollbar": {
					background: "transparent",
					width: "6px",
				},
				".visible-scrollbar::-webkit-scrollbar-thumb": {
					background: theme.on_surface_variant,
					"border-radius": "3px",
				},
				// we are trying to handle 3 cases:
				// gecko/FF: supports scrollbar-gutter but not custom scrollbars
				// blink/Chrome: supports scrollbar-gutter and custom scrollbars
				// webkit/Safari: supports custom scrollbars but not scrollbar-gutter
				// so for scrolling containers we just force the scrollbars with `overflow: scroll` and for non-scrolling ones we fall back to padding
				".scrollbar-gutter-stable-or-fallback": {
					"scrollbar-gutter": "stable",
				},
				"@supports not (scrollbar-gutter: stable)": {
					".scrollbar-gutter-stable-or-fallback": {
						"padding-right": scrollbarWidthHeight,
					},
				},
				//TODO: migrate to .text-center
				".center": {
					"text-align": "center",
				},
				".dropdown-info": {
					"padding-bottom": "5px",
					"padding-left": "16px",
					"padding-right": "16px",
				},
				".dropdown-info + .dropdown-button": {
					"border-top": `1px solid ${theme.outline_variant}`,
				},
				".dropdown-info + .dropdown-info": {
					"padding-top": "0",
				},
				".text-no-wrap": {
					"text-wrap": "nowrap",
				},
				".text-wrap": {
					"text-wrap": "auto",
				},
				".text-center": {
					"text-align": "center",
				},
				".text-justify": {
					"text-align": "justify",
				},
				".right": {
					"text-align": "right",
				},
				".left": {
					"text-align": "left",
				},
				".start": {
					"text-align": "start",
				},
				".statusTextColor": {
					color: theme.primary,
				},
				".button-height": {
					height: px(component_size.button_height),
				},
				".min-button-height": {
					"min-height": px(component_size.button_height),
				},
				".min-height-0": {
					"min-height": px(0),
				},
				".button-min-height": {
					"min-height": px(component_size.button_height),
				},
				".button-min-width": {
					"min-width": px(component_size.button_height),
				},
				".button-width-fixed": {
					width: px(component_size.button_height),
				},
				".large-button-height": {
					height: px(component_size.button_floating_size),
				},
				".large-button-width": {
					width: px(component_size.button_floating_size),
				},
				// Stretch editor a little bit more than parent so that the content is visible
				".full-height": {
					"min-height": ClientDetector.get().isIos() ? "101%" : "100%",
				},
				".full-width": {
					width: "100%",
				},
				".stretch-height": {
					"min-height": "stretch",
				},
				".half-width": {
					width: "50%",
				},
				".three-quarter-width": {
					width: "75%",
				},
				".block": {
					display: "block",
				},
				".inline-block": {
					display: "inline-block",
				},
				".no-text-decoration": {
					"text-decoration": "none",
				},
				".strike": {
					"text-decoration": "line-through",
				},
				".text-align-vertical": {
					"vertical-align": "text-top",
				},
				// flex box
				".flex-space-around": {
					display: "flex",
					"justify-content": "space-around",
				},
				".flex-space-between": {
					display: "flex",
					"justify-content": "space-between",
				},
				".flex-fixed": {
					flex: "0 0 auto",
				},
				".flex-center": {
					display: "flex",
					"justify-content": "center",
				},
				".flex-end": {
					display: "flex",
					"justify-content": "flex-end",
				},
				".flex-start": {
					display: "flex",
					"justify-content": "flex-start",
				},
				".flex-v-center": {
					display: "flex",
					"flex-direction": "column",
					"justify-content": "center",
				},
				".flex-v-start": {
					display: "flex",
					"flex-direction": "column",
					"justify-content": "start",
				},
				".flex-direction-change": {
					display: "flex",
					"justify-content": "center",
				},
				".flex-column": {
					"flex-direction": "column",
				},
				//TODO migrate to .col
				".col": {
					"flex-direction": "column",
				},
				".row": {
					"flex-direction": "row",
				},
				".flex-column-reverse": {
					"flex-direction": "column-reverse",
				},
				//TODO: migrate to col-reverse
				".col-reverse": {
					"flex-direction": "column-reverse",
				},
				".row-reverse": {
					"flex-direction": "row-reverse",
				},
				".grid": {
					display: "grid",
				},
				".fill-grid-row": {
					"grid-column": "1 / -1",
				},
				".fill-grid-column": {
					"grid-row": "1 / -1",
				},
				".gap-1": {
					gap: px(1),
				},
				".gap-4": {
					gap: px(size.spacing_4),
				},
				".gap-8": {
					gap: px(size.spacing_8),
				},
				".gap-12": {
					gap: px(size.spacing_12),
				},
				".gap-16": {
					gap: px(size.spacing_16),
				},
				".gap-24": {
					gap: px(size.spacing_24),
				},
				".gap-32": {
					gap: px(size.spacing_32),
				},
				".gap-48": {
					gap: px(size.spacing_48),
				},
				".gap-64": {
					gap: px(size.spacing_64),
				},
				".row-gap-8": {
					"row-gap": px(size.spacing_8),
				},
				".column-gap-12": {
					"column-gap": px(size.spacing_12),
				},
				".column-gap-4": {
					"column-gap": px(size.spacing_4),
				},
				".flex": {
					display: "flex",
				},
				".flex-grow": {
					flex: "1",
				},
				".flex-hide": {
					flex: "0",
				},
				".flex-third": {
					flex: "1 0 0",
					"min-width": "100px",
				},
				// splits a flex layout into three same width columns
				".flex-third-middle": {
					flex: "2 1 0",
				},
				// take up more space for the middle column
				".flex-half": {
					flex: "0 0 50%",
				},
				// splits a flex layout into two same width columns
				".flex-grow-shrink-half": {
					flex: "1 1 50%",
				},
				".flex-nogrow-shrink-half": {
					flex: "0 1 50%",
				},
				".flex-grow-shrink-auto": {
					flex: "1 1 auto",
				},
				// Useful for keeping rows of numbers aligned vertically
				".flex-grow-shrink-0": {
					flex: "1 1 0px",
				},
				// allow element to grow and shrink using the elements width as default size.
				".flex-grow-shrink-150": {
					flex: "1 1 150px",
				},
				".flex-no-shrink": {
					flex: "1 0 0",
				},
				".flex-no-grow-no-shrink-auto": {
					flex: "0 0 auto",
				},
				".flex-no-grow": {
					flex: "0",
				},
				".flex-shrink": {
					"flex-shrink": "1",
				},
				".flex-shrink-children *": {
					"flex-shrink": "1",
				},
				".no-shrink": {
					"flex-shrink": "0",
				},
				".flex-no-grow-shrink-auto": {
					flex: "0 1 auto",
				},
				".flex-wrap": {
					"flex-wrap": "wrap",
				},
				// TODO: migrate to .wrap
				".wrap": {
					"flex-wrap": "wrap",
				},
				// elements may move into the next line
				".items-center": {
					"align-items": "center",
				},
				//TODO: migrate to .center-vertically
				".center-vertically": {
					"align-items": "center",
				},
				".items-end": {
					"align-items": "flex-end",
				},
				".items-start": {
					"align-items": "flex-start",
				},
				".items-base": {
					"align-items": "baseline",
				},
				".items-stretch": {
					"align-items": "stretch",
				},
				".align-self-start": {
					"align-self": "start",
				},
				".align-self-center": {
					"align-self": "center",
				},
				".align-self-end": {
					"align-self": "flex-end",
				},
				".align-self-stretch": {
					"align-self": "stretch",
				},
				".justify-center": {
					"justify-content": "center",
				},
				//TODO: migrate to justify-horizontally
				".center-horizontally": {
					"justify-content": "center",
				},
				".justify-between": {
					"justify-content": "space-between",
				},
				".justify-end": {
					"justify-content": "flex-end",
				},
				".justify-start": {
					"justify-content": "flex-start",
				},
				".justify-right": {
					"justify-content": "right",
				},
				".child-grow > *": {
					flex: "1 1 auto",
				},
				".last-child-fixed > *:last-child": {
					flex: "1 0 100px",
				},
				".limit-width": {
					"max-width": "100%",
				},
				".flex-transition": {
					transition: "flex 200ms linear",
				},
				".border-radius": {
					"border-radius": px(size.radius_8),
				},
				".border-radius-top-8": {
					"border-top-left-radius": px(size.radius_8),
					"border-top-right-radius": px(size.radius_8),
				},
				".border-radius-top-12": {
					"border-top-left-radius": px(size.radius_12),
					"border-top-right-radius": px(size.radius_12),
				},
				".border-radius-top-left-12": {
					"border-top-left-radius": px(size.radius_12),
				},
				".border-radius-top-right-12": {
					"border-top-right-radius": px(size.radius_12),
				},
				".border-radius-bottom-8": {
					"border-bottom-left-radius": px(size.radius_8),
					"border-bottom-right-radius": px(size.radius_8),
				},
				".border-radius-4": {
					"border-radius": px(size.radius_4),
				},
				".border-radius-8": {
					"border-radius": px(size.radius_8),
				},
				".border-radius-12": {
					"border-radius": px(size.radius_12),
				},
				".border-radius-16": {
					"border-radius": px(size.radius_16),
				},
				".border-radius-top-left-8": {
					"border-top-left-radius": px(size.radius_8),
				},
				".border-radius-bottom-left-8": {
					"border-bottom-left-radius": px(size.radius_8),
				},
				".border-radius-bottom-right-8": {
					"border-bottom-right-radius": px(size.radius_8),
				},
				".border-radius-top-right-8": {
					"border-top-right-radius": px(size.radius_8),
				},
				".settings-item": {
					border: 0,
					cursor: "pointer",
					overflow: "hidden",
					"white-space": "nowrap",
					margin: 0,
					"flex-shrink": 0,
					"-webkit-tap-highlight-color": "rgba(255, 255, 255, 0)",
					"padding-bottom": px(size.icon_12),
					"padding-top": px(size.icon_12),
					"border-bottom": `1px solid ${theme.outline_variant} !important`,
				},
				".settings-item:last-child": {
					"border-bottom": "none !important",
				},
				".editor-border": {
					border: `2px solid ${theme.outline}`,
					"padding-top": px(size.spacing_8),
					"padding-bottom": px(size.spacing_8),
					"padding-left": px(size.spacing_12),
					"padding-right": px(size.spacing_12),
				},
				".editor-border-active": {
					border: `3px solid ${theme.primary}`,
					"padding-top": px(size.spacing_8 - 1),
					"padding-bottom": px(size.spacing_8 - 1),
					"padding-left": px(size.spacing_12 - 1),
					"padding-right": px(size.spacing_12 - 1),
				},
				".editor-no-top-border": {
					"border-top-color": "transparent",
				},
				// icon
				".icon": {
					height: px(size.icon_16),
					width: px(size.icon_16),
				},
				".icon > svg": {
					height: px(size.icon_16),
					width: px(size.icon_16),
				},
				// a bit cursed solution to make the visible icon not too huge relative to the tiny "close" icon that we have but also to keep the size consistent
				// with icon-24 so that the text field doesn't jump around
				".icon-progress-search": {
					height: `${px(20)} !important`,
					width: `${px(20)} !important`,
				},
				".icon-progress-search > svg": {
					height: `${px(20)} !important`,
					width: `${px(20)} !important`,
				},
				".search-bar": {
					transition: "all 200ms",
					"background-color": theme.surface_container_high,
				},
				".search-bar:hover": {
					"background-color": theme.state_bg_hover,
				},
				".search-bar[focused=true]": {
					"background-color": theme.surface,
					"box-shadow": boxShadowLow,
				},
				".fab-shadow": {
					"box-shadow": "0px 8px 12px 6px rgba(0, 0, 0, 0.15), 0px 4px 4px rgba(0, 0, 0, 0.3)",
				},
				".icon-progress-tiny": {
					height: px(15),
					width: px(15),
				},
				".icon-progress-tiny > svg": {
					height: px(15),
					width: px(15),
				},
				".icon-small": {
					height: px(size.icon_12),
					width: px(size.icon_12),
				},
				".icon-small > svg": {
					height: px(size.icon_12),
					width: px(size.icon_12),
				},
				".icon-24": {
					height: px(size.icon_24),
					width: px(size.icon_24),
				},
				".icon-20": {
					height: px(size.icon_20),
					width: px(size.icon_20),
				},
				".icon-20 > svg": {
					height: px(size.icon_20),
					width: px(size.icon_20),
				},
				".icon-24 > svg": {
					height: px(size.icon_24),
					width: px(size.icon_24),
				},
				".icon-32": {
					height: px(size.icon_32),
					width: px(size.icon_32),
				},
				".icon-32 > svg": {
					height: px(size.icon_32),
					width: px(size.icon_32),
				},
				".icon-40": {
					height: px(size.icon_40),
					width: px(size.icon_40),
				},
				".icon-40 > svg": {
					height: px(size.icon_40),
					width: px(size.icon_40),
				},
				".icon-64": {
					height: px(size.icon_64),
					width: px(size.icon_64),
				},
				".icon-64 > svg": {
					height: px(size.icon_64),
					width: px(size.icon_64),
				},
				".icon-80": {
					height: px(size.icon_80),
					width: px(size.icon_80),
				},
				".icon-80 > svg": {
					height: px(size.icon_80),
					width: px(size.icon_80),
				},
				".icon-128": {
					height: px(size.icon_128),
					width: px(size.icon_128),
				},
				".icon-128 > svg": {
					height: px(size.icon_128),
					width: px(size.icon_128),
				},
				".icon-progress > svg": {
					"animation-name": "rotate-icon",
					"animation-duration": "2s",
					"animation-iteration-count": "infinite",
					"animation-timing-function": "calculatePosition",
					"transform-origin": "50% 50%",
					display: "inline-block",
				},
				".icon-button": {
					"border-radius": "25%",
					width: px(component_size.button_height),
					height: px(component_size.button_height),
					"max-width": px(component_size.button_height),
					"max-height": px(component_size.button_height),
				},
				".icon-button-small": {
					"border-radius": "25%",
					width: px(component_size.button_height_sm),
					height: px(component_size.button_height_sm),
					"max-width": px(component_size.button_height_sm),
					"max-height": px(component_size.button_height_sm),
				},
				".icon-button-extra-small": {
					"border-radius": "25%",
					width: px(component_size.button_height_xs),
					height: px(component_size.button_height_xs),
					"max-width": px(component_size.button_height_xs),
					"max-height": px(component_size.button_height_xs),
				},
				".center-h": {
					margin: "0 auto",
				},
				".toggle-button": {
					"border-radius": "25%",
					width: px(component_size.button_height),
					height: px(component_size.button_height),
					"max-width": px(component_size.button_height),
					"max-height": px(component_size.button_height),
				},
				".wizard-page": {
					transition: `opacity ${DefaultAnimationTime}ms ease-out`,
				},
				".wizard-page-transition": {
					opacity: 0,
				},
				"#upgrade-view .upgrade-dialog-content .plan-selector-wrapper": {
					"justify-content": "center",
				},
				".wizard-next-button": {
					"margin-top": "auto",
					"margin-bottom": px(size.spacing_16),
				},
				".wizard-breadcrumb": {
					border: `1px solid ${theme.outline}`,
					color: "inherit",
					"transition-property": "border-width, border-color, color, background-color",
					"transition-duration": `${DefaultAnimationTime - 70}ms`,
					"transition-timing-function": "ease-out",
					"will-change": "border-width, border-color, color",
				},
				".wizard-breadcrumb-active": {
					border: `2px solid ${theme.primary}`,
					color: theme.primary,
					"transition-property": "border-width, border-color, color, background-color",
					"transition-duration": `${DefaultAnimationTime - 70}ms`,
					"transition-timing-function": "ease-out",
					"will-change": "border-width, color, background-color",
				},
				".wizard-breadcrumb-previous": {
					border: `1px solid ${theme.primary}`,
					color: "inherit",
					"background-color": theme.primary,
					"transition-property": "border-width, border-color, color, background-color",
					"transition-duration": `${DefaultAnimationTime - 70}ms`,
					"transition-timing-function": "ease-out",
					"will-change": "border-width, border-color, color, background-color",
				},
				".wizard-breadcrumb-line": {
					"border-top": `3px dotted ${theme.outline_variant}`,
					height: 0,
					transition: `border-top-color ${DefaultAnimationTime}ms ease-out`,
					"will-change": "border-top-style, border-top-color",
				},
				".wizard-breadcrumb-line-active": {
					"border-top": `3px solid ${theme.primary}`,
					height: 0,
					transition: `border-top-color ${DefaultAnimationTime}ms ease-out`,
				},
				".wizard-progress": {
					border: `1px solid ${theme.outline}`,
					color: "inherit",
					width: px(component_size.button_icon_bg_size),
					height: px(component_size.button_icon_bg_size),
					"border-radius": px(component_size.button_icon_bg_size),
					"min-width": px(component_size.button_icon_bg_size),
					display: "flex",
					"justify-content": "center",
					"align-items": "center",
				},
				".wizard-progress-active": {
					border: `2px solid ${theme.primary}`,
					color: theme.primary,
				},
				".wizard-progress-previous": {
					border: `1px solid ${theme.primary}`,
					"background-color": theme.primary,
				},
				".wizard-progress-wrap:not(:last-child)": {
					height: "100%",
					position: "relative",
				},
				".wizard-progress:after": {
					content: '""',
					"border-left": `3px dotted ${theme.outline_variant}`,
					width: 0,
					position: "absolute",
					height: `calc(100% - ${px(component_size.button_icon_bg_size)} - ${px(16)})`,
					bottom: px(8),
				},
				".wizard-progress-previous:after": {
					"border-left": `3px solid ${theme.primary}`,
				},
				".wizard-progress-active:after": {
					"border-left": `3px dotted ${theme.primary}`,
				},
				".wizard-progress-wrap:last-child > .wizard-progress:after": {
					display: "none",
				},
				".compact": {
					width: `${component_size.button_height_compact}px !important`,
					height: `${component_size.button_height_compact}px !important`,
				},
				".mail-editor-dialog": {
					"border-radius": `${px(size.radius_12)} ${px(size.radius_12)} 0 0`,
					"box-shadow": "0 16px 40px rgba(0, 0, 0, 0.2), 0 4px 12px rgba(0, 0, 0, 0.1)",
				},
				".mail-editor-docked-shadow": {
					"border-radius": `${px(size.radius_12)} ${px(size.radius_12)} 0 0`,
					overflow: "hidden",
					border: `1px solid ${theme.outline_variant}`,
					"border-bottom": "none",
					"box-shadow": "0 18px 48px rgba(0, 0, 0, 0.24), 0 6px 16px rgba(0, 0, 0, 0.12)",
				},
				".mail-editor-docked-window": {
					"max-width": "none",
					width: "100%",
					height: "100%",
				},
				".mail-editor-docked-window .mail-editor-dialog-container": {
					overflow: "hidden !important",
				},
				".mail-editor-docked-window .mail-editor-shell": {
					gap: px(size.spacing_8),
					"padding-top": px(size.spacing_8),
					"padding-bottom": px(10),
					"box-sizing": "border-box",
					overflow: "hidden",
				},
				".mail-editor-docked-window .mail-editor-shell > .pb-16": {
					display: "none",
				},
				".mail-editor-docked-window .mail-editor-header-card": {
					padding: `${px(2)} ${px(14)} ${px(size.spacing_8)}`,
					"max-height": "50%",
					"overflow-x": "hidden",
					"overflow-y": "auto",
				},
				".mail-editor-header-card .wrapping-row": {
					"margin-right": 0,
					gap: `0 ${px(size.spacing_16)}`,
				},
				".mail-editor-header-card .wrapping-row > *": {
					"margin-right": 0,
				},
				".mail-editor-docked-window .mail-editor-composer-card": {
					flex: "1 1 0",
					"min-height": 0,
					overflow: "hidden",
					padding: `0 ${px(14)}`,
				},
				".mail-editor-docked-window .mail-editor-body": {
					flex: "1 1 0",
					"min-height": 0,
					"overflow-y": "auto",
					padding: `${px(10)} ${px(2)} ${px(size.spacing_12)}`,
				},
				".mail-editor-docked-window .mail-editor-body .text_editor": {
					"min-height": "0 !important",
				},
				".mail-editor-dialog-header": {
					"border-bottom": `1px solid ${theme.outline_variant}`,
				},
				".mail-editor-shell": {
					gap: px(size.spacing_12),
					"padding-top": px(size.spacing_12),
				},
				".mail-editor-header-card": {
					padding: `${px(size.spacing_4)} ${px(size.spacing_16)} ${px(size.spacing_12)}`,
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 1px 2px rgba(0, 0, 0, 0.04)",
					"flex-shrink": 0,
				},
				".mail-editor-composer-card": {
					padding: `0 ${px(size.spacing_16)}`,
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 1px 2px rgba(0, 0, 0, 0.04)",
					"min-height": px(260),
				},
				".mail-editor-actions": {
					padding: `${px(size.spacing_8)} 0`,
					gap: px(size.spacing_4),
					"border-bottom": `1px solid ${theme.outline_variant}`,
				},
				".mail-editor-actions .icon-button, .mail-editor-actions .toggle-button": {
					"border-radius": px(size.radius_8),
				},
				".mail-editor-attachments": {
					padding: `${px(size.spacing_12)} 0 ${px(size.spacing_4)}`,
					"border-top": `1px solid ${theme.outline_variant}`,
					"margin-top": px(size.spacing_8),
				},
				".mail-editor-toolbar-wrap": {
					"margin-top": px(size.spacing_8),
					"margin-bottom": px(size.spacing_4),
					"flex-shrink": 0,
				},
				".mail-editor-body": {
					padding: `${px(size.spacing_12)} ${px(2)} ${px(size.spacing_16)}`,
					"line-height": 1.65,
				},
				".mail-editor-body-light": {
					padding: `${px(size.spacing_16)} ${px(20)}`,
					"margin-top": px(size.spacing_8),
					"margin-bottom": px(size.spacing_8),
					"border-radius": px(10),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 1px 4px rgba(0, 0, 0, 0.08)",
				},
				".mail-editor-footer": {
					padding: `${px(6)} ${px(2)}`,
					"border-top": `1px solid ${theme.outline_variant}`,
					color: theme.on_surface_variant,
					"font-variant-numeric": "tabular-nums",
					"user-select": "none",
					"flex-shrink": 0,
				},
				".rich-text-toolbar-container": {
					width: "100%",
					"flex-shrink": 0,
					"background-color": theme.surface_container,
					border: `1px solid ${theme.outline_variant}`,
					"border-radius": px(size.radius_12),
					"z-index": 2,
				},
				".rich-text-toolbar": {
					display: "flex",
					"align-items": "center",
					"flex-wrap": "nowrap",
					gap: px(2),
					"min-height": px(component_size.button_height_compact + size.spacing_8),
					padding: `${px(size.spacing_4)} ${px(size.spacing_8)}`,
				},
				".rich-text-toolbar .icon-button, .rich-text-toolbar .toggle-button": {
					"border-radius": px(size.radius_8),
					transition: "background-color 140ms ease, color 140ms ease",
				},
				".rich-text-toolbar .toggle-button[pressed=true]": {
					background: theme.primary_container,
					color: theme.on_primary_container,
				},
				".rich-text-toolbar .toggle-button[pressed=true] .icon, .rich-text-toolbar .toggle-button[pressed=true] svg": {
					fill: `${theme.on_primary_container} !important`,
				},
				".rich-text-toolbar-divider": {
					width: "1px",
					height: px(18),
					"background-color": theme.outline_variant,
					opacity: 0.7,
					"margin-left": px(size.spacing_4),
					"margin-right": px(size.spacing_4),
					"flex-shrink": 0,
				},
				".rich-text-toolbar-pill": {
					display: "inline-flex",
					"align-items": "center",
					"justify-content": "center",
					gap: px(size.spacing_4),
					height: px(component_size.button_height_compact),
					"padding-left": px(10),
					"padding-right": px(6),
					"border-radius": px(size.radius_8),
					border: "1px solid transparent",
					"font-size": px(13),
					"font-weight": 500,
					"letter-spacing": "-0.01em",
					"line-height": 1,
					color: theme.on_surface,
					"white-space": "nowrap",
					"flex-shrink": 0,
					transition: "background-color 140ms ease, border-color 140ms ease",
				},
				".rich-text-toolbar-pill:hover": {
					"border-color": theme.outline_variant,
				},
				".rich-text-popover-panel": {
					height: "auto",
					overflow: "visible",
					"box-sizing": "border-box",
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 10px 28px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)",
				},
				".rich-text-color-indicator": {
					position: "absolute",
					left: "4px",
					right: "4px",
					bottom: "1px",
					height: "3px",
					"border-radius": "2px",
				},
				".text_editor": {
					"line-height": 1.6,
				},
				".text_editor a": {
					color: theme.primary,
					"text-underline-offset": "2px",
				},
				".text_editor blockquote.tutanota_quote": {
					"border-left": `3px solid ${theme.primary}`,
					padding: `${px(size.spacing_4)} 0 ${px(size.spacing_4)} ${px(14)}`,
					margin: `${px(10)} 0`,
					color: theme.on_surface_variant,
				},
				".text_editor h1": {
					"font-size": "1.6em",
					"font-weight": 700,
					"line-height": 1.3,
					"letter-spacing": "-0.02em",
					margin: "0.5em 0 0.25em",
				},
				".text_editor h2": {
					"font-size": "1.35em",
					"font-weight": 700,
					"line-height": 1.35,
					"letter-spacing": "-0.015em",
					margin: "0.45em 0 0.2em",
				},
				".text_editor h3": {
					"font-size": "1.15em",
					"font-weight": 600,
					"line-height": 1.4,
					margin: "0.4em 0 0.2em",
				},
				".text_editor code": {
					"font-family": 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Lucida Console", monospace',
					"background-color": theme.surface_container_high,
					border: `1px solid ${theme.outline_variant}`,
					padding: "1px 5px",
					"border-radius": px(5),
					"font-size": "0.88em",
				},
				".text_editor pre": {
					"font-family": 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Lucida Console", monospace',
					"background-color": theme.surface_container,
					border: `1px solid ${theme.outline_variant}`,
					padding: `${px(size.spacing_12)} ${px(14)}`,
					"border-radius": px(10),
					"overflow-x": "auto",
					margin: `${px(10)} 0`,
					"line-height": 1.5,
					"white-space": "pre-wrap",
				},
				".text_editor hr": {
					border: "none",
					"border-top": `1px solid ${theme.outline_variant}`,
					margin: `${px(size.spacing_16)} 0`,
				},
				".rich-text-link-popover": {
					padding: `${px(size.spacing_4)} ${px(10)}`,
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 8px 24px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)",
					gap: px(size.spacing_4),
					"z-index": 350,
				},
				".rich-text-link-popover-url": {
					"font-size": px(font_size.small + 1),
					"font-weight": 500,
					color: theme.primary,
					"text-decoration": "none",
					"max-width": "180px",
					"margin-right": px(size.spacing_4),
				},
				".rich-text-link-popover-url:hover": {
					"text-decoration": "underline",
				},
				".text_editor table": {
					"border-collapse": "collapse",
					"max-width": "100%",
					margin: `${px(10)} 0`,
				},
				".text_editor td, .text_editor th": {
					border: `1px solid ${theme.outline_variant}`,
					padding: `${px(size.spacing_8)} ${px(10)}`,
					"min-width": px(36),
				},
				".text_editor th": {
					"font-weight": 600,
					"text-align": "left",
				},
				".text_editor img": {
					"max-width": "100%",
					height: "auto",
					"border-radius": px(size.radius_4),
					cursor: "pointer",
				},
				".text_editor figure": {
					margin: `${px(size.spacing_8)} 0`,
					display: "inline-block",
					"max-width": "100%",
				},
				".text_editor figcaption": {
					"font-size": "0.88em",
					color: theme.on_surface_variant,
					"margin-top": px(size.spacing_4),
					"text-align": "center",
				},
				".rich-text-table-picker": {
					padding: px(10),
				},
				".rich-text-table-picker-label": {
					"margin-bottom": px(size.spacing_8),
					"font-weight": 500,
					color: theme.on_surface_variant,
				},
				".rich-text-table-grid": {
					display: "grid",
					"grid-template-columns": "repeat(6, 1fr)",
					gap: px(size.spacing_4),
				},
				".rich-text-table-cell": {
					width: px(22),
					height: px(22),
					padding: 0,
					border: `1px solid ${theme.outline_variant}`,
					"border-radius": px(size.radius_4),
					"background-color": theme.surface,
					cursor: "pointer",
					transition: "background-color 100ms ease, border-color 100ms ease",
				},
				".rich-text-table-cell.active": {
					"background-color": theme.primary_container,
					"border-color": theme.primary,
				},
				".rich-text-table-resize-guide": {
					position: "fixed",
					"pointer-events": "none",
					"background-color": theme.primary,
					opacity: 0.75,
					"z-index": 350,
				},
				".rich-text-table-resize-guide-col": {
					width: "2px",
					"margin-left": "-1px",
				},
				".rich-text-table-resize-guide-row": {
					height: "2px",
					"margin-top": "-1px",
				},
				".rich-text-image-popover": {
					padding: `${px(size.spacing_4)} ${px(size.spacing_8)}`,
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 8px 24px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)",
					gap: px(2),
					"z-index": 350,
				},
				".rich-text-image-size-btn": {
					height: px(component_size.button_height_compact),
					padding: `0 ${px(size.spacing_8)}`,
					"border-radius": px(size.radius_8),
					"font-size": px(font_size.small),
					"font-weight": 500,
					color: theme.on_surface,
				},
				".rich-text-image-size-btn.selected": {
					background: theme.primary_container,
					color: theme.on_primary_container,
				},
				".rich-text-image-resize-box": {
					position: "fixed",
					"pointer-events": "none",
					border: `2px solid ${theme.primary}`,
					"border-radius": px(size.radius_4),
					"box-sizing": "border-box",
					"z-index": 349,
				},
				".rich-text-image-resize-handle": {
					position: "absolute",
					width: px(12),
					height: px(12),
					"border-radius": px(3),
					"background-color": theme.primary,
					border: "2px solid #ffffff",
					"box-shadow": "0 1px 4px rgba(0, 0, 0, 0.3)",
					"pointer-events": "auto",
					"touch-action": "none",
				},
				".rich-text-image-resize-handle-nw": {
					top: px(-6),
					left: px(-6),
					cursor: "nwse-resize",
				},
				".rich-text-image-resize-handle-ne": {
					top: px(-6),
					right: px(-6),
					cursor: "nesw-resize",
				},
				".rich-text-image-resize-handle-sw": {
					bottom: px(-6),
					left: px(-6),
					cursor: "nesw-resize",
				},
				".rich-text-image-resize-handle-se": {
					right: px(-6),
					bottom: px(-6),
					cursor: "nwse-resize",
				},
				".rich-text-image-resize-badge": {
					position: "absolute",
					right: px(6),
					bottom: px(6),
					padding: `${px(2)} ${px(6)}`,
					"border-radius": px(6),
					"background-color": "rgba(18, 18, 18, 0.82)",
					color: "#ffffff",
					"font-size": px(11),
					"font-weight": 500,
					"font-variant-numeric": "tabular-nums",
					"white-space": "nowrap",
				},
				".rich-text-selection-toolbar": {
					padding: px(size.spacing_4),
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 10px 28px rgba(0, 0, 0, 0.18), 0 2px 6px rgba(0, 0, 0, 0.08)",
					gap: px(2),
					"z-index": 350,
				},
				".rich-text-bubble-btn": {
					display: "inline-flex",
					"align-items": "center",
					"justify-content": "center",
					width: px(30),
					height: px(30),
					padding: 0,
					"border-radius": px(size.radius_8),
					color: theme.on_surface,
					transition: "background-color 120ms ease",
				},
				".rich-text-bubble-btn.selected": {
					background: theme.primary_container,
					color: theme.on_primary_container,
				},
				".rich-text-bubble-btn.selected svg": {
					fill: `${theme.on_primary_container} !important`,
				},
				".rich-text-slash-menu": {
					padding: px(size.spacing_4),
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 10px 28px rgba(0, 0, 0, 0.18), 0 2px 6px rgba(0, 0, 0, 0.08)",
					"max-height": px(288),
					"overflow-y": "auto",
					"z-index": 350,
				},
				".rich-text-slash-item": {
					width: "100%",
					padding: `${px(6)} ${px(8)}`,
					"border-radius": px(size.radius_8),
					gap: px(10),
					"text-align": "left",
					cursor: "pointer",
					color: theme.on_surface,
					"font-size": px(font_size.small + 1),
					transition: "background-color 100ms ease",
				},
				".rich-text-slash-item.selected": {
					background: theme.primary_container,
					color: theme.on_primary_container,
				},
				".rich-text-slash-badge": {
					display: "inline-flex",
					"align-items": "center",
					"justify-content": "center",
					width: px(26),
					height: px(24),
					"border-radius": px(6),
					"background-color": theme.surface_container,
					border: `1px solid ${theme.outline_variant}`,
					"font-size": px(11),
					"font-weight": 600,
					"flex-shrink": 0,
				},
				".rich-text-slash-item.selected .rich-text-slash-badge": {
					"background-color": theme.surface,
					color: theme.on_surface,
				},
				".rich-text-slash-label": {
					"font-weight": 500,
					"min-width": 0,
				},
				".rich-text-table-popover": {
					padding: `${px(size.spacing_4)} ${px(6)}`,
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 8px 24px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)",
					gap: px(2),
					"overflow-x": "auto",
					"z-index": 348,
				},
				".rich-text-table-bar-btn": {
					height: px(28),
					padding: `0 ${px(8)}`,
					"border-radius": px(size.radius_8),
					"font-size": px(12),
					"font-weight": 500,
					color: theme.on_surface,
					"white-space": "nowrap",
				},
				".rich-text-table-bar-btn.selected": {
					background: theme.primary_container,
					color: theme.on_primary_container,
				},
				".rich-text-table-swatches": {
					gap: px(4),
					padding: `0 ${px(4)}`,
				},
				".rich-text-table-swatch": {
					width: px(16),
					height: px(16),
					padding: 0,
					"border-radius": "50%",
					border: `1px solid ${theme.outline_variant}`,
					cursor: "pointer",
					transition: "transform 100ms ease",
				},
				".rich-text-table-swatch:hover": {
					transform: "scale(1.15)",
				},
				".rich-text-table-swatch.selected": {
					"box-shadow": `0 0 0 2px ${theme.primary}`,
				},
				".rich-text-table-swatch-clear": {
					background: `linear-gradient(135deg, ${theme.surface} 42%, ${theme.error} 48%, ${theme.error} 52%, ${theme.surface} 58%)`,
				},
				".rich-text-emoji-picker": {
					padding: px(10),
				},
				".rich-text-emoji-search": {
					width: "100%",
					"box-sizing": "border-box",
					padding: `${px(7)} ${px(10)}`,
					"margin-bottom": px(size.spacing_8),
					border: `1px solid ${theme.outline_variant}`,
					"border-radius": px(size.radius_8),
					"background-color": theme.surface,
					color: theme.on_surface,
					"font-size": px(font_size.small + 1),
					outline: "none",
					transition: "border-color 140ms ease",
				},
				".rich-text-emoji-search:focus": {
					"border-color": theme.primary,
				},
				".rich-text-emoji-tabs": {
					display: "flex",
					gap: px(2),
					"margin-bottom": px(size.spacing_8),
					"border-bottom": `1px solid ${theme.outline_variant}`,
					"padding-bottom": px(size.spacing_4),
					"overflow-x": "auto",
				},
				".rich-text-emoji-tab": {
					flex: "1 1 auto",
					"min-width": px(28),
					height: px(28),
					"border-radius": px(size.radius_8),
					"font-size": px(15),
					cursor: "pointer",
				},
				".rich-text-emoji-grid": {
					display: "grid",
					"grid-template-columns": "repeat(8, 1fr)",
					gap: px(2),
					"max-height": px(224),
					"overflow-y": "auto",
				},
				".rich-text-emoji-btn": {
					width: px(36),
					height: px(34),
					"border-radius": px(6),
					"font-size": px(19),
					cursor: "pointer",
					transition: "transform 100ms ease, background-color 120ms ease",
				},
				".rich-text-emoji-btn:hover": {
					transform: "scale(1.15)",
				},
				".rich-text-emoji-footer": {
					"margin-top": px(size.spacing_8),
					"padding-top": px(size.spacing_8),
					"border-top": `1px solid ${theme.outline_variant}`,
				},
				".rich-text-emoji-skin-label": {
					color: theme.on_surface_variant,
				},
				".rich-text-emoji-skin-tones": {
					gap: px(5),
				},
				".rich-text-emoji-skin-dot": {
					width: px(16),
					height: px(16),
					padding: 0,
					"border-radius": "50%",
					border: `1px solid ${theme.outline_variant}`,
					cursor: "pointer",
					transition: "transform 100ms ease",
				},
				".rich-text-emoji-skin-dot:hover": {
					transform: "scale(1.18)",
				},
				".rich-text-emoji-skin-dot.selected": {
					"box-shadow": `0 0 0 2px ${theme.primary}`,
				},
				".rich-text-emoji-autocomplete": {
					padding: px(size.spacing_4),
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 8px 24px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)",
					"max-height": px(264),
					"overflow-y": "auto",
					"z-index": 350,
				},
				".rich-text-emoji-autocomplete-item": {
					width: "100%",
					padding: `${px(6)} ${px(8)}`,
					"border-radius": px(size.radius_8),
					gap: px(size.spacing_8),
					"text-align": "left",
					cursor: "pointer",
					color: theme.on_surface,
					"font-size": px(font_size.small + 1),
					transition: "background-color 100ms ease",
				},
				".rich-text-emoji-autocomplete-item.selected": {
					background: theme.primary_container,
					color: theme.on_primary_container,
				},
				".rich-text-emoji-autocomplete-char": {
					"font-size": px(17),
					"line-height": 1,
					"flex-shrink": 0,
				},
				".rich-text-emoji-autocomplete-code": {
					"font-family": "monospace",
					"font-size": px(font_size.small),
					"font-weight": 500,
					"flex-shrink": 0,
				},
				".rich-text-emoji-autocomplete-name": {
					color: theme.on_surface_variant,
					"font-size": px(font_size.small),
					"min-width": 0,
					"margin-left": "auto",
				},
				".rich-text-emoji-autocomplete-item.selected .rich-text-emoji-autocomplete-name": {
					color: theme.on_primary_container,
					opacity: 0.85,
				},
				".rich-text-find-bar": {
					display: "flex",
					"flex-direction": "column",
					gap: px(6),
					padding: `${px(size.spacing_8)} ${px(10)}`,
					"margin-top": px(size.spacing_8),
					"margin-bottom": px(size.spacing_4),
					"background-color": theme.surface_container,
					border: `1px solid ${theme.outline_variant}`,
					"border-radius": px(size.radius_12),
					"flex-shrink": 0,
				},
				".rich-text-find-overlay": {
					padding: px(size.spacing_4),
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
					"box-shadow": "0 8px 24px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)",
					"z-index": 350,
				},
				".rich-text-find-overlay .rich-text-find-bar": {
					"margin-top": 0,
					"margin-bottom": 0,
					border: "none",
					"background-color": "transparent",
				},
				".rich-text-find-row": {
					display: "flex",
					"align-items": "center",
					gap: px(size.spacing_4),
				},
				".rich-text-find-input": {
					flex: "1 1 auto",
					"min-width": 0,
					padding: `${px(6)} ${px(10)}`,
					border: `1px solid ${theme.outline_variant}`,
					"border-radius": px(size.radius_8),
					"background-color": theme.surface,
					color: theme.on_surface,
					"font-size": px(font_size.small + 1),
					outline: "none",
					transition: "border-color 140ms ease",
				},
				".rich-text-find-input:focus": {
					"border-color": theme.primary,
				},
				".rich-text-find-count": {
					color: theme.on_surface_variant,
					"white-space": "nowrap",
					padding: `0 ${px(6)}`,
					"font-variant-numeric": "tabular-nums",
				},
				".rich-text-find-toggle, .rich-text-find-action": {
					height: px(component_size.button_height_compact),
					padding: `0 ${px(10)}`,
					"border-radius": px(size.radius_8),
					"font-size": px(font_size.small),
					"font-weight": 500,
					color: theme.on_surface,
					"white-space": "nowrap",
				},
				"::highlight(tuta-editor-find)": {
					"background-color": "rgba(255, 213, 79, 0.45)",
					color: "inherit",
				},
				"::highlight(tuta-editor-find-active)": {
					"background-color": "rgba(255, 143, 0, 0.65)",
					color: "inherit",
				},
				".rich-text-html-bar": {
					display: "flex",
					"align-items": "center",
					"justify-content": "space-between",
					padding: `${px(size.spacing_4)} ${px(size.spacing_8)}`,
					"border-bottom": `1px solid ${theme.outline_variant}`,
					color: theme.on_surface_variant,
				},
				".rich-text-html-action": {
					height: px(component_size.button_height_compact),
					padding: `0 ${px(10)}`,
					"border-radius": px(size.radius_8),
					"font-size": px(font_size.small),
					"font-weight": 500,
					color: theme.on_surface,
				},
				".large": {
					width: `${component_size.button_floating_size}px`,
					height: `${component_size.button_floating_size}px`,
					"max-width": `${component_size.button_floating_size}px`,
					"max-height": `${component_size.button_floating_size}px`,
				},
				// state-bg is a simulation of a "state layer" from Material but without an additional layer
				// We don't exactly follow transparency for it because we combine transparency with light grey color which works well on both light and dark themes
				".state-bg": {
					background: "transparent",
					transition: "background 0.6s",
					// undoing our default button styling
					opacity: "1 !important",
				},
				".state-bg.selected": {
					background: theme.state_bg_active,
				},
				// Only enable hover for mouse and keyboard navigation (not touch) because
				// :hover will bet stuck after the touch on mobile.
				// Use :where() to not count towards specificity, otherwise this is more specific
				// than :active (which is unconditional
				":where(.mouse-nav) .state-bg:hover, :where(.keyboard-nav) .state-bg:hover": {
					background: theme.state_bg_hover,
					"transition-duration": ".3s",
				},
				":where(.keyboard-nav) .state-bg:focus": {
					background: theme.state_bg_focus,
					"transition-duration": ".3s",
				},
				".state-bg:active, .state-bg[pressed=true]": {
					background: theme.state_bg_active,
					"transition-duration": ".3s",
				},
				// State layer roughly like in Material 3.
				// Inserts a pseudoelement above the background but before the content with alpha.
				".state-bg-2": {
					// We have to position pseudoelement
					position: "relative",
				},
				".state-bg-2::before": {
					"background-color": `var(--state-bg-color, ${theme.on_surface})`,
					opacity: "0",
					transition: "opacity 0.6s",
					content: "''",
					display: "block",
					height: "100%",
					position: "absolute",
					width: "100%",
					// not adding these will position it relative to the inner side of the padding
					top: "0",
					left: "0",
				},
				":where(.mouse-nav) .state-bg-2:hover::before, :where(.keyboard-nav) .state-bg-2:hover::before": {
					"transition-duration": ".3s",
					opacity: "0.08",
				},
				":where(.keyboard-nav) .state-bg-2:focus::before": {
					"transition-duration": ".3s",
					opacity: "0.12",
				},
				".state-bg-2:active::before, .state-bg-2[pressed=true]:active::before": {
					"transition-duration": ".3s",
					opacity: "0.12",
				},
				".flash": {
					transition: `opacity ${DefaultAnimationTime}ms`,
				},
				".flash:active": {
					opacity: "0.4",
				},
				".disabled": {
					opacity: "0.7",
				},
				".translucent": {
					opacity: "0.4",
				},
				".opaque": {
					opacity: "1",
				},
				"@keyframes rotate-icon": {
					"0%": {
						transform: "rotate(0deg)",
					},
					"100%": {
						transform: "rotate(360deg)",
					},
				},
				// custom styling for views
				// the main view
				".main-view": {
					position: "absolute",
					top: 0,
					right: px(0),
					bottom: px(0),
					left: px(0),
					"overflow-x": "hidden",
				},
				".mlr-safe-inset": {
					"margin-right": "var(--safe-area-inset-right)",
					"margin-left": "var(--safe-area-inset-left)",
				},
				".plr-safe-inset": {
					"padding-right": "var(--safe-area-inset-right)",
					"padding-left": "var(--safe-area-inset-left)",
				},
				".mt-safe-inset": {
					"margin-top": "var(--safe-area-inset-top)",
				},
				".pb-safe-inset": {
					"padding-bottom": "var(--safe-area-inset-bottom)",
				},
				".mb-safe-inset": {
					"margin-bottom": "var(--safe-area-inset-bottom)",
				},
				".bottom-safe-inset": {
					bottom: "var(--safe-area-inset-bottom)",
				},
				// header
				".header-nav": {
					height: px(component_size.navbar_height),
					"background-color": theme.surface_container,
					"z-index": 2,
				},
				".bottom-nav": {
					/*
            this class is sometimes on a nav element, which has a default box-sizing
            to set all nav elements to border-box, we must make sure to not break any existing styling
            */
					"box-sizing": "border-box",
					"border-top": `1px solid ${theme.outline_variant}`,
					"padding-top": "2px",
					background: theme.surface,
					"padding-bottom": "var(--safe-area-inset-bottom)",
					"z-index": 2,
				},
				".notification-overlay-content": {
					"margin-left": px(size.spacing_16),
					"margin-right": px(size.spacing_16),
					"padding-top": px(size.spacing_16),
				},
				".logo-circle": {
					width: px(component_size.button_icon_bg_size),
					height: px(component_size.button_icon_bg_size),
					"border-radius": "50%",
					overflow: "hidden",
				},
				".dot": {
					width: px(component_size.dot_size),
					height: px(component_size.dot_size),
					"border-radius": "50%",
					overflow: "hidden",
					"margin-top": px(6),
				},
				".news-button": {
					position: "relative",
				},
				".logo-text": {
					height: px(component_size.header_logo_height),
					width: px(128),
				},
				".logo-height": {
					height: px(component_size.header_logo_height),
				},
				".logo-height > svg, .logo-height > img": {
					height: px(component_size.header_logo_height),
				},
				".custom-logo": {
					width: px(200),
					"background-repeat": "no-repeat",
					"background-size": "auto 100%",
				},
				".nav-bar-spacer": {
					width: "0px",
					height: "22px",
					"margin-left": "2px",
					"border-color": theme.outline_variant,
					"border-width": "1px",
					"border-style": "solid",
				},
				// dialogs
				".dialog": {
					"min-width": px(200),
				},
				".dialog-width-xl": {
					"max-width": px(1000),
				},
				".dialog-width-l": {
					"max-width": px(800),
				},
				".dialog-width-m": {
					"max-width": px(500),
				},
				".dialog-width-s": {
					"max-width": px(400),
				},
				".dialog-width-alert": {
					"max-width": px(350),
				},
				".dialog-header": {
					"border-bottom": `1px solid ${theme.outline_variant}`,
					height: rem(2.81),
				},
				".dialog-header-line-height": {
					"line-height": rem(component_size.button_height_em),
				},
				".dialog-progress": {
					"text-align": "center",
					padding: px(size.spacing_24),
					width: `calc(100% - ${2 * size.spacing_12}px)`,
				},
				".faq-items img": {
					"max-width": "100%",
					height: "auto",
				},
				".dialog-container": position_absolute(component_size.button_height + 1, 0, 0, 0),
				".dialog-contentButtonsBottom": {
					padding: `0 ${px(size.spacing_24)} ${px(size.spacing_16)} ${px(size.spacing_24)}`,
				},
				".dialog-img": {
					width: px(150),
					height: "auto",
				},
				".dialog-buttons": {
					"border-top": `1px solid ${theme.outline_variant}`,
				},
				".dialog-buttons > button": {
					flex: "1",
				},
				".dialog-buttons > button:not(:first-child)": {
					"border-left": `1px solid ${theme.outline_variant}`,
					"margin-left": "0",
				},
				".dialog-height-small": {
					"min-height": "65vh",
				},
				".dialog-max-height": {
					"max-height": "calc(100vh - 100px)",
				},
				".dialog-full-height": {
					height: "100vh",
				},
				// mail folder view column
				" .folder-column": {
					height: "100%",
					"padding-top": "var(--safe-area-inset-top)",
				},
				".list-border-right": {
					"border-right": `1px solid ${theme.outline_variant}`,
				},
				".column-resize-padding": {
					// prevent overlap of scrollbar with resize element
					"padding-right": px(layout_size.column_resize_element_width),
				},
				".folders": {
					"margin-bottom": px(12),
				},
				".folder-row": {
					"align-items": "center",
					position: "relative",
				},
				".template-list-row": {
					"border-left": px(size.radius_4) + " solid transparent",
					"align-items": "center",
					position: "relative",
				},
				".counter-badge": {
					"padding-left": px(4),
					"padding-right": px(4),
					"border-radius": px(8),
					"line-height": rem(font_size.base_em),
					"font-size": rem(font_size.small_em),
					"font-weight": "bold",
					"min-width": px(16),
					"min-height": px(16),
					"text-align": "center",
				},
				".row-selected": {
					"border-color": `${theme.primary} !important`,
					color: `${theme.primary}`,
				},
				".hoverable-list-item:hover": {
					"border-color": `${theme.primary} !important`,
					color: `${theme.primary}`,
				},
				".expander": {
					height: px(component_size.button_height),
					"min-width": px(component_size.button_height),
				},
				// mail view editor
				".mail-viewer-firstLine": {
					"pading-top": px(10),
				},
				".hide-outline": {
					outline: "none",
				},
				".nofocus:focus": {
					outline: "none",
				},
				".input::placeholder": {
					color: theme.on_surface_variant,
				},
				"blockquote.tutanota_quote, blockquote[type=cite]": {
					"border-left": `1px solid ${theme.primary}`,
					"padding-left": px(size.spacing_12),
					"margin-left": px(0),
					"margin-right": px(0),
				},
				".tutanota-placeholder": {
					"max-width": "100px !important",
					"max-height": "100px !important",
				},
				".MsoNormal": {
					margin: 0,
				},
				// list
				".list": {
					overflow: "hidden",
					"list-style": "none",
					margin: 0,
					padding: 0,
				},
				".list-row": {
					position: "absolute",
					left: 0,
					right: 0,
				},
				".odd-row": {
					"background-color": theme.surface,
				},
				".list-loading": {
					bottom: 0,
				},
				".teamLabel": {
					color: theme.on_primary,
					"background-color": theme.primary,
				},
				".ion": {
					display: "inline-block",
					"font-family": "'Ionicons'",
					speak: "none",
					"font-style": "normal",
					"font-weight": "normal",
					"font-variant": "normal",
					"text-transform": "none",
					"text-rendering": "auto",
					"line-height": "1",
					"-webkit-font-smoothing": "antialiased",
					"-moz-osx-font-smoothing": "grayscale",
				},
				".badge-line-height": {
					"line-height": rem(size.core_18_em),
				},
				".list-font-icons": {
					"letter-spacing": "1px",
					"text-align": "right",
					"margin-right": "-3px",
					"font-size": rem(size.core_18_em),
				},
				".monospace": {
					"font-family": '"Lucida Console", Monaco, monospace',
				},
				".hidden": {
					visibility: "hidden",
				},
				// action bar
				".action-bar": {
					width: "initial",
					"margin-left": "auto",
				},
				".ml-between-4 > :not(:first-child)": {
					"margin-left": px(size.spacing_4),
				},
				".ml-between-8 > :not(:first-child)": {
					"margin-left": px(size.spacing_8),
				},
				".mt-between-4 > :not(:first-child)": {
					"margin-top": px(size.spacing_4),
				},
				".mr-between-8 > :not(:last-child)": {
					"margin-right": px(size.spacing_8),
				},
				// dropdown
				".dropdown-panel": {
					position: "absolute",
					width: 0,
					height: 0,
					overflow: "hidden", // while the dropdown is slided open we do not want to show the scrollbars. overflow-y is later overwritten to show scrollbars if necessary
					"border-radius": px(size.radius_12),
					border: `1px solid ${theme.outline_variant}`,
				},
				".dropdown-panel-scrollable": {
					position: "absolute",
					"overflow-x": "hidden",
					"overflow-y": "auto",
					"z-index": 999,
				},
				".dropdown-panel.fit-content, .dropdown-panel.fit-content .dropdown-content": {
					"min-width": "fit-content",
				},
				".dropdown-content, .dropdown-content > *": {
					width: "100%",
				},
				".dropdown-shadow": {
					"box-shadow": "0 10px 28px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)",
				},
				".minimized-shadow": {
					// shadow params: 1.offset-x 2.offset-y 3.blur 4.spread 5.color
					"box-shadow": boxShadowMedium,
				},
				//dropdown filter bar
				".dropdown-bar": {
					"border-style": "solid",
					"border-width": "0px 0px 1px 0px",
					"border-color": theme.outline,
					"padding-bottom": "1px",
					"z-index": 1,
					"border-radius": `${size.radius_8}px ${size.radius_8}px 0 0`,
					color: theme.on_surface,
				},
				".dropdown-bar:focus": {
					"border-style": "solid",
					"border-width": "0px 0px 2px 0px",
					"border-color": `${theme.primary}`,
					"padding-bottom": "0px",
				},
				".dropdown-button": {
					height: px(component_size.button_height),
					"padding-left": px(size.spacing_16),
					"padding-right": px(size.spacing_16),
					transition: "background-color 120ms ease, color 120ms ease",
				},
				".dropdown-button.selected": {
					"background-color": theme.primary_container,
					color: theme.on_primary_container,
					"font-weight": 500,
				},
				"button, .nav-button": {
					border: 0,
					cursor: "pointer",
					overflow: "hidden",
					"white-space": "nowrap",
					margin: 0,
					// for safari
					"flex-shrink": 0,
					"-webkit-tap-highlight-color": "rgba(255, 255, 255, 0)",
				},
				".nav-button:hover": !EnvProvider.get().isApp()
					? {
							// "text-decoration": "underline",
							// opacity: 0.7,
						}
					: {},
				".nav-button:focus": ClientDetector.get().isDesktopDevice()
					? {
							// "text-decoration": "underline",
							// opacity: 0.7,
						}
					: {},
				"button:focus, button:hover": ClientDetector.get().isDesktopDevice()
					? {
							opacity: 0.7,
						}
					: {},
				".button-icon": {
					width: px(component_size.button_icon_bg_size),
					height: px(component_size.button_icon_bg_size),
					"border-radius": px(component_size.button_icon_bg_size),
					"min-width": px(component_size.button_icon_bg_size),
				},
				".login": {
					width: "100%",
					"border-radius": px(size.radius_8),
				},
				".small-login-button": {
					width: "260px",
				},
				".button-content": {
					height: px(component_size.button_height),
					"min-width": px(component_size.button_height),
				},
				".text-bubble": {
					"padding-top": px(size.spacing_24),
				},
				".bubble": {
					"border-radius": px(size.radius_8),
					"background-color": theme.surface_container_high,
					color: theme.on_surface,
				},
				".keyword-bubble": {
					"max-width": "300px",
					"border-radius": px(size.radius_8),
					"margin-bottom": px(size.spacing_8 / 2),
					"margin-right": px(size.spacing_8 / 2),
					"background-color": theme.surface_container_high,
					color: theme.on_surface,
					padding: `${px(size.spacing_8 / 2)} ${px(size.spacing_8)} ${px(size.spacing_8 / 2)} ${px(size.spacing_8)}`,
				},
				".keyword-bubble-no-padding": {
					"max-width": "300px",
					"border-radius": px(size.radius_8),
					margin: px(size.spacing_8 / 2),
					"background-color": theme.surface_container_high,
					color: theme.on_surface,
				},
				".bubble-color": {
					"background-color": theme.surface_container_high,
					color: theme.on_surface,
				},
				mark: {
					"background-color": theme.primary,
					color: theme.on_primary,
				},
				".segmentControl": {
					// same border as for bubble buttons
					"border-top": `${px((component_size.button_height - component_size.button_height_bubble) / 2)} solid transparent`,
					"border-bottom": `${px((component_size.button_height - component_size.button_height_bubble) / 2)} solid transparent`,
				},
				".segmentControl-border": {
					border: `1px solid ${theme.outline}`,
					padding: "1px",
				},
				".segmentControl-border-active": {
					border: `2px solid ${theme.primary}`,
					color: theme.primary,
					"font-weight": "bold",
					padding: "2px",
				},
				".segmentControlItem": {
					cursor: "pointer",
					background: "transparent",
				},
				".segmentControlItem:last-child": {
					"border-bottom-right-radius": px(size.radius_4),
					"border-top-right-radius": px(size.radius_4),
				},
				".segmentControlItem:first-child": {
					"border-bottom-left-radius": px(size.radius_4),
					"border-top-left-radius": px(size.radius_4),
				},

				// IconSegmentControl
				".icon-segment-control": {
					"border-radius": px(size.radius_8),
				},
				".icon-segment-control-item": {
					// Make thin border between items via border-right
					"border-top": `1px solid ${theme.outline_variant}`,
					"border-bottom": `1px solid ${theme.outline_variant}`,
					"border-right": `0.5px solid ${theme.outline_variant}`,
					width: px(component_size.icon_segment_control_button_width),
					height: px(component_size.icon_segment_control_button_height),
					cursor: "pointer",
					background: "transparent",
				},
				".icon-segment-control-item[active]": {
					background: theme.secondary_container,
					color: theme.on_secondary_container,
					"transition-duration": ".3s",
				},
				".icon-segment-control-item:first-child": {
					"border-bottom-left-radius": px(size.radius_8),
					"border-top-left-radius": px(size.radius_8),
					"border-left": `1px solid ${theme.outline_variant}`,
				},
				".icon-segment-control-item:last-child": {
					"border-bottom-right-radius": px(size.radius_8),
					"border-top-right-radius": px(size.radius_8),
					"border-right": `1px solid ${theme.outline_variant}`,
				},
				".onboarding-logo": {
					width: "fit-content",
					height: px(160),
					"max-width": "100%",
					overflow: "hidden",
				},
				".onboarding-logo > svg, .onboarding-logo > .dynamic-color-svg-wrapper, .onboarding-logo > .dynamic-color-svg-wrapper > svg": {
					width: "fit-content",
					height: "100%",
					"max-width": "100%",
				},
				".onboarding-logo-large": {
					width: "fit-content",
					// This value brings the bottom of the illustration inline with the first button on the notifications page
					height: px(222),
					"max-width": "100%",
					overflow: "hidden",
				},
				".onboarding-logo-large > svg, .onboarding-logo-large > .dynamic-color-svg-wrapper, .onboarding-logo-large > .dynamic-color-svg-wrapper > svg":
					{
						width: "fit-content",
						height: "100%",
						"max-width": "100%",
					},
				"settings-illustration-large, .settings-illustration-large > svg": {
					width: "full-width",
					height: "fit-content",
				},
				// contact
				".wrapping-row": {
					display: "flex",
					"flex-flow": "row wrap",
					"margin-right": px(-size.spacing_24),
				},
				".wrapping-row > *": {
					flex: "1 0 40%",
					"margin-right": px(size.spacing_24),
					"min-width": px(200), // makes sure the row is wrapped with too large content
				},
				".non-wrapping-row": {
					display: "flex",
					"flex-flow": "row",
					"margin-right": px(-size.spacing_24),
				},
				".non-wrapping-row > *": {
					flex: "1 0 40%",
					"margin-right": px(size.spacing_24),
				},
				// text input field
				".inputWrapper": {
					flex: "1 1 auto",
					background: "transparent",
					overflow: "hidden",
				},
				// textarea
				".input, .input-area": {
					display: "block",
					resize: "none",
					border: 0,
					padding: 0,
					margin: 0,
					// for safari browser
					background: "transparent",
					width: "100%",
					overflow: "hidden",
					color: theme.on_surface,
				},
				".input-no-clear::-ms-clear": {
					// remove the clear (x) button from edge input fields
					display: "none",
				},
				".resize-none": {
					resize: "none",
				},
				// table
				".table": {
					"border-collapse": "collapse",
					"table-layout": "fixed",
					width: "100%",
				},
				".table-header-border tr:first-child": {
					"border-bottom": `1px solid ${theme.outline_variant}`,
				},
				".table td": {
					"vertical-align": "middle",
				},
				td: {
					padding: 0,
				},
				".column-width-small": {
					width: px(layout_size.column_width_s_desktop),
				},
				".column-width-largest": {},
				".buyOptionBox": {
					position: "relative",
					display: "inline-block",
					border: `1px solid ${theme.outline}`,
					width: "100%",
					padding: px(10),
				},
				".buyOptionBox-v2": {
					position: "relative",
					display: "flex",
					transition: "scale 300ms",
					"flex-direction": "column",
					width: "50%",
				},
				".plans-grid": {
					display: "grid",
					"grid-template-columns": "1fr",
					"grid-auto-flow": "column",
					"grid-template-rows": "auto 1fr",
				},
				"@media (max-width: 992px)": {
					".plans-grid": {
						"grid-template-rows": "auto 1fr auto 1fr",
					},
					".plans-grid > div:nth-child(3), .plans-grid > div:nth-child(4)": {
						order: 1,
					},
					".plans-grid > div:nth-child(5), .plans-grid > div:nth-child(6)": {
						"grid-column": "1 / 3",
						"justify-self": "center",
					},
					".plans-grid > div:nth-child(5)": {
						"grid-row-start": 3,
					},
					".plans-grid > div:nth-child(6)": {
						"grid-row-start": 4,
					},
				},
				"@media (max-width: 600px)": {
					".plans-grid": {
						"grid-template-rows": "auto min-content auto min-content auto min-content",
					},
					".plans-grid > div:nth-child(3), .plans-grid > div:nth-child(4)": {
						order: "unset",
					},
					".plans-grid > div:nth-child(5), .plans-grid > div:nth-child(6)": {
						"grid-column": "unset",
					},
					".plans-grid > div:nth-child(5)": {
						"grid-row-start": "unset",
					},
					".plans-grid > div:nth-child(6)": {
						"grid-row-start": "unset",
					},
				},
				".buyOptionBox.active": {
					border: `1px solid ${theme.primary}`,
				},
				".buyOptionBox.highlighted": {
					border: `5px solid ${theme.primary}`,
					padding: px(6),
				},
				".info-badge": {
					"border-radius": px(8),
					"line-height": rem(font_size.base_em),
					"font-size": rem(font_size.small_em),
					"font-weight": "bold",
					width: rem(font_size.base_em),
					height: rem(font_size.base_em),
					"text-align": "center",
					color: "white",
					background: theme.on_surface_variant,
				},
				".tooltip": {
					position: "relative",
					display: "inline-block",
				},
				".tooltip .tooltiptext": {
					visibility: "hidden",
					"background-color": theme.on_surface_variant,
					color: theme.surface,
					"text-align": "center",
					padding: "5px 5px",
					"border-radius": px(6),
					position: "absolute",
					"z-index": 1,
					top: "150%",
					left: "50%",
				},
				/* we're selecting every element that's after a summary tag and is inside an opened details tag */
				"details[open] summary ~ *": {
					animation: "expand .2s ease-in-out",
				},
				".expand": {
					animation: "expand .2s ease-in-out",
				},
				"@keyframes expand": {
					"0%": {
						opacity: 0,
						"margin-top": "-10px",
						height: "0%",
					},
					"100%": {
						opacity: 1,
						"margin-top": px(0),
						height: "100%",
					},
				},
				".info-badge:active": {
					background: theme.on_surface,
				},
				".tooltip:hover .tooltiptext, .tooltip[expanded=true] .tooltiptext": {
					visibility: "visible",
				},
				".ribbon-horizontal": {
					position: "absolute",
					"margin-bottom": "80px",
					background: theme.primary,
					top: "69px",
					left: "-6px",
					right: "-6px",
					color: theme.surface,
				},
				".ribbon-horizontal.nota": {
					background: theme.tuta_color_nota,
				},
				".ribbon-go-european": {
					background: goEuropeanBlue,
					color: "#ffffff",
					height: "27px",
					display: "flex",
				},
				".ribbon-horizontal:after": {
					content: '""',
					position: "absolute",
					height: 0,
					width: 0,
					"border-left": `6px solid ${theme.primary}`,
					"border-bottom": "6px solid transparent",
					bottom: "-6px",
					right: 0,
				},
				".ribbon-go-european:after": {
					"border-left": `6px solid ${goEuropeanBlue} !important`,
				},
				".ribbon-go-european:before": {
					"border-right": `6px solid ${goEuropeanBlue} !important`,
				},
				".ribbon-horizontal.nota:after": {
					"border-left": `6px solid ${theme.tuta_color_nota}`,
				},
				".ribbon-horizontal:before": {
					content: '""',
					position: "absolute",
					height: 0,
					width: 0,
					"border-right": `6px solid ${theme.primary}`,
					"border-bottom": "6px solid transparent",
					bottom: "-6px",
					left: 0,
				},
				".ribbon-horizontal.nota:before": {
					"border-right": `6px solid ${theme.tuta_color_nota}`,
				},
				// calendar
				".flex-end-on-child .button-content": {
					"align-items": "flex-end !important",
				},
				".calendar-checkbox": {
					height: px(22),
					width: px(22),
					"border-width": "1.5px",
					"border-style": "solid",
					"border-radius": "2px",
				},
				".checkbox-override": {
					appearance: "none",
					font: "inherit",
					margin: px(0),
					"margin-right": px(5),
					position: "relative",
					bottom: px(-2),
				},
				".checkbox": {
					appearance: "none",
					// reset browser style
					margin: "0",
					display: "block",
					width: rem(component_size.checkbox_size_em),
					height: rem(component_size.checkbox_size_em),
					"min-width": rem(component_size.checkbox_size_em),
					"min-height": rem(component_size.checkbox_size_em),
					border: `${px(component_size.checkbox_border_size)} solid ${theme.outline}`,
					"border-radius": "3px",
					position: "relative",
					transition: `border ${DefaultAnimationTime}ms cubic-bezier(.4,.0,.23,1)`,
					opacity: "0.8",
				},
				".checkbox:hover": {
					opacity: "1",
				},
				".checkbox:checked": {
					border: `7px solid ${theme.primary}`,
					opacity: "1",
				},
				".checkbox:checked:after": {
					display: "inline-flex",
				},
				".checkbox:after": {
					"font-family": "'Ionicons'",
					content: `'${FontIcons.CheckboxCheckmark}'`,
					position: "absolute",
					display: "none",
					"font-size": rem(font_size.small_em),
					// related to border width
					top: "-6px",
					left: "-6px",
					right: 0,
					bottom: 0,
					"line-height": rem(font_size.small_em),
					color: theme.surface,
					"align-items": "center",
					width: rem(font_size.small_em),
					height: rem(font_size.small_em),
				},
				".checkbox:before": {
					content: "''",
					position: "absolute",
					width: "30px",
					height: "30px",
					// position relative to the inner size of checkbox (inside the border)
					top: "-10px",
					left: "-10px",
					"border-radius": px(size.radius_8),
					// position is relate to padding and we animate padding so to keep the checkbox in place we also animate position so it looks like it doesn't move
					transition: `all ${DefaultAnimationTime}ms cubic-bezier(.4,.0,.23,1)`,
				},
				".checkbox:checked:before": {
					// position relative to the inner size of the checkbox (inside the border) and selected checkbox has border 50%
					top: "-15px",
					left: "-15px",
				},
				".checkbox:hover:before": {
					background: theme.state_bg_hover,
				},
				".checkbox:active:before": {
					background: theme.state_bg_active,
				},
				".list-checkbox": {
					opacity: "0.4",
				},
				".alternate-background": {
					background: `${theme.surface_container} !important`,
				},
				".surface-background": {
					background: `${theme.surface} !important`,
				},
				".calendar-day:hover": {
					background: theme.surface_container,
				},
				".calendar-column-border": {
					"border-right": `1px solid ${theme.outline_variant}`,
				},
				".calendar-column-border:nth-child(7)": {
					"border-right": "none",
				},
				".calendar-day": {
					"border-top": `1px solid ${theme.outline_variant}`,
					transition: "background 0.4s",
					background: theme.surface,
				},
				".cursor-pointer": {
					cursor: "pointer",
				},
				".calendar-day-indicator": {
					// overridden for mobile
					"line-height": rem(layout_size.calendar_days_header_height_em),
					"text-align": "center",
					"font-size": rem(font_size.smaller_em),
				},
				".calendar-day .calendar-day-indicator:hover": {
					background: theme.surface_container,
					opacity: 0.7,
				},
				".calendar-day-number": {
					margin: "3px auto",
					width: rem(1.375),
				},
				".calendar-event": {
					"border-radius": px(4),
					border: ` ${layout_size.calendar_event_border}px solid ${theme.surface}`,
					"padding-left": "4px",
					"font-weight": "600",
					"box-sizing": "content-box",
				},
				".calendar-current-day-circle": {
					"background-color": theme.primary,
				},
				".calendar-current-day-circle-small": {
					"background-color": theme.primary,
				},
				".calendar-selected-day-circle": {
					"background-color": theme.secondary_container,
				},
				".weekday-button-unselected-circle": {
					border: `${px(1)} solid ${theme.primary}`,
				},
				".weekday-button-unselected-text": {
					color: theme.primary,
				},
				".weekday-selector": {
					margin: `${px(size.spacing_8)} 0`,
					height: "44px",
				},
				".calendar-current-day-text": {
					color: theme.on_primary,
					"font-weight": "bold",
				},
				".calendar-current-day-text-small": {
					color: theme.on_primary,
					"font-weight": "bold",
				},
				".calendar-selected-day-text": {
					color: theme.on_secondary_container,
					"font-weight": "bold",
				},
				".animation-reverse": {
					"animation-direction": "reverse",
				},
				".slide-bottom": {
					"animation-name": "slideFromBottom",
					"animation-iteration-count": 1,
					"animation-timing-function": "ease-in",
					"animation-duration": "100ms",
				},
				"@keyframes slideFromBottom": {
					"0%": {
						translate: "0 100%",
					},
					"100%": {
						translate: "0 0",
					},
				},
				".slide-top": {
					"animation-name": "slideFromTop",
					"animation-iteration-count": 1,
					"animation-timing-function": "ease-in",
					"animation-duration": "100ms",
				},
				"@keyframes slideFromTop": {
					"0%": {
						translate: "0 -100%",
					},
					"100%": {
						translate: "0 0",
					},
				},
				".fade-in": {
					opacity: 1,
					"animation-name": "fadeInOpacity",
					"animation-iteration-count": 1,
					"animation-timing-function": "ease-in",
					"animation-duration": "200ms",
				},
				"@keyframes fadeInOpacity": {
					"0%": {
						opacity: 0,
					},
					"100%": {
						opacity: 1,
					},
				},
				".calendar-bubble-more-padding-day .calendar-event": {
					border: `1px solid ${theme.surface}`,
				},
				".darker-hover:hover": {
					filter: "brightness(95%)",
				},
				".darkest-hover:hover": {
					filter: "brightness(70%)",
				},
				".event-continues-left-indicator": {
					"clip-path": "polygon(100% 0, 100% 100%, 0% 100%, 100% 50%, 0% 0%)",
				},
				".event-continues-right-indicator": {
					"clip-path": "polygon(0 0%, 100% 50%, 0 100%)",
				},
				".event-continues-left": {
					"border-top-left-radius": 0,
					"border-bottom-left-radius": 0,
					"border-left": "none",
				},
				".event-continues-right": {
					"margin-right": 0,
					"border-right": "none",
					"border-top-right-radius": 0,
					"border-bottom-right-radius": 0,
				},
				".event-continues-right-arrow": {
					width: 0,
					height: 0,
					"border-top": "9px solid transparent",
					"border-bottom": "9px solid transparent",
					"border-left": "6px solid green",
				},
				".calendar-agenda-time-column": {
					width: px(80),
				},
				".calendar-agenda-time-column > *": {
					height: px(44),
				},
				".calendar-agenda-row": {
					"min-height": "44px",
					flex: "1 0 auto",
				},
				".calendar-switch-button": {
					width: "40px",
					"text-align": "center",
				},
				".calendar-long-events-header": {
					overflow: "hidden",
					"border-bottom": `1px solid ${theme.outline_variant}`,
				},
				".calendar-month-week-number": {
					"font-size": rem(font_size.small_em),
					opacity: "0.8",
					top: "8px",
					left: "6px",
				},
				".calendar-month-week-number:after": {
					// Used to expand the clickable area
					content: "''",
					width: "100%",
					height: "100%",
					position: "absolute",
					top: "0",
					left: "0",
					padding: "35%",
					margin: "-35% -35%",
				},
				".color-option:not(.selected):focus-within, .color-option:not(.selected):hover": ClientDetector.get().isDesktopDevice()
					? {
							opacity: 0.7,
						}
					: {},
				".custom-color-container .text-field": {
					"padding-top": "0px",
				},
				".custom-color-container .text.input": {
					"text-transform": "uppercase",
					width: "9ch",
				},
				".custom-color-container .inputWrapper:before": {
					// slash in content is content alt. so that it's ignored by screen readers
					content: '"#" / ""',
					color: theme.on_surface,
				},
				".custom-color-container .hex-code-text-field .inputWrapper::before": {
					"margin-top": "6px",
					"margin-bottom": "4px",
					"padding-right": "4px",
				},
				".calendar-invite-field": {
					"min-width": "80px",
				},
				".block-list": {
					"list-style": "none",
					padding: 0,
				},
				".block-list li": {
					display: "block",
				},
				".sticky": {
					position: "sticky",
				},
				".text-fade": {
					color: theme.on_surface_variant,
				},
				".no-appearance input, .no-appearance input::-webkit-outer-spin-button, .no-appearance input::-webkit-inner-spin-button": {
					"-webkit-appearance": "none",
					"-moz-appearance": "textfield",
					appearance: "none",
				},
				".notification-overlay": {
					width: "fit-content",
					"min-width": px(400),
					"max-width": "100%",
				},
				// media query for small devices where elements should be arranged in one column
				// also adaptions for table column widths
				"@media (max-width: 400px)": {
					".notification-overlay": {
						"min-width": "0",
					},
					// currently used for the reminder dialog
					".flex-direction-change": {
						display: "flex",
						"flex-direction": "column-reverse",
						"justify-content": "center",
					},
					".column-width-small": {
						width: px(layout_size.column_width_s_mobile),
					},
					// Speed up SVG rendering in the onboarding wizard by disabling antialiasing
					"svg, img": {
						"shape-rendering": "optimizeSpeed",
					},
				},
				".transition-margin": {
					transition: `margin-bottom 200ms ease-in-out`,
				},
				".circle": {
					"border-radius": "50%",
				},
				".clickable": {
					cursor: "pointer",
				},
				".switch-month-button svg": {
					fill: theme.on_surface_variant,
				},
				"drawer-menu": {
					width: px(layout_size.drawer_menu_width),
					background: getNavigationMenuBg(),
				},
				".menu-shadow": {
					"box-shadow": "0 4px 5px 2px rgba(0,0,0,0.14), 0 4px 5px 2px rgba(0,0,0,0.14), 0 4px 5px 2px rgba(0,0,0,0.14)",
				},
				".big-input input": {
					"font-size": rem(1.4),
					"line-height": `${rem(1.52)} !important`,
				},
				".hidden-until-focus": {
					position: "absolute",
					left: "-9999px",
					"z-index": "999",
					opacity: "0",
				},
				".hidden-until-focus:focus": {
					// position: "initial",
					left: "50%",
					transform: "translate(-50%)",
					opacity: "1",
				},
				[`@media (max-width: ${layout_size.desktop_layout_width - 1}px)`]: {
					".main-view": {
						top: 0,
						bottom: 0,
					},
					".fixed-bottom-right": {
						bottom: px(size.spacing_8 + component_size.bottom_nav_bar),
						right: px(size.spacing_8),
					},
					".custom-logo": {
						width: px(40),
					},
					".notification-overlay-content": {
						"padding-top": px(size.spacing_8),
					},
					".calendar-day-indicator": {
						"line-height": rem(size.core_20_em),
						"text-align": "center",
						"font-size": rem(font_size.smaller_em),
					},
					".calendar-day-number": {
						margin: "2px auto",
						width: rem(size.core_20_em),
					},
					".calendar-hour-margin": {
						"margin-left": px(layout_size.calendar_hour_width_mobile),
					},
					".calendar-month-week-number": {
						"font-size": rem(0.625),
						opacity: "0.8",
						top: "3px",
						left: "3px",
					},
				},
				".cursor-grabbing *": {
					cursor: "grabbing !important",
				},
				".cursor-grab": {
					cursor: "grab",
				},
				".cursor-grab:active": {
					cursor: "grabbing",
				},
				// This is applied to elements that should indicate they will be draggable when some key is pressed.
				// Ideally we would use cursor: grab here, but it doesn't seem to be supported in electron
				".drag-mod-key *": {
					cursor: "copy !important",
				},
				//We us this class to hide contents that should just be visible for printing
				".noscreen": {
					display: "none",
				},
				"@media print": {
					".color-adjust-exact": {
						"color-adjust": "exact",
						"-webkit-print-color-adjust": "exact",
					},
					".noprint": {
						display: "none !important",
					},
					".noscreen": {
						display: "initial",
						color: `${lightTheme.on_surface}`,
					},
					".print": {
						color: "black",
						"background-color": "white",
					},
					"html, body": {
						position: "initial !important",
						overflow: "visible !important",
						color: lightTheme.on_surface,
						"background-color": `${lightTheme.surface} !important`,
					},
					// overwrite position "fixed" otherwise only one page will be printed.
					".header-nav": {
						display: "none",
					},
					".main-view": {
						top: 0,
						position: "static !important",
					},
					".dropdown-panel": {
						display: "none",
					},
					".fill-absolute": {
						position: "static !important",
						display: "initial",
					},
					".view-columns": {
						width: "100% !important",
						transform: "initial !important",
						display: "initial",
						position: "initial",
					},
					".view-column": {
						display: "none",
					},
					".mail-viewer": {
						overflow: "visible !important",
						display: "block !important",
					},
					'.mail-viewer, [data-testid="collapsed-mail-view"]': {
						color: `${lightTheme.on_surface} !important`,
						"background-color": `${lightTheme.surface}`,
					},
					".mail-body": {
						overflow: "visible !important",
					},
					"#login-view": {
						display: "none",
					},
					".dialog-header": {
						display: "none",
					},
					".dialog-container": {
						overflow: "visible !important",
						position: "static !important",
					},
					"#wizard-paging": {
						display: "none",
					},
					"button:not(.print)": {
						display: "none",
					},
					".bottom-nav": {
						display: "none",
					},
					".view-column:nth-last-child(1)": {
						display: "initial",
					},
					".folder-column": {
						display: "none",
					},
					".search-highlight": {
						// this removes word highlight when printing from search view
						"font-weight": "inherit !important",
						"background-color": "transparent !important",
						color: `${lightTheme.on_surface} !important`,
					},
					pre: {
						"word-break": "normal",
						"overflow-wrap": "anywhere",
						"white-space": "break-spaces",
					},
				},
				// detect webkit autofills; see TextField and https://medium.com/@brunn/detecting-autofilled-fields-in-javascript-aed598d25da7
				"@keyframes onAutoFillStart": {
					from: {
						/**/
					},
					to: {
						/**/
					},
				},
				"@keyframes onAutoFillCancel": {
					from: {
						/**/
					},
					to: {
						/**/
					},
				},
				// use the animations as hooks for JS to capture 'animationstart' events
				"input:-webkit-autofill": {
					"animation-name": "onAutoFillStart",
				},
				"input:not(:-webkit-autofill)": {
					"animation-name": "onAutoFillCancel",
				},
				// for compatibility with Outlook 2010/2013 emails. have a negative indentation (18.0pt) on each list element and additionally this class
				// we strip all global style definitions, so the list elements are only indented to the left if we do not allow the MsoListParagraph classes
				// they are whitelisted in HtmlSanitizer.js
				".MsoListParagraph, .MsoListParagraphCxSpFirst, .MsoListParagraphCxSpMiddle, .MsoListParagraphCxSpLast": {
					"margin-left": "36.0pt",
				},
				"span.vertical-text": {
					transform: "rotate(180deg)",
					"writing-mode": "vertical-rl",
				},
				"ul.usage-test-opt-in-bullets": {
					margin: "0 auto",
					"list-style": "disc",
					"text-align": "left",
				},
				".bonus-month": {
					background: theme.primary,
					color: theme.surface,
					width: px(100),
					"min-width": px(100),
					height: px(100),
					"min-height": px(100),
					"border-radius": px(100),
				},
				".day-events-indicator": {
					"background-color": theme.primary,
					"border-radius": "50%",
					display: "inline-block",
					height: "5px",
					width: "5px",
					position: "absolute",
					bottom: 0,
					margin: "0 auto",
					left: 0,
					right: 0,
				},
				".svg-text-content-bg text": {
					fill: theme.surface,
				},
				// IconButton only accepts ButtonColors, so we need to override it like this for black/white on labels
				".icon-button-wrapper-black-icon .icon": {
					fill: "black !important",
				},
				".icon-button-wrapper-white-icon .icon": {
					fill: "white !important",
				},
				".overflow-auto": {
					overflow: "auto",
				},
				".fab-position": {
					position: "fixed",
					right: px(size.spacing_16),
					bottom: px(size.spacing_16),
				},
				".mb-small-line-height": {
					"margin-bottom": px(font_size.line_height * font_size.small),
				},
				".tutaui-card-container": {
					"box-sizing": "border-box",
					"background-color": theme.surface,
					"border-radius": px(size.radius_8),
					padding: px(size.spacing_8),
					height: "fit-content",
				},
				".tutaui-card-container-divide": {
					padding: "0",
				},
				".tutaui-card-container-divide > *:not(:last-child)": {
					"border-radius": "0",
					"border-bottom": `1px solid ${theme.outline_variant}`,
				},
				".tutaui-text-field, .child-text-editor [role='textbox']": {
					display: "block",
					"box-sizing": "border-box",
					"background-color": "transparent",
					border: "none",
					"border-radius": px(size.radius_8),
					color: theme.on_surface,
					width: "100%",
					padding: px(size.spacing_12),
					transition: `background-color .1s ease-out`,
					"caret-color": theme.primary,
				},
				".child-text-editor [role='textbox']:focus-visible": {
					outline: "medium invert color",
				},
				".tutaui-text-field:focus, .child-text-editor [role='textbox']:focus": {
					"background-color": theme.surface_container_high,
				},
				".tutaui-text-field::placeholder": {
					color: theme.on_surface_variant,
				},
				".tutaui-text-field[aria-invalid='true']": {
					color: theme.on_error_container,
					"background-color": theme.error_container,
					"border-color": theme.on_error_container,
				},
				".text-editor-placeholder": {
					position: "absolute",
					top: px(size.spacing_12),
					left: px(size.spacing_12),
					color: theme.on_surface_variant,
				},
				".tutaui-switch": {
					display: "flex",
					"align-items": "center",
					gap: px(size.spacing_16),
				},
				".tutaui-toggle-pill": {
					position: "relative",
					display: "block",
					width: "52px",
					height: px(component_size.button_height_bubble),
					"background-color": theme.surface_container_high,
					"border-radius": px(size.spacing_8 * 4),
					border: `2px solid ${theme.outline}`,
					transition: `background-color ${DefaultAnimationTime}ms ease-out`,
				},
				".tutaui-toggle-pill:after": {
					position: "absolute",
					content: "''",
					width: "16px",
					height: "16px",
					top: "50%",
					"-webkit-transform": "translateY(-50%)",
					"-moz-transform": "translateY(-50%)",
					"-ms-transform": "translateY(-50%)",
					transform: "translateY(-50%)",
					margin: "0 8px",
					"background-color": theme.outline,
					"border-radius": "50%",
					left: 0,
					transition: `left ${DefaultAnimationTime}ms ease-out`,
				},
				".tutaui-toggle-pill.checked": {
					"background-color": theme.primary,
					border: `2px solid ${theme.primary}`,
				},
				".tutaui-toggle-pill.checked:after": {
					left: "calc(100% - 29px)",
					"background-color": theme.on_primary,
				},
				".tutaui-toggle-pill input[type='checkbox']": {
					"z-index": "-1",
					visibility: "hidden",
					position: "absolute",
				},
				".payment-interval": {
					"background-color": theme.surface_container_high,
				},
				".payment-interval.checked": {
					border: `2px solid ${theme.outline}`,
					"background-color": theme.surface_container_high,
				},
				".payment-interval:after": {
					"background-color": theme.on_surface,
				},
				".payment-interval.checked:after": {
					"background-color": theme.on_surface,
				},
				".tutaui-select-trigger": {
					display: "flex",
					"justify-content": "space-between",
					"align-items": "center",
					gap: px(size.spacing_8),
				},
				".fit-content": {
					width: "fit-content",
				},
				".tutaui-button-outline": {
					border: "1px solid",
					"border-radius": px(size.radius_8),
					padding: px(size.radius_8),
					"text-align": "center",
					"border-color": theme.outline_variant,
				},
				".unstyled-list": {
					"list-style": "none",
					margin: 0,
					padding: 0,
				},
				".time-selection-grid": {
					display: "grid",
					"grid-template-columns": "2fr 6fr 3fr",
					"grid-gap": px(size.spacing_8),
					"align-items": "center",
				},
				".repeats-every-grid": {
					display: "grid",
					"grid-template-columns": "6fr 3fr",
					"column-gap": px(size.spacing_8),
				},
				".invisible": {
					all: "none",
					"background-color": "transparent",
					border: "none",
					color: "transparent",
				},
				".invisible::selection": {
					all: "none",
					"background-color": "transparent",
					border: "none",
					color: "transparent",
				},
				".invisible::-moz-selection": {
					all: "none",
					"background-color": "transparent",
					border: "none",
					color: "transparent",
				},
				".transition-transform": {
					transition: `transform ${DefaultAnimationTime}ms linear`,
				},
				".border-none": {
					border: "none",
				},
				".big-radio": {
					/* Increase radio button's size */
					width: "20px",
					"min-width": "20px",
					height: "20px",
					/* The accent must be selected to work with a white background, since the native radio buttons have a white background regardless of the theme. */
					"accent-color": isLightTheme() ? theme.primary : theme.primary_container,
				},
				".outlined": {
					border: `2px solid ${theme.outline}`,
					"border-radius": px(size.radius_8),
				},
				".capitalize": {
					"text-transform": "capitalize",
				},
				".box-content": {
					"box-sizing": "content-box",
				},
				".fit-height": {
					height: "fit-content",
				},
				".min-h-s": {
					"min-height": px(size.spacing_48 * 4),
				},
				".border-content-message-bg": {
					"border-color": theme.outline,
				},
				".border-radius-bottom-0": {
					"border-bottom-right-radius": px(0),
					"border-bottom-left-radius": px(0),
				},
				".repeat-rule span": {
					"white-space": "nowrap",
					overflow: "hidden",
					"text-overflow": "ellipsis",
				},
				".repeat-rule > .tutaui-card-container": {
					overflow: "hidden",
				},
				".tutaui-select-close:focus": {
					position: "initial",
					transform: "translate(0)",
					"text-align": "center",
				},
				".lh-s": {
					"line-height": 1,
				},
				".lh": {
					"line-height": 1.375,
				},
				".lh-l": {
					"line-height": 5 / 3,
				},
				pre: {
					margin: 0,
				},
				".search-highlight": {
					"font-weight": "bold",
					"background-color": theme.secondary_container,
					color: theme.on_secondary_container,
					"border-radius": "3px",
				},
				".clip": {
					overflow: "clip",
				},
				".skeleton-bg-1": {
					background: theme.surface_container_high,
				},
				".skeleton-bg-2": {
					background: theme.surface,
				},
				".skeleton-border-1": {
					"border-color": theme.surface_container_high,
				},
				".skeleton:after": {
					position: "absolute",
					content: '""',
					width: "100%",
					height: "100%",
					background: `linear-gradient(90deg,
				${hexToRGBAString(theme.on_surface_variant, 0)},
				${hexToRGBAString(theme.on_surface_variant, 0.1)},
				${hexToRGBAString(theme.on_surface_variant, 0)})`,
					transform: "translateX(-100%)",
					animation: "1.5s loading ease-in-out infinite",
				},
				"@keyframes loading": {
					to: {
						transform: "translateX(100%)",
					},
				},
				".time-indicator": {
					background: theme.primary,
					height: px(2),
					width: "100%",
				},
				".time-badge": {
					background: theme.primary,
					"border-radius": px(size.radius_12),
					color: theme.on_primary,
					"line-height": rem(size.core_20_em),
				},
				".interactable-cell:hover": {
					background: theme.surface_container,
					cursor: "pointer",
				},
				".dynamic-color-svg-wrapper > svg": {
					width: "100%",
					height: "100%",
					"--primary": theme.primary,
					"--on-primary": theme.on_primary,
					"--primary-container": theme.primary_container,
					"--on-primary-container": theme.on_primary_container,
					"--secondary": theme.secondary,
					"--on-secondary": theme.on_secondary,
					"--secondary-container": theme.secondary_container,
					"--on-secondary-container": theme.on_secondary_container,
					"--tertiary": theme.tertiary,
					"--on-tertiary": theme.on_tertiary,
					"--tertiary-container": theme.tertiary_container,
					"--on-tertiary-container": theme.on_tertiary_container,
					"--surface": theme.surface,
					"--on-surface": theme.on_surface,
					"--surface-container": theme.surface_container,
					"--surface-container-high": theme.surface_container_high,
					"--surface-container-highest": theme.surface_container_highest,
					"--on-surface-variant": theme.on_surface_variant,
					"--outline": theme.outline,
					"--outline-variant": theme.outline_variant,
					"--scrim": theme.scrim,
					"--error": theme.error,
					"--on-error": theme.on_error,
					"--error-container": theme.error_container,
					"--on-error-container": theme.on_error_container,
					"--warning": theme.warning,
					"--on-warning": theme.on_warning,
					"--warning-container": theme.warning_container,
					"--on-warning-container": theme.on_warning_container,
					"--success": theme.success,
					"--on-success": theme.on_success,
					"--success-container": theme.success_container,
					"--on-success-container": theme.on_success_container,
					"--primary-fixed": theme.primary_fixed,
					"--on-primary-fixed": theme.on_primary_fixed,
					"--primary-fixed-dim": theme.primary_fixed_dim,
					"--on-primary-fixed-variant": theme.on_primary_fixed_variant,
					"--secondary-fixed": theme.secondary_fixed,
					"--on-secondary-fixed": theme.on_secondary_fixed,
					"--secondary-fixed-dim": theme.secondary_fixed_dim,
					"--on-secondary-fixed-variant": theme.on_secondary_fixed_variant,
					"--tertiary-fixed": theme.tertiary_fixed,
					"--on-tertiary-fixed": theme.on_tertiary_fixed,
					"--tertiary-fixed-dim": theme.tertiary_fixed_dim,
					"--on-tertiary-fixed-variant": theme.on_tertiary_fixed_variant,
					"--il-outline": theme.il_outline,
					"--il-ne-outline": theme.il_ne_outline,
					"--il-highlight": theme.il_highlight,
					"--il-sign-up-flow-switch": theme.il_sign_up_flow_switch,
					"--il-sign-up-flow-switch-2": theme.il_sign_up_flow_switch_2,
					"--il-sign-up-flow-switch-4": theme.il_sign_up_flow_switch_4,
				},
				".svg-fill-primary_container": {
					fill: theme.primary_container,
				},
				".svg-fill-secondary_container": {
					fill: theme.secondary_container,
				},
				".svg-fill-outline_variant": {
					fill: theme.outline_variant,
				},
				".svg-fill-on_surface": {
					fill: theme.on_surface,
				},
				".svg-fill-success": {
					fill: theme.success,
				},
				".svg-fill-surface": {
					fill: theme.surface,
				},
				".base-button-sm": {
					"padding-inline": px(12),
					height: px(component_size.button_height_sm),
					"border-radius": px(size.radius_4),
					"text-align": "center",
				},
				".base-button-md": {
					"padding-inline": px(16),
					height: px(component_size.button_height_md),
					"border-radius": px(size.radius_8),
					"text-align": "center",
				},
				".base-button-lg": {
					"padding-inline": px(24),
					height: px(component_size.button_height_lg),
					"border-radius": px(size.radius_8),
					"text-align": "center",
				},
				".tutaui-button-ghost": {
					"background-color": "transparent",
					color: theme.on_surface,
					"border-radius": px(size.radius_8),
				},
				".tutaui-button-ghost:hover, .tutaui-button-ghost:focus-visible": {
					"background-color": theme.state_bg_hover,
				},
				".tutaui-button-ghost:active": {
					"background-color": theme.state_bg_active,
				},
				".login-textfield": {
					"background-color": theme.surface_container_high,
					"transition-property": "border-radius, background-color",
					"transition-duration": `${DefaultAnimationTime / 2}ms`,
					"transition-timing-function": "ease-out",
				},
				".login-textfield:hover:has(input):not(:has(input:focus))": {
					"background-color": theme.state_bg_focus,
				},
				".snackbar": {
					"background-color": theme.surface_container_high,
					"border-radius": px(size.radius_8),
					color: theme.on_surface,
					"padding-top": px(size.spacing_8),
					"padding-bottom": px(size.spacing_8),
					display: "flex",
					"justify-content": "space-between",
					"min-height": px(component_size.button_height_lg),
				},
				".hover-panel": {
					position: "absolute",
					border: `2px solid ${theme.outline}`,
					"max-width": "250px",
					"z-index": 1,
				},
				".subscription-settings-card": {
					display: "grid",
					"grid-template-columns": "repeat(2, 1fr)",
					"grid-template-rows": "repeat(2, 1fr)",
					gap: "8px",
				},
				".subscription-links": {
					display: "flex",
					"flex-direction": "row",
					gap: "32px",
				},
				"@media (max-width: 500px)": {
					".subscription-settings-card": {
						"grid-template-columns": "none",
					},
					".subscription-links": {
						"flex-direction": "column",
						gap: "16px",
					},
				},
				".subscription-explanation li": {
					"margin-bottom": px(8),
				},
				".event-editor-section": {
					height: "48px",
				},
				".ml-auto": {
					"margin-left": "auto",
				},
				".mr-auto": {
					"margin-left": "auto",
				},
				".event-banner-grid-guest": {
					display: "grid",
					"grid-template-areas": `
							"sidebar title title" 
							"sidebar middle timeoverview";
							`,
					"grid-template-columns": "110px 2fr 3fr;",
					"grid-template-rows": "auto 1fr;",
					"max-width": px(900),
				},

				".event-banner-grid-guest-mobile": {
					display: "grid",
					"grid-template-areas": `
							"sidebar title" 
							"sidebar middle"
							"sidebar timeoverview";
							`,
					"grid-template-columns": "110px 1fr;",
					"grid-template-rows": "auto auto 1fr;",
				},
				".event-banner-grid-organizer": {
					display: "grid",
					"grid-template-areas": `
							"sidebar title" 
							"sidebar middle"							
							`,
					"grid-template-columns": "110px 1fr;",
					"grid-template-rows": "auto 1fr;",
					"max-width": px(900),
				},
				".error-text-field": {
					"border-bottom": `3px solid ${theme.error}`,
					"border-radius": `${px(size.radius_8)} ${px(size.radius_8)} 0 0 !important`,
					color: theme.error,
					"box-sizing": "border-box",
				},
				// helpLabel of textfield
				".error-text-field + small": {
					color: theme.error,
				},
			}
		})
	}
}
