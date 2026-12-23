import m, { Children, ClassComponent, Vnode } from "mithril"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { locator } from "../api/main/CommonLocator"
import { DisplayMode } from "../login/LoginViewModel"
import { showProgressDialog } from "../../../ui/dialogs/ProgressDialog"
import { SignupViewModel } from "../signup/models/SignupViewModel"
import { WindowFacadeSingleton } from "../misc/WindowFacade"
import { px } from "../../../ui/size"
import { theme } from "../../../ui/theme"
import { PrimaryButton } from "../../../ui/base/buttons/VariantButtons.js"
import { Checkbox } from "../../../ui/base/Checkbox"
import { Styles } from "../../../ui/styles"
import { WizardStepComponentAttrs } from "../../../ui/base/wizard/WizardStep"
import { assertNotNull } from "@tutao/utils"
import { RecoverCodeDisplay } from "./RecoverCodeDisplay"
import { EnvProvider } from "@tutao/app-env"

EnvProvider.assertMainOrNode()

export class RecoveryKitPage implements ClassComponent<WizardStepComponentAttrs<SignupViewModel>> {
	private acceptedWarning: boolean = false
	private isClosing: boolean = false

	oncreate({ attrs }: Vnode<WizardStepComponentAttrs<SignupViewModel>>) {
		attrs.ctx.lockAllPreviousSteps()
	}

	view({ attrs }: Vnode<WizardStepComponentAttrs<SignupViewModel>>): Children {
		const { newAccountData } = attrs.ctx.viewModel
		assertNotNull(newAccountData)

		const column = Styles.get().bodyWidth < 770
		return m(`.flex.flex-column.full-width${Styles.get().isMobileLayout() ? ".pt-16" : ""}`, [
			m(
				`h1.font-mdio${Styles.get().isMobileLayout() ? ".h2" : ".h1"}`,
				{
					style: {
						position: "relative",
						top: px(-6),
					},
				},
				lang.get("recovery_kit_page_title"),
			),
			m(`p${Styles.get().isMobileLayout() ? ".mb-32" : ""}`, { style: { color: theme.on_surface_variant } }, lang.get("recovery_kit_page_subtitle")),

			m(
				".flex.gap-16",
				m(".flex.col.flex-grow.gap-32", [
					m(
						".p-24.border-radius-16",
						{
							style: {
								"background-color": theme.surface_container_high,
							},
						},
						m(RecoverCodeDisplay, {
							column,
							recoverCode: newAccountData!.recoverCode,
							mailAddress: newAccountData!.mailAddress,
						}),
					),
					m(".flex.full-width.justify-start", [
						m(Checkbox, {
							label: () => lang.get("recovery_kit_page_checkbox_msg"),
							checked: this.acceptedWarning,
							onChecked: (value) => {
								this.acceptedWarning = value
							},
						}),
					]),
					m(".flex.justify-end", [
						m(PrimaryButton, {
							width: Styles.get().isMobileLayout() ? "full" : "flex",
							label: "recovery_kit_page_continue_label",
							onclick: async () => {
								if (this.isClosing) return
								this.isClosing = true
								attrs.ctx.goNext()
								await this.close(attrs.ctx.viewModel)
							},
							disabled: !this.acceptedWarning || this.isClosing,
						}),
					]),
				]),
			),
		])
	}
	private async close(data: SignupViewModel) {
		if (data.newAccountData && locator.logins.isUserLoggedIn()) {
			await locator.logins.logout(false)
		}

		const loginViewModel = (await locator.loginViewModelFactory())()
		loginViewModel.displayMode = DisplayMode.Form
		loginViewModel.password(data.newAccountData!.password)
		loginViewModel.mailAddress(data.newAccountData!.mailAddress)
		loginViewModel.savePassword(true)
		loginViewModel.skipPostLoginActions = true
		await showProgressDialog("pleaseWait_msg", loginViewModel.login())
		if (locator.logins.isUserLoggedIn()) {
			// this ensures that all created sessions during signup process are closed
			// either by clicking on `cancel`, closing the window, or confirm on the UpgradeCongratulationsPage
			await locator.logins.logout(true)
		}

		// ensure that we reload the client in order to reset any state of the client that has been set when creating a session during signup.
		if (data.newAccountData) {
			// Update URL without triggering Mithril routing to LoginView (which would start auto-login before reload completes)
			history.replaceState(null, "", m.route.prefix + "/login")
			await WindowFacadeSingleton.windowFacade.reload({
				noAutoLogin: false,
			})
		}
	}
}
