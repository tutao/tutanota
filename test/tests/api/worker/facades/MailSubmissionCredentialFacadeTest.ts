import o from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import {
	MAIL_SUBMISSION_APP_PASSWORD_ALPHABET,
	MAIL_SUBMISSION_APP_PASSWORD_LENGTH,
	MailSubmissionCredentialFacade,
	MailSubmissionCredentialMailbox,
} from "../../../../../src/applications/common/api/worker/facades/lazy/MailSubmissionCredentialFacade.js"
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
	sha256Hash,
	SymmetricCipherUtils,
	VersionedKey,
} from "../../../../../src/platform-kit/crypto/index.js"
import {
	MailboxGroupRootTypeRef,
	MailSubmissionCredentialDeleteIn,
	MailSubmissionCredentialPostIn,
	MailSubmissionCredentialService_DELETE,
	MailSubmissionCredentialService_POST,
	MailSubmissionCredentialTypeRef,
} from "@tutao/entities/tutanota"
import { UserTypeRef } from "@tutao/entities/sys"
import { createTestEntity } from "../../../TestUtils.js"
import {
	EntityRestClientLoadOptions,
	EntityRestClientUpdateOptions,
	ExtraServiceParams,
	ServiceEncryptionParams,
} from "../../../../../src/platform-kit/instance-pipeline/RestClientOptions.js"
import { SessionKeyDecryptor } from "../../../../../src/platform-kit/crypto/instance-pipeline-crypto/encryption/SessionKeyDecryptor.js"
import { arrayEquals, stringToUtf8Uint8Array } from "../../../../../src/platform-kit/utils/index.js"
import { idToElementId, NULL_ENTITY } from "../../../../../src/platform-kit/meta/index.js"

const { anything, captor } = matchers

o.spec("MailSubmissionCredentialFacade", () => {
	const mailGroupId = "mailGroupId"
	const userId = "userId"
	const credentialId: IdTuple = ["credentialListId", "credentialElementId"]
	const memberMailbox: MailSubmissionCredentialMailbox = { mailGroupId, access: "member" }
	const userMailboxAsAdmin: MailSubmissionCredentialMailbox = { mailGroupId, access: "admin", viaUser: userId }
	const sharedMailboxAsAdmin: MailSubmissionCredentialMailbox = { mailGroupId, access: "admin", viaUser: null }

	// the first batch contains three bytes >= 252 (252, 253, 255) that must be rejected, so three characters come from the second batch
	const firstRandomBytes = Uint8Array.from([
		11, 48, 85, 252, 159, 196, 233, 14, 51, 88, 253, 162, 199, 236, 17, 54, 91, 128, 165, 202, 255, 20, 57, 94, 131, 168, 205, 242, 23, 60, 97, 134,
	])
	const secondRandomBytes = Uint8Array.from([
		7, 60, 113, 166, 219, 16, 69, 122, 175, 228, 25, 78, 131, 184, 237, 34, 87, 140, 193, 246, 43, 96, 149, 202, 255, 52, 105, 158, 211, 8, 61, 114,
	])
	const expectedAppPassword = [...firstRandomBytes.filter((b) => b < 252), ...secondRandomBytes.slice(0, 3)]
		.map((b) => MAIL_SUBMISSION_APP_PASSWORD_ALPHABET[b % MAIL_SUBMISSION_APP_PASSWORD_ALPHABET.length])
		.join("")
	const expectedSecretHash = sha256Hash(stringToUtf8Uint8Array(expectedAppPassword))

	let userFacade: UserFacade
	let entityClient: EntityClient
	let nonCachingEntityClient: EntityClient
	let serviceExecutor: IServiceExecutor
	let keyLoaderFacade: KeyLoaderFacade
	let adminKeyLoaderFacade: AdminKeyLoaderFacade
	let cryptoWrapper: CryptoWrapper
	let loginFacade: LoginFacade
	let randomizer: Randomizer
	let facade: MailSubmissionCredentialFacade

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
		facade = new MailSubmissionCredentialFacade(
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
		when(serviceExecutor.execute(MailSubmissionCredentialService_POST, anything(), anything())).thenResolve(NULL_ENTITY)
	})

	o.spec("loadCredentials", () => {
		o.test("returns empty list when the mailbox has no credential list", async () => {
			when(entityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(
				createTestEntity(MailboxGroupRootTypeRef, { mailSubmissionCredentials: null }),
			)

			o(await facade.loadCredentials(memberMailbox)).deepEquals([])
			verify(entityClient.loadAll(anything(), anything()), { times: 0 })
		})

		o.test("loads the credentials of the mailbox group root with the caching client for members", async () => {
			const credential = createTestEntity(MailSubmissionCredentialTypeRef, { _id: credentialId })
			when(entityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(
				createTestEntity(MailboxGroupRootTypeRef, { mailSubmissionCredentials: "credentialListId" }),
			)
			when(entityClient.loadAll(MailSubmissionCredentialTypeRef, "credentialListId")).thenResolve([credential])

			o(await facade.loadCredentials(memberMailbox)).deepEquals([credential])
			verify(nonCachingEntityClient.load(anything(), anything()), { times: 0 })
		})

		o.test("loads the credentials without cache and with the group key of the user for admins", async () => {
			const credential = createTestEntity(MailSubmissionCredentialTypeRef, { _id: credentialId })
			const groupKey = new SymmetricCipherUtils(random).aes256RandomKey()
			when(nonCachingEntityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(
				createTestEntity(MailboxGroupRootTypeRef, { mailSubmissionCredentials: "credentialListId" }),
			)
			const optionsCaptor = captor()
			when(nonCachingEntityClient.loadAll(MailSubmissionCredentialTypeRef, "credentialListId", null, optionsCaptor.capture())).thenResolve([credential])
			when(adminKeyLoaderFacade.getGroupKeyViaUser(mailGroupId, 2, userId)).thenResolve(groupKey)

			o(await facade.loadCredentials(userMailboxAsAdmin)).deepEquals([credential])

			const options: EntityRestClientLoadOptions = optionsCaptor.value
			o(await options.ownerKeyProvider!(2)).equals(groupKey)
			verify(entityClient.load(anything(), anything()), { times: 0 })
		})
	})

	o.spec("createCredential", () => {
		o.test("generates a 32 character app password of uppercase letters and digits, rejecting biased bytes", async () => {
			const appPassword = await facade.createCredential(memberMailbox, "smtp@custom.com", "printer", true, "verifier")

			verify(randomizer.generateRandomData(32), { times: 2 })
			o(appPassword).equals(expectedAppPassword)
			o(appPassword.length).equals(MAIL_SUBMISSION_APP_PASSWORD_LENGTH)
			o(/^[A-Z0-9]{32}$/.test(appPassword)).equals(true)
		})

		o.test("only requests more random data when bytes were rejected", async () => {
			when(randomizer.generateRandomData(32)).thenReturn(secondRandomBytes.map((byte) => byte % 252))

			const appPassword = await facade.createCredential(memberMailbox, "smtp@custom.com", "printer", false, "verifier")

			verify(randomizer.generateRandomData(32), { times: 1 })
			o(/^[A-Z0-9]{32}$/.test(appPassword)).equals(true)
		})

		o.test("sends sha256 of the UTF-8 encoded app password as secret hash", async () => {
			const postInCaptor = captor()
			await facade.createCredential(memberMailbox, "smtp@custom.com", "printer", true, "verifier")

			verify(serviceExecutor.execute(MailSubmissionCredentialService_POST, postInCaptor.capture(), anything()))
			const postIn: MailSubmissionCredentialPostIn = postInCaptor.value
			o(arrayEquals(postIn.secretHash, expectedSecretHash)).equals(true)
		})

		o.test("sends name, secret, sender address and saveToSentFolder with the session key wrapped with the mail group key", async () => {
			const postInCaptor = captor()
			const paramsCaptor = captor()
			await facade.createCredential(memberMailbox, "smtp@custom.com", "printer", true, "verifier")

			verify(cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey))
			verify(serviceExecutor.execute(MailSubmissionCredentialService_POST, postInCaptor.capture(), paramsCaptor.capture()))
			const postIn: MailSubmissionCredentialPostIn = postInCaptor.value
			o(postIn.authVerifier).equals("verifier")
			o(postIn.mailSubmissionCredential.name).equals("printer")
			o(postIn.mailSubmissionCredential.secret).equals(expectedAppPassword)
			o(postIn.mailSubmissionCredential.senderAddress).equals("smtp@custom.com")
			o(postIn.mailSubmissionCredential.saveToSentFolder).equals(true)
			o(postIn.mailSubmissionCredential._ownerEncSessionKey).deepEquals(ownerEncSessionKey)
			o(postIn.mailSubmissionCredential._ownerKeyVersion).equals("3")
			o(postIn.mailSubmissionCredential._kdfNonce).notEquals(null)

			// the pipeline encrypts the name and secret with the session key that it decrypts with the mail group key
			const params: ExtraServiceParams = paramsCaptor.value
			o(params.sessionKeyDecryptor).equals(encryptionParams.sessionKeyDecryptor)
			o(params.ownerKey).equals(mailGroupKey)
			verify(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(anything(), anything()), { times: 0 })
		})

		o.test("uses the mail group key of the user for admins of a user mailbox", async () => {
			when(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(mailGroupId, userId)).thenResolve(mailGroupKey)
			when(adminKeyLoaderFacade.assembleServiceEncryptionParamsForPost(mailGroupId, userId)).thenResolve(encryptionParams)
			const paramsCaptor = captor()

			await facade.createCredential(userMailboxAsAdmin, "smtp@custom.com", "printer", false, "verifier")

			verify(cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey))
			verify(serviceExecutor.execute(MailSubmissionCredentialService_POST, anything(), paramsCaptor.capture()))
			o((paramsCaptor.value as ExtraServiceParams).sessionKeyDecryptor).equals(encryptionParams.sessionKeyDecryptor)
			verify(keyLoaderFacade.getCurrentSymGroupKey(anything()), { times: 0 })
		})

		o.test("uses the admin encrypted group key for admins of a shared mailbox", async () => {
			when(adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(mailGroupId)).thenResolve(mailGroupKey)
			when(adminKeyLoaderFacade.assembleServiceEncryptionParamsForPost(mailGroupId, null)).thenResolve(encryptionParams)

			await facade.createCredential(sharedMailboxAsAdmin, "team@custom.com", "crm", true, "verifier")

			verify(cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey))
			verify(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(anything(), anything()), { times: 0 })
			verify(keyLoaderFacade.getCurrentSymGroupKey(anything()), { times: 0 })
		})
	})

	o.spec("updateCredential", () => {
		o.test("updates the credential with entityClient for members", async () => {
			const credential = createTestEntity(MailSubmissionCredentialTypeRef, { _id: credentialId, saveToSentFolder: true })

			await facade.updateCredential(memberMailbox, credential)

			verify(entityClient.update(credential))
			verify(nonCachingEntityClient.update(anything(), anything()), { times: 0 })
		})

		o.test("updates the credential with nonCachingEntityClient and ownerKeyProvider for admins", async () => {
			const credential = createTestEntity(MailSubmissionCredentialTypeRef, { _id: credentialId, saveToSentFolder: false })
			const groupKey = new SymmetricCipherUtils(random).aes256RandomKey()
			const optionsCaptor = captor()
			when(adminKeyLoaderFacade.getGroupKeyViaUser(mailGroupId, 2, userId)).thenResolve(groupKey)

			await facade.updateCredential(userMailboxAsAdmin, credential)

			verify(nonCachingEntityClient.update(credential, optionsCaptor.capture()))
			const options: EntityRestClientUpdateOptions = optionsCaptor.value
			o(await options.ownerKeyProvider!(2)).equals(groupKey)
			verify(entityClient.update(anything()), { times: 0 })
		})
	})

	o.test("deleteCredential sends the credential id and auth verifier", async () => {
		const deleteInCaptor = captor()
		await facade.deleteCredential(credentialId, "verifier")

		verify(serviceExecutor.execute(MailSubmissionCredentialService_DELETE, deleteInCaptor.capture(), null))
		const deleteIn: MailSubmissionCredentialDeleteIn = deleteInCaptor.value
		o(deleteIn.mailSubmissionCredential).deepEquals(credentialId)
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
