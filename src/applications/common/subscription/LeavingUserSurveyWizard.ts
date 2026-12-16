import { createWizardDialog, wizardPageWrapper } from "../../../ui/base/WizardDialog.js"
import { LeavingUserSurveyCategoryPage, LeavingUserSurveyPageAttrs } from "./LeavingUserSurveyCategoryPage.js"
import { defer } from "@tutao/utils"
import { LeavingUserSurveyFeedbackPage } from "./LeavingUserSurveyFeedbackPage.js"
import { DialogType } from "../../../ui/base/Dialog.js"
import { WindowFacadeSingleton } from "../misc/WindowFacade"

export type LeavingUserSurveyData = {
	category: NumberString | null
	reason: NumberString | null
	details: string | null
	// we need a separate submit flag, because the user might go back from page 2 and cancel the dialog,
	// in which case the values will be set
	submitted: boolean
	// whether the dropdown should include the 'price' category
	showPriceCategory: boolean
	// whether the message displayed below the image should address a downgrading or deleting user
	showDowngradeMessage: boolean
}

export async function showLeavingUserSurveyWizard(showPriceCategory: boolean, showDowngradeMessage: boolean): Promise<LeavingUserSurveyData> {
	let category: NumberString | null = null
	let reason: string | null = null
	let details: string | null = null
	let submitted: boolean = false

	const leavingUserSurveyData: LeavingUserSurveyData = {
		category,
		reason,
		details,
		submitted,
		showPriceCategory,
		showDowngradeMessage,
	}

	const wizardPages = [
		wizardPageWrapper(LeavingUserSurveyCategoryPage, new LeavingUserSurveyPageAttrs(leavingUserSurveyData)),
		//wizardPageWrapper(LeavingUserSurveyReasonPage, new LeavingUserSurveyPageAttrs(leavingUserSurveyData)),
		wizardPageWrapper(LeavingUserSurveyFeedbackPage, new LeavingUserSurveyPageAttrs(leavingUserSurveyData)),
	]
	const deferred = defer<LeavingUserSurveyData>()

	const wizardBuilder = createWizardDialog({
		data: leavingUserSurveyData,
		pages: wizardPages,
		closeAction: async () => {
			deferred.resolve(leavingUserSurveyData)
		},
		dialogType: DialogType.EditLarge,
		cancelButtonText: "surveySkip_action",
		windowFacade: WindowFacadeSingleton.windowFacade,
	})

	wizardBuilder.dialog.show()
	return deferred.promise
}
