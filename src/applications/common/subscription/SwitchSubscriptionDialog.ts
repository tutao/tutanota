import m from "mithril"
import { Dialog } from "../../../ui/base/Dialog"
import { lang, TranslationKey } from "../../../ui/utils/LanguageViewModel"
import { ButtonType } from "../../../ui/base/Button.js"
import { createUserAreaGroupDeleteData, TemplateGroupService_DELETE } from "@tutao/entities/tutanota"
import {
	AccountingInfo,
	Booking,
	BookingTypeRef,
	createRenewalPreferenceServicePostIn,
	createSwitchAccountTypePostIn,
	Customer,
	GroupInfo,
	GroupInfoTypeRef,
	GroupTypeRef,
	RenewalPreferenceService_POST,
	SwitchAccountTypeService_POST,
	UserTypeRef,
} from "@tutao/entities/sys"
import {
	AccountType,
	AvailablePlanType,
	GroupType,
	isExternalPaymentMethod,
	LegacyPlans,
	NewBusinessPlans,
	PaymentMethodType,
	PlanType,
} from "../../../entities/sys/Utils"
import { BookingFailureReason, EnvProviderSingleton, TutanotaConstants, UnsubscribeFailureReason } from "@tutao/app-env"
import stream from "mithril/stream"
import Stream from "mithril/stream"
import { showProgressDialog } from "../../../ui/dialogs/ProgressDialog"
import { DialogHeaderBarAttrs } from "../../../ui/base/DialogHeaderBar"
import type { CurrentPlanInfo } from "./SwitchSubscriptionDialogModel"
import { SwitchSubscriptionDialogModel } from "./SwitchSubscriptionDialogModel"
import { locator } from "../api/main/CommonLocator"
import { PaymentInterval, PriceAndConfigProvider } from "./utils/PriceUtils"
import { assertNotNull, base64ExtToBase64, base64ToUint8Array, defer, downcast, isNull, last, lazy, noOp } from "@tutao/utils"
import { showSwitchToBusinessInvoiceDataDialog } from "./SwitchToBusinessInvoiceDataDialog.js"
import { formatNameAndAddress } from "../api/common/utils/CommonFormatter.js"
import { PrimaryButtonAttrs } from "../../../ui/base/buttons/VariantButtons.js"
import {
	externalStorePlanName,
	getCurrentPaymentInterval,
	getPaymentMethodType,
	hasMatchingExternalPaymentSetup,
	PlanTypeToName,
	shouldShowExternalStorePrices,
	SubscriptionApp,
	waitForExternalStorePurchaseConfirmation,
} from "./utils/SubscriptionUtils.js"
import { MobilePaymentError } from "../api/common/error/MobilePaymentError.js"
import { completeUpgradeStage } from "../ratings/UserSatisfactionUtils"
import { PlanSelector } from "./PlanSelector.js"
import { PlanSelectorHeadline } from "./components/PlanSelectorHeadline"
import { getDiscountDetails } from "./utils/PlanSelectorUtils"
import { px } from "../../../ui/size"
import { getUserGroupMemberships } from "../../../platform-kit/network/GroupUtils"
import { getByAbbreviation } from "../gui/CountryList"
import { Keys } from "../../../ui/utils/KeyboardKeys"
import { InvalidDataError, PreconditionFailedError } from "@tutao/rest-client/error"
import { elementIdToId, GENERATED_MAX_ID } from "@tutao/meta"
import { getPrivateBusinessSwitchButton, InvoiceData, SubscriptionActionButtons } from "./utils/PaymentUtils"
import { showManageSubscriptionThroughExternalStoreDialog } from "../misc/SubscriptionDialogs"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"
import { getCurrentDate } from "../../mail-app/mail/MailUtils"

/**
 * Allows cancelling the subscription (only private use) and switching the subscription to a different paid subscription.
 * Note: Only shown if the user is already a Premium user.
 */
export async function showSwitchDialog({
	customer,
	accountingInfo,
	lastBooking,
	acceptedPlans,
	reason,
}: {
	customer: Customer
	accountingInfo: AccountingInfo
	lastBooking: Booking
	acceptedPlans: readonly AvailablePlanType[]
	reason: TranslationKey | null
}): Promise<void> {
	const paymentMethod = getPaymentMethodType(accountingInfo)
	if (isNull(paymentMethod)) {
		Dialog.message("noPaymentMethodError_msg")
		return
	} else if (isExternalPaymentMethod(paymentMethod) && !hasMatchingExternalPaymentSetup(paymentMethod)) {
		await showManageSubscriptionThroughExternalStoreDialog(paymentMethod)
		return
	}

	const priceAndConfigProvider = await showProgressDialog(
		"pleaseWait_msg",
		PriceAndConfigProvider.getInitializedInstance(null, locator.serviceExecutor, null),
	)
	const model = new SwitchSubscriptionDialogModel(customer, accountingInfo, await locator.logins.getUserController().getPlanType(), lastBooking)
	const deferred = defer<void>()
	const cancelAction = () => {
		deferred.resolve()
		dialog.close()
	}

	const currentPlanInfo = model.currentPlanInfo
	const businessUse = stream(currentPlanInfo.businessUse)
	const paymentInterval = stream(parseInt(accountingInfo.paymentInterval)) // always default to yearly
	const options = { businessUse, paymentInterval }
	const multipleUsersAllowed = model.multipleUsersStillSupportedLegacy()
	const isExternalStorePrice = shouldShowExternalStorePrices(paymentMethod)
	const discountDetails = getDiscountDetails(isExternalStorePrice, priceAndConfigProvider)

	if (currentPlanInfo.planType != null && LegacyPlans.includes(currentPlanInfo.planType)) {
		reason = "currentPlanDiscontinued_msg"
	}

	const newPlanSelectorHeaderBarAttrs: DialogHeaderBarAttrs = {
		left: [
			{
				label: "cancel_action",
				click: cancelAction,
				type: ButtonType.Secondary,
			},
		],
		right: isExternalStorePrice ? [] : [getPrivateBusinessSwitchButton(businessUse, acceptedPlans)],
		middle: "subscription_label",
	}

	const renderPlanSelector = () => {
		// Reassigning the right button for header to update the label
		if (!isExternalStorePrice) {
			newPlanSelectorHeaderBarAttrs.right = [getPrivateBusinessSwitchButton(businessUse, acceptedPlans)]
		}

		return m(
			".pt-16",
			// Headline for general messages
			reason && m(PlanSelectorHeadline, { translation: lang.getTranslation(reason) }),
			m(
				"",
				{
					style: {
						"max-width": businessUse() ? "initial" : px(500),
						"margin-inline": "auto",
					},
				},
				m(PlanSelector, {
					options,
					actionButtons: subscriptionActionButtons,
					priceAndConfigProvider,
					availablePlans: acceptedPlans,
					isExternalStorePrice: isExternalStorePrice,
					currentPlan: currentPlanInfo.planType,
					currentPaymentInterval: getCurrentPaymentInterval(accountingInfo),
					// We hide the payment interval switch in the setting and let the plan selector handles the interval changing for iOS
					allowSwitchingPaymentInterval: isExternalStorePrice || !!currentPlanInfo.paymentInterval,
					showMultiUser: multipleUsersAllowed,
					targetPlan: currentPlanInfo.planType, // dummy property; only relevant for signup, but required to exist
					discountDetails,
					personalPlansAvailable: true,
					isResubscribe: lastBooking.endDate != null && !lastBooking.renewalEnabled && lastBooking.endDate < getCurrentDate(),
				}),
			),
		)
	}

	const dialog: Dialog = Dialog.largeDialog(newPlanSelectorHeaderBarAttrs, {
		view: () => {
			return renderPlanSelector()
		},
	})
		.addShortcut({
			key: Keys.ESC,
			exec: cancelAction,
			help: "close_alt",
		})
		.setCloseHandler(cancelAction)

	const hasFirstYearDiscount = (targetPlan: PlanType) => {
		const hasGlobalFirstYearDiscount = priceAndConfigProvider.getRawPricingData().hasGlobalFirstYearDiscount
		const isYearly = paymentInterval() === PaymentInterval.Yearly

		if (isExternalStorePrice) {
			const prices = priceAndConfigProvider.getMobilePrices()?.get(PlanTypeToName[targetPlan].toLowerCase())
			return isYearly && priceAndConfigProvider.isEligibleForIntroOffer() && !!prices?.displayOfferYearlyPerYear
		} else {
			return hasGlobalFirstYearDiscount && isYearly
		}
	}

	const subscriptionActionButtons: SubscriptionActionButtons = {
		[PlanType.Free]: () =>
			({
				label: "pricing.select_action",
				onclick: () => noOp(),
			}) satisfies PrimaryButtonAttrs,
		[PlanType.Revolutionary]: createPlanButton(
			dialog,
			PlanType.Revolutionary,
			currentPlanInfo,
			paymentInterval,
			accountingInfo,
			hasFirstYearDiscount(PlanType.Revolutionary),
		),
		[PlanType.Legend]: createPlanButton(dialog, PlanType.Legend, currentPlanInfo, paymentInterval, accountingInfo, hasFirstYearDiscount(PlanType.Legend)),
		[PlanType.Essential]: createPlanButton(dialog, PlanType.Essential, currentPlanInfo, paymentInterval, accountingInfo),
		[PlanType.Advanced]: createPlanButton(dialog, PlanType.Advanced, currentPlanInfo, paymentInterval, accountingInfo),
		[PlanType.Unlimited]: createPlanButton(dialog, PlanType.Unlimited, currentPlanInfo, paymentInterval, accountingInfo),
	}
	dialog.show()
	return deferred.promise
}

async function doSwitchToPaidPlan(
	accountingInfo: AccountingInfo,
	newPaymentInterval: PaymentInterval,
	targetSubscription: PlanType,
	dialog: Dialog,
	currentPlanInfo: CurrentPlanInfo,
) {
	const paymentMethod = getPaymentMethodType(accountingInfo)
	if (hasMatchingExternalPaymentSetup(paymentMethod)) {
		const customerIdBytes = base64ToUint8Array(base64ExtToBase64(assertNotNull(locator.logins.getUserController().user.customer)))
		try {
			const confirmed = await showProgressDialog(
				paymentMethod === PaymentMethodType.AppStore ? "waitingForAppStoreConfirmation_msg" : "waitingForGooglePlayConfirmation_msg",
				waitForExternalStorePurchaseConfirmation(() =>
					locator.mobilePaymentsFacade.requestSubscriptionToPlan(
						externalStorePlanName(targetSubscription),
						newPaymentInterval,
						customerIdBytes,
						currentPlanInfo.subscriptionForeignKey,
					),
				),
			)
			if (confirmed === false) {
				await Dialog.message(paymentMethod === PaymentMethodType.AppStore ? "appStoreConfirmationTimeout_msg" : "googlePlayConfirmationTimeout_msg")
			}
		} catch (e) {
			if (e instanceof MobilePaymentError) {
				console.error("external subscription failed", e)
				void Dialog.message("appStoreSubscriptionError_msg", e.message)
			} else {
				throw e
			}
		}
	} else {
		if (currentPlanInfo.paymentInterval !== newPaymentInterval) {
			await locator.customerFacade.changePaymentInterval(accountingInfo, newPaymentInterval)
		}
		await switchSubscription(targetSubscription, dialog, currentPlanInfo)
	}
	dialog.close()
}

async function handleButtonClick(
	accountingInfo: AccountingInfo,
	targetSubscription: PlanType,
	newPaymentInterval: Stream<PaymentInterval>,
	currentPlanInfo: CurrentPlanInfo,
	dialog: Dialog,
) {
	let confirmed = false
	const isMobilePaymentMethod = isExternalPaymentMethod(accountingInfo.paymentMethod as PaymentMethodType)
	//Business plans are not available for external payment methods
	if (isMobilePaymentMethod && NewBusinessPlans.includes(targetSubscription as AvailablePlanType)) {
		await Dialog.message(lang.getTranslation("businessPlansNotAvailableForExternal_msg"))
	} else if (newPaymentInterval() !== currentPlanInfo.paymentInterval && targetSubscription === currentPlanInfo.planType) {
		//If plan type does not change but payment interval does
		confirmed = await Dialog.confirm(
			lang.getTranslation("subscriptionChangeInterval_msg", {
				"{period}":
					newPaymentInterval() === PaymentInterval.Monthly
						? lang.getTranslation("pricing.monthly_label").text
						: lang.getTranslation("pricing.yearly_label").text,
			}),
		)
	} else if (isMobilePaymentMethod) {
		confirmed = await Dialog.confirm(lang.getTranslation("switchPlanMobile_msg"))
	} else {
		confirmed = await Dialog.choice(
			lang.getTranslation("switchPlanImmediately_msg", {
				"{plan}": PlanTypeToName[targetSubscription],
				"{interval}":
					newPaymentInterval() === PaymentInterval.Yearly
						? lang.getTranslationText("pricing.yearly_label").toLowerCase()
						: lang.getTranslationText("pricing.monthly_label").toLowerCase(),
			}),
			[
				{ text: lang.getTranslation("cancel_action"), value: false },
				{ text: lang.getTranslation("confirm_action"), value: true },
			],
		)
	}
	if (confirmed) {
		await showProgressDialog("pleaseWait_msg", doSwitchToPaidPlan(accountingInfo, newPaymentInterval(), targetSubscription, dialog, currentPlanInfo))
	}
}

function createPlanButton(
	dialog: Dialog,
	targetSubscription: PlanType,
	currentPlanInfo: CurrentPlanInfo,
	newPaymentInterval: stream<PaymentInterval>,
	accountingInfo: AccountingInfo,
	shouldApplyDiscount: boolean = false,
): lazy<PrimaryButtonAttrs> {
	return () => ({
		label: "buy_action",
		...(shouldApplyDiscount && { class: "go-european-button" }),
		onclick: async () => {
			await handleButtonClick(accountingInfo, targetSubscription, newPaymentInterval, currentPlanInfo, dialog)
		},
	})
}

/** deletes all template group on the customer account (after confirmation) */
async function runTemplateCleanupFlow(customer: Customer) {
	if (!(await Dialog.confirm("autoDeleteTemplateGroupsConfirmation_msg", "delete_action"))) {
		return false
	}

	try {
		const groupInfos: Array<GroupInfo> = await locator.entityClient.loadAll(GroupInfoTypeRef, customer.userGroups)
		const userGroupIds = groupInfos.map((groupInfo) => groupInfo.group)
		const userGroups = await locator.entityClient.loadMultiple(GroupTypeRef, null, userGroupIds)
		const userIds: Array<Id> = userGroups
			.map((g) => g.user)
			.filter((userId) => userId !== null)
			.map((userId) => userId!)
		if (userIds.length < userGroups.length) {
			console.error("customer.userGroups contains groups without user? customer: ", customer)
		}
		const users = await locator.entityClient.loadMultiple(UserTypeRef, null, userIds)
		const deletedTemplateGroups = new Set<string>()
		for (const user of users) {
			const templateMemberships = getUserGroupMemberships(user, GroupType.Template)
			for (const { group } of templateMemberships) {
				if (deletedTemplateGroups.has(group)) {
					continue
				}
				await locator.serviceExecutor.execute(TemplateGroupService_DELETE, createUserAreaGroupDeleteData({ group }), null)
				deletedTemplateGroups.add(group)
			}
		}
	} catch (e) {
		console.error("failed to delete all template groups of customer:", e)
		return false
	}
	return true
}

/**
 * in cases where we can automatically handle the precondition, we run a sub-flow (with user confirmation) to fix
 * the issue.
 *
 * @param customer the customer the error refers to
 * @param e the precondition error we received from the server
 * @returns boolean true if we should re-try the switch, false if the customer cancelled the sub-flow or we can't handle
 * the issue automatically
 */
export async function handleSwitchAccountPreconditionFailed(customer: Customer, e: PreconditionFailedError): Promise<boolean> {
	const reason = e.data

	if (reason == null) {
		await Dialog.message("unknownError_msg")
		return false
	} else {
		let detailMsg: string

		switch (reason) {
			case UnsubscribeFailureReason.TOO_MANY_ENABLED_USERS:
				detailMsg = lang.get("accountSwitchTooManyActiveUsers_msg")
				break

			case UnsubscribeFailureReason.CUSTOM_MAIL_ADDRESS:
				detailMsg = lang.get("accountSwitchCustomMailAddress_msg")
				break

			case UnsubscribeFailureReason.TOO_MANY_CALENDARS:
				detailMsg = lang.get("accountSwitchMultipleCalendars_msg")
				break

			case UnsubscribeFailureReason.CALENDAR_TYPE:
				detailMsg = lang.get("accountSwitchSharedCalendar_msg")
				break

			case UnsubscribeFailureReason.TOO_MANY_ALIASES:
			case BookingFailureReason.TOO_MANY_ALIASES:
				detailMsg = lang.get("accountSwitchAliases_msg")
				break

			case UnsubscribeFailureReason.TOO_MUCH_STORAGE_USED:
			case BookingFailureReason.TOO_MUCH_STORAGE_USED:
				detailMsg = lang.get("storageCapacityTooManyUsedForBooking_msg")
				break

			case UnsubscribeFailureReason.TOO_MANY_DOMAINS:
			case BookingFailureReason.TOO_MANY_DOMAINS:
				detailMsg = lang.get("tooManyCustomDomains_msg")
				break

			case UnsubscribeFailureReason.HAS_TEMPLATE_GROUP:
			case BookingFailureReason.HAS_TEMPLATE_GROUP:
				return await runTemplateCleanupFlow(customer)

			case UnsubscribeFailureReason.WHITELABEL_DOMAIN_ACTIVE:
			case BookingFailureReason.WHITELABEL_DOMAIN_ACTIVE:
				detailMsg = lang.get("whitelabelDomainExisting_msg")
				break

			case UnsubscribeFailureReason.HAS_CONTACT_LIST_GROUP:
				detailMsg = lang.get("contactListExisting_msg")
				break

			case UnsubscribeFailureReason.NOT_ENOUGH_CREDIT:
				detailMsg = lang.getTranslationText("insufficientBalanceError_msg")
				break

			case UnsubscribeFailureReason.INVOICE_NOT_PAID:
				detailMsg = lang.getTranslationText("invoiceNotPaidSwitch_msg")
				break

			case UnsubscribeFailureReason.ACTIVE_APPSTORE_SUBSCRIPTION:
				if (EnvProviderSingleton.envProvider.isIOSApp()) {
					await locator.mobilePaymentsFacade.showSubscriptionConfigView()
					return false
				} else {
					// we have an app store subscription, but the down/upgrade is attempted on another platform
					await showManageSubscriptionThroughExternalStoreDialog(PaymentMethodType.AppStore)
					return false
				}

			case UnsubscribeFailureReason.LABEL_LIMIT_EXCEEDED:
				detailMsg = lang.getTranslationText("labelLimitExceeded_msg")
				break

			case UnsubscribeFailureReason.HAS_SCHEDULED_MAILS:
				detailMsg = lang.getTranslationText("removeScheduledMails_msg")
				break

			case UnsubscribeFailureReason.DRIVE_NOT_EMPTY:
				detailMsg = lang.getTranslationText("driveNotEmpty_msg")
				break

			case UnsubscribeFailureReason.NO_PAYMENT_METHOD:
				detailMsg = lang.getTranslationText("noPaymentMethodError_msg")
				break

			case UnsubscribeFailureReason.HAS_RUNNING_MIGRATIONS:
				detailMsg = lang.getTranslationText("hasRunningMigrations_msg")
				break

			case UnsubscribeFailureReason.CUSTOM_SIGNATURE_LIMIT_EXCEEDED:
				detailMsg = lang.getTranslationText("customSignatureLimitExceeded_msg")
				break

			case UnsubscribeFailureReason.HAS_MAIL_SUBMISSION_CREDENTIALS:
				detailMsg = lang.getTranslationText("hasMailSubmissionCredentials_msg")
				break

			default:
				throw e
		}
		await Dialog.message(
			lang.getTranslation("accountSwitchNotPossible_msg", {
				"{detailMsg}": detailMsg,
			}),
		)
		return false
	}
}

/**
 * @param customer
 * @param currentPlanType
 * @returns the new plan type after the attempt.
 */
export async function tryDowngradePremiumToFree(customer: Customer, currentPlanType: PlanType): Promise<PlanType> {
	const switchAccountTypeData = createSwitchAccountTypePostIn({
		accountType: AccountType.FREE,
		date: TutanotaConstants.Const.CURRENT_DATE,
		customer: elementIdToId(customer._id),
		specialPriceUserSingle: null,
		referralCode: null,
		plan: PlanType.Free,
		surveyData: null,
		app: ClientDetectorSingleton.clientDetector.isCalendarApp() ? SubscriptionApp.Calendar : SubscriptionApp.Mail,
	})
	try {
		await locator.serviceExecutor.execute(SwitchAccountTypeService_POST, switchAccountTypeData, null)
		return PlanType.Free
	} catch (e) {
		if (e instanceof PreconditionFailedError) {
			const shouldRetry = await handleSwitchAccountPreconditionFailed(customer, e)
			if (shouldRetry) {
				return tryDowngradePremiumToFree(customer, currentPlanType)
			}
		} else if (e instanceof InvalidDataError) {
			await Dialog.message("accountSwitchTooManyActiveUsers_msg")
		} else {
			throw e
		}
		return currentPlanType
	}
}

export async function showConfirmDowngradingToFreeDialog(): Promise<PlanType> {
	const planType = await locator.logins.getUserController().getPlanType()
	const customerInfo = await locator.logins.getUserController().loadCustomerInfo()
	const customer = locator.logins.getUserController().getCustomer()
	const bookings = await locator.entityClient.loadRange(BookingTypeRef, assertNotNull(customerInfo.bookings).items, GENERATED_MAX_ID, 1, true)
	const lastBooking = last(bookings)
	if (lastBooking == null) {
		console.warn("No booking")
		return planType
	}
	const confirmCancelSubscription = Dialog.confirm("unsubscribeConfirm_msg", "ok_action", () => {
		return m(
			".pt-16",
			m("", lang.getTranslationText("pleaseNote_label")),
			m("ul.usage-test-opt-in-bullets", [
				m("li", lang.get("importedMailsWillBeDeleted_label")),
				m("li", lang.get("accountWillHaveLessStorage_label")),
				m("li", lang.get("loseAccessTutaDrive_label")),
				m("li", lang.get("accountWillBeDeactivatedIn6Month_label")),
			]),
		)
	})

	if (!(await confirmCancelSubscription)) {
		return planType
	}

	return await showProgressDialog("pleaseWait_msg", tryDowngradePremiumToFree(assertNotNull(customer), planType))
}

async function downgradeSubscription(dialog: Dialog): Promise<PlanType> {
	const plan = await showConfirmDowngradingToFreeDialog()
	dialog.close()
	return plan
}

//Calls renewal preference service and sets renewal to false. Does not downgrade the plan
async function cancelSubscription(customer: Customer): Promise<PlanType> {
	const inputData = {
		isEnabled: false,
		customerId: elementIdToId(customer._id),
	}
	const data = createRenewalPreferenceServicePostIn(inputData)
	await showProgressDialog("pleaseWait_msg", locator.serviceExecutor.execute(RenewalPreferenceService_POST, data, null))
	return PlanType.Free
}

async function switchSubscription(targetSubscription: PlanType, dialog: Dialog, currentPlanInfo: CurrentPlanInfo): Promise<void> {
	const userController = locator.logins.getUserController()
	const customer = await userController.reloadCustomer()
	if (!customer.businessUse && NewBusinessPlans.includes(downcast(targetSubscription))) {
		const accountingInfo = await userController.loadAccountingInfo()
		const invoiceData: InvoiceData = {
			invoiceAddress: formatNameAndAddress(accountingInfo.invoiceName, accountingInfo.invoiceAddress),
			country: accountingInfo.invoiceCountry ? getByAbbreviation(accountingInfo.invoiceCountry) : null,
			vatNumber: accountingInfo.invoiceVatIdNo, // only for EU countries otherwise empty
		}
		const updatedInvoiceData = await showSwitchToBusinessInvoiceDataDialog(customer, invoiceData, accountingInfo)
		if (!updatedInvoiceData) {
			return
		}
	}

	try {
		const postIn = createSwitchAccountTypePostIn({
			accountType: AccountType.PAID,
			plan: targetSubscription,
			date: TutanotaConstants.Const.CURRENT_DATE,
			referralCode: null,
			customer: elementIdToId(customer._id),
			specialPriceUserSingle: null,
			surveyData: null,
			app: ClientDetectorSingleton.clientDetector.isCalendarApp() ? SubscriptionApp.Calendar : SubscriptionApp.Mail,
		})

		try {
			await showProgressDialog("pleaseWait_msg", locator.serviceExecutor.execute(SwitchAccountTypeService_POST, postIn, null))
			completeUpgradeStage(currentPlanInfo.planType, targetSubscription) // this is just a usage test
			return
		} catch (e) {
			if (e instanceof PreconditionFailedError) {
				const shouldRetry = await handleSwitchAccountPreconditionFailed(customer, e)
				if (shouldRetry) {
					return switchSubscription(targetSubscription, dialog, currentPlanInfo)
				} else {
					return
				}
			}
			throw e
		}
	} finally {
		dialog.onClose()
	}
}
