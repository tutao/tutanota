import { ShareFacade } from "../facades/lazy/ShareFacade.js"
import { GroupManagementFacade } from "../facades/lazy/GroupManagementFacade.js"
import { RecipientsNotFoundError } from "../../network/error/RecipientsNotFoundError.js"
import { EntityClient } from "../../network/EntityClient.js"
import { getUserGroupMemberships } from "../../network/GroupUtils.js"
import { CryptoProtocolVersion, EnvProvider, GroupKeyRotationType, RolloutType, SessionType, TutanotaError } from "@tutao/app-env"
import {
	assertNotNull,
	downcast,
	getFirstOrThrow,
	groupBy,
	isEmpty,
	isNotEmpty,
	isNotNull,
	KeyVersion,
	lazyAsync,
	Nullable,
	promiseMap,
	Versioned,
} from "@tutao/utils"
import {
	Aes256Key,
	AesKey,
	AesKeyLength,
	assert256BitKey,
	createAuthVerifier,
	cryptoUtils,
	CryptoWrapper,
	EncryptedPqKeyPairs,
	HkdfKeyDerivationDomains,
	isVersionedPqPublicKey,
	keyToUint8Array,
	PQKeyPairs,
	PQPublicKeys,
	PublicKey,
	PublicKeyIdentifierType,
	uint8ArrayToKey,
	VersionedAes256Key,
	VersionedEncryptedKey,
	VersionedKey,
	X25519KeyPair,
} from "@tutao/crypto"
import { isEncryptedPqKeyPairs, KeyLoaderFacade, toEncryptedKeyPairs } from "./KeyLoaderFacade.js"
import { PQFacade } from "./PQFacade.js"
import { IServiceExecutor } from "../../network/ServiceRequest.js"
import { CryptoFacade } from "./CryptoFacade.js"
import { UserFacade } from "../facades/UserFacade.js"
import { LockedError, NotAuthenticatedError } from "@tutao/rest-client/error"
import { AsymmetricCryptoFacade } from "./AsymmetricCryptoFacade.js"
import PublicEncryptionKeyProvider from "./PublicEncryptionKeyProvider.js"
import { PublicKeySignatureFacade } from "./PublicKeySignatureFacade"
import { AdminKeyLoaderFacade } from "./AdminKeyLoaderFacade"
import { KeyVerificationMismatchError } from "../../network/error/KeyVerificationMismatchError"
import { RolloutAction } from "../facades/RolloutFacade"
import { RecoverCodeFacade } from "../facades/lazy/RecoverCodeFacade.js"
import { brandKeyMac, KeyAuthenticationFacade, SystemMapKind } from "../../network/KeyAuthenticationFacade.js"
import {
	AdminGroupKeyDistributionElement,
	AdminGroupKeyRotationPostIn,
	AdminGroupKeyRotationService_GET,
	AdminGroupKeyRotationService_POST,
	AdminGroupKeyRotationService_PUT,
	createAdminGroupKeyDistributionElement,
	createAdminGroupKeyRotationPostIn,
	createAdminGroupKeyRotationPutIn,
	createGroupKeyRotationData,
	createGroupKeyRotationPostIn,
	createGroupKeyUpdateData,
	createGroupMembershipKeyData,
	createGroupMembershipUpdateData,
	createKeyMac,
	createKeyPair,
	createMembershipPutIn,
	createPubEncKeyData,
	createRecoverCodeData,
	createUserGroupKeyRotationData,
	createUserGroupKeyRotationPostIn,
	CustomerTypeRef,
	Group,
	GroupInfoTypeRef,
	GroupKeyRotationData,
	GroupKeyRotationService_POST,
	GroupKeyUpdate,
	GroupKeyUpdateData,
	GroupKeyUpdateTypeRef,
	GroupMember,
	GroupMembershipKeyData,
	GroupMembershipUpdateData,
	GroupMemberTypeRef,
	GroupTypeRef,
	KeyMac,
	KeyPair,
	KeyRotation,
	KeyRotationTypeRef,
	MembershipService_PUT,
	PubDistributionKey,
	PubEncKeyData,
	PublicKeySignature,
	RecoverCodeData,
	SentGroupInvitationTypeRef,
	User,
	UserGroupKeyRotationService_POST,
	UserGroupRootTypeRef,
	UserTypeRef,
} from "@tutao/entities/sys"
import { AccountType, GroupType } from "../../../entities/sys/Utils"
import {
	assertEnumValue,
	elementIdPart,
	elementIdToId,
	getElementId,
	idToElementId,
	isSameId,
	isSameSingleId,
	listIdPart,
	NULL_ENTITY,
	NullEntity,
} from "@tutao/meta"
import { asPublicKeyIdentifier } from "./Constants"
import { GroupInvitationPostData } from "@tutao/entities/tutanota"
import { InstanceKeyFacade } from "./InstanceKeyFacade"
import { CacheManager } from "./persistence/CacheManager"
import { isNull } from "@tutao/lang-api"

EnvProvider.assertWorkerOrNode()

export enum MultiAdminGroupKeyAdminActionPath {
	WAIT_FOR_OTHER_ADMINS,
	CREATE_DISTRIBUTION_KEYS,
	PERFORM_KEY_ROTATION,
	IMPOSSIBLE_STATE,
}

/**
 * Type to keep a pending key rotation and the password key in memory as long as the key rotation has not been processed.
 */
export type PendingKeyRotation = {
	//If we rotate the admin group we always want to rotate the user group for the admin user.
	// Therefore, we do not need to save two different key rotations for this case.
	adminOrUserGroupKeyRotation: Nullable<KeyRotation>
	teamOrCustomerGroupKeyRotations: Array<KeyRotation>
	userAreaGroupsKeyRotations: Array<KeyRotation>
}

type PreparedUserAreaGroupKeyRotation = {
	groupKeyRotationData: GroupKeyRotationData
	preparedReInvitations: GroupInvitationPostData[]
}

type GeneratedGroupKeys = {
	symGroupKey: VersionedAes256Key
	encryptedKeyPair: Nullable<EncryptedPqKeyPairs>
}

type EncryptedGroupKeys = {
	newGroupKeyEncCurrentGroupKey: VersionedEncryptedKey
	keyPair: Nullable<EncryptedPqKeyPairs>
	adminGroupKeyEncNewGroupKey: Nullable<VersionedEncryptedKey>
}

type EncryptedUserGroupKeys = {
	newUserGroupKeyEncCurrentGroupKey: VersionedEncryptedKey
	passphraseKeyEncNewUserGroupKey: VersionedEncryptedKey
	keyPair: KeyPair
	recoverCodeData: Nullable<RecoverCodeData>
	newAdminGroupKeyEncNewUserGroupKey: VersionedEncryptedKey
	distributionKeyEncNewUserGroupKey: Uint8Array<ArrayBuffer>
	authVerifier: Uint8Array<ArrayBuffer>
}

type EncryptedAndPlaintextPqKeyPairs = {
	plaintextKeyPair: PQKeyPairs
	encryptedKeyPair: EncryptedPqKeyPairs
}

/**
 * Facade to handle key rotation requests. Maintains and processes @PendingKeyRotation
 */
export class KeyRotationFacade {
	/**
	 * Keeps track of which User and Team groups have performed Key Rotation (only for the current session).
	 * Other group types may be included, but it is not guaranteed.
	 * @private
	 */
	private groupIdsThatPerformedKeyRotations: Set<Id>

	constructor(
		private readonly entityClient: EntityClient,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly pqFacade: PQFacade,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly recoverCodeFacade: lazyAsync<RecoverCodeFacade>,
		private readonly userFacade: UserFacade,
		private readonly cryptoFacade: CryptoFacade,
		private readonly shareFacade: lazyAsync<ShareFacade>,
		private readonly groupManagementFacade: lazyAsync<GroupManagementFacade>,
		private readonly asymmetricCryptoFacade: AsymmetricCryptoFacade,
		private readonly keyAuthenticationFacade: KeyAuthenticationFacade,
		private readonly publicEncryptionKeyProvider: PublicEncryptionKeyProvider,
		private readonly publicKeySignatureFacade: PublicKeySignatureFacade,
		private readonly adminKeyLoaderFacade: AdminKeyLoaderFacade,
		private readonly instanceKeyFacade: InstanceKeyFacade,
		private readonly cacheManager: lazyAsync<CacheManager>,
	) {
		this.groupIdsThatPerformedKeyRotations = new Set<Id>()
	}

	/**
	 * Processes pending key rotations and performs follow-up tasks such as updating memberships for groups rotated by another user.
	 * @param user
	 * @param pwKey
	 */
	async loadAndProcessPendingKeyRotations(user: User, pwKey: Nullable<Aes256Key>): Promise<void> {
		try {
			const pendingKeyRotations = await this.loadPendingKeyRotations(user)
			await this.processPendingKeyRotation(pendingKeyRotations, user, pwKey)
		} catch (e) {
			if (e instanceof LockedError || e instanceof NotAuthenticatedError) {
				// we catch here so that we also catch errors in the `finally` block
				// NotAuthenticated error might happen when signing up (temporary session) and logging out too quickly again
				console.log("error when processing key rotation or group key update", e)
			} else {
				throw e
			}
		}
	}

	/**
	 * Queries the server for pending key rotations for a given user and saves them and optionally the given password key (in case an admin or user group needs to be rotated).
	 *
	 * Note that this function currently makes 2 server requests to load the key rotation list and check if a key rotation is needed.
	 * This routine should be optimized in the future by saving a flag on the user to determine whether a key rotation is required or not.
	 * @VisibleForTesting
	 */
	async loadPendingKeyRotations(user: User): Promise<PendingKeyRotation> {
		const userGroupRoot = await this.entityClient.load(UserGroupRootTypeRef, idToElementId(user.userGroup.group))
		const pendingKeyRotations = await this.entityClient.loadAll(KeyRotationTypeRef, userGroupRoot.keyRotations.list)
		const keyRotationsByType = groupBy(pendingKeyRotations, (keyRotation) => keyRotation.groupKeyRotationType)
		let adminOrUserGroupKeyRotationArray: Array<KeyRotation> = [
			keyRotationsByType.get(GroupKeyRotationType.AdminGroupKeyRotationSingleUserAccount),
			keyRotationsByType.get(GroupKeyRotationType.AdminGroupKeyRotationMultipleUserAccount),
			keyRotationsByType.get(GroupKeyRotationType.AdminGroupKeyRotationMultipleAdminAccount),
			keyRotationsByType.get(GroupKeyRotationType.User),
		]
			.flat()
			.filter(isNotNull)
		const customerGroupKeyRotationArray = keyRotationsByType.get(GroupKeyRotationType.Customer) ?? []
		const adminOrUserGroupKeyRotation = adminOrUserGroupKeyRotationArray.at(0) ?? null
		return {
			adminOrUserGroupKeyRotation,
			teamOrCustomerGroupKeyRotations: customerGroupKeyRotationArray.concat(keyRotationsByType.get(GroupKeyRotationType.Team) ?? []),
			userAreaGroupsKeyRotations: keyRotationsByType.get(GroupKeyRotationType.UserArea) ?? [],
		}
	}

	/**
	 * Processes the internal list of @PendingKeyRotation. Key rotations and (if existent) password keys are deleted after processing.
	 * @VisibleForTesting
	 */
	async processPendingKeyRotation(pendingKeyRotations: PendingKeyRotation, user: User, pwKey: Nullable<Aes256Key>): Promise<void> {
		// first admin, then user and then user area
		const adminOrUserGroupKeyRotationWasExecuted = isNotNull(pendingKeyRotations.adminOrUserGroupKeyRotation)
		if (isNotNull(pendingKeyRotations.adminOrUserGroupKeyRotation) && isNotNull(pwKey)) {
			const groupKeyRotationType = assertEnumValue(GroupKeyRotationType, pendingKeyRotations.adminOrUserGroupKeyRotation.groupKeyRotationType)
			switch (groupKeyRotationType) {
				case GroupKeyRotationType.AdminGroupKeyRotationMultipleAdminAccount:
					await this.rotateMultipleAdminsGroupKeys(user, pwKey, pendingKeyRotations.adminOrUserGroupKeyRotation)
					break
				case GroupKeyRotationType.AdminGroupKeyRotationSingleUserAccount:
				case GroupKeyRotationType.AdminGroupKeyRotationMultipleUserAccount:
					await this.rotateSingleAdminGroupKeys(user, pwKey, pendingKeyRotations.adminOrUserGroupKeyRotation)
					break
				case GroupKeyRotationType.User:
					await this.rotateUserGroupKey(user, pwKey, pendingKeyRotations.adminOrUserGroupKeyRotation)
					break
			}
			pendingKeyRotations.adminOrUserGroupKeyRotation = null
		}

		//user area, team and customer key rotations are send in a single request, so that they can be processed in parallel
		const serviceData = createGroupKeyRotationPostIn({ groupKeyUpdates: [] })
		let customerGroupKeyRotationWasExecuted = false
		if (!isEmpty(pendingKeyRotations.teamOrCustomerGroupKeyRotations)) {
			const groupKeyRotationData = await this.rotateCustomerOrTeamGroupKeys(user, pendingKeyRotations)
			if (isNotNull(groupKeyRotationData)) {
				serviceData.groupKeyUpdates = groupKeyRotationData
				customerGroupKeyRotationWasExecuted = pendingKeyRotations.teamOrCustomerGroupKeyRotations.some(
					(r) => r.groupKeyRotationType === GroupKeyRotationType.Customer,
				)
			}
			pendingKeyRotations.teamOrCustomerGroupKeyRotations = []
		}

		let invitationData: GroupInvitationPostData[] = []
		let internalMailGroupWasRotated = false
		if (!isEmpty(pendingKeyRotations.userAreaGroupsKeyRotations)) {
			const { groupKeyRotationData, preparedReInvites } = await this.rotateUserAreaGroupKeys(user, pendingKeyRotations)
			invitationData = preparedReInvites
			if (isNotNull(groupKeyRotationData)) {
				const internalMailGroupId = this.userFacade.getGroupId(GroupType.Mail)
				internalMailGroupWasRotated = pendingKeyRotations.userAreaGroupsKeyRotations.some((keyRotation) =>
					isSameSingleId(keyRotation._id[1], internalMailGroupId),
				)
				serviceData.groupKeyUpdates = serviceData.groupKeyUpdates.concat(groupKeyRotationData)
			}
			pendingKeyRotations.userAreaGroupsKeyRotations = []
		}
		if (serviceData.groupKeyUpdates.length <= 0) {
			return
		}
		await this.serviceExecutor.execute(GroupKeyRotationService_POST, serviceData, null)
		if (!adminOrUserGroupKeyRotationWasExecuted) {
			// only update the user in case the user group was not rotated as the user group key will be updated later via entity update see type UserGroupKeyDistribution
			await (await this.cacheManager()).reloadUser()
		}
		if (customerGroupKeyRotationWasExecuted) {
			// we reload the customer group as we will otherwise end up in an inconsistent state when sharing instance keys due to a race condition
			const customerGroupId = this.userFacade.getGroupId(GroupType.Customer)
			await (await this.cacheManager()).reloadGroup(customerGroupId)
			await this.instanceKeyFacade.executeInstanceKeySharing(GroupKeyRotationType.InstanceKeySharingAfterCustomerGroupRotation)
		}
		if (internalMailGroupWasRotated) {
			// we reload the internal mail group as we will otherwise end up in an inconsistent state when sharing instance keys due to a race condition
			const internalMailGroupId = this.userFacade.getGroupId(GroupType.Mail)
			await (await this.cacheManager()).reloadGroup(internalMailGroupId)
			await this.instanceKeyFacade.executeInstanceKeySharing(GroupKeyRotationType.InstanceKeySharingAfterInternalMailGroupRotation)
		}

		for (const groupKeyUpdate of serviceData.groupKeyUpdates) {
			this.groupIdsThatPerformedKeyRotations.add(groupKeyUpdate.group)
		}

		if (!isEmpty(invitationData)) {
			const shareFacade = await this.shareFacade()
			await promiseMap(invitationData, (preparedInvite) => shareFacade.sendGroupInvitationRequest(preparedInvite))
		}
	}

	/**
	 * @VisibleForTesting
	 */
	async rotateSingleAdminGroupKeys(user: User, passphraseKey: Aes256Key, keyRotation: KeyRotation): Promise<void> {
		if (hasNonQuantumSafeKeys(passphraseKey)) {
			console.log("Not allowed to rotate admin group keys with a bcrypt password key")
			return
		}
		const currentUserGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		const adminGroupMembership = getFirstOrThrow(getUserGroupMemberships(user, GroupType.Admin))
		const currentAdminGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupMembership.group)
		const adminKeyRotationData = await this.prepareKeyRotationForSingleAdmin(keyRotation, user, currentUserGroupKey, currentAdminGroupKey, passphraseKey)

		await this.serviceExecutor.execute(AdminGroupKeyRotationService_POST, adminKeyRotationData.keyRotationData, null)
		this.userFacade.setNewUserGroupKey(adminKeyRotationData.newUserGroupKeys.symGroupKey)
		this.groupIdsThatPerformedKeyRotations.add(user.userGroup.group)
	}

	//We assume that the logged-in user is an admin user and that the key encrypting the group key are already pq secure
	private async rotateUserAreaGroupKeys(user: User, pendingKeyRotations: PendingKeyRotation): Promise<GroupKeyRotationDataAndReInvites> {
		// * the encrypting keys are 128-bit keys. (user group key)
		const currentUserGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		if (hasNonQuantumSafeKeys(currentUserGroupKey.object)) {
			// user or admin group key rotation should be scheduled first on the server, so this should not happen
			console.log("Keys cannot be rotated as the encrypting keys are not pq secure")
			return { groupKeyRotationData: [], preparedReInvites: [] }
		}

		const groupKeyUpdates = new Array<GroupKeyRotationData>()
		let preparedReInvites: GroupInvitationPostData[] = []
		for (const keyRotation of pendingKeyRotations.userAreaGroupsKeyRotations) {
			const { groupKeyRotationData, preparedReInvitations } = await this.prepareKeyRotationForAreaGroup(keyRotation, currentUserGroupKey, user)
			groupKeyUpdates.push(groupKeyRotationData)
			preparedReInvites = preparedReInvites.concat(preparedReInvitations)
		}

		return { groupKeyRotationData: groupKeyUpdates, preparedReInvites }
	}

	//We assume that the logged-in user is an admin user and that the key encrypting the group key are already pq secure
	private async rotateCustomerOrTeamGroupKeys(user: User, pendingKeyRotations: PendingKeyRotation): Promise<Nullable<Array<GroupKeyRotationData>>> {
		//group key rotation is skipped if
		// * user is not an admin user
		const adminGroupMembership = user.memberships.find((m) => m.groupType === GroupType.Admin)
		if (isNull(adminGroupMembership)) {
			console.log("Only admin user can rotate the group")
			return null
		}

		// * the encrypting keys are 128-bit keys. (user group key, admin group key)
		const currentUserGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		const currentAdminGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupMembership.group)
		if (hasNonQuantumSafeKeys(currentUserGroupKey.object, currentAdminGroupKey.object)) {
			// admin group key rotation should be scheduled first on the server, so this should not happen
			console.log("Keys cannot be rotated as the encrypting keys are not pq secure")
			return null
		}

		const groupKeyUpdates = new Array<GroupKeyRotationData>()
		for (const keyRotation of pendingKeyRotations.teamOrCustomerGroupKeyRotations) {
			const groupKeyRotationData = await this.prepareKeyRotationForCustomerOrTeamGroup(keyRotation, currentUserGroupKey, currentAdminGroupKey, user)
			groupKeyUpdates.push(groupKeyRotationData)
		}
		return groupKeyUpdates
	}

	private async prepareKeyRotationForSingleAdmin(
		keyRotation: KeyRotation,
		user: User,
		currentUserGroupKey: VersionedKey,
		currentAdminGroupKey: VersionedKey,
		passphraseKey: Aes256Key,
	): Promise<AdminKeyRotationData> {
		const adminGroupId = this.getTargetGroupId(keyRotation)
		const userGroupMembership = user.userGroup
		const userGroupId = userGroupMembership.group
		console.log(`KeyRotationFacade: rotate key for group: ${adminGroupId}, groupKeyRotationType: ${keyRotation.groupKeyRotationType}`)

		const adminGroup = await this.entityClient.load(GroupTypeRef, idToElementId(adminGroupId))
		const userGroup = await this.entityClient.load(GroupTypeRef, idToElementId(userGroupId))

		const newAdminGroupKeys = await this.generateGroupKeys(adminGroup)
		const adminKeyPair = assertNotNull(newAdminGroupKeys.encryptedKeyPair)
		const adminPubKey = this.publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(adminKeyPair, newAdminGroupKeys.symGroupKey.version)
		const adminPubKeyMacList = await this.generatePubKeyTagsForNonAdminUsers(
			adminPubKey.object,
			newAdminGroupKeys.symGroupKey.version,
			adminGroupId,
			assertNotNull(user.customer),
			userGroupId,
		)

		const newUserGroupKeys = await this.generateGroupKeys(userGroup)
		const encryptedAdminKeys = await this.encryptGroupKeys(adminGroup, currentAdminGroupKey, newAdminGroupKeys, newAdminGroupKeys.symGroupKey)
		const encryptedUserKeys = await this.encryptUserGroupKey(userGroup, currentUserGroupKey, newUserGroupKeys, passphraseKey, newAdminGroupKeys, user)
		const membershipEncNewGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(newUserGroupKeys.symGroupKey, newAdminGroupKeys.symGroupKey.object)

		const adminGroupKeyData = createGroupKeyRotationData({
			adminGroupEncGroupKey: assertNotNull(encryptedAdminKeys.adminGroupKeyEncNewGroupKey).key,
			adminGroupKeyVersion: String(assertNotNull(encryptedAdminKeys.adminGroupKeyEncNewGroupKey).encryptingKeyVersion),
			groupEncPreviousGroupKey: encryptedAdminKeys.newGroupKeyEncCurrentGroupKey.key,
			groupKeyVersion: String(newAdminGroupKeys.symGroupKey.version),
			group: elementIdToId(adminGroup._id),
			keyPair: makeKeyPair(encryptedAdminKeys.keyPair),
			groupKeyUpdatesForMembers: [], // we only rotated for admin groups with only one member,
			groupMembershipUpdateData: [
				createGroupMembershipUpdateData({
					userId: elementIdToId(user._id),
					userEncGroupKey: membershipEncNewGroupKey.key,
					userKeyVersion: String(membershipEncNewGroupKey.encryptingKeyVersion),
				}),
			],
		})

		const userGroupKeyData = createUserGroupKeyRotationData({
			recoverCodeData: encryptedUserKeys.recoverCodeData,
			distributionKeyEncUserGroupKey: encryptedUserKeys.distributionKeyEncNewUserGroupKey,
			authVerifier: encryptedUserKeys.authVerifier,
			group: elementIdToId(userGroup._id),
			userGroupEncPreviousGroupKey: encryptedUserKeys.newUserGroupKeyEncCurrentGroupKey.key,
			userGroupKeyVersion: String(newUserGroupKeys.symGroupKey.version),
			keyPair: encryptedUserKeys.keyPair,
			adminGroupEncUserGroupKey: encryptedUserKeys.newAdminGroupKeyEncNewUserGroupKey.key,
			adminGroupKeyVersion: String(encryptedUserKeys.newAdminGroupKeyEncNewUserGroupKey.encryptingKeyVersion),
			passphraseEncUserGroupKey: encryptedUserKeys.passphraseKeyEncNewUserGroupKey.key,
			pubAdminGroupEncUserGroupKey: null,
			userGroupEncAdminGroupKey: null,
		})

		return {
			keyRotationData: createAdminGroupKeyRotationPostIn({
				adminGroupKeyData,
				userGroupKeyData,
				adminPubKeyMacList,
				distribution: [],
			}),
			newAdminGroupKeys,
			newUserGroupKeys,
		}
	}

	private async generatePubKeyTagsForNonAdminUsers(
		newAdminPubKey: PQPublicKeys,
		newAdminGroupKeyVersion: KeyVersion,
		adminGroupId: Id,
		customerId: Id,
		groupToExclude: Id,
	): Promise<Array<KeyMac>> {
		const keyTags: KeyMac[] = []

		const customer = await this.entityClient.load(CustomerTypeRef, idToElementId(customerId))
		const userGroupInfos = await this.entityClient.loadAll(GroupInfoTypeRef, customer.userGroups)

		for (const userGroupInfo of userGroupInfos) {
			if (isSameSingleId(userGroupInfo.group, groupToExclude)) continue

			const currentUserGroupKey = await this.adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(userGroupInfo.group)
			const tag = this.keyAuthenticationFacade.computeTag({
				tagType: SystemMapKind.NEW_ADMIN_PUB_KEY_TAG,
				sourceOfTrust: { receivingUserGroupKey: currentUserGroupKey.object },
				untrustedKey: { newAdminPubKey },
				bindingData: {
					userGroupId: userGroupInfo.group,
					adminGroupId,
					currentReceivingUserGroupKeyVersion: currentUserGroupKey.version,
					newAdminGroupKeyVersion,
				},
			})

			const publicKeyTag = createKeyMac({
				taggingGroup: userGroupInfo.group,
				tag,
				taggedKeyVersion: String(newAdminGroupKeyVersion),
				taggingKeyVersion: String(currentUserGroupKey.version),
			})
			keyTags.push(publicKeyTag)
		}

		return keyTags
	}

	private deriveAdminGroupDistributionKeyPairEncryptionKey(
		adminGroupId: Id,
		userGroupId: Id,
		currentAdminGroupKeyVersion: KeyVersion,
		currentUserGroupKeyVersion: number,
		pwKey: Aes256Key,
	): Aes256Key {
		return this.cryptoWrapper.deriveKeyWithHkdf({
			salt: `adminGroup: ${adminGroupId}, userGroup: ${userGroupId}, currentUserGroupKeyVersion: ${currentUserGroupKeyVersion}, currentAdminGroupKeyVersion: ${currentAdminGroupKeyVersion}`,
			key: pwKey,
			context: HkdfKeyDerivationDomains.AdminGroupDistributionKeyPairEncryptionKey,
		})
	}

	private async prepareKeyRotationForAreaGroup(
		keyRotation: KeyRotation,
		currentUserGroupKey: VersionedKey,
		user: User,
	): Promise<PreparedUserAreaGroupKeyRotation> {
		const targetGroupId = this.getTargetGroupId(keyRotation)
		console.log(`KeyRotationFacade: rotate key for group: ${targetGroupId}, groupKeyRotationType: ${keyRotation.groupKeyRotationType}`)
		const targetGroup = await this.entityClient.load(GroupTypeRef, idToElementId(targetGroupId))
		const currentGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(targetGroupId)

		const newGroupKeys = await this.generateGroupKeys(targetGroup)
		const groupEncPreviousGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(newGroupKeys.symGroupKey, currentGroupKey.object)
		const membershipSymEncNewGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(currentUserGroupKey, newGroupKeys.symGroupKey.object)
		const preparedReInvitations = await this.handlePendingInvitations(targetGroup, newGroupKeys.symGroupKey)

		const groupKeyUpdatesForMembers = await this.createGroupKeyUpdatesForMembers(targetGroup, newGroupKeys.symGroupKey)

		const groupKeyRotationData = createGroupKeyRotationData({
			adminGroupEncGroupKey: null, // for user area groups we do not have an adminGroupEncGroupKey, so we set it always to null.
			adminGroupKeyVersion: null,
			group: targetGroupId,
			groupKeyVersion: String(newGroupKeys.symGroupKey.version),
			groupEncPreviousGroupKey: groupEncPreviousGroupKey.key,
			keyPair: makeKeyPair(newGroupKeys.encryptedKeyPair),
			groupKeyUpdatesForMembers,
			groupMembershipUpdateData: [
				createGroupMembershipUpdateData({
					userId: elementIdToId(user._id),
					userEncGroupKey: membershipSymEncNewGroupKey.key,
					userKeyVersion: String(currentUserGroupKey.version),
				}),
			],
		})
		return {
			groupKeyRotationData,
			preparedReInvitations,
		}
	}

	private async prepareKeyRotationForCustomerOrTeamGroup(
		keyRotation: KeyRotation,
		currentUserGroupKey: VersionedKey,
		currentAdminGroupKey: VersionedKey,
		user: User,
	): Promise<GroupKeyRotationData> {
		const targetGroupId = this.getTargetGroupId(keyRotation)
		console.log(`KeyRotationFacade: rotate key for group: ${targetGroupId}, groupKeyRotationType: ${keyRotation.groupKeyRotationType}`)
		const targetGroup = await this.entityClient.load(GroupTypeRef, idToElementId(targetGroupId))

		const members = await this.entityClient.loadAll(GroupMemberTypeRef, targetGroup.members)
		const ownMember = members.find((member) => isSameId(idToElementId(member.user), user._id)) ?? null
		const otherMembers = members.filter((member) => !isSameId(idToElementId(member.user), user._id))
		let currentGroupKey = await this.getCurrentGroupKey(targetGroup)
		const newGroupKeys = await this.generateGroupKeys(targetGroup)
		const encryptedGroupKeys = await this.encryptGroupKeys(targetGroup, currentGroupKey, newGroupKeys, currentAdminGroupKey)

		const groupMembershipUpdateData = new Array<GroupMembershipUpdateData>()

		//for team groups the admin user might not be a member of the group
		if (isNotNull(ownMember)) {
			const membershipSymEncNewGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(currentUserGroupKey, newGroupKeys.symGroupKey.object)
			groupMembershipUpdateData.push(
				createGroupMembershipUpdateData({
					userId: elementIdToId(user._id),
					userEncGroupKey: membershipSymEncNewGroupKey.key,
					userKeyVersion: String(currentUserGroupKey.version),
				}),
			)
		}
		for (const member of otherMembers) {
			const userEncNewGroupKey: VersionedEncryptedKey = await this.encryptGroupKeyForOtherUsers(member.user, newGroupKeys.symGroupKey)
			let groupMembershipUpdate = createGroupMembershipUpdateData({
				userId: member.user,
				userEncGroupKey: userEncNewGroupKey.key,
				userKeyVersion: String(userEncNewGroupKey.encryptingKeyVersion),
			})
			groupMembershipUpdateData.push(groupMembershipUpdate)
		}

		return createGroupKeyRotationData({
			adminGroupEncGroupKey: encryptedGroupKeys.adminGroupKeyEncNewGroupKey?.key ?? null,
			adminGroupKeyVersion: encryptedGroupKeys.adminGroupKeyEncNewGroupKey?.encryptingKeyVersion.toString() ?? null,
			group: targetGroupId,
			groupKeyVersion: String(newGroupKeys.symGroupKey.version),
			groupEncPreviousGroupKey: encryptedGroupKeys.newGroupKeyEncCurrentGroupKey.key,
			keyPair: makeKeyPair(encryptedGroupKeys.keyPair),
			groupKeyUpdatesForMembers: [],
			groupMembershipUpdateData: groupMembershipUpdateData,
		})
	}

	private async getCurrentGroupKey(targetGroup: Group): Promise<VersionedKey> {
		try {
			return await this.keyLoaderFacade.getCurrentSymGroupKey(elementIdToId(targetGroup._id))
		} catch (e) {
			//if we cannot get/decrypt the group key via membership we try via adminEncGroupKey
			const currentKey = await this.adminKeyLoaderFacade.getGroupKeyViaAdminEncGKey(
				elementIdToId(targetGroup._id),
				cryptoUtils.parseKeyVersion(targetGroup.groupKeyVersion),
			)
			return { object: currentKey, version: cryptoUtils.parseKeyVersion(targetGroup.groupKeyVersion) }
		}
	}

	private async encryptUserGroupKey(
		userGroup: Group,
		currentUserGroupKey: VersionedKey,
		newUserGroupKeys: GeneratedGroupKeys,
		passphraseKey: Aes256Key,
		newAdminGroupKeys: GeneratedGroupKeys,
		user: User,
	): Promise<EncryptedUserGroupKeys> {
		const { membershipSymEncNewGroupKey, distributionKeyEncNewUserGroupKey, authVerifier } = this.encryptUserGroupKeyForUser(
			passphraseKey,
			newUserGroupKeys,
			userGroup,
			currentUserGroupKey,
		)

		const encryptedUserKeys = await this.encryptGroupKeys(userGroup, currentUserGroupKey, newUserGroupKeys, newAdminGroupKeys.symGroupKey)
		const recoverCodeData = await this.reencryptRecoverCodeIfExists(user, passphraseKey, newUserGroupKeys)

		return {
			newUserGroupKeyEncCurrentGroupKey: encryptedUserKeys.newGroupKeyEncCurrentGroupKey,
			newAdminGroupKeyEncNewUserGroupKey: assertNotNull(encryptedUserKeys.adminGroupKeyEncNewGroupKey),
			keyPair: assertNotNull(makeKeyPair(encryptedUserKeys.keyPair)),
			passphraseKeyEncNewUserGroupKey: membershipSymEncNewGroupKey,
			recoverCodeData,
			distributionKeyEncNewUserGroupKey,
			authVerifier,
		}
	}

	private async reencryptRecoverCodeIfExists(user: User, passphraseKey: AesKey, newUserGroupKeys: GeneratedGroupKeys): Promise<Nullable<RecoverCodeData>> {
		let recoverCodeData: Nullable<RecoverCodeData> = null
		if (isNotNull(user.auth?.recoverCode)) {
			const recoverCodeFacade = await this.recoverCodeFacade()
			const recoverCode = await recoverCodeFacade.getRawRecoverCode(passphraseKey)
			const recoverData = recoverCodeFacade.encryptRecoveryCode(recoverCode, newUserGroupKeys.symGroupKey)
			recoverCodeData = createRecoverCodeData({
				recoveryCodeVerifier: recoverData.recoveryCodeVerifier,
				userEncRecoveryCode: recoverData.userEncRecoverCode,
				userKeyVersion: String(recoverData.userKeyVersion),
				recoveryCodeEncUserGroupKey: recoverData.recoverCodeEncUserGroupKey,
			})
		}
		return recoverCodeData
	}

	private encryptUserGroupKeyForUser(
		passphraseKey: AesKey,
		newUserGroupKeys: GeneratedGroupKeys,
		userGroup: Group,
		currentGroupKey: VersionedKey,
	): EncryptedUserGroupKey {
		const versionedPassphraseKey: VersionedKey = {
			object: passphraseKey,
			version: 0, // dummy
		}
		const membershipSymEncNewGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(versionedPassphraseKey, newUserGroupKeys.symGroupKey.object)
		const userDistKey = this.userFacade.deriveUserDistKey(elementIdToId(userGroup._id), newUserGroupKeys.symGroupKey.version, passphraseKey)
		const distributionKeyEncNewUserGroupKey = this.cryptoWrapper.encryptKey(userDistKey, newUserGroupKeys.symGroupKey.object)
		const authVerifier = createAuthVerifier(passphraseKey)
		const newGroupKeyEncCurrentGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(newUserGroupKeys.symGroupKey, currentGroupKey.object)
		return {
			membershipSymEncNewGroupKey,
			distributionKeyEncNewUserGroupKey,
			authVerifier,
			newGroupKeyEncCurrentGroupKey,
		}
	}

	private async handlePendingInvitations(targetGroup: Group, newTargetGroupKey: VersionedKey): Promise<Array<GroupInvitationPostData>> {
		const preparedReInvitations: Array<GroupInvitationPostData> = []
		const targetGroupInfo = await this.entityClient.load(GroupInfoTypeRef, targetGroup.groupInfo)
		const pendingInvitations = await this.entityClient.loadAll(SentGroupInvitationTypeRef, targetGroup.invitations)
		const sentInvitationsByCapability = groupBy(pendingInvitations, (invitation) => invitation.capability)
		const shareFacade = await this.shareFacade()
		for (const [capability, sentInvitations] of sentInvitationsByCapability) {
			const inviteeMailAddresses = sentInvitations.map((invite) => invite.inviteeMailAddress)
			const prepareGroupReInvites = async (mailAddresses: string[]): Promise<void> => {
				const preparedInvitation = await shareFacade.prepareGroupInvitation(newTargetGroupKey, targetGroupInfo, mailAddresses, downcast(capability))
				preparedReInvitations.push(preparedInvitation)
			}
			try {
				await prepareGroupReInvites(inviteeMailAddresses)
			} catch (e) {
				let reducedInviteeAddresses: string[]
				// we accept removing pending invitations that we cannot send again (e.g. because the user was deactivated)
				if (e instanceof RecipientsNotFoundError) {
					const keyNotResolvedRecipients = e.message.split("\n")
					reducedInviteeAddresses = inviteeMailAddresses.filter((address) => !keyNotResolvedRecipients.includes(address))
				} else if (e instanceof KeyVerificationMismatchError) {
					reducedInviteeAddresses = inviteeMailAddresses.filter((address) => !e.data.includes(address))
				} else {
					throw e
				}
				if (isNotEmpty(reducedInviteeAddresses)) {
					await prepareGroupReInvites(reducedInviteeAddresses)
				}
			}
		}
		return preparedReInvitations
	}

	private async createGroupKeyUpdatesForMembers(group: Group, newGroupKey: VersionedKey): Promise<Array<GroupKeyUpdateData>> {
		const members = await this.entityClient.loadAll(GroupMemberTypeRef, group.members)
		const userId = this.userFacade.getUser()?._id ?? null
		const otherMembers = members.filter((member) => !isSameId(idToElementId(member.user), userId))
		return await this.tryCreatingGroupKeyUpdatesForMembers(elementIdToId(group._id), otherMembers, newGroupKey)
	}

	private async tryCreatingGroupKeyUpdatesForMembers(groupId: Id, otherMembers: GroupMember[], newGroupKey: VersionedKey): Promise<GroupKeyUpdateData[]> {
		const groupKeyUpdates = new Array<GroupKeyUpdateData>()
		// try to reduce the amount of requests
		const groupedMembers = groupBy(otherMembers, (member) => listIdPart(member.userGroupInfo))
		const membersToRemove = new Array<GroupMember>()
		for (const [listId, members] of groupedMembers) {
			const userGroupInfos = await this.entityClient.loadMultiple(
				GroupInfoTypeRef,
				listId,
				members.map((member) => elementIdPart(member.userGroupInfo)),
			)
			for (const member of members) {
				const userGroupInfoForMember = userGroupInfos.find((ugi) => isSameId(ugi._id, member.userGroupInfo)) ?? null
				if (isNotNull(userGroupInfoForMember?.deleted ?? null)) {
					membersToRemove.push(member)
					continue
				}
				const memberMailAddress = assertNotNull(userGroupInfoForMember?.mailAddress) // user group info must always have a mail address
				const bucketKey = this.cryptoWrapper.aes256RandomKey()
				const sessionKey = this.cryptoWrapper.aes256RandomKey()
				// always pass an empty list because we don't want the encryption to be skipped in case other recipients weren't found
				// recipients that are not found will be null anyway, and added to membersToRemove
				const notFoundRecipients: Array<string> = []
				const keyVerificationMismatchRecipients: Array<string> = []

				const senderGroupId = this.userFacade.getUserGroupId()
				const recipientKeyData = await this.cryptoFacade.encryptBucketKeyForInternalRecipientMailAddress(
					senderGroupId,
					bucketKey,
					memberMailAddress,
					notFoundRecipients,
					keyVerificationMismatchRecipients,
				)
				if (isNotNull(recipientKeyData) && isNotNull(recipientKeyData.pubEncRecipientKeyData)) {
					const groupKeyUpdateData = createGroupKeyUpdateData({
						sessionKeyEncGroupKey: this.cryptoWrapper.encryptBytes(sessionKey, keyToUint8Array(newGroupKey.object)),
						sessionKeyEncGroupKeyVersion: String(newGroupKey.version),
						bucketKeyEncSessionKey: this.cryptoWrapper.encryptKey(bucketKey, sessionKey),
						pubEncBucketKeyData: recipientKeyData.pubEncRecipientKeyData,
					})
					groupKeyUpdates.push(groupKeyUpdateData)
				} else {
					membersToRemove.push(member)
				}
			}
		}
		const groupManagementFacade = await this.groupManagementFacade()
		if (membersToRemove.length !== 0) {
			for (const member of membersToRemove) {
				await groupManagementFacade.removeUserFromGroup(member.user, groupId)
			}
			const reducedMembers = otherMembers.filter((member) => !membersToRemove.includes(member))
			// retry without the removed members
			return this.tryCreatingGroupKeyUpdatesForMembers(groupId, reducedMembers, newGroupKey)
		} else {
			return groupKeyUpdates
		}
	}

	/**
	 * Get the ID of the group we want to rotate the keys for.
	 */
	private getTargetGroupId(keyRotation: KeyRotation): string {
		// The KeyRotation is a list element type whose list element ID part is the target group ID,
		// i.e., an indirect reference to Group.
		return elementIdPart(keyRotation._id)
	}

	private async encryptGroupKeys(
		group: Group,
		currentGroupKey: VersionedKey,
		newKeys: GeneratedGroupKeys,
		adminGroupKeys: VersionedKey,
	): Promise<EncryptedGroupKeys> {
		const newGroupKeyEncCurrentGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(newKeys.symGroupKey, currentGroupKey.object)
		const adminGroupKeyEncNewGroupKey = this.adminKeyLoaderFacade.hasAdminEncGKey(group)
			? this.cryptoWrapper.encryptKeyWithVersionedKey(adminGroupKeys, newKeys.symGroupKey.object)
			: null

		return {
			newGroupKeyEncCurrentGroupKey: newGroupKeyEncCurrentGroupKey,
			keyPair: newKeys.encryptedKeyPair,
			adminGroupKeyEncNewGroupKey: adminGroupKeyEncNewGroupKey,
		}
	}

	/*
    Gets the userGroupKey for the given userId via the adminEncGKey and symmetrically encrypts the given newGroupKey with it. Note that the logged-in user needs
     to be the admin of the same customer that the uer with userId belongs to.
     */
	private async encryptGroupKeyForOtherUsers(userId: Id, newGroupKey: VersionedKey): Promise<VersionedEncryptedKey> {
		const user = await this.entityClient.load(UserTypeRef, idToElementId(userId))
		const userGroupKey = await this.adminKeyLoaderFacade.getGroupKeyViaAdminEncGKey(
			user.userGroup.group,
			cryptoUtils.parseKeyVersion(user.userGroup.groupKeyVersion),
		)
		const encrypteNewGroupKey = this.cryptoWrapper.encryptKey(userGroupKey, newGroupKey.object)
		return {
			key: encrypteNewGroupKey,
			encryptingKeyVersion: cryptoUtils.parseKeyVersion(user.userGroup.groupKeyVersion),
		}
	}

	private async generateGroupKeys(group: Group): Promise<GeneratedGroupKeys> {
		const symGroupKeyBytes = this.cryptoWrapper.aes256RandomKey()
		const maybeKeyPair = await this.createNewKeyPairValue(group, symGroupKeyBytes)
		const identityKeyPair = group.identityKeyPair

		const newGroupKeyVersion = cryptoUtils.checkKeyVersionConstraints(cryptoUtils.parseKeyVersion(group.groupKeyVersion) + 1)
		if (isNotNull(identityKeyPair) && isNotNull(maybeKeyPair)) {
			const { encryptedKeyPair, plaintextKeyPair } = maybeKeyPair
			encryptedKeyPair.signature = await this.publicKeySignatureFacade.signPublicKey(
				{ object: plaintextKeyPair, version: newGroupKeyVersion },
				await this.keyLoaderFacade.decryptPrivateIdentityKey(group),
			)
		}
		return {
			symGroupKey: {
				object: symGroupKeyBytes,
				version: newGroupKeyVersion,
			},
			encryptedKeyPair: isNotNull(maybeKeyPair) ? maybeKeyPair.encryptedKeyPair : null,
		}
	}

	/**
	 * Not all groups have key pairs, but if they do we need to rotate them as well.
	 */
	private async createNewKeyPairValue(groupToRotate: Group, newSymmetricGroupKey: Aes256Key): Promise<Nullable<EncryptedAndPlaintextPqKeyPairs>> {
		if (isNotNull(groupToRotate.currentKeys)) {
			return this.generateAndEncryptPqKeyPairs(newSymmetricGroupKey)
		} else {
			return null
		}
	}

	private async generateAndEncryptPqKeyPairs(symmmetricEncryptionKey: Aes256Key): Promise<EncryptedAndPlaintextPqKeyPairs> {
		const newPqPairs = await this.pqFacade.generateKeyPairs()
		return {
			plaintextKeyPair: newPqPairs,
			encryptedKeyPair: new EncryptedPqKeyPairs(
				newPqPairs.x25519KeyPair.publicKey,
				this.cryptoWrapper.kyberPublicKeyToBytes(newPqPairs.kyberKeyPair.publicKey),
				this.cryptoWrapper.encryptX25519Key(symmmetricEncryptionKey, newPqPairs.x25519KeyPair.privateKey),
				this.cryptoWrapper.encryptKyberKey(symmmetricEncryptionKey, newPqPairs.kyberKeyPair.privateKey),
				null, //we create the signature later once we have the correct version
			),
		}
	}

	/**
	 *
	 * @param groupKeyUpdateIds MUST be in the same list
	 */
	async updateGroupMembershipsInOneList(groupKeyUpdateIds: IdTuple[]): Promise<void> {
		if (groupKeyUpdateIds.length < 1) return
		console.log("handling group key update for groups: ", groupKeyUpdateIds)
		const groupKeyUpdateInstances = await this.entityClient.loadMultiple(
			GroupKeyUpdateTypeRef,
			listIdPart(groupKeyUpdateIds[0]),
			groupKeyUpdateIds.map((id) => elementIdPart(id)),
		)
		return this.updateGroupMemberships(groupKeyUpdateInstances)
	}

	async updateGroupMemberships(groupKeyUpdateInstances: GroupKeyUpdate[]): Promise<void> {
		const groupKeyUpdates = groupKeyUpdateInstances.map((update) => this.prepareGroupMembershipUpdate(update))
		const membershipPutIn = createMembershipPutIn({
			groupKeyUpdates,
		})
		return this.serviceExecutor.execute(MembershipService_PUT, membershipPutIn, null).then((_: NullEntity) => {})
	}

	private prepareGroupMembershipUpdate(groupKeyUpdate: GroupKeyUpdate): GroupMembershipKeyData {
		const userGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		const symEncGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(userGroupKey, uint8ArrayToKey(groupKeyUpdate.groupKey))
		return createGroupMembershipKeyData({
			group: elementIdPart(groupKeyUpdate._id),
			symEncGKey: symEncGroupKey.key,
			groupKeyVersion: groupKeyUpdate.groupKeyVersion,
			symKeyVersion: String(userGroupKey.version),
		})
	}

	/**
	 * This function is responsible for upgrading the encryption keys of any user according to a GroupKeyRotation object
	 * Before rotating the keys the user will check that the admin hash created by the admin and encrypted with this user
	 * group key matches the hash generated by the user for this rotation.
	 *
	 * @param user
	 * @param pwKey
	 * @param userGroupKeyRotation
	 * @private
	 */
	private async rotateUserGroupKey(user: User, pwKey: Aes256Key, userGroupKeyRotation: KeyRotation): Promise<void> {
		const userGroupMembership = user.userGroup
		const userGroupId = userGroupMembership.group
		const currentUserGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		console.log(`KeyRotationFacade: rotate key for group: ${userGroupId}, groupKeyRotationType: ${userGroupKeyRotation.groupKeyRotationType}`)

		const userGroup: Group = await this.entityClient.load(GroupTypeRef, idToElementId(userGroupId))

		const adminGroupId = assertNotNull(userGroup.admin)

		const newUserGroupKeys = await this.generateGroupKeys(userGroup)

		const { membershipSymEncNewGroupKey, distributionKeyEncNewUserGroupKey, authVerifier, newGroupKeyEncCurrentGroupKey } = this.encryptUserGroupKeyForUser(
			pwKey,
			newUserGroupKeys,
			userGroup,
			currentUserGroupKey,
		)
		const recoverCodeData = await this.reencryptRecoverCodeIfExists(user, pwKey, newUserGroupKeys)

		let pubAdminGroupEncUserGroupKey: Nullable<PubEncKeyData> = null
		let adminGroupEncUserGroupKey: Nullable<Uint8Array<ArrayBuffer>> = null
		let userGroupEncAdminGroupKey: Nullable<Uint8Array<ArrayBuffer>> = null
		let adminGroupKeyVersion: NumberString
		//optionally decrypt new admin group key
		if (isNotNull(userGroupKeyRotation.distEncAdminGroupSymKey)) {
			const encryptedKeysForAdmin = await this.handleUserGroupKeyRotationAsAdmin(
				userGroupKeyRotation,
				adminGroupId,
				pwKey,
				userGroupId,
				currentUserGroupKey,
				newUserGroupKeys,
			)
			adminGroupEncUserGroupKey = encryptedKeysForAdmin.adminGroupEncUserGroupKey
			adminGroupKeyVersion = encryptedKeysForAdmin.adminGroupKeyVersion
			userGroupEncAdminGroupKey = encryptedKeysForAdmin.userGroupEncAdminGroupKey
		} else {
			const encryptedKeysForUser = await this.handleUserGroupKeyRotationAsUser(
				userGroupKeyRotation,
				currentUserGroupKey,
				userGroupId,
				adminGroupId,
				newUserGroupKeys,
			)
			pubAdminGroupEncUserGroupKey = encryptedKeysForUser.pubAdminGroupEncUserGroupKey
			adminGroupKeyVersion = String(encryptedKeysForUser.adminGroupKeyVersion)
		}

		const userGroupKeyData = createUserGroupKeyRotationData({
			userGroupKeyVersion: String(newUserGroupKeys.symGroupKey.version),
			userGroupEncPreviousGroupKey: newGroupKeyEncCurrentGroupKey.key,
			passphraseEncUserGroupKey: membershipSymEncNewGroupKey.key,
			group: userGroupId,
			distributionKeyEncUserGroupKey: distributionKeyEncNewUserGroupKey,
			keyPair: assertNotNull(makeKeyPair(newUserGroupKeys.encryptedKeyPair)),
			authVerifier,
			adminGroupKeyVersion,
			pubAdminGroupEncUserGroupKey,
			adminGroupEncUserGroupKey,
			recoverCodeData,
			userGroupEncAdminGroupKey,
		})

		await this.serviceExecutor.execute(
			UserGroupKeyRotationService_POST,
			createUserGroupKeyRotationPostIn({
				userGroupKeyData,
			}),
			null,
		)
		this.userFacade.setNewUserGroupKey(newUserGroupKeys.symGroupKey)
		this.groupIdsThatPerformedKeyRotations.add(userGroupId)
	}

	private async handleUserGroupKeyRotationAsUser(
		userGroupKeyRotation: KeyRotation,
		currentUserGroupKey: VersionedKey,
		userGroupId: Id,
		adminGroupId: Id,
		newUserGroupKeys: GeneratedGroupKeys,
	): Promise<EncryptedKeysForUser> {
		if (isNull(userGroupKeyRotation.adminPubKeyMac)) {
			throw new Error("The hash encrypted by admin is not present in the user group key rotation !")
		}

		const { taggedKeyVersion, tag, taggingKeyVersion } = brandKeyMac(userGroupKeyRotation.adminPubKeyMac)
		if (cryptoUtils.parseKeyVersion(taggingKeyVersion) !== currentUserGroupKey.version) {
			throw new Error(
				`the encrypting key version in the userEncAdminPubKeyHash does not match hash: ${taggingKeyVersion} current user group key:${currentUserGroupKey.version}`,
			)
		}

		// get admin group public keys
		const currentAdminPubKeys = await this.publicEncryptionKeyProvider.loadCurrentPublicEncryptionKey({
			identifier: adminGroupId,
			identifierType: PublicKeyIdentifierType.GROUP_ID,
		})
		const adminGroupKeyVersion = cryptoUtils.parseKeyVersion(taggedKeyVersion)
		if (currentAdminPubKeys.publicEncryptionKey.version !== adminGroupKeyVersion) {
			throw new Error("the public key service did not return the tagged key version to verify the admin public key")
		}

		if (!isVersionedPqPublicKey(currentAdminPubKeys.publicEncryptionKey)) {
			throw new Error("the public key is not a pq public key")
		}

		this.keyAuthenticationFacade.verifyTag(
			{
				tagType: SystemMapKind.NEW_ADMIN_PUB_KEY_TAG,
				sourceOfTrust: { receivingUserGroupKey: currentUserGroupKey.object },
				untrustedKey: { newAdminPubKey: currentAdminPubKeys.publicEncryptionKey.object },
				bindingData: {
					userGroupId,
					adminGroupId,
					newAdminGroupKeyVersion: adminGroupKeyVersion,
					currentReceivingUserGroupKeyVersion: currentUserGroupKey.version,
				},
			},
			tag,
		)

		const pubAdminGroupEncUserGroupKey = await this.encryptUserGroupKeyForAdminAsymmetrically(
			userGroupId,
			newUserGroupKeys,
			currentAdminPubKeys.publicEncryptionKey,
			adminGroupId,
			currentUserGroupKey,
		)
		return { pubAdminGroupEncUserGroupKey, adminGroupKeyVersion: currentAdminPubKeys.publicEncryptionKey.version }
	}

	private async handleUserGroupKeyRotationAsAdmin(
		userGroupKeyRotation: KeyRotation,
		adminGroupId: Id,
		pwKey: Aes256Key,
		userGroupId: Id,
		currentUserGroupKey: VersionedKey,
		newUserGroupKeys: GeneratedGroupKeys,
	): Promise<EncryptedKeysForAdmin> {
		const distEncAdminGroupSymKey = assertNotNull(userGroupKeyRotation.distEncAdminGroupSymKey, "missing new admin group key")
		const pubAdminEncGKeyAuthHash = brandKeyMac(assertNotNull(distEncAdminGroupSymKey.symKeyMac, "missing new admin group key encrypted hash"))
		if (isNull(userGroupKeyRotation.adminDistKeyPair) || !isEncryptedPqKeyPairs(userGroupKeyRotation.adminDistKeyPair)) {
			throw new Error("missing some required parameters for a user group key rotation as admin")
		}
		//derive adminDistKeyPairDistributionKey
		const currentAdminGroupKeyFromMembership = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupId) // get admin group key from the membership (not yet rotated)
		const adminGroupKeyDistributionKeyPairKey = this.deriveAdminGroupDistributionKeyPairEncryptionKey(
			adminGroupId,
			userGroupId,
			currentAdminGroupKeyFromMembership.version,
			currentUserGroupKey.version,
			pwKey,
		)

		// decrypt his private distribution key
		const adminGroupDistKeyPair = this.cryptoWrapper.decryptKeyPair(
			adminGroupKeyDistributionKeyPairKey,
			toEncryptedKeyPairs(userGroupKeyRotation.adminDistKeyPair),
		)
		//decrypt new symmetric admin group key
		const senderIdentifier = {
			identifier: assertNotNull(distEncAdminGroupSymKey.senderIdentifier),
			identifierType: asPublicKeyIdentifier(assertNotNull(distEncAdminGroupSymKey.senderIdentifierType)),
		}
		const decapsulatedNewAdminGroupKey = await this.asymmetricCryptoFacade.decryptSymKeyWithKeyPairAndAuthenticate(
			adminGroupDistKeyPair,
			distEncAdminGroupSymKey,
			senderIdentifier,
		)
		const versionedNewAdminGroupKey: VersionedAes256Key = {
			object: decapsulatedNewAdminGroupKey.decryptedAesKey,
			version: cryptoUtils.parseKeyVersion(pubAdminEncGKeyAuthHash.taggedKeyVersion),
		}

		this.keyAuthenticationFacade.verifyTag(
			{
				tagType: SystemMapKind.ADMIN_SYM_KEY_TAG,
				sourceOfTrust: { currentReceivingUserGroupKey: currentUserGroupKey.object },
				untrustedKey: { newAdminGroupKey: versionedNewAdminGroupKey.object },
				bindingData: {
					currentReceivingUserGroupKeyVersion: currentUserGroupKey.version,
					adminGroupId,
					userGroupId,
					newAdminGroupKeyVersion: versionedNewAdminGroupKey.version,
				},
			},
			pubAdminEncGKeyAuthHash.tag,
		)

		const adminGroupEncUserGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(versionedNewAdminGroupKey, newUserGroupKeys.symGroupKey.object).key
		const userGroupEncAdminGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(newUserGroupKeys.symGroupKey, versionedNewAdminGroupKey.object).key
		const adminGroupKeyVersion = String(versionedNewAdminGroupKey.version)
		return { adminGroupEncUserGroupKey, userGroupEncAdminGroupKey, adminGroupKeyVersion }
	}

	private async encryptUserGroupKeyForAdminAsymmetrically(
		userGroupId: Id,
		newUserGroupKeys: GeneratedGroupKeys,
		adminPubKeys: Versioned<PublicKey>,
		adminGroupId: Id,
		currentUserGroupKey: VersionedKey,
	): Promise<PubEncKeyData> {
		// we want to authenticate with new sender key pair. so we just decrypt it again
		const pqKeyPair: PQKeyPairs = this.cryptoWrapper.decryptKeyPair(newUserGroupKeys.symGroupKey.object, assertNotNull(newUserGroupKeys.encryptedKeyPair))

		const pubEncSymKey = await this.asymmetricCryptoFacade.tutaCryptEncryptSymKey(newUserGroupKeys.symGroupKey.object, adminPubKeys, {
			version: newUserGroupKeys.symGroupKey.version,
			object: pqKeyPair.x25519KeyPair,
		})

		const tag = this.keyAuthenticationFacade.computeTag({
			tagType: SystemMapKind.USER_GROUP_KEY_TAG,
			untrustedKey: {
				newUserGroupKey: newUserGroupKeys.symGroupKey.object,
			},
			sourceOfTrust: {
				currentUserGroupKey: currentUserGroupKey.object,
			},
			bindingData: {
				userGroupId,
				adminGroupId,
				newAdminGroupKeyVersion: adminPubKeys.version,
				currentUserGroupKeyVersion: currentUserGroupKey.version,
				newUserGroupKeyVersion: newUserGroupKeys.symGroupKey.version,
			},
		})

		const symKeyMac = createKeyMac({
			taggingGroup: userGroupId,
			tag,
			taggedKeyVersion: String(newUserGroupKeys.symGroupKey.version),
			taggingKeyVersion: String(currentUserGroupKey.version),
		})

		return createPubEncKeyData({
			recipientIdentifier: adminGroupId,
			recipientIdentifierType: PublicKeyIdentifierType.GROUP_ID,
			pubEncSymKey: pubEncSymKey.pubEncSymKeyBytes,
			protocolVersion: pubEncSymKey.cryptoProtocolVersion,
			senderKeyVersion: isNotNull(pubEncSymKey.senderKeyVersion) ? pubEncSymKey.senderKeyVersion.toString() : null,
			recipientKeyVersion: pubEncSymKey.recipientKeyVersion.toString(),
			senderIdentifier: userGroupId,
			senderIdentifierType: PublicKeyIdentifierType.GROUP_ID,
			symKeyMac,
		})
	}

	private async createDistributionKeyPair(pwKey: Aes256Key, multiAdminKeyRotation: KeyRotation): Promise<void> {
		let adminGroupId = getElementId(multiAdminKeyRotation)
		const currentAdminGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)
		const currentUserGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		const userGroupId = this.userFacade.getUserGroupId()
		const userGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		const adminDistKeyPairDistributionKey = this.deriveAdminGroupDistributionKeyPairEncryptionKey(
			adminGroupId,
			userGroupId,
			currentAdminGroupKey.version,
			userGroupKey.version,
			pwKey,
		)
		const adminDistributionKeyPair = (await this.generateAndEncryptPqKeyPairs(adminDistKeyPairDistributionKey)).encryptedKeyPair
		const adminDistPublicKey = this.publicEncryptionKeyProvider.convertFromEncryptedPqKeyPairs(adminDistributionKeyPair, 0)

		const tag = this.keyAuthenticationFacade.computeTag({
			tagType: SystemMapKind.PUB_DIST_KEY_TAG,
			sourceOfTrust: { currentAdminGroupKey: currentAdminGroupKey.object },
			untrustedKey: {
				distPubKey: adminDistPublicKey.object,
			},
			bindingData: {
				userGroupId,
				adminGroupId,
				currentUserGroupKeyVersion: currentUserGroupKey.version,
				currentAdminGroupKeyVersion: currentAdminGroupKey.version,
			},
		})

		const putDistributionKeyPairsOnKeyRotation = createAdminGroupKeyRotationPutIn({
			adminDistKeyPair: assertNotNull(makeKeyPair(adminDistributionKeyPair)),
			distKeyMac: createKeyMac({
				tag,
				taggedKeyVersion: "0", // dummy value because this is only used for the rotation and does not have a version
				taggingGroup: adminGroupId,
				taggingKeyVersion: currentAdminGroupKey.version.toString(),
			}),
		})
		await this.serviceExecutor.execute(AdminGroupKeyRotationService_PUT, putDistributionKeyPairsOnKeyRotation, null)
	}

	async rotateMultipleAdminsGroupKeys(user: User, passphraseKey: Aes256Key, keyRotation: KeyRotation): Promise<void> {
		// first get all admin members' available distribution keys
		const { distributionKeys, userGroupIdsMissingDistributionKeys } = await this.serviceExecutor.execute(
			AdminGroupKeyRotationService_GET,
			NULL_ENTITY,
			null,
		)

		switch (this.decideMultiAdminGroupKeyRotationNextPathOfAction(userGroupIdsMissingDistributionKeys, user, distributionKeys)) {
			case MultiAdminGroupKeyAdminActionPath.WAIT_FOR_OTHER_ADMINS:
				break
			case MultiAdminGroupKeyAdminActionPath.CREATE_DISTRIBUTION_KEYS:
				await this.createDistributionKeyPair(passphraseKey, keyRotation)
				break
			case MultiAdminGroupKeyAdminActionPath.PERFORM_KEY_ROTATION:
				await this.performMultiAdminKeyRotation(keyRotation, user, passphraseKey, distributionKeys)
				break
			case MultiAdminGroupKeyAdminActionPath.IMPOSSIBLE_STATE:
				throw new TutanotaError(
					"MultiAdminGroupKeyAdminActionPathImpossibleStateMetError",
					"Impossible state met while performing multi admin key rotation",
				)
		}
	}

	private async performMultiAdminKeyRotation(
		keyRotation: KeyRotation,
		user: User,
		passphraseKey: Aes256Key,
		distributionKeys: PubDistributionKey[],
	): Promise<void> {
		const adminGroupId = this.getTargetGroupId(keyRotation)

		// load current admin group key
		const currentAdminGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)

		// creation of a new admin group key
		const currentUserGroupKey = this.keyLoaderFacade.getCurrentSymUserGroupKey()
		const { keyRotationData, newAdminGroupKeys, newUserGroupKeys } = await this.prepareKeyRotationForSingleAdmin(
			keyRotation,
			user,
			currentUserGroupKey,
			currentAdminGroupKey,
			passphraseKey,
		)
		const newSymAdminGroupKey = newAdminGroupKeys.symGroupKey

		const { symGroupKey: symUserGroupKey, encryptedKeyPair: encryptedUserKeyPair } = newUserGroupKeys
		const generatedPrivateEccKey = this.cryptoWrapper.aesDecrypt(symUserGroupKey.object, assertNotNull(encryptedUserKeyPair?.symEncPrivEccKey))
		const generatedPublicEccKey = assertNotNull(encryptedUserKeyPair?.pubEccKey)
		const generatedEccKeyPair: Versioned<X25519KeyPair> = {
			version: symUserGroupKey.version,
			object: {
				privateKey: generatedPrivateEccKey,
				publicKey: generatedPublicEccKey,
			},
		}

		// distribution for all other admins using their distribution keys
		for (const distributionKey of distributionKeys) {
			// we do not distribute for ourselves
			if (isSameSingleId(distributionKey.userGroupId, user.userGroup.group)) continue
			// verify authenticity of this distribution key
			// reproduce hash

			const userGroupId = distributionKey.userGroupId
			const targetUserGroupKey = await this.adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(userGroupId)
			const givenTag = brandKeyMac(distributionKey.pubKeyMac).tag

			const distributionPublicKey = this.publicEncryptionKeyProvider.convertFromPubDistributionKey(distributionKey)
			this.keyAuthenticationFacade.verifyTag(
				{
					tagType: SystemMapKind.PUB_DIST_KEY_TAG,
					sourceOfTrust: { currentAdminGroupKey: currentAdminGroupKey.object },
					untrustedKey: {
						distPubKey: distributionPublicKey.object,
					},
					bindingData: {
						userGroupId,
						adminGroupId,
						currentUserGroupKeyVersion: targetUserGroupKey.version,
						currentAdminGroupKeyVersion: currentAdminGroupKey.version,
					},
				},
				givenTag,
			)

			const encryptedAdminGroupKeyForThisAdmin = await this.asymmetricCryptoFacade.tutaCryptEncryptSymKey(
				newSymAdminGroupKey.object,
				distributionPublicKey,
				generatedEccKeyPair,
			)

			const adminSymKeyTag = this.keyAuthenticationFacade.computeTag({
				tagType: SystemMapKind.ADMIN_SYM_KEY_TAG,
				sourceOfTrust: { currentReceivingUserGroupKey: targetUserGroupKey.object },
				untrustedKey: { newAdminGroupKey: newSymAdminGroupKey.object },
				bindingData: {
					adminGroupId,
					userGroupId,
					currentReceivingUserGroupKeyVersion: currentUserGroupKey.version,
					newAdminGroupKeyVersion: newSymAdminGroupKey.version,
				},
			})

			const symKeyMac = createKeyMac({
				taggingGroup: adminGroupId,
				taggedKeyVersion: String(newSymAdminGroupKey.version),
				taggingKeyVersion: String(currentAdminGroupKey.version),
				tag: adminSymKeyTag,
			})

			const pubEncKeyData = createPubEncKeyData({
				recipientIdentifierType: PublicKeyIdentifierType.GROUP_ID,
				recipientIdentifier: "dummy",
				recipientKeyVersion: "0",
				pubEncSymKey: encryptedAdminGroupKeyForThisAdmin.pubEncSymKeyBytes,
				senderIdentifierType: PublicKeyIdentifierType.GROUP_ID,
				senderIdentifier: user.userGroup.group,
				senderKeyVersion: String(generatedEccKeyPair.version),
				protocolVersion: CryptoProtocolVersion.TUTA_CRYPT,
				symKeyMac,
			})
			const thisAdminDistributionElement: AdminGroupKeyDistributionElement = createAdminGroupKeyDistributionElement({
				userGroupId: distributionKey.userGroupId,
				distEncAdminGroupKey: pubEncKeyData,
			})

			keyRotationData.distribution.push(thisAdminDistributionElement)
		}

		// call service
		await this.serviceExecutor.execute(AdminGroupKeyRotationService_POST, keyRotationData, null)
		this.userFacade.setNewUserGroupKey(symUserGroupKey)
		this.groupIdsThatPerformedKeyRotations.add(user.userGroup.group)
	}

	/**
	 * Context: multi admin group key rotation
	 *
	 * This utility function determines the action a given admin must take in a multi admin group key rotation scenario
	 * This action can be one of these three
	 * - the admin should wait for the other to create their distribution keys
	 * - the admin should create their distribution keys
	 * - the admin should perform the key rotation and distribute the new keys to other admins
	 *
	 * @param userGroupIdsMissingDistributionKeys all admin member ids that currently don't have distribution keys
	 * @param adminUser the current logged-in admin user
	 * @param distributionKeys the distribution keys already created (include the admins user keys)
	 *
	 */
	public decideMultiAdminGroupKeyRotationNextPathOfAction(
		userGroupIdsMissingDistributionKeys: Id[],
		adminUser: User,
		distributionKeys: PubDistributionKey[],
	): MultiAdminGroupKeyAdminActionPath {
		const everyoneHasDistributionKeys = userGroupIdsMissingDistributionKeys.length === 0
		const everyoneElseHasDistributionKeysButMe =
			userGroupIdsMissingDistributionKeys.length === 1 && isSameSingleId(userGroupIdsMissingDistributionKeys[0], adminUser.userGroup.group)
		const iHaveDistributionKeys = distributionKeys.some((dk) => isSameSingleId(dk.userGroupId, adminUser.userGroup.group))

		// check order is important
		if (everyoneElseHasDistributionKeysButMe || everyoneHasDistributionKeys) {
			return MultiAdminGroupKeyAdminActionPath.PERFORM_KEY_ROTATION
		} else if (!everyoneHasDistributionKeys && iHaveDistributionKeys) {
			return MultiAdminGroupKeyAdminActionPath.WAIT_FOR_OTHER_ADMINS
		} else if (!everyoneElseHasDistributionKeysButMe && !iHaveDistributionKeys) {
			return MultiAdminGroupKeyAdminActionPath.CREATE_DISTRIBUTION_KEYS
		} else {
			return MultiAdminGroupKeyAdminActionPath.IMPOSSIBLE_STATE
		}
	}

	/**
	 * Gets a list of the groups for which we have rotated keys in the session, so far.
	 */
	public async getGroupIdsThatPerformedKeyRotations(): Promise<Array<Id>> {
		return Array.from(this.groupIdsThatPerformedKeyRotations.values())
	}
}

/**
 * We require AES keys to be 256-bit long to be quantum-safe because of Grover's algorithm.
 */
function isQuantumSafe(key: AesKey): boolean {
	return key.keyLength === AesKeyLength.Aes256
}

function hasNonQuantumSafeKeys(...keys: AesKey[]): boolean {
	return keys.some((key) => !isQuantumSafe(key))
}

function makeKeyPair(keyPair: Nullable<EncryptedPqKeyPairs>): Nullable<KeyPair> {
	if (isNull(keyPair)) {
		return null
	} else {
		const signature = keyPair.signature
		return createKeyPair({
			pubEccKey: keyPair.pubEccKey,
			pubKyberKey: keyPair.pubKyberKey,
			symEncPrivEccKey: keyPair.symEncPrivEccKey,
			symEncPrivKyberKey: keyPair.symEncPrivKyberKey,
			pubRsaKey: null,
			symEncPrivRsaKey: null,
			signature: isNotNull(signature) ? downcast<PublicKeySignature>(signature) : null,
		})
	}
}

/**
 * Explicit RolloutAction to trigger key rotation.
 *
 * It is easier to test this as a concrete class than it is to capture and execute lambdas getting passed around.
 */
export class KeyRotationRolloutAction implements RolloutAction {
	constructor(
		private readonly envProvider: EnvProvider,
		private readonly keyRotationFacade: KeyRotationFacade,
		private readonly userFacade: UserFacade,
		private readonly rolloutType: RolloutType,
		private readonly userPassphraseKey: AesKey,
		private readonly modernKdfType: boolean,
		private readonly sessionType: SessionType,
	) {}

	public async execute(): Promise<void> {
		// If we have not migrated to argon2 we postpone key rotation.
		if (!this.envProvider.isAdminClient() && this.sessionType !== SessionType.Temporary && this.modernKdfType) {
			const user = this.userFacade.getUser()
			if (isNotNull(user) && user.accountType !== AccountType.EXTERNAL) {
				let requiredPasswordKey: Nullable<Aes256Key> = null
				if (this.rolloutType === RolloutType.AdminOrUserGroupKeyRotation) {
					requiredPasswordKey = assert256BitKey(this.userPassphraseKey)
				}
				await this.keyRotationFacade.loadAndProcessPendingKeyRotations(user, requiredPasswordKey)
			}
		}
	}
}

type GroupKeyRotationDataAndReInvites = {
	groupKeyRotationData: GroupKeyRotationData[]
	preparedReInvites: GroupInvitationPostData[]
}

type EncryptedKeysForUser = { pubAdminGroupEncUserGroupKey: PubEncKeyData; adminGroupKeyVersion: KeyVersion }
type EncryptedKeysForAdmin = {
	adminGroupEncUserGroupKey: Uint8Array<ArrayBuffer>
	userGroupEncAdminGroupKey: Uint8Array<ArrayBuffer>
	adminGroupKeyVersion: string
}

type AdminKeyRotationData = { keyRotationData: AdminGroupKeyRotationPostIn; newAdminGroupKeys: GeneratedGroupKeys; newUserGroupKeys: GeneratedGroupKeys }
type EncryptedUserGroupKey = {
	membershipSymEncNewGroupKey: VersionedEncryptedKey
	distributionKeyEncNewUserGroupKey: Uint8Array<ArrayBuffer>
	authVerifier: Uint8Array<ArrayBuffer>
	newGroupKeyEncCurrentGroupKey: VersionedEncryptedKey
}
