import { Dialog, DialogType } from "../../../../ui/base/Dialog.js"
import { locator } from "../../api/main/CommonLocator.js"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog.js"
import m, { Children } from "mithril"
import { NotAuthenticatedError } from "@tutao/rest-client/error"
import { PasswordFormNew, PasswordModel } from "../../signup/components/PasswordFormNew.js"
import { PrimaryButton } from "../../../../ui/base/buttons/VariantButtons.js"
import { assertNonNull, assertNotNull, newPromise, ofClass } from "@tutao/utils"
import { User } from "@tutao/entities/sys"
import { asKdfType, DEFAULT_KDF_TYPE } from "../../../../platform-kit/base/base-crypto/Constants"
import { elementIdToId } from "@tutao/meta"

/** The form with the submit button at the bottom like in the other new style dialogs. */
function showPasswordFormDialog(model: PasswordModel, submit: (dialog: Dialog) => unknown, allowCancel: boolean = true): Dialog {
	const dialog = Dialog.showActionDialog({
		title: "changePassword_label",
		type: DialogType.Popup_M,
		child: (): Children => [
			m(".mt-16", m(PasswordFormNew, { model })),
			m(
				".flex-end.wrap.mt-24.gap-16",
				m(PrimaryButton, {
					width: "flex",
					label: "changePassword_label",
					onclick: async () => {
						const error = model.getErrorMessageId()
						if (error) {
							await Dialog.message(error)
						} else {
							await submit(dialog)
						}
					},
				}),
			),
		],
		okAction: null,
		allowCancel,
	})
	return dialog
}

/**
 *The admin does not have to enter the old password in addition to the new password (twice). The password strength is not enforced.
 */
export async function showChangeUserPasswordAsAdminDialog(user: User) {
	const model = new PasswordModel(locator.usageTestController, locator.logins, {
		checkOldPassword: false,
		enforceStrength: false,
		hideConfirmation: true,
	})

	const changeUserPasswordAsAdminOkAction = async (dialog: Dialog) => {
		showProgressDialog("pleaseWait_msg", locator.userManagementFacade.changeUserPassword(user, model.getNewPassword())).then(
			() => {
				Dialog.message("pwChangeValid_msg")
				dialog.close()
			},
			(e) => {
				console.error(e)
				Dialog.message("passwordResetFailed_msg")
			},
		)
	}

	showPasswordFormDialog(model, changeUserPasswordAsAdminOkAction)
}

async function storeNewPassword(
	currentUser: User,
	newPasswordData: {
		newEncryptedPassphrase: Base64
		newEncryptedPassphraseKey: Uint8Array<ArrayBuffer>
	} | null,
) {
	const credentialsProvider = locator.credentialsProvider
	const storedCredentials = await credentialsProvider.getCredentialsInfoByUserId(elementIdToId(currentUser._id))
	if (storedCredentials != null) {
		assertNonNull(newPasswordData, "encrypted password data is not provided")
		await credentialsProvider.replacePassword(storedCredentials, newPasswordData.newEncryptedPassphrase, newPasswordData.newEncryptedPassphraseKey)
	}
}

/**
 * The user must enter the old password in addition to the new password (twice). The password strength is enforced.
 */
export async function showChangeOwnPasswordDialog(allowCancel: boolean = true) {
	const model = new PasswordModel(locator.usageTestController, locator.logins, {
		checkOldPassword: true,
		enforceStrength: true,
	})

	const changeOwnPasswordOkAction = async (dialog: Dialog) => {
		const error = model.getErrorMessageId()

		if (error) {
			await Dialog.message(error)
		} else {
			const currentUser = locator.logins.getUserController().user
			const currentKdfType = asKdfType(currentUser.kdfVersion)
			const currentPasswordKeyData = {
				kdfType: currentKdfType,
				salt: assertNotNull(currentUser.salt),
				passphrase: model.getOldPassword(),
			}

			const newPasswordKeyData = {
				kdfType: DEFAULT_KDF_TYPE,
				passphrase: model.getNewPassword(),
			}

			return showProgressDialog("pleaseWait_msg", locator.loginFacade.changePassword(currentPasswordKeyData, newPasswordKeyData))
				.then(async (newPasswordData) => {
					dialog.close()

					// do not wait for it or catch the errors, we do not want to confuse the user with the password change if anything goes wrong
					storeNewPassword(currentUser, newPasswordData)

					await Dialog.message("pwChangeValid_msg")
				})
				.catch(
					ofClass(NotAuthenticatedError, (e) => {
						Dialog.message("oldPasswordInvalid_msg")
					}),
				)
				.catch((e) => {
					console.error(e)
					Dialog.message("passwordResetFailed_msg")
				})
		}
	}

	return newPromise<void>((resolve, reject) => {
		showPasswordFormDialog(
			model,
			async (dialog) => {
				try {
					await changeOwnPasswordOkAction(dialog)
					resolve()
				} catch (e) {
					reject(e)
				}
			},
			allowCancel,
		)
	})
}
