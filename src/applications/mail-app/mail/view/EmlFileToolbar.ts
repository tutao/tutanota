import m, { Children, Component, Vnode } from "mithril"
import { IconButton } from "../../../../ui/base/IconButton.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { getPrintMailAction, getToggleLightModeButtonAttrs, mailViewerMoreActions, showHeaderDialog } from "./MailViewerUtils.js"
import type { EmlMail } from "../model/EmlParser.js"

export interface EmlFileToolbarAttrs {
	mail: EmlMail
	showExternalContent: boolean
	showExternalContentAction: () => unknown
	forceLightMode: boolean
	toggleForceLightMode: () => unknown
	/** hands the file over to the app window, see DesktopDesktopSystemFacade.importEmlFromWindow */
	importEml: (() => unknown) | null
}

/**
 * Toolbar for the mail from an .eml file. The mail is not in any mailbox, so there is nothing to do with it besides looking at it,
 * until it is imported. A mail of a mailbox has the toolbar of the mail viewer, see {@link MailViewerActions}.
 */
export class EmlFileToolbar implements Component<EmlFileToolbarAttrs> {
	view({ attrs }: Vnode<EmlFileToolbarAttrs>): Children {
		// same buttons (labels and icons) as the toolbar and the menu of the mail viewer, see MailViewerActions
		const mailActions = mailViewerMoreActions({
			printAction: getPrintMailAction(),
			showHeaders: () => this.showHeaders(attrs.mail),
			showImagesAction: attrs.mail.hasExternalContent && !attrs.showExternalContent ? attrs.showExternalContentAction : undefined,
		})
		const toggleLightMode = getToggleLightModeButtonAttrs(attrs.forceLightMode, attrs.toggleForceLightMode)
		return m(".flex.ml-between-4.items-center", [
			...mailActions.map((action) => m(IconButton, action)),
			toggleLightMode ? m(IconButton, toggleLightMode) : null,
			m(".nav-bar-spacer"),
			attrs.importEml ? m(IconButton, { icon: Icons.CloudUploadFilled, label: "import_action", click: attrs.importEml }) : null,
		])
	}

	private async showHeaders(mail: EmlMail) {
		await showHeaderDialog(Promise.resolve(mail.headers))
	}
}
