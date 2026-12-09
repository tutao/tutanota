import m, { Children, Component, Vnode } from "mithril"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { WindowFacadeSingleton } from "../../misc/WindowFacade.js"
import { EnvProviderSingleton, TutanotaConstants } from "@tutao/app-env"
import { completeRatingStage, TriggerType } from "../UserSatisfactionUtils.js"
import { deviceConfig } from "../../misc/DeviceConfig.js"
import { ImageWithOptionsDialog } from "../../../../ui/dialogs/ImageWithOptionsDialog"
import { px } from "../../../../ui/size.js"
import { ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"

interface RateUsPageAttrs {
	triggerType: TriggerType
	dialog: Dialog
}

export class RateUsPage implements Component<RateUsPageAttrs> {
	private isAndroid = EnvProviderSingleton.envProvider.isAndroidApp()
	view({ attrs: { dialog, triggerType } }: Vnode<RateUsPageAttrs>): Children {
		return m(ImageWithOptionsDialog, {
			image: `/images/dynamic-color-svg/rate-us.svg`,
			imageStyle: { maxWidth: px(320) },
			titleText: "ratingGooglePlay_title",
			messageText: this.isAndroid ? "ratingGooglePlay_msg" : "ratingTrustpilot_msg",
			mainActionText: "rateUs_action",
			mainActionClick: () => {
				this.handleRateUsClick(dialog, triggerType)
			},
			subActionText: "maybeLater_action",
			subActionClick: () => {
				dialog.close()
				completeRatingStage(triggerType, "MaybeLater")
			},
		})
	}
	private handleRateUsClick = (dialog: Dialog, triggerType: TriggerType) => {
		dialog.close()
		deviceConfig.setLastRatingPromptedDate(new Date())
		completeRatingStage(triggerType, "RateUs")
		if (this.isAndroid) {
			WindowFacadeSingleton.windowFacade.openLink(
				ClientDetectorSingleton.clientDetector.isCalendarApp()
					? TutanotaConstants.TUTA_CALENDAR_GOOGLE_PLAY_URL
					: TutanotaConstants.TUTA_MAIL_GOOGLE_PLAY_URL,
			)
		} else {
			WindowFacadeSingleton.windowFacade.openLink(TutanotaConstants.TRUST_PILOT_LINK)
		}
	}
}
