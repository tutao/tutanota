import { IServiceExecutor } from "../../network/ServiceRequest.js"
import {
	bytesToKyberPublicKey,
	cryptoUtils,
	EncryptedPqKeyPairs,
	hexToRsaPublicKey,
	isVersionedPqPublicKey,
	isVersionedRsaOrRsaX25519PublicKey,
	KeyVersion,
	PQPublicKeys,
	PublicKey,
	PublicKeyIdentifier,
	RsaX25519PublicKey,
	Versioned,
} from "@tutao/crypto"
import { isNotNull, lazyAsync, Nullable, uint8ArrayToHex } from "@tutao/utils"
import { InvalidDataError } from "@tutao/rest-client/error"
import { CryptoError } from "@tutao/crypto/error"
import { KeyVerificationFacade, VerifiedPublicEncryptionKey } from "../facades/lazy/KeyVerificationFacade"
import { CryptoTypes } from "./Constants"
import { createPublicKeyGetIn, PubDistributionKey, PublicKeyGetOut, PublicKeyService_GET, SystemKeysReturn } from "@tutao/entities/sys"
import { MaybeSignedPublicKey } from "./MaybeSignedPublicKey"
import { PublicEncryptionKeyCache } from "./persistence/PublicEncryptionKeyCache"
import { isNull } from "../../utils/Utils"

/**
 * Load public encryption keys.
 *
 * Verifies authenticity of the encryption keys and return the respective verification state alongside the encryption key.
 * Handle key versioning.
 *
 * This should be the only source of public keys (except for groups that belong to the user/admin).
 */
class PublicEncryptionKeyProvider {
	constructor(
		private readonly serviceExecutor: IServiceExecutor,
		private readonly lazyKeyVerificationFacade: lazyAsync<KeyVerificationFacade>,
		private readonly publicEncryptionKeyCache: PublicEncryptionKeyCache,
	) {}

	async loadCurrentPublicEncryptionKey(pubKeyIdentifier: PublicKeyIdentifier): Promise<VerifiedPublicEncryptionKey> {
		return this.loadPublicEncryptionKey(pubKeyIdentifier, null)
	}

	/**
	 * Loads a public encryption key for the given identifier. Ensures that key verification is executed when
	 * identifier type is MAIL_ADDRESS. Existing signatures on public keys are verified against the local trust database.
	 * Implements TOFU transparently.
	 *
	 * @param pubKeyIdentifier
	 * @param version
	 * @throws KeyVerificationMismatchError in case of key verification failure
	 */
	async loadPublicEncryptionKey(pubKeyIdentifier: PublicKeyIdentifier, version: Nullable<KeyVersion>): Promise<VerifiedPublicEncryptionKey> {
		let publicEncryptionKey: Nullable<MaybeSignedPublicKey> = null
		if (isNull(version)) {
			publicEncryptionKey = await this.fetchAndValidatePublicEncryptionKey(version, pubKeyIdentifier)
		} else {
			publicEncryptionKey =
				this.publicEncryptionKeyCache.get(pubKeyIdentifier, version) ?? (await this.fetchAndValidatePublicEncryptionKey(version, pubKeyIdentifier))
		}

		const keyVerificationFacade = await this.lazyKeyVerificationFacade()
		const verifiedPublicEncryptionKey = await keyVerificationFacade.verify(pubKeyIdentifier, publicEncryptionKey)
		// we do not want to cache the verification result so that we can immediately benefit from a future identity key verification
		// will only be effective in certain cases!
		this.publicEncryptionKeyCache.put(pubKeyIdentifier, publicEncryptionKey)
		return verifiedPublicEncryptionKey
	}

	private async fetchAndValidatePublicEncryptionKey(version: Nullable<KeyVersion>, pubKeyIdentifier: PublicKeyIdentifier): Promise<MaybeSignedPublicKey> {
		const requestData = createPublicKeyGetIn({
			version: isNotNull(version) ? String(version) : null,
			identifier: pubKeyIdentifier.identifier,
			identifierType: pubKeyIdentifier.identifierType,
		})
		const publicKeyGetOut = await this.serviceExecutor.execute(PublicKeyService_GET, requestData, null)
		const publicEncryptionKey = this.convertFromPublicKeyGetOut(publicKeyGetOut)
		this.enforceRsaKeyVersionConstraint(publicEncryptionKey.publicKey)
		if (isNotNull(version) && publicEncryptionKey.publicKey.version !== version) {
			throw new InvalidDataError("the server returned a key version that was not requested")
		}
		return publicEncryptionKey
	}

	/**
	 * RSA keys were only created before introducing key versions, i.e. they always have version 0.
	 *
	 * Receiving a higher version would indicate a protocol downgrade/ MITM attack, and we reject such keys.
	 */
	private enforceRsaKeyVersionConstraint(pubKeys: Versioned<PublicKey>): void {
		if (pubKeys.version !== 0 && isVersionedRsaOrRsaX25519PublicKey(pubKeys)) {
			throw new CryptoError("rsa key in a version that is not 0")
		}
	}

	public convertFromPublicKeyGetOut(publicKeyGetOut: PublicKeyGetOut): MaybeSignedPublicKey {
		const publicEncryptionKey = this.convertFromPublicKeyRawData({
			pubRsaKey: publicKeyGetOut.pubRsaKey,
			pubEccKey: publicKeyGetOut.pubEccKey,
			pubKyberKey: publicKeyGetOut.pubKyberKey,
			pubKeyVersion: publicKeyGetOut.pubKeyVersion,
		})
		return {
			signature: publicKeyGetOut.signature,
			publicKey: publicEncryptionKey,
		}
	}

	public convertFromSystemKeysReturn(publicKeys: SystemKeysReturn): Versioned<PublicKey> {
		return this.convertFromPublicKeyRawData({
			pubRsaKey: publicKeys.systemAdminPubRsaKey,
			pubEccKey: publicKeys.systemAdminPubEccKey,
			pubKyberKey: publicKeys.systemAdminPubKyberKey,
			pubKeyVersion: publicKeys.systemAdminPubKeyVersion,
		})
	}

	/**
	 * Converts some form of public PQ keys to the PQPublicKeys type. Assumes pubEccKey and pubKyberKey exist.
	 * @param kp
	 * @param pubKeyVersion
	 */
	public convertFromEncryptedPqKeyPairs(kp: EncryptedPqKeyPairs, pubKeyVersion: KeyVersion): Versioned<PQPublicKeys> {
		const publicKey = this.convertFromPublicKeyRawData({
			pubRsaKey: null,
			pubEccKey: kp.pubEccKey,
			pubKyberKey: kp.pubKyberKey,
			pubKeyVersion: pubKeyVersion.toString(),
		})
		if (isVersionedPqPublicKey(publicKey)) {
			return publicKey
		} else {
			throw new Error("Cannot convert EncryptedPqKeyPairs to PQPublicKeys")
		}
	}

	/**
	 * Converts some form of public PQ keys to the PQPublicKeys type. Assumes pubEccKey and pubKyberKey exist.
	 * @param pubDistributionKey
	 */
	public convertFromPubDistributionKey(pubDistributionKey: PubDistributionKey): Versioned<PQPublicKeys> {
		const publicKey = this.convertFromPublicKeyRawData({
			pubRsaKey: null,
			pubEccKey: pubDistributionKey.pubEccKey,
			pubKyberKey: pubDistributionKey.pubKyberKey,
			pubKeyVersion: "0", // for distribution keys the version is always 0 because they are only used for the rotation and never rotated.
		})
		if (isVersionedPqPublicKey(publicKey)) {
			return publicKey
		} else {
			throw new Error("Cannot convert PubDistributionKey to PQPublicKeys")
		}
	}

	private convertFromPublicKeyRawData(publicKeys: CryptoTypes): Versioned<PublicKey> {
		const version = cryptoUtils.parseKeyVersion(publicKeys.pubKeyVersion)
		// const version = Number(publicKeys.pubKeyVersion)
		if (isNotNull(publicKeys.pubRsaKey)) {
			if (isNotNull(publicKeys.pubEccKey)) {
				const eccPublicKey = publicKeys.pubEccKey
				const rsaPublicKey = hexToRsaPublicKey(uint8ArrayToHex(publicKeys.pubRsaKey))
				const rsaEccPublicKey = new RsaX25519PublicKey(rsaPublicKey, eccPublicKey)
				return {
					version,
					object: rsaEccPublicKey,
				}
			} else {
				return {
					version,
					object: hexToRsaPublicKey(uint8ArrayToHex(publicKeys.pubRsaKey)),
				}
			}
		} else if (isNotNull(publicKeys.pubKyberKey) && isNotNull(publicKeys.pubEccKey)) {
			const eccPublicKey = publicKeys.pubEccKey
			const kyberPublicKey = bytesToKyberPublicKey(publicKeys.pubKyberKey)
			const pqPublicKey = new PQPublicKeys(eccPublicKey, kyberPublicKey)
			return {
				version,
				object: pqPublicKey,
			}
		} else {
			throw new Error("Inconsistent public key")
		}
	}
}

export default PublicEncryptionKeyProvider
