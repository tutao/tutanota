import o, { assertThrows } from "@tutao/otest"
import { KeyVerificationModel } from "../../../../src/applications/common/settings/keymanagement/KeyVerificationModel"
import { KeyVerificationFacade } from "../../../../src/platform-kit/base/facades/lazy/KeyVerificationFacade"
import { MobileSystemFacade } from "../../../../src/app-kit/native-bridge/common/generatedipc/types/MobileSystemFacade.js"
import { KeyVerificationUsageTestUtils } from "../../../../src/applications/common/settings/keymanagement/KeyVerificationUsageTestUtils"
import { matchers, object, verify, when } from "testdouble"

import { Versioned } from "../../../../src/platform-kit/utils"
import { PermissionType } from "../../../../src/app-kit/native-bridge/common/generatedipc/types/PermissionType.js"
import { QRCode } from "jsqr"
import { PublicIdentityKeyProvider } from "../../../../src/platform-kit/base/base-crypto/PublicIdentityKeyProvider"
import {
	EnvType,
	IdentityKeyQrVerificationResult,
	IdentityKeySourceOfTrust,
	IdentityKeyVerificationMethod,
	Mode,
	ProgrammingError,
} from "../../../../src/platform-kit/app-env"
import { DesktopSystemFacade } from "../../../../src/app-kit/native-bridge/common/generatedipc/types/DesktopSystemFacade.js"
import { SigningPublicKey } from "../../../../src/platform-kit/crypto/encryption/Ed25519"
import { PublicKeyIdentifierType } from "../../../../src/platform-kit/crypto"
import { TrustDBEntry } from "../../../../src/platform-kit/base/base-crypto/persistence/IdentityKeyTrustDatabase"
import { Singletons } from "../../../../src/platform-kit/singletons/singleton"

o.spec("KeyVerificationModelTest", function () {
	let keyVerificationModel: KeyVerificationModel
	let keyVerificationFacade: KeyVerificationFacade
	let desktopSystemFacade: DesktopSystemFacade
	let mobileSystemFacade: MobileSystemFacade
	let keyVerificationTestUtils: KeyVerificationUsageTestUtils
	let publicIdentityKeyProvider: PublicIdentityKeyProvider

	o.beforeEach(function () {
		keyVerificationFacade = object()
		desktopSystemFacade = object()
		mobileSystemFacade = object()
		keyVerificationTestUtils = object()
		publicIdentityKeyProvider = object()

		keyVerificationModel = new KeyVerificationModel(
			keyVerificationFacade,
			desktopSystemFacade,
			mobileSystemFacade,
			keyVerificationTestUtils,
			publicIdentityKeyProvider,
		)
	})

	o.spec("test handleMethodSwitch()", function () {
		o("start text verification", async function () {
			await keyVerificationModel.handleMethodSwitch(IdentityKeyVerificationMethod.text)

			verify(keyVerificationTestUtils.start(IdentityKeyVerificationMethod.text))
			verify(keyVerificationTestUtils.regret(), { times: 0 })

			o(keyVerificationModel.getChosenMethod()).equals(IdentityKeyVerificationMethod.text)
		})

		o("start qr verification", async function () {
			await keyVerificationModel.handleMethodSwitch(IdentityKeyVerificationMethod.qr)

			verify(keyVerificationTestUtils.start(IdentityKeyVerificationMethod.qr))
			verify(keyVerificationTestUtils.regret(), { times: 0 })

			o(keyVerificationModel.getChosenMethod()).equals(IdentityKeyVerificationMethod.qr)
		})

		o("start text verification with regret", async function () {
			await keyVerificationModel.handleMethodSwitch(IdentityKeyVerificationMethod.qr)
			await keyVerificationModel.handleMethodSwitch(IdentityKeyVerificationMethod.text)

			verify(keyVerificationTestUtils.start(IdentityKeyVerificationMethod.text))
			verify(keyVerificationTestUtils.regret())

			o(keyVerificationModel.getChosenMethod()).equals(IdentityKeyVerificationMethod.text)
		})
	})

	o.spec("test loadIdentityKeyForMailAddress()", function () {
		o("success", async function () {
			const trustDBEntry: TrustDBEntry = {
				publicIdentityKey: object(),
				sourceOfTrust: object(),
			}

			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve(trustDBEntry)
			when(keyVerificationFacade.calculateFingerprint(trustDBEntry.publicIdentityKey)).thenResolve("aabbccdd")

			const publicIdentity = await keyVerificationModel.loadIdentityKeyForMailAddress("alice@tuta.com")

			verify(
				publicIdentityKeyProvider.loadPublicIdentityKey({
					identifier: "alice@tuta.com",
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				}),
			)
			o(publicIdentity).deepEquals({
				fingerprint: "aabbccdd",
				trustDbEntry: trustDBEntry,
				mailAddress: "alice@tuta.com",
			})
		})

		o("no identity key", async function () {
			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve(null)

			const publicIdentity = await keyVerificationModel.loadIdentityKeyForMailAddress("alice@tuta.com")
			o(publicIdentity).equals(null)
		})
		o("no trust database results in programming error", async function () {
			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve({
				sourceOfTrust: IdentityKeySourceOfTrust.Not_Supported,
				publicIdentityKey: object(),
			})

			await assertThrows(ProgrammingError, async () => await keyVerificationModel.loadIdentityKeyForMailAddress("alice@tuta.com"))
		})
	})

	o.spec("test trust()", function () {
		o("success", async function () {
			const trustDBEntry: TrustDBEntry = {
				publicIdentityKey: object(),
				sourceOfTrust: object(),
			}

			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve(trustDBEntry)

			await keyVerificationModel.loadIdentityKeyForMailAddress("alice@tuta.com")

			await keyVerificationModel.trust(IdentityKeyVerificationMethod.text)
			verify(keyVerificationFacade.trust("alice@tuta.com", trustDBEntry.publicIdentityKey, IdentityKeySourceOfTrust.Manual))
			verify(keyVerificationTestUtils.verified(IdentityKeyVerificationMethod.text))

			await keyVerificationModel.trust(IdentityKeyVerificationMethod.qr)
			verify(keyVerificationFacade.trust("alice@tuta.com", trustDBEntry.publicIdentityKey, IdentityKeySourceOfTrust.Manual))
			verify(keyVerificationTestUtils.verified(IdentityKeyVerificationMethod.qr))
		})
	})

	o.spec("test requestCameraPermission() on mobile", function () {
		const androidEnv: Partial<EnvType> = { mode: Mode.Android }

		o("permission already given", async function () {
			when(mobileSystemFacade.hasPermission(PermissionType.Camera)).thenResolve(true)
			const success = await keyVerificationModel.requestCameraPermission()

			verify(mobileSystemFacade.requestPermission(PermissionType.Camera), { times: 0 })
			o(success).equals(true)
		})

		o("permission not given, but granted successfully by user", async function () {
			when(mobileSystemFacade.hasPermission(PermissionType.Camera)).thenResolve(false, true)
			const success = await Singletons.withOverriddenEnvForTest(androidEnv, () => keyVerificationModel.requestCameraPermission())

			verify(mobileSystemFacade.requestPermission(PermissionType.Camera))
			o(success).equals(true)
		})

		o("permission not given, and denied by user", async function () {
			when(mobileSystemFacade.hasPermission(PermissionType.Camera)).thenResolve(false)
			when(mobileSystemFacade.requestPermission(PermissionType.Camera)).thenReject(new Error("error"))

			const success = await Singletons.withOverriddenEnvForTest(androidEnv, () => keyVerificationModel.requestCameraPermission())

			verify(mobileSystemFacade.requestPermission(PermissionType.Camera))
			o(success).equals(false)
		})
	})

	o.spec("test requestCameraPermission() on desktop macOS", function () {
		const desktopEnv: Partial<EnvType> = { mode: Mode.Darwin }

		o("permission already given", async function () {
			when(desktopSystemFacade.requestVideoPermission()).thenResolve(true)
			const success = await Singletons.withOverriddenEnvForTest(desktopEnv, () => keyVerificationModel.requestCameraPermission())

			verify(desktopSystemFacade.requestVideoPermission(), { times: 1 })
			o(success).equals(true)
		})

		o("permission not given, and denied by user", async function () {
			when(desktopSystemFacade.requestVideoPermission()).thenResolve(false)

			const success = await Singletons.withOverriddenEnvForTest(desktopEnv, () => keyVerificationModel.requestCameraPermission())

			verify(desktopSystemFacade.requestVideoPermission())
			o(success).equals(false)
		})
	})

	o.spec("test validateQrCodeAddress()", function () {
		o("success", async function () {
			const qrCode: QRCode = object()
			let result: IdentityKeyQrVerificationResult
			const trustDBEntry: TrustDBEntry = {
				publicIdentityKey: object(),
				sourceOfTrust: object(),
			}
			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve(trustDBEntry)
			when(keyVerificationFacade.calculateFingerprint(matchers.anything())).thenResolve("aabbccdd")

			qrCode.data = `{"mailAddress": "alice@tuta.com", "fingerprint": "aabbccdd"}`

			result = await keyVerificationModel.validateQrCodeAddress(qrCode)

			o(result).equals(IdentityKeyQrVerificationResult.QR_OK)
			o(keyVerificationModel.getKeyVerificationResult()).equals(IdentityKeyQrVerificationResult.QR_OK)
			verify(
				publicIdentityKeyProvider.loadPublicIdentityKey({
					identifier: "alice@tuta.com",
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				}),
			)
			verify(keyVerificationFacade.calculateFingerprint(trustDBEntry.publicIdentityKey))
		})

		o("email address normalization", async function () {
			const qrCode: QRCode = object()
			let result: IdentityKeyQrVerificationResult
			const trustDBEntry: TrustDBEntry = {
				publicIdentityKey: object(),
				sourceOfTrust: object(),
			}
			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve(trustDBEntry)
			when(keyVerificationFacade.calculateFingerprint(matchers.anything())).thenResolve("aabbccdd")

			qrCode.data = `{"mailAddress": "ALicE@Tuta.COM", "fingerprint": "aabbccdd"}`

			result = await keyVerificationModel.validateQrCodeAddress(qrCode)

			o(result).equals(IdentityKeyQrVerificationResult.QR_OK)
			o(keyVerificationModel.getKeyVerificationResult()).equals(IdentityKeyQrVerificationResult.QR_OK)
			verify(
				publicIdentityKeyProvider.loadPublicIdentityKey({
					identifier: "alice@tuta.com",
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				}),
			)
			verify(keyVerificationFacade.calculateFingerprint(trustDBEntry.publicIdentityKey))
		})

		o("malformed JSON payload", async function () {
			const qrCode: QRCode = object()
			qrCode.data = "this is no json"

			const result = await keyVerificationModel.validateQrCodeAddress(qrCode)
			o(result).equals(IdentityKeyQrVerificationResult.QR_MALFORMED_PAYLOAD)
		})

		o("valid JSON payload with missing properties", async function () {
			const qrCode: QRCode = object()
			let result: IdentityKeyQrVerificationResult

			qrCode.data = `{"mailAddress": "alice@tuta.com"}`
			result = await keyVerificationModel.validateQrCodeAddress(qrCode)
			o(result).equals(IdentityKeyQrVerificationResult.QR_MALFORMED_PAYLOAD)

			qrCode.data = `{"fingerprint": "aabbccdd"}`
			result = await keyVerificationModel.validateQrCodeAddress(qrCode)
			o(result).equals(IdentityKeyQrVerificationResult.QR_MALFORMED_PAYLOAD)
		})

		o("no identity key for mail address", async function () {
			const qrCode: QRCode = object()
			let result: IdentityKeyQrVerificationResult
			const publicIdentityKey: Versioned<SigningPublicKey> = object()
			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve(null)

			qrCode.data = `{"mailAddress": "alice@tuta.com", "fingerprint": "aabbccdd"}`

			result = await keyVerificationModel.validateQrCodeAddress(qrCode)

			o(result).equals(IdentityKeyQrVerificationResult.QR_MAIL_ADDRESS_NOT_FOUND)
			o(keyVerificationModel.getKeyVerificationResult()).equals(IdentityKeyQrVerificationResult.QR_MAIL_ADDRESS_NOT_FOUND)
			verify(
				publicIdentityKeyProvider.loadPublicIdentityKey({
					identifier: "alice@tuta.com",
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				}),
			)
			verify(keyVerificationFacade.calculateFingerprint(matchers.anything()), { times: 0 })
		})

		o("fingerprint mismatch", async function () {
			const qrCode: QRCode = object()
			let result: IdentityKeyQrVerificationResult
			const trustDBEntry: TrustDBEntry = {
				publicIdentityKey: object(),
				sourceOfTrust: object(),
			}
			when(publicIdentityKeyProvider.loadPublicIdentityKey(matchers.anything())).thenResolve(trustDBEntry)
			when(keyVerificationFacade.calculateFingerprint(matchers.anything())).thenResolve("another fingerprint")

			qrCode.data = `{"mailAddress": "alice@tuta.com", "fingerprint": "aabbccdd"}`

			result = await keyVerificationModel.validateQrCodeAddress(qrCode)

			o(result).equals(IdentityKeyQrVerificationResult.QR_FINGERPRINT_MISMATCH)
			o(keyVerificationModel.getKeyVerificationResult()).equals(IdentityKeyQrVerificationResult.QR_FINGERPRINT_MISMATCH)
			verify(
				publicIdentityKeyProvider.loadPublicIdentityKey({
					identifier: "alice@tuta.com",
					identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				}),
			)
		})
	})
})
