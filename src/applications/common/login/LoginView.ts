import m, { Children, Vnode } from "mithril"
import { EnvProvider, EnvProviderSingleton } from "@tutao/app-env"
import { lang, TranslationKey } from "../../../ui/utils/LanguageViewModel.js"
import { defer, DeferredObject } from "@tutao/utils"
import { showProgressDialog } from "../../../ui/dialogs/ProgressDialog"
import { WindowFacadeSingleton } from "../misc/WindowFacade.js"
import { DeviceType } from "../../../platform-kit/app-env/boot/ClientConstants.js"
import { Button, ButtonType } from "../../../ui/base/Button.js"
import { AriaLandmarks, landmarkAttrs, liveDataAttrs } from "../../../ui/AriaUtils"
import { DisplayMode, LoginState, LoginViewModel } from "./LoginViewModel.js"
import { LoginForm } from "./LoginForm.js"
import { CredentialsSelector } from "./CredentialsSelector.js"
import { createAsyncDropdown, DropdownButtonAttrs } from "../../../ui/base/Dropdown.js"
import type { ClickHandler } from "../../../ui/base/GuiUtils"
import { IconButton } from "../../../ui/base/IconButton.js"
import { BaseTopLevelView } from "../../../ui/BaseTopLevelView.js"
import { TopLevelAttrs, TopLevelView } from "../../../ui/base/TopLevelView.js"
import { LoginScreenHeader } from "../../../ui/LoginScreenHeader.js"
import { Styles } from "../../../ui/styles.js"
import { locator } from "../api/main/CommonLocator.js"
import { renderInfoLinks } from "../gui/RenderLoginInfoLinks.js"
import { showSnackBar } from "../../../ui/base/SnackBar.js"
import { Icons } from "../../../ui/base/icons/Icons"
import { px } from "../../../ui/size"
import { Dialog } from "../../../ui/base/Dialog"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

EnvProvider.assertMainOrNode()

export interface LoginViewAttrs extends TopLevelAttrs {
	/** Default path to redirect to after the login. Can be overridden with query param `requestedPath`. */
	targetPath: string
	makeViewModel: () => LoginViewModel
}

/** create a string provider that changes periodically until promise is resolved */
function makeDynamicLoggingInMessage(promise: Promise<unknown>): () => TranslationKey {
	const messageArray: Array<TranslationKey> = [
		"dynamicLoginDecryptingMails_msg",
		"dynamicLoginOrganizingCalendarEvents_msg",
		"dynamicLoginSortingContacts_msg",
		"dynamicLoginUpdatingOfflineDatabase_msg",
		"dynamicLoginCyclingToWork_msg",
		"dynamicLoginRestockingTutaFridge_msg",
		"dynamicLoginPreparingRocketLaunch_msg",
		"dynamicLoginSwitchingOnPrivacy_msg",
	]
	let currentMessage: TranslationKey = "login_msg"
	let messageIndex: number = 0
	const messageIntervalId = setInterval(() => {
		currentMessage = messageArray[messageIndex]
		messageIndex = ++messageIndex % 8
		m.redraw()
	}, 4000 /** spinner spins every 2s */)
	promise.finally(() => clearInterval(messageIntervalId))
	return () => currentMessage
}

export class LoginView extends BaseTopLevelView implements TopLevelView<LoginViewAttrs> {
	private readonly viewModel: LoginViewModel
	private readonly defaultRedirect: string
	private readonly initPromise: Promise<void>

	private moreExpanded: boolean
	// we save the login form because we need access to the password input field inside of it for when "loginWith" is set in the url,
	// in order to focus it
	private loginForm: DeferredObject<LoginForm>
	private selectedRedirect: string
	private keyboardHeight = 0
	private loginInProgress = false

	constructor({ attrs }: Vnode<LoginViewAttrs>) {
		super()
		this.defaultRedirect = attrs.targetPath
		this.selectedRedirect = this.defaultRedirect

		this.loginForm = defer()
		this.moreExpanded = false
		this.viewModel = attrs.makeViewModel()
		this.initPromise = this.viewModel.init().then(m.redraw)
	}

	keyboardListener = (newSize: number) => {
		this.keyboardHeight = newSize
		m.redraw()
	}

	view({ attrs }: Vnode<LoginViewAttrs>) {
		return m(
			"#login-view.main-view.flex.col.nav-bg",
			{
				oncreate: () => WindowFacadeSingleton.windowFacade.addKeyboardSizeListener(this.keyboardListener),
				onremove: () => WindowFacadeSingleton.windowFacade.removeKeyboardSizeListener(this.keyboardListener),
				style: {
					marginBottom: EnvProviderSingleton.envProvider.isAndroidApp()
						? `calc(var(--safe-area-inset-bottom) + ${this.keyboardHeight}px)`
						: px(this.keyboardHeight),
				},
			},
			[
				m(LoginScreenHeader),
				m(
					".flex-grow.flex-center.scroll",
					m(
						".flex.col.flex-grow-shrink-auto.max-width-m.plr-24." + (Styles.get().isSingleColumnLayout() ? "pt-16" : "pt-32"),
						{
							...landmarkAttrs(
								AriaLandmarks.Main,
								EnvProviderSingleton.envProvider.isApp() || EnvProviderSingleton.envProvider.isDesktop()
									? lang.get("addAccount_action")
									: lang.get("login_label"),
							),
							oncreate: (vnode) => {
								;(vnode.dom as HTMLElement).focus()
							},
						},
						[
							m(
								".content-bg.border-radius-12.pb-16",
								{
									class: Styles.get().isSingleColumnLayout() ? "plr-24" : "plr-48",
								},
								this._renderFormForDisplayMode(),
								this.renderMoreOptions(),
							),
							m(".flex-grow"),
							!(EnvProviderSingleton.envProvider.isApp() || EnvProviderSingleton.envProvider.isDesktop()) && this.viewModel.shouldShowAppButtons()
								? this._renderAppButtons()
								: null,
							renderInfoLinks(),
						],
					),
				),
			],
		)
	}

	private _renderFormForDisplayMode(): Children {
		switch (this.viewModel.displayMode) {
			case DisplayMode.DeleteCredentials:
			case DisplayMode.Credentials:
				return this._renderCredentialsSelector()
			case DisplayMode.Form:
				return this._renderLoginForm()
		}
	}

	private renderMoreOptions(): Children {
		return m(".flex-center.flex-column", [
			this._loginAnotherLinkVisible()
				? m(Button, {
						label: "loginOtherAccount_action",
						type: ButtonType.Secondary,
						click: () => {
							this.viewModel.showLoginForm()
						},
					})
				: null,
			this._deleteCredentialsLinkVisible()
				? m(Button, {
						label: this.viewModel.displayMode === DisplayMode.DeleteCredentials ? "cancel_action" : "removeAccount_action",
						type: ButtonType.Secondary,
						click: () => this._switchDeleteCredentialsState(),
					})
				: null,
			this._knownCredentialsLinkVisible()
				? m(Button, {
						label: "knownCredentials_label",
						type: ButtonType.Secondary,
						click: () => this.viewModel.showCredentials(),
					})
				: null,
			this._signupLinkVisible()
				? m(Button, {
						label: "register_label",
						type: ButtonType.Secondary,
						click: () => m.route.set("/signup"),
					})
				: null,
			this._switchThemeLinkVisible()
				? m(Button, {
						label: "switchColorTheme_action",
						type: ButtonType.Secondary,
						click: this.themeSwitchListener(),
					})
				: null,
			this._recoverLoginVisible()
				? m(Button, {
						label: "recoverAccountAccess_action",
						click: () => {
							m.route.set("/recover")
						},
						type: ButtonType.Secondary,
					})
				: null,
		])
	}

	themeSwitchListener(): ClickHandler {
		return createAsyncDropdown({
			lazyButtons: async () => {
				const defaultButtons: ReadonlyArray<DropdownButtonAttrs> = [
					{
						label: "systemThemePref_label",
						click: () => locator.themeController.setThemePreference("auto:light|dark"),
					},
					{
						label: "light_label",
						click: () => locator.themeController.setThemePreference("light"),
					},
					{
						label: "dark_label",
						click: () => locator.themeController.setThemePreference("dark"),
					},
					{
						label: "true_dark_label",
						click: () => locator.themeController.setThemePreference("true_dark"),
					},
					{
						label: ClientDetectorSingleton.clientDetector.isCalendarApp() ? "light_red_label" : "light_blue_label",
						click: () => locator.themeController.setThemePreference("light_secondary"),
					},
					{
						label: ClientDetectorSingleton.clientDetector.isCalendarApp() ? "dark_red_label" : "dark_blue_label",
						click: () => locator.themeController.setThemePreference("dark_secondary"),
					},
				]
				const customButtons = (await locator.themeController.getCustomThemes()).map((themeId) => {
					return {
						label: lang.makeTranslation(themeId, themeId),
						click: () => locator.themeController.setThemePreference(themeId),
					}
				})
				return defaultButtons.concat(customButtons)
			},
			width: 300,
		})
	}

	_signupLinkVisible(): boolean {
		return this.viewModel.displayMode === DisplayMode.Form && this.viewModel.shouldShowSignup()
	}

	_loginAnotherLinkVisible(): boolean {
		return this.viewModel.displayMode === DisplayMode.Credentials || this.viewModel.displayMode === DisplayMode.DeleteCredentials
	}

	_deleteCredentialsLinkVisible(): boolean {
		return this.viewModel.displayMode === DisplayMode.Credentials || this.viewModel.displayMode === DisplayMode.DeleteCredentials
	}

	_knownCredentialsLinkVisible(): boolean {
		return this.viewModel.displayMode === DisplayMode.Form && this.viewModel.getSavedCredentials().length > 0
	}

	_switchThemeLinkVisible(): boolean {
		return locator.themeController.shouldAllowChangingTheme()
	}

	_recoverLoginVisible(): boolean {
		return this.viewModel.shouldShowRecover()
	}

	_renderLoginForm(): Children {
		return m(".flex.col.pb-16", [
			m(LoginForm, {
				oncreate: (vnode) => {
					const form = vnode as Vnode<unknown, LoginForm>
					this.loginForm.resolve(form.state)
				},
				onremove: () => {
					// we need to re-resolve this promise sometimes and for that we
					// need a new promise. otherwise, callbacks that are registered after
					// this point never get called because they have been registered after
					// it was resolved the first time.
					this.loginForm = defer()
				},
				onSubmit: () => this._loginWithProgressDialog(),
				mailAddress: this.viewModel.mailAddress,
				password: this.viewModel.password,
				savePassword: this.viewModel.savePassword,
				helpText: lang.getTranslationText(this.viewModel.helpText),
				invalidCredentials: this.viewModel.state === LoginState.InvalidCredentials,
				showRecoveryOption: this._recoverLoginVisible(),
				accessExpired: this.viewModel.state === LoginState.AccessExpired,
				accessDeactivated: this.viewModel.state === LoginState.AccessDeactivated,
				accessGone: this.viewModel.state === LoginState.AccessGone,
				notAuthorized: this.viewModel.state === LoginState.NotAuthorized,
			}),
		])
	}

	async _loginWithProgressDialog() {
		if (this.loginInProgress) return
		this.loginInProgress = true
		try {
			const loginPromise = this.viewModel.login()
			const dynamicMessage = makeDynamicLoggingInMessage(loginPromise)
			await showProgressDialog(dynamicMessage, loginPromise)

			if (this.viewModel.state === LoginState.LoggedIn) {
				m.route.set(this.selectedRedirect)
			} else {
				let term: TranslationKey
				if (this.viewModel.state === LoginState.AccessDeactivated) {
					term = "deactivatedAccessLogin_msg"
				} else if (this.viewModel.state === LoginState.AccessGone) {
					term = "accountErased_msg"
				} else if (this.viewModel.state === LoginState.NotAuthorized) {
					term = "accessGone_msg"
				} else {
					return
				}
				await Dialog.message(term)
			}
		} finally {
			this.loginInProgress = false
		}
	}

	_renderCredentialsSelector(): Children {
		return m(".flex.col.pb-32", [
			m(
				".small.center.statusTextColor",
				{
					...liveDataAttrs(),
					class: Styles.get().isSingleColumnLayout() ? "" : "pt-4",
				},
				lang.getTranslationText(this.viewModel.helpText),
			),
			m(CredentialsSelector, {
				credentials: this.viewModel.getSavedCredentials(),
				onCredentialsSelected: async (c) => {
					await this.viewModel.useCredentials(c)
					await this._loginWithProgressDialog()
				},
				onCredentialsDeleted:
					this.viewModel.displayMode === DisplayMode.DeleteCredentials
						? (credentials) => {
								this.viewModel.deleteCredentials(credentials).then((result) => {
									if (result === "networkError") {
										showSnackBar({
											message: "deleteCredentialOffline_msg",
											button: {
												label: "ok_action",
												click: () => {},
											},
										})
									}
									m.redraw()
								})
							}
						: null,
			}),
		])
	}

	_renderAppButtons(): Children {
		return m(".flex-center.pt-32.ml-between-4", [
			ClientDetectorSingleton.clientDetector.isDesktopDevice() || ClientDetectorSingleton.clientDetector.device === DeviceType.ANDROID
				? m(IconButton, {
						label: "appInfoAndroidImageAlt_alt",
						click: (e) => {
							this._openUrl("https://play.google.com/store/apps/details?id=de.tutao.tutanota")

							e.preventDefault()
						},
						icon: Icons.LogoAndroid,
					})
				: null,
			ClientDetectorSingleton.clientDetector.isDesktopDevice() ||
			ClientDetectorSingleton.clientDetector.device === DeviceType.IPAD ||
			ClientDetectorSingleton.clientDetector.device === DeviceType.IPHONE
				? m(IconButton, {
						label: "appInfoIosImageAlt_alt",
						click: (e) => {
							this._openUrl("https://itunes.apple.com/app/tutanota/id922429609?mt=8&uo=4&at=10lSfb")

							e.preventDefault()
						},
						icon: Icons.LogoApple,
					})
				: null,
			ClientDetectorSingleton.clientDetector.isDesktopDevice() || ClientDetectorSingleton.clientDetector.device === DeviceType.ANDROID
				? m(IconButton, {
						label: "appInfoFDroidImageAlt_alt",
						click: (e) => {
							this._openUrl("https://f-droid.org/packages/de.tutao.tutanota/")

							e.preventDefault()
						},
						icon: Icons.LogoFDroid,
					})
				: null,
		])
	}

	onNewUrl(args: Record<string, any>, requestedPath: string) {
		if (args.requestedPath) {
			this.selectedRedirect = args.requestedPath
		} else if (args.action) {
			// Action needs be forwarded this way in order to be able to deal with cases where a user is not logged in and clicks
			// on the support link on our website (https://app.tuta.com?action=supportMail)
			this.selectedRedirect = `/mail?action=${args.action}`
		} else {
			this.selectedRedirect = this.defaultRedirect
		}
		this.handleLoginArguments(args, requestedPath)
	}

	private async handleLoginArguments(args: Record<string, any>, requestedPath: string) {
		await this.initPromise
		// since we wait for something async here the URL might have already changed and
		// we shouldn't handle any outdated URL changes.
		if (m.route.get() !== requestedPath) return
		if (this.viewModel.state === LoginState.LoggingIn || this.viewModel.state === LoginState.LoggedIn) return

		const autoLogin = args.noAutoLogin == null || args.noAutoLogin === false

		if (autoLogin) {
			if (args.userId) {
				await this.viewModel.useUserId(args.userId)
			}

			if (this.viewModel.canLogin()) {
				this._loginWithProgressDialog()

				m.redraw()
				return
			}
		}

		if (args.loginWith) {
			this.viewModel.showLoginForm()
		}

		// We want to focus password field if login field is already filled in
		if (args.loginWith) {
			this.loginForm.promise.then((loginForm: LoginForm) => {
				loginForm.mailAddressTextField.value = ""
				loginForm.passwordTextField.value = ""
				this.viewModel.mailAddress(args.loginWith ?? "")
				this.viewModel.password("")
				loginForm.passwordTextField.focus()
			})
		}

		m.redraw()
	}

	_openUrl(url: string) {
		window.open(url, "_blank")
	}

	_switchDeleteCredentialsState(): void {
		this.viewModel.switchDeleteState()
	}
}
