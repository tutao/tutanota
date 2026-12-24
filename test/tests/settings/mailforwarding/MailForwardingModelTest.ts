import o, { assertThrows } from "@tutao/otest"
import { matchers, object, verify, when } from "testdouble"
import {
	createMailForwardingDeleteIn,
	createMailForwardingPostIn,
	createMailForwardingPostOut,
	createMailForwardingPutIn,
	createMailForwardingVerificationPostIn,
	createMailForwardingVerificationPostOut,
	createMailForwardingVerificationPutIn,
	createMailForwardingVerificationPutOut,
	MailboxGroupRoot,
	MailboxGroupRootTypeRef,
	MailForwardingRule,
	MailForwardingRuleTypeRef,
	MailForwardingService_DELETE,
	MailForwardingService_POST,
	MailForwardingService_PUT,
	MailForwardingVerificationService_POST,
	MailForwardingVerificationService_PUT,
} from "@tutao/entities/tutanota"
import {
	CustomerInfo,
	CustomerInfoTypeRef,
	CustomerServerProperties,
	CustomerServerPropertiesTypeRef,
	CustomerTypeRef,
	DomainInfo,
	DomainInfoTypeRef,
	GroupInfo,
	GroupInfoTypeRef,
	MailAddressAliasTypeRef,
} from "@tutao/entities/sys"
import { MailForwardingRuleOrigin, MailForwardingRuleStatus, MailForwardingVerificationResult } from "../../../../src/entities/tutanota/Utils.js"
import { EntityClient } from "../../../../src/platform-kit/network/EntityClient.js"
import { IServiceExecutor } from "../../../../src/platform-kit/network/ServiceRequest.js"
import { CustomerFacade } from "../../../../src/applications/common/api/worker/facades/lazy/CustomerFacade.js"
import { LoginController } from "../../../../src/applications/common/api/main/LoginController.js"
import { UserController } from "../../../../src/applications/common/api/main/UserController.js"
import { EventController } from "../../../../src/applications/common/api/main/EventController.js"
import {
	getMailForwardingRuleSourceAddress,
	MailForwardingMailboxTarget,
	MailForwardingModel,
} from "../../../../src/applications/common/settings/mailforwarding/MailForwardingModel.js"
import { createTestEntity } from "../../TestUtils.js"
import { idToElementId, OperationType } from "../../../../src/platform-kit/meta"
import { stringToBase64UrlCustomId } from "../../../../src/platform-kit/utils"
import { ProgrammingError } from "../../../../src/platform-kit/app-env"
import { NotAuthorizedError } from "../../../../src/platform-kit/rest-client/error"
import { CryptoError } from "../../../../src/platform-kit/crypto/error"
import { EntityUpdateData, EntityUpdatesListener } from "../../../../src/platform-kit/instance-pipeline/utils/EntityUpdateUtils"

const MAIL_GROUP_ID: Id = "mail-group-1"
const FORWARDING_RULES_LIST_ID: Id = "forwarding-list-1"
const USER_ID: Id = "user-1"
const ADMIN_ID: Id = "admin-1"
const CSP_ID: Id = "csp-1"

function makeRule(sourceAddress: string, overrides: Partial<MailForwardingRule> = {}): MailForwardingRule {
	return createTestEntity(MailForwardingRuleTypeRef, {
		_id: [FORWARDING_RULES_LIST_ID, stringToBase64UrlCustomId(sourceAddress)],
		targetAddress: "external@example.com",
		status: MailForwardingRuleStatus.ACTIVE,
		keepCopy: true,
		verificationCode: null,
		verificationExpiry: null,
		failedVerificationAttempts: "0",
		lastVerificationSentAt: null,
		createdBy: USER_ID,
		...overrides,
	})
}

function makeDomainInfo(domain: string, whitelabelConfig: Id | null = null): DomainInfo {
	return createTestEntity(DomainInfoTypeRef, {
		domain,
		whitelabelConfig,
		catchAllMailGroup: null,
	})
}

function makeCustomerInfo(domainInfos: DomainInfo[] = [makeDomainInfo("custom.org"), makeDomainInfo("login.custom.org", "wl-1")]): CustomerInfo {
	return createTestEntity(CustomerInfoTypeRef, {
		domainInfos,
	})
}

function makeGroupInfo(primary: string, aliases: Array<{ address: string; enabled: boolean }> = []): GroupInfo {
	return createTestEntity(GroupInfoTypeRef, {
		_id: ["group-info-list", "group-info-1"],
		group: MAIL_GROUP_ID,
		mailAddress: primary,
		deleted: null,
		mailAddressAliases: aliases.map(({ address, enabled }) =>
			createTestEntity(MailAddressAliasTypeRef, {
				mailAddress: address,
				enabled,
			}),
		),
	})
}

o.spec("MailForwardingModel", function () {
	let entityClient: EntityClient
	let serviceExecutor: IServiceExecutor
	let customerFacade: CustomerFacade
	let logins: LoginController
	let userController: UserController
	let eventController: EventController
	let capturedListener: EntityUpdatesListener | null
	let redrawCount: number

	function createModel(options: { callerIsAdmin: boolean; ownerUserId?: Id | null; ownerIsAdmin?: boolean; groupInfo?: GroupInfo }): MailForwardingModel {
		when(userController.isGlobalAdmin()).thenReturn(options.callerIsAdmin)
		const target: MailForwardingMailboxTarget = {
			mailGroupId: MAIL_GROUP_ID,
			groupInfo:
				options.groupInfo ??
				makeGroupInfo("primary@tuta.com", [
					{ address: "alias1@tuta.com", enabled: true },
					{ address: "disabled@tuta.com", enabled: false },
					{ address: "info@custom.org", enabled: true },
					{ address: "sales@custom.org", enabled: true },
					{ address: "disabled@custom.org", enabled: false },
				]),
			ownerUserId: options.ownerUserId !== undefined ? options.ownerUserId : USER_ID,
			ownerIsAdmin: options.ownerIsAdmin ?? false,
		}
		return new MailForwardingModel(entityClient, serviceExecutor, customerFacade, logins, eventController, target, () => {
			redrawCount++
		})
	}

	function stubMailboxAndPolicy(options: {
		rules: MailForwardingRule[] | null
		allowUserMailForwarding: boolean | null
		callerIsAdmin?: boolean
		domainInfos?: DomainInfo[]
	}): void {
		const mailboxGroupRoot: MailboxGroupRoot = createTestEntity(MailboxGroupRootTypeRef, {
			_id: idToElementId(MAIL_GROUP_ID),
			mailForwardingRules: options.rules != null ? FORWARDING_RULES_LIST_ID : null,
		})
		when(entityClient.load(MailboxGroupRootTypeRef, idToElementId(MAIL_GROUP_ID))).thenResolve(mailboxGroupRoot)
		if (options.rules != null) {
			when(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID)).thenResolve(options.rules)
		}

		const csp: CustomerServerProperties = createTestEntity(CustomerServerPropertiesTypeRef, {
			_id: idToElementId(CSP_ID),
			allowUserMailForwarding: options.allowUserMailForwarding,
		})
		when(customerFacade.loadCustomerServerProperties()).thenResolve(csp)
		when(userController.reloadCustomer()).thenResolve(
			createTestEntity(CustomerTypeRef, {
				serverProperties: CSP_ID,
			}),
		)
		when(userController.loadCustomerInfo()).thenResolve(makeCustomerInfo(options.domainInfos))
		when(entityClient.load(CustomerServerPropertiesTypeRef, idToElementId(CSP_ID))).thenResolve(csp)
	}

	o.beforeEach(function () {
		entityClient = object<EntityClient>()
		serviceExecutor = object<IServiceExecutor>()
		customerFacade = object<CustomerFacade>()
		logins = object<LoginController>()
		userController = object<UserController>()
		eventController = object<EventController>()
		capturedListener = null
		redrawCount = 0

		when(logins.getUserController()).thenReturn(userController)
		when(eventController.addEntityUpdatesListener(matchers.anything())).thenDo((listener: EntityUpdatesListener) => {
			capturedListener = listener
		})
	})

	o.spec("loading & source addresses", function () {
		o("handles unmigrated null mailForwardingRules gracefully and filters eligible sources to active custom domains", async function () {
			stubMailboxAndPolicy({ rules: null, allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: true, ownerIsAdmin: true })

			await model.init()

			o(model.isLoaded).equals(true)
			o(model.rules).deepEquals([])
			o(model.getEnabledSourceAddresses()).deepEquals(["info@custom.org", "sales@custom.org"])
			o(model.getAvailableSourceAddresses()).deepEquals(["info@custom.org", "sales@custom.org"])
			verify(entityClient.loadAll(MailForwardingRuleTypeRef, matchers.anything()), { times: 0 })
		})

		o("excludes all built-in Tuta domains, whitelabel domains, and inactive domains from eligible forwarding sources", async function () {
			stubMailboxAndPolicy({
				rules: [],
				allowUserMailForwarding: true,
				domainInfos: [makeDomainInfo("custom.org"), makeDomainInfo("login.custom.org", "wl-1")],
			})
			const groupInfo = makeGroupInfo("owner@custom.org", [
				{ address: "a@tuta.com", enabled: true },
				{ address: "b@tutamail.com", enabled: true },
				{ address: "c@tuta.io", enabled: true },
				{ address: "d@tutanota.com", enabled: true },
				{ address: "e@tutanota.de", enabled: true },
				{ address: "f@keemail.me", enabled: true },
				{ address: "wl@login.custom.org", enabled: true },
				{ address: "removed@old-domain.org", enabled: true },
				{ address: "off@custom.org", enabled: false },
				{ address: "support@custom.org", enabled: true },
			])
			const model = createModel({ callerIsAdmin: true, groupInfo })
			await model.init()

			o(model.getEnabledSourceAddresses()).deepEquals(["owner@custom.org", "support@custom.org"])
			o(model.getAvailableSourceAddresses()).deepEquals(["owner@custom.org", "support@custom.org"])
			o(model.canCreateRuleForAddress("owner@custom.org")).equals(true)
			o(model.canCreateRuleForAddress("support@custom.org")).equals(true)
			o(model.canCreateRuleForAddress("a@tuta.com")).equals(false)
			o(model.canCreateRuleForAddress("b@tutamail.com")).equals(false)
			o(model.canCreateRuleForAddress("wl@login.custom.org")).equals(false)
			o(model.canCreateRuleForAddress("removed@old-domain.org")).equals(false)
			o(model.canCreateRuleForAddress("off@custom.org")).equals(false)
		})

		o("disables rule creation when mailbox has only built-in Tuta addresses while keeping existing Tuta rules visible and deletable", async function () {
			const legacyTutaRule = makeRule("primary@tuta.com", { createdBy: ADMIN_ID })
			stubMailboxAndPolicy({
				rules: [legacyTutaRule],
				allowUserMailForwarding: true,
				domainInfos: [],
			})
			const groupInfo = makeGroupInfo("primary@tuta.com", [{ address: "alias@tutanota.de", enabled: true }])
			const model = createModel({ callerIsAdmin: true, groupInfo })
			await model.init()

			o(model.getEnabledSourceAddresses()).deepEquals([])
			o(model.getAvailableSourceAddresses()).deepEquals([])
			o(model.hasEnabledSourceAddresses()).equals(false)
			o(model.canCreateRule()).equals(false)
			o(model.canCreateRuleForAddress("primary@tuta.com")).equals(false)
			o(model.canCreateRuleForAddress("alias@tutanota.de")).equals(false)
			// Existing rule remains visible and deletable
			o(model.rules.map(getMailForwardingRuleSourceAddress)).deepEquals(["primary@tuta.com"])
			o(model.getRuleBySourceAddress("primary@tuta.com")).equals(legacyTutaRule)
			o(model.canDeleteRule(legacyTutaRule)).equals(true)
		})

		o("loads and sorts rules by decoded source address and filters available custom-domain aliases", async function () {
			const ruleSales = makeRule("sales@custom.org", { createdBy: USER_ID })
			const ruleInfo = makeRule("info@custom.org", { createdBy: ADMIN_ID })
			stubMailboxAndPolicy({ rules: [ruleSales, ruleInfo], allowUserMailForwarding: true })

			const model = createModel({ callerIsAdmin: false, ownerIsAdmin: false })
			await model.init()

			o(model.rules.map(getMailForwardingRuleSourceAddress)).deepEquals(["info@custom.org", "sales@custom.org"])
			o(model.hasEnabledSourceAddresses()).equals(true)
			o(model.getAvailableSourceAddresses()).deepEquals([])
			o(model.canCreateRule()).equals(false)
		})

		o("treats null allowUserMailForwarding as false", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: null })
			const model = createModel({ callerIsAdmin: true })
			await model.init()

			o(model.allowUserMailForwarding).equals(false)
		})

		o("non-admin falls back to allowUserMailForwarding=false if CustomerServerProperties throws NotAuthorizedError", async function () {
			const mailboxGroupRoot = createTestEntity(MailboxGroupRootTypeRef, {
				_id: idToElementId(MAIL_GROUP_ID),
				mailForwardingRules: null,
			})
			when(entityClient.load(MailboxGroupRootTypeRef, idToElementId(MAIL_GROUP_ID))).thenResolve(mailboxGroupRoot)
			when(userController.reloadCustomer()).thenResolve(createTestEntity(CustomerTypeRef, { serverProperties: CSP_ID }))
			when(userController.loadCustomerInfo()).thenResolve(makeCustomerInfo())
			when(entityClient.load(CustomerServerPropertiesTypeRef, idToElementId(CSP_ID))).thenDo(() => Promise.reject(new NotAuthorizedError("forbidden")))

			const model = createModel({ callerIsAdmin: false })
			await model.init()
			o(model.allowUserMailForwarding).equals(false)
		})

		o("non-admin falls back to allowUserMailForwarding=false if CustomerServerProperties throws CryptoError", async function () {
			const mailboxGroupRoot = createTestEntity(MailboxGroupRootTypeRef, {
				_id: idToElementId(MAIL_GROUP_ID),
				mailForwardingRules: null,
			})
			when(entityClient.load(MailboxGroupRootTypeRef, idToElementId(MAIL_GROUP_ID))).thenResolve(mailboxGroupRoot)
			when(userController.reloadCustomer()).thenResolve(createTestEntity(CustomerTypeRef, { serverProperties: CSP_ID }))
			when(userController.loadCustomerInfo()).thenResolve(makeCustomerInfo())
			when(entityClient.load(CustomerServerPropertiesTypeRef, idToElementId(CSP_ID))).thenDo(() => Promise.reject(new CryptoError("no admin key")))

			const model = createModel({ callerIsAdmin: false })
			await model.init()
			o(model.allowUserMailForwarding).equals(false)
		})
	})

	o.spec("CRUD operations", function () {
		o("createRule calls POST, reloads list, caches nextResendAt, and returns created rule", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			const nextResendAt = new Date(1_700_000_060_000)
			const createdRule = makeRule("primary@tuta.com", {
				targetAddress: "dest@external.org",
				status: MailForwardingRuleStatus.PENDING,
				keepCopy: true,
			})

			when(
				serviceExecutor.execute(
					MailForwardingService_POST,
					createMailForwardingPostIn({
						sourceAddress: "primary@tuta.com",
						targetAddress: "dest@external.org",
						keepCopy: true,
					}),
					null,
				),
			).thenResolve(
				createMailForwardingPostOut({
					mailForwardingRule: createdRule._id,
					nextResendAt,
				}),
			)
			when(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID)).thenResolve([createdRule])

			const result = await model.createRule("  Primary@Tuta.com ", " Dest@External.org ", true)

			o(result.rule._id).deepEquals(createdRule._id)
			o(result.nextResendAt.getTime()).equals(nextResendAt.getTime())
			o(model.rules.length).equals(1)
			o(model.getNextResendAt(createdRule)?.getTime()).equals(nextResendAt.getTime())
		})

		o("updateRule sends PUT and reloads list", async function () {
			const rule = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.ACTIVE, keepCopy: true })
			stubMailboxAndPolicy({ rules: [rule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			when(
				serviceExecutor.execute(
					MailForwardingService_PUT,
					createMailForwardingPutIn({
						mailForwardingRule: rule._id,
						keepCopy: false,
						enabled: false,
					}),
					null,
				),
			).thenResolve(matchers.anything())

			await model.updateRule(rule, false, false)

			verify(
				serviceExecutor.execute(
					MailForwardingService_PUT,
					createMailForwardingPutIn({
						mailForwardingRule: rule._id,
						keepCopy: false,
						enabled: false,
					}),
					null,
				),
				{ times: 1 },
			)
			// 1 loadAll during init + 1 loadAll after update
			verify(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID), { times: 2 })
		})

		o("updateRule rejects enabled=true while rule is PENDING, but allows updating keepCopy", async function () {
			const pendingRule = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.PENDING, keepCopy: true })
			stubMailboxAndPolicy({ rules: [pendingRule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: true })
			await model.init()

			await assertThrows(ProgrammingError, () => model.updateRule(pendingRule, true, true))
			verify(serviceExecutor.execute(MailForwardingService_PUT, matchers.anything(), null), { times: 0 })

			await model.updateRule(pendingRule, false, null)
			verify(
				serviceExecutor.execute(
					MailForwardingService_PUT,
					createMailForwardingPutIn({
						mailForwardingRule: pendingRule._id,
						keepCopy: false,
						enabled: null,
					}),
					null,
				),
				{ times: 1 },
			)
		})

		o("deleteRule sends DELETE, clears local rule, and reloads list", async function () {
			const rule = makeRule("primary@tuta.com")
			stubMailboxAndPolicy({ rules: [rule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			when(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID)).thenResolve([])

			await model.deleteRule(rule)

			verify(
				serviceExecutor.execute(
					MailForwardingService_DELETE,
					createMailForwardingDeleteIn({
						mailForwardingRule: rule._id,
					}),
					null,
				),
				{ times: 1 },
			)
			o(model.rules).deepEquals([])
		})

		o("resendVerificationCode sends verification POST and updates expiry and cooldown", async function () {
			const rule = makeRule("primary@tuta.com", {
				status: MailForwardingRuleStatus.PENDING,
				failedVerificationAttempts: "3",
			})
			stubMailboxAndPolicy({ rules: [rule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			const verificationExpiry = new Date(1_700_000_900_000)
			const nextResendAt = new Date(1_700_000_060_000)
			when(
				serviceExecutor.execute(MailForwardingVerificationService_POST, createMailForwardingVerificationPostIn({ mailForwardingRule: rule._id }), null),
			).thenResolve(
				createMailForwardingVerificationPostOut({
					verificationExpiry,
					nextResendAt,
				}),
			)

			const out = await model.resendVerificationCode(rule)

			o(out.verificationExpiry.getTime()).equals(verificationExpiry.getTime())
			o(out.nextResendAt.getTime()).equals(nextResendAt.getTime())
			o(model.getNextResendAt(rule)?.getTime()).equals(nextResendAt.getTime())
			o(model.rules[0].verificationExpiry?.getTime()).equals(verificationExpiry.getTime())
			o(model.rules[0].failedVerificationAttempts).equals("0")
		})
	})

	o.spec("verifyCode state transitions and reload behavior", function () {
		o("VERIFIED reloads full list", async function () {
			const pendingRule = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.PENDING })
			const activeRule = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.ACTIVE })
			stubMailboxAndPolicy({ rules: [pendingRule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			when(
				serviceExecutor.execute(
					MailForwardingVerificationService_PUT,
					createMailForwardingVerificationPutIn({
						mailForwardingRule: pendingRule._id,
						verificationCode: "12345678",
					}),
					null,
				),
			).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.VERIFIED,
					remainingAttempts: null,
				}),
			)
			when(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID)).thenResolve([activeRule])

			const out = await model.verifyCode(pendingRule, " 12345678 ")

			o(out.result).equals(MailForwardingVerificationResult.VERIFIED)
			o(model.rules[0].status).equals(MailForwardingRuleStatus.ACTIVE)
			// 1 during init + 1 on VERIFIED
			verify(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID), { times: 2 })
		})

		o("LOCKED reloads full list", async function () {
			const pendingRule = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.PENDING })
			stubMailboxAndPolicy({ rules: [pendingRule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			when(
				serviceExecutor.execute(
					MailForwardingVerificationService_PUT,
					createMailForwardingVerificationPutIn({
						mailForwardingRule: pendingRule._id,
						verificationCode: "99999999",
					}),
					null,
				),
			).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.LOCKED,
					remainingAttempts: "0",
				}),
			)

			const out = await model.verifyCode(pendingRule, "99999999")

			o(out.result).equals(MailForwardingVerificationResult.LOCKED)
			// 1 during init + 1 on LOCKED
			verify(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID), { times: 2 })
		})

		o("INVALID_CODE does NOT reload full list", async function () {
			const pendingRule = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.PENDING })
			stubMailboxAndPolicy({ rules: [pendingRule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			when(
				serviceExecutor.execute(
					MailForwardingVerificationService_PUT,
					createMailForwardingVerificationPutIn({
						mailForwardingRule: pendingRule._id,
						verificationCode: "00000000",
					}),
					null,
				),
			).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.INVALID_CODE,
					remainingAttempts: "4",
				}),
			)

			const out = await model.verifyCode(pendingRule, "00000000")

			o(out.result).equals(MailForwardingVerificationResult.INVALID_CODE)
			o(out.remainingAttempts).equals("4")
			// Only 1 loadAll (from init); none triggered by INVALID_CODE
			verify(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID), { times: 1 })
		})

		o("EXPIRED does NOT reload full list", async function () {
			const pendingRule = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.PENDING })
			stubMailboxAndPolicy({ rules: [pendingRule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false })
			await model.init()

			when(
				serviceExecutor.execute(
					MailForwardingVerificationService_PUT,
					createMailForwardingVerificationPutIn({
						mailForwardingRule: pendingRule._id,
						verificationCode: "11111111",
					}),
					null,
				),
			).thenResolve(
				createMailForwardingVerificationPutOut({
					result: MailForwardingVerificationResult.EXPIRED,
					remainingAttempts: null,
				}),
			)

			const out = await model.verifyCode(pendingRule, "11111111")

			o(out.result).equals(MailForwardingVerificationResult.EXPIRED)
			// Only 1 loadAll (from init); none triggered by EXPIRED
			verify(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID), { times: 1 })
		})
	})

	o.spec("authorization matrix", function () {
		const pendingAdminRule = makeRule("a@tuta.com", { status: MailForwardingRuleStatus.PENDING, createdBy: ADMIN_ID })
		const activeAdminRule = makeRule("b@tuta.com", { status: MailForwardingRuleStatus.ACTIVE, createdBy: ADMIN_ID })
		const disabledAdminRule = makeRule("c@tuta.com", { status: MailForwardingRuleStatus.DISABLED, createdBy: ADMIN_ID })
		const missingCreatorRule = makeRule("d@tuta.com", { status: MailForwardingRuleStatus.ACTIVE, createdBy: "" })

		const pendingUserRule = makeRule("e@tuta.com", { status: MailForwardingRuleStatus.PENDING, createdBy: USER_ID })
		const activeUserRule = makeRule("f@tuta.com", { status: MailForwardingRuleStatus.ACTIVE, createdBy: USER_ID })
		const disabledUserRule = makeRule("g@tuta.com", { status: MailForwardingRuleStatus.DISABLED, createdBy: USER_ID })

		o("treats missing createdBy as ADMIN origin", async function () {
			stubMailboxAndPolicy({ rules: [missingCreatorRule], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.getRuleOrigin(missingCreatorRule)).equals(MailForwardingRuleOrigin.ADMIN)
			o(model.isManagedByAdmin(missingCreatorRule)).equals(true)
		})

		o("Admin + ADMIN origin + allowUserMailForwarding = true -> full access", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: true, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.canCreateRule()).equals(true)
			o(model.isManagedByAdmin(activeAdminRule)).equals(false)
			o(model.isBlockedByPolicy(activeAdminRule)).equals(false)
			o(model.canEditRule(activeAdminRule)).equals(true)
			o(model.canEnableRule(disabledAdminRule)).equals(true)
			o(model.canEnableRule(pendingAdminRule)).equals(false)
			o(model.canDisableRule(activeAdminRule)).equals(true)
			o(model.canVerifyRule(pendingAdminRule)).equals(true)
			o(model.canVerifyRule(activeAdminRule)).equals(false)
			o(model.canDeleteRule(activeAdminRule)).equals(true)
		})

		o("Admin + ADMIN origin + allowUserMailForwarding = false -> full access", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: false })
			const model = createModel({ callerIsAdmin: true, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.canCreateRule()).equals(true)
			o(model.isManagedByAdmin(activeAdminRule)).equals(false)
			o(model.isBlockedByPolicy(activeAdminRule)).equals(false)
			o(model.canEditRule(activeAdminRule)).equals(true)
			o(model.canEnableRule(disabledAdminRule)).equals(true)
			o(model.canDisableRule(activeAdminRule)).equals(true)
			o(model.canVerifyRule(pendingAdminRule)).equals(true)
			o(model.canDeleteRule(activeAdminRule)).equals(true)
		})

		o("Admin + USER origin + allowUserMailForwarding = true -> full access", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: true, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.isManagedByAdmin(activeUserRule)).equals(false)
			o(model.isBlockedByPolicy(activeUserRule)).equals(false)
			o(model.canEditRule(activeUserRule)).equals(true)
			o(model.canEnableRule(disabledUserRule)).equals(true)
			o(model.canDisableRule(activeUserRule)).equals(true)
			o(model.canVerifyRule(pendingUserRule)).equals(true)
			o(model.canDeleteRule(activeUserRule)).equals(true)
		})

		o(
			"Admin + USER origin + allowUserMailForwarding = false -> blocked badge; allow keepCopy/disable/delete; disallow enable & verify/resend",
			async function () {
				stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: false })
				const model = createModel({ callerIsAdmin: true, ownerUserId: USER_ID, ownerIsAdmin: false })
				await model.init()

				o(model.canCreateRule()).equals(true)
				o(model.isManagedByAdmin(activeUserRule)).equals(false)
				o(model.isBlockedByPolicy(activeUserRule)).equals(true)
				o(model.isBlockedByPolicy(pendingUserRule)).equals(true)
				o(model.canEditRule(activeUserRule)).equals(true)
				o(model.canEditRule(pendingUserRule)).equals(true)
				o(model.canDisableRule(activeUserRule)).equals(true)
				o(model.canEnableRule(disabledUserRule)).equals(false)
				o(model.canEnableRule(activeUserRule)).equals(false)
				o(model.canVerifyRule(pendingUserRule)).equals(false)
				o(model.canDeleteRule(activeUserRule)).equals(true)
				o(model.canDeleteRule(pendingUserRule)).equals(true)
			},
		)

		o("User + ADMIN origin + allowUserMailForwarding = true -> read-only with Managed by admin badge", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.isManagedByAdmin(activeAdminRule)).equals(true)
			o(model.isBlockedByPolicy(activeAdminRule)).equals(false)
			o(model.canEditRule(activeAdminRule)).equals(false)
			o(model.canEnableRule(disabledAdminRule)).equals(false)
			o(model.canDisableRule(activeAdminRule)).equals(false)
			o(model.canVerifyRule(pendingAdminRule)).equals(false)
			o(model.canDeleteRule(activeAdminRule)).equals(false)
		})

		o("User + ADMIN origin + allowUserMailForwarding = false -> read-only with Managed by admin badge", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: false })
			const model = createModel({ callerIsAdmin: false, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.isManagedByAdmin(activeAdminRule)).equals(true)
			o(model.isBlockedByPolicy(activeAdminRule)).equals(false)
			o(model.canEditRule(activeAdminRule)).equals(false)
			o(model.canEnableRule(disabledAdminRule)).equals(false)
			o(model.canDisableRule(activeAdminRule)).equals(false)
			o(model.canVerifyRule(pendingAdminRule)).equals(false)
			o(model.canDeleteRule(activeAdminRule)).equals(false)
		})

		o("User + USER origin + allowUserMailForwarding = true -> full access on own mailbox", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: true })
			const model = createModel({ callerIsAdmin: false, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.canCreateRule()).equals(true)
			o(model.isManagedByAdmin(activeUserRule)).equals(false)
			o(model.isBlockedByPolicy(activeUserRule)).equals(false)
			o(model.canEditRule(activeUserRule)).equals(true)
			o(model.canEnableRule(disabledUserRule)).equals(true)
			o(model.canEnableRule(pendingUserRule)).equals(false)
			o(model.canDisableRule(activeUserRule)).equals(true)
			o(model.canVerifyRule(pendingUserRule)).equals(true)
			o(model.canDeleteRule(activeUserRule)).equals(true)
		})

		o("User + USER origin + allowUserMailForwarding = false -> read-only with Blocked by organization policy badge", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: false })
			const model = createModel({ callerIsAdmin: false, ownerUserId: USER_ID, ownerIsAdmin: false })
			await model.init()

			o(model.canCreateRule()).equals(false)
			o(model.isManagedByAdmin(activeUserRule)).equals(false)
			o(model.isBlockedByPolicy(activeUserRule)).equals(true)
			o(model.canEditRule(activeUserRule)).equals(false)
			o(model.canEnableRule(disabledUserRule)).equals(false)
			o(model.canDisableRule(activeUserRule)).equals(false)
			o(model.canVerifyRule(pendingUserRule)).equals(false)
			o(model.canDeleteRule(activeUserRule)).equals(false)
		})
	})

	o.spec("real-time entity updates", function () {
		o("reloads rules on MailForwardingRule update and policy on CustomerServerProperties update", async function () {
			const rule1 = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.PENDING })
			const rule1Active = makeRule("primary@tuta.com", { status: MailForwardingRuleStatus.ACTIVE })
			stubMailboxAndPolicy({ rules: [rule1], allowUserMailForwarding: false })

			const model = createModel({ callerIsAdmin: true })
			await model.init()
			o(capturedListener != null).equals(true)
			o(model.allowUserMailForwarding).equals(false)

			when(entityClient.loadAll(MailForwardingRuleTypeRef, FORWARDING_RULES_LIST_ID)).thenResolve([rule1Active])
			const updatedCsp = createTestEntity(CustomerServerPropertiesTypeRef, {
				_id: idToElementId(CSP_ID),
				allowUserMailForwarding: true,
			})
			when(customerFacade.loadCustomerServerProperties()).thenResolve(updatedCsp)

			const updates: EntityUpdateData[] = [
				{
					typeRef: MailForwardingRuleTypeRef,
					instanceListId: FORWARDING_RULES_LIST_ID,
					instanceId: stringToBase64UrlCustomId("primary@tuta.com"),
					operation: OperationType.UPDATE,
				} as unknown as EntityUpdateData,
				{
					typeRef: CustomerServerPropertiesTypeRef,
					instanceListId: null,
					instanceId: CSP_ID,
					operation: OperationType.UPDATE,
				} as unknown as EntityUpdateData,
			]

			await capturedListener!.onEntityUpdatesReceived(updates, MAIL_GROUP_ID, true)

			o(model.rules[0].status).equals(MailForwardingRuleStatus.ACTIVE)
			o(model.allowUserMailForwarding).equals(true)
			model.dispose()
			verify(eventController.removeEntityUpdatesListener(capturedListener!), { times: 1 })
		})

		o("reloads active custom domains on CustomerInfo update", async function () {
			stubMailboxAndPolicy({ rules: [], allowUserMailForwarding: true, domainInfos: [] })
			const model = createModel({ callerIsAdmin: true })
			await model.init()

			o(model.getEnabledSourceAddresses()).deepEquals([])
			o(model.canCreateRule()).equals(false)

			when(userController.loadCustomerInfo()).thenResolve(makeCustomerInfo([makeDomainInfo("custom.org")]))
			const updates: EntityUpdateData[] = [
				{
					typeRef: CustomerInfoTypeRef,
					instanceListId: "customer-info-list",
					instanceId: "customer-info-1",
					operation: OperationType.UPDATE,
				} as unknown as EntityUpdateData,
			]

			await capturedListener!.onEntityUpdatesReceived(updates, MAIL_GROUP_ID, true)

			o(model.getEnabledSourceAddresses()).deepEquals(["info@custom.org", "sales@custom.org"])
			o(model.canCreateRule()).equals(true)
		})
	})
})
