import { deviceConfig } from "../misc/DeviceConfig.js"
import { completeEvaluationStage, completeTriggerStage, TriggerType } from "./UserSatisfactionUtils.js"
import { MultiPageDialog } from "../../../ui/dialogs/MultiPageDialog.js"
import m from "mithril"
import { DateTime } from "luxon"
import { ButtonType } from "../../../ui/base/Button.js"
import { WindowFacadeSingleton } from "../misc/WindowFacade.js"
import { noOp } from "@tutao/utils"
import { DeclinedPage } from "./pages/DeclinedPage"
import { UpgradedPage } from "./pages/UpgradedPage"
import { locator } from "../api/main/CommonLocator"
import { createSurveyData, createSurveyDataPostIn, SurveyService_POST } from "@tutao/entities/sys"
import { SURVEY_VERSION_NUMBER } from "../subscription/LeavingUserSurveyConstants"
import { SurveyDataType } from "./pages/SuggestionPage"
import { showProgressDialog } from "../../../ui/dialogs/ProgressDialog"
import { showSnackBar } from "../../../ui/base/SnackBar"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

let lastUpgradeDeclined: number = 0
export type UserUpgradedDeclinedDialogPages = "upgraded" | "declined"

export interface UserUpgradedDeclinedDialogState {
	feedbackInputText: string
}

export async function showPostUpgradeFeedbackDialog(triggerType: TriggerType): Promise<void> {
	completeTriggerStage(triggerType)

	const data: UserUpgradedDeclinedDialogState = {
		feedbackInputText: "",
	}
	//Show dialog only every ten minutes to prevent abuse
	if (lastUpgradeDeclined + 1000 * 60 * 10 < Date.now()) {
		const dialog = new MultiPageDialog<UserUpgradedDeclinedDialogPages>(
			triggerType === "DidUpgrade" ? "upgraded" : "declined",
			(dialog) => ({
				upgraded: {
					content: m(UpgradedPage, {
						triggerType,
						dialog,
						data,
					}),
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
				declined: {
					content: m(DeclinedPage, {
						triggerType,
						dialog,
						data,
					}),
					rightAction: {
						label: "notNow_label",
						click: () => dialog.close(),
						title: "notNow_label",
						type: ButtonType.Secondary,
					},
				},
			}),
			WindowFacadeSingleton.windowFacade,
			"auto",
		).getDialog()
		lastUpgradeDeclined = Date.now()
		dialog.show()
	}
}

export async function sendSurveyData(attrs: UserUpgradedDeclinedDialogState, triggerType: TriggerType) {
	const send = async () => {
		await locator.serviceExecutor.execute(
			SurveyService_POST,
			createSurveyDataPostIn({
				surveyData: createSurveyData({
					version: SURVEY_VERSION_NUMBER,
					category: "5", // 5 == "Other"
					details: attrs.feedbackInputText,
					reason: "33", // 33 == "Provide details"
					clientVersion: env.versionNumber,
					clientPlatform: ClientDetectorSingleton.clientDetector.getClientPlatform().valueOf().toString(),
				}),
				surveyType: triggerType === "DidUpgrade" ? SurveyDataType.UPGRADED.toString() : SurveyDataType.DECLINED.toString(),
			}),
			null,
		)
	}

	await showProgressDialog("sendingEvaluation_msg", send())

	void showSnackBar({
		message: "ratingFeedbackSent_msg",
		button: {
			label: "ok_action",
			click: noOp,
		},
		waitingTime: 300,
	})
}
