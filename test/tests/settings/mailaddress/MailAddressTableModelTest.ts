import o, { assertThrows } from "@tutao/otest"
import {
	MailAddressNameChanger,
	MailAddressTableModel,
	MailAddressTableInfo,
} from "../../../../src/applications/common/settings/mailaddress/MailAddressTableModel.js"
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

import { MailAddressAliasTypeRef } from "@tutao/entities/sys"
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
			null,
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
})
