import o, { assertThrows } from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import {
	InitializationVector,
	KDF_NONCE_LENGTH_BYTES,
	SymmetricCipherUtils,
	validateInitializationVectorLength,
	validateKdfNonceLength,
} from "@tutao/crypto/symmetric-cipher-utils"
import { AppName, AppNameEnum } from "../../../src/platform-kit/meta"
import { concat } from "../../../src/platform-kit/utils"
import { AeadWithInstanceKeySubKeys, AeadWithSessionKeySubKeys, AesCbcThenHmacSubKeys, SymmetricKeyDeriver } from "@tutao/crypto/symmetric-key-deriver"
import { SymmetricCipherFacade } from "../../../src/platform-kit/crypto/instance-pipeline-crypto/SymmetricCipherFacade"
import { AesCbcFacade } from "@tutao/crypto/aes-cbc-facade"
import {
	Aes256Key,
	AssociatedData,
	InstanceKeyProvider,
	MacTag,
	OwnerKeyProvider,
	random,
	sessionKeyProviderFromAvailableSessionKey,
	SymmetricCipherVersion,
	KeyVersion,
} from "../../../src/platform-kit/crypto"
import { AeadFacade } from "@tutao/crypto/aead-facade"
import { InstanceTypeId, makeKeyDerivationContext } from "../../../src/platform-kit/instance-pipeline/InstanceTypeContext"
import { CryptoError } from "../../../src/platform-kit/crypto/error"
import { ValueAssociatedData } from "../../../src/platform-kit/instance-pipeline/ValueAssociatedData"
import { ValuePath } from "../../../src/platform-kit/instance-pipeline/EncryptionContextPath"

o.spec("InstanceDecryptorTest", function () {
	let symmetricCipherUtils: SymmetricCipherUtils
	let symmetricKeyDeriver: SymmetricKeyDeriver
	let symmetricCipherFacade: SymmetricCipherFacade
	let aesCbcFacade: AesCbcFacade
	let aeadFacade: AeadFacade
	let aes256SubKeys: AesCbcThenHmacSubKeys
	let initializationVector: InitializationVector
	let macTag: MacTag
	let aeadGroupKey256SubKeys: AeadWithInstanceKeySubKeys
	let app: AppName
	let instanceTypeId: InstanceTypeId
	let ownerKey: Aes256Key
	let ownerKeyProvider: OwnerKeyProvider
	let emptyAssociatedData: AssociatedData

	o.beforeEach(function () {
		symmetricCipherUtils = new SymmetricCipherUtils(random)
		symmetricKeyDeriver = object()
		aesCbcFacade = object()
		aeadFacade = object()
		symmetricCipherFacade = new SymmetricCipherFacade(aesCbcFacade, aeadFacade, symmetricKeyDeriver, symmetricCipherUtils)
		aes256SubKeys = {
			cipherVersion: SymmetricCipherVersion.AesCbcThenHmac,
			encryptionKey: symmetricCipherUtils.aes256RandomKey(),
			authenticationKey: symmetricCipherUtils.aes256RandomKey(),
		}
		initializationVector = validateInitializationVectorLength(new Uint8Array(16))
		macTag = new Uint8Array(32) as MacTag
		aeadGroupKey256SubKeys = {
			cipherVersion: SymmetricCipherVersion.AeadWithInstanceKey,
			groupKeyVersion: 0,
			encryptionKey: symmetricCipherUtils.aes256RandomKey(),
			authenticationKey: symmetricCipherUtils.aes256RandomKey(),
		}
		app = AppNameEnum.Tutanota
		instanceTypeId = {
			app,
			id: 0,
			name: "name",
		}
		ownerKey = symmetricCipherUtils.aes256RandomKey()
		ownerKeyProvider = async () => ownerKey
		emptyAssociatedData = new ValueAssociatedData(ValuePath.fromPatchPath(app, ""))
	})

	o.test("instanceDecryptor cannot attempt decryption if it has no means to get the keys", async function () {
		const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(makeKeyDerivationContext(instanceTypeId), null, null, ownerKeyProvider, null)
		o.check(instanceDecryptor.canAttemptDecryption()).equals(false)
	})

	o.test("AEAD with instance key from group key decryption requires an ownerKeyProvider", async () => {
		const groupKeyVersion = 42 as KeyVersion
		const versionedDifferentAes256Key = { object: ownerKey, version: groupKeyVersion }
		const kdfNonce = validateKdfNonceLength(new Uint8Array(KDF_NONCE_LENGTH_BYTES))
		when(symmetricKeyDeriver.deriveSubKeysAeadWithInstanceKeyFromGroupKey(versionedDifferentAes256Key, kdfNonce, matchers.anything())).thenReturn(
			aeadGroupKey256SubKeys,
		)
		const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(makeKeyDerivationContext(instanceTypeId), null, kdfNonce, null, null)
		const keyVersionLengthByte = 0
		const cipherVersion = SymmetricCipherVersion.AeadWithInstanceKey
		const ciphertext = new Uint8Array()
		const versionedCiphertext = concat(Uint8Array.of(cipherVersion, keyVersionLengthByte, groupKeyVersion), initializationVector.bytes, ciphertext, macTag)
		o.check(instanceDecryptor.canAttemptDecryption()).equals(false)
		await assertThrows(CryptoError, async () => await instanceDecryptor.getValueDecryptor(versionedCiphertext, emptyAssociatedData))
	})

	o.test("Aes sub-keys get cached", async function () {
		const cipherVersion = SymmetricCipherVersion.AesCbcThenHmac
		const differentAes256Key = symmetricCipherUtils.aes256RandomKey()
		when(symmetricKeyDeriver.deriveSubKeysAesCbc(differentAes256Key, cipherVersion)).thenReturn(aes256SubKeys)
		const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
			makeKeyDerivationContext(instanceTypeId),
			sessionKeyProviderFromAvailableSessionKey(differentAes256Key),
			null,
			null,
			null,
		)
		const ciphertext = new Uint8Array()
		const versionedCiphertext = concat(Uint8Array.of(cipherVersion), initializationVector.bytes, ciphertext, macTag)
		const firstValueDecryptor = await instanceDecryptor.getValueDecryptor(versionedCiphertext, emptyAssociatedData)
		verify(symmetricKeyDeriver.deriveSubKeysAesCbc(differentAes256Key, matchers.anything()), { times: 0 })
		await firstValueDecryptor.getValue()
		verify(symmetricKeyDeriver.deriveSubKeysAesCbc(differentAes256Key, cipherVersion), { times: 1 })
		o.check(instanceDecryptor["instanceAesSubKeyCache"].get({ cipherVersion: cipherVersion, aesKey: differentAes256Key })).equals(aes256SubKeys)
		const secondValueDecryptor = await instanceDecryptor.getValueDecryptor(versionedCiphertext, emptyAssociatedData)
		await secondValueDecryptor.getValue()
		verify(symmetricKeyDeriver.deriveSubKeysAesCbc(differentAes256Key, cipherVersion), { times: 1 })
		o.check(instanceDecryptor.canAttemptDecryption()).equals(true)
	})

	o.test("Aead sub-keys get cached", async function () {
		const groupKeyVersion = 42 as KeyVersion
		const versionedDifferentAes256Key = { object: ownerKey, version: groupKeyVersion }
		const kdfNonce = validateKdfNonceLength(new Uint8Array(KDF_NONCE_LENGTH_BYTES))
		when(symmetricKeyDeriver.deriveSubKeysAeadWithInstanceKeyFromGroupKey(versionedDifferentAes256Key, kdfNonce, matchers.anything())).thenReturn(
			aeadGroupKey256SubKeys,
		)
		const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(makeKeyDerivationContext(instanceTypeId), null, kdfNonce, ownerKeyProvider, null)
		const keyVersionLengthByte = 0
		const cipherVersion = SymmetricCipherVersion.AeadWithInstanceKey
		const ciphertext = new Uint8Array()
		const versionedCiphertext = concat(Uint8Array.of(cipherVersion, keyVersionLengthByte, groupKeyVersion), initializationVector.bytes, ciphertext, macTag)
		const firstValueDecryptor = await instanceDecryptor.getValueDecryptor(versionedCiphertext, emptyAssociatedData)
		verify(symmetricKeyDeriver.deriveSubKeysAeadWithInstanceKeyFromGroupKey(versionedDifferentAes256Key, kdfNonce, matchers.anything()), { times: 0 })
		await firstValueDecryptor.getValue()
		verify(symmetricKeyDeriver.deriveSubKeysAeadWithInstanceKeyFromGroupKey(versionedDifferentAes256Key, kdfNonce, matchers.anything()), { times: 1 })
		o.check(instanceDecryptor["instanceAeadSubKeyCache"].get({ cipherVersion: cipherVersion, aesKey: ownerKey })).equals(aeadGroupKey256SubKeys)
		const secondValueDecryptor = await instanceDecryptor.getValueDecryptor(versionedCiphertext, emptyAssociatedData)
		await secondValueDecryptor.getValue()
		verify(symmetricKeyDeriver.deriveSubKeysAeadWithInstanceKeyFromGroupKey(versionedDifferentAes256Key, kdfNonce, matchers.anything()), { times: 1 })
		o.check(instanceDecryptor.canAttemptDecryption()).equals(true)
	})

	o.test("Assembles correct associated data for AEAD with instance key from group key", async function () {
		const groupKeyVersion = 42 as KeyVersion
		const versionedDifferentAes256Key = { object: ownerKey, version: groupKeyVersion }
		const kdfNonce = validateKdfNonceLength(new Uint8Array(KDF_NONCE_LENGTH_BYTES))
		when(symmetricKeyDeriver.deriveSubKeysAeadWithInstanceKeyFromGroupKey(versionedDifferentAes256Key, kdfNonce, matchers.anything())).thenReturn(
			aeadGroupKey256SubKeys,
		)
		const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(makeKeyDerivationContext(instanceTypeId), null, kdfNonce, ownerKeyProvider, null)
		const keyVersionLengthByte = 0
		const cipherVersion = SymmetricCipherVersion.AeadWithInstanceKey
		const ciphertext = new Uint8Array()
		const versionedCiphertext = concat(Uint8Array.of(cipherVersion, keyVersionLengthByte, groupKeyVersion), initializationVector.bytes, ciphertext, macTag)
		const fieldPath = "superCoolFieldPath"
		const valueAssociatedData = new ValueAssociatedData(ValuePath.fromPatchPath(app, fieldPath))
		const valueDecryptor = await instanceDecryptor.getValueDecryptor(versionedCiphertext, valueAssociatedData)
		o.check((valueDecryptor["associatedData"] as ValueAssociatedData)["valuePath"].getPath()).deepEquals(fieldPath)
		o.check(instanceDecryptor.canAttemptDecryption()).equals(true)
	})

	o.test("Assembles correct associated data for AEAD with instance key from instance key", async function () {
		const groupKeyVersion = 42 as KeyVersion
		const instanceKeyProvider: InstanceKeyProvider = async (groupKeyVersion) => {
			return { object: symmetricCipherUtils.aes256RandomKey(), version: groupKeyVersion }
		}
		when(symmetricKeyDeriver.deriveSubKeysAeadWithInstanceKeyFromInstanceKey(await instanceKeyProvider(groupKeyVersion), matchers.anything())).thenReturn(
			aeadGroupKey256SubKeys,
		)
		const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(makeKeyDerivationContext(instanceTypeId), null, null, null, instanceKeyProvider)
		const keyVersionLengthByte = 0
		const cipherVersion = SymmetricCipherVersion.AeadWithInstanceKey
		const ciphertext = new Uint8Array()
		const versionedCiphertext = concat(Uint8Array.of(cipherVersion, keyVersionLengthByte, groupKeyVersion), initializationVector.bytes, ciphertext, macTag)
		const fieldPath = "superCoolFieldPath"
		const valueAssociatedData = new ValueAssociatedData(ValuePath.fromPatchPath(app, fieldPath))
		const valueDecryptor = await instanceDecryptor.getValueDecryptor(versionedCiphertext, valueAssociatedData)
		o.check((valueDecryptor["associatedData"] as ValueAssociatedData)["valuePath"].getPath()).deepEquals(fieldPath)
		o.check(instanceDecryptor.canAttemptDecryption()).equals(true)
	})

	o.test("Assembles correct associated data for AEAD with session key", async function () {
		const differentAes256Key = symmetricCipherUtils.aes256RandomKey()
		const cipherVersion = SymmetricCipherVersion.AeadWithSessionKey
		const aeadSessionKey256SubKeys: AeadWithSessionKeySubKeys = {
			cipherVersion,
			encryptionKey: symmetricCipherUtils.aes256RandomKey(),
			authenticationKey: symmetricCipherUtils.aes256RandomKey(),
		}
		when(symmetricKeyDeriver.deriveSubKeysAeadWithSessionKey(differentAes256Key, matchers.anything())).thenReturn(aeadSessionKey256SubKeys)
		const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
			makeKeyDerivationContext(instanceTypeId),
			sessionKeyProviderFromAvailableSessionKey(differentAes256Key),
			null,
			null,
			null,
		)
		const ciphertext = new Uint8Array()
		const versionedCiphertext = concat(Uint8Array.of(cipherVersion), initializationVector.bytes, ciphertext, macTag)
		const fieldPath = "superCoolFieldPath"
		const valueAssociatedData = new ValueAssociatedData(ValuePath.fromPatchPath(app, fieldPath))
		const valueDecryptor = await instanceDecryptor.getValueDecryptor(versionedCiphertext, valueAssociatedData)
		o.check((valueDecryptor["associatedData"] as ValueAssociatedData)["valuePath"].getPath()).deepEquals(fieldPath)
		o.check(instanceDecryptor.canAttemptDecryption()).equals(true)
	})
})
