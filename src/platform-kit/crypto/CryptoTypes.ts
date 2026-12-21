import { Nullable } from "@tutao/utils"
import { Aes256Key, AesKey } from "./encryption/symmetric/AesKey"
import { BrandedType, Enumerate, TsBrand } from "@tutao/lang-api"

export const enum HkdfKeyDerivationDomains {
	UserGroupKeyDistributionKey = "userGroupKeyDistributionKey",
	NewAdminPubKeyAuthKeyForUserGroupKeyRotation = "newAdminPubKeyAuthKeyForUserGroupKeyRotation",
	AdminGroupDistributionKeyPairEncryptionKey = "adminGroupDistributionKeyPairEncryptionKey",
	AdminGroupDistKeyPairAuthKeyForMultiAdminRotation = "adminGroupDistKeyPairAuthKeyForMultiAdminRotation",
	NewAdminSymKeyAuthKeyForMultiAdminRotationAsUser = "newAdminSymKeyAuthKeyForMultiAdminRotationAsUser",
	NewUserGroupKeyAuthKeyForRotationAsNonAdminUser = "newUserGroupKeyAuthKeyForRotationAsNonAdminUser",
	VersionedUserGroupKeyDistributionKey = "versionedUserGroupKeyDistributionKey",
	PublicIdentityKey = "publicIdentityKey",
	DriveFileShareKey = "driveFileShareKey",
	DriveFileSharePassword = "driveFileSharePassword",
}
class MacTagBrand extends TsBrand {
	protected __brand: Nullable<never> = null
}
export type MacTag = BrandedType<Uint8Array<ArrayBuffer>, MacTagBrand>

export const UNIT_SEPARATOR_CHAR = "" as const
export type DomainSeparator = `${string}`
export const AEAD_ATTRIBUTE_ON_UNAUTHENTICATED_INSTANCE_INSTANCE_KEY_DOMAIN: DomainSeparator = `attributeEncIK${UNIT_SEPARATOR_CHAR}`
export const AEAD_ATTRIBUTE_ON_UNAUTHENTICATED_INSTANCE_SESSION_KEY_DOMAIN: DomainSeparator = `attributeEncSK${UNIT_SEPARATOR_CHAR}`
export const AEAD_FROM_GROUP_KEY_AND_NONCE_DERIVATION_OF_INSTANCE_KEY: DomainSeparator = `GK and nonce instanceKey${UNIT_SEPARATOR_CHAR}`
export const AEAD_FROM_SESSION_KEY_DERIVATION: DomainSeparator = `SK instanceSessionKey${UNIT_SEPARATOR_CHAR}`
export const AEAD_FROM_INSTANCE_KEY_DERIVATION: DomainSeparator = `IK instanceInstanceKey${UNIT_SEPARATOR_CHAR}`
export const enum EntropySource {
	Mouse = "mouse",
	Touch = "touch",
	Key = "key",
	Random = "random",
	Static = "static",
	Time = "time",
	Accel = "accel",
}

export enum KeyLength {
	b128 = "128",
	b256 = "256",
}

export enum SigningKeyPairType {
	Ed25519,
}
export enum PublicKeyIdentifierType {
	MAIL_ADDRESS = "0",
	GROUP_ID = "1",
	KEY_ROTATION_ID = "2",
}

export type PublicKeyIdentifier = {
	identifier: string
	identifierType: PublicKeyIdentifierType
}

/**
 * An AesKey (usually a group key) and its version.
 */
export type VersionedKey = Versioned<AesKey>
export type VersionedAes256Key = Versioned<Aes256Key>
/**
 * A key that is encrypted with a given version of some other key.
 */
export type VersionedEncryptedKey = {
	encryptingKeyVersion: KeyVersion // the version of the encryption key NOT the encrypted key
	key: Uint8Array<ArrayBuffer> // encrypted key
}

/**
 * An encrypted key and the versions of the encrypted key and the encrypting key.
 *
 * @param bytes                encrypted key bytes
 * @param encryptingKeyVersion version of the key used to encrypt the bytes
 * @param encryptedKeyVersion  version of the encrypted key
 */
export type EncryptedKeyWithVersions = {
	bytes: Uint8Array<ArrayBuffer>
	encryptingKeyVersion: KeyVersion
	encryptedKeyVersion: KeyVersion
}

/**
 * A key version must be an integer between 0 and 100.
 *
 * The constraint to < 100 is arbitrary and must be changed when we rotate keys more often.
 */
export type KeyVersion = Enumerate<100>

export function isKeyVersion(version: number): version is KeyVersion {
	// we do not check the upper boundary (100) because this is just a limitation of the type system not a real one
	return Number.isInteger(version) && version >= 0
}

/**
 * A group key and its version.
 */
export type Versioned<T> = {
	object: T
	version: KeyVersion
}
