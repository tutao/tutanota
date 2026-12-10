import { createAuthVerifierAsBase64Url, CryptoWrapper, Randomizer, sha256Hash, SymmetricCipherUtils } from "@tutao/crypto"
import { assertNotNull, stringToUtf8Uint8Array } from "@tutao/utils"
import { EnvProvider } from "@tutao/app-env"
import {
	createSmtpTokenDeleteIn,
	createSmtpTokenPostIn,
	createSmtpTokenTransferAggregatedType,
	CustomerGroupRootTypeRef,
	SmtpToken,
	SmtpTokenService_DELETE,
	SmtpTokenService_POST,
	SmtpTokenTypeRef,
} from "@tutao/entities/sys"
import { idToElementId } from "@tutao/meta"
import { EntityClient } from "../../../../../../platform-kit/network/EntityClient.js"
import { IServiceExecutor } from "../../../../../../platform-kit/network/ServiceRequest.js"
import { KeyLoaderFacade } from "../../../../../../platform-kit/base/base-crypto/KeyLoaderFacade.js"
import { UserFacade } from "../../../../../../platform-kit/base/facades/UserFacade.js"
import { LoginFacade } from "../../../../../../platform-kit/base/facades/LoginFacade.js"
import { DEFAULT_EXTRA_SERVICE_PARAMS } from "../../../../../../platform-kit/instance-pipeline/RestClientOptions.js"
import { asKdfType } from "../../../../../../platform-kit/base/base-crypto/Constants.js"
import { GroupType } from "../../../../../../entities/sys/Utils.js"

EnvProvider.assertWorkerOrNode()

/** Length of the app password, 32 alphanumeric characters give about 190 bits of entropy. */
export const SMTP_APP_PASSWORD_LENGTH = 32
/** Only letters and digits so that the password does not need to be escaped anywhere, e.g. in configuration files of SMTP clients. */
export const SMTP_APP_PASSWORD_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
/** Bytes from this value up are discarded so that every character of the alphabet is equally likely (248 = 4 * 62). */
const SMTP_APP_PASSWORD_REJECTION_LIMIT = 256 - (256 % SMTP_APP_PASSWORD_ALPHABET.length)

export type CreatedSmtpToken = {
	smtpTokenId: IdTuple
	appPassword: string
}

/**
 * Manages SMTP submission tokens (app passwords) of the customer. Tokens are owned by the admin group and bound to one sender address of a mail group.
 */
export class SmtpTokenFacade {
	constructor(
		private readonly userFacade: UserFacade,
		private readonly entityClient: EntityClient,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly symmetricCipherUtils: SymmetricCipherUtils,
		private readonly loginFacade: LoginFacade,
		private readonly random: Randomizer,
	) {}

	async loadTokens(): Promise<Array<SmtpToken>> {
		const customerGroupId = this.userFacade.getGroupId(GroupType.Customer)
		const customerGroupRoot = await this.entityClient.load(CustomerGroupRootTypeRef, idToElementId(customerGroupId))
		if (customerGroupRoot.smtpTokens == null) {
			return []
		}
		return this.entityClient.loadAll(SmtpTokenTypeRef, customerGroupRoot.smtpTokens)
	}

	/**
	 * Derives the auth verifier of the logged-in user from their password. Required by the SmtpTokenService to re-authenticate the admin.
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
	 * @param groupInfoId the group info of the mailbox: the user group info for personal mailboxes, the mail group info for shared mailboxes
	 */
	async createToken(groupInfoId: IdTuple, mailAddress: string, name: string, authVerifier: string): Promise<CreatedSmtpToken> {
		const appPassword = this.generateAppPassword()
		// SMTP AUTH transmits the password as a string, so the server hashes its UTF-8 bytes
		const secretHash = sha256Hash(stringToUtf8Uint8Array(appPassword))

		const adminGroupId = this.userFacade.getGroupId(GroupType.Admin)
		const adminGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)
		const sessionKey = this.cryptoWrapper.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(adminGroupKey, sessionKey)

		const postIn = createSmtpTokenPostIn({
			secretHash,
			senderAddress: mailAddress,
			authVerifier,
			groupInfo: groupInfoId,
			smtpToken: createSmtpTokenTransferAggregatedType({
				_ownerEncSessionKey: ownerEncSessionKey.key,
				_ownerKeyVersion: ownerEncSessionKey.encryptingKeyVersion.toString(),
				_kdfNonce: this.symmetricCipherUtils.generateKdfNonce(),
				name,
				secret: appPassword,
			}),
		})
		const postOut = await this.serviceExecutor.execute(SmtpTokenService_POST, postIn, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(adminGroupId)),
		})
		return { smtpTokenId: postOut.smtpToken, appPassword }
	}

	async deleteToken(smtpTokenId: IdTuple, authVerifier: string): Promise<void> {
		await this.serviceExecutor.execute(SmtpTokenService_DELETE, createSmtpTokenDeleteIn({ smtpToken: smtpTokenId, authVerifier }), null)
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
