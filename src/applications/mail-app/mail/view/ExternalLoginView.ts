import m, { Children, Vnode } from "mithril"
import { AccessExpiredError } from "../../../../platform-kit/rest-client/error"
import { assertNotNull, base64ToUint8Array, base64UrlToBase64, noOp } from "../../../../platform-kit/utils"
import type { MaybeTranslation } from "../../../../ui/utils/LanguageViewModel.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { KeyManager, Shortcut } from "../../../../ui/utils/KeyManager.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog.js"
import { progressIcon } from "../../../../ui/base/Icon.js"
import { Autocomplete } from "../../../../ui/base/LegacyTextField.js"
import { Checkbox } from "../../../../ui/base/Checkbox.js"
import { MessageBox } from "../../../../ui/base/MessageBox.js"
import { GENERATED_MIN_ID } from "../../../../platform-kit/meta"
import { getLoginErrorMessage, handleExpectedLoginError } from "../../../common/misc/LoginUtils.js"
import type { CredentialsProvider } from "../../../common/misc/credentials/CredentialsProvider.js"
import { credentialsToUnencrypted } from "../../../common/misc/credentials/Credentials.js"
import { SessionType } from "../../../../platform-kit/app-env/SessionType.js"
import { ResumeSessionState } from "../../../../platform-kit/base/facades/LoginFacade.js"
import { TopLevelAttrs, TopLevelView } from "../../../../ui/base/TopLevelView.js"
import { BaseTopLevelView } from "../../../../ui/BaseTopLevelView.js"
import { locator } from "../../../common/api/main/CommonLocator.js"
import { LoginScreenHeader } from "../../../../ui/LoginScreenHeader.js"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons.js"
import { UnencryptedCredentials } from "@tutao/native-bridge/generatedIpc/types"
import { PasswordField } from "../../../common/misc/passwords/PasswordField.js"
import { renderInfoLinks } from "../../../common/gui/RenderLoginInfoLinks.js"
import { EnvProvider } from "../../../../platform-kit/app-env"
import { asKdfType, KdfType } from "../../../../platform-kit/base/base-crypto/Constants"
import { Keys } from "../../../../ui/utils/KeyboardKeys"
import { ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"

EnvProvider.assertMainOrNode()

type UrlData = { userId: Id; salt: Uint8Array<ArrayBuffer>; kdfType: KdfType }

export class ExternalLoginViewModel {
	password: string = ""
	doSavePassword: boolean = false
	helpText: MaybeTranslation = "emptyString_msg"
	errorMessageId: MaybeTranslation | null = null
	autologinInProgress = false
	showAutoLoginButton = false

	private _urlData: UrlData | null = null
	get urlData(): UrlData {
		return assertNotNull(this._urlData)
	}

	constructor(private readonly credentialsProvider: CredentialsProvider) {}

	formLogin() {
		if (this.password === "") {
			this.helpText = "loginFailed_msg"
		} else {
			this.helpText = "login_msg"
			this.handleLoginPromise(showProgressDialog("login_msg", this.doFormLogin()), noOp)
		}
	}

	private async doFormLogin() {
		const password = this.password
		const clientIdentifier = ClientDetectorSingleton.clientDetector.browser + " " + ClientDetectorSingleton.clientDetector.device
		const persistentSession = this.doSavePassword

		const sessionType = persistentSession ? SessionType.Persistent : SessionType.Login
		const { userId, salt, kdfType } = this.urlData
		const newCredentials = await locator.logins.createExternalSession(userId, password, salt, kdfType, clientIdentifier, sessionType)

		this.password = ""

		const storedCredentials = await this.credentialsProvider.getDecryptedCredentialsByUserId(userId)

		// For external users userId is used instead of email address
		if (persistentSession) {
			await this.credentialsProvider.store(credentialsToUnencrypted(newCredentials, null))
		}

		if (storedCredentials) {
			// delete persistent session if a new session is created
			await locator.logins.deleteOldSession(storedCredentials)

			if (!persistentSession) {
				await this.credentialsProvider.deleteByUserId(userId)
			}
		}
	}

	async autologin(credentials: UnencryptedCredentials) {
		if (this.autologinInProgress) {
			return
		}
		this.autologinInProgress = true
		await showProgressDialog(
			"login_msg",
			this.handleLoginPromise(this.resumeSession(credentials), () => {
				this.autologinInProgress = false
				m.redraw()
			}),
		)
	}

	private async resumeSession(credentials: UnencryptedCredentials): Promise<void> {
		const result = await locator.logins.resumeSession(credentials, {
			salt: this.urlData.salt,
			kdfType: this.urlData.kdfType,
		})
		if (result.state === ResumeSessionState.Failure) {
			throw new Error("Cannot happen")
		}
	}

	async loginWithStoredCredentials() {
		if (this.autologinInProgress) {
			return
		}
		this.autologinInProgress = true
		try {
			const credentials = await this.credentialsProvider.getDecryptedCredentialsByUserId(this.urlData.userId)
			if (credentials) {
				await showProgressDialog(
					"login_msg",
					this.handleLoginPromise(this.resumeSession(credentials), () => {
						this.autologinInProgress = false
						m.redraw()
					}),
				)
			} else {
				this.autologinInProgress = false
			}
		} catch (e) {
			this.autologinInProgress = false
			throw e
		} finally {
			// in case there is an error or there are no credentials we should show the form
			this.showAutoLoginButton = false
			m.redraw()
		}
	}

	private async handleLoginPromise(loginPromise: Promise<void>, errorAction: () => void) {
		try {
			await loginPromise
			m.route.set(`/mail${location.hash}`)
			this.helpText = "emptyString_msg"
		} catch (e) {
			const messageId = getLoginErrorMessage(e, true)

			if (e instanceof AccessExpiredError) {
				this.errorMessageId = messageId
			} else {
				this.helpText = messageId
			}

			m.redraw()

			handleExpectedLoginError(e, errorAction)
		}
	}

	async updateUrl(args: Record<string, any>): Promise<void> {
		try {
			const encodedExternalLoginData = decodeURIComponent(location.hash).substring(6) // cutoff #mail/ from #mail/KduzrgF----0S3BTO2gypfDMketWB_PbqQ

			const userIdOffset = 0
			const saltOffset = userIdOffset + GENERATED_MIN_ID.length
			// 16 bytes Base64 encoded is ceil(16 * 4/3) bytes, or 22 bytes
			const encodedSaltLength = 22
			const kdfOffset = saltOffset + encodedSaltLength

			// check if the KDF type is in the URL (encodedExternalLoginData.length > kdfOffset); if not, we assume bcrypt to ensure old links stay valid
			let kdfType = KdfType.Bcrypt
			if (encodedExternalLoginData.length > kdfOffset) {
				kdfType = asKdfType(encodedExternalLoginData.substring(kdfOffset, kdfOffset + 1))
			}

			this._urlData = {
				userId: encodedExternalLoginData.substring(userIdOffset, saltOffset),
				salt: base64ToUint8Array(base64UrlToBase64(encodedExternalLoginData.substring(saltOffset, kdfOffset))),
				kdfType: kdfType,
			}

			const credentials = await this.credentialsProvider.getDecryptedCredentialsByUserId(this.urlData.userId)

			if (credentials && args.noAutoLogin !== true) {
				if (!this.autologinInProgress) {
					await this.autologin(credentials)
				}
			} else {
				this.showAutoLoginButton = credentials != null
				m.redraw()
			}
		} catch (e) {
			this.errorMessageId = "invalidLink_msg"
			m.redraw()
		}
	}

	dispose() {
		this.password = ""
	}
}

export interface ExternalLoginViewAttrs extends TopLevelAttrs {
	viewModelFactory: () => ExternalLoginViewModel
}

/** Login view for external mailboxes: recipients from other mail servers when the email is password-protected. */
export class ExternalLoginView extends BaseTopLevelView implements TopLevelView<ExternalLoginViewAttrs> {
	private readonly viewModel: ExternalLoginViewModel
	private readonly shortcuts: Array<Shortcut> = [
		{
			key: Keys.RETURN,
			exec: () => {
				this.viewModel.formLogin()
			},
			help: "login_label",
		},
	]

	constructor(vnode: Vnode<ExternalLoginViewAttrs>) {
		super()
		this.viewModel = vnode.attrs.viewModelFactory()
	}

	oncreate() {
		KeyManager.get().registerShortcuts(this.shortcuts)
	}

	onremove() {
		this.viewModel.password = ""
		this.viewModel.dispose()
		KeyManager.get().unregisterShortcuts(this.shortcuts)
	}

	view({ attrs }: Vnode<ExternalLoginViewAttrs>): Children {
		return m(".main-view.flex.col.nav-bg", [
			m(LoginScreenHeader),
			m(".flex-grow.flex.col.items-center.scroll", m(".flex-grow-shrink-auto.flex.col.max-width-m.pt-16.pb-16.plr-24", this.renderContent())),
		])
	}

	private renderContent(): Children {
		if (this.viewModel.autologinInProgress) {
			return m("p.center", progressIcon())
		} else if (this.viewModel.errorMessageId) {
			return m("p.center", m(MessageBox, {}, lang.getTranslationText(this.viewModel.errorMessageId)))
		} else {
			return [
				m(".flex.col.content-bg.border-radius-12.plr-48.mt-16", [
					this.viewModel.showAutoLoginButton ? this.renderAutoLoginButton() : this.renderForm(),
					m("p.center.statusTextColor.mt-4.mb-8", m("small", lang.getTranslationText(this.viewModel.helpText), [])),
				]),
				m(".flex-grow"),
				renderInfoLinks(),
			]
		}
	}

	renderAutoLoginButton(): Children {
		return m(
			".pt-32",
			m(PrimaryButton, {
				label: "showMail_action",
				onclick: () => this.viewModel.loginWithStoredCredentials(),
			}),
		)
	}

	renderForm(): Children {
		return [
			m(PasswordField, {
				helpLabel: () => lang.get("enterPresharedPassword_msg"),
				value: this.viewModel.password,
				autocompleteAs: Autocomplete.currentPassword,
				oninput: (input) => (this.viewModel.password = input),
				onReturnKeyPressed: () => this.viewModel.formLogin(),
			}),
			m(
				".pt-16",
				m(Checkbox, {
					label: () => lang.get("storePassword_action"),
					helpLabel: "onlyPrivateComputer_msg",
					checked: this.viewModel.doSavePassword,
					onChecked: (checked) => (this.viewModel.doSavePassword = checked),
				}),
			),
			m(
				".pt-16",
				m(PrimaryButton, {
					label: "showMail_action",
					onclick: () => this.viewModel.formLogin(),
				}),
			),
		]
	}

	onNewUrl(args: Record<string, any>) {
		this.viewModel.updateUrl(args)
	}
}
