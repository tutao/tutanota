import o, { assertThrows, spy } from "@tutao/otest"
import {
	Aes,
	Aes256Key,
	AesCbcFacade,
	AesKey,
	AssociatedData,
	InstanceKeyProvider,
	KdfNonce,
	KeyEncryption,
	KeyVersion,
	PartialSubKeyInfoAesCbcThenHmac,
	random,
	SessionKeyDecryptor,
	sessionKeyProviderFromAvailableSessionKey,
	SubKeyInfoAeadWithInstanceKeyFromGroupKey,
	SubKeyInfoAeadWithInstanceKeyFromInstanceKey,
	SubKeyInfoWithSessionKeyAead,
	SubKeyInfoWithSessionKeyCbcThenHmac,
	SymmetricCipherUtils,
	SymmetricCipherVersion,
	VersionedAes256Key,
	VersionedKey,
} from "../../../src/platform-kit/crypto"
import { matchers, object, replace, verify, when } from "testdouble"
import { AppNameEnum, CardinalityEnum, ClientTypeModel, ModelValue, ServerTypeModel, ValueTypeEnum } from "../../../src/platform-kit/meta"
import {
	arrayEquals,
	assertNotNull,
	assertNull,
	base64ToUint8Array,
	neverNull,
	noOp,
	stringToUtf8Uint8Array,
	utf8Uint8ArrayToString,
} from "../../../src/platform-kit/utils"
import {
	CryptoMapper,
	DecryptedParsedInstance,
	DecryptedParsedValue,
	EncryptedParsedInstance,
	EncryptedParsedValue,
	LoggedInUserProvider,
	ModelMapper,
	SymmetricGroupKeyLoader,
} from "../../../src/platform-kit/instance-pipeline"
import {
	createEncryptedValueType,
	testAggregateModel,
	testAggregateOnAggregateModel,
	testTransferAggregatedTypeModel,
	testTypeModel,
} from "./InstancePipelineTestUtils"
import { CryptoError, SessionKeyNotFoundError } from "../../../src/platform-kit/crypto/error"
import { InstanceDecryptor } from "../../../src/platform-kit/crypto/instance-pipeline-crypto/decryption/InstanceDecryptor"
import { ValueDecryptor } from "../../../src/platform-kit/crypto/instance-pipeline-crypto/decryption/ValueDecryptor"
import { SymmetricCipherFacade } from "../../../src/platform-kit/crypto/instance-pipeline-crypto/SymmetricCipherFacade"
import { ParsedValue } from "../../../src/platform-kit/instance-pipeline/ParsedValue"
import { RootPath, ValuePath } from "../../../src/platform-kit/instance-pipeline/EncryptionContextPath"
import { ProgrammingError } from "../../../src/platform-kit/app-env"
import { InstanceTypeId, makeKeyDerivationContext } from "../../../src/platform-kit/instance-pipeline/InstanceTypeContext"
import { ValueAssociatedData } from "../../../src/platform-kit/instance-pipeline/ValueAssociatedData"
import { AeadFacade } from "@tutao/crypto/aead-facade"
import { SymmetricKeyDeriver } from "@tutao/crypto/symmetric-key-deriver"
import { CalendarRepeatRuleTypeRef } from "@tutao/entities/tutanota"
import { Nullable } from "../../../src/lang-api/common"

o.spec("CryptoMapperTest", () => {
	const symmetricCipherUtils = new SymmetricCipherUtils(random)
	const symmetricCipherFacade = new SymmetricCipherFacade(
		new AesCbcFacade(),
		new AeadFacade(symmetricCipherUtils),
		new SymmetricKeyDeriver(),
		symmetricCipherUtils,
	)
	const aes = new Aes(symmetricCipherFacade)
	const keyEncryption = new KeyEncryption(symmetricCipherFacade, aes)
	const keyLoader: SymmetricGroupKeyLoader = object()
	const modelMapper: ModelMapper = object()
	const userProvider: Nullable<LoggedInUserProvider> = object()
	const cryptoMapper: CryptoMapper = new CryptoMapper(symmetricCipherFacade, () => keyLoader, modelMapper, userProvider)
	const app = AppNameEnum.Tutanota
	const instanceTypeId: InstanceTypeId = {
		app,
		id: 0,
		name: "name",
	}
	const dummyValuePath: ValuePath = ValuePath.fromPatchPath(app, "")

	let decryptedParsedInstance: DecryptedParsedInstance
	const sampleEncryptedParsedInstance = (sk: AesKey) => {
		const encryptedAggregate = EncryptedParsedInstance.incomingFromServer(testAggregateModel as ServerTypeModel)
			.addAttributeById(2, ParsedValue.fromString("123"))
			.addAttributeById(6, ParsedValue.fromId("someCustomId"))
			.addAttributeById(
				9,
				ParsedValue.fromNestedItems([
					EncryptedParsedInstance.incomingFromServer(testAggregateOnAggregateModel as ServerTypeModel)
						.addAttributeById(17, ParsedValue.fromByteArray(aes.aesEncrypt(sk, Uint8Array.of(42))))
						.addAttributeById(10, ParsedValue.fromNull())
						.addAttributeById(11, ParsedValue.fromId("anotherCustomId")),
				]),
			)
			.addAttributeById(10, ParsedValue.fromIdList([]))
		return EncryptedParsedInstance.incomingFromServer(testTypeModel as ServerTypeModel)
			.addAttributeById(1, ParsedValue.fromByteArray(aes.aesEncrypt(sk, stringToUtf8Uint8Array("encrypted string"))))
			.addAttributeById(7, ParsedValue.fromByteArray(aes.aesEncrypt(sk, stringToUtf8Uint8Array("1"))))
			.addAttributeById(15, ParsedValue.fromByteArray(aes.aesEncrypt(sk, stringToUtf8Uint8Array("0"))))
			.addAttributeById(2, ParsedValue.fromNull())
			.addAttributeById(3, ParsedValue.fromNestedItems([encryptedAggregate]))
			.addAttributeById(4, ParsedValue.fromIdList(["associatedElementId"]))
			.addAttributeById(5, ParsedValue.fromString(new Date("2025-01-01T13:00:00.000Z").getTime().toString()))
			.addAttributeById(8, ParsedValue.fromIdTupleList([]))
			.addAttributeById(12, ParsedValue.fromId("some-id"))
			.addAttributeById(13, ParsedValue.fromIdTuple(["listId", "listElementId"]))
			.addAttributeById(14, ParsedValue.fromNull())
			.addAttributeById(16, ParsedValue.fromNull())
			.addAttributeById(17, ParsedValue.fromIdTupleList([]))
			.addAttributeById(21, ParsedValue.fromString("0"))
	}

	o.beforeEach(async () => {
		const parsedAggregate = DecryptedParsedInstance.outgoingToServer(testAggregateModel as ClientTypeModel)
			.addAttributeById(2, ParsedValue.fromString("123"))
			.addAttributeById(6, ParsedValue.fromString("aggregateId"))
			.addAttributeById(
				9,
				ParsedValue.fromNestedItems([
					DecryptedParsedInstance.outgoingToServer(testAggregateOnAggregateModel as ClientTypeModel)
						.addAttributeById(17, ParsedValue.fromByteArray(Uint8Array.of(42)))
						.addAttributeById(10, ParsedValue.fromNull())
						.addAttributeById(11, ParsedValue.fromId("anotherCustomId")),
				]),
			)
			.addAttributeById(10, ParsedValue.fromIdList([]))

		decryptedParsedInstance = makeDecryptedParsedInstance(testTypeModel as ClientTypeModel).addAttributeById(
			3,
			ParsedValue.fromNestedItems([parsedAggregate]),
		)
	})

	o.spec("decryptValue aesCbc", () => {
		o.test("decrypt string / number value", async () => {
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = "this is a string value"
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const decryptedValue = await cryptoMapper.decryptValue(
				createEncryptedValueType(ValueTypeEnum.String, CardinalityEnum.One),
				ParsedValue.fromByteArray(aes.aesEncrypt(sk, stringToUtf8Uint8Array(value))),
				instanceDecryptor,
				dummyValuePath,
			)
			o.check(decryptedValue.asString()).equals(value)
		})

		o.test("decrypt number value", async () => {
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = "516546"
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const decryptedValue = await cryptoMapper.decryptValue(
				createEncryptedValueType(ValueTypeEnum.Number, CardinalityEnum.One),
				ParsedValue.fromByteArray(aes.aesEncrypt(sk, stringToUtf8Uint8Array(value))),
				instanceDecryptor,
				dummyValuePath,
			)
			o.check(decryptedValue.asString()).equals(value)
		})

		o.test("decrypt boolean value", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Boolean, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)

			let value = "0"
			let encryptedValue = aes.aesEncrypt(sk, stringToUtf8Uint8Array(value))
			let decryptedValue = await cryptoMapper.decryptValue(valueType, ParsedValue.fromByteArray(encryptedValue), instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asBoolean()).equals(false)

			value = "1"
			encryptedValue = aes.aesEncrypt(sk, stringToUtf8Uint8Array(value))
			decryptedValue = await cryptoMapper.decryptValue(valueType, ParsedValue.fromByteArray(encryptedValue), instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asBoolean()).equals(true)
			value = "32498"
			encryptedValue = aes.aesEncrypt(sk, stringToUtf8Uint8Array(value))
			decryptedValue = await cryptoMapper.decryptValue(valueType, ParsedValue.fromByteArray(encryptedValue), instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asBoolean()).equals(true)
		})

		o.test("decrypt date value", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Date, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = new Date()
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const encryptedValue: EncryptedParsedValue = ParsedValue.fromByteArray(aes.aesEncrypt(sk, stringToUtf8Uint8Array(value.getTime().toString())))
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asDate()).deepEquals(value)
		})

		o.test("decrypt bytes value", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = random.generateRandomData(5)
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const encryptedValue: EncryptedParsedValue = ParsedValue.fromByteArray(aes.aesEncrypt(sk, value))
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(Array.from(decryptedValue.asByteArray())).deepEquals(Array.from(value))
		})

		o.test("decrypt compressedString", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.CompressedString, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = base64ToUint8Array("QHRlc3Q=")
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const encryptedValue: EncryptedParsedValue = ParsedValue.fromByteArray(aes.aesEncrypt(sk, value))
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asString()).equals("test")
		})

		o.test("decrypt compressedString w resize", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.CompressedString, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = base64ToUint8Array("X3RleHQgBQD//1FQdGV4dCA=")
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const encryptedValue: EncryptedParsedValue = ParsedValue.fromByteArray(aes.aesEncrypt(sk, value))
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asString()).equals(
				"text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text text ",
			)
		})

		o.test("decrypt empty compressedString", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.CompressedString, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const encryptedValue: EncryptedParsedValue = ParsedValue.fromByteArray(aes.aesEncrypt(sk, new Uint8Array([])))
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asString()).equals("")
		})

		o.test("do not decrypt null values", async () => {
			const sk = symmetricCipherUtils.aes256RandomKey()
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)

			const decryptNullValue = async (modelValue: ModelValue) => {
				const dec = await cryptoMapper.decryptValue(modelValue, ParsedValue.fromNull(), instanceDecryptor, dummyValuePath)
				return dec.getNullWhenNull()
			}

			o.check(await decryptNullValue(createEncryptedValueType(ValueTypeEnum.String, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptNullValue(createEncryptedValueType(ValueTypeEnum.Date, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptNullValue(createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptNullValue(createEncryptedValueType(ValueTypeEnum.Boolean, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptNullValue(createEncryptedValueType(ValueTypeEnum.Number, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptNullValue(createEncryptedValueType(ValueTypeEnum.CompressedString, CardinalityEnum.ZeroOrOne))).equals(null)
		})

		o.test("do not decrypt empty values with Cardinality.ZeroOrOne", async () => {
			const sk = symmetricCipherUtils.aes256RandomKey()
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const decryptEmptyValue = async (modelValue: ModelValue) => {
				const dec = await cryptoMapper.decryptValue(modelValue, ParsedValue.fromString(""), instanceDecryptor, dummyValuePath)
				return dec.getNullWhenNull()
			}

			o.check(await decryptEmptyValue(createEncryptedValueType(ValueTypeEnum.String, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptEmptyValue(createEncryptedValueType(ValueTypeEnum.Date, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptEmptyValue(createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptEmptyValue(createEncryptedValueType(ValueTypeEnum.Boolean, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptEmptyValue(createEncryptedValueType(ValueTypeEnum.Number, CardinalityEnum.ZeroOrOne))).equals(null)
			o.check(await decryptEmptyValue(createEncryptedValueType(ValueTypeEnum.CompressedString, CardinalityEnum.ZeroOrOne))).equals(null)
		})
	})

	o.spec("encryptValue", () => {
		o.test("encrypt string / number value", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.String, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = "this is a string value"
			const subKeyInfo = new SubKeyInfoWithSessionKeyCbcThenHmac(sk)
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, object())
			const encryptedValue = assertNotNull(cryptoMapper.encryptValue(valueType, ParsedValue.fromString(value), subKeyProvider, dummyValuePath))
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asString()).equals(value)
		})
		o.test("encrypt boolean value", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Boolean, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			let value = false
			const subKeyInfo = new SubKeyInfoWithSessionKeyCbcThenHmac(sk)
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, object())
			let encryptedValue = assertNotNull(cryptoMapper.encryptValue(valueType, ParsedValue.fromBoolean(value), subKeyProvider, dummyValuePath))
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			let decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asBoolean()).equals(false)
			value = true
			encryptedValue = assertNotNull(cryptoMapper.encryptValue(valueType, ParsedValue.fromBoolean(value), subKeyProvider, dummyValuePath))
			decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asBoolean()).equals(true)
		})

		o.test("encrypt date value", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Date, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = new Date()
			const subKeyInfo = new SubKeyInfoWithSessionKeyCbcThenHmac(sk)
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, object())
			const encryptedValue = assertNotNull(
				cryptoMapper.encryptValue(valueType, ParsedValue.fromString(value.getTime().toString()), subKeyProvider, dummyValuePath),
			)
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(decryptedValue.asDate()).deepEquals(value)
		})

		o.test("encrypt bytes value", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.One)
			const sk = symmetricCipherUtils.aes256RandomKey()
			const value = random.generateRandomData(5)
			const subKeyInfo = new SubKeyInfoWithSessionKeyCbcThenHmac(sk)
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, object())
			const encryptedValue = cryptoMapper.encryptValue(valueType, ParsedValue.fromByteArray(value), subKeyProvider, dummyValuePath)
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sk),
				null,
				null,
				null,
			)
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			o.check(Array.from(decryptedValue.asByteArray())).deepEquals(Array.from(value))
		})

		o.test("do not encrypt null values", () => {
			const dummyValueType = createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.One)

			const sk = symmetricCipherUtils.aes256RandomKey()
			const subKeyInfo = new SubKeyInfoWithSessionKeyCbcThenHmac(sk)
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, object())

			const encryptedValue = cryptoMapper.encryptValue(dummyValueType, ParsedValue.fromNull(), subKeyProvider, dummyValuePath).getNullWhenNull()
			o.check(encryptedValue).equals(null)
		})

		o.test("encrypt bytes with AEAD with session key roundtrip", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.One) as ModelValue
			const sessionKey = symmetricCipherUtils.aes256RandomKey()
			const value = random.generateRandomData(5)
			const subKeyInfo = new SubKeyInfoWithSessionKeyAead(sessionKey)
			const clientTypeModel: ClientTypeModel = object()
			clientTypeModel.app = AppNameEnum.Tutanota
			clientTypeModel.id = 17
			const fieldPath: string = "19/something/23"
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, makeKeyDerivationContext(clientTypeModel))
			const encryptedValue = neverNull(
				cryptoMapper.encryptValue(valueType, ParsedValue.fromByteArray(value), subKeyProvider, ValuePath.fromPatchPath(app, fieldPath)),
			)
			const instanceTypeId: InstanceTypeId = {
				app: clientTypeModel.app,
				id: clientTypeModel.id,
				name: "name",
			}
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				sessionKeyProviderFromAvailableSessionKey(sessionKey),
				null,
				null,
				null,
			)
			const decryptedValue = await cryptoMapper.decryptValue(
				valueType,
				encryptedValue,
				instanceDecryptor,
				ValuePath.fromPatchPath(clientTypeModel.app, fieldPath),
			)
			o.check(Array.from(decryptedValue.asByteArray())).deepEquals(Array.from(value))
		})

		o.test("encrypt bytes with AEAD with instance key from group key roundtrip", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.One) as ModelValue
			const value = random.generateRandomData(5)
			const groupKey: VersionedKey = { object: symmetricCipherUtils.aes256RandomKey(), version: 0 }
			const kdfNonce: KdfNonce = symmetricCipherUtils.generateKdfNonce()
			const subKeyInfo = new SubKeyInfoAeadWithInstanceKeyFromGroupKey(groupKey, kdfNonce)
			const clientTypeModel: ClientTypeModel = object()
			clientTypeModel.app = AppNameEnum.Tutanota
			clientTypeModel.id = 29
			const fieldPath: string = "31/something/37"
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, makeKeyDerivationContext(clientTypeModel))
			const encryptedValue = neverNull(
				cryptoMapper.encryptValue(valueType, ParsedValue.fromByteArray(value), subKeyProvider, ValuePath.fromPatchPath(app, fieldPath)),
			)
			const instanceTypeId: InstanceTypeId = {
				app: clientTypeModel.app,
				id: clientTypeModel.id,
				name: "name",
			}
			const groupId = "groupId"
			when(keyLoader.loadSymGroupKey(groupId, groupKey.version, matchers.anything())).thenResolve(groupKey.object)
			const ownerKeyProvider = (groupKeyVersion: KeyVersion) => keyLoader.loadSymGroupKey(groupId, groupKeyVersion, null)
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				null,
				kdfNonce,
				ownerKeyProvider,
				null,
			)
			const decryptedValue = await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, ValuePath.fromPatchPath(app, fieldPath))
			o.check(Array.from(decryptedValue.asByteArray())).deepEquals(Array.from(value))
		})

		o.test("encrypt bytes with AEAD with instance key from instance key roundtrip", async () => {
			const valueType = createEncryptedValueType(ValueTypeEnum.Bytes, CardinalityEnum.One)
			const value = random.generateRandomData(5)
			const instanceKey: VersionedAes256Key = { object: symmetricCipherUtils.aes256RandomKey(), version: 0 }
			const instanceKeyProvider: InstanceKeyProvider = async (_groupKeyVersion: KeyVersion) => {
				return instanceKey
			}
			const subKeyInfo = new SubKeyInfoAeadWithInstanceKeyFromInstanceKey(instanceKey)
			const clientTypeModel: ClientTypeModel = object()
			clientTypeModel.app = AppNameEnum.Tutanota
			clientTypeModel.id = 29
			const fieldPath: string = "31/something/37"
			const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(subKeyInfo, makeKeyDerivationContext(clientTypeModel))
			const encryptedValue = neverNull(
				cryptoMapper.encryptValue(valueType, ParsedValue.fromByteArray(value), subKeyProvider, ValuePath.fromPatchPath(clientTypeModel.app, fieldPath)),
			)
			const instanceTypeId: InstanceTypeId = {
				app: clientTypeModel.app,
				id: clientTypeModel.id,
				name: "name",
			}
			const instanceDecryptor = symmetricCipherFacade.getInstanceDecryptor(
				makeKeyDerivationContext(instanceTypeId),
				null,
				null,
				null,
				instanceKeyProvider,
			)
			const decryptedValue = await cryptoMapper.decryptValue(
				valueType,
				encryptedValue,
				instanceDecryptor,
				ValuePath.fromPatchPath(clientTypeModel.app, fieldPath),
			)
			o.check(Array.from(decryptedValue.asByteArray())).deepEquals(Array.from(value))
		})
	})

	o.test("decryptParsedInstance happy path works", async () => {
		const sk = new Aes256Key([4136869568, 4101282953, 2038999435, 962526794, 1053028316, 3236029410, 1618615449, 3232287205])
		const encryptedParsedInstance = sampleEncryptedParsedInstance(sk)
		const ownerKeyProvider = async (_groupKeyVersion: KeyVersion) => symmetricCipherUtils.aes256RandomKey()
		const decryptedInstance = await cryptoMapper.decryptParsedInstance(
			encryptedParsedInstance,
			sessionKeyProviderFromAvailableSessionKey(sk),
			null,
			ownerKeyProvider,
			null,
		)

		o.check(decryptedInstance.getAttributeById(1).asString()).equals("encrypted string")
		o.check(decryptedInstance.getAttributeById(5).asDate().toISOString()).equals("2025-01-01T13:00:00.000Z")

		o.check(decryptedInstance.getAttributeById(3).asNestedObjList()[0].getAttributeById(2).asString()).equals("123")
		o.check(decryptedInstance.getAttributeById(4).asIdList()[0]).equals("associatedElementId")
		o.check(decryptedInstance.hasError()).equals(false)
	})
	o.test("encryptParsedInstance happy path works", async () => {
		const sk = new Aes256Key([4136869568, 4101282953, 2038999435, 962526794, 1053028316, 3236029410, 1618615449, 3232287205])

		const subKeyInfo = new SubKeyInfoWithSessionKeyCbcThenHmac(sk)
		const encryptedInstance = await cryptoMapper.encryptParsedInstance(decryptedParsedInstance, subKeyInfo)

		const encryptedBytes = encryptedInstance.getAttributeById(1).asByteArray()
		const decryptedValue = utf8Uint8ArrayToString(aes.aesDecrypt(sk, encryptedBytes))

		o.check(decryptedValue).equals(decryptedParsedInstance.getAttributeById(1).asString())
		o.check(encryptedInstance.getAttributeById(5).asDate()).deepEquals(decryptedParsedInstance.getAttributeById(5).asDate())

		const encryptedAggregate = encryptedInstance.getAttributeById(3).asNestedObjList()[0]
		o.check(encryptedAggregate.getAttributeById(2).asString()).equals("123")
		o.check(encryptedAggregate.getAttributeById(6).asId()).equals("aggregateId")
		o.check(encryptedAggregate.getAttributeById(2))
		o.check(encryptedInstance.getAttributeById(4).asIdList()[0]).equals("associatedElementId")
	})

	o.test("encryptParsedInstance transfer aggregated type works", async () => {
		const ownerKey: VersionedKey = { object: symmetricCipherUtils.aes256RandomKey(), version: 0 }
		const sessionKeyForTransferAT = symmetricCipherUtils.aes256RandomKey()
		const ownerEncSessionKey = keyEncryption.encryptKey(ownerKey.object, sessionKeyForTransferAT)
		const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(
			new PartialSubKeyInfoAesCbcThenHmac(new SessionKeyDecryptor(ownerKey, keyEncryption)),
			makeKeyDerivationContext(testTransferAggregatedTypeModel),
		)
		const decryptedTransferATInstance = DecryptedParsedInstance.outgoingToServer(testTransferAggregatedTypeModel as ClientTypeModel)
			.addAttributeById(18, ParsedValue.fromNull())
			.addAttributeById(19, ParsedValue.fromString("seven"))
			.addAttributeById(20, ParsedValue.fromByteArray(ownerEncSessionKey))
			.addAttributeById(22, ParsedValue.fromString(ownerKey.version.toString()))

		const path = new RootPath(app)
		const encryptedInstance = await cryptoMapper.encryptParsedInstance(decryptedTransferATInstance, subKeyProvider, path, ownerKey)

		const encryptedBytes = encryptedInstance.getAttributeById(19).asByteArray()
		const decryptedValue = utf8Uint8ArrayToString(aes.aesDecrypt(sessionKeyForTransferAT, encryptedBytes))
		o.check(decryptedValue).equals("seven")
	})

	o.test("encryptParsedInstance transfer aggregated type requires ownerKey", async () => {
		const sk = new Aes256Key([4136869568, 4101282953, 2038999435, 962526794, 1053028316, 3236029410, 1618615449, 3232287205])

		const subKeyProvider = symmetricCipherFacade.getSubKeyProvider(
			new SubKeyInfoWithSessionKeyCbcThenHmac(sk),
			makeKeyDerivationContext(testTransferAggregatedTypeModel),
		)
		const ownerKey: VersionedKey = { object: symmetricCipherUtils.aes256RandomKey(), version: 0 }
		const sessionKey = symmetricCipherUtils.aes256RandomKey()
		const ownerEncSessionKey = keyEncryption.encryptKey(ownerKey.object, sessionKey)
		const decryptedTransferATInstance = DecryptedParsedInstance.outgoingToServer(testTransferAggregatedTypeModel as ClientTypeModel)
			.addAttributeById(18, ParsedValue.fromNull())
			.addAttributeById(19, ParsedValue.fromString("seven"))
			.addAttributeById(20, ParsedValue.fromByteArray(ownerEncSessionKey))

		const path = new RootPath(app)
		await assertThrows(ProgrammingError, async () => await cryptoMapper.encryptParsedInstance(decryptedTransferATInstance, subKeyProvider, path, null))
	})

	o.test("decryptParsedInstance with missing sk sets _errors", async () => {
		const sk = symmetricCipherUtils.aes256RandomKey()
		const ownerKeyProvider = async (_groupKeyVersion: KeyVersion) => sk
		const encryptedParsedInstance = sampleEncryptedParsedInstance(sk).addAttributeById(
			1,
			ParsedValue.fromString("AV1kmZZfCms1pNvUtGrdhOlnDAr3zb2JWpmlpWEhgG5zqYK3g7PfRsi0vQAKLxXmrNRGp16SBKBa0gqXeFw9F6l7nbGs3U8uNLvs6Fi+9IWj"),
		)

		const instance = await cryptoMapper.decryptParsedInstance(encryptedParsedInstance, null, null, ownerKeyProvider, null)
		o.check(instance.getAttributeById(1).asString()).equals("") // default value is assigned in case of crypto errors
		o.check(instance.getErrors()[14]).equals("Probably temporary SessionKeyNotFound")
	})

	o.test("encryptParsedInstance with missing sk throws", async () => {
		const err = await assertThrows(CryptoError, () => cryptoMapper.encryptParsedInstance(decryptedParsedInstance, null))
		o.check(err.message).equals("Encrypting testValue requires keys!")
	})

	o.test("decrypting default values works correctly", async () => {
		const sk = new Aes256Key([4136869568, 4101282953, 2038999435, 962526794, 1053028316, 3236029410, 1618615449, 3232287205])
		const encryptedParsedInstance = sampleEncryptedParsedInstance(sk)
			.addAttributeById(1, ParsedValue.fromString(""))
			.addAttributeById(2, ParsedValue.fromString(""))

		const ownerKeyProvider = async (_groupKeyVersion: KeyVersion) => symmetricCipherUtils.aes256RandomKey()
		const decryptedInstance = await cryptoMapper.decryptParsedInstance(
			encryptedParsedInstance,
			sessionKeyProviderFromAvailableSessionKey(sk),
			null,
			ownerKeyProvider,
			null,
		)

		o.check(decryptedInstance.getAttributeById(1).asString()).equals("")
		o.check(decryptedInstance.getAttributeById(2).getNullWhenNull()).equals(null)
		o.check(decryptedInstance.hasError()).equals(false)
	})

	o.test("decryption errors are written to _errors field", async () => {
		const sk = new Aes256Key([4136869568, 4101282953, 2038999435, 962526794, 1053028316, 3236029410, 1618615449, 3232287205])
		const encryptedParsedInstance = sampleEncryptedParsedInstance(sk).addAttributeById(
			1,
			ParsedValue.fromString("AV1kmZZfCms1pNvUtGrdhOlnDAr3zb2pmlpWEhgG5iwzqYK3g7PfRsi0vQAKLxXmrNRGp16SBKBa0gqXeFw9F6l7nbGs3U8uNLvs6Fi+9IWj"),
		)

		const ownerKeyProvider = async (_groupKeyVersion: KeyVersion) => symmetricCipherUtils.aes256RandomKey()
		const consoleError = console.error
		console.error = noOp
		const instanceWithErrors = await cryptoMapper.decryptParsedInstance(
			encryptedParsedInstance,
			sessionKeyProviderFromAvailableSessionKey(sk),
			null,
			ownerKeyProvider,
			null,
		)
		console.error = consoleError
		o.check(typeof instanceWithErrors.getErrors()[1]).equals("string")
	})

	o.spec("decryptValue", () => {
		let valueDecryptor: ValueDecryptor
		let instanceDecryptor: InstanceDecryptor
		let valueType: ModelValue
		let encryptedValue: EncryptedParsedValue

		o.beforeEach(() => {
			valueDecryptor = object()
			when(valueDecryptor.getValue()).thenResolve(new Uint8Array())
			instanceDecryptor = object()
			valueType = createEncryptedValueType(ValueTypeEnum.String, CardinalityEnum.One)
			const nonEmptyNumberArray = [0]
			const ciphertext = Uint8Array.from(nonEmptyNumberArray)
			encryptedValue = ParsedValue.fromByteArray(ciphertext)
		})

		o.test("value decryption requires a session key and there is a session key", async () => {
			replace(valueDecryptor, "requiredGroupKeyVersion", null)
			when(instanceDecryptor.getValueDecryptor(matchers.anything(), matchers.anything())).thenResolve(valueDecryptor)

			await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			verify(valueDecryptor.getValue())
		})

		o.test("value decryption requires a session key but there is no session key", async () => {
			when(instanceDecryptor.getValueDecryptor(matchers.anything(), matchers.anything())).thenReject(new SessionKeyNotFoundError("no session key"))

			await assertThrows(SessionKeyNotFoundError, () => cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath))
		})

		o.test("value decryption requires a group key and the group ID is present", async () => {
			replace(valueDecryptor, "requiredGroupKeyVersion", 0)
			when(instanceDecryptor.getValueDecryptor(matchers.anything(), matchers.anything())).thenResolve(valueDecryptor)
			const groupId = "groupId"
			const aes256Key = symmetricCipherUtils.aes256RandomKey()
			when(keyLoader.loadSymGroupKey(groupId, matchers.anything(), matchers.anything())).thenReturn(Promise.resolve(aes256Key))
			await cryptoMapper.decryptValue(valueType, encryptedValue, instanceDecryptor, dummyValuePath)
			verify(valueDecryptor.getValue())
		})
	})

	o.spec("decryptParsedInstance", () => {
		o.test("assembles correct field path", async () => {
			let valueDecryptor: ValueDecryptor = object()
			replace(valueDecryptor, "requiredGroupKeyVersion", null)
			when(valueDecryptor.getValue()).thenResolve(new Uint8Array(0))
			let instanceDecryptor: InstanceDecryptor = object()
			when(instanceDecryptor.getValueDecryptor(matchers.anything(), matchers.anything())).thenResolve(valueDecryptor)
			const symmetricCipherFacade: SymmetricCipherFacade = object()
			when(
				symmetricCipherFacade.getInstanceDecryptor(
					matchers.anything(),
					matchers.anything(),
					matchers.anything(),
					matchers.anything(),
					matchers.anything(),
				),
			).thenReturn(instanceDecryptor)
			replace(cryptoMapper, "symmetricCipherFacade", symmetricCipherFacade)
			const sessionKey = symmetricCipherUtils.aes256RandomKey()
			const encryptedInstance = sampleEncryptedParsedInstance(sessionKey)
			await cryptoMapper.decryptParsedInstance(encryptedInstance, sessionKeyProviderFromAvailableSessionKey(sessionKey), null, null, null)
			verify(
				instanceDecryptor.getValueDecryptor(
					matchers.anything(),
					matchers.argThat((arg: ValueAssociatedData) => arg["valuePath"].getPath() === "3/someCustomId/9/anotherCustomId/17"),
				),
			)
		})
	})
	o.test("encryptParsedInstance assembles correct field paths", async () => {
		const sessionKey = new Aes256Key([4136869568, 4101282953, 2038999435, 962526794, 1053028316, 3236029410, 1618615449, 3232287205])
		const encryptBytesWithAead = (symmetricCipherFacade.encryptBytesWithAead = spy(symmetricCipherFacade.encryptBytesWithAead))

		const subKeyInfo = new SubKeyInfoWithSessionKeyAead(sessionKey)
		await cryptoMapper.encryptParsedInstance(decryptedParsedInstance, subKeyInfo)
		o.check(
			encryptBytesWithAead.invocations.some((invocationParameters) =>
				arrayEquals(
					stringToUtf8Uint8Array("attributeEncSK3/aggregateId/9/anotherCustomId/17"),
					(invocationParameters[2] as AssociatedData).asBytes(SymmetricCipherVersion.AeadWithSessionKey),
				),
			),
		).equals(true)
	})

	// Apply fixes to the TypeModel as a quickfix/hotfix because running a rollout would be too much right now
	o.spec("rewriteEmptyEndValueInRepeatRuleToNull", () => {
		o("don not replace valid values", () => {
			let decryptedParsedValue = object<DecryptedParsedValue>()
			when(decryptedParsedValue.isString()).thenReturn(true)
			when(decryptedParsedValue.asString()).thenReturn("1")
			let modelValue = object<ModelValue>()
			modelValue.id = 930 // endValue on repeat rule
			o.check(decryptedParsedValue).deepEquals(
				CryptoMapper.rewriteEmptyEndValueInRepeatRuleToNull(CalendarRepeatRuleTypeRef, decryptedParsedValue, modelValue),
			)
		})
		o("replace empty string values", () => {
			let decryptedParsedValue = object<DecryptedParsedValue>()
			when(decryptedParsedValue.isString()).thenReturn(true)
			when(decryptedParsedValue.asString()).thenReturn("")
			let modelValue = object<ModelValue>()
			modelValue.id = 930 // endValue on repeat rule
			o.check(ParsedValue.fromNull()).deepEquals(
				CryptoMapper.rewriteEmptyEndValueInRepeatRuleToNull(CalendarRepeatRuleTypeRef, decryptedParsedValue, modelValue),
			)
		})

		o("replace non number values", () => {
			let decryptedParsedValue = object<DecryptedParsedValue>()
			when(decryptedParsedValue.isString()).thenReturn(true)
			when(decryptedParsedValue.asString()).thenReturn("a")
			let modelValue = object<ModelValue>()
			modelValue.id = 930 // endValue on repeat rule
			o.check(ParsedValue.fromNull()).deepEquals(
				CryptoMapper.rewriteEmptyEndValueInRepeatRuleToNull(CalendarRepeatRuleTypeRef, decryptedParsedValue, modelValue),
			)
		})
	})
	o.spec("makeOwnerKeyProvider", function () {
		o("returns ownerKeyProvider if user has group", function () {
			when(userProvider?.hasGroup(matchers.anything())).thenReturn(true)
			const result = cryptoMapper.makeOwnerKeyProvider("dummyId")
			assertNotNull(result)
		})

		o("returns null if user does not have group", function () {
			when(userProvider?.hasGroup(matchers.anything())).thenReturn(false)
			const result = cryptoMapper.makeOwnerKeyProvider("dummyId")
			assertNull(result)
		})
	})
})

function makeDecryptedParsedInstance(typeModel: ClientTypeModel) {
	return DecryptedParsedInstance.outgoingToServer(typeModel)
		.addAttributeById(1, ParsedValue.fromString("encrypted string"))
		.addAttributeById(2, ParsedValue.fromNull())
		.addAttributeById(4, ParsedValue.fromIdList(["associatedElementId"]))
		.addAttributeById(5, ParsedValue.fromString(new Date("2025-01-01T13:00:00.000Z").getTime().toString()))
		.addAttributeById(7, ParsedValue.fromBoolean(true))
		.addAttributeById(8, ParsedValue.fromIdTupleList([]))
		.addAttributeById(12, ParsedValue.fromId("some-id"))
		.addAttributeById(13, ParsedValue.fromIdTuple(["listId", "listElementId"]))
		.addAttributeById(14, ParsedValue.fromNull())
		.addAttributeById(15, ParsedValue.fromBoolean(true))
		.addAttributeById(16, ParsedValue.fromNull())
		.addAttributeById(17, ParsedValue.fromIdTupleList([]))
		.addAttributeById(21, ParsedValue.fromNull())
}
