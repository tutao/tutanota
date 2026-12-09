import { lang, TranslationKey } from "../../../../ui/utils/LanguageViewModel"
import { PowSolution } from "../../api/common/pow-worker"
import { NewAccountData, type SubscriptionParameters, type UpgradeSubscriptionData } from "../UpgradeSubscriptionWizard"
import { locator } from "../../api/main/CommonLocator"
import { runCaptchaFlow } from "../captcha/Captcha"
import { getPreconditionFailedPaymentMsg, PaymentData, PaymentErrorCode, SubscriptionApp, UpgradeType } from "./SubscriptionUtils"
import { SessionType } from "../../../../platform-kit/app-env/SessionType"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import { InvalidDataError, PreconditionFailedError } from "@tutao/rest-client/error"
import { assertNotNull, lazy, neverNull, newPromise, noOp, ofClass, promiseMap } from "@tutao/utils"
import { Dialog, DialogType } from "../../../../ui/base/Dialog"
import { SignupViewModel } from "../../signup/models/SignupViewModel"
import { getPaymentMethodName, PaymentInterval } from "./PriceUtils"
import { DefaultAnimationTime } from "../../../../ui/animation/Animations"
import m from "mithril"
import { Button, ButtonAttrs, ButtonType } from "../../../../ui/base/Button"
import { AccountingInfo, AccountingInfoTypeRef, Braintree3ds2Request, CreditCard, InvoiceInfoTypeRef } from "@tutao/entities/sys"
import { AvailablePlanType, isExternalPaymentMethod, PaymentDataInput, PaymentMethodType, PlanType } from "../../../../entities/sys/Utils"
import {
	EntityUpdateData,
	EntityUpdatesListener,
	isUpdateForTypeRef,
	ListenerPriority,
} from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { EnvProviderSingleton, PaymentDataResultType, PaymentSetup } from "@tutao/app-env"
import { Country, CountryType } from "../../gui/CountryList"
import { idToElementId } from "@tutao/meta"
import { Keys } from "../../../../ui/utils/KeyboardKeys"
import { WindowFacadeSingleton } from "../../misc/WindowFacade"
import type Stream from "mithril/stream"
import { Styles } from "../../../../ui/styles"
import { Icon, IconSize } from "../../../../ui/base/Icon"
import { Icons } from "../../../../ui/base/icons/Icons"
import { theme } from "../../../../ui/theme"
import type { PrimaryButtonAttrs } from "../../../../ui/base/buttons/VariantButtons"
import { isPersonalPlanAvailable } from "./PlanSelectorUtils"
import { ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"

export function isOnAccountAllowed(country: Country | null, accountingInfo: AccountingInfo, isBusiness: boolean): boolean {
	if (!country) {
		return false
	} else if (accountingInfo.paymentMethod === PaymentMethodType.Invoice) {
		return true
	} else {
		return isBusiness && country.t !== CountryType.OTHER
	}
}

/**
 * Displays a progress dialog that allows to cancel the verification and opens a new window to do the actual verification with the bank.
 */
function verifyCreditCard(accountingInfo: AccountingInfo, braintree3ds: Braintree3ds2Request, price: string): Promise<boolean> {
	return locator.entityClient.load(InvoiceInfoTypeRef, idToElementId(neverNull(accountingInfo.invoiceInfo))).then((invoiceInfo) => {
		let invoiceInfoWrapper = {
			invoiceInfo,
		}
		let resolve: (arg0: boolean) => void
		let progressDialogPromise: Promise<boolean> = newPromise((res) => (resolve = res))
		let progressDialog: Dialog

		const closeAction = () => {
			// user did not complete the 3ds dialog and PaymentDataService.POST was not invoked
			progressDialog.close()
			setTimeout(() => resolve(false), DefaultAnimationTime)
		}

		progressDialog = new Dialog(DialogType.Alert, {
			view: () => [
				m(".dialog-contentButtonsBottom.text-break.selectable", lang.get("creditCardPendingVerification_msg")),
				m(
					".flex-center.dialog-buttons",
					m(Button, {
						label: "cancel_action",
						click: closeAction,
						type: ButtonType.Primary,
					}),
				),
			],
		})
			.setCloseHandler(closeAction)
			.addShortcut({
				key: Keys.RETURN,
				shift: false,
				exec: closeAction,
				help: "close_alt",
			})
			.addShortcut({
				key: Keys.ESC,
				shift: false,
				exec: closeAction,
				help: "close_alt",
			})
		let entityUpdatesListener: EntityUpdatesListener = {
			id: "PaymentUtils",
			onEntityUpdatesReceived: (updates: ReadonlyArray<EntityUpdateData>, eventOwnerGroupId: Id) => {
				return promiseMap(updates, (update) => {
					if (isUpdateForTypeRef(InvoiceInfoTypeRef, update)) {
						return locator.entityClient.load(InvoiceInfoTypeRef, idToElementId(update.instanceId)).then((invoiceInfo) => {
							invoiceInfoWrapper.invoiceInfo = invoiceInfo
							if (!invoiceInfo.paymentErrorInfo) {
								// user successfully verified the card
								progressDialog.close()
								resolve(true)
							} else if (invoiceInfo.paymentErrorInfo && invoiceInfo.paymentErrorInfo.errorCode === "card.3ds2_pending") {
								// keep waiting. this error code is set before starting the 3DS2 verification and we just received the event very late
							} else if (invoiceInfo.paymentErrorInfo && invoiceInfo.paymentErrorInfo.errorCode !== null) {
								// verification error during 3ds verification
								let error = "3dsFailedOther"

								switch (invoiceInfo.paymentErrorInfo.errorCode as PaymentErrorCode) {
									case "card.cvv_invalid":
										error = "cvvInvalid"
										break
									case "card.number_invalid":
										error = "ccNumberInvalid"
										break

									case "card.date_invalid":
										error = "expirationDate"
										break
									case "card.insufficient_funds":
										error = "insufficientFunds"
										break
									case "card.expired_card":
										error = "cardExpired"
										break
									case "card.3ds2_failed":
										error = "3dsFailed"
										break
								}

								Dialog.message(getPreconditionFailedPaymentMsg(invoiceInfo.paymentErrorInfo.errorCode))
								resolve(false)
								progressDialog.close()
							}

							m.redraw()
						})
					}
					return Promise.resolve()
				}).then(noOp)
			},
			priority: ListenerPriority.NORMAL,
		}

		locator.eventController.addEntityUpdatesListener(entityUpdatesListener)
		const app = ClientDetectorSingleton.clientDetector.isCalendarApp() ? "calendar" : "mail"
		let params = `clientToken=${encodeURIComponent(braintree3ds.clientToken)}&nonce=${encodeURIComponent(braintree3ds.nonce)}&bin=${encodeURIComponent(
			braintree3ds.bin,
		)}&price=${encodeURIComponent(price)}&message=${encodeURIComponent(lang.get("creditCardVerification_msg"))}&clientType=${EnvProviderSingleton.envProvider.getClientType()}&app=${app}`
		Dialog.message("creditCardVerificationNeededPopup_msg").then(() => {
			const paymentUrlString = locator.domainConfigProvider().getCurrentDomainConfig().paymentUrl
			const paymentUrl = new URL(paymentUrlString)
			paymentUrl.hash += params
			WindowFacadeSingleton.windowFacade.openLink(paymentUrl.href)
			progressDialog.show()
		})
		return progressDialogPromise.finally(() => locator.eventController.removeEntityUpdatesListener(entityUpdatesListener))
	})
}

export type InvoiceData = {
	invoiceAddress: string
	country: Country | null
	vatNumber: string // only for EU countries otherwise empty
}

export async function updatePaymentData(
	paymentInterval: PaymentInterval,
	invoiceData: InvoiceData,
	paymentData: PaymentData | null,
	confirmedCountry: Country | null,
	isSignup: boolean,
	price: string | null,
	accountingInfo: AccountingInfo,
): Promise<boolean> {
	const paymentResult = await locator.customerFacade.updatePaymentData(paymentInterval, invoiceData, paymentData, confirmedCountry)
	const statusCode = paymentResult.result

	if (statusCode === PaymentDataResultType.OK) {
		// show dialog
		let braintree3ds = paymentResult.braintree3dsRequest
		if (braintree3ds) {
			return verifyCreditCard(accountingInfo, braintree3ds, price!)
		} else {
			return true
		}
	} else if (statusCode === PaymentDataResultType.COUNTRY_MISMATCH) {
		const countryName = invoiceData.country ? invoiceData.country.n : ""
		const confirmMessage = lang.getTranslation("confirmCountry_msg", {
			"{1}": countryName,
		})
		const confirmed = await Dialog.confirm(confirmMessage)
		if (confirmed) {
			return updatePaymentData(paymentInterval, invoiceData, paymentData, invoiceData.country, isSignup, price, accountingInfo) // add confirmed invoice country
		} else {
			return false
		}
	} else if (statusCode === PaymentDataResultType.INVALID_VATID_NUMBER) {
		await Dialog.message(
			lang.makeTranslation("invalidVatIdNumber_msg", lang.get("invalidVatIdNumber_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : "")),
		)
	} else if (statusCode === PaymentDataResultType.CREDIT_CARD_DECLINED) {
		await Dialog.message(
			lang.makeTranslation("creditCardDeclined_msg", lang.get("creditCardDeclined_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : "")),
		)
	} else if (statusCode === PaymentDataResultType.CREDIT_CARD_CVV_INVALID) {
		await Dialog.message("creditCardCVVInvalid_msg")
	} else if (statusCode === PaymentDataResultType.PAYMENT_PROVIDER_NOT_AVAILABLE) {
		await Dialog.message(
			lang.makeTranslation(
				"paymentProviderNotAvailableError_msg",
				lang.get("paymentProviderNotAvailableError_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : ""),
			),
		)
	} else if (statusCode === PaymentDataResultType.OTHER_PAYMENT_ACCOUNT_REJECTED) {
		await Dialog.message(
			lang.makeTranslation(
				"paymentAccountRejected_msg",
				lang.get("paymentAccountRejected_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : ""),
			),
		)
	} else if (statusCode === PaymentDataResultType.CREDIT_CARD_DATE_INVALID) {
		await Dialog.message("creditCardExprationDateInvalid_msg")
	} else if (statusCode === PaymentDataResultType.CREDIT_CARD_NUMBER_INVALID) {
		await Dialog.message(
			lang.makeTranslation(
				"creditCardNumberInvalid_msg",
				lang.get("creditCardNumberInvalid_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : ""),
			),
		)
	} else if (statusCode === PaymentDataResultType.COULD_NOT_VERIFY_VATID) {
		await Dialog.message(
			lang.makeTranslation(
				"invalidVatIdValidationFailed_msg",
				lang.get("invalidVatIdValidationFailed_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : ""),
			),
		)
	} else if (statusCode === PaymentDataResultType.CREDIT_CARD_VERIFICATION_LIMIT_REACHED) {
		await Dialog.message(
			lang.makeTranslation(
				"creditCardVerificationLimitReached_msg",
				lang.get("creditCardVerificationLimitReached_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : ""),
			),
		)
	} else {
		await Dialog.message(
			lang.makeTranslation(
				"otherPaymentProviderError_msg",
				lang.get("otherPaymentProviderError_msg") + (isSignup ? " " + lang.get("accountWasStillCreated_msg") : ""),
			),
		)
	}

	return false
}

export function validatePaymentData({
	paymentMethod,
	country,
	accountingInfo,
	isBusiness,
}: {
	paymentMethod: PaymentMethodType
	country: Country | null
	accountingInfo: AccountingInfo
	isBusiness: boolean
}): TranslationKey | null {
	if (!paymentMethod) {
		return "invoicePaymentMethodInfo_msg"
	} else if (paymentMethod === PaymentMethodType.Invoice) {
		if (!isOnAccountAllowed(country, accountingInfo, isBusiness)) {
			return "paymentMethodNotAvailable_msg"
		} else {
			return null
		}
	} else if (paymentMethod === PaymentMethodType.Paypal) {
		return accountingInfo.paypalBillingAgreement != null ? null : "paymentDataPayPalLogin_msg"
	} else {
		return null
	}
}

/**
 * Return all visible payment methods that are selectable for the user
 **/
export function getVisiblePaymentMethods({
	isBusiness,
	isBankTransferAllowed,
	accountingInfo,
	upgradeType,
}: {
	isBusiness: boolean
	isBankTransferAllowed: boolean
	accountingInfo: AccountingInfo | null
	upgradeType: UpgradeType
}): Array<{
	name: string
	value: { paymentMethod: PaymentMethodType; form: PaymentDataInput }
}> {
	const isFreePlan = locator.logins.getUserController().isFreeAccount()
	const currentPaymentMethod = accountingInfo?.paymentMethod
	const availablePaymentMethods = []
	// Only show credit cards or PayPal for users that either
	// Have no payment method and are not on an app
	// Have a payment method set that is non-external
	// Have an external payment method, are on a free plan and are on web/desktop
	if (
		(!currentPaymentMethod && !EnvProviderSingleton.envProvider.isExternalPaymentSetup()) ||
		(currentPaymentMethod && !isExternalPaymentMethod(currentPaymentMethod as PaymentMethodType)) ||
		(isFreePlan &&
			isExternalPaymentMethod(currentPaymentMethod as PaymentMethodType) &&
			EnvProviderSingleton.envProvider.getPaymentSetup() === PaymentSetup.Default)
	) {
		availablePaymentMethods.push({
			name: lang.get("paymentMethodCreditCard_label"),
			value: { paymentMethod: PaymentMethodType.CreditCard, form: PaymentDataInput.CreditCard },
		})
		availablePaymentMethods.push({
			name: "PayPal",
			value: { paymentMethod: PaymentMethodType.Paypal, form: PaymentDataInput.Paypal },
		}) // Only shown when upgrading and not on external payment setup
	}

	// ** Bank Transfers **
	// show bank transfer in case of business use, even if it is not available for the selected country
	if ((isBusiness && isBankTransferAllowed) || accountingInfo?.paymentMethod === PaymentMethodType.Invoice) {
		availablePaymentMethods.push({
			name: getPaymentMethodName(PaymentMethodType.Invoice),
			value: { paymentMethod: PaymentMethodType.Invoice, form: PaymentDataInput.AccountBalance },
		})
	}

	// ** Account Balance **
	// show account balance only if this is the current payment method
	if (accountingInfo?.paymentMethod === PaymentMethodType.AccountBalance) {
		availablePaymentMethods.push({
			name: lang.get("paymentMethodAccountBalance_label"),
			value: { paymentMethod: PaymentMethodType.AccountBalance, form: PaymentDataInput.AccountBalance },
		})
	}

	// Show Google or Apple only if
	// the payment setup is Google/Apple
	// and the user don't have an external payment method already set
	// and the user is a free account
	if (EnvProviderSingleton.envProvider.getPaymentSetup() === PaymentSetup.Playstore && isFreePlan) {
		// ** Google Play Store **
		availablePaymentMethods.push({
			name: "Google",
			value: { paymentMethod: PaymentMethodType.GooglePlay, form: PaymentDataInput.GooglePlay },
		})
	} else if (EnvProviderSingleton.envProvider.getPaymentSetup() === PaymentSetup.Appstore && isFreePlan) {
		// ** App Store **
		availablePaymentMethods.push({
			name: "App Store",
			value: { paymentMethod: PaymentMethodType.AppStore, form: PaymentDataInput.AppStore },
		})
	}
	if (
		upgradeType !== "Signup" &&
		((!currentPaymentMethod && !EnvProviderSingleton.envProvider.isExternalPaymentSetup()) ||
			(currentPaymentMethod && !isExternalPaymentMethod(currentPaymentMethod as PaymentMethodType)))
	) {
		// ** Other Payment Methods **
		availablePaymentMethods.push({
			name: lang.getTranslationText("alternativePaymentMethods_label"),
			value: { paymentMethod: PaymentMethodType.AccountBalance, form: PaymentDataInput.Other },
		})
	}
	return availablePaymentMethods
}

export function validateInvoiceData({ address, isBusiness }: { address: string; isBusiness: boolean }): TranslationKey | null {
	if (isBusiness && (address.trim() === "" || address.split("\n").length > 5)) {
		return "invoiceAddressInfoBusiness_msg"
	}
	// no error
	return null
}

export function getInvoiceData({
	address,
	country,
	isBusiness,
	vatNumber,
}: {
	address: string
	country: Country
	isBusiness: boolean
	vatNumber: string
}): InvoiceData {
	return {
		invoiceAddress: address,
		country: country,
		vatNumber: country?.t === CountryType.EU && isBusiness ? vatNumber : "",
	}
}

type NewAccountFailure =
	// this is an error we (or the user) can recover from
	| { variant: "recoverableFailure"; errorMessageId: TranslationKey }
	// we don't know what went wrong exactly. in this case we abort the signup flow
	| { variant: "fatalFailure"; errorMessageId: TranslationKey | null }

type NewAccountSuccess =
	// we successfully created a new account
	{ variant: "success"; newAccountData: NewAccountData }

// creating an account can fail for numerous reasons that need to be handled differently.
// if successful, we pass the new account data in the result.
type NewAccountResult = NewAccountFailure | NewAccountSuccess

/**
 * @return Signs the user up, if no captcha is needed or it has been solved correctly
 */
export async function signup(
	mailAddress: string,
	password: string,
	registrationCode: string,
	isBusinessUse: boolean,
	isPaidSubscription: boolean,
	campaignToken: string | null,
	powChallengeSolution: Promise<PowSolution>,
): Promise<NewAccountResult> {
	const { customerFacade, logins, identityKeyCreator } = locator

	const operation = locator.operationProgressTracker.startNewOperation()
	const signupActionPromise: Promise<NewAccountResult> = customerFacade.generateSignupKeys(operation.id).then(async (keyPairs) => {
		const regDataId = await runCaptchaFlow({
			mailAddress,
			isBusinessUse,
			isPaidSubscription,
			campaignToken,
			powChallengeSolution,
		})
		if (regDataId) {
			const app = ClientDetectorSingleton.clientDetector.isCalendarApp() ? SubscriptionApp.Calendar : SubscriptionApp.Mail
			const recoverCode = await customerFacade.signup(keyPairs, regDataId, mailAddress, password, registrationCode, lang.code, app)
			let userGroupId
			if (!logins.isUserLoggedIn()) {
				// we do not know the userGroupId at group creation time,
				// so we log in and create the identity key pair now

				// Create a throwaway temporary session
				// This will prevent postloginutils from showing the `shouldShowUpgrade` Dialog on the payment page
				const sessionData = await logins.createSession(mailAddress, password, SessionType.Temporary)

				userGroupId = sessionData.userGroupInfo.group
			} else {
				userGroupId = logins.getUserController().userGroupInfo.group
			}
			await identityKeyCreator.createIdentityKeyPair(
				userGroupId,
				{
					object: keyPairs[0], // user group key pair
					version: 0, //new group
				},
				[],
			)

			return {
				variant: "success",
				newAccountData: {
					mailAddress,
					password,
					recoverCode,
				},
			}
		} else {
			return {
				variant: "fatalFailure",
				errorMessageId: null,
			}
		}
	})

	return showProgressDialog("createAccountRunning_msg", signupActionPromise, { progressStream: operation.progress })
		.catch(
			ofClass(
				InvalidDataError,
				() =>
					({
						variant: "fatalFailure",
						errorMessageId: "invalidRegistrationCode_msg",
					}) as const,
			),
		)
		.catch(
			ofClass(PreconditionFailedError, (e) =>
				e.data === "registration-mail-address-unavailable"
					? ({
							variant: "recoverableFailure",
							errorMessageId: "mailAddressNA_msg",
						} as const)
					: ({
							variant: "fatalFailure",
							errorMessageId: "invalidSignup_msg",
						} as const),
			),
		)
		.finally(() => operation.done())
}

// returns an error message if we had a failure and the user can fix the problem
export async function createAccount(data: UpgradeSubscriptionData | SignupViewModel): Promise<NewAccountFailure | null> {
	// this is true if we trigger an upgrade while logged in
	if (data.customer) return null
	data.emailInputStore = assertNotNull(data.emailInputStore)
	data.passwordInputStore = assertNotNull(data.passwordInputStore)
	data.powChallengeSolutionPromise = assertNotNull(data.powChallengeSolutionPromise)
	data.registrationCode = assertNotNull(data.registrationCode)
	const newAccountResult = await signup(
		data.emailInputStore,
		data.passwordInputStore,
		data.registrationCode,
		data.options.businessUse(),
		data.targetPlanType !== PlanType.Free,
		data.registrationDataId,
		data.powChallengeSolutionPromise,
	)

	if (newAccountResult.variant !== "success") {
		return newAccountResult
	}

	data.newAccountData = newAccountResult.newAccountData

	if (!data.customer || !data.accountingInfo) {
		const userController = locator.logins.getUserController()
		data.customer = await userController.reloadCustomer()
		const customerInfo = await userController.loadCustomerInfo()
		data.accountingInfo = await locator.entityClient.load(AccountingInfoTypeRef, idToElementId(customerInfo.accountingInfo))
	}

	// If the user has selected a paid plan we want to prevent them from selecting a free plan at this point,
	// since the account will be PAID_SUBSCRIPTION_NEEDED state if the user selects free
	data.acceptedPlans = data.acceptedPlans.filter((plan) => plan !== PlanType.Free)
	return null
}

export interface CCViewModel {
	validateCreditCardPaymentData(): TranslationKey | null

	setCreditCardData(data: CreditCard | null): void

	getCreditCardData(): CreditCard
}

export type SubscriptionActionButtons = Record<AvailablePlanType, lazy<PrimaryButtonAttrs>>

/** Subscription type passed from the website */
export const PlanTypeParameter = Object.freeze({
	FREE: "free",
	REVOLUTIONARY: "revolutionary",
	LEGEND: "legend",
	ESSENTIAL: "essential",
	ADVANCED: "advanced",
	UNLIMITED: "unlimited",
})

export function getPreselectedPlanType(subscriptionParams: SubscriptionParameters | null): PlanType {
	if (subscriptionParams == null) {
		return PlanType.Legend
	}

	switch (subscriptionParams.subscription) {
		case PlanTypeParameter.FREE:
			return PlanType.Free
		case PlanTypeParameter.REVOLUTIONARY:
			return PlanType.Revolutionary
		case PlanTypeParameter.LEGEND:
			return PlanType.Legend
		case PlanTypeParameter.ESSENTIAL:
			return PlanType.Essential
		case PlanTypeParameter.ADVANCED:
			return PlanType.Advanced
		case PlanTypeParameter.UNLIMITED:
			return PlanType.Unlimited
		default:
			console.log("Unknown subscription passed: ", subscriptionParams)
			return PlanType.Legend
	}
}

export function getPrivateBusinessSwitchButton(businessUse: Stream<boolean>, availablePlans: readonly AvailablePlanType[], update?: VoidFunction): ButtonAttrs {
	const isBusiness = businessUse()
	return {
		label: isBusiness ? "privateUse_action" : "forBusiness_action",
		type: ButtonType.Primary,
		class: ["block"], // Use block class to override the `flex` class, thus allowing the button text to be wrapped using ellipses.
		icon: Styles.get().isMobileLayout()
			? null
			: m(Icon, {
					icon: isBusiness ? Icons.PersonFilled : Icons.SkyscraperOutline,
					size: IconSize.PX20,
					class: "mr-4",
					style: {
						fill: theme.primary,
						"vertical-align": "sub",
					},
				}),
		click: () => {
			businessUse(!isBusiness)
			update?.()
		},
		isDisabled: !isPersonalPlanAvailable(availablePlans),
	}
}
