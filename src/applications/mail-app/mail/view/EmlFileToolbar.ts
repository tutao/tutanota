import m, { Children, Component, Vnode } from "mithril"
import { IconButton } from "../../../../ui/base/IconButton.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { isDarkTheme } from "../../../../ui/theme.js"
import type { EmlMail } from "../model/EmlParser.js"

export interface EmlFileToolbarAttrs {
	mail: EmlMail
	showExternalContent: boolean
	showExternalContentAction: () => unknown
	forceLightMode: boolean
	toggleForceLightMode: () => unknown
	/** hands the file over to the app window, see DesktopDesktopSystemFacade.importEmlFromWindow */
	importEml: () => unknown
}

/**
 * Toolbar for the mail from an .eml file. The mail is not in any mailbox, so there is nothing to do with it besides looking at it,
 * until it is imported. A mail of a mailbox has its own toolbar, see {@link MailPopoutToolbar}.
 */
export class EmlFileToolbar implements Component<EmlFileToolbarAttrs> {
	view({ attrs }: Vnode<EmlFileToolbarAttrs>): Children {
		return [
			m(IconButton, { icon: Icons.PrinterFilled, label: "print_action", click: () => window.print() }),
			m(IconButton, { icon: Icons.UnorderedList, label: "showHeaders_action", click: () => this.showHeaders(attrs.mail) }),
			attrs.mail.hasExternalContent && !attrs.showExternalContent
				? m(IconButton, { icon: Icons.PictureFilled, label: "showImages_action", click: attrs.showExternalContentAction })
				: null,
			isDarkTheme()
				? m(IconButton, {
						icon: attrs.forceLightMode ? Icons.LightbulbOutline : Icons.LightbulbFilled,
						label: attrs.forceLightMode ? "viewInDarkMode_action" : "viewInLightMode_action",
						click: attrs.toggleForceLightMode,
					})
				: null,
			m(".flex-grow"),
			m(IconButton, { icon: Icons.CloudDownloadFilled, label: "import_action", click: attrs.importEml }),
		]
	}

	private async showHeaders(mail: EmlMail) {
		const { showHeaderDialog } = await import("./MailViewerUtils.js")
		await showHeaderDialog(Promise.resolve(mail.headers))
	}
}
