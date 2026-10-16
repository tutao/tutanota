import o from "@tutao/otest"
import {
	IndexedGroupData,
	OfflineStoragePersistence,
	SearchTableDefinitions,
} from "../../../../../src/applications/mail-app/workerUtils/index/OfflineStoragePersistence"
import { SqlCipherFacade } from "../../../../../src/app-kit/native-bridge/common/generatedipc/types/SqlCipherFacade.js"
import { DesktopSqlCipher } from "../../../../../src/applications/common/desktop/db/DesktopSqlCipher"
import { assertNotNull, stringToUtf8Uint8Array, typedValues, uint8ArrayToBase64 } from "../../../../../src/platform-kit/utils"
import { untagSqlObject, untagSqlValue } from "../../../../../src/app-kit/local-store/SqlValue"
import { sql } from "../../../../../src/app-kit/local-store/Sql"
import { GENERATED_MAX_ID, getElementId, getListId, getTypeString, ListElementEntity, serverToLocalIdEncoding } from "../../../../../src/platform-kit/meta"
import { createTestEntity, makePopulatedClientModelInfo } from "../../../TestUtils"
import { object } from "testdouble"

import { CacheStorage } from "../../../../../src/app-kit/local-store/CacheStorage"
import {
	BodyTypeRef,
	ContactAddressTypeRef,
	ContactMailAddressTypeRef,
	ContactMessengerHandleTypeRef,
	ContactPhoneNumberTypeRef,
	ContactPronounsTypeRef,
	ContactRelationshipTypeRef,
	ContactSocialIdTypeRef,
	ContactTypeRef,
	ContactWebsiteTypeRef,
	FileTypeRef,
	MailAddressTypeRef,
	MailDetailsBlobTypeRef,
	MailDetailsTypeRef,
	MailTypeRef,
	RecipientsTypeRef,
} from "@tutao/entities/tutanota"
import { GroupType } from "../../../../../src/entities/sys/Utils"
import { TutanotaConstants } from "../../../../../src/platform-kit/app-env"
import { sha256Hash } from "@tutao/crypto/sha256"

const offlineDatabaseTestKey = new Uint8Array([3957386659, 354339016, 3786337319, 3366334248])

o.spec("OfflineStoragePersistence", () => {
	let persistence: OfflineStoragePersistence
	let sqlCipherFacade: SqlCipherFacade
	let cacheStorage: CacheStorage
	const userId = "my user id"

	o.beforeEach(async () => {
		sqlCipherFacade = new DesktopSqlCipher(":memory:", false)
		cacheStorage = object()
		persistence = new OfflineStoragePersistence(sqlCipherFacade)
		await sqlCipherFacade.openDb(userId, offlineDatabaseTestKey)

		// Needs to be done manually since OfflineStorage would have done this
		for (const { definition } of typedValues(SearchTableDefinitions)) {
			await sqlCipherFacade.run(definition, [])
		}

		// everything except entity data
		await sqlCipherFacade.run(
			`CREATE TABLE list_entities
             (
                 type       TEXT NOT NULL,
                 listId     TEXT NOT NULL,
                 elementId  TEXT NOT NULL,
                 ownerGroup TEXT,
                 PRIMARY KEY (type, listId, elementId)
             )
            `,
			[],
		)
	})
	o.afterEach(async () => {
		await sqlCipherFacade.closeDb()
	})

	o.spec("isMailIndexingEnabled", () => {
		o.test("on fresh db", async () => {
			o.check(await persistence.isMailIndexingEnabled()).equals(false)
		})
		o.test("when mail indexing was enabled", async () => {
			const query = `INSERT INTO search_metadata
                           VALUES ('${OfflineStoragePersistence.MAIL_INDEXING_ENABLED}', 1)`
			await sqlCipherFacade.run(query, [])
			o.check(await persistence.isMailIndexingEnabled()).equals(true)
		})
		o.test("when mail indexing was disabled", async () => {
			const query = `INSERT INTO search_metadata
                           VALUES ('${OfflineStoragePersistence.MAIL_INDEXING_ENABLED}', 0)`
			await sqlCipherFacade.run(query, [])
			o.check(await persistence.isMailIndexingEnabled()).equals(false)
		})
	})

	o.spec("areContactsIndexed", () => {
		o.test("on fresh db", async () => {
			o.check(await persistence.areContactsIndexed()).equals(false)
		})
		o.test("when contacts were indexed", async () => {
			const query = `INSERT INTO search_metadata
                           VALUES ('${OfflineStoragePersistence.CONTACTS_INDEXED}', 1)`
			await sqlCipherFacade.run(query, [])
			o.check(await persistence.areContactsIndexed()).equals(true)
		})
		o.test("when contacts were somehow unindexed", async () => {
			const query = `INSERT INTO search_metadata
                           VALUES ('${OfflineStoragePersistence.CONTACTS_INDEXED}', 0)`
			await sqlCipherFacade.run(query, [])
			o.check(await persistence.areContactsIndexed()).equals(false)
		})
	})

	o.spec("setMailIndexingEnabled", () => {
		o.test("enable indexing", async () => {
			await persistence.setMailIndexingEnabled(true)
			const query = `SELECT value
                           FROM search_metadata
                           WHERE key ='${OfflineStoragePersistence.MAIL_INDEXING_ENABLED}'`
			const record = untagSqlValue(assertNotNull(await sqlCipherFacade.get(query, [])).value)
			o.check(record).equals(1)
		})
		o.test("disable indexing", async () => {
			await persistence.setMailIndexingEnabled(false)
			const query = `SELECT value
                           FROM search_metadata
                           WHERE key ='${OfflineStoragePersistence.MAIL_INDEXING_ENABLED}'`
			const record = untagSqlValue(assertNotNull(await sqlCipherFacade.get(query, [])).value)
			o.check(record).equals(0)
		})
	})

	o.test("getIndexedGroups", async () => {
		const { mailGroupData, contactGroupData } = await prepareIndexedGroups(sqlCipherFacade)
		o.check(await persistence.getIndexedGroups()).deepEquals([mailGroupData, contactGroupData])
	})

	o.test("deleteMultipleEncryptedBlobs", async () => {
		const archiveId = "wwoww"
		const data = new Uint8Array([5, 6, 7, 8])
		const modelVersion = 123
		const mailDetailsType = getTypeString(MailDetailsBlobTypeRef)
		const fileType = getTypeString(FileTypeRef)

		{
			const { query, params } = sql`INSERT
			OR REPLACE INTO encrypted_blobs (blobId, archiveId, data, type, modelVersion) VALUES
			('blob-1', ${archiveId}, ${data}, ${mailDetailsType}, ${modelVersion}),
			('blob-2', ${archiveId}, ${data}, ${mailDetailsType}, ${modelVersion}),
			('blob-3', ${archiveId}, ${data}, ${mailDetailsType}, ${modelVersion}),
			('blob-4', ${archiveId}, ${data}, ${mailDetailsType}, ${modelVersion}),
			('blob-2', ${archiveId}, ${data}, ${fileType}, ${modelVersion}),
			('blob-3', ${archiveId}, ${data}, ${fileType}, ${modelVersion})`
			await sqlCipherFacade.run(query, params)
		}
		{
			const { query, params } = sql`SELECT blobId, type FROM encrypted_blobs`
			const rows = await sqlCipherFacade.all(query, params)
			o.check(rows.map((row) => untagSqlObject(row))).deepEquals([
				{ type: mailDetailsType, blobId: "blob-1" },
				{ type: mailDetailsType, blobId: "blob-2" },
				{ type: mailDetailsType, blobId: "blob-3" },
				{ type: mailDetailsType, blobId: "blob-4" },
				{ type: fileType, blobId: "blob-2" },
				{ type: fileType, blobId: "blob-3" },
			])
		}

		await persistence.deleteMultipleEncryptedBlobs(MailDetailsBlobTypeRef, archiveId, ["blob-2", "blob-3"])

		const { query, params } = sql`SELECT blobId, type FROM encrypted_blobs`
		const rows = await sqlCipherFacade.all(query, params)
		o.check(rows.map((row) => untagSqlObject(row))).deepEquals([
			{ type: mailDetailsType, blobId: "blob-1" },
			{ type: mailDetailsType, blobId: "blob-4" },
			{ type: fileType, blobId: "blob-2" },
			{ type: fileType, blobId: "blob-3" },
		])
	})

	o.test("clearEncryptedBlobsForType", async () => {
		for (let a = 10; a < 15; a++) {
			for (let b = 100; b < 105; b++) {
				const { query, params } = sql`INSERT
				OR REPLACE INTO encrypted_blobs (blobId, archiveId, data, type, modelVersion) VALUES (
				${`${a + b}`},
				${`${b}`},
				${new Uint8Array([1, 2, 3, 4])},
				${getTypeString(MailDetailsBlobTypeRef)},
				1337
				)`
				await sqlCipherFacade.run(query, params)
			}

			const { query, params } = sql`INSERT
				OR REPLACE INTO encrypted_blobs (blobId, archiveId, data, type, modelVersion) VALUES (
				${`${a}`},
				${"wwoww"},
				${new Uint8Array([5, 6, 7, 8])},
				${getTypeString(FileTypeRef)},
				1337
				)`
			await sqlCipherFacade.run(query, params)
		}

		{
			const { query, params } = sql`SELECT COUNT(*) as total FROM encrypted_blobs`
			const result = await sqlCipherFacade.get(query, params)
			const mailDetailsBlobsCount = untagSqlValue(assertNotNull(result)["total"]) as number
			o.check(mailDetailsBlobsCount).equals(30)
		}

		await persistence.clearEncryptedBlobsForType(MailDetailsBlobTypeRef)

		const { query, params } = sql`SELECT type FROM encrypted_blobs`
		const rows = await sqlCipherFacade.all(query, params)
		o.check(rows.length).equals(5)
		o.check(rows.every(({ type }) => untagSqlValue(type) === getTypeString(FileTypeRef))).equals(true)
	})

	o.test("getLastLoadedArchiveForType", async () => {
		const mailDetailsType = getTypeString(MailDetailsBlobTypeRef)
		const fileType = getTypeString(FileTypeRef)

		{
			const { query, params } = sql`INSERT INTO encrypted_blobs_metadata (type, archiveId, modelVersion, serverHostname)
									  VALUES (${mailDetailsType}, 'c', 123, 'blobplanet.org'),
											 (${mailDetailsType}, 'b', 123, 'blobplanet.org'),
											 (${mailDetailsType}, 'a', 123, 'blobplanet.org'),
											 (${fileType}, 'd', 123, 'blobplanet.org'),
											 (${fileType}, 'y', 123, 'blobplanet.org')`

			await sqlCipherFacade.run(query, params)
		}
		o.check(assertNotNull(await persistence.getLastLoadedArchiveForType(MailDetailsBlobTypeRef))).deepEquals({
			archiveId: "c",
			modelVersion: 123,
			serverHostname: "blobplanet.org",
		})
		o.check(assertNotNull(await persistence.getLastLoadedArchiveForType(FileTypeRef))).deepEquals({
			archiveId: "y",
			modelVersion: 123,
			serverHostname: "blobplanet.org",
		})

		{
			const { query, params } = sql`DELETE FROM encrypted_blobs_metadata WHERE archiveId = 'c'`
			await sqlCipherFacade.run(query, params)
		}
		o.check(assertNotNull(await persistence.getLastLoadedArchiveForType(MailDetailsBlobTypeRef))).deepEquals({
			archiveId: "b",
			modelVersion: 123,
			serverHostname: "blobplanet.org",
		})
	})

	o.test("getArchiveDownloadRangeHeaders", async () => {
		const archiveId = "wwoww"
		const data = new Uint8Array([5, 6, 7, 8])
		const mailDetailsType = getTypeString(MailDetailsBlobTypeRef)
		const fileType = getTypeString(FileTypeRef)

		{
			const { query, params } = sql`INSERT
			OR REPLACE INTO encrypted_blobs (blobId, archiveId, data, type, modelVersion) VALUES
			('blob-2', ${archiveId}, ${data}, ${mailDetailsType}, 123),
			('blob-1', ${archiveId}, ${data}, ${mailDetailsType}, 123),
			('blob-5', ${archiveId}, ${data}, ${mailDetailsType}, 124),
			('blob-3', ${archiveId}, ${data}, ${mailDetailsType}, 123),
			('blob-4', ${archiveId}, ${data}, ${mailDetailsType}, 124),
			('blob-6', ${archiveId}, ${data}, ${fileType}, 123),
			('blob-7', ${archiveId}, ${data}, ${fileType}, 123)`

			await sqlCipherFacade.run(query, params)
		}

		// non-cached archive
		o.check(await persistence.getArchiveDownloadRangeHeaders("non-cached-archive", MailDetailsBlobTypeRef, 123)).equals(null)
		// non-cached modelVersion
		o.check(await persistence.getArchiveDownloadRangeHeaders(archiveId, MailDetailsBlobTypeRef, 125)).equals(null)
		// non-cached type
		o.check(await persistence.getArchiveDownloadRangeHeaders(archiveId, MailTypeRef, 123)).equals(null)

		// resumable archives
		o.check(await persistence.getArchiveDownloadRangeHeaders(archiveId, MailDetailsBlobTypeRef, 123)).deepEquals({
			rangeStart: 3,
			reprDigest: uint8ArrayToBase64(sha256Hash(stringToUtf8Uint8Array("blob-2blob-1blob-3"))),
		})
		o.check(await persistence.getArchiveDownloadRangeHeaders(archiveId, MailDetailsBlobTypeRef, 124)).deepEquals({
			rangeStart: 2,
			reprDigest: uint8ArrayToBase64(sha256Hash(stringToUtf8Uint8Array("blob-5blob-4"))),
		})
		o.check(await persistence.getArchiveDownloadRangeHeaders(archiveId, FileTypeRef, 123)).deepEquals({
			rangeStart: 2,
			reprDigest: uint8ArrayToBase64(sha256Hash(stringToUtf8Uint8Array("blob-6blob-7"))),
		})
	})

	o.test("addIndexedGroup", async () => {
		const mailGroupData: IndexedGroupData = {
			groupId: "mailGroup",
			type: GroupType.Mail,
			indexedTimestamp: 123456,
			lastIndexedEntityElementId: GENERATED_MAX_ID,
			lastIndexedEntityListId: GENERATED_MAX_ID,
		}
		const contactGroupData: IndexedGroupData = {
			groupId: "contactGroup",
			type: GroupType.Contact,
			indexedTimestamp: 123456,
			lastIndexedEntityElementId: GENERATED_MAX_ID,
			lastIndexedEntityListId: GENERATED_MAX_ID,
		}
		await persistence.addIndexedGroup(mailGroupData.groupId, mailGroupData.type, mailGroupData.indexedTimestamp, [GENERATED_MAX_ID, GENERATED_MAX_ID])
		await persistence.addIndexedGroup(contactGroupData.groupId, contactGroupData.type, contactGroupData.indexedTimestamp, [
			GENERATED_MAX_ID,
			GENERATED_MAX_ID,
		])

		const indexedGroups = await getAllIndexedGroups(sqlCipherFacade)
		o.check(indexedGroups).deepEquals([mailGroupData, contactGroupData])
	})

	o.test("updateIndexingTimestamp", async () => {
		const { mailGroupData, contactGroupData } = await prepareIndexedGroups(sqlCipherFacade)
		await persistence.updateIndexingTimestamp(mailGroupData.groupId, 9999)

		const indexedGroups = await getAllIndexedGroups(sqlCipherFacade)
		o.check(indexedGroups).deepEquals([{ ...mailGroupData, indexedTimestamp: 9999 }, contactGroupData])
	})

	o.test("removeIndexedGroup", async () => {
		const { mailGroupData, contactGroupData } = await prepareIndexedGroups(sqlCipherFacade)
		await persistence.removeIndexedGroup(contactGroupData.groupId)

		const indexedGroups = await getAllIndexedGroups(sqlCipherFacade)
		o.check(indexedGroups).deepEquals([mailGroupData])
	})

	o.test("updateMailLocation", async () => {
		const data = {
			mail: createTestEntity(MailTypeRef, {
				_id: ["I am a list", "z-z-z-z-z-z-z-z-z"],
				_ownerGroup: "I am a group",
				subject: "very very very important email",
				sender: createTestEntity(MailAddressTypeRef, {
					name: "I am a sender",
					address: "testtesttest@test.test",
				}),
				receivedDate: new Date(1234),
				sets: [["mySets", "myFavoriteSet"]],
			}),
			mailDetails: createTestEntity(MailDetailsTypeRef, {
				body: createTestEntity(BodyTypeRef, {
					compressedText: "I am squishy smol text!",
				}),
				recipients: createTestEntity(RecipientsTypeRef, {
					toRecipients: [],
					ccRecipients: [],
					bccRecipients: [],
				}),
			}),
			attachments: [createTestEntity(FileTypeRef)],
		}
		await fakeStoreListElementEntityInOfflineDb(sqlCipherFacade, data.mail)
		await persistence.storeMailData([data])

		const content = untagSqlObject(
			assertNotNull(
				await sqlCipherFacade.get(
					`SELECT rowid, receivedDate, sets
                     FROM content_mail_index`,
					[],
				),
			),
		)
		o.check(content.rowid).equals(1)
		o.check(content.receivedDate).equals(1234)
		o.check(content.sets).equals("myFavoriteSet")

		data.mail.sets = [["mySets", "theBestSetEver"]]
		data.mail.receivedDate = new Date(1232)
		await persistence.updateMailLocation(data.mail)

		const contentAfterUpdate = untagSqlObject(
			assertNotNull(
				await sqlCipherFacade.get(
					`SELECT rowid, receivedDate, sets
                     FROM content_mail_index`,
					[],
				),
			),
		)
		o.check(contentAfterUpdate.rowid).equals(1)
		o.check(contentAfterUpdate.receivedDate).equals(1234) // unchanged
		o.check(contentAfterUpdate.sets).equals("theBestSetEver") // changed
	})

	o.test("storeMailData", async () => {
		const data = {
			mail: createTestEntity(MailTypeRef, {
				_id: ["I am a list", "z-z-z-z-z-z-z-z-z"],
				_ownerGroup: "I am a group",
				subject: "very very very important email",
				sender: createTestEntity(MailAddressTypeRef, {
					name: "I am a sender",
					address: "testtesttest@test.test",
				}),
				receivedDate: new Date(1234),
				sets: [["mySets", "myFavoriteSet"]],
			}),
			mailDetails: createTestEntity(MailDetailsTypeRef, {
				body: createTestEntity(BodyTypeRef, {
					compressedText: "I am squishy smol text!",
				}),
				recipients: createTestEntity(RecipientsTypeRef, {
					toRecipients: [],
					ccRecipients: [],
					bccRecipients: [],
				}),
			}),
			attachments: [createTestEntity(FileTypeRef)],
		}
		await fakeStoreListElementEntityInOfflineDb(sqlCipherFacade, data.mail)
		await persistence.storeMailData([data])

		const content = untagSqlObject(
			assertNotNull(
				await sqlCipherFacade.get(
					`SELECT rowid, receivedDate, sets
                     FROM content_mail_index`,
					[],
				),
			),
		)
		o.check(content.rowid).equals(1)
		o.check(content.receivedDate).equals(1234)
		o.check(content.sets).equals("myFavoriteSet")

		const assertFound = async (what: string) => {
			const { query, params } = sql`SELECT rowid
                                        from mail_index
                                        where mail_index = ${what}`
			const search = untagSqlObject(assertNotNull(await sqlCipherFacade.get(query, params)))
			o.check(search.rowid).equals(1)
		}

		const assertNotFound = async (what: string) => {
			const { query, params } = sql`SELECT rowid
                                        from mail_index
                                        where mail_index = ${what}`
			o.check(await sqlCipherFacade.get(query, params)).equals(null)
		}

		// test that we've indexed it correctly

		await assertFound("i am smol squishy text")
		await assertFound("very important email")
		await assertFound("very squishy email")
		await assertFound("sender i am")

		await assertNotFound("i am not smol squishy text")
		await assertNotFound('"sender i am"')
		await assertNotFound("very squishyy email")
	})

	o.test("deleteMultipleMailDatas", async () => {
		const data = {
			mail: createTestEntity(MailTypeRef, {
				_id: ["I am a list", "z-z-z-z-z-z-z-z-z"],
				_ownerGroup: "I am a group",
				subject: "very very very important email",
				sender: createTestEntity(MailAddressTypeRef, {
					name: "I am a sender",
					address: "testtesttest@test.test",
				}),
				receivedDate: new Date(1234),
				sets: [["mySets", "myFavoriteSet"]],
			}),
			mailDetails: createTestEntity(MailDetailsTypeRef, {
				body: createTestEntity(BodyTypeRef, {
					compressedText: "I am squishy smol text!",
				}),
				recipients: createTestEntity(RecipientsTypeRef, {
					toRecipients: [],
					ccRecipients: [],
					bccRecipients: [],
				}),
			}),
			attachments: [],
		}
		const data2 = {
			mail: createTestEntity(MailTypeRef, {
				_id: ["I am a list", "y-y-y-y-y-y-y-y-y"],
				_ownerGroup: "I am a group",
				subject: "not so very important email",
				sender: createTestEntity(MailAddressTypeRef, {
					name: "I am a sender",
					address: "testtesttest@test.test",
				}),
				receivedDate: new Date(1234),
				sets: [["mySets", "myFavoriteSet"]],
			}),
			mailDetails: createTestEntity(MailDetailsTypeRef, {
				body: createTestEntity(BodyTypeRef, {
					compressedText: "I am squishy smol's friend!",
				}),
				recipients: createTestEntity(RecipientsTypeRef, {
					toRecipients: [],
					ccRecipients: [],
					bccRecipients: [],
				}),
			}),
			attachments: [],
		}
		await fakeStoreListElementEntityInOfflineDb(sqlCipherFacade, data.mail)
		await fakeStoreListElementEntityInOfflineDb(sqlCipherFacade, data2.mail)

		const mailIndexInsert = sql`INSERT INTO mail_index(rowid, subject, body)
                                    VALUES (${1}, ${data.mail.subject}, ${data.mailDetails.body.compressedText}),
										   (${2}, ${data2.mail.subject}, ${data2.mailDetails.body.compressedText})`
		await sqlCipherFacade.run(mailIndexInsert.query, mailIndexInsert.params)

		const contentIndexInsert = sql`INSERT INTO content_mail_index(rowid, receivedDate, sets)
                                       VALUES (${1}, ${data.mail.receivedDate.getTime()}, ${data.mail.sets[0].join("/")}),
											  (${2}, ${data2.mail.receivedDate.getTime()}, ${data2.mail.sets[0].join("/")})`
		await sqlCipherFacade.run(contentIndexInsert.query, contentIndexInsert.params)

		const contentTableSearch = `SELECT rowid
                                    FROM content_mail_index`
		const indexSearch = `SELECT rowid
                             FROM mail_index
                             WHERE mail_index = 'i am squishy'`

		o.check((await sqlCipherFacade.all(indexSearch, [])).length).equals(2)
		o.check((await sqlCipherFacade.all(contentTableSearch, [])).length).equals(2)
		await persistence.deleteMultipleMailDatas(getListId(data.mail), [getElementId(data.mail), getElementId(data2.mail)])
		o.check(await sqlCipherFacade.get(indexSearch, [])).equals(null)
		o.check(await sqlCipherFacade.get(contentTableSearch, [])).equals(null)
	})

	o.test("storeContactData", async () => {
		const contact = createTestEntity(ContactTypeRef, {
			_id: ["I am a list", "z-z-z-z-z"],
			_ownerGroup: "I am a group",
			firstName: "first name",
			lastName: "last name",
			company: "Tutao GmbH",
			role: "QA engineer",
			comment: "comment",
			nickname: "nickname",
			title: "Dr",
			middleName: "middle name",
			nameSuffix: "suffix",
			phoneticFirst: "forst",
			phoneticMiddle: "muddl",
			phoneticLast: "lasst",
			department: "testing floor",
			mailAddresses: [
				createTestEntity(ContactMailAddressTypeRef, {
					address: "address1@domain1.tld1",
				}),
				createTestEntity(ContactMailAddressTypeRef, {
					address: "address2@domain2.tld2",
				}),
			],
			phoneNumbers: [
				createTestEntity(ContactPhoneNumberTypeRef, {
					number: "12345",
				}),
				createTestEntity(ContactPhoneNumberTypeRef, {
					number: "06789",
				}),
			],
			addresses: [
				createTestEntity(ContactAddressTypeRef, {
					address: "Long Street 26",
				}),
				createTestEntity(ContactAddressTypeRef, {
					address: "Lange Straße 62",
				}),
			],
			socialIds: [
				createTestEntity(ContactSocialIdTypeRef, {
					socialId: "gamertag",
				}),
				createTestEntity(ContactSocialIdTypeRef, {
					socialId: "username",
				}),
			],
			websites: [
				createTestEntity(ContactWebsiteTypeRef, {
					url: "example.org",
				}),
				createTestEntity(ContactWebsiteTypeRef, {
					url: "tuta.com",
				}),
			],
			messengerHandles: [
				createTestEntity(ContactMessengerHandleTypeRef, {
					handle: "signal",
				}),
				createTestEntity(ContactMessengerHandleTypeRef, {
					handle: "matrix",
				}),
			],
			pronouns: [
				createTestEntity(ContactPronounsTypeRef, {
					pronouns: "they/them",
				}),
			],
			relationships: [
				createTestEntity(ContactRelationshipTypeRef, {
					type: "friend",
					person: "friend",
				}),
			],
		})

		await fakeStoreListElementEntityInOfflineDb(sqlCipherFacade, contact)
		await persistence.storeContactData([contact])

		const assertFound = async (what: string) => {
			const { query, params } = sql`SELECT rowid
                                        from contact_index
                                        where contact_index = ${what}`
			const search = untagSqlObject(assertNotNull(await sqlCipherFacade.get(query, params)))
			o.check(search.rowid).equals(1)
		}

		const assertNotFound = async (what: string) => {
			const { query, params } = sql`SELECT rowid
                                        from contact_index
                                        where contact_index = ${what}`
			o.check(await sqlCipherFacade.get(query, params)).equals(null)
		}

		await assertFound("first")
		await assertFound("last")
		await assertFound("first last")
		await assertFound("address1")
		await assertFound("address2")
		await assertFound("address1 domain1")
		await assertFound("address2 domain1")
		await assertFound("address1 tld1")
		await assertFound("tld2")
		await assertFound('"address1@domain1.tld1"')
		await assertFound('"address2@domain2.tld2"')
		await assertFound('"address2@domain2"')
		await assertFound("Tutao")
		await assertFound("engineer")
		await assertFound("comment")
		await assertFound("nickname")
		await assertFound("Dr")
		await assertFound("forst")
		await assertFound("muddl")
		await assertFound("lasst")
		await assertFound("testing floor")
		await assertFound("12345")
		await assertFound("06789")
		await assertFound("long street 26")
		await assertFound("LANGE STRAẞE 62")
		await assertFound("gamertag")
		await assertFound("username")
		await assertFound('"example.org"')
		await assertFound('"tuta.com"')
		await assertFound("signal")
		await assertFound("matrix")

		await assertNotFound("firt")
		await assertNotFound("firstlast")
		await assertNotFound("addresss")
		await assertNotFound("address1 domain")
		await assertNotFound("address1 tld3")
		await assertNotFound('"address1@domain1.tld"')
		await assertNotFound('"address1@domain2"')
		await assertNotFound('"long street 32"')
		await assertNotFound("they")
		await assertNotFound('"they/them"')
		await assertNotFound("friend")
	})

	o.test("deleteContactData", async () => {
		const contact = createTestEntity(ContactTypeRef, {
			_id: ["I am a list", "z-z-z-z-z"],
			_ownerGroup: "I am a group",
			firstName: "first name",
			lastName: "last name",
			mailAddresses: [
				createTestEntity(ContactMailAddressTypeRef, {
					address: "address1@domain1.tld1",
				}),
			],
		})
		await fakeStoreListElementEntityInOfflineDb(sqlCipherFacade, contact)

		const indexInsert = sql`INSERT INTO contact_index(rowid, firstName, lastName, mailAddresses)
                                VALUES (${1},
                                        ${contact.firstName},
                                        ${contact.lastName},
                                        ${contact.mailAddresses.map((a) => a.address).join(" ")})`
		await sqlCipherFacade.run(indexInsert.query, indexInsert.params)

		const indexSearch = `SELECT rowid
                             FROM contact_index
                             WHERE contact_index = 'first'`

		o.check(await sqlCipherFacade.get(indexSearch, [])).notEquals(null)
		await persistence.deleteContactData(contact._id)
		o.check(await sqlCipherFacade.get(indexSearch, [])).equals(null)
	})

	o.test("resetMailIndex", async () => {
		const mailGroupData: IndexedGroupData = {
			groupId: "mailGroup",
			type: GroupType.Mail,
			indexedTimestamp: 123456,
			lastIndexedEntityElementId: "lastIndexedMailElementId",
			lastIndexedEntityListId: "lastIndexedMailListId",
		}
		const contactGroupData: IndexedGroupData = {
			groupId: "contactGroup",
			type: GroupType.Contact,
			indexedTimestamp: 123456,
			lastIndexedEntityElementId: "lastIndexedContactElementId",
			lastIndexedEntityListId: "lastIndexedContactListId",
		}

		{
			const query = `INSERT INTO search_group_data
				   VALUES ('${mailGroupData.groupId}', ${mailGroupData.type},
						   ${mailGroupData.indexedTimestamp}, '${mailGroupData.lastIndexedEntityListId}',
						   '${mailGroupData.lastIndexedEntityElementId}'),
						  ('${contactGroupData.groupId}', ${contactGroupData.type},
						   ${contactGroupData.indexedTimestamp}, '${contactGroupData.lastIndexedEntityListId}',
						   '${contactGroupData.lastIndexedEntityElementId}')`
			await sqlCipherFacade.run(query, [])
		}
		const indexedGroups = await getAllIndexedGroups(sqlCipherFacade)
		o.check(indexedGroups).deepEquals([mailGroupData, contactGroupData])

		{
			const query = `INSERT INTO mail_index(rowid)
						   VALUES (1),
								  (2)`
			await sqlCipherFacade.run(query, [])
		}
		const mails = (await sqlCipherFacade.all(`SELECT rowid FROM mail_index`, [])).map(untagSqlObject)
		o.check(mails).deepEquals([{ rowid: 1 }, { rowid: 2 }])

		{
			const query = `INSERT INTO content_mail_index(rowid, sets, receivedDate)
								  VALUES (1, 'myFavoriteSet', 123456),
										 (2, 'myOtherSet', 123456)`
			await sqlCipherFacade.run(query, [])
		}
		const contents = (
			await sqlCipherFacade.all(
				`SELECT rowid, receivedDate, sets
				 FROM content_mail_index`,
				[],
			)
		).map(untagSqlObject)
		o.check(contents).deepEquals([
			{ rowid: 1, receivedDate: 123456, sets: "myFavoriteSet" },
			{ rowid: 2, receivedDate: 123456, sets: "myOtherSet" },
		])

		{
			const query = `INSERT INTO contact_index(rowid)
					 VALUES (1),
							(2)`
			await sqlCipherFacade.run(query, [])
		}
		const contacts = (
			await sqlCipherFacade.all(
				`SELECT rowid
				 FROM contact_index`,
				[],
			)
		).map(untagSqlObject)
		o.check(contacts).deepEquals([{ rowid: 1 }, { rowid: 2 }])

		await persistence.resetMailIndex()

		const indexedGroupsAfterReset = await getAllIndexedGroups(sqlCipherFacade)
		o.check(indexedGroupsAfterReset).deepEquals([
			{
				...mailGroupData,
				indexedTimestamp: TutanotaConstants.NOTHING_INDEXED_TIMESTAMP,
				lastIndexedEntityElementId: GENERATED_MAX_ID,
				lastIndexedEntityListId: GENERATED_MAX_ID,
			},
			contactGroupData,
		])

		const mailsAfterReset = await sqlCipherFacade.all(`SELECT rowid FROM mail_index`, [])
		o.check(mailsAfterReset).deepEquals([])
		const contentsAfterReset = await sqlCipherFacade.all(`SELECT rowid FROM content_mail_index`, [])
		o.check(contentsAfterReset).deepEquals([])
		const contactsAfterReset = (
			await sqlCipherFacade.all(
				`SELECT rowid
				 FROM contact_index`,
				[],
			)
		).map(untagSqlObject)
		o.check(contactsAfterReset).deepEquals([{ rowid: 1 }, { rowid: 2 }])
	})
})

async function fakeStoreListElementEntityInOfflineDb(sqlCipherFacade: SqlCipherFacade, entity: ListElementEntity) {
	const { query, params } = sql`INSERT INTO list_entities
                                VALUES (${getTypeString(entity._type)}, ${getListId(entity)},
                                        ${await getElementIdB64ExtEnsured(entity)},
                                        ${assertNotNull(entity._ownerGroup)})`
	await sqlCipherFacade.run(query, params)
}

async function getElementIdB64ExtEnsured(l: ListElementEntity) {
	const typeModel = await makePopulatedClientModelInfo().resolveClientTypeReference(l._type)
	return serverToLocalIdEncoding(typeModel, getElementId(l))
}

async function prepareIndexedGroups(sqlCipherFacade: SqlCipherFacade) {
	const mailGroupData: IndexedGroupData = {
		groupId: "mailGroup",
		type: GroupType.Mail,
		indexedTimestamp: 123456,
		lastIndexedEntityElementId: GENERATED_MAX_ID,
		lastIndexedEntityListId: GENERATED_MAX_ID,
	}
	const contactGroupData: IndexedGroupData = {
		groupId: "contactGroup",
		type: GroupType.Contact,
		indexedTimestamp: 123456,
		lastIndexedEntityElementId: GENERATED_MAX_ID,
		lastIndexedEntityListId: GENERATED_MAX_ID,
	}
	const query = `INSERT INTO search_group_data
				   VALUES ('${mailGroupData.groupId}', ${mailGroupData.type},
						   ${mailGroupData.indexedTimestamp}, '${mailGroupData.lastIndexedEntityListId}',
						   '${mailGroupData.lastIndexedEntityElementId}'),
						  ('${contactGroupData.groupId}', ${contactGroupData.type},
						   ${contactGroupData.indexedTimestamp}, '${contactGroupData.lastIndexedEntityListId}',
						   '${contactGroupData.lastIndexedEntityElementId}')`
	await sqlCipherFacade.run(query, [])
	return { mailGroupData, contactGroupData }
}

async function getAllIndexedGroups(sqlCipherFacade: SqlCipherFacade) {
	const query = `SELECT groupId,
						  CAST(groupType as TEXT) as type,
						  indexedTimestamp,
						  lastIndexedEntityListId,
						  lastIndexedEntityElementId
				   FROM search_group_data`
	const rows = await sqlCipherFacade.all(query, [])
	return rows.map(untagSqlObject).map((row) => row as unknown as IndexedGroupData)
}
