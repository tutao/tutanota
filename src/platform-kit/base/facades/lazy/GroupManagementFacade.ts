import { EnvProvider } from "@tutao/app-env"
import { freshVersioned, getFirstOrThrow, isNotNull, neverNull } from "@tutao/utils"
import { CounterFacade } from "../../../network/CounterFacade.js"
import { EntityClient } from "../../../network/EntityClient.js"
import { IServiceExecutor } from "../../../network/ServiceRequest.js"
import { UserFacade } from "../UserFacade.js"
import { PQFacade } from "../../base-crypto/PQFacade.js"
import { KeyLoaderFacade } from "../../base-crypto/KeyLoaderFacade.js"
import { AesKey, CryptoWrapper, PQKeyPairs, VersionedKey } from "@tutao/crypto"
import { IdentityKeyCreator } from "../../base-crypto/IdentityKeyCreator"
import { AdminKeyLoaderFacade } from "../../base-crypto/AdminKeyLoaderFacade"
import { CounterType } from "../../../../entities/monitor/Utils"
import {
	createMembershipAddData,
	createMembershipRemoveData,
	CustomerTypeRef,
	Group,
	GroupInfoTypeRef,
	GroupTypeRef,
	MembershipService_DELETE,
	MembershipService_POST,
	User,
} from "@tutao/entities/sys"
import { GroupType } from "../../../../entities/sys/Utils"
import {
	CalendarService_POST,
	ContactListGroupRoot,
	ContactListGroupService_DELETE,
	ContactListGroupService_POST,
	createCreateMailGroupData,
	createDeleteGroupData,
	createInternalGroupData,
	createUserAreaGroupData,
	createUserAreaGroupDeleteData,
	createUserAreaGroupPostData,
	InternalGroupData,
	MailGroupService_DELETE,
	MailGroupService_POST,
	TemplateGroupService_POST,
	UserAreaGroupData,
} from "@tutao/entities/tutanota"
import { CacheManager, UserAndGroup } from "../../base-crypto/persistence/CacheManager"
import { DEFAULT_EXTRA_SERVICE_PARAMS } from "../../../instance-pipeline/RestClientOptions"
import { elementIdToId, idToElementId } from "@tutao/meta"
import { isNull } from "../../../utils/Utils"

EnvProvider.assertWorkerOrNode()

export class GroupManagementFacade {
	constructor(
		private readonly userFacade: UserFacade,
		private readonly counters: CounterFacade,
		private readonly entityClient: EntityClient,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly pqFacade: PQFacade,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly adminKeyLoaderFacade: AdminKeyLoaderFacade,
		private readonly cacheManagementFacade: CacheManager,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly identityKeyCreator: IdentityKeyCreator,
	) {}

	async readUsedSharedMailGroupStorage(group: Group): Promise<number> {
		return this.counters.readCounterValue(CounterType.UserStorageLegacy, neverNull(group.customer), elementIdToId(group._id))
	}

	async createSharedMailGroup(name: string, mailAddress: string): Promise<void> {
		const adminGroupIds = this.userFacade.getGroupIds(GroupType.Admin)
		const adminGroupId = getFirstOrThrow(adminGroupIds)

		let adminGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)
		let customerGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(this.userFacade.getGroupId(GroupType.Customer))
		let mailGroupKey = freshVersioned(this.cryptoWrapper.aes256RandomKey())

		let mailGroupInfoSessionKey = this.cryptoWrapper.aes256RandomKey()
		let mailboxSessionKey = this.cryptoWrapper.aes256RandomKey()
		const keyPair = await this.pqFacade.generateKeyPairs()
		const mailGroupData = this.generateInternalGroupData(
			keyPair,
			mailGroupKey.object,
			mailGroupInfoSessionKey,
			adminGroupId,
			adminGroupKey,
			customerGroupKey,
		)

		const mailEncMailboxSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, mailboxSessionKey)

		const data = createCreateMailGroupData({
			mailAddress,
			encryptedName: this.cryptoWrapper.encryptString(mailGroupInfoSessionKey, name),
			mailEncMailboxSessionKey: mailEncMailboxSessionKey.key,
			groupData: mailGroupData,
		})
		const mailGroupPostOut = await this.serviceExecutor.execute(MailGroupService_POST, data, null)

		await this.identityKeyCreator.createIdentityKeyPair(
			mailGroupPostOut.mailGroup,
			{
				object: keyPair,
				version: 0, //new group
			},
			[],
			adminGroupKey,
		)
	}

	/**
	 * Generates keys for the new group and prepares the group data object to create the group.
	 *
	 * @param name Name of the group
	 */
	async generateUserAreaGroupData(name: string): Promise<UserAreaGroupData> {
		// adminGroup Is not set when generating new customer, then the admin group will be the admin of the customer
		// adminGroupKey Is not set when generating calendar as normal user
		const userGroup = await this.entityClient.load(GroupTypeRef, idToElementId(this.userFacade.getUserGroupId()))
		const adminGroupId = neverNull(userGroup.admin) // user group has always admin group

		let adminGroupKey: VersionedKey | null = null

		if (this.userFacade.getAllGroupIds().indexOf(adminGroupId) !== -1) {
			// getGroupKey throws an error if user is not member of that group - so check first
			adminGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(adminGroupId)
		}

		const customerGroupId = this.userFacade.getGroupId(GroupType.Customer)
		const customerGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(customerGroupId)
		const userGroupKey = this.userFacade.getCurrentUserGroupKey()
		const groupKey = freshVersioned(this.cryptoWrapper.aes256RandomKey())

		const groupRootSessionKey = this.cryptoWrapper.aes256RandomKey()
		const groupInfoSessionKey = this.cryptoWrapper.aes256RandomKey()

		const userEncGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(userGroupKey, groupKey.object)
		const adminEncGroupKey = isNotNull(adminGroupKey) ? this.cryptoWrapper.encryptKeyWithVersionedKey(adminGroupKey, groupKey.object) : null
		const customerEncGroupInfoSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(customerGroupKey, groupInfoSessionKey)
		const groupEncGroupRootSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(groupKey, groupRootSessionKey)

		return createUserAreaGroupData({
			groupEncGroupRootSessionKey: groupEncGroupRootSessionKey.key,
			customerEncGroupInfoSessionKey: customerEncGroupInfoSessionKey.key,
			userEncGroupKey: userEncGroupKey.key,
			groupInfoEncName: this.cryptoWrapper.encryptString(groupInfoSessionKey, name),
			adminEncGroupKey: adminEncGroupKey?.key ?? null,
			adminGroup: adminGroupId,
			customerKeyVersion: customerEncGroupInfoSessionKey.encryptingKeyVersion.toString(),
			userKeyVersion: userGroupKey.version.toString(),
			adminKeyVersion: adminEncGroupKey?.encryptingKeyVersion.toString() ?? null,
		})
	}

	async createCalendar(name: string): Promise<UserAndGroup> {
		const groupData = await this.generateUserAreaGroupData(name)
		const postData = createUserAreaGroupPostData({
			groupData,
		})
		const postGroupData = await this.serviceExecutor.execute(CalendarService_POST, postData, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			sessionKey: this.cryptoWrapper.aes256RandomKey(),
		}) // we expect a session key to be defined as the entity is marked encrypted
		const group = await this.entityClient.load(GroupTypeRef, idToElementId(postGroupData.group))
		const user = await this.cacheManagementFacade.reloadUser()

		return { user, group }
	}

	async createTemplateGroup(name: string): Promise<Id> {
		const groupData = await this.generateUserAreaGroupData(name)
		const serviceData = createUserAreaGroupPostData({
			groupData,
		})

		const postGroupData = await this.serviceExecutor.execute(TemplateGroupService_POST, serviceData, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			sessionKey: this.cryptoWrapper.aes256RandomKey(),
		}) // we expect a session key to be defined as the entity is marked encrypted

		await this.cacheManagementFacade.reloadUser()

		return postGroupData.group
	}

	async createContactListGroup(name: string): Promise<Group> {
		const groupData = await this.generateUserAreaGroupData(name)
		const serviceData = createUserAreaGroupPostData({
			groupData,
		})
		const postGroupData = await this.serviceExecutor.execute(ContactListGroupService_POST, serviceData, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			sessionKey: this.cryptoWrapper.aes256RandomKey(),
		}) // we expect a session key to be defined as the entity is marked encrypted
		const group = await this.entityClient.load(GroupTypeRef, idToElementId(postGroupData.group))
		await this.cacheManagementFacade.reloadUser()

		return group
	}

	async deleteContactListGroup(groupRoot: ContactListGroupRoot): Promise<void> {
		const serviceData = createUserAreaGroupDeleteData({
			group: elementIdToId(groupRoot._id),
		})
		await this.serviceExecutor.execute(ContactListGroupService_DELETE, serviceData, null)
	}

	/**
	 * Assemble the data transfer type to create a new internal group on the server.
	 * The group key version is not needed because it is always zero.
	 */
	generateInternalGroupData(
		keyPair: PQKeyPairs,
		groupKey: AesKey,
		groupInfoSessionKey: AesKey,
		adminGroupId: Id | null,
		adminGroupKey: VersionedKey,
		ownerGroupKey: VersionedKey,
	): InternalGroupData {
		const adminEncGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(adminGroupKey, groupKey)
		const ownerEncGroupInfoSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(ownerGroupKey, groupInfoSessionKey)

		return createInternalGroupData({
			pubRsaKey: null,
			groupEncPrivRsaKey: null,
			pubEccKey: keyPair.x25519KeyPair.publicKey,
			groupEncPrivEccKey: this.cryptoWrapper.encryptX25519Key(groupKey, keyPair.x25519KeyPair.privateKey),
			pubKyberKey: this.cryptoWrapper.kyberPublicKeyToBytes(keyPair.kyberKeyPair.publicKey),
			groupEncPrivKyberKey: this.cryptoWrapper.encryptKyberKey(groupKey, keyPair.kyberKeyPair.privateKey),
			adminGroup: adminGroupId,
			adminEncGroupKey: adminEncGroupKey.key,
			adminKeyVersion: adminEncGroupKey.encryptingKeyVersion.toString(),
			ownerEncGroupInfoSessionKey: ownerEncGroupInfoSessionKey.key,
			ownerKeyVersion: ownerEncGroupInfoSessionKey.encryptingKeyVersion.toString(),
		})
	}

	/**
	 * Load a list of group IDs with all team groups, e.g., shared mailbox groups.
	 */
	async loadTeamGroupIds(): Promise<Array<Id>> {
		const customerId = this.userFacade.getUser()?.customer ?? null
		if (isNull(customerId)) return [] // external users have no team groups

		const customer = await this.entityClient.load(CustomerTypeRef, idToElementId(customerId))
		const teamGroupInfos = await this.entityClient.loadAll(GroupInfoTypeRef, customer.teamGroups)
		return teamGroupInfos.map((groupInfo) => groupInfo.group)
	}

	/**
	 * @param isLocalAdmin only relevant when adding a user to the admin group: true to make the user a local admin, false to make them a global admin.
	 */
	async addUserToGroup(user: User, groupId: Id, isLocalAdmin: boolean | null = null): Promise<void> {
		const userGroupKey = await this.adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(user.userGroup.group)
		const groupKey = await this.adminKeyLoaderFacade.getCurrentGroupKeyViaAdminEncGKey(groupId)
		const symEncGKey = this.cryptoWrapper.encryptKeyWithVersionedKey(userGroupKey, groupKey.object)
		const data = createMembershipAddData({
			user: elementIdToId(user._id),
			group: groupId,
			symEncGKey: symEncGKey.key,
			groupKeyVersion: String(groupKey.version),
			symKeyVersion: symEncGKey.encryptingKeyVersion.toString(),
			isLocalAdmin,
		})
		await this.serviceExecutor.execute(MembershipService_POST, data, null)
	}

	/**
	 * @param isLocalAdmin only relevant when removing a user from the admin group: true if the user is a local admin, false if they are a global admin.
	 */
	async removeUserFromGroup(userId: Id, groupId: Id, isLocalAdmin: boolean | null = null): Promise<void> {
		const data = createMembershipRemoveData({
			user: userId,
			group: groupId,
			isLocalAdmin,
		})
		await this.serviceExecutor.execute(MembershipService_DELETE, data, null)
	}

	async deactivateGroup(group: Group, restore: boolean): Promise<void> {
		const data = createDeleteGroupData({
			group: elementIdToId(group._id),
			restore,
		})

		if (group.type === GroupType.Mail) {
			await this.serviceExecutor.execute(MailGroupService_DELETE, data, null)
		} else {
			throw new Error("invalid group type for deactivation")
		}
	}
}
