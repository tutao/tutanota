import m, { Children, Vnode } from "mithril"
import type { TopLevelView } from "../../../../ui/base/TopLevelView.js"
import { progressIcon } from "../../../../ui/base/Icon.js"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { theme } from "../../../../ui/theme.js"
import { DesktopWindowToolbar } from "../../../../ui/DesktopToolbars.js"
import { useSpaciousCardSpacing } from "../../../../ui/cards.js"
import type { MailViewerViewModel } from "./MailViewerViewModel.js"
import { mailLocator } from "../../mailLocator.js"
import { ConversationViewer } from "./ConversationViewer.js"
import { MailPopoutToolbar } from "./MailPopoutToolbar.js"
import { getPopoutMailActions, loadPopoutConversationViewModel } from "./MailPopout.js"
import type { ConversationViewModel } from "./ConversationViewModel.js"
import type { UndoModel } from "../../UndoModel.js"

type LoadState = { state: "loading" } | { state: "failed" } | { state: "loaded"; viewModel: ConversationViewModel; undoModel: UndoModel }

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

	/** Like in the main window, the toolbar acts on the latest mail of the conversation, or on the mail itself if only that is shown. */
	private actionableViewModel(viewModel: ConversationViewModel): MailViewerViewModel {
		return viewModel.getLatestMail()?.viewModel ?? viewModel.primaryViewModel()
	}

	private renderToolbar({ viewModel, undoModel }: LoadState & { state: "loaded" }): Children {
		const actionable = this.actionableViewModel(viewModel)
		return m(DesktopWindowToolbar, [
			m(".flex-grow"),
			m(MailPopoutToolbar, { viewModel: actionable, actions: getPopoutMailActions(actionable, undoModel, () => window.close()) }),
		])
	}

	private renderContent(loadState: LoadState): Children {
		switch (loadState.state) {
			case "loading":
				return m(".flex.justify-center.items-center.fill-absolute", progressIcon())
			case "failed":
				return m(".flex.justify-center.items-center.fill-absolute.pb-16.pt-16", lang.get("emlCouldNotBeRead_msg"))
			case "loaded": {
				const { viewModel, undoModel } = loadState
				const actionsFor = (mailViewModel: MailViewerViewModel) => getPopoutMailActions(mailViewModel, undoModel, () => window.close())
				return m(ConversationViewer, {
					viewModel,
					actionableMailViewerViewModel: () => this.actionableViewModel(viewModel),
					// there is no slider animation to wait for
					delayBodyRendering: Promise.resolve(),
					deleteAction: (mailViewModel) => actionsFor(mailViewModel).toolbar.deleteAction ?? null,
					trash: (mailViewModel) => actionsFor(mailViewModel).toolbar.trash ?? null,
					moreActions: (mailViewModel) => actionsFor(mailViewModel).more,
				})
			}
		}
	}
}
