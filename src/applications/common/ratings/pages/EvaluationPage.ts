import m, { Children, Component, Vnode } from "mithril"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { deviceConfig } from "../../misc/DeviceConfig.js"
import { locator } from "../../api/main/CommonLocator.js"
import { completeEvaluationStage, TriggerType } from "../UserSatisfactionUtils.js"
import { DateTime } from "luxon"
import { ImageWithOptionsDialog } from "../../../../ui/dialogs/ImageWithOptionsDialog"
import { UserSatisfactionDialogPage } from "../UserSatisfactionDialog.js"
import { px } from "../../../../ui/size.js"
import { EnvProvider } from "@tutao/app-env"
import { getCurrentDate } from "../../../mail-app/mail/MailUtils"
import { Singletons } from "../../../../platform-kit/singletons/singleton"

interface EvaluationPageAttrs {
	triggerType: TriggerType
	dialog: Dialog
	navigate: (page: UserSatisfactionDialogPage) => void
}

export class EvaluationPage implements Component<EvaluationPageAttrs> {
	view({ attrs }: Vnode<EvaluationPageAttrs>): Children {
		return m(ImageWithOptionsDialog, {
			image: `${Singletons.envProvider.getPathPrefix()}/images/dynamic-color-svg/love-it.svg`,
			imageStyle: { maxWidth: px(320) },
			titleText: "ratingHowAreWeDoing_title",
			messageText: "ratingExplanation_msg",
			mainActionText: "ratingLoveIt_label",
			mainActionClick: () => this.onMainActionClick(attrs),
			subActionText: "ratingNeedsWork_label",
			subActionClick: () => this.onSubActionClick(attrs),
		})
	}

	private async onMainActionClick({ dialog, navigate, triggerType }: EvaluationPageAttrs) {
		completeEvaluationStage(triggerType, "LoveIt")

		const lastRatingPromptedDate = deviceConfig.getLastRatingPromptedDate()

		// Did the user rate within the last year already?
		const hasRated =
			lastRatingPromptedDate != null && DateTime.fromJSDate(getCurrentDate()).diff(DateTime.fromJSDate(lastRatingPromptedDate), ["years"]).years <= 1

		if (!hasRated) {
			const env = Singletons.envProvider
			if (env.isIOSApp()) {
				// We cannot get the result of the user rating on iOS, so we have to set the date here.
				deviceConfig.setLastRatingPromptedDate(getCurrentDate())
				dialog.close()
				void locator.systemFacade.requestInAppRating()
			} else if (env.isBrowser() && Math.random() >= 0.25) {
				navigate("thankYou")
			} else {
				navigate("rateUs")
			}
		} else {
			navigate("supportTuta")
		}
	}

	private onSubActionClick({ triggerType, navigate }: EvaluationPageAttrs) {
		completeEvaluationStage(triggerType, "NeedsWork")

		navigate("dissatisfaction")
	}
}
