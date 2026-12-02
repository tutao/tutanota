import { assertNotNull, uint8ArrayToHex } from "@tutao/utils"
import { LoginFacade } from "../LoginFacade.js"
import { EnvProvider } from "@tutao/app-env"
import {
	Aes256Key,
	AesKey,
	createAuthVerifier,
	createAuthVerifierAsBase64Url,
	cryptoUtils,
	CryptoWrapper,
	KeyEncryption,
	keyToUint8Array,
	KeyVersion,
	VersionedKey,
} from "@tutao/crypto"
import { EntityClient } from "../../../network/EntityClient.js"
import { UserFacade } from "../UserFacade.js"
import { KeyLoaderFacade } from "../../base-crypto/KeyLoaderFacade.js"
import { createRecoverCode, RecoverCodeTypeRef, User } from "@tutao/entities/sys"
import { asKdfType } from "../../base-crypto/Constants"
import { DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS } from "../../../instance-pipeline/RestClientOptions"
import { idToElementId } from "@tutao/meta"
import { isNull } from "@tutao/lang-api"

EnvProvider.assertWorkerOrNode()

export type RecoverData = {
	userEncRecoverCode: Uint8Array<ArrayBuffer>
	userKeyVersion: KeyVersion
	recoverCodeEncUserGroupKey: Uint8Array<ArrayBuffer>
	hexCode: Hex
	recoveryCodeVerifier: Uint8Array<ArrayBuffer>
}

/**
 * Facade to create, encrypt and show the recovery code.
 */
export class RecoverCodeFacade {
	constructor(
		private readonly userFacade: UserFacade,
		private readonly entityClient: EntityClient,
		private readonly loginFacade: LoginFacade,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly keyEncryption: KeyEncryption,
		private readonly cryptoWrapper: CryptoWrapper,
	) {}

	generateRecoveryCode(currentUserGroupKey: VersionedKey): RecoverData {
		const recoveryCode = this.cryptoWrapper.aes256RandomKey()
		return this.encryptRecoveryCode(recoveryCode, currentUserGroupKey)
	}

	encryptRecoveryCode(recoveryCode: Aes256Key, currentUserGroupKey: VersionedKey): RecoverData {
		const userEncRecoverCode = this.cryptoWrapper.encryptKey(currentUserGroupKey.object, recoveryCode)
		const recoverCodeEncUserGroupKey = this.cryptoWrapper.encryptKey(recoveryCode, currentUserGroupKey.object)
		const recoveryCodeVerifier = createAuthVerifier(recoveryCode)
		return {
			userEncRecoverCode,
			userKeyVersion: currentUserGroupKey.version,
			recoverCodeEncUserGroupKey,
			hexCode: uint8ArrayToHex(keyToUint8Array(recoveryCode)),
			recoveryCodeVerifier,
		}
	}

	async getRecoverCodeHex(passphrase: string): Promise<string> {
		const user = this.userFacade.getLoggedInUser()
		const passphraseKey = await this.getPassphraseKey(user, passphrase)
		const rawRecoverCode = await this.getRawRecoverCode(passphraseKey)
		return uint8ArrayToHex(keyToUint8Array(rawRecoverCode))
	}

	async getRawRecoverCode(passphraseKey: AesKey): Promise<Aes256Key> {
		const user = this.userFacade.getLoggedInUser()
		const recoverCodeId = user.auth?.recoverCode
		if (isNull(recoverCodeId)) {
			throw new Error("Auth is missing")
		}

		const extraHeaders = {
			authVerifier: createAuthVerifierAsBase64Url(passphraseKey),
		}

		const recoveryCodeEntity = await this.entityClient.load(RecoverCodeTypeRef, idToElementId(recoverCodeId), {
			...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
			extraHeaders,
		})
		const userGroupKey = await this.keyLoaderFacade.loadSymUserGroupKey(cryptoUtils.parseKeyVersion(recoveryCodeEntity.userKeyVersion))
		return this.keyEncryption.decrypt256Key(userGroupKey, recoveryCodeEntity.userEncRecoverCode)
	}

	private async getPassphraseKey(user: User, passphrase: string): Promise<AesKey> {
		const passphraseKeyData = {
			kdfType: asKdfType(user.kdfVersion),
			passphrase,
			salt: assertNotNull(user.salt),
		}
		return await this.loginFacade.deriveUserPassphraseKey(passphraseKeyData)
	}

	async createRecoveryCode(passphrase: string): Promise<string> {
		const user = this.userFacade.getUser()

		if (isNull(user) || isNull(user.auth)) {
			throw new Error("Invalid state: no user or no user.auth")
		}

		const { userEncRecoverCode, userKeyVersion, recoverCodeEncUserGroupKey, hexCode, recoveryCodeVerifier } = this.generateRecoveryCode(
			this.userFacade.getCurrentUserGroupKey(),
		)
		const recoverPasswordEntity = createRecoverCode({
			userEncRecoverCode: userEncRecoverCode,
			userKeyVersion: String(userKeyVersion),
			recoverCodeEncUserGroupKey: recoverCodeEncUserGroupKey,
			verifier: recoveryCodeVerifier,
		})
		recoverPasswordEntity._ownerGroup = this.userFacade.getUserGroupId()
		const passphraseKeyData = {
			kdfType: asKdfType(user.kdfVersion),
			passphrase,
			salt: assertNotNull(user.salt),
		}
		const pwKey = await this.loginFacade.deriveUserPassphraseKey(passphraseKeyData)
		const authVerifier = createAuthVerifierAsBase64Url(pwKey)
		await this.entityClient.setup(null, recoverPasswordEntity, {
			authVerifier,
		})
		return hexCode
	}
}
