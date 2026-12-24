import o, { assertThrows } from "@tutao/otest"
import {
	AddressStatus,
	MailAddressNameChanger,
	MailAddressTableModel,
	MailAddressTableInfo,
} from "../../../../src/applications/common/settings/mailaddress/MailAddressTableModel.js"
import { MailForwardingModel } from "../../../../src/applications/common/settings/mailforwarding/MailForwardingModel.js"
import { EntityClient } from "../../../../src/platform-kit/network/EntityClient.js"
import { matchers, object, when } from "testdouble"
import { MailAddressFacade } from "../../../../src/applications/common/api/worker/facades/lazy/MailAddressFacade.js"
import { LoginController } from "../../../../src/applications/common/api/main/LoginController.js"
import { EventController } from "../../../../src/applications/common/api/main/EventController.js"
import * as restError from "../../../../src/platform-kit/rest-client/error"
import { createUpgradePriceServiceMock, PLAN_PRICES } from "../../subscription/priceTestUtils.js"
import { noOp } from "../../../../src/platform-kit/utils"
import { UpgradeRequiredError } from "../../../../src/applications/common/api/main/UpgradeRequiredError.js"
import { UserError } from "../../../../src/applications/common/api/main/UserError.js"
import { createTestEntity } from "../../TestUtils.js"
import { clone } from "../../../../src/platform-kit/meta"

import { PlanType } from "../../../../src/entities/sys/Utils"

import { GroupInfoTypeRef, MailAddressAliasTypeRef } from "@tutao/entities/sys"
import { MailForwardingRuleTypeRef } from "@tutao/entities/tutanota"
import { stringToBase64UrlCustomId } from "../../../../src/platform-kit/utils"
import { LimitReachedError } from "../../../../src/platform-kit/rest-client/error"

o.spec("MailAddressTableModel", function () {
	let model: MailAddressTableModel
	let nameChanger: MailAddressNameChanger
	let mailAddressFacade: MailAddressFacade
	let entityClient: EntityClient
	let mailAddressTableModelInfo: MailAddressTableInfo

	o.beforeEach(function () {
		nameChanger = object<MailAddressNameChanger>()
		mailAddressFacade = object<MailAddressFacade>()

		const priceServiceMock = createUpgradePriceServiceMock(clone(PLAN_PRICES))
		entityClient = object<EntityClient>()
		mailAddressTableModelInfo = object<MailAddressTableInfo>()
		model = new MailAddressTableModel(
			entityClient,
			priceServiceMock,
			mailAddressFacade,
			object<LoginController>(),
			object<EventController>(),
			mailAddressTableModelInfo,
			nameChanger,
			noOp,
		)
	})

	o("suggest buying plans with more mail addresses - some new paid plans provide more aliases", async function () {
		when(mailAddressFacade.addMailAlias(matchers.anything(), matchers.anything())).thenReject(new LimitReachedError("limit reached"))
		const alias1 = createTestEntity(MailAddressAliasTypeRef)
		mailAddressTableModelInfo.groupInfo.mailAddressAliases = Array(15).fill(alias1)
		const error = await assertThrows(UpgradeRequiredError, () => model.addAlias("overthelimit@tuta.com", "Over, the Limit"))
		o(error.constructor.name).equals(UpgradeRequiredError.name)
		o(error.plans).deepEquals([PlanType.Legend, PlanType.Advanced, PlanType.Unlimited])
	})

	o("suggest buying plans with more mail addresses - no other plans available", async function () {
		when(mailAddressFacade.addMailAlias(matchers.anything(), matchers.anything())).thenReject(new LimitReachedError("limit reached"))
		const alias1 = createTestEntity(MailAddressAliasTypeRef)
		mailAddressTableModelInfo.groupInfo.mailAddressAliases = Array(30).fill(alias1)
		await o(() => model.addAlias("overthelimit@tuta.com", "Over, the Limit")).asyncThrows(UserError)
	})

	o("suggest buying plans with more mail addresses - inactive email aliases", async function () {
		when(mailAddressFacade.addMailAlias(matchers.anything(), matchers.anything())).thenReject(new LimitReachedError("limit reached"))
		const alias1 = createTestEntity(MailAddressAliasTypeRef, { enabled: false })
		mailAddressTableModelInfo.groupInfo.mailAddressAliases = Array(30).fill(alias1)
		await o(() => model.addAlias("overthelimit@tuta.com", "Over, the Limit")).asyncThrows(UserError)
	})

	o("canSetPrimaryAddress is false and setPrimaryAddress throws for a shared mailgroup", async function () {
		mailAddressTableModelInfo.user = null

		o(model.canSetPrimaryAddress()).equals(false)
		await assertThrows(Error, () => model.setPrimaryAddress("shared-alias@tuta.com"))
	})

	o("canSetPrimaryAddress is true when a user is present", async function () {
		o(model.canSetPrimaryAddress()).equals(true)
	})

	o.spec("mail forwarding integration", function () {
		let forwardingModel: MailForwardingModel
		let tableModelWithForwarding: MailAddressTableModel

		o.beforeEach(function () {
			forwardingModel = object<MailForwardingModel>()
			mailAddressTableModelInfo.groupInfo = createTestEntity(GroupInfoTypeRef, {
				mailAddress: "primary@tuta.com",
				deleted: null,
				mailAddressAliases: [
					createTestEntity(MailAddressAliasTypeRef, { mailAddress: "alias@tuta.com", enabled: true }),
					createTestEntity(MailAddressAliasTypeRef, { mailAddress: "disabled@tuta.com", enabled: false }),
					createTestEntity(MailAddressAliasTypeRef, { mailAddress: "info@custom.org", enabled: true }),
				],
			})
			tableModelWithForwarding = new MailAddressTableModel(
				entityClient,
				createUpgradePriceServiceMock(clone(PLAN_PRICES)),
				mailAddressFacade,
				object<LoginController>(),
				object<EventController>(),
				mailAddressTableModelInfo,
				nameChanger,
				noOp,
				forwardingModel,
			)
		})

		o("canCreateForwardingForAddress allows only enabled custom-domain addresses and excludes built-in Tuta addresses", function () {
			when(forwardingModel.canCreateRuleForAddress("info@custom.org")).thenReturn(true)
			when(forwardingModel.canCreateRuleForAddress("primary@tuta.com")).thenReturn(true)
			when(forwardingModel.canCreateRuleForAddress("alias@tuta.com")).thenReturn(true)

			o(
				tableModelWithForwarding.canCreateForwardingForAddress({
					name: "",
					address: "info@custom.org",
					status: AddressStatus.Custom,
				}),
			).equals(true)
			o(
				tableModelWithForwarding.canCreateForwardingForAddress({
					name: "",
					address: "primary@tuta.com",
					status: AddressStatus.Primary,
				}),
			).equals(false)
			o(
				tableModelWithForwarding.canCreateForwardingForAddress({
					name: "",
					address: "alias@tuta.com",
					status: AddressStatus.Alias,
				}),
			).equals(false)
			o(
				tableModelWithForwarding.canCreateForwardingForAddress({
					name: "",
					address: "disabled@tuta.com",
					status: AddressStatus.DisabledAlias,
				}),
			).equals(false)
		})

		o("still returns existing rules on built-in Tuta addresses and detects orphaned rules", function () {
			const tutaRule = createTestEntity(MailForwardingRuleTypeRef, {
				_id: ["list-1", stringToBase64UrlCustomId("primary@tuta.com")],
				targetAddress: "ext@example.com",
			})
			const orphanedRule = createTestEntity(MailForwardingRuleTypeRef, {
				_id: ["list-1", stringToBase64UrlCustomId("removed@custom.org")],
				targetAddress: "ext2@example.com",
			})
			when(forwardingModel.getRuleBySourceAddress("primary@tuta.com")).thenReturn(tutaRule)
			Object.defineProperty(forwardingModel, "rules", { value: [tutaRule, orphanedRule] })

			o(tableModelWithForwarding.getForwardingRuleForAddress("primary@tuta.com")).equals(tutaRule)
			o(tableModelWithForwarding.getOrphanedForwardingRules()).deepEquals([orphanedRule])
		})
	})
})
