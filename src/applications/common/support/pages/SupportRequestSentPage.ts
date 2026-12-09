import m from "mithril"
import Mithril, { Children, Component } from "mithril"
import { Card } from "../../../../ui/base/Card.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { SectionButton } from "../../../../ui/base/buttons/SectionButton.js"
import { WindowFacadeSingleton } from "../../misc/WindowFacade.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { EnvProviderSingleton, TutanotaConstants } from "@tutao/app-env"
import { SupportDialogState } from "../SupportDialog.js"
import { getSupportUsageTestStage } from "../SupportUsageTestUtils.js"
import { DynamicColorSvg } from "../../../../ui/base/DynamicColorSvg.js"
import { ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"

type SupportRequestSentPageAttrs = {
	data: SupportDialogState
}

export class SupportRequestSentPage implements Component<SupportRequestSentPageAttrs> {
	async oninit({ attrs: { data } }: Mithril.Vnode<SupportRequestSentPageAttrs>): Promise<void> {
		const selectedTopic = data.selectedTopic()
		const selectedCategory = data.selectedCategory()

		if (selectedCategory != null) {
			const result = (selectedTopic?.issueEN ?? `${selectedCategory.nameEN}_other`).replaceAll(" ", "")

			const sendStage = getSupportUsageTestStage(4)
			sendStage.setMetric({ name: "Result", value: result })
			void sendStage.complete()
		}
	}

	view(): Children {
		const isCalendarApp = ClientDetectorSingleton.clientDetector.isCalendarApp()

		return m(
			".pt-16.pb-16.flex.gap-16.col",
			m(
				Card,
				m(
					".plr-16",
					m(".h4.pb-8.pt-8", lang.get("supportRequestReceived_title")),
					m("p.m-0", lang.get("supportRequestReceived_msg")),
					m(
						".mt-32.mb-8",
						{},
						m(
							".pb-16.block.full-width.height-100p",
							m(DynamicColorSvg, {
								path: `${EnvProviderSingleton.envProvider.getPathPrefix()}/images/leaving-wizard/other.svg`,
							}),
						),
					),
				),
			),
			isCalendarApp
				? m(Card, { shouldDivide: true }, m(".plr-12.pt-16.pb-16", "You can access the response in Tuta Mail using your Tuta Calendar credentials."), [
						m(SectionButton, {
							text: "getTutaMail_action",
							onclick: () => {
								WindowFacadeSingleton.windowFacade.openLink(
									EnvProviderSingleton.envProvider.isIOSApp()
										? TutanotaConstants.TUTA_MAIL_APP_STORE_URL
										: TutanotaConstants.TUTA_MAIL_GOOGLE_PLAY_URL,
								)
							},
							rightIcon: { icon: Icons.DownloadFilled, title: "download_action" },
						}),
						m(SectionButton, {
							text: "viewInWeb_action",
							onclick: () => {
								WindowFacadeSingleton.windowFacade.openLink("https://app.tuta.com/")
							},
							rightIcon: { icon: Icons.OpenFilled, title: "open_action" },
						}),
					])
				: null,
		)
	}
}
