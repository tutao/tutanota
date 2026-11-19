import { CommonNativeFacade } from "@tutao/native-bridge/generatedIpc/types"
import { CalendarOpenAction } from "@tutao/native-bridge/generatedIpc/enums"
import { lang, MaybeTranslation, TranslationKey } from "../../../ui/utils/LanguageViewModel.js"
import { decodeBase64, lazyAsync, newPromise, noOp, ofClass } from "@tutao/utils"
import { AppType, CancelledError, EnvProvider } from "@tutao/app-env"
import { UserError } from "../api/main/UserError.js"
import m from "mithril"
import { Dialog } from "../../../ui/base/Dialog.js"
import { AttachmentType, getAttachmentType } from "../../../ui/AttachmentBubble.js"
import { showRequestPasswordDialog } from "../misc/passwords/PasswordRequestDialog.js"
import { LoginController } from "../api/main/LoginController.js"
import { MailboxModel } from "../mailFunctionality/MailboxModel.js"
import { UsageTestController } from "@tutao/usagetests"
import { NativeFileApp } from "../../../app-kit/native-bridge/common/FileApp.js"
import { NativePushServiceApp } from "./NativePushServiceApp.js"
import { locator } from "../api/main/CommonLocator.js"
import { BlobFacade } from "../api/worker/facades/lazy/BlobFacade"
import { isHighestTierPlan } from "../../../entities/sys/Utils"
import { ContactTypeRef } from "@tutao/entities/tutanota"
import { Singletons } from "../../../platform-kit/singletons/singleton"

export class WebCommonNativeFacade implements CommonNativeFacade {
	constructor(
		private readonly logins: LoginController,
		private readonly mailboxModel: MailboxModel,
		private readonly usageTestController: UsageTestController,
		private readonly fileApp: lazyAsync<NativeFileApp>,
		private readonly pushService: lazyAsync<NativePushServiceApp>,
		private readonly fileImportHandler: (filesUris: ReadonlyArray<string>) => unknown,
		readonly openMailBox: (userId: string, address: string, requestedPath: string | null) => Promise<void>,
		readonly openCalendar: (userId: string, action: CalendarOpenAction, date: string | null, eventId: string | null) => Promise<void>,
		private readonly appType: AppType,
		readonly openSettings: (path: string) => Promise<void>,
		private readonly blobFacade: BlobFacade,
	) {}

	async sendLogs(logs: string): Promise<void> {
		const { showSendErrorDialog } = await import("../misc/ErrorReporter.js")

		await this.logins.waitForFullLogin()
		return await showSendErrorDialog({
			name: "Widget Error",
			message: logs,
			stack: null,
		})
	}

	async openContactEditor(contactId: string): Promise<void> {
		await this.logins.waitForFullLogin()
		const { ContactEditor } = await import("../../mail-app/contacts/ContactEditor.js")
		const decodedContactId = decodeBase64("utf-8", contactId)
		const idParts = decodedContactId.split("/")
		try {
			const contact = await locator.entityClient.load(ContactTypeRef, [idParts[0], idParts[1]])
			const editor = new ContactEditor(locator.entityClient, contact)

			return editor.show()
		} catch (err) {
			console.error(err)
			return Dialog.message("contactNotFound_msg")
		}
	}

	/**
	 * create a mail editor as requested from the native side, ie because a
	 * mailto-link was clicked or the "Send as mail" option
	 * in LibreOffice/Windows Explorer was used.
	 *
	 * if a mailtoUrl is given:
	 *  * the other arguments will be ignored.
	 *  * confidential will be set to false
	 *
	 */
	async createMailEditor(
		filesUris: ReadonlyArray<string>,
		text: string,
		addresses: ReadonlyArray<string>,
		subject: string,
		mailToUrlString: string,
	): Promise<void> {
		const { newMailEditorFromTemplate, newMailtoUrlMailEditor } = await import("../../mail-app/mail/editor/MailEditor.js")
		const signatureModule = await import("../../mail-app/mail/signature/Signature")
		await this.logins.waitForPartialLogin()
		const mailboxDetails = await this.mailboxModel.getUserMailboxDetails()

		try {
			if (mailToUrlString) {
				const editor = await newMailtoUrlMailEditor(mailToUrlString, false, mailboxDetails).catch(ofClass(CancelledError, noOp))
				editor?.show()
			} else {
				const fileApp = await this.fileApp()
				const files = await fileApp.getFilesMetaData(filesUris)
				const allFilesAreVCards = files.length > 0 && files.every((file) => getAttachmentType(file.mimeType, file.name) === AttachmentType.CONTACT)
				const allFilesAreICS = files.length > 0 && files.every((file) => getAttachmentType(file.mimeType, file.name) === AttachmentType.CALENDAR)
				const allFilesAreMail = files.length > 0 && files.every((file) => getAttachmentType(file.mimeType, file.name) === AttachmentType.MAIL)

				if (this.appType === AppType.Calendar) {
					if (!allFilesAreICS) {
						return Dialog.message("invalidCalendarFile_msg")
					}

					return this.handleFileImport(filesUris)
				}

				let willImport = false
				if (allFilesAreVCards) {
					willImport = await Dialog.choice("vcardInSharingFiles_msg", [
						{
							text: "import_action",
							value: true,
						},
						{ text: "attachFiles_action", value: false },
					])
				} else if (allFilesAreICS) {
					willImport = await Dialog.choice("icsInSharingFiles_msg", [
						{
							text: "import_action",
							value: true,
						},
						{ text: "attachFiles_action", value: false },
					])
				} else if (Singletons.envProvider.isDesktop() && allFilesAreMail) {
					// importing mails is currently only allowed on plan LEGEND and UNLIMITED
					const currentPlanType = await locator.logins.getUserController().getPlanType()

					let importAction: { text: MaybeTranslation; value: boolean } = {
						text: "import_action",
						value: true,
					}
					let attachFilesAction: { text: MaybeTranslation; value: boolean } = {
						text: "attachFiles_action",
						value: false,
					}
					willImport = isHighestTierPlan(currentPlanType) && (await Dialog.choice("emlOrMboxInSharingFiles_msg", [importAction, attachFilesAction]))
				}

				if (willImport) {
					await this.handleFileImport(filesUris)
				} else {
					const address = (addresses && addresses[0]) || ""
					const recipients = address
						? {
								to: [
									{
										name: "",
										address: address,
									},
								],
							}
						: {}
					const props = this.logins.getUserController().props
					const customEmailSignatures = await signatureModule.loadCustomEmailSignatures(locator.entityClient, this.logins.getUserController())

					const editor = await newMailEditorFromTemplate(
						mailboxDetails,
						recipients,
						subject || (files.length > 0 ? files[0].name : ""),
						signatureModule.appendEmailSignature(text || "", props, customEmailSignatures, signatureModule.EmailSignatureContext.NewMail),
						files,
						undefined,
						undefined,
						true, // we want emails created in this method to always default to saving changes
					)

					editor?.show()
				}
			}
		} catch (e) {
			if (e instanceof UserError) {
				// noinspection ES6MissingAwait
				Dialog.message(lang.makeTranslation("error_msg", e.message))
			}
			throw e
		}
	}

	async invalidateAlarms(): Promise<void> {
		const pushService = await this.pushService()
		await pushService.reRegister()
	}

	async showAlertDialog(translationKey: string): Promise<void> {
		const { Dialog } = await import("../../../ui/base/Dialog.js")
		return Dialog.message(translationKey as TranslationKey)
	}

	async updateTheme(): Promise<void> {
		await locator.themeController.reloadTheme()
	}

	/**
	 * largely modeled after ChangePasswordOkAction, except that we're never changing the password with it and
	 * don't support bcrypt for this one.
	 */
	async promptForNewPassword(title: string, oldPassword: string | null): Promise<string> {
		const [{ Dialog }, { PasswordForm, PasswordModel }] = await Promise.all([import("../../../ui/base/Dialog.js"), import("../settings/PasswordForm.js")])
		const model = new PasswordModel(this.usageTestController, this.logins, {
			checkOldPassword: false,
			enforceStrength: false,
		})

		return newPromise((resolve, reject) => {
			const changePasswordOkAction = async (dialog: Dialog) => {
				const error = model.getErrorMessageId()

				if (error) {
					Dialog.message(error)
				} else {
					resolve(model.getNewPassword())
					dialog.close()
				}
			}

			Dialog.showActionDialog({
				title: lang.makeTranslation(title, title),
				child: () => m(PasswordForm, { model }),
				validator: async () => model.getErrorMessageId(),
				okAction: changePasswordOkAction,
				cancelAction: () => reject(new CancelledError("user cancelled operation")),
				allowCancel: true,
			})
		})
	}

	async promptForPassword(title: string): Promise<string> {
		const { Dialog } = await import("../../../ui/base/Dialog.js")

		return newPromise((resolve, reject) => {
			const dialog = showRequestPasswordDialog({
				title: lang.makeTranslation(title, title),
				action: async (pw) => {
					resolve(pw)
					dialog.close()
					return ""
				},
				cancel: {
					textId: "cancel_action",
					action: () => reject(new CancelledError("user cancelled operation")),
				},
			})
		})
	}

	/**
	 * Parse and handle files given a list of files URI.
	 * @param filesUris List of files URI to be parsed
	 */
	async handleFileImport(filesUris: ReadonlyArray<string>): Promise<void> {
		// Since we might be handling calendar files, we must wait for full login
		await this.logins.waitForFullLogin()
		await this.fileImportHandler(filesUris)
	}

	async downloadProgress(fileId: string, bytes: number): Promise<void> {
		await this.blobFacade.nativeDownloadProgress(fileId, bytes)
	}

	async uploadProgress(fileId: string, bytes: number): Promise<void> {
		await this.blobFacade.nativeUploadProgress(fileId, bytes)
	}
}
