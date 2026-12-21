import { IServiceExecutor } from "../../network/ServiceRequest.js"
import { KeyLoaderFacade } from "./KeyLoaderFacade.js"
import {
	bytesToEd25519PublicKey,
	cryptoUtils,
	PublicKeyIdentifier,
	PublicKeyIdentifierType,
	SigningKeyPairType,
	SigningPublicKey,
	Versioned,
} from "@tutao/crypto"
import { isNotNull, Nullable } from "@tutao/utils"
import { NotFoundError } from "@tutao/rest-client/error"
import { EntityClient } from "../../network/EntityClient"
import { brandKeyMac, KeyAuthenticationFacade, SystemMapKind } from "../../network/KeyAuthenticationFacade"
import { createIdentityKeyGetIn, GroupTypeRef, IdentityKeyService_GET } from "@tutao/entities/sys"
import { SYSTEM_GROUP_MAIL_ADDRESS } from "../../../entities/sys/Utils"
import { IdentityKeySourceOfTrust } from "@tutao/app-env"
import { IdentityKeyTrustDatabase, TrustDBEntry } from "./persistence/IdentityKeyTrustDatabase"
import { idToElementId } from "@tutao/meta"
import { isNull } from "../../utils/Utils"

type IdentityKeyRawData = {
	identityKeyVersion: NumberString
	publicIdentityKey: Uint8Array<ArrayBuffer>
}

/**
 * Load public identity keys.
 *
 * If a trust database is available:
 * This class implements TOFU and parts of(manual key verification) by fetching identity keys from the database.
 * If a key is not in the database it is fetched from the server and added to the database (TOFU).
 * Thus, an identity key should only be fetched from the server once and then remain stored locally.
 *
 * If no trust database is available keys are just fetched from the server.
 */
export class PublicIdentityKeyProvider {
	constructor(
		private readonly serviceExecutor: IServiceExecutor,
		private readonly entityClient: EntityClient,
		private readonly keyAuthenticationFacade: KeyAuthenticationFacade,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly identityKeyTrustDatabase: IdentityKeyTrustDatabase,
	) {}

	/**
	 * Loads the public identity key from the given group id and authenticates the public data
	 * using a symmetric group key. This function should be used whenever we use/display our own
	 * public identity key (user group or shared mail group) and not the identity key of a recipient.
	 *
	 * @param groupId The group to load the identity key for, must be a user group or a shared mail group.
	 * @throws CryptoError in case the MAC tag of the public key cannot be verified.
	 * @return the requested identity key, or null if it is not available.
	 */
	async loadPublicIdentityKeyFromGroup(groupId: Id): Promise<Nullable<Versioned<SigningPublicKey>>> {
		const group = await this.entityClient.load(GroupTypeRef, idToElementId(groupId))
		const groupIdentityKeyPair = group.identityKeyPair

		if (isNull(groupIdentityKeyPair)) {
			return null
		}

		const publicIdentityKeyMac = brandKeyMac(groupIdentityKeyPair.publicKeyMac)
		const taggingGroupKeyVersion = cryptoUtils.parseKeyVersion(publicIdentityKeyMac.taggingKeyVersion)

		const identityKey = this.convertFromIdentityKeyRawData({
			publicIdentityKey: groupIdentityKeyPair.publicEd25519Key,
			identityKeyVersion: groupIdentityKeyPair.identityKeyVersion,
		})

		const taggingGroupKey = await this.keyLoaderFacade.loadSymGroupKey(publicIdentityKeyMac.taggingGroup, taggingGroupKeyVersion)

		this.keyAuthenticationFacade.verifyTag(
			{
				tagType: SystemMapKind.IDENTITY_PUB_KEY_TAG,
				sourceOfTrust: {
					symmetricGroupKey: taggingGroupKey,
				},
				untrustedKey: { identityPubKey: identityKey.object.key },
				bindingData: {
					publicIdentityKeyVersion: identityKey.version,
					groupKeyVersion: taggingGroupKeyVersion,
					groupId,
				},
			},
			publicIdentityKeyMac.tag,
		)

		return identityKey
	}

	/**
	 *  Loads the public identity key of the mail address from the trust database (if available) or the IdentityKeyService.
	 * @param pubKeyIdentifier a mail address
	 */
	async loadPublicIdentityKey(pubKeyIdentifier: PublicKeyIdentifier): Promise<Nullable<TrustDBEntry>> {
		if (pubKeyIdentifier.identifierType !== PublicKeyIdentifierType.MAIL_ADDRESS) {
			// users should load their own identity keys by loading the group not by using the identityKeyService
			// see this.loadPublicIdentityKeyFromGroup
			throw new Error("currently identity keys must be loaded via mail address")
		}
		if (pubKeyIdentifier.identifier === SYSTEM_GROUP_MAIL_ADDRESS) {
			// There is no identity key for the system customer yet, and we can prevent a lot of unnecessary requests
			return null
		}
		if (await this.identityKeyTrustDatabase.isIdentityKeyTrustDatabaseSupported()) {
			const trustedIdentity = await this.identityKeyTrustDatabase.getTrustedEntry(pubKeyIdentifier.identifier)
			if (isNotNull(trustedIdentity)) {
				return trustedIdentity
			}
		}

		const requestData = createIdentityKeyGetIn({
			version: null,
			identifier: pubKeyIdentifier.identifier,
			identifierType: pubKeyIdentifier.identifierType,
		})

		try {
			const identityKeyGetOut = await this.serviceExecutor.execute(IdentityKeyService_GET, requestData, null)
			const identityKeyFromServer = this.convertFromIdentityKeyRawData({
				publicIdentityKey: identityKeyGetOut.publicIdentityKey,
				identityKeyVersion: identityKeyGetOut.publicIdentityKeyVersion,
			})
			if (await this.identityKeyTrustDatabase.isIdentityKeyTrustDatabaseSupported()) {
				return this.identityKeyTrustDatabase.trust(pubKeyIdentifier.identifier, identityKeyFromServer, IdentityKeySourceOfTrust.TOFU)
			} else {
				return {
					publicIdentityKey: identityKeyFromServer,
					sourceOfTrust: IdentityKeySourceOfTrust.Not_Supported,
				}
			}
		} catch (e) {
			if (e instanceof NotFoundError) {
				return null
			} else {
				throw e
			}
		}
	}

	private convertFromIdentityKeyRawData(identityKeyRawData: IdentityKeyRawData): Versioned<SigningPublicKey> {
		const publicIdentityKey = bytesToEd25519PublicKey(identityKeyRawData.publicIdentityKey)
		const identityKeyVersion = cryptoUtils.parseKeyVersion(identityKeyRawData.identityKeyVersion)
		return {
			version: identityKeyVersion,
			object: {
				type: SigningKeyPairType.Ed25519,
				key: publicIdentityKey,
			},
		}
	}
}
