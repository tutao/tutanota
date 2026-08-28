import { EnvProvider, ProgrammingError, TutanotaError } from "@tutao/app-env"
import { assertNotNull, isNotNull, KeyVersion, lazyAsync, Nullable } from "@tutao/utils"
import { EntityClient } from "../../network/EntityClient.js"
import { UserFacade } from "../facades/UserFacade.js"
import { KeyLoaderFacade } from "./KeyLoaderFacade.js"
import { AsymmetricCryptoFacade } from "./AsymmetricCryptoFacade.js"
import {
	AeadCipherVersion,
	AesKey,
	cryptoUtils,
	CryptoWrapper,
	KeyEncryption,
	PublicKeyIdentifierType,
	SessionKeyDecryptor,
	VersionedAes256Key,
	VersionedEncryptedKey,
	VersionedKey,
} from "@tutao/crypto"
import { brandKeyMac, KeyAuthenticationFacade, SystemMapKind } from "../../network/KeyAuthenticationFacade.js"
import { Group, PubEncKeyData, UserTypeRef } from "@tutao/entities/sys"
import { CacheManager } from "./persistence/CacheManager"
import { elementIdToId, Entity, idToElementId } from "@tutao/meta"
import { isNull } from "../../utils/Utils"
import { ServiceEncryptionParams } from "../../instance-pipeline/RestClientOptions"
import { ServiceEncryptionParamProvider } from "./ServiceEncryptionParamProvider"

EnvProvider.assertWorkerOrNode()

export class AdminKeyLoaderFacade {
	constructor(
		private readonly userFacade: UserFacade,
		private readonly entityClient: EntityClient,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly cacheManagementFacade: lazyAsync<CacheManager>,
		private readonly asymmetricCryptoFacade: AsymmetricCryptoFacade,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly keyAuthenticationFacade: KeyAuthenticationFacade,
		private readonly serviceEncryptionParamProvider: ServiceEncryptionParamProvider,
	) {}

	async getGroupKeyViaUser(groupId: Id, version: KeyVersion, viaUser: Id): Promise<AesKey> {
		const currentGroupKey = await this.getCurrentGroupKeyViaUser(groupId, viaUser)
		return this.keyLoaderFacade.loadSymGroupKey(groupId, version, currentGroupKey)
	}

	/**
	 * Get a group key for any group we are admin and know some member of.
	 *
	 * Unlike {@link getCurrentGroupKeyViaAdminEncGKey} this should work for any group because we will actually go a "long" route of decrypting userGroupKey of the
	 * member and decrypting group key with that.
	 */
	async getCurrentGroupKeyViaUser(groupId: Id, viaUser: Id): Promise<VersionedKey> {
		const user = await this.entityClient.load(UserTypeRef, idToElementId(viaUser))
		const membership = user.memberships.find((m) => m.group === groupId)
		if (isNull(membership)) {
			throw new Error(`User doesn't have this group membership! User: ${viaUser} groupId: ${groupId}`)
		}
		const requiredUserGroupKeyVersion = membership.symKeyVersion
		const requiredUserGroupKey = await this.getGroupKeyViaAdminEncGKey(user.userGroup.group, cryptoUtils.parseKeyVersion(requiredUserGroupKeyVersion))

		const key = this.cryptoWrapper.decryptKey(requiredUserGroupKey, membership.symEncGKey)
		const version = cryptoUtils.parseKeyVersion(membership.groupKeyVersion)

		return { object: key, version }
	}

	async getGroupKeyViaAdminEncGKey(groupId: Id, version: KeyVersion): Promise<AesKey> {
		if (this.userFacade.hasGroup(groupId)) {
			// e.g. I am a global admin and want to add another user to the global admin group
			return this.keyLoaderFacade.loadSymGroupKey(groupId, version)
		} else {
			const currentGroupKey = await this.getCurrentGroupKeyViaAdminEncGKey(groupId)
			return this.keyLoaderFacade.loadSymGroupKey(groupId, version, currentGroupKey)
		}
	}

	/**
	 * @returns true if the group currently has an adminEncGKey. This may be an asymmetrically encrypted one.
	 */
	hasAdminEncGKey(group: Group): boolean {
		return (isNotNull(group.adminGroupEncGKey) && group.adminGroupEncGKey.length !== 0) || isNotNull(group.pubAdminGroupEncGKey)
	}

	/**
	 * Get a group key for certain group types.
	 *
	 * Some groups (e.g. user groups or shared mailboxes) have adminGroupEncGKey set on creation. For those groups we can fairly easily get a group key without
	 * decrypting userGroupKey of some member of that group.
	 */
	async getCurrentGroupKeyViaAdminEncGKey(groupId: Id): Promise<VersionedKey> {
		if (this.userFacade.hasGroup(groupId)) {
			// e.g. I am a global admin and want to add another user to the global admin group
			// or I am an admin and I am a member of the target group (eg: shared mailboxes)
			return this.keyLoaderFacade.getCurrentSymGroupKey(groupId)
		} else {
			const group = await (await this.cacheManagementFacade()).reloadGroup(groupId)
			if (!this.hasAdminEncGKey(group)) {
				throw new ProgrammingError("Group doesn't have adminGroupEncGKey, you can't get group key this way")
			}
			if (isNull(group.admin) || !this.userFacade.hasGroup(group.admin)) {
				throw new Error(`The user is not a member of the admin group ${group.admin} when trying to get the group key for group ${groupId}`)
			}

			// e.g. I am a member of the group that administrates group G and want to add a new member to G
			const requiredAdminKeyVersion = cryptoUtils.parseKeyVersion(group.adminGroupKeyVersion ?? "0")
			if (isNotNull(group.adminGroupEncGKey)) {
				return await this.decryptViaSymmetricAdminGKey(
					group,
					{
						key: group.adminGroupEncGKey,
						encryptingKeyVersion: requiredAdminKeyVersion,
					},
					cryptoUtils.parseKeyVersion(group.groupKeyVersion),
				)
			} else {
				// assume that the group is a userGroup. otherwise pubAdminGroupEncGKey cannot be set
				return await this.decryptViaAsymmetricAdminGKey(group, assertNotNull(group.pubAdminGroupEncGKey))
			}
		}
	}

	private async decryptViaSymmetricAdminGKey(group: Group, encryptedGroupKey: VersionedEncryptedKey, encryptedKeyVersion: KeyVersion): Promise<VersionedKey> {
		const requiredAdminGroupKey = await this.keyLoaderFacade.loadSymGroupKey(assertNotNull(group.admin), encryptedGroupKey.encryptingKeyVersion)
		const decryptedKey = this.cryptoWrapper.decryptKey(requiredAdminGroupKey, encryptedGroupKey.key)
		return { object: decryptedKey, version: encryptedKeyVersion }
	}

	/**
	 * @param userGroup the group for which we are trying to get the key
	 * @param pubAdminEncUserKeyData some version of the group key encrypted with some version of the public admin group key. This can be the current one from the group or one of the former group keys.
	 * @private
	 */
	private async decryptViaAsymmetricAdminGKey(userGroup: Group, pubAdminEncUserKeyData: PubEncKeyData): Promise<VersionedKey> {
		const requiredAdminGroupKeyPair = await this.keyLoaderFacade.loadKeypair(
			assertNotNull(userGroup.admin),
			cryptoUtils.parseKeyVersion(pubAdminEncUserKeyData.recipientKeyVersion),
		)
		const decryptedUserGroupKey = (
			await this.asymmetricCryptoFacade.decryptSymKeyWithKeyPairAndAuthenticate(requiredAdminGroupKeyPair, pubAdminEncUserKeyData, {
				identifier: elementIdToId(userGroup._id),
				identifierType: PublicKeyIdentifierType.GROUP_ID,
			})
		).decryptedAesKey

		// this function is called recursively. therefore we must not return the group key version from the group but from the pubAdminEncUserKeyData
		const versionedDecryptedUserGroupKey = {
			object: decryptedUserGroupKey,
			version: cryptoUtils.parseKeyVersion(assertNotNull(pubAdminEncUserKeyData.symKeyMac).taggedKeyVersion),
		}

		await this.verifyUserGroupKeyMac(pubAdminEncUserKeyData, userGroup, versionedDecryptedUserGroupKey)

		return versionedDecryptedUserGroupKey
	}

	private async verifyUserGroupKeyMac(pubEncKeyData: PubEncKeyData, userGroup: Group, receivedUserGroupKey: VersionedAes256Key): Promise<void> {
		const givenUserGroupKeyMac = brandKeyMac(assertNotNull(pubEncKeyData.symKeyMac))

		// The given mac is authenticated by the previous user group key, so we can get the version from there.
		const previousUserGroupKeyVersion = cryptoUtils.parseKeyVersion(givenUserGroupKeyMac.taggingKeyVersion)
		const recipientAdminGroupKeyVersion = cryptoUtils.parseKeyVersion(pubEncKeyData.recipientKeyVersion)

		// get previous user group key: ag1 -> ag0 -> ug0
		const formerGroupKey = await this.keyLoaderFacade.loadFormerGroupKeyInstance(userGroup, previousUserGroupKeyVersion)
		let previousUserGroupKey: VersionedKey
		if (isNotNull(formerGroupKey.adminGroupEncGKey)) {
			previousUserGroupKey = await this.decryptViaSymmetricAdminGKey(
				userGroup,
				{
					key: formerGroupKey.adminGroupEncGKey,
					encryptingKeyVersion: cryptoUtils.parseKeyVersion(assertNotNull(formerGroupKey.adminGroupKeyVersion)),
				},
				previousUserGroupKeyVersion,
			)
		} else if (isNotNull(formerGroupKey.pubAdminGroupEncGKey)) {
			const userGroupKeyMac = assertNotNull(formerGroupKey.pubAdminGroupEncGKey.symKeyMac)
			// recurse, but expect to hit the end _before_ version 0, which should always be symmetrically encrypted
			if (userGroupKeyMac.taggedKeyVersion === "0") {
				throw new TutanotaError("UserGroupKeyNotTrustedError", "cannot establish trust on the user group key", null)
			}
			previousUserGroupKey = await this.decryptViaAsymmetricAdminGKey(userGroup, formerGroupKey.pubAdminGroupEncGKey)
		} else {
			throw new TutanotaError("MissingAdminEncGroupKeyError", "cannot verify user group key", null)
		}

		this.keyAuthenticationFacade.verifyTag(
			{
				tagType: SystemMapKind.USER_GROUP_KEY_TAG,
				sourceOfTrust: { currentUserGroupKey: previousUserGroupKey.object },
				untrustedKey: { newUserGroupKey: receivedUserGroupKey.object },
				bindingData: {
					userGroupId: elementIdToId(userGroup._id),
					adminGroupId: assertNotNull(userGroup.admin),
					currentUserGroupKeyVersion: previousUserGroupKey.version,
					newUserGroupKeyVersion: receivedUserGroupKey.version,
					newAdminGroupKeyVersion: recipientAdminGroupKeyVersion,
				},
			},
			givenUserGroupKeyMac.tag,
		)
	}

	public async assembleServiceEncryptionParamsForPut(
		ownerGroup: string,
		viaUser: string | null,
		entity: Entity,
		aeadCipherVersion: AeadCipherVersion = AeadCipherVersion.WithInstanceKey,
	): Promise<ServiceEncryptionParams> {
		const ownerKeyVersion = cryptoUtils.parseKeyVersion(entity._ownerKeyVersion ?? "0")
		const ownerKeyToDecryptSessionKey: VersionedKey = {
			object:
				viaUser !== null
					? await this.getGroupKeyViaUser(ownerGroup, ownerKeyVersion, viaUser)
					: await this.getGroupKeyViaAdminEncGKey(ownerGroup, ownerKeyVersion),
			version: ownerKeyVersion,
		}
		const resolveCurrentOwnerKey: () => Promise<VersionedKey> = () =>
			viaUser !== null ? this.getCurrentGroupKeyViaUser(ownerGroup, viaUser) : this.getCurrentGroupKeyViaAdminEncGKey(ownerGroup)
		return this.serviceEncryptionParamProvider.assembleServiceEncryptionParamsForVersionedGroupKey(
			ownerKeyToDecryptSessionKey,
			resolveCurrentOwnerKey,
			aeadCipherVersion,
		)
	}

	public async assembleServiceEncryptionParamsForPost(
		ownerGroup: string,
		viaUser: string | null,
		aeadCipherVersion: AeadCipherVersion = AeadCipherVersion.WithInstanceKey,
	): Promise<ServiceEncryptionParams> {
		const currentKey =
			viaUser !== null ? await this.getCurrentGroupKeyViaUser(ownerGroup, viaUser) : await this.getCurrentGroupKeyViaAdminEncGKey(ownerGroup)
		return this.serviceEncryptionParamProvider.assembleServiceEncryptionParamsForCurrentGroupKey(currentKey, aeadCipherVersion)
	}
}
