import { Dialog } from "../../../../ui/base/Dialog"
import { IdentityKeyQrVerificationResult, IdentityKeySourceOfTrust, IdentityKeyVerificationMethod } from "../../../../platform-kit/app-env"
import { KeyVerificationFacade } from "../../../../platform-kit/base/facades/lazy/KeyVerificationFacade"
import { DesktopSystemFacade, MobileSystemFacade } from "@tutao/native-bridge/generatedIpc/types"
import { UsageTestController } from "@tutao/usagetests"
import { MultiPageDialog } from "../../../../ui/dialogs/MultiPageDialog"
import m from "mithril"
import { lang } from "../../../../ui/utils/LanguageViewModel"
import { ButtonType } from "../../../../ui/base/Button"
import { MethodSelectionPage } from "./dialogpages/MethodSelectionPage"
import { VerificationByManualInputPage } from "./dialogpages/VerificationByManualInputPage"
import { KeyVerificationModel } from "./KeyVerificationModel"
import { VerificationResultPage } from "./dialogpages/VerificationResultPage"
import { QrCodePageErrorType, VerificationByQrCodeInputPage } from "./dialogpages/VerificationByQrCodeInputPage"
import { VerificationErrorPage } from "./dialogpages/VerificationErrorPage"
import { KeyVerificationUsageTestUtils } from "./KeyVerificationUsageTestUtils"
import { PublicIdentityKeyProvider } from "../../../../platform-kit/base/base-crypto/PublicIdentityKeyProvider"
import { FingerprintMismatchInfoPage } from "./dialogpages/FingerprintMismatchInfoPage"
import { FingerprintMismatchKeepPage } from "./dialogpages/FingerprintMismatchKeepPage"
import { assertNotNull } from "../../../../platform-kit/utils"
import { WindowFacadeSingleton } from "../../misc/WindowFacade"
import { Keys } from "../../../../ui/utils/KeyboardKeys"

enum KeyVerificationDialogPages {
	CHOOSE_METHOD = "CHOOSE_METHOD",
	MANUAL_INPUT_METHOD = "MANUAL_INPUT_METHOD",
	QR_CODE_INPUT_METHOD = "QR_CODE_INPUT_METHOD",
	SUCCESS = "SUCCESS",
	ERROR = "ERROR",
	FINGERPRINT_MISMATCH_INFO = "FINGERPRINT_MISMATCH_INFO",
	FINGERPRINT_MISMATCH_KEEP_CONFIRM = "FINGERPRINT_MISMATCH_KEEP_CONFIRM",
}

/**
 * Entry point to the key verification dialog, which guides the user through the process of verifying a contact.
 */
export async function showKeyVerificationDialog(
	keyVerificationFacade: KeyVerificationFacade,
	desktopSystemFacade: DesktopSystemFacade,
	mobileSystemFacade: MobileSystemFacade,
	usageTestController: UsageTestController,
	publicIdentityKeyProvider: PublicIdentityKeyProvider,
	reloadParent: () => Promise<void>,
): Promise<void> {
	const textUsageTest = usageTestController.getTest("crypto.keyVerification.text")
	const qrUsageTest = usageTestController.getTest("crypto.keyVerification.qr")
	const regretUsageTest = usageTestController.getTest("crypto.keyVerification.regret")
	const keyVerificationUsageTestUtils = new KeyVerificationUsageTestUtils(textUsageTest, qrUsageTest, regretUsageTest)

	const model = new KeyVerificationModel(
		keyVerificationFacade,
		desktopSystemFacade,
		mobileSystemFacade,
		keyVerificationUsageTestUtils,
		publicIdentityKeyProvider,
	)
	let lastError: QrCodePageErrorType | null = null

	const multiPageDialog: Dialog = new MultiPageDialog<KeyVerificationDialogPages>(
		KeyVerificationDialogPages.CHOOSE_METHOD,
		(dialog, navigateToPage, goBack) => ({
			[KeyVerificationDialogPages.CHOOSE_METHOD]: {
				content: m(MethodSelectionPage, {
					model,
					goToEmailInputPage: () => {
						navigateToPage(KeyVerificationDialogPages.MANUAL_INPUT_METHOD)
					},
					goToQrScanPage: () => navigateToPage(KeyVerificationDialogPages.QR_CODE_INPUT_METHOD),
				}),
				title: lang.get("keyManagement.keyVerification_label"),
				leftAction: {
					type: ButtonType.Secondary,
					click: () => dialog.close(),
					label: "back_action",
					title: "back_action",
				},
				rightAction: {
					type: ButtonType.Secondary,
					click: () => dialog.close(),
					label: "close_alt",
					title: "close_alt",
				},
			},
			[KeyVerificationDialogPages.MANUAL_INPUT_METHOD]: {
				content: m(VerificationByManualInputPage, {
					model,
					goToSuccessPage: async () => {
						await reloadParent()
						navigateToPage(KeyVerificationDialogPages.SUCCESS)
					},
					gotToMismatchPage: () => navigateToPage(KeyVerificationDialogPages.FINGERPRINT_MISMATCH_INFO),
				}),
				title: lang.get("keyManagement.keyVerification_label"),
				leftAction: {
					type: ButtonType.Secondary,
					click: () => goBack(KeyVerificationDialogPages.CHOOSE_METHOD),
					label: "back_action",
					title: "back_action",
				},
				rightAction: {
					type: ButtonType.Secondary,
					click: () => {
						dialog.close()
						reloadParent()
					},
					label: "close_alt",
					title: "close_alt",
				},
			},
			[KeyVerificationDialogPages.QR_CODE_INPUT_METHOD]: {
				content: m(VerificationByQrCodeInputPage, {
					model,
					goToSuccessPage: async () => {
						await reloadParent()
						navigateToPage(KeyVerificationDialogPages.SUCCESS)
					},
					goToErrorPage: (err: QrCodePageErrorType) => {
						lastError = err
						navigateToPage(KeyVerificationDialogPages.ERROR, true)
					},
					goToMismatchPage: () => navigateToPage(KeyVerificationDialogPages.FINGERPRINT_MISMATCH_INFO),
				}),
				title: lang.get("keyManagement.keyVerification_label"),
				leftAction: {
					type: ButtonType.Secondary,
					click: () => goBack(KeyVerificationDialogPages.CHOOSE_METHOD),
					label: "back_action",
					title: "back_action",
				},
				rightAction: {
					type: ButtonType.Secondary,
					click: () => dialog.close(),
					label: "close_alt",
					title: "close_alt",
				},
			},
			[KeyVerificationDialogPages.SUCCESS]: {
				content: m(VerificationResultPage, {
					model,
					close: () => {
						dialog.close()
					},
				}),
				title: lang.get("keyManagement.keyVerification_label"),
				rightAction: {
					type: ButtonType.Secondary,
					click: () => dialog.close(),
					label: "close_alt",
					title: "close_alt",
				},
			},
			[KeyVerificationDialogPages.ERROR]: {
				content: m(VerificationErrorPage, {
					model,
					error: lastError,
					retryAction: () => navigateToPage(KeyVerificationDialogPages.QR_CODE_INPUT_METHOD),
				}),
				title: lang.get("keyManagement.keyVerification_label"),
				rightAction: {
					type: ButtonType.Secondary,
					click: () => dialog.close(),
					label: "close_alt",
					title: "close_alt",
				},
			},
			[KeyVerificationDialogPages.FINGERPRINT_MISMATCH_INFO]: {
				content: m(FingerprintMismatchInfoPage, {
					model,
					goToDeletePage: async () => {
						if (model.getChosenMethod() === IdentityKeyVerificationMethod.text) {
							navigateToPage(KeyVerificationDialogPages.MANUAL_INPUT_METHOD)
						} else {
							await model.deleteAndReloadTrustedKey()
							model.compareFingerprint()
							if (model.getKeyVerificationResult() === IdentityKeyQrVerificationResult.QR_OK) {
								await model.trust(IdentityKeyVerificationMethod.qr)
								await reloadParent()
								navigateToPage(KeyVerificationDialogPages.SUCCESS)
							} else if (model.getKeyVerificationResult() === IdentityKeyQrVerificationResult.QR_FINGERPRINT_MISMATCH) {
								// this is the state we are expected to be on after deleting, so do nothing elso here
							} else {
								navigateToPage(KeyVerificationDialogPages.ERROR)
							}
							navigateToPage(KeyVerificationDialogPages.QR_CODE_INPUT_METHOD)
						}
					},
				}),
				rightAction: {
					type: ButtonType.Secondary,
					click: () => {
						const sourceOfTrust = assertNotNull(model.getPublicIdentity()).trustDbEntry.sourceOfTrust
						if (sourceOfTrust === IdentityKeySourceOfTrust.TOFU) {
							navigateToPage(KeyVerificationDialogPages.FINGERPRINT_MISMATCH_KEEP_CONFIRM)
						} else {
							dialog.close()
						}
					},
					label: "close_alt",
					title: "close_alt",
				},
			},
			[KeyVerificationDialogPages.FINGERPRINT_MISMATCH_KEEP_CONFIRM]: {
				content: m(FingerprintMismatchKeepPage, {
					model,
				}),
				rightAction: {
					type: ButtonType.Secondary,
					click: () => {
						dialog.close()
					},
					label: "close_alt",
					title: "close_alt",
				},
				leftAction: {
					type: ButtonType.Secondary,
					click: () => goBack(KeyVerificationDialogPages.FINGERPRINT_MISMATCH_INFO),
					label: "back_action",
					title: "back_action",
				},
			},
		}),
		WindowFacadeSingleton.windowFacade,
	)
		.getDialog()
		.addShortcut({
			help: "close_alt",
			key: Keys.ESC,
			exec: () => multiPageDialog.close(),
		})
		.show()
}
