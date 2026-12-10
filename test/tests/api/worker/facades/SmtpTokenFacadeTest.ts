import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import { SMTP_APP_PASSWORD_LENGTH, SmtpTokenFacade } from "../../../../../src/applications/common/api/worker/facades/lazy/SmtpTokenFacade.js"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade.js"
import { EntityClient } from "../../../../../src/platform-kit/network/EntityClient.js"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest.js"
import { KeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade.js"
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
	createSmtpTokenPostOut,
	CustomerGroupRootTypeRef,
	SmtpTokenDeleteIn,
	SmtpTokenPostIn,
	SmtpTokenService_DELETE,
	SmtpTokenService_POST,
	SmtpTokenTypeRef,
	UserTypeRef,
} from "@tutao/entities/sys"
import { GroupType } from "../../../../../src/entities/sys/Utils.js"
import { createTestEntity } from "../../../TestUtils.js"
import { ExtraServiceParams, ServiceEncryptionParams } from "../../../../../src/platform-kit/instance-pipeline/RestClientOptions.js"
import { SessionKeyDecryptor } from "../../../../../src/platform-kit/crypto/instance-pipeline-crypto/encryption/SessionKeyDecryptor.js"
import { arrayEquals, hexToUint8Array } from "../../../../../src/platform-kit/utils/index.js"
import { idToElementId } from "../../../../../src/platform-kit/meta/index.js"

const { anything, captor } = matchers

o.spec("SmtpTokenFacade", () => {
	const adminGroupId = "adminGroupId"
	const customerGroupId = "customerGroupId"
	const groupInfoId: IdTuple = ["groupInfoListId", "groupInfoElementId"]
	const smtpTokenId: IdTuple = ["smtpTokenListId", "smtpTokenElementId"]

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
	let serviceExecutor: IServiceExecutor
	let keyLoaderFacade: KeyLoaderFacade
	let cryptoWrapper: CryptoWrapper
	let loginFacade: LoginFacade
	let randomizer: Randomizer
	let facade: SmtpTokenFacade

	let adminGroupKey: VersionedKey
	let sessionKey: Aes256Key
	let encryptionParams: ServiceEncryptionParams
	const ownerEncSessionKey = Uint8Array.from([1, 2, 3])

	o.beforeEach(() => {
		userFacade = object()
		entityClient = object()
		serviceExecutor = object()
		keyLoaderFacade = object()
		cryptoWrapper = object()
		loginFacade = object()
		randomizer = object()
		const symmetricCipherUtils = new SymmetricCipherUtils(random)
		facade = new SmtpTokenFacade(userFacade, entityClient, serviceExecutor, keyLoaderFacade, cryptoWrapper, symmetricCipherUtils, loginFacade, randomizer)

		when(userFacade.getGroupId(GroupType.Admin)).thenReturn(adminGroupId)
		when(userFacade.getGroupId(GroupType.Customer)).thenReturn(customerGroupId)
		when(randomizer.generateRandomData(32)).thenReturn(firstRandomBytes, secondRandomBytes)

		adminGroupKey = { object: symmetricCipherUtils.aes256RandomKey(), version: 3 }
		sessionKey = symmetricCipherUtils.aes256RandomKey()
		encryptionParams = { ownerKey: adminGroupKey, sessionKeyDecryptor: object<SessionKeyDecryptor>(), aeadCipherVersion: AeadCipherVersion.WithInstanceKey }
		when(keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)).thenResolve(adminGroupKey)
		when(keyLoaderFacade.assembleServiceEncryptionParamsForPost(adminGroupId)).thenResolve(encryptionParams)
		when(cryptoWrapper.aes256RandomKey()).thenReturn(sessionKey)
		when(cryptoWrapper.encryptKeyWithVersionedKey(adminGroupKey, sessionKey)).thenReturn({ key: ownerEncSessionKey, encryptingKeyVersion: 3 })
		when(serviceExecutor.execute(SmtpTokenService_POST, anything(), anything())).thenResolve(createSmtpTokenPostOut({ smtpToken: smtpTokenId }))
	})

	o.spec("loadTokens", () => {
		o.test("returns empty list when customer has no smtp token list", async () => {
			when(entityClient.load(CustomerGroupRootTypeRef, idToElementId(customerGroupId))).thenResolve(
				createTestEntity(CustomerGroupRootTypeRef, { smtpTokens: null }),
			)

			o(await facade.loadTokens()).deepEquals([])
			verify(entityClient.loadAll(anything(), anything()), { times: 0 })
		})

		o.test("loads all tokens from the customer group root list", async () => {
			const token = createTestEntity(SmtpTokenTypeRef, { _id: smtpTokenId })
			when(entityClient.load(CustomerGroupRootTypeRef, idToElementId(customerGroupId))).thenResolve(
				createTestEntity(CustomerGroupRootTypeRef, { smtpTokens: "smtpTokenListId" }),
			)
			when(entityClient.loadAll(SmtpTokenTypeRef, "smtpTokenListId")).thenResolve([token])

			o(await facade.loadTokens()).deepEquals([token])
		})
	})

	o.spec("createToken", () => {
		o.test("generates a 32 character app password of letters and digits, rejecting biased bytes", async () => {
			const result = await facade.createToken(groupInfoId, "smtp@custom.com", "printer", "verifier")

			verify(randomizer.generateRandomData(32), { times: 2 })
			o(result.appPassword).equals(expectedAppPassword)
			o(result.appPassword.length).equals(SMTP_APP_PASSWORD_LENGTH)
			o(result.appPassword.length).equals(32)
			o(/^[A-Za-z0-9]+$/.test(result.appPassword)).equals(true)
			o(result.smtpTokenId).deepEquals(smtpTokenId)
		})

		o.test("only requests more random data when bytes were rejected", async () => {
			when(randomizer.generateRandomData(32)).thenReturn(secondRandomBytes.map((byte) => byte % 248))

			const result = await facade.createToken(groupInfoId, "smtp@custom.com", "printer", "verifier")

			verify(randomizer.generateRandomData(32), { times: 1 })
			o(/^[A-Za-z0-9]{32}$/.test(result.appPassword)).equals(true)
		})

		o.test("sends sha256 of the UTF-8 encoded app password as secret hash", async () => {
			const postInCaptor = captor()
			await facade.createToken(groupInfoId, "smtp@custom.com", "printer", "verifier")

			verify(serviceExecutor.execute(SmtpTokenService_POST, postInCaptor.capture(), anything()))
			const postIn: SmtpTokenPostIn = postInCaptor.value
			o(arrayEquals(postIn.secretHash, expectedSecretHash)).equals(true)
		})

		o.test("sends the token values and the session key wrapped with the admin group key", async () => {
			const postInCaptor = captor()
			const paramsCaptor = captor()
			await facade.createToken(groupInfoId, "smtp@custom.com", "printer", "verifier")

			verify(cryptoWrapper.encryptKeyWithVersionedKey(adminGroupKey, sessionKey))
			verify(serviceExecutor.execute(SmtpTokenService_POST, postInCaptor.capture(), paramsCaptor.capture()))
			const postIn: SmtpTokenPostIn = postInCaptor.value
			o(postIn.groupInfo).deepEquals(groupInfoId)
			o(postIn.senderAddress).equals("smtp@custom.com")
			o(postIn.authVerifier).equals("verifier")
			o(postIn.smtpToken.name).equals("printer")
			o(postIn.smtpToken.secret).equals(expectedAppPassword)
			o(postIn.smtpToken._ownerEncSessionKey).deepEquals(ownerEncSessionKey)
			o(postIn.smtpToken._ownerKeyVersion).equals("3")
			o(postIn.smtpToken._kdfNonce).notEquals(null)

			// the pipeline encrypts name and secret with the session key that it decrypts with the admin group key
			const params: ExtraServiceParams = paramsCaptor.value
			o(params.sessionKeyDecryptor).equals(encryptionParams.sessionKeyDecryptor)
			o(params.ownerKey).equals(adminGroupKey)
			o(params.aeadCipherVersion).equals(AeadCipherVersion.WithInstanceKey)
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
