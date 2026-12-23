import { AesKey, createAuthVerifierAsBase64Url, CryptoWrapper, KeyVersion, Randomizer, sha256Hash, SymmetricCipherUtils, VersionedKey } from "@tutao/crypto"
import { assertNotNull, stringToUtf8Uint8Array } from "@tutao/utils"
import { EnvProvider } from "@tutao/app-env"
import {
	createMailSubmissionCredentialDeleteIn,
	createMailSubmissionCredentialPostIn,
	createMailSubmissionCredentialTransferAggregatedType,
	MailboxGroupRootTypeRef,
	MailSubmissionCredential,
	MailSubmissionCredentialService_DELETE,
	MailSubmissionCredentialService_POST,
	MailSubmissionCredentialTypeRef,
} from "@tutao/entities/tutanota"
import { idToElementId } from "@tutao/meta"
import { EntityClient } from "../../../../../../platform-kit/network/EntityClient.js"
import { IServiceExecutor } from "../../../../../../platform-kit/network/ServiceRequest.js"
import { KeyLoaderFacade } from "../../../../../../platform-kit/base/base-crypto/KeyLoaderFacade.js"
import { AdminKeyLoaderFacade } from "../../../../../../platform-kit/base/base-crypto/AdminKeyLoaderFacade.js"
import { UserFacade } from "../../../../../../platform-kit/base/facades/UserFacade.js"
import { LoginFacade } from "../../../../../../platform-kit/base/facades/LoginFacade.js"
import {
	DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
	DEFAULT_ENTITY_RESTCLIENT_UPDATE_OPTIONS,
	DEFAULT_EXTRA_SERVICE_PARAMS,
	ServiceEncryptionParams,
} from "../../../../../../platform-kit/instance-pipeline/RestClientOptions.js"
import { asKdfType } from "../../../../../../platform-kit/base/base-crypto/Constants.js"

EnvProvider.assertWorkerOrNode()

export const MAIL_SUBMISSION_APP_PASSWORD_LENGTH = 32
export const MAIL_SUBMISSION_APP_PASSWORD_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
// Bytes from this value up are discarded so that every character of the alphabet is equally likely
const MAIL_SUBMISSION_APP_PASSWORD_REJECTION_LIMIT = 256 - (256 % MAIL_SUBMISSION_APP_PASSWORD_ALPHABET.length)

export type MailSubmissionCredentialMailbox = { mailGroupId: Id; access: "member" } | { mailGroupId: Id; access: "admin"; viaUser: Id | null }

/**
 * Manages mail submission credentials (SMTP app passwords) of a mailbox. Credentials are owned by the mail group
 * and bound to one sender address of its recipientGroup. The secret is stored encrypted with the credential's session key.
 */
export class MailSubmissionCredentialFacade {
	constructor(
		private readonly userFacade: UserFacade,
		private readonly entityClient: EntityClient,
		private readonly nonCachingEntityClient: EntityClient,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly adminKeyLoaderFacade: AdminKeyLoaderFacade,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly symmetricCipherUtils: SymmetricCipherUtils,
		private readonly loginFacade: LoginFacade,
		private readonly random: Randomizer,
	) {}

	async loadCredentials(mailbox: MailSubmissionCredentialMailbox): Promise<Array<MailSubmissionCredential>> {
		if (mailbox.access === "member") {
			const mailboxGroupRoot = await this.entityClient.load(MailboxGroupRootTypeRef, idToElementId(mailbox.mailGroupId))
			return mailboxGroupRoot.mailSubmissionCredentials == null
				? []
				: this.entityClient.loadAll(MailSubmissionCredentialTypeRef, mailboxGroupRoot.mailSubmissionCredentials)
		} else {
			// not caching because we are not a member of the mail group and would not receive updates for it
			const mailboxGroupRoot = await this.nonCachingEntityClient.load(MailboxGroupRootTypeRef, idToElementId(mailbox.mailGroupId))
			return mailboxGroupRoot.mailSubmissionCredentials == null
				? []
				: this.nonCachingEntityClient.loadAll(MailSubmissionCredentialTypeRef, mailboxGroupRoot.mailSubmissionCredentials, null, {
						...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
						ownerKeyProvider: (version: KeyVersion) => this.getAdminGroupKey(mailbox.mailGroupId, mailbox.viaUser, version),
					})
		}
	}

	async createAuthVerifier(passphrase: string): Promise<string> {
		const user = this.userFacade.getLoggedInUser()
		const passphraseKey = await this.loginFacade.deriveUserPassphraseKey({
			kdfType: asKdfType(user.kdfVersion),
			passphrase,
			salt: assertNotNull(user.salt),
		})
		return createAuthVerifierAsBase64Url(passphraseKey)
	}

	async createCredential(
		mailbox: MailSubmissionCredentialMailbox,
		senderAddress: string,
		name: string,
		saveToSentFolder: boolean,
		authVerifier: string,
	): Promise<string> {
		const appPassword = this.generateAppPassword()
		// SMTP AUTH transmits the password as a string, its hash is used to read the corresponding MailSubmissionCredential
		// (listId = mailboxGroupRoot.mailSubmissionCredentials, elementId = Sha256 hash of password string bytes)
		const secretHash = sha256Hash(stringToUtf8Uint8Array(appPassword))

		const mailGroupKey = await this.getCurrentMailGroupKey(mailbox)
		const sessionKey = this.cryptoWrapper.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey)

		const postIn = createMailSubmissionCredentialPostIn({
			secretHash,
			authVerifier,
			mailSubmissionCredential: createMailSubmissionCredentialTransferAggregatedType({
				_ownerEncSessionKey: ownerEncSessionKey.key,
				_ownerKeyVersion: ownerEncSessionKey.encryptingKeyVersion.toString(),
				_kdfNonce: this.symmetricCipherUtils.generateKdfNonce(),
				name,
				secret: appPassword,
				senderAddress,
				saveToSentFolder,
			}),
		})
		await this.serviceExecutor.execute(MailSubmissionCredentialService_POST, postIn, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.assembleServiceEncryptionParamsForPost(mailbox)),
		})
		return appPassword
	}

	async updateCredential(mailbox: MailSubmissionCredentialMailbox, credential: MailSubmissionCredential): Promise<void> {
		if (mailbox.access === "member") {
			await this.entityClient.update(credential)
		} else {
			await this.nonCachingEntityClient.update(credential, {
				...DEFAULT_ENTITY_RESTCLIENT_UPDATE_OPTIONS,
				ownerKeyProvider: (version: KeyVersion) => this.getAdminGroupKey(mailbox.mailGroupId, mailbox.viaUser, version),
			})
		}
	}

	async deleteCredential(credentialId: IdTuple, authVerifier: string): Promise<void> {
		await this.serviceExecutor.execute(
			MailSubmissionCredentialService_DELETE,
			createMailSubmissionCredentialDeleteIn({ mailSubmissionCredential: credentialId, authVerifier }),
			null,
		)
	}

	private getCurrentMailGroupKey(mailbox: MailSubmissionCredentialMailbox): Promise<VersionedKey> {
		if (mailbox.access === "member") {
			return this.keyLoaderFacade.getCurrentSymGroupKey(mailbox.mailGroupId)
		} else if (mailbox.viaUser != null) {
			return this.adminKeyLoaderFacade.getCurrentGroupKeyViaUser(mailbox.mailGroupId, mailbox.viaUser)
		} else {
			return this.adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(mailbox.mailGroupId)
		}
	}

	private getAdminGroupKey(mailGroupId: Id, viaUser: Id | null, version: KeyVersion): Promise<AesKey> {
		return viaUser != null
			? this.adminKeyLoaderFacade.getGroupKeyViaUser(mailGroupId, version, viaUser)
			: this.adminKeyLoaderFacade.getGroupKeyViaAdminEncGKey(mailGroupId, version)
	}

	private assembleServiceEncryptionParamsForPost(mailbox: MailSubmissionCredentialMailbox): Promise<ServiceEncryptionParams> {
		return mailbox.access === "member"
			? this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(mailbox.mailGroupId)
			: this.adminKeyLoaderFacade.assembleServiceEncryptionParamsForPost(mailbox.mailGroupId, mailbox.viaUser)
	}

	private generateAppPassword(): string {
		let password = ""
		while (password.length < MAIL_SUBMISSION_APP_PASSWORD_LENGTH) {
			for (const byte of this.random.generateRandomData(MAIL_SUBMISSION_APP_PASSWORD_LENGTH)) {
				if (byte < MAIL_SUBMISSION_APP_PASSWORD_REJECTION_LIMIT && password.length < MAIL_SUBMISSION_APP_PASSWORD_LENGTH) {
					password += MAIL_SUBMISSION_APP_PASSWORD_ALPHABET[byte % MAIL_SUBMISSION_APP_PASSWORD_ALPHABET.length]
				}
			}
		}
		return password
	}
}
