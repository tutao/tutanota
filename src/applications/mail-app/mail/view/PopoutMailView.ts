import m, { Children, Vnode } from "mithril"
import type { TopLevelView } from "../../../../ui/base/TopLevelView.js"
import { progressIcon } from "../../../../ui/base/Icon.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { theme } from "../../../../ui/theme.js"
import { Styles } from "../../../../ui/styles.js"
import { px, size } from "../../../../ui/size.js"
import { responsiveCardHMargin } from "../../../../ui/cards.js"
import { mailLocator } from "../../mailLocator.js"
import { MailViewer } from "./MailViewer.js"
import { MailPopoutToolbar } from "./MailPopoutToolbar.js"
import { getPopoutMailActions, loadPopoutMailViewModel } from "./MailPopout.js"
import type { MailViewerViewModel } from "./MailViewerViewModel.js"
import type { UndoModel } from "../../UndoModel.js"

type LoadState = { state: "loading" } | { state: "failed" } | { state: "loaded"; viewModel: MailViewerViewModel; undoModel: UndoModel }

/**
 * Content of the standalone window of a mail that was popped out of an app window, see ApplicationWindow.popout.
 * The window is logged in as the user of that window, so it shows the mail with the viewer of any mail of the mailbox, with its banners and its details,
 * and has the actions of the toolbar of the mail viewer. For a mail from an .eml file see {@link EmlWindowView}.
 */
export class PopoutMailView implements TopLevelView {
	private loadState: LoadState = { state: "loading" }

	constructor() {
		this.view = this.view.bind(this)
		this.load()
	}

	private async load() {
		try {
			const mailId = await mailLocator.desktopSystemFacade.getPopoutMailId()
			const viewModel = mailId == null ? null : await loadPopoutMailViewModel(mailId)
			if (viewModel == null) {
				this.loadState = { state: "failed" }
			} else {
				document.title = viewModel.getSubject()
				this.loadState = { state: "loaded", viewModel, undoModel: await mailLocator.undoModel() }
			}
		} catch (e) {
			console.warn("could not load the popped out mail", e)
			this.loadState = { state: "failed" }
		}
		m.redraw()
	}

	view(_vnode: Vnode): Children {
		const loadState = this.loadState
		return m(".fill-absolute.flex.col", { style: { backgroundColor: theme.surface_container } }, [
			loadState.state === "loaded" ? this.renderToolbar(loadState) : null,
			m(".flex-grow.rel", this.renderContent(loadState)),
		])
	}

	private renderToolbar({ viewModel, undoModel }: LoadState & { state: "loaded" }): Children {
		return m(
			// hidden when printing, only the mail is printed. Like in the toolbar of the mail view the actions are on the right.
			".flex.items-center.justify-end.noprint.plr-8.gap-4",
			{ style: { minHeight: px(size.core_48), borderBottom: `1px solid ${theme.outline_variant}` } },
			m(MailPopoutToolbar, { viewModel, actions: getPopoutMailActions(viewModel, undoModel, () => window.close()) }),
		)
	}

	private renderContent(loadState: LoadState): Children {
		switch (loadState.state) {
			case "loading":
				return m(".flex.justify-center.items-center.fill-absolute", progressIcon())
			case "failed":
				return m(".flex.justify-center.items-center.fill-absolute.pb-16.pt-16", lang.get("emlCouldNotBeRead_msg"))
			case "loaded": {
				const { viewModel, undoModel } = loadState
				// there is no other mail to go back to, clicking the header collapses the mail and with it the banners
				if (viewModel.isCollapsed()) viewModel.expandMail(Promise.resolve())
				const { toolbar, more } = getPopoutMailActions(viewModel, undoModel, () => window.close())
				// same structure as ConversationViewer so that the card looks like the one of any other mail
				return m(
					".fill-absolute.nav-bg.flex.col",
					m(
						".flex-grow.overflow-y-scroll",
						m(
							".mlr-safe-inset",
							m(
								".border-radius-12.rel",
								{
									class: responsiveCardHMargin(),
									style: {
										backgroundColor: theme.surface,
										marginLeft: Styles.get().isSingleColumnLayout() ? undefined : px(size.spacing_16),
									},
								},
								m(MailViewer, {
									mailViewerViewModel: viewModel,
									isPrimary: true,
									defaultQuoteBehavior: "expand",
									moreActions: more,
									deleteAction: toolbar.deleteAction ?? null,
									trash: toolbar.trash ?? null,
								}),
							),
						),
					),
				)
			}
		}
	}
}
