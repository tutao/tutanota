import o from "@tutao/otest"
import {
	ConfigurationMetaDataOS,
	IndexedDbConfigurationDatabase,
	updateEncryptionMetadata,
} from "../../../../../src/applications/common/api/worker/facades/lazy/IndexedDbConfigurationDatabase.js"
import { downcast } from "../../../../../src/platform-kit/utils"
import { DbStub } from "../search/DbStub.js"
import {
	Aes,
	Aes256Key,
	AesCbcFacade,
	CryptoWrapper,
	EntropySource,
	InitializationVector,
	KeyEncryption,
	random,
	SymmetricCipherFacade,
	SymmetricCipherUtils,
	KeyVersion,
	VersionedKey,
	X25519,
} from "../../../../../src/platform-kit/crypto"
import { createTestEntity } from "../../../TestUtils.js"
import { KeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
import { matchers, object, verify, when } from "testdouble"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade.js"
import { DbFacade, DbTransaction } from "../../../../../src/applications/common/api/worker/search/DbFacade.js"
import { Metadata } from "../../../../../src/applications/common/api/worker/search/IndexTables.js"

import { UserTypeRef } from "@tutao/entities/sys"
import { ExternalImageRule, NewsletterBannerRule } from "../../../../../src/entities/tutanota/Utils"
import { AeadFacade } from "@tutao/crypto/aead-facade"
import { SymmetricKeyDeriver } from "@tutao/crypto/symmetric-key-deriver"

o.spec("IndexedDbConfigurationDatabase", function () {
	let keyLoaderFacade: KeyLoaderFacade
	let symmetricCipherUtils: SymmetricCipherUtils
	let aes: Aes
	let keyEncryption: KeyEncryption
	let cryptoWrapper: CryptoWrapper
	let configurationDatabase: IndexedDbConfigurationDatabase

	o.beforeEach(async function () {
		await random.addEntropy([{ data: 36, entropy: 256, source: EntropySource.Key }])
		keyLoaderFacade = object()

		symmetricCipherUtils = new SymmetricCipherUtils(random)
		const symmetricCipherFacade = new SymmetricCipherFacade(
			new AesCbcFacade(),
			new AeadFacade(symmetricCipherUtils),
			new SymmetricKeyDeriver(),
			symmetricCipherUtils,
		)
		aes = new Aes(symmetricCipherFacade)
		keyEncryption = new KeyEncryption(symmetricCipherFacade, aes)
		const x25519 = new X25519(random)
		cryptoWrapper = new CryptoWrapper(symmetricCipherUtils, aes, keyEncryption, x25519)

		configurationDatabase = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, object(), object())
	})

	function makeExternalImageMocks(
		allowListTable: Array<{
			address: string
			rule?: ExternalImageRule
		}>,
	) {
		const key = symmetricCipherUtils.aes256RandomKey()
		const initializationVector = symmetricCipherUtils.generateInitializationVector()
		const logins = downcast({
			getLoggedInUser() {
				return createTestEntity(UserTypeRef)
			},

			getUserGroupKey() {},
		})
		const loadDb = downcast(async function (user, keyLoaderFacade) {
			const stub = new DbStub()
			stub.addObjectStore("ExternalAllowListOS", false, "address")

			for (let entry of allowListTable) {
				const transaction = await stub.createTransaction()
				const encryptedAddress = configurationDatabase.encryptItem(entry.address, key, initializationVector)
				await transaction.put("ExternalAllowListOS", null, {
					address: encryptedAddress,
					rule: entry.rule,
				})
			}

			return {
				db: stub,
				metaData: {
					key,
					initializationVector,
				},
			}
		})
		return {
			logins,
			loadDb,
		}
	}

	function makeNewsletterBannerRuleMocks(
		allowListTable: Array<{
			address: string
			rule?: NewsletterBannerRule
		}>,
	) {
		const key = symmetricCipherUtils.aes256RandomKey()
		const initializationVector = symmetricCipherUtils.generateInitializationVector()
		const logins = downcast({
			getLoggedInUser() {
				return createTestEntity(UserTypeRef)
			},

			getUserGroupKey() {},
		})
		const loadDb = downcast(async function (user, keyLoaderFacade) {
			const stub = new DbStub()
			stub.addObjectStore("NewsletterBannerListOS", false, "address")

			for (let entry of allowListTable) {
				const transaction = await stub.createTransaction()
				const encryptedAddress = configurationDatabase.encryptItem(entry.address, key, initializationVector)
				await transaction.put("NewsletterBannerListOS", null, {
					address: encryptedAddress,
					rule: entry.rule,
				})
			}

			return {
				db: stub,
				metaData: {
					key,
					initializationVector,
				},
			}
		})
		return {
			logins,
			loadDb,
		}
	}

	o.spec("V1: External image allow list only", function () {
		o("read", async function () {
			const { logins, loadDb } = makeExternalImageMocks([
				{
					address: "fomo@server.com",
				},
			])
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, loadDb)
			const shouldBeAllow = await configDb.getExternalImageRule("fomo@server.com")
			o(shouldBeAllow).equals(ExternalImageRule.Allow)
			const shouldBeDefault = await configDb.getExternalImageRule("notinthere@neverseen.biz")
			o(shouldBeDefault).equals(ExternalImageRule.None)
		})
		o("write", async function () {
			const { logins, loadDb } = makeExternalImageMocks([])
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, loadDb)
			await configDb.addExternalImageRule("fomo@server.com", ExternalImageRule.Allow)
			o(await configDb.getExternalImageRule("fomo@server.com")).equals(ExternalImageRule.Allow)
			await configDb.addExternalImageRule("fomo@server.com", ExternalImageRule.None)
			o(await configDb.getExternalImageRule("fomo@server.com")).equals(ExternalImageRule.None)
		})
	})
	o.spec("V2: External image rules list", function () {
		o("read", async function () {
			const { logins, loadDb } = makeExternalImageMocks([
				{
					address: "fomo@server.com",
					rule: ExternalImageRule.Allow,
				},
				{
					address: "lomo@server.com",
					rule: ExternalImageRule.Block,
				},
			])
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, loadDb)
			const shouldBeAllow = await configDb.getExternalImageRule("fomo@server.com")
			o(shouldBeAllow).equals(ExternalImageRule.Allow)
			const shouldBeBlock = await configDb.getExternalImageRule("lomo@server.com")
			o(shouldBeBlock).equals(ExternalImageRule.Block)
			const shouldBeDefault = await configDb.getExternalImageRule("notinthere@neverseen.biz")
			o(shouldBeDefault).equals(ExternalImageRule.None)
		})
		o("write", async function () {
			const { logins, loadDb } = makeExternalImageMocks([])
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, loadDb)
			await configDb.addExternalImageRule("fomo@server.com", ExternalImageRule.Block)
			o(await configDb.getExternalImageRule("fomo@server.com")).equals(ExternalImageRule.Block)
			await configDb.addExternalImageRule("fomo@server.com", ExternalImageRule.Allow)
			o(await configDb.getExternalImageRule("fomo@server.com")).equals(ExternalImageRule.Allow)
			await configDb.addExternalImageRule("fomo@server.com", ExternalImageRule.None)
			o(await configDb.getExternalImageRule("fomo@server.com")).equals(ExternalImageRule.None)
		})
	})

	o.spec("Group key version in meta data", function () {
		let userFacade: UserFacade
		let dbFacade: DbFacade
		let transaction: DbTransaction
		let currentUserGroupKey: VersionedKey
		let dbKey: Aes256Key
		let initializationVector: InitializationVector
		let encIv: Uint8Array<ArrayBuffer>

		o.beforeEach(function () {
			userFacade = object()
			dbFacade = object()
			transaction = object()
			when(dbFacade.createTransaction(matchers.anything(), matchers.anything())).thenResolve(transaction)
			currentUserGroupKey = { version: 42, object: symmetricCipherUtils.aes256RandomKey() }
			when(keyLoaderFacade.getCurrentSymUserGroupKey()).thenReturn(currentUserGroupKey)
			dbKey = symmetricCipherUtils.aes256RandomKey()
			initializationVector = symmetricCipherUtils.generateInitializationVector()
			encIv = aes.aesEncrypt(dbKey, initializationVector.bytes)
			when(transaction.get(ConfigurationMetaDataOS, Metadata.encDbIv)).thenResolve(encIv)
		})

		o("write group key version when initializing", async function () {
			when(dbFacade.deleteDatabase(matchers.anything())).thenResolve()
			const transaction: DbTransaction = object()
			when(dbFacade.createTransaction(matchers.anything(), matchers.anything())).thenResolve(transaction)

			await configurationDatabase.initializeDb(dbFacade, "dbId", keyLoaderFacade, ConfigurationMetaDataOS)

			verify(keyLoaderFacade.getCurrentSymUserGroupKey())
			verify(transaction.put(ConfigurationMetaDataOS, Metadata.userGroupKeyVersion, currentUserGroupKey.version))
		})

		o("read group key version when opening database", async function () {
			const groupKeyVersion = 6
			const groupKey = symmetricCipherUtils.aes256RandomKey()

			const encDBKey = keyEncryption.encryptKey(groupKey, dbKey)
			when(transaction.get(ConfigurationMetaDataOS, Metadata.userGroupKeyVersion)).thenResolve(groupKeyVersion)
			when(transaction.get(ConfigurationMetaDataOS, Metadata.userEncDbKey)).thenResolve(encDBKey)
			when(keyLoaderFacade.loadSymUserGroupKey(groupKeyVersion)).thenResolve(groupKey)

			const encryptionMetadata = await configurationDatabase.loadEncryptionMetadata(dbFacade, "dbId", keyLoaderFacade, ConfigurationMetaDataOS)

			verify(keyLoaderFacade.loadSymUserGroupKey(groupKeyVersion))
			o(encryptionMetadata?.key).deepEquals(dbKey)
			o(encryptionMetadata?.initializationVector).deepEquals(initializationVector)
		})

		o("write group key version when updating database", async function () {
			const oldGroupKey = { version: (currentUserGroupKey.version - 1) as KeyVersion, object: symmetricCipherUtils.aes256RandomKey() }
			when(keyLoaderFacade.loadSymUserGroupKey(oldGroupKey.version)).thenResolve(oldGroupKey.object)
			when(transaction.get(ConfigurationMetaDataOS, Metadata.userGroupKeyVersion)).thenResolve(oldGroupKey.version)
			when(transaction.get(ConfigurationMetaDataOS, Metadata.userEncDbKey)).thenResolve(keyEncryption.encryptKey(oldGroupKey.object, dbKey))

			await updateEncryptionMetadata(dbFacade, keyLoaderFacade, ConfigurationMetaDataOS, aes, keyEncryption, cryptoWrapper)

			verify(keyLoaderFacade.getCurrentSymUserGroupKey())
			verify(transaction.put(ConfigurationMetaDataOS, Metadata.userGroupKeyVersion, currentUserGroupKey.version))
			const encDbKeyCaptor = matchers.captor()
			verify(transaction.put(ConfigurationMetaDataOS, Metadata.userEncDbKey, encDbKeyCaptor.capture()))
			const capturedDbKey = keyEncryption.decryptKey(currentUserGroupKey.object, encDbKeyCaptor.value)
			o(capturedDbKey).deepEquals(dbKey)
		})

		o("read group key version when without meta data entry", async function () {
			const groupKeyVersion = 0
			const groupKey = symmetricCipherUtils.aes256RandomKey()
			const encDBKey = keyEncryption.encryptKey(groupKey, dbKey)
			when(transaction.get(ConfigurationMetaDataOS, Metadata.userGroupKeyVersion)).thenResolve(undefined)
			when(transaction.get(ConfigurationMetaDataOS, Metadata.userEncDbKey)).thenResolve(encDBKey)
			when(keyLoaderFacade.loadSymUserGroupKey(groupKeyVersion)).thenResolve(groupKey)

			const encryptionMetadata = await configurationDatabase.loadEncryptionMetadata(dbFacade, "dbId", keyLoaderFacade, ConfigurationMetaDataOS)
			verify(keyLoaderFacade.loadSymUserGroupKey(groupKeyVersion))
			o(encryptionMetadata?.key).deepEquals(dbKey)
			o(encryptionMetadata?.initializationVector).deepEquals(initializationVector)
		})
	})

	o.spec("V5: Newsletter rules list", function () {
		o("read", async function () {
			const { logins, loadDb } = makeNewsletterBannerRuleMocks([
				{
					address: "fomo@server.com",
					rule: NewsletterBannerRule.Allow,
				},
				{
					address: "lomo@server.com",
					rule: NewsletterBannerRule.Block,
				},
			])
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, loadDb)
			const shouldBeAllow = await configDb.getNewsletterBannerRule("fomo@server.com")
			o(shouldBeAllow).equals(NewsletterBannerRule.Allow)
			const shouldBeBlock = await configDb.getNewsletterBannerRule("lomo@server.com")
			o(shouldBeBlock).equals(NewsletterBannerRule.Block)
		})
		o("write", async function () {
			const { logins, loadDb } = makeNewsletterBannerRuleMocks([])
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, loadDb)
			await configDb.addNewsletterBannerRule("fomo@server.com", NewsletterBannerRule.Block)
			o(await configDb.getNewsletterBannerRule("fomo@server.com")).equals(NewsletterBannerRule.Block)
			await configDb.addNewsletterBannerRule("fomo@server.com", NewsletterBannerRule.Allow)
			o(await configDb.getNewsletterBannerRule("fomo@server.com")).equals(NewsletterBannerRule.Allow)
		})
	})

	o.spec("dumping the database", () => {
		let logins: UserFacade
		let loadDb: any
		o.beforeEach(() => {
			logins = downcast({
				getLoggedInUser() {
					return createTestEntity(UserTypeRef)
				},
				getUserGroupKey() {},
			})

			loadDb = downcast(async function () {
				const stub = new DbStub()
				stub.addObjectStore("ExternalAllowListOS", false, "address")
				stub.addObjectStore("NewsletterBannerListOS", false, "address")

				return {
					db: stub,
					metaData: {
						key: symmetricCipherUtils.aes256RandomKey(),
						initializationVector: symmetricCipherUtils.generateInitializationVector(),
					},
				}
			})
		})

		o.test("db not available", async () => {
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, () => {
				throw new Error("oh no it's broken :(")
			})

			await configDb.addExternalImageRule("something@something.com", ExternalImageRule.Allow)
			await configDb.addExternalImageRule("orrather@something.com", ExternalImageRule.Block)

			await configDb.addNewsletterBannerRule("1234@something.com", NewsletterBannerRule.Allow)
			await configDb.addNewsletterBannerRule("5678@something.com", NewsletterBannerRule.Block)

			o.check(await configDb.dumpRules()).equals(null)
		})

		o.test("db is available", async () => {
			const configDb = new IndexedDbConfigurationDatabase(symmetricCipherUtils, aes, keyEncryption, cryptoWrapper, keyLoaderFacade, logins, loadDb)

			await configDb.addExternalImageRule("something@something.com", ExternalImageRule.Allow)
			await configDb.addExternalImageRule("orrather@something.com", ExternalImageRule.Block)

			await configDb.addNewsletterBannerRule("1234@something.com", NewsletterBannerRule.Allow)
			await configDb.addNewsletterBannerRule("5678@something.com", NewsletterBannerRule.Block)

			o.check(await configDb.dumpRules()).deepEquals({
				imageRules: {
					"something@something.com": ExternalImageRule.Allow,
					"orrather@something.com": ExternalImageRule.Block,
				},
				newsletterBannerRules: {
					"1234@something.com": NewsletterBannerRule.Allow,
					"5678@something.com": NewsletterBannerRule.Block,
				},
				failedToDecryptRulesCount: 0,
			})
		})
	})
})
