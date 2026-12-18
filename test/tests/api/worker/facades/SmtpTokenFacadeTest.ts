import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { SMTP_APP_PASSWORD_LENGTH, SmtpTokenFacade, SmtpTokenMailbox } from "../../../../../src/applications/common/api/worker/facades/lazy/SmtpTokenFacade.js"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade.js"
import { EntityClient } from "../../../../../src/platform-kit/network/EntityClient.js"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest.js"
import { KeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
import { AdminKeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/AdminKeyLoaderFacade.js"
import { LoginFacade } from "../../../../../src/platform-kit/base/facades/LoginFacade.js"
import {
	AeadCipherVersion,
	Aes256Key,
	createAuthVerifierAsBase64Url,
	CryptoWrapper,
	random,
	Randomizer,
	SymmetricCipherUtils,
	VersionedKey,
} from "../../../../../src/platform-kit/crypto/index.js"
import {
	MailboxGroupRootTypeRef,
	SmtpTokenDeleteIn,
	SmtpTokenPostIn,
	SmtpTokenService_DELETE,
	SmtpTokenService_POST,
	SmtpTokenTypeRef,
} from "@tutao/entities/tutanota"
import { UserTypeRef } from "@tutao/entities/sys"
import { createTestEntity } from "../../../TestUtils.js"
import {
	EntityRestClientLoadOptions,
	ExtraServiceParams,
	ServiceEncryptionParams,
} from "../../../../../src/platform-kit/instance-pipeline/RestClientOptions.js"
import { SessionKeyDecryptor } from "../../../../../src/platform-kit/crypto/instance-pipeline-crypto/encryption/SessionKeyDecryptor.js"
import { arrayEquals, hexToUint8Array } from "../../../../../src/platform-kit/utils/index.js"
import { idToElementId, NULL_ENTITY } from "../../../../../src/platform-kit/meta/index.js"

const { anything, captor } = matchers

o.spec("SmtpTokenFacade", () => {
	const mailGroupId = "mailGroupId"
	const userId = "userId"
	const smtpTokenId: IdTuple = ["smtpTokenListId", "smtpTokenElementId"]
	const memberMailbox: SmtpTokenMailbox = { mailGroupId, access: "member" }
	const userMailboxAsAdmin: SmtpTokenMailbox = { mailGroupId, access: "admin", viaUser: userId }
	const sharedMailboxAsAdmin: SmtpTokenMailbox = { mailGroupId, access: "admin", viaUser: null }

	// the first batch contains three bytes >= 248 (248, 250, 255) that must be rejected, so three characters come from the second batch
	const firstRandomBytes = Uint8Array.from([
		11, 48, 85, 248, 159, 196, 233, 14, 51, 88, 250, 162, 199, 236, 17, 54, 91, 128, 165, 202, 255, 20, 57, 94, 131, 168, 205, 242, 23, 60, 97, 134,
	])
	const secondRandomBytes = Uint8Array.from([
		7, 60, 113, 166, 219, 16, 69, 122, 175, 228, 25, 78, 131, 184, 237, 34, 87, 140, 193, 246, 43, 96, 149, 202, 255, 52, 105, 158, 211, 8, 61, 114,
	])
	// precomputed with node:crypto from the bytes above
	const expectedAppPassword = "LwXjKvOzamNyR2dEpQU5gHsT4X8jKH8z"
	// sha256 of the UTF-8 bytes of the app password
	const expectedSecretHash = hexToUint8Array("2e8ed7ab8e99852be82077b21e2bb24d6c12af9ce3053ead530aa6f51b785190")

	let userFacade: UserFacade
	let entityClient: EntityClient
	let nonCachingEntityClient: EntityClient
	let serviceExecutor: IServiceExecutor
	let keyLoaderFacade: KeyLoaderFacade
	let adminKeyLoaderFacade: AdminKeyLoaderFacade
	let cryptoWrapper: CryptoWrapper
	let loginFacade: LoginFacade
	let randomizer: Randomizer
	let facade: SmtpTokenFacade

	let mailGroupKey: VersionedKey
	let sessionKey: Aes256Key
	let encryptionParams: ServiceEncryptionParams
	const ownerEncSessionKey = Uint8Array.from([1, 2, 3])

	o.beforeEach(() => {
		userFacade = object()
		entityClient = object()
		nonCachingEntityClient = object()
		serviceExecutor = object()
		keyLoaderFacade = object()
		adminKeyLoaderFacade = object()
		cryptoWrapper = object()
		loginFacade = object()
		randomizer = object()
		const symmetricCipherUtils = new SymmetricCipherUtils(random)
		facade = new SmtpTokenFacade(
			userFacade,
			entityClient,
			nonCachingEntityClient,
			serviceExecutor,
			keyLoaderFacade,
			adminKeyLoaderFacade,
			cryptoWrapper,
			symmetricCipherUtils,
			loginFacade,
			randomizer,
		)

		when(randomizer.generateRandomData(32)).thenReturn(firstRandomBytes, secondRandomBytes)

		mailGroupKey = { object: symmetricCipherUtils.aes256RandomKey(), version: 3 }
		sessionKey = symmetricCipherUtils.aes256RandomKey()
		encryptionParams = { ownerKey: mailGroupKey, sessionKeyDecryptor: object<SessionKeyDecryptor>(), aeadCipherVersion: AeadCipherVersion.WithInstanceKey }
		when(keyLoaderFacade.getCurrentSymGroupKey(mailGroupId)).thenResolve(mailGroupKey)
		when(keyLoaderFacade.assembleServiceEncryptionParamsForPost(mailGroupId)).thenResolve(encryptionParams)
		when(cryptoWrapper.aes256RandomKey()).thenReturn(sessionKey)
		when(cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey)).thenReturn({ key: ownerEncSessionKey, encryptingKeyVersion: 3 })
		when(serviceExecutor.execute(SmtpTokenService_POST, anything(), anything())).thenResolve(NULL_ENTITY)
	})

	o.spec("loadTokens", () => {
		o.test("returns empty list when the mailbox has no smtp token list", async () => {
			when(entityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(
				createTestEntity(MailboxGroupRootTypeRef, { smtpTokens: null }),
			)

			o(await facade.loadTokens(memberMailbox)).deepEquals([])
			verify(entityClient.loadAll(anything(), anything()), { times: 0 })
		})

		o.test("loads the tokens of the mailbox group root with the caching client for members", async () => {
			const token = createTestEntity(SmtpTokenTypeRef, { _id: smtpTokenId })
			when(entityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(
				createTestEntity(MailboxGroupRootTypeRef, { smtpTokens: "smtpTokenListId" }),
			)
			when(entityClient.loadAll(SmtpTokenTypeRef, "smtpTokenListId")).thenResolve([token])

			o(await facade.loadTokens(memberMailbox)).deepEquals([token])
			verify(nonCachingEntityClient.load(anything(), anything()), { times: 0 })
		})

		o.test("loads the tokens without cache and with the group key of the user for admins", async () => {
			const token = createTestEntity(SmtpTokenTypeRef, { _id: smtpTokenId })
			const groupKey = new SymmetricCipherUtils(random).aes256RandomKey()
			when(nonCachingEntityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(
				createTestEntity(MailboxGroupRootTypeRef, { smtpTokens: "smtpTokenListId" }),
			)
			const optionsCaptor = captor()
			when(nonCachingEntityClient.loadAll(SmtpTokenTypeRef, "smtpTokenListId", null, optionsCaptor.capture())).thenResolve([token])
			when(adminKeyLoaderFacade.getGroupKeyViaUser(mailGroupId, 2, userId)).thenResolve(groupKey)

			o(await facade.loadTokens(userMailboxAsAdmin)).deepEquals([token])

			const options: EntityRestClientLoadOptions = optionsCaptor.value
			o(await options.ownerKeyProvider!(2)).equals(groupKey)
			verify(entityClient.load(anything(), anything()), { times: 0 })
		})
	})

	o.spec("createToken", () => {
		o.test("generates a 32 character app password of letters and digits, rejecting biased bytes", async () => {
			const appPassword = await facade.createToken(memberMailbox, "smtp@custom.com", "printer", "verifier")

			verify(randomizer.generateRandomData(32), { times: 2 })
			o(appPassword).equals(expectedAppPassword)
			o(appPassword.length).equals(SMTP_APP_PASSWORD_LENGTH)
			o(/^[A-Za-z0-9]{32}$/.test(appPassword)).equals(true)
		})

		o.test("only requests more random data when bytes were rejected", async () => {
			when(randomizer.generateRandomData(32)).thenReturn(secondRandomBytes.map((byte) => byte % 248))

			const appPassword = await facade.createToken(memberMailbox, "smtp@custom.com", "printer", "verifier")

			verify(randomizer.generateRandomData(32), { times: 1 })
			o(/^[A-Za-z0-9]{32}$/.test(appPassword)).equals(true)
		})

		o.test("sends sha256 of the UTF-8 encoded app password as secret hash", async () => {
			const postInCaptor = captor()
			await facade.createToken(memberMailbox, "smtp@custom.com", "printer", "verifier")

			verify(serviceExecutor.execute(SmtpTokenService_POST, postInCaptor.capture(), anything()))
			const postIn: SmtpTokenPostIn = postInCaptor.value
			o(arrayEquals(postIn.secretHash, expectedSecretHash)).equals(true)
		})

		o.test("sends name and sender address with the session key wrapped with the mail group key", async () => {
			const postInCaptor = captor()
			const paramsCaptor = captor()
			await facade.createToken(memberMailbox, "smtp@custom.com", "printer", "verifier")

			verify(cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey))
			verify(serviceExecutor.execute(SmtpTokenService_POST, postInCaptor.capture(), paramsCaptor.capture()))
			const postIn: SmtpTokenPostIn = postInCaptor.value
			o(postIn.authVerifier).equals("verifier")
			o(postIn.smtpToken.name).equals("printer")
			o(postIn.smtpToken.senderAddress).equals("smtp@custom.com")
			o(postIn.smtpToken._ownerEncSessionKey).deepEquals(ownerEncSessionKey)
			o(postIn.smtpToken._ownerKeyVersion).equals("3")
			o(postIn.smtpToken._kdfNonce).notEquals(null)

			// the pipeline encrypts the name with the session key that it decrypts with the mail group key
			const params: ExtraServiceParams = paramsCaptor.value
			o(params.sessionKeyDecryptor).equals(encryptionParams.sessionKeyDecryptor)
			o(params.ownerKey).equals(mailGroupKey)
			verify(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(anything(), anything()), { times: 0 })
		})

		o.test("uses the mail group key of the user for admins of a user mailbox", async () => {
			when(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(mailGroupId, userId)).thenResolve(mailGroupKey)
			when(adminKeyLoaderFacade.assembleServiceEncryptionParamsForPost(mailGroupId, userId)).thenResolve(encryptionParams)
			const paramsCaptor = captor()

			await facade.createToken(userMailboxAsAdmin, "smtp@custom.com", "printer", "verifier")

			verify(cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey))
			verify(serviceExecutor.execute(SmtpTokenService_POST, anything(), paramsCaptor.capture()))
			o((paramsCaptor.value as ExtraServiceParams).sessionKeyDecryptor).equals(encryptionParams.sessionKeyDecryptor)
			verify(keyLoaderFacade.getCurrentSymGroupKey(anything()), { times: 0 })
		})

		o.test("uses the admin encrypted group key for admins of a shared mailbox", async () => {
			when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(mailGroupId)).thenResolve(mailGroupKey)
			when(adminKeyLoaderFacade.assembleServiceEncryptionParamsForPost(mailGroupId, null)).thenResolve(encryptionParams)

			await facade.createToken(sharedMailboxAsAdmin, "team@custom.com", "crm", "verifier")

			verify(cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey))
			verify(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(anything(), anything()), { times: 0 })
			verify(keyLoaderFacade.getCurrentSymGroupKey(anything()), { times: 0 })
		})
	})

	o.test("deleteToken sends the token id and auth verifier", async () => {
		const deleteInCaptor = captor()
		await facade.deleteToken(smtpTokenId, "verifier")

		verify(serviceExecutor.execute(SmtpTokenService_DELETE, deleteInCaptor.capture(), null))
		const deleteIn: SmtpTokenDeleteIn = deleteInCaptor.value
		o(deleteIn.smtpToken).deepEquals(smtpTokenId)
		o(deleteIn.authVerifier).equals("verifier")
	})

	o.test("createAuthVerifier derives the verifier from the password of the logged-in user", async () => {
		const salt = Uint8Array.from([5, 6, 7])
		const passphraseKey = new SymmetricCipherUtils(random).aes256RandomKey()
		when(userFacade.getLoggedInUser()).thenReturn(createTestEntity(UserTypeRef, { salt, kdfVersion: "1" }))
		when(loginFacade.deriveUserPassphraseKey(matchers.contains({ passphrase: "pw", salt }))).thenResolve(passphraseKey)

		o(await facade.createAuthVerifier("pw")).equals(createAuthVerifierAsBase64Url(passphraseKey))
	})
})
