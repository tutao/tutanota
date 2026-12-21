import { elementIdToId, OperationType, timestampToGeneratedId } from "../../../../../src/platform-kit/meta"
import { DbFacade } from "../../../../../src/applications/common/api/worker/search/DbFacade.js"
import { ProgrammingError, TimeConstants, TutanotaConstants } from "../../../../../src/platform-kit/app-env"
import { IndexedDbIndexer, initSearchIndexObjectStores } from "../../../../../src/applications/mail-app/workerUtils/index/IndexedDbIndexer.js"
import * as restError from "../../../../../src/platform-kit/rest-client/error"
import o, { mock } from "@tutao/otest"
import { createTestEntity, makePopulatedClientModelInfo } from "../../../TestUtils.js"
import { EventQueue, QueuedBatch } from "../../../../../src/app-kit/local-store/event/EventQueue.js"
import { MembershipRemovedError } from "../../../../../src/applications/common/api/common/error/MembershipRemovedError.js"
import { defer, downcast, promiseMap } from "../../../../../src/platform-kit/utils"
import {
	Aes,
	Aes256Key,
	AesCbcFacade,
	CryptoWrapper,
	FIXED_INITIALIZATION_VECTOR,
	InitializationVector,
	KeyEncryption,
	random,
	SymmetricCipherFacade,
	SymmetricCipherUtils,
	VersionedKey,
	X25519,
} from "../../../../../src/platform-kit/crypto"
import { func, matchers, object, verify, when } from "testdouble"
import { CacheInfo } from "../../../../../src/platform-kit/base/facades/LoginFacade.js"
import { EntityClient } from "../../../../../src/platform-kit/network/EntityClient.js"
import { ContactIndexer } from "../../../../../src/applications/mail-app/workerUtils/index/ContactIndexer.js"
import { InfoMessageHandler } from "../../../../../src/applications/common/gui/InfoMessageHandler.js"
import { GroupDataOS, Metadata, MetaDataOS } from "../../../../../src/applications/common/api/worker/search/IndexTables.js"
import { MailIndexer, MailIndexingAbortReason } from "../../../../../src/applications/mail-app/workerUtils/index/MailIndexer.js"
import { IndexerCore } from "../../../../../src/applications/mail-app/workerUtils/index/IndexerCore"
import { EncryptedDbWrapper } from "../../../../../src/applications/common/api/worker/search/EncryptedDbWrapper"
import { DbStub } from "./DbStub"
import type { GroupData } from "../../../../../src/applications/common/api/worker/search/SearchTypes"
import { KeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/KeyLoaderFacade"
import { DateProvider } from "../../../../../src/platform-kit/utils/DateProvider"
import { ContactListTypeRef, ContactTypeRef, MailTypeRef } from "@tutao/entities/tutanota"
import { ClientTypeModelResolver } from "../../../../../src/platform-kit/instance-pipeline"
import { EntityUpdateTypeRef, GroupMembershipTypeRef, UserTypeRef } from "@tutao/entities/sys"
import { CachingStatus, EntityUpdateData, entityUpdateToUpdateData } from "../../../../../src/platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { GroupType } from "../../../../../src/entities/sys/Utils"
import { WebMailIndexer } from "../../../../../src/applications/mail-app/workerUtils/index/WebMailIndexer"
import { AeadFacade } from "@tutao/crypto/aead-facade"
import { SymmetricKeyDeriver } from "@tutao/crypto/symmetric-key-deriver"
import { freshVersioned } from "../../../../../src/platform-kit/crypto/CryptoUtils"

const SERVER_TIME = new Date("1994-06-08").getTime()
const serverDateProvider: DateProvider = {
	now() {
		return SERVER_TIME
	},
	timeZone(): string {
		throw new ProgrammingError("not supported")
	},
}
let contactList = createTestEntity(ContactListTypeRef)
contactList._ownerGroup = "ownerGroupId"
contactList.contacts = "contactListId"

// Beware: these tests use partial mocking and other actionable practices. It would be nice to refactor the class to
// not do this.
o.spec("IndexedDbIndexer", () => {
	const OUT_OF_DATE_SERVER_TIME = SERVER_TIME - TimeConstants.daysToMillis(TutanotaConstants.ENTITY_EVENT_BATCH_TTL_DAYS) - 1000 * 60 * 60 * 24

	const noPatchesAndInstance: Pick<EntityUpdateData, "instance" | "patches" | "blobInstance" | "cachingStatus"> = {
		instance: null,
		patches: null,
		blobInstance: null,
		cachingStatus: CachingStatus.CacheNotUpdated,
	}

	let keyLoaderFacade: KeyLoaderFacade
	let mailIndexer: WebMailIndexer
	let contactIndexer: ContactIndexer
	let idbStub = new DbStub()
	let dbWithStub: EncryptedDbWrapper
	let core: IndexerCore
	let entityClient: EntityClient
	let key: Aes256Key
	let initializationVector: InitializationVector
	let infoMessageHandler: InfoMessageHandler
	let clientTypeModelResolver: ClientTypeModelResolver
	let indexerTemplate: IndexedDbIndexer
	let symmetricCipherUtils: SymmetricCipherUtils
	let aes: Aes
	let keyEncryption: KeyEncryption

	o.beforeEach(function () {
		clientTypeModelResolver = makePopulatedClientModelInfo()
		symmetricCipherUtils = new SymmetricCipherUtils(random)
		key = symmetricCipherUtils.aes256RandomKey()
		initializationVector = FIXED_INITIALIZATION_VECTOR
		mailIndexer = object()
		;(mailIndexer as Writeable<MailIndexer>).mailIndexingEnabled = false

		idbStub = new DbStub()
		initSearchIndexObjectStores(downcast(idbStub))
		dbWithStub = new EncryptedDbWrapper(idbStub as Partial<DbFacade> as DbFacade)

		core = object()
		core.indexedGroupIds = []
		entityClient = object()
		contactIndexer = object()
		infoMessageHandler = object()
		keyLoaderFacade = object()

		const symmetricCipherFacade = new SymmetricCipherFacade(
			new AesCbcFacade(),
			new AeadFacade(symmetricCipherUtils),
			new SymmetricKeyDeriver(),
			symmetricCipherUtils,
		)
		aes = new Aes(symmetricCipherFacade)
		keyEncryption = new KeyEncryption(symmetricCipherFacade, aes)
		const x25519 = new X25519(random)
		const cryptoWrapper = new CryptoWrapper(symmetricCipherUtils, aes, keyEncryption, x25519)

		indexerTemplate = new IndexedDbIndexer(
			serverDateProvider,
			dbWithStub,
			core,
			infoMessageHandler,
			entityClient,
			mailIndexer,
			contactIndexer,
			keyLoaderFacade,
			symmetricCipherUtils,
			aes,
			keyEncryption,
			cryptoWrapper,
		)
	})

	o.spec("init with db", function () {
		const loadedGroupData = {
			lastBatchIds: [],
			indexTimestamp: 0,
			groupType: GroupType.User,
		}

		const groupBatches: {
			groupId: Id
			groupData: GroupData
		}[] = [
			{
				groupId: "user-group-id",
				groupData: loadedGroupData,
			},
		]

		const persistentGroupData = [
			{
				groupId: "some-group-id",
				eventBatchIds: [],
			},
		]

		let groupDiff: {
			deletedGroups: {
				id: Id
				type: GroupType
			}[]
			newGroups: {
				id: Id
				type: GroupType
			}[]
		} = {
			deletedGroups: [],
			newGroups: [],
		}

		const user = createTestEntity(UserTypeRef, {
			userGroup: createTestEntity(GroupMembershipTypeRef, {
				group: "user-group-id",
			}),
		})

		const loadGroupData = func<IndexedDbIndexer["_loadGroupData"]>()
		const loadGroupDiff = func<IndexedDbIndexer["_loadGroupDiff"]>()
		const updateGroups = func<IndexedDbIndexer["_updateGroups"]>()
		const disableMailIndexing = func<IndexedDbIndexer["disableMailIndexing"]>()

		o.test("init new db", async function () {
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()
			when(contactIndexer.indexFullContactList()).thenResolve()
			when(contactIndexer.areContactsIndexed()).thenResolve(false)
			when(entityClient.loadRoot(ContactListTypeRef, matchers.anything())).thenResolve(contactList)

			when(loadGroupData(user)).thenResolve(groupBatches)

			const indexer = mock(indexerTemplate, (mock) => {
				mock._loadGroupData = loadGroupData
			})
			let userGroupKey = freshVersioned(symmetricCipherUtils.aes256RandomKey())

			when(keyLoaderFacade.getCurrentSymUserGroupKey()).thenReturn(userGroupKey)

			await indexer.fullLoginInit({ user })

			o.check(idbStub.getValue(GroupDataOS, "user-group-id")).deepEquals(loadedGroupData)
			o.check(idbStub.getValue(MetaDataOS, Metadata.mailIndexingEnabled)).equals(false)

			// this gets what was passed in db.init()
			const { key } = await dbWithStub.encryptionData()
			o.check(keyEncryption.decryptKey(userGroupKey.object, idbStub.getValue(MetaDataOS, Metadata.userEncDbKey))).deepEquals(key)

			verify(contactIndexer.indexFullContactList())
			verify(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything()), { times: 1 })
		})

		o.test("init existing db no errors", async function () {
			let userGroupKey = freshVersioned(symmetricCipherUtils.aes256RandomKey())
			let dbKey = symmetricCipherUtils.aes256RandomKey()
			let encDbIv = aes.aesEncrypt(dbKey, FIXED_INITIALIZATION_VECTOR.bytes)
			let userEncDbKey = keyEncryption.encryptKey(userGroupKey.object, dbKey)
			const userGroupKeyVersion = 0

			const t = await idbStub.createTransaction()
			t.put(MetaDataOS, Metadata.userEncDbKey, userEncDbKey)
			t.put(MetaDataOS, Metadata.mailIndexingEnabled, true)
			t.put(MetaDataOS, Metadata.excludedListIds, ["excluded-list-id"])
			t.put(MetaDataOS, Metadata.encDbIv, encDbIv)
			t.put(MetaDataOS, Metadata.userGroupKeyVersion, userGroupKeyVersion)
			// to avoid empty groups check in _updateIndexedGroups
			t.put(GroupDataOS, "group-id", "some-data")

			when(contactIndexer.areContactsIndexed()).thenResolve(true)
			when(entityClient.loadRoot(ContactListTypeRef, matchers.anything())).thenResolve(contactList)

			when(loadGroupDiff(user)).thenResolve(groupDiff)

			const indexer = mock(indexerTemplate, (mock) => {
				mock._loadGroupDiff = loadGroupDiff
				mock._updateGroups = updateGroups
			})

			when(keyLoaderFacade.loadSymUserGroupKey(userGroupKeyVersion)).thenResolve(userGroupKey.object)
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()

			await indexer.fullLoginInit({ user })
			const { key } = await dbWithStub.encryptionData()
			o.check(key).deepEquals(dbKey)
			verify(loadGroupDiff(user))
			verify(updateGroups(user, groupDiff))
			verify(contactIndexer.indexFullContactList(), { times: 0 })
		})

		o.test("init existing db out of sync", async () => {
			let userGroupKey = freshVersioned(symmetricCipherUtils.aes256RandomKey())
			let dbKey = symmetricCipherUtils.aes256RandomKey()
			let userEncDbKey = keyEncryption.encryptKey(userGroupKey.object, dbKey)
			const userGroupKeyVersion = 0
			let encDbIv = aes.aesEncrypt(dbKey, FIXED_INITIALIZATION_VECTOR.bytes)
			const t = await idbStub.createTransaction()
			t.put(MetaDataOS, Metadata.userEncDbKey, userEncDbKey)
			t.put(MetaDataOS, Metadata.userGroupKeyVersion, userGroupKeyVersion)
			t.put(MetaDataOS, Metadata.mailIndexingEnabled, true)
			t.put(MetaDataOS, Metadata.encDbIv, encDbIv)
			t.put(MetaDataOS, Metadata.lastEventIndexTimeMs, SERVER_TIME)
			// to avoid empty groups check in _updateIndexedGroups
			t.put(GroupDataOS, "group-id", "some-data")

			when(contactIndexer.areContactsIndexed()).thenResolve(true)
			when(entityClient.loadRoot(ContactListTypeRef, matchers.anything())).thenResolve(contactList)

			when(loadGroupDiff(user)).thenResolve(groupDiff)

			const indexer = mock(indexerTemplate, (mock) => {
				mock._loadGroupDiff = loadGroupDiff
				mock._updateGroups = updateGroups
				mock.disableMailIndexing = disableMailIndexing
			})

			when(keyLoaderFacade.loadSymUserGroupKey(userGroupKeyVersion)).thenResolve(userGroupKey.object)
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()

			await indexer.fullLoginInit({ user })
			const { key } = await dbWithStub.encryptionData()
			o.check(key).deepEquals(dbKey)
			verify(loadGroupDiff(user))
			verify(updateGroups(user, groupDiff))
			verify(contactIndexer.indexFullContactList(), { times: 0 })
		})
	})

	o.test("_loadGroupDiff", async function () {
		const mailGroupId = "new-group-id"
		const contactGroupId = "constant-group-id"
		const deletedGroupId = "deleted-group-id"

		const user = createTestEntity(UserTypeRef, {
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.Mail,
					group: mailGroupId,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.Contact,
					group: contactGroupId,
				}),
				createTestEntity(GroupMembershipTypeRef),
			],
			userGroup: createTestEntity(GroupMembershipTypeRef, {
				groupType: GroupType.User,
				group: "user-group-id",
			}),
		})
		const groupData = {
			groupType: GroupType.MailingList,
		}
		const t = await idbStub.createTransaction()
		t.put(GroupDataOS, deletedGroupId, groupData)
		t.put(GroupDataOS, contactGroupId, { groupType: GroupType.Contact })

		const indexer = indexerTemplate

		const result = await indexer._loadGroupDiff(user)
		o.check(result).deepEquals({
			deletedGroups: [
				{
					id: "deleted-group-id",
					type: GroupType.MailingList,
				},
			],
			newGroups: [
				{
					id: mailGroupId,
					type: GroupType.Mail,
				},
				{
					id: "user-group-id",
					type: GroupType.User,
				},
			],
		})
	})

	o.spec("_updateGroups", function () {
		o.test("disable MailIndexing in case of a deleted mail group", async function () {
			let indexer = mock(indexerTemplate, (mock) => {
				mock.disableMailIndexing = func()
			})
			let user = createTestEntity(UserTypeRef)
			let groupDiff = {
				deletedGroups: [
					{
						id: "groupId",
						type: GroupType.Mail,
					},
				],
				newGroups: [],
			}
			await o.check(() => indexer._updateGroups(user, groupDiff)).asyncThrows(MembershipRemovedError)
		})

		o.test("disable MailIndexing in case of a deleted contact group", async function () {
			let indexer = mock(indexerTemplate, (mock) => {
				mock.disableMailIndexing = func()
			})
			let user = createTestEntity(UserTypeRef)
			let groupDiff = {
				deletedGroups: [
					{
						id: "groupId",
						type: GroupType.Contact,
					},
				],
				newGroups: [],
			}
			await o(() => indexer._updateGroups(user, groupDiff)).asyncThrows(MembershipRemovedError)
		})

		o.test("don't disable MailIndexing in case no mail or contact group has been deleted", async function () {
			let indexer = mock(indexerTemplate, (mock) => {
				mock.disableMailIndexing = func()
			})
			let user = createTestEntity(UserTypeRef)
			let groupDiff = {
				deletedGroups: [
					{
						id: "groupId",
						type: GroupType.MailingList,
					},
				],
				newGroups: [],
			}

			await indexer._updateGroups(user, groupDiff)
		})

		o.test("do not index new mail groups", async function () {
			let user = createTestEntity(UserTypeRef)
			let groupBatches = []

			const loadGroupData = func<IndexedDbIndexer["_loadGroupData"]>()
			const initGroupData = func<IndexedDbIndexer["_initGroupData"]>()
			when(loadGroupData(user), { ignoreExtraArgs: true }).thenResolve(groupBatches)

			let indexer = mock(indexerTemplate, (mock) => {
				mock._loadGroupData = loadGroupData
				mock._initGroupData = initGroupData
			})

			let groupDiff = {
				deletedGroups: [],
				newGroups: [
					{
						id: "groupId",
						type: GroupType.Mail,
					},
				],
			}

			await indexer._updateGroups(user, groupDiff)
			verify(loadGroupData(user, matchers.anything()))
			verify(initGroupData(groupBatches, matchers.anything()))
			verify(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything()), { times: 0 })
		})

		o.test("only init group data for non mail groups (do not index)", async function () {
			let groupBatches = []
			let user = createTestEntity(UserTypeRef)

			const loadGroupData = func<IndexedDbIndexer["_loadGroupData"]>()
			const initGroupData = func<IndexedDbIndexer["_initGroupData"]>()
			when(loadGroupData(user), { ignoreExtraArgs: true }).thenResolve(groupBatches)

			let indexer = mock(indexerTemplate, (mock) => {
				mock._loadGroupData = loadGroupData
				mock._initGroupData = initGroupData
			})

			let groupDiff = {
				deletedGroups: [],
				newGroups: [
					{
						id: "groupId",
						type: GroupType.Contact,
					},
				],
			}

			await indexer._updateGroups(user, groupDiff)

			verify(initGroupData(groupBatches, matchers.anything()))
			verify(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything()), { times: 0 })
		})
	})

	o.spec("_loadGroupData", function () {
		o.test("_loadGroup initializes with GeneratedId from recent timestamp when there is no entry", async function () {
			const user = createTestEntity(UserTypeRef, {
				memberships: [
					createTestEntity(GroupMembershipTypeRef, {
						groupType: GroupType.Mail,
						group: "group-mail",
					}),
					createTestEntity(GroupMembershipTypeRef, {
						groupType: GroupType.MailingList,
						group: "group-team",
					}),
					createTestEntity(GroupMembershipTypeRef, {
						groupType: GroupType.Contact,
						group: "group-contact",
					}),
					createTestEntity(GroupMembershipTypeRef, {
						groupType: GroupType.Customer,
						group: "group-customer",
					}),
				],
				userGroup: createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.User,
					group: "group-user",
				}),
			})

			let indexer = indexerTemplate
			const FIVE_SECONDS_IN_MILLISECONDS = 5000
			const lastProcessedBatchId = timestampToGeneratedId(serverDateProvider.now() - FIVE_SECONDS_IN_MILLISECONDS)
			const result = await indexer._loadGroupData(user)
			o.check(result).deepEquals([
				{
					groupId: "group-mail",
					groupData: {
						lastBatchIds: [lastProcessedBatchId],
						indexTimestamp: TutanotaConstants.NOTHING_INDEXED_TIMESTAMP,
						groupType: GroupType.Mail,
					},
				},
				{
					groupId: "group-contact",
					groupData: {
						lastBatchIds: [lastProcessedBatchId],
						indexTimestamp: TutanotaConstants.NOTHING_INDEXED_TIMESTAMP,
						groupType: GroupType.Contact,
					},
				},
				{
					groupId: "group-user",
					groupData: {
						lastBatchIds: [lastProcessedBatchId],
						indexTimestamp: TutanotaConstants.NOTHING_INDEXED_TIMESTAMP,
						groupType: GroupType.User,
					},
				},
			])
		})
	})

	o.test("_initGroupData", async function () {
		const groupId = "groupId"
		let groupBatches = [
			{
				groupId: groupId,
				groupData: {
					groupType: GroupType.Mail,
					lastBatchIds: [],
					indexTimestamp: 1,
				},
			},
		]

		let indexer = indexerTemplate
		const transaction = await idbStub.createTransaction()

		await indexer._initGroupData(groupBatches, transaction)

		o.check(idbStub.getValue(GroupDataOS, groupId)).deepEquals(groupBatches[0].groupData)
	})

	o.test("_loadPersistentGroupData", async function () {
		const customerGroupId = "group-customer"
		const mailGroupId = "group-mail"
		const contactGroupId = "group-contact"

		const lastMailBatch = "last-mail-batch-id"
		const lastContactBatch = "last-contact-batch-id"
		const lastCustomerBatch = "last-customer-batch-id"

		let groupData = {
			lastBatchId: lastMailBatch,
		}
		const transaction = await idbStub.createTransaction()

		transaction.put(GroupDataOS, mailGroupId, {
			lastBatchId: lastMailBatch,
		})
		transaction.put(GroupDataOS, "group-team", groupData)
		transaction.put(GroupDataOS, contactGroupId, {
			lastBatchId: lastContactBatch,
		})

		transaction.put(GroupDataOS, customerGroupId, {
			lastBatchId: lastCustomerBatch,
		})

		let user = createTestEntity(UserTypeRef, {
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.Mail,
					group: mailGroupId,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.MailingList,
					group: "group-team",
				}),
				createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.Contact,
					group: contactGroupId,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.Customer,
					group: customerGroupId,
				}),
			],
		})

		let indexer = indexerTemplate
	})

	o.spec("processEntityUpdates", function () {
		o.test("dispatches update to indexers and writes the timestamp", async function () {
			const groupId = "group-id"
			const batchId = "batch-id"
			const user = createTestEntity(UserTypeRef, {
				memberships: [
					createTestEntity(GroupMembershipTypeRef, {
						groupType: GroupType.Mail,
						group: groupId,
					}),
				],
				userGroup: createTestEntity(GroupMembershipTypeRef, {
					groupType: GroupType.User,
					group: "user-group-id",
				}),
			})

			dbWithStub.init({ key, initializationVector })
			const indexer = mock(indexerTemplate, (indexerMock) => {
				indexerMock._processUserEntityUpdates = func<IndexedDbIndexer["_processUserEntityUpdates"]>()
				indexerMock._initParams = {
					user,
				}
				indexerMock.initDeferred = defer()
				indexerMock.initDeferred.resolve()
			})

			const updates: EntityUpdateData[] = [
				{ typeRef: MailTypeRef, operation: OperationType.CREATE, instanceListId: "mail-list", instanceId: "mail-create" },
				{ typeRef: MailTypeRef, operation: OperationType.UPDATE, instanceListId: "mail-list", instanceId: "mail-update" },
				{ typeRef: MailTypeRef, operation: OperationType.DELETE, instanceListId: "mail-list", instanceId: "mail-delete" },
				{ typeRef: ContactTypeRef, operation: OperationType.CREATE, instanceListId: "contact-list", instanceId: "contact-create" },
				{ typeRef: ContactTypeRef, operation: OperationType.UPDATE, instanceListId: "contact-list", instanceId: "contact-update" },
				{ typeRef: ContactTypeRef, operation: OperationType.DELETE, instanceListId: "contact-list", instanceId: "contact-delete" },
				{ typeRef: UserTypeRef },
			] as Partial<EntityUpdateData>[] as EntityUpdateData[]
			const batch = {
				updates,
				groupId,
				batchId,
				isInitialSyncDone: true,
			}

			await indexer._processEntityUpdates(batch)
			verify(core.putLastBatchIdForGroup(groupId, batchId))
			verify(mailIndexer.onEntityUpdatesReceived(updates), { times: 1 })
			verify(mailIndexer.afterMailCreated(["mail-list", "mail-create"]), { times: 1 })
			verify(mailIndexer.afterMailUpdated(["mail-list", "mail-update"]), { times: 1 })
			verify(mailIndexer.afterMailDeleted(["mail-list", "mail-delete"]), { times: 1 })
			verify(contactIndexer.afterContactCreated(["contact-list", "contact-create"]), { times: 1 })
			verify(contactIndexer.afterContactUpdated(["contact-list", "contact-update"]), { times: 1 })
			verify(contactIndexer.afterContactDeleted(["contact-list", "contact-delete"]), { times: 1 })
		})

		o.test("when it receives the events it queues them for processing", async function () {
			const newestBatchId = timestampToGeneratedId(new Date("2025-03-31T14:13:22.853Z").getTime())

			const groupId = "group-mail"
			const events = [
				createTestEntity(EntityUpdateTypeRef, {
					typeId: MailTypeRef.typeId.toString(),
				}),
				createTestEntity(EntityUpdateTypeRef, {
					typeId: MailTypeRef.typeId.toString(),
				}),
			]
			const entityUpdateData = await promiseMap(events, async (e) => await entityUpdateToUpdateData(e, null, null))
			const transaction = await idbStub.createTransaction()
			transaction.put(MetaDataOS, Metadata.lastEventIndexTimeMs, SERVER_TIME)

			dbWithStub.init({ key, initializationVector })
			let indexer = indexerTemplate

			indexer._processEntityUpdates = func<IndexedDbIndexer["_processEntityUpdates"]>()
			const queue = indexer.eventQueue
			queue.addBatches = func<EventQueue["addBatches"]>()
			await indexer.onEntityUpdatesReceived(entityUpdateData, newestBatchId, groupId, true)
			verify(queue.addBatches(matchers.anything()), { times: 1 })
			verify(
				queue.addBatches([
					{
						groupId,
						batchId: newestBatchId,
						updates: entityUpdateData,
						isInitialSyncDone: true,
					},
				]),
			)
			o.check(idbStub.getValue(MetaDataOS, Metadata.lastEventIndexTimeMs)).deepEquals(SERVER_TIME)
		})

		o.test("when lastEventIndexTimeMs is longer than out of sync interval it throws an error", async function () {
			const oldestBatchId = timestampToGeneratedId(new Date("2025-03-31T14:12:00.244Z").getTime())
			const newestBatchId = timestampToGeneratedId(new Date("2025-03-31T14:14:00.244Z").getTime())

			let groupIdToEventBatches = [
				{
					groupId: "group-mail",
					eventBatchIds: [newestBatchId, oldestBatchId],
				},
			]
			const transaction = await idbStub.createTransaction()
			transaction.put(MetaDataOS, Metadata.lastEventIndexTimeMs, OUT_OF_DATE_SERVER_TIME)

			const processEntityUpdates = func<IndexedDbIndexer["_processEntityUpdates"]>()

			dbWithStub.init({ key, initializationVector })
			let indexer = mock(indexerTemplate, (mock) => {
				mock._processEntityUpdates = processEntityUpdates
			})
			o.check(idbStub.getValue(MetaDataOS, Metadata.lastEventIndexTimeMs)).deepEquals(OUT_OF_DATE_SERVER_TIME)
			verify(processEntityUpdates(matchers.anything()), { times: 0 })
		})

		o.test("when receiving multiple updates it dispatches both and records the batch twice", async function () {
			const groupId = "group-id"
			const user = createTestEntity(UserTypeRef, {
				memberships: [
					createTestEntity(GroupMembershipTypeRef, {
						groupType: GroupType.Mail,
						group: groupId,
					}),
				],
			})

			dbWithStub.init({ key, initializationVector })
			const indexer = mock(indexerTemplate, (mock) => {
				mock._processUserEntityUpdates = func<IndexedDbIndexer["_processUserEntityUpdates"]>()
				mock._initParams = {
					user,
				}
				mock.initDeferred = defer()
				mock.initDeferred.resolve()
			})

			const events1: EntityUpdateData[] = [
				{
					typeRef: MailTypeRef,
					operation: OperationType.CREATE,
					instanceId: "id-1",
					instanceListId: "list-id",
					...noPatchesAndInstance,
				},
			]

			const batchId1 = "batch-id-1"
			const batch1: QueuedBatch = {
				updates: events1,
				groupId: groupId,
				batchId: batchId1,
				isInitialSyncDone: true,
			}

			const events2: EntityUpdateData[] = [
				{
					typeRef: MailTypeRef,
					operation: OperationType.CREATE,
					instanceId: "id-2",
					instanceListId: "list-id",
					...noPatchesAndInstance,
				},
			]
			const batchId2 = "batch-id-2"
			const batch2: QueuedBatch = {
				updates: events2,
				groupId: groupId,
				batchId: batchId2,
				isInitialSyncDone: true,
			}
			await indexer.onEntityUpdatesReceived(batch1.updates, batch1.batchId, batch1.groupId, true)
			await indexer.onEntityUpdatesReceived(batch2.updates, batch2.batchId, batch2.groupId, true)

			indexer.eventQueue.resume()

			indexer._startProcessing()
			await indexer.eventQueue.waitForEmptyQueue()

			verify(core.putLastBatchIdForGroup(groupId, batchId1))
			verify(mailIndexer.onEntityUpdatesReceived(events1))
			verify(mailIndexer.afterMailCreated(["list-id", "id-1"]))

			verify(core.putLastBatchIdForGroup(groupId, batchId2))
			verify(mailIndexer.onEntityUpdatesReceived(events2))
			verify(mailIndexer.afterMailCreated(["list-id", "id-2"]))
		})

		o.spec("handles mail updates", () => {
			let indexer: IndexedDbIndexer

			const testBatch: QueuedBatch = {
				updates: [
					{
						typeRef: MailTypeRef,
						operation: OperationType.CREATE,
						instanceId: "id-1",
						instanceListId: "create",
						...noPatchesAndInstance,
					},
					{
						typeRef: ContactTypeRef,
						operation: OperationType.CREATE,
						instanceId: "id-2",
						instanceListId: "create",
						...noPatchesAndInstance,
					},
					{
						typeRef: MailTypeRef,
						operation: OperationType.CREATE,
						instanceId: "id-3",
						instanceListId: "create",
						...noPatchesAndInstance,
					},

					{
						typeRef: MailTypeRef,
						operation: OperationType.UPDATE,
						instanceId: "id-4",
						instanceListId: "update",
						...noPatchesAndInstance,
					},
					{
						typeRef: ContactTypeRef,
						operation: OperationType.UPDATE,
						instanceId: "id-5",
						instanceListId: "update",
						...noPatchesAndInstance,
					},
					{
						typeRef: MailTypeRef,
						operation: OperationType.UPDATE,
						instanceId: "id-6",
						instanceListId: "update",
						...noPatchesAndInstance,
					},

					{
						typeRef: MailTypeRef,
						operation: OperationType.DELETE,
						instanceId: "id-7",
						instanceListId: "delete",
						...noPatchesAndInstance,
					},
					{
						typeRef: ContactTypeRef,
						operation: OperationType.DELETE,
						instanceId: "id-8",
						instanceListId: "delete",
						...noPatchesAndInstance,
					},
					{
						typeRef: MailTypeRef,
						operation: OperationType.DELETE,
						instanceId: "id-9",
						instanceListId: "delete",
						...noPatchesAndInstance,
					},
				],
				groupId: "blah",
				batchId: "asdf",
				isInitialSyncDone: true,
			}

			o.beforeEach(() => {
				indexer = mock(indexerTemplate, (mock) => {
					mock._processUserEntityUpdates = func<IndexedDbIndexer["_processUserEntityUpdates"]>()
					mock.initDeferred = defer()
					mock._indexedGroupIds = [testBatch.groupId]
					mock.initDeferred.resolve()
				})
			})

			o.test("create", async () => {
				await indexer._processEntityUpdates(testBatch)
				verify(mailIndexer.afterMailCreated(["create", "id-1"]))
				verify(mailIndexer.afterMailCreated(["create", "id-3"]))
				verify(mailIndexer.afterMailCreated(matchers.anything()), { times: 2 })
				verify(core.putLastBatchIdForGroup(testBatch.groupId, testBatch.batchId))
			})
			o.test("update", async () => {
				await indexer._processEntityUpdates(testBatch)
				verify(mailIndexer.afterMailUpdated(["update", "id-4"]))
				verify(mailIndexer.afterMailUpdated(["update", "id-6"]))
				verify(mailIndexer.afterMailUpdated(matchers.anything()), { times: 2 })
				verify(core.putLastBatchIdForGroup(testBatch.groupId, testBatch.batchId))
			})
			o.test("delete", async () => {
				await indexer._processEntityUpdates(testBatch)
				verify(mailIndexer.afterMailDeleted(["delete", "id-7"]))
				verify(mailIndexer.afterMailDeleted(["delete", "id-9"]))
				verify(mailIndexer.afterMailDeleted(matchers.anything()), { times: 2 })
				verify(core.putLastBatchIdForGroup(testBatch.groupId, testBatch.batchId))
			})

			o.test("gracefully handles not found errors", async () => {
				when(mailIndexer.afterMailCreated(["create", "id-1"])).thenReject(new restError.NotFoundError("Not found :("))
				when(mailIndexer.afterMailCreated(["update", "id-4"])).thenReject(new restError.NotFoundError("Not found :("))
				await indexer._processEntityUpdates(testBatch)

				verify(mailIndexer.afterMailCreated(["create", "id-1"]))
				verify(mailIndexer.afterMailCreated(["create", "id-3"]))
				verify(mailIndexer.afterMailCreated(matchers.anything()), { times: 2 })

				verify(mailIndexer.afterMailUpdated(["update", "id-4"]))
				verify(mailIndexer.afterMailUpdated(["update", "id-6"]))
				verify(mailIndexer.afterMailUpdated(matchers.anything()), { times: 2 })

				verify(mailIndexer.afterMailDeleted(["delete", "id-7"]))
				verify(mailIndexer.afterMailDeleted(["delete", "id-9"]))
				verify(mailIndexer.afterMailDeleted(matchers.anything()), { times: 2 })

				verify(core.putLastBatchIdForGroup(testBatch.groupId, testBatch.batchId))
			})

			o.test("gracefully handles not authorized errors", async () => {
				when(mailIndexer.afterMailCreated(["create", "id-1"])).thenReject(new restError.NotAuthorizedError("You shall not pass :("))
				when(mailIndexer.afterMailCreated(["update", "id-4"])).thenReject(new restError.NotAuthorizedError("You shall not pass :("))
				await indexer._processEntityUpdates(testBatch)

				verify(mailIndexer.afterMailCreated(["create", "id-1"]))
				verify(mailIndexer.afterMailCreated(["create", "id-3"]))
				verify(mailIndexer.afterMailCreated(matchers.anything()), { times: 2 })

				verify(mailIndexer.afterMailUpdated(["update", "id-4"]))
				verify(mailIndexer.afterMailUpdated(["update", "id-6"]))
				verify(mailIndexer.afterMailUpdated(matchers.anything()), { times: 2 })

				verify(mailIndexer.afterMailDeleted(["delete", "id-7"]))
				verify(mailIndexer.afterMailDeleted(["delete", "id-9"]))
				verify(mailIndexer.afterMailDeleted(matchers.anything()), { times: 2 })

				verify(core.putLastBatchIdForGroup(testBatch.groupId, testBatch.batchId))
			})
		})
	})

	o.spec("init", function () {
		let indexer: IndexedDbIndexer
		let user = createTestEntity(UserTypeRef, {
			userGroup: createTestEntity(GroupMembershipTypeRef, {
				group: "user-group-id",
			}),
		})
		let userGroupKey: VersionedKey

		o.beforeEach(async function () {
			userGroupKey = freshVersioned(symmetricCipherUtils.aes256RandomKey())
			const transactionDouble = await idbStub.createTransaction()
			transactionDouble.put(GroupDataOS, "key", "value")

			when(entityClient.loadRoot(ContactListTypeRef, user.userGroup.group)).thenResolve(contactList)

			indexer = indexerTemplate
		})

		o.test("When init() is called and contacts have already been indexed they are not indexed again", async function () {
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()
			when(contactIndexer.areContactsIndexed()).thenResolve(true)
			when(keyLoaderFacade.getCurrentSymUserGroupKey()).thenReturn(userGroupKey)
			await indexer.fullLoginInit({ user })
			verify(contactIndexer.indexFullContactList(), { times: 0 })
		})

		o.test("When init() is called and contacts have not been indexed before, they are indexed", async function () {
			when(contactIndexer.areContactsIndexed()).thenResolve(false)
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()
			when(keyLoaderFacade.getCurrentSymUserGroupKey()).thenReturn(userGroupKey)
			await indexer.fullLoginInit({ user })
			verify(contactIndexer.indexFullContactList())
		})

		o.test("When init() is called with a fresh db and contacts are not yet indexed, they will be indexed and not downloaded", async function () {
			when(contactIndexer.areContactsIndexed()).thenResolve(false)
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()
			const cacheInfo: CacheInfo = {
				isPersistent: true,
				isNewOfflineDb: true,
				databaseKey: new Uint8Array([1, 2, 3]),
			}

			when(keyLoaderFacade.getCurrentSymUserGroupKey()).thenReturn(userGroupKey)
			await indexer.fullLoginInit({ user })

			verify(contactIndexer.indexFullContactList())
			verify(entityClient.loadAll(ContactTypeRef, contactList.contacts), { times: 0 })
		})

		o.test("When init() is called with a fresh db and the cache is not persisted the indexing is not enabled", async function () {
			when(contactIndexer.areContactsIndexed()).thenResolve(true)
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()
			const cacheInfo: CacheInfo = {
				isPersistent: false,
				isNewOfflineDb: true,
				databaseKey: new Uint8Array([1, 2, 3]),
			}

			when(keyLoaderFacade.getCurrentSymUserGroupKey()).thenReturn(userGroupKey)

			await indexer.fullLoginInit({ user })
		})
	})
	o.spec("enable/disable mailIndexing", function () {
		let indexer: IndexedDbIndexer
		const userGroupId = "user-group-id"
		let user = createTestEntity(UserTypeRef, {
			userGroup: createTestEntity(GroupMembershipTypeRef, {
				group: userGroupId,
				groupType: GroupType.User,
			}),
		})
		let userGroupKey: VersionedKey

		o.beforeEach(async function () {
			userGroupKey = freshVersioned(symmetricCipherUtils.aes256RandomKey())
			when(contactIndexer.areContactsIndexed()).thenResolve(true)
			// for initial init
			when(keyLoaderFacade.getCurrentSymUserGroupKey()).thenReturn(userGroupKey)
			// for re-init
			when(keyLoaderFacade.loadSymUserGroupKey(0)).thenResolve(userGroupKey.object)
			when(mailIndexer.doInitialMailIndexing(matchers.anything())).thenResolve()
			when(mailIndexer.indexMailboxes(matchers.anything(), matchers.anything())).thenResolve()
			indexer = indexerTemplate
			const t = await idbStub.createTransaction()
			t.put(GroupDataOS, userGroupId, { groupType: GroupType.User })

			await indexer.fullLoginInit({ user })
		})

		o.spec("enableMailIndexing", function () {
			o.test("when was actually enabled it does initial mail indexing", async function () {
				when(mailIndexer.enableMailIndexing()).thenResolve(true)
				await indexer.enableMailIndexing()
				verify(mailIndexer.enableMailIndexing())
				verify(mailIndexer.doInitialMailIndexing(user))
			})

			o.test("does not process events while doing initial indexing", async function () {
				when(mailIndexer.enableMailIndexing()).thenResolve(true)

				// to manually control when initial indexing is done
				const initialIndexingDone = defer<void>()
				// to listen until initial indexing is called
				const initialIndexingCalled = defer<void>()
				when(mailIndexer.doInitialMailIndexing(user)).thenDo(() => {
					initialIndexingCalled.resolve()
					return initialIndexingDone.promise
				})

				// do wait until process will be called on mail indexer
				const processDeferred = defer<void>()
				const updates: EntityUpdateData[] = [
					{
						typeRef: MailTypeRef,
						instanceId: "instanceId",
						instanceListId: "instanceListId",
						operation: OperationType.CREATE,
						...noPatchesAndInstance,
					},
				]
				when(mailIndexer.onEntityUpdatesReceived(updates)).thenDo(() => processDeferred.resolve())
				indexer.enableMailIndexing()

				await initialIndexingCalled.promise
				// dispatch an event while initial indexing is running and see that it is not immediately processed
				await indexer.onEntityUpdatesReceived(updates, "batchId", userGroupId, true)
				// not processed yet
				verify(mailIndexer.onEntityUpdatesReceived(matchers.anything()), { times: 0 })

				// allow initial indexing to finish
				initialIndexingDone.resolve()
				// wait until process callback is called
				await processDeferred.promise
				verify(mailIndexer.onEntityUpdatesReceived(updates))
				verify(mailIndexer.doInitialMailIndexing(user))
			})

			o.test("does not process events while extending mail Index", async function () {
				when(mailIndexer.enableMailIndexing()).thenResolve(true)

				const time = new Date("2022-03-31T14:12:00.244Z")
				// to manually control when extending mail indexing is done
				const extendMailIndexingDone = defer<void>()
				const extendingMailIndexingCalled = defer<void>()
				when(mailIndexer.extendIndexIfNeeded(user, time.getTime())).thenDo(() => {
					extendingMailIndexingCalled.resolve()
					return extendMailIndexingDone.promise
				})

				// do wait until process will be called on extending mail indexer
				const processDeferred = defer<void>()
				const updates: EntityUpdateData[] = [
					{
						typeRef: MailTypeRef,
						instanceId: "instanceId",
						instanceListId: "instanceListId",
						operation: OperationType.CREATE,
						...noPatchesAndInstance,
					},
				]
				when(mailIndexer.onEntityUpdatesReceived(updates)).thenDo(() => processDeferred.resolve())
				indexer.extendMailIndex(time.getTime())

				await extendingMailIndexingCalled.promise
				await indexer.onEntityUpdatesReceived(updates, "batchId", userGroupId, true)
				// not processed yet
				verify(mailIndexer.onEntityUpdatesReceived(matchers.anything()), { times: 0 })

				// allow extending indexing to finish
				extendMailIndexingDone.resolve()
				// wait until process callback is called
				await processDeferred.promise
				verify(mailIndexer.onEntityUpdatesReceived(updates))
				verify(mailIndexer.extendIndexIfNeeded(user, time.getTime()))
			})

			o.test("when was already enabled it does nothing", async function () {
				when(mailIndexer.enableMailIndexing()).thenResolve(false)
				await indexer.enableMailIndexing()
				verify(mailIndexer.enableMailIndexing())
				verify(mailIndexer.doInitialMailIndexing(matchers.anything()), { times: 0 })
			})
		})

		o.spec("disableMailIndexing", function () {
			o.test("when not stopped processing", async function () {
				verify(mailIndexer.init(user), { times: 1 }) // one was from the initial init
				when(core.isStoppedProcessing()).thenReturn(false)

				await indexer.disableMailIndexing()
				verify(core.isStoppedProcessing())
				verify(mailIndexer.cancelMailIndexing())
				verify(dbWithStub.dbFacade.deleteDatabase(elementIdToId(user._id)))

				verify(mailIndexer.init(user), { times: 2 }) // +1 when disableMailIndexing was called
			})
			o.test("when stopped processing", async function () {
				verify(mailIndexer.init(user), { times: 1 }) // one was from the initial init
				when(core.isStoppedProcessing()).thenReturn(true)

				await indexer.disableMailIndexing()
				verify(core.isStoppedProcessing())
				verify(mailIndexer.cancelMailIndexing(), { times: 0 })
				verify(dbWithStub.dbFacade.deleteDatabase(matchers.anything()), { times: 0 })

				verify(mailIndexer.init(matchers.anything()), { times: 1 }) // no additional calls
			})
		})
	})
	o.test("when deleteIndex", async function () {
		const userId = "user-Id"
		const queue = indexerTemplate.eventQueue
		queue.pause = func<EventQueue["pause"]>()
		queue.waitForEmptyQueue = func<EventQueue["waitForEmptyQueue"]>()
		const queueWaitCalled = defer<void>()
		const queueWaitDone = defer<void>()
		when(queue.waitForEmptyQueue()).thenDo(() => {
			queueWaitCalled.resolve()
			return queueWaitDone.promise
		})

		const deletePromise = indexerTemplate.deleteIndex(userId)
		await queueWaitCalled
		verify(queue.pause())
		verify(mailIndexer.cancelMailIndexing())
		verify(core.stopProcessing())
		o.check(idbStub.deleted).equals(false)
		queueWaitDone.resolve()
		await deletePromise
		o.check(idbStub.deleted).equals(true)
	})

	o.test("when cancel Indexing", function () {
		const queue = indexerTemplate.eventQueue
		queue.resume = func<EventQueue["resume"]>()
		indexerTemplate.cancelMailIndexing(MailIndexingAbortReason.UserCancelled)
		verify(mailIndexer.cancelMailIndexing(MailIndexingAbortReason.UserCancelled))
		verify(queue.resume())
	})

	o.test("_stopProcessing", async function () {
		const queue = indexerTemplate.eventQueue
		queue.waitForEmptyQueue = func<EventQueue["waitForEmptyQueue"]>()

		const queueEmptyPromise = defer<void>()
		when(queue.waitForEmptyQueue()).thenReturn(queueEmptyPromise.promise)

		let processingStopped = false
		const stopProcessingPromise = indexerTemplate._stopProcessing()
		verify(core.stopProcessing())
		verify(mailIndexer.cancelMailIndexing())

		stopProcessingPromise.then(() => {
			processingStopped = true
		})
		o.check(processingStopped).equals(false)
		queueEmptyPromise.resolve()
		await stopProcessingPromise
		o.check(processingStopped).equals(true)
	})
})
