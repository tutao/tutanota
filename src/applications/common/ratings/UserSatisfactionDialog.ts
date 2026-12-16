import { deviceConfig } from "../misc/DeviceConfig.js"
import { completeEvaluationStage, completeTriggerStage, createEvent, shouldShowSatisfactionDialog, TriggerType } from "./UserSatisfactionUtils.js"
import { MultiPageDialog } from "../../../ui/dialogs/MultiPageDialog.js"
import { EvaluationPage } from "./pages/EvaluationPage.js"
import m from "mithril"
import { DateTime } from "luxon"
import { ButtonType } from "../../../ui/base/Button.js"
import { RateUsPage } from "./pages/RateUsPage.js"
import { SupportTutaPage } from "./pages/SupportTutaPage.js"
import { DissatisfactionPage } from "./pages/DissatisfactionPage.js"
import { SuggestionPage } from "./pages/SuggestionPage.js"
import { lang } from "../../../ui/utils/LanguageViewModel.js"
import Stream from "mithril/stream"
import { SupportDialogState } from "../support/SupportDialog.js"
import { showSnackBar } from "../../../ui/base/SnackBar.js"
import { WindowFacadeSingleton } from "../misc/WindowFacade.js"
import { EnvProviderSingleton, TutanotaConstants } from "@tutao/app-env"
import { noOp } from "@tutao/utils"
import { Dialog } from "../../../ui/base/Dialog.js"
import { createUserSettingsGroupRoot, SupportCategory, SupportTopic } from "@tutao/entities/tutanota"
import { locator } from "../api/main/CommonLocator.js"
import { showProgressDialog } from "../../../ui/dialogs/ProgressDialog.js"
import { ImageWithOptionsDialog } from "../../../ui/dialogs/ImageWithOptionsDialog.js"
import { px } from "../../../ui/size.js"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

export type UserSatisfactionDialogPage = "evaluation" | "dissatisfaction" | "rateUs" | "thankYou" | "supportTuta" | "suggestion" | "contactSupport"

export async function showUserSatisfactionDialog(
	triggerType: TriggerType,
	initialPage: "evaluation" | "suggestion" = triggerType === "ManualFeedback" || triggerType === "DriveBeta" ? "suggestion" : "evaluation",
): Promise<void> {
	const { ContactSupportPage } = await import("../support/pages/ContactSupportPage.js")
	if (triggerType !== "ManualFeedback" && locator.logins.getUserController().userSettingsGroupRoot.satisfactionDialogDisabled) {
		return
	}
	completeTriggerStage(triggerType)

	deviceConfig.setNextEvaluationDate(DateTime.now().plus({ month: 4 }).toJSDate())

	const data: SupportDialogState = {
		canHaveEmailSupport: true,
		isExternalUser: false,
		selectedCategory: Stream<SupportCategory | null>(null),
		selectedTopic: Stream<SupportTopic | null>(null),
		categories: [],
		supportRequestHtml: "",
		isSupportRequestEmpty: true,
		shouldIncludeLogs: Stream(true),
		logs: Stream([]),
		contactTemplate: Stream(""),
		helpText: Stream(lang.get("supportForm_msg")),
	}

	const dialog = new MultiPageDialog<UserSatisfactionDialogPage>(
		initialPage,
		(dialog, navigateToPage, goBack) => ({
			evaluation: {
				content: m(EvaluationPage, {
					triggerType,
					dialog,
					navigate: navigateToPage,
				}),
				leftAction: {
					label: "neverAgain_label",
					type: ButtonType.Secondary,
					click: async () => {
						if (!(await Dialog.confirm("disableSatisfactionDialogConfirm_msg", "neverAgain_label"))) return
						const userController = locator.logins.getUserController()
						const settings = createUserSettingsGroupRoot(userController.userSettingsGroupRoot)
						settings.satisfactionDialogDisabled = true
						await showProgressDialog("pleaseWait_msg", locator.entityClient.update(settings))
						userController.userSettingsGroupRoot.satisfactionDialogDisabled = true
						dialog.close()
					},
				},
				rightAction: {
					label: "notNow_label",
					click: () => {
						dialog.close()
						deviceConfig.setNextEvaluationDate(DateTime.now().plus({ months: 1 }).toJSDate())
						completeEvaluationStage(triggerType, "NotNow")
					},
					title: "notNow_label",
					type: ButtonType.Secondary,
				},
				// onClose handler is here because on android, using the back gesture causes the dialog to close.
				// This interaction shall be interpreted as a "Not now" response.
				onClose: () => {
					dialog.close()
					deviceConfig.setNextEvaluationDate(DateTime.now().plus({ months: 1 }).toJSDate())
					completeEvaluationStage(triggerType, "NotNow")
				},
			},
			rateUs: {
				content: m(RateUsPage, { triggerType, dialog }),
			},
			thankYou: {
				content: m(ImageWithOptionsDialog, {
					image: `${EnvProviderSingleton.envProvider.getPathPrefix()}/images/dynamic-color-svg/rate-us.svg`,
					imageStyle: { maxWidth: px(320) },
					titleText: "ratingGooglePlay_title",
					messageText: () => {
						const linkText = lang.getTranslationText("ratingBusinessContactLinkText_msg")
						const message = lang.getTranslation("ratingBusinessContact_msg", {
							"{link}": `<a href="https://tuta.com/business/contact" target="_blank" rel="noopener noreferrer" class="underline">${linkText}</a>`,
						})
						return m.trust(message.text)
					},
					mainActionText: "close_alt",
					mainActionClick: () => dialog.close(),
					subActionText: null,
					subActionClick: noOp,
				}),
			},
			dissatisfaction: {
				content: m(DissatisfactionPage, {
					dialog,
					navigate: navigateToPage,
				}),
				rightAction: {
					label: "notNow_label",
					click: () => dialog.close(),
					title: "notNow_label",
					type: ButtonType.Secondary,
				},
			},
			supportTuta: {
				content: m(SupportTutaPage, { dialog }),
				rightAction: {
					label: "notNow_label",
					type: ButtonType.Secondary,
					click: () => dialog.close(),
				},
			},
			suggestion: {
				title: "Feedback",
				content: m(SuggestionPage, { dialog, triggerType }),
				leftAction:
					initialPage === "evaluation"
						? {
								label: "back_action",
								type: ButtonType.Secondary,
								click: () => goBack(),
							}
						: undefined,
				rightAction: {
					label: initialPage === "evaluation" ? "notNow_label" : "close_alt",
					type: ButtonType.Secondary,
					click: () => dialog.close(),
				},
			},
			contactSupport: {
				content: m(ContactSupportPage, {
					data,
					isRating: true,
					onSuccess: () => onSupportRequestSend(dialog),
				}),
				title: lang.get("supportMenu_label"),
				rightAction: {
					label: "notNow_label",
					type: ButtonType.Secondary,
					click: () => dialog.close(),
				},
				leftAction: { type: ButtonType.Secondary, click: () => goBack(), label: "back_action", title: "back_action" },
			},
		}),
		WindowFacadeSingleton.windowFacade,
	).getDialog()

	dialog.show()
}

/**
 * If the client is on any app (Tuta Mail or Tuta Calendar), we save the current date as an event to determine if we want to trigger a "rate Tuta" dialog.
 */
export async function handleRatingByEvent(triggerType: TriggerType) {
	createEvent(deviceConfig)

	if (await shouldShowSatisfactionDialog(EnvProviderSingleton.envProvider.isApp())) {
		void showUserSatisfactionDialog(triggerType)
	}
}

function onSupportRequestSend(dialog: Dialog) {
	dialog.close()

	void showSnackBar({
		message: "ratingSupportContactedSnackbar_msg",
		button: ClientDetectorSingleton.clientDetector.isCalendarApp()
			? {
					label: lang.makeTranslation("", "Get Tuta Mail"),
					click: () =>
						WindowFacadeSingleton.windowFacade.openLink(
							EnvProviderSingleton.envProvider.isIOSApp()
								? TutanotaConstants.TUTA_MAIL_APP_STORE_URL
								: TutanotaConstants.TUTA_MAIL_GOOGLE_PLAY_URL,
						),
				}
			: {
					label: "ok_action",
					click: noOp,
				},
		waitingTime: 300,
	})
}
