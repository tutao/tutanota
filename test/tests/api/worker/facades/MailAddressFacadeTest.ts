import o, { mapToObject, spy } from "@tutao/otest"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade.js"
import { EntityClient } from "../../../../../src/platform-kit/network/EntityClient.js"
import { matchers, object, when } from "testdouble"
import { MailAddressFacade, TokenBucket } from "../../../../../src/applications/common/api/worker/facades/lazy/MailAddressFacade.js"
import { createTestEntity } from "../../../TestUtils.js"
import { arrayEquals } from "../../../../../src/platform-kit/utils"
import { AdminKeyLoaderFacade } from "../../../../../src/platform-kit/base/base-crypto/AdminKeyLoaderFacade"
import { DateProvider } from "../../../../../src/platform-kit/utils/DateProvider"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest"
import { MailAddressPropertiesTypeRef, MailboxGroupRootTypeRef, MailboxPropertiesTypeRef } from "@tutao/entities/tutanota"
import { GroupInfoTypeRef, GroupMembershipTypeRef, MailAddressAliasTypeRef, UserTypeRef } from "@tutao/entities/sys"
import { DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, EntityRestClientLoadOptions } from "../../../../../src/platform-kit/instance-pipeline/RestClientOptions"
import { Aes128Key } from "../../../../../src/platform-kit/crypto/encryption/symmetric/AesKey"
import { idToElementId } from "../../../../../src/platform-kit/meta"
import { ReportMovedMailsType } from "../../../../../src/entities/tutanota/Utils"
import { freshVersioned } from "../../../../../src/platform-kit/crypto/CryptoUtils"

o.spec("MailAddressFacadeTest", function () {
	let userFacade: UserFacade
	let adminKeyLoaderFacade: AdminKeyLoaderFacade
	let serviceExecutor: IServiceExecutor
	let nonCachingEntityClient: EntityClient
	let dateProvider: DateProvider

	let facade: MailAddressFacade

	o.beforeEach(function () {
		userFacade = object()
		adminKeyLoaderFacade = object()
		serviceExecutor = object()
		nonCachingEntityClient = object()
		dateProvider = object()

		facade = new MailAddressFacade(userFacade, adminKeyLoaderFacade, serviceExecutor, nonCachingEntityClient, dateProvider)
	})

	o.spec("getSenderNames", function () {
		o("when there is existing MailboxProperties it returns the names", async function () {
			const mailGroupId = "mailGroupId"
			const viaUser = "viaUser"
			const mailboxPropertiesId = "mailboxPropertiesId"
			const mailboxGroupRoot = createTestEntity(MailboxGroupRootTypeRef, {
				_ownerGroup: mailGroupId,
				mailboxProperties: mailboxPropertiesId,
			})
			const mailGroupKey = freshVersioned(new Aes128Key([1, 2, 3, 4]))
			const mailboxProperties = createTestEntity(MailboxPropertiesTypeRef, {
				mailAddressProperties: [
					createTestEntity(MailAddressPropertiesTypeRef, {
						mailAddress: "a@a.com",
						senderName: "a",
					}),
					createTestEntity(MailAddressPropertiesTypeRef, {
						mailAddress: "b@b.com",
						senderName: "b",
					}),
				],
			})

			when(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(mailGroupId, viaUser)).thenResolve(mailGroupKey)
			when(adminKeyLoaderFacade.getGroupKeyViaUser(mailGroupId, mailGroupKey.version, viaUser)).thenResolve(mailGroupKey.object)
			when(nonCachingEntityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(mailboxGroupRoot)
			when(
				nonCachingEntityClient.load(
					MailboxPropertiesTypeRef,
					idToElementId(mailboxPropertiesId),
					matchers.argThat(async (opts: EntityRestClientLoadOptions) => {
						const providedMailGroupKey = await opts.ownerKeyProvider!(mailGroupKey.version)
						return arrayEquals(mailGroupKey.object.bits, providedMailGroupKey.bits)
					}),
				),
			).thenResolve(mailboxProperties)

			const result = await facade.getSenderNames(mailGroupId, viaUser)
			o(mapToObject(result)).deepEquals({
				"a@a.com": "a",
				"b@b.com": "b",
			})
		})

		o("when there's no existing MailboxProperties it creates and returns one", async function () {
			const mailGroupId = "mailGroupId"
			const viaUser = "viaUser"
			const mailboxPropertiesId = "mailboxProeprtiesId"
			const mailboxGroupRoot = createTestEntity(MailboxGroupRootTypeRef, {
				_ownerGroup: mailGroupId,
				mailboxProperties: null,
			})
			const mailGroupKey = freshVersioned(new Aes128Key([1, 2, 3, 4]))
			const mailboxProperties = createTestEntity(MailboxPropertiesTypeRef, {
				_id: idToElementId(mailboxPropertiesId),
				_ownerGroup: mailGroupId,
				reportMovedMails: ReportMovedMailsType.ALWAYS_ASK,
				mailAddressProperties: [],
			})
			const userGroupInfoId: IdTuple = ["groupInfoListId", "groupInfoId"]
			const user = createTestEntity(UserTypeRef, {
				_id: idToElementId(viaUser),
				userGroup: createTestEntity(GroupMembershipTypeRef, {
					groupInfo: userGroupInfoId,
				}),
			})
			const userGroupInfo = createTestEntity(GroupInfoTypeRef, {
				_id: userGroupInfoId,
				name: "User name",
				mailAddress: "primary@example.com",
				mailAddressAliases: [
					createTestEntity(MailAddressAliasTypeRef, {
						mailAddress: "a@a.com",
						enabled: true,
					}),
				],
			})

			when(nonCachingEntityClient.load(UserTypeRef, idToElementId(viaUser))).thenResolve(user)
			when(nonCachingEntityClient.load(GroupInfoTypeRef, userGroupInfoId)).thenResolve(userGroupInfo)
			when(adminKeyLoaderFacade.getCurrentGroupKeyViaUser(mailGroupId, viaUser)).thenResolve(mailGroupKey)
			when(adminKeyLoaderFacade.getGroupKeyViaUser(mailGroupId, mailGroupKey.version, viaUser)).thenResolve(mailGroupKey.object)
			when(nonCachingEntityClient.load(MailboxGroupRootTypeRef, idToElementId(mailGroupId))).thenResolve(mailboxGroupRoot)
			when(
				nonCachingEntityClient.setup(null, matchers.anything(), matchers.anything(), {
					...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS,
					ownerKey: mailGroupKey,
				}),
			).thenResolve(mailboxPropertiesId)
			when(
				nonCachingEntityClient.load(
					MailboxPropertiesTypeRef,
					idToElementId(mailboxPropertiesId),
					matchers.argThat(async (opts: EntityRestClientLoadOptions) => {
						const providedMailGroupKey = await opts.ownerKeyProvider!(mailGroupKey.version)
						return arrayEquals(mailGroupKey.object.bits, providedMailGroupKey.bits)
					}),
				),
			).thenResolve(mailboxProperties)

			const result = await facade.getSenderNames(mailGroupId, viaUser)

			o(mapToObject(result)).deepEquals({
				"primary@example.com": "User name",
				"a@a.com": "User name",
			})
		})
	})
})

o.spec("TokenBucket", function () {
	let delay: (ms: number) => Promise<void>
	let dateProvider: DateProvider

	o.beforeEach(function () {
		delay = spy(() => Promise.resolve())
		dateProvider = object()
	})

	o("burst limited to maxTokens, then waits for next token", async function () {
		when(dateProvider.now()).thenReturn(0, 10, 20, 30)
		const bucket = new TokenBucket(2, 2, 200, delay, dateProvider)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(1)
		o.check(delay.args).deepEquals([180])
	})

	o("long delay before first request also limits burst to maxTokens, then waits", async function () {
		when(dateProvider.now()).thenReturn(1000, 1010, 1020, 1030)
		const bucket = new TokenBucket(2, 2, 200, delay, dateProvider)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(1)
		o.check(delay.args).deepEquals([180])
	})

	o("burst, then long pause allows another burst of at most maxTokens", async function () {
		when(dateProvider.now()).thenReturn(0, 10, 20)
		const bucket = new TokenBucket(2, 2, 200, delay, dateProvider)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)

		when(dateProvider.now()).thenReturn(1000, 1010)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)

		when(dateProvider.now()).thenReturn(1050)
		await bucket.nextToken()
		o.check(delay.callCount).equals(1)
		o.check(delay.args).deepEquals([150])
	})

	o("after exhausting the bucket and waiting, a second burst is allowed", async function () {
		when(dateProvider.now()).thenReturn(0, 10, 20, 30)
		const bucket = new TokenBucket(2, 2, 200, delay, dateProvider)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(1)
		o.check(delay.args).deepEquals([180])

		when(dateProvider.now()).thenReturn(1000, 1010)
		await bucket.nextToken()
		o.check(delay.callCount).equals(1)
		await bucket.nextToken()
		o.check(delay.callCount).equals(1)

		when(dateProvider.now()).thenReturn(1050)
		await bucket.nextToken()
		o.check(delay.callCount).equals(2)
		o.check(delay.args).deepEquals([150])
	})

	o("if another request for a token comes in while waiting, it replaces the old one", async function () {
		when(dateProvider.now()).thenReturn(0, 10, 20, 30, 40)
		const bucket = new TokenBucket(2, 2, 200, delay, dateProvider)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		const p1 = bucket.nextToken()
		o.check(delay.callCount).equals(1)
		o.check(delay.args).deepEquals([180])
		const p2 = bucket.nextToken()
		o.check(delay.callCount).equals(2)
		o.check(delay.args).deepEquals([170])

		const [res1, res2] = await Promise.all([p1, p2])
		o.check(res1).equals(false)
		o.check(res2).equals(true)
	})

	o("if another request for a token comes in simultaneously, only one gets served", async function () {
		when(dateProvider.now()).thenReturn(0, 10, 20, 30, 30)
		const bucket = new TokenBucket(2, 2, 200, delay, dateProvider)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		await bucket.nextToken()
		o.check(delay.callCount).equals(0)
		const p1 = bucket.nextToken()
		o.check(delay.callCount).equals(1)
		o.check(delay.args).deepEquals([180])
		const p2 = bucket.nextToken()
		o.check(delay.callCount).equals(2)
		o.check(delay.args).deepEquals([180])

		const [res1, res2] = await Promise.all([p1, p2])
		o.check(res1).equals(false)
		o.check(res2).equals(true)
	})
})
