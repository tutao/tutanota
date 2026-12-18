import { AesKey, createAuthVerifierAsBase64Url, CryptoWrapper, KeyVersion, Randomizer, sha256Hash, SymmetricCipherUtils, VersionedKey } from "@tutao/crypto"
import { assertNotNull, stringToUtf8Uint8Array } from "@tutao/utils"
import { EnvProvider } from "@tutao/app-env"
import {
	createSmtpTokenDeleteIn,
	createSmtpTokenPostIn,
	createSmtpTokenTransferAggregatedType,
	MailboxGroupRootTypeRef,
	SmtpToken,
	SmtpTokenService_DELETE,
	SmtpTokenService_POST,
	SmtpTokenTypeRef,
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
	DEFAULT_EXTRA_SERVICE_PARAMS,
	ServiceEncryptionParams,
} from "../../../../../../platform-kit/instance-pipeline/RestClientOptions.js"
import { asKdfType } from "../../../../../../platform-kit/base/base-crypto/Constants.js"

EnvProvider.assertWorkerOrNode()

/** Length of the app password, 32 alphanumeric characters give about 190 bits of entropy. */
export const SMTP_APP_PASSWORD_LENGTH = 32
/** Only letters and digits so that the password does not need to be escaped anywhere, e.g. in configuration files of SMTP clients. */
export const SMTP_APP_PASSWORD_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"
/** Bytes from this value up are discarded so that every character of the alphabet is equally likely (248 = 4 * 62). */
const SMTP_APP_PASSWORD_REJECTION_LIMIT = 256 - (256 % SMTP_APP_PASSWORD_ALPHABET.length)

/**
 * The mailbox whose SMTP tokens are managed and how the logged-in user gets access to its mail group key.
 * - member: the user is a member of the mail group, e.g. for their own mailbox
 * - admin: an admin of another user's mailbox (viaUser is that user) or of a shared mailbox (viaUser is null)
 */
export type SmtpTokenMailbox = { mailGroupId: Id; access: "member" } | { mailGroupId: Id; access: "admin"; viaUser: Id | null }

/**
 * Manages SMTP tokens (app passwords) of a mailbox. Tokens are owned by the mail group and bound to one sender address of it.
 * The secret is not stored, it is only returned to the client that created the token.
 */
export class SmtpTokenFacade {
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

	async loadTokens(mailbox: SmtpTokenMailbox): Promise<Array<SmtpToken>> {
		if (mailbox.access === "member") {
			const mailboxGroupRoot = await this.entityClient.load(MailboxGroupRootTypeRef, idToElementId(mailbox.mailGroupId))
			return mailboxGroupRoot.smtpTokens == null ? [] : this.entityClient.loadAll(SmtpTokenTypeRef, mailboxGroupRoot.smtpTokens)
		} else {
			// not caching because we are not a member of the mail group and would not receive updates for it
			const mailboxGroupRoot = await this.nonCachingEntityClient.load(MailboxGroupRootTypeRef, idToElementId(mailbox.mailGroupId))
			return mailboxGroupRoot.smtpTokens == null
				? []
				: this.nonCachingEntityClient.loadAll(SmtpTokenTypeRef, mailboxGroupRoot.smtpTokens, null, {
						...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
						ownerKeyProvider: (version: KeyVersion) => this.getAdminGroupKey(mailbox.mailGroupId, mailbox.viaUser, version),
					})
		}
	}

	/**
	 * Derives the auth verifier of the logged-in user from their password. Required by the SmtpTokenService to re-authenticate the user.
	 */
	async createAuthVerifier(passphrase: string): Promise<string> {
		const user = this.userFacade.getLoggedInUser()
		const passphraseKey = await this.loginFacade.deriveUserPassphraseKey({
			kdfType: asKdfType(user.kdfVersion),
			passphrase,
			salt: assertNotNull(user.salt),
		})
		return createAuthVerifierAsBase64Url(passphraseKey)
	}

	/**
	 * Creates a token for the sender address, the server assigns it to the mailbox of that address.
	 * @return the app password, it is not stored and can only be shown to the user now
	 */
	async createToken(mailbox: SmtpTokenMailbox, senderAddress: string, name: string, authVerifier: string): Promise<string> {
		const appPassword = this.generateAppPassword()
		// SMTP AUTH transmits the password as a string, so the server hashes its UTF-8 bytes
		const secretHash = sha256Hash(stringToUtf8Uint8Array(appPassword))

		const mailGroupKey = await this.getCurrentMailGroupKey(mailbox)
		const sessionKey = this.cryptoWrapper.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey)

		const postIn = createSmtpTokenPostIn({
			secretHash,
			authVerifier,
			smtpToken: createSmtpTokenTransferAggregatedType({
				_ownerEncSessionKey: ownerEncSessionKey.key,
				_ownerKeyVersion: ownerEncSessionKey.encryptingKeyVersion.toString(),
				_kdfNonce: this.symmetricCipherUtils.generateKdfNonce(),
				name,
				senderAddress,
			}),
		})
		await this.serviceExecutor.execute(SmtpTokenService_POST, postIn, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.assembleServiceEncryptionParamsForPost(mailbox)),
		})
		return appPassword
	}

	async deleteToken(smtpTokenId: IdTuple, authVerifier: string): Promise<void> {
		await this.serviceExecutor.execute(SmtpTokenService_DELETE, createSmtpTokenDeleteIn({ smtpToken: smtpTokenId, authVerifier }), null)
	}

	private getCurrentMailGroupKey(mailbox: SmtpTokenMailbox): Promise<VersionedKey> {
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

	private assembleServiceEncryptionParamsForPost(mailbox: SmtpTokenMailbox): Promise<ServiceEncryptionParams> {
		return mailbox.access === "member"
			? this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(mailbox.mailGroupId)
			: this.adminKeyLoaderFacade.assembleServiceEncryptionParamsForPost(mailbox.mailGroupId, mailbox.viaUser)
	}

	/** Picks every character uniformly from the alphabet, using rejection sampling to avoid the modulo bias. */
	private generateAppPassword(): string {
		let password = ""
		while (password.length < SMTP_APP_PASSWORD_LENGTH) {
			for (const byte of this.random.generateRandomData(SMTP_APP_PASSWORD_LENGTH)) {
				if (byte < SMTP_APP_PASSWORD_REJECTION_LIMIT && password.length < SMTP_APP_PASSWORD_LENGTH) {
					password += SMTP_APP_PASSWORD_ALPHABET[byte % SMTP_APP_PASSWORD_ALPHABET.length]
				}
			}
		}
		return password
	}
}
