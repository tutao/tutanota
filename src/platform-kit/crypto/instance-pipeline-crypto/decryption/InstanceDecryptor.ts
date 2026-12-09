import { KdfNonce } from "../../encryption/symmetric/SymmetricCipherUtils"
import { AesCbcFacade } from "../../encryption/symmetric/AesCbcFacade"
import { AeadFacade } from "../../encryption/symmetric/AeadFacade"
import { AeadSubKeys, AesCbcSubKeys, SymmetricKeyDeriver } from "../../encryption/symmetric/SymmetricKeyDeriver"
import { CryptoError, SessionKeyNotFoundError } from "@tutao/crypto/error"
import {
	AeadWithInstanceKeyFromGroupKeyDecryptor,
	AeadWithInstanceKeyFromInstanceKeyDecryptor,
	AeadWithSessionKeyDecryptor,
	AesCbcDecryptor,
	ValueDecryptor,
} from "./ValueDecryptor"
import { isNotNull, isNull, Nullable } from "@tutao/lang-api"
import {
	ParsedCiphertextAeadWithInstanceKey,
	ParsedCiphertextAeadWithSessionKey,
	ParsedCiphertextAesCbc,
	parseVersionedCiphertext,
} from "../../encryption/symmetric/ParsedCiphertext"
import { KeyVersion, VersionedAes256Key, VersionedKey } from "../../CryptoTypes"
import { InstanceSubKeyCache } from "./SubKeyCache"
import { AesKey, SessionKeyProvider } from "../../encryption/symmetric/AesKey"
import { AssociatedData, KeyDerivationContext } from "../../encryption/symmetric/AssociatedData"

export interface OwnerKeyProvider {
	(ownerKeyVersion: KeyVersion): Promise<AesKey>
}

export interface InstanceKeyProvider {
	(instanceKeyVersion: KeyVersion): Promise<VersionedAes256Key>
}

export class InstanceDecryptor {
	private readonly instanceAesSubKeyCache = new InstanceSubKeyCache<AesCbcSubKeys>()
	private readonly instanceAeadSubKeyCache = new InstanceSubKeyCache<AeadSubKeys>()

	constructor(
		private readonly sessionKeyProvider: Nullable<SessionKeyProvider>,
		private readonly kdfNonce: Nullable<KdfNonce>,
		private readonly instanceKeyProvider: Nullable<InstanceKeyProvider>,
		private readonly ownerKeyProvider: Nullable<OwnerKeyProvider>,
		private readonly keyDerivationContext: KeyDerivationContext,
		private readonly aesCbcFacade: AesCbcFacade,
		private readonly aeadFacade: AeadFacade,
		private readonly symmetricKeyDeriver: SymmetricKeyDeriver,
	) {}

	async getValueDecryptor(versionedCiphertext: Uint8Array<ArrayBuffer>, associatedData: AssociatedData): Promise<ValueDecryptor> {
		const parsedCiphertext = parseVersionedCiphertext(versionedCiphertext)
		if (parsedCiphertext instanceof ParsedCiphertextAesCbc) {
			if (isNull(this.sessionKeyProvider)) {
				throw new SessionKeyNotFoundError("Missing session key")
			}
			return new AesCbcDecryptor(parsedCiphertext, this.symmetricKeyDeriver, this.instanceAesSubKeyCache, this.aesCbcFacade, this.sessionKeyProvider)
		} else if (parsedCiphertext instanceof ParsedCiphertextAeadWithInstanceKey) {
			/*
			THIS ONLY USES THE OWNER KEY IF THE INSTANCE KEY IS NULL.  OTHERWISE IT USES THE OWNER KEY FIRST.
			In the failure case, the owner key is from a hte customer(?) group that shared the
			calendar with the user.
			 */
			if (isNotNull(this.instanceKeyProvider)) {
				const instanceKey = await this.getInstanceKey(parsedCiphertext.groupKeyVersion, this.instanceKeyProvider)
				return new AeadWithInstanceKeyFromInstanceKeyDecryptor(
					parsedCiphertext,
					this.symmetricKeyDeriver,
					this.instanceAeadSubKeyCache,
					this.aeadFacade,
					this.keyDerivationContext,
					associatedData,
					instanceKey,
				)
			} else if (isNotNull(this.kdfNonce)) {
				const groupKey = await this.getOwnerKey(parsedCiphertext.groupKeyVersion, this.ownerKeyProvider)
				return new AeadWithInstanceKeyFromGroupKeyDecryptor(
					parsedCiphertext,
					this.symmetricKeyDeriver,
					this.instanceAeadSubKeyCache,
					this.aeadFacade,
					this.keyDerivationContext,
					associatedData,
					this.kdfNonce,
					groupKey,
				)
			} else {
				throw new CryptoError("no kdf nonce or instance key for Aead with instance key encrypted value")
			}
		} else if (parsedCiphertext instanceof ParsedCiphertextAeadWithSessionKey) {
			if (isNull(this.sessionKeyProvider)) {
				throw new SessionKeyNotFoundError("Missing session key")
			}
			return new AeadWithSessionKeyDecryptor(
				parsedCiphertext,
				this.symmetricKeyDeriver,
				this.instanceAeadSubKeyCache,
				this.aeadFacade,
				this.keyDerivationContext,
				associatedData,
				this.sessionKeyProvider,
			)
		}
		throw new CryptoError(`Unsupported cipher version ${parsedCiphertext.cipherVersion.constructor.name}`)
	}

	canAttemptDecryption(): boolean {
		return isNotNull(this.sessionKeyProvider) || (isNotNull(this.kdfNonce) && isNotNull(this.ownerKeyProvider)) || isNotNull(this.instanceKeyProvider)
	}

	private async getOwnerKey(requiredOwnerKeyVersion: KeyVersion, ownerKeyProvider: Nullable<OwnerKeyProvider>): Promise<VersionedKey> {
		if (isNull(ownerKeyProvider)) {
			throw new CryptoError("Cannot load owner key. Missing owner key provider.")
		}
		const ownerKey = await ownerKeyProvider(requiredOwnerKeyVersion)
		return { object: ownerKey, version: requiredOwnerKeyVersion }
	}

	private async getInstanceKey(requiredInstanceKeyVersion: KeyVersion, instanceKeyProvider: InstanceKeyProvider): Promise<VersionedAes256Key> {
		return await instanceKeyProvider(requiredInstanceKeyVersion)
	}

	public async updateForTransferAggregatedType(keyDerivationContext: KeyDerivationContext): Promise<InstanceDecryptor> {
		return new InstanceDecryptor(
			this.sessionKeyProvider,
			this.kdfNonce,
			this.instanceKeyProvider,
			this.ownerKeyProvider,
			keyDerivationContext,
			this.aesCbcFacade,
			this.aeadFacade,
			this.symmetricKeyDeriver,
		)
	}

	public async forceResolveSessionKey(): Promise<void> {
		await this.sessionKeyProvider?.()
	}
}
