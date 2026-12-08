import m, { Children, Vnode } from "mithril"
import type { TopLevelView } from "../../../../ui/base/TopLevelView.js"
import { progressIcon } from "../../../../ui/base/Icon.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { theme } from "../../../../ui/theme.js"
import { BackgroundColumnLayout } from "../../../../ui/BackgroundColumnLayout.js"
import { DesktopViewerToolbar } from "../../../../ui/DesktopToolbars.js"
import { useSpaciousCardSpacing } from "../../../../ui/cards.js"
import { mailLocator } from "../../mailLocator.js"
import { ConversationViewer } from "./ConversationViewer.js"
import { MailViewerActions } from "./MailViewerToolbar.js"
import { loadPopoutConversationViewModel, PopoutMailActionHost } from "./MailPopout.js"
import { MailActions } from "./MailActions.js"
import type { ConversationViewModel } from "./ConversationViewModel.js"

type LoadState = { state: "loading" } | { state: "failed" } | { state: "loaded"; viewModel: ConversationViewModel; actions: MailActions }

/**
 * Content of the standalone window of a mail that was popped out of an app window, see ApplicationWindow.popout.
 * The window is logged in as the user of that window, so it shows the mail with the viewer of any mail of the mailbox, with its banners and its details,
 * and has the actions of the toolbar of the mail viewer. Depending on the setting "Conversation thread" it shows the whole conversation or just the mail.
 * For a mail from an .eml file see {@link EmlWindowView}.
 */
export class PopoutMailView implements TopLevelView {
	private loadState: LoadState = { state: "loading" }

	constructor() {
		this.view = this.view.bind(this)
		useSpaciousCardSpacing()
		this.load()
	}

	private async load() {
		try {
			const mailId = await mailLocator.desktopSystemFacade.getPopoutMailId()
			const viewModel = mailId == null ? null : await loadPopoutConversationViewModel(mailId)
			if (viewModel == null) {
				this.loadState = { state: "failed" }
			} else {
				document.title = viewModel.primaryViewModel().getSubject()
				const host = new PopoutMailActionHost(mailLocator.mailModel, viewModel, () => window.close())
				mailLocator.eventController.addEntityUpdatesListener(host.entityUpdatesListener)
				this.loadState = { state: "loaded", viewModel, actions: new MailActions(host, await mailLocator.undoModel()) }
			}
		} catch (e) {
			console.warn("could not load the popped out mail", e)
			this.loadState = { state: "failed" }
		}
		m.redraw()
	}

	view(_vnode: Vnode): Children {
		const loadState = this.loadState
		const toolbar = () => (loadState.state === "loaded" ? m(DesktopViewerToolbar, { standalone: true }, this.renderToolbar(loadState)) : null)
		// same layout as the viewer of the main window, only that there is no list next to it
		return m(BackgroundColumnLayout, {
			backgroundColor: theme.surface_container,
			// the windows are narrow, which would make the layout use the mobile header, but they always show the toolbar
			mobileHeader: toolbar,
			desktopToolbar: toolbar,
			columnLayout: this.renderContent(loadState),
		})
	}

	private renderToolbar({ viewModel, actions }: LoadState & { state: "loaded" }): Children {
		return m(MailViewerActions, actions.getSingleMailViewerActionsAttrs(viewModel))
	}

	private renderContent(loadState: LoadState): Children {
		switch (loadState.state) {
			case "loading":
				return m(".flex.justify-center.items-center.fill-absolute", progressIcon())
			case "failed":
				return m(".flex.justify-center.items-center.fill-absolute.pb-16.pt-16", lang.get("emlCouldNotBeRead_msg"))
			case "loaded": {
				const { viewModel, actions } = loadState
				return m(ConversationViewer, {
					viewModel,
					actionableMailViewerViewModel: () => actions.getReplyableViewModel(viewModel),
					// there is no slider animation to wait for
					delayBodyRendering: Promise.resolve(),
					deleteAction: (mailViewModel) => actions.getDeleteActionForMail(mailViewModel),
					trash: (mailViewModel) => actions.getTrashActionForMail(mailViewModel),
					moreActions: (mailViewModel) => actions.getMoreActionsForMail(mailViewModel),
				})
			}
		}
	}
}
