import m, { Children, Component, Vnode } from "mithril"
import { IconButton } from "../../../../ui/base/IconButton.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { createDropdown } from "../../../../ui/base/Dropdown.js"
import { getMailActionAttrs, singleMailViewerMoreActions } from "./MailViewerUtils.js"
import type { PopoutMailActions } from "./MailPopout.js"
import type { MailViewerViewModel } from "./MailViewerViewModel.js"

export interface MailPopoutToolbarAttrs {
	viewModel: MailViewerViewModel
	actions: PopoutMailActions
}

/**
 * Toolbar for a mail that is popped out of an app window. The mail is in the mailbox, so it offers the same actions as the toolbar of the mail viewer does.
 * A mail from a file has its own toolbar, see {@link EmlFileToolbar}.
 */
export class MailPopoutToolbar implements Component<MailPopoutToolbarAttrs> {
	view({ attrs: { viewModel, actions } }: Vnode<MailPopoutToolbarAttrs>): Children {
		const { toolbar, more } = actions
		// like in the toolbar of the mail viewer, there is no replying in the spam folder
		const replyActions = toolbar.markNotSpam
			? []
			: getMailActionAttrs({
					edit: toolbar.edit,
					cancelScheduled: toolbar.cancelScheduled,
					reply: toolbar.reply,
					replyAll: toolbar.replyAll,
					forward: toolbar.forward,
				})
		const otherActions = getMailActionAttrs({ ...toolbar, edit: null, cancelScheduled: null, reply: null, replyAll: null, forward: null })
		const moreActions = singleMailViewerMoreActions(viewModel, { ...more })
		return m(".flex.ml-between-4.items-center", [
			replyActions.map((attrs) => m(IconButton, attrs)),
			replyActions.length > 0 ? m(".nav-bar-spacer") : null,
			otherActions.map((attrs) => m(IconButton, attrs)),
			moreActions.length > 0
				? m(IconButton, { label: "more_label", icon: Icons.More, click: createDropdown({ lazyButtons: () => moreActions, width: 300 }) })
				: null,
		])
	}
}
