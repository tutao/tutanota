import m, { Children, Vnode } from "mithril"
import type { TopLevelView } from "../../../../ui/base/TopLevelView.js"
import { InfoBanner } from "../../../../ui/base/InfoBanner.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { progressIcon } from "../../../../ui/base/Icon.js"
import { isNotNull } from "../../../../platform-kit/utils"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { theme } from "../../../../ui/theme.js"
import { BackgroundColumnLayout } from "../../../../ui/BackgroundColumnLayout.js"
import { DesktopViewerToolbar } from "../../../../ui/DesktopToolbars.js"
import { useSpaciousCardSpacing } from "../../../../ui/cards.js"
import { mailLocator } from "../../mailLocator.js"
import { EmlMailViewer } from "./EmlMailViewer.js"
import type { EmlMail } from "../model/EmlParser.js"
import { EmlFileToolbar } from "./EmlFileToolbar.js"

type LoadState = { state: "loading" } | { state: "failed" } | { state: "loaded"; mail: EmlMail }

/**
 * Content of the standalone window that is opened for an .eml file, see ApplicationWindow.emlPath.
 * It shows only the mail and a bar with actions. Nothing here needs a login except for the import, which is handed over to the app window.
 * A mail of a mailbox that is popped out is not handled here, it has actions and the viewer of any mail, see {@link PopoutMailView}.
 */
export class EmlWindowView implements TopLevelView {
	private loadState: LoadState = { state: "loading" }
	private showExternalContent = false
	private forceLightMode = false
	private showImportBanner = true
	/** set once the import was requested, so that it is only done once per window */
	private importRequested = false

	constructor() {
		this.view = this.view.bind(this)
		useSpaciousCardSpacing()
		this.load()
	}

	private async load() {
		try {
			const { desktopSystemFacade, emlParser } = mailLocator
			const mail = await emlParser.parse(await desktopSystemFacade.getEmlWindowFile())
			document.title = mail.subject
			this.loadState = { state: "loaded", mail }
		} catch (e) {
			console.warn("could not read eml file", e)
			this.loadState = { state: "failed" }
		}
		m.redraw()
	}

	view(_vnode: Vnode): Children {
		const loadState = this.loadState
		const toolbar = () => (loadState.state === "loaded" ? m(DesktopViewerToolbar, { standalone: true }, this.renderActions(loadState.mail)) : null)
		// same layout as the viewer of the main window, only that there is no list next to it
		return m(BackgroundColumnLayout, {
			backgroundColor: theme.surface_container,
			// the windows are narrow, which would make the layout use the mobile header, but they always show the toolbar
			mobileHeader: toolbar,
			desktopToolbar: toolbar,
			columnLayout: this.renderContent(loadState),
		})
	}

	private renderContent(loadState: LoadState): Children {
		switch (loadState.state) {
			case "loading":
				return m(".flex.justify-center.items-center.fill-absolute", progressIcon())
			case "failed":
				return m(".flex.justify-center.items-center.fill-absolute.pb-16.pt-16", lang.get("emlCouldNotBeRead_msg"))
			case "loaded":
				return m(EmlMailViewer, {
					mail: loadState.mail,
					showExternalContent: this.showExternalContent,
					forceLightMode: this.forceLightMode,
					banners: this.renderBanners(loadState.mail),
					openAttachment: (attachment) => mailLocator.fileController.openDataFile(attachment),
					saveAttachment: (attachment) => mailLocator.fileController.saveDataFile(attachment),
				})
		}
	}

	private renderActions(mail: EmlMail): Children {
		return m(EmlFileToolbar, {
			mail,
			showExternalContent: this.showExternalContent,
			showExternalContentAction: () => (this.showExternalContent = true),
			forceLightMode: this.forceLightMode,
			toggleForceLightMode: () => (this.forceLightMode = !this.forceLightMode),
			importEml: this.importRequested ? null : () => this.importMail(),
		})
	}

	/** The warnings in the header of the mail. Add new ones here. */
	private renderBanners(mail: EmlMail): Children[] {
		return [this.showImportBanner ? this.renderImportBanner() : null, this.renderExternalContentBanner(mail)].filter(isNotNull)
	}

	private renderExternalContentBanner(mail: EmlMail): Children | null {
		if (!mail.hasExternalContent || this.showExternalContent) return null
		// hidden when printing, only the mail is printed
		return m(
			".noprint",
			m(InfoBanner, {
				message: "contentBlocked_msg",
				icon: Icons.PictureFilled,
				buttons: [{ label: "showBlockedContent_action", click: () => (this.showExternalContent = true) }],
			}),
		)
	}

	private renderImportBanner(): Children {
		// hidden when printing, only the mail is printed
		return m(
			".noprint",
			m(InfoBanner, {
				message: "emlFromFile_msg",
				icon: Icons.CloudUploadFilled,
				buttons: [
					// the file was handed over to the app window, there is nothing to click anymore
					...(this.importRequested ? [] : [{ label: "import_action" as const, click: () => this.importMail() }]),
					{ label: "close_alt", click: () => (this.showImportBanner = false) },
				],
			}),
		)
	}

	/** The app window asks for the login if necessary and imports the file, see DesktopDesktopSystemFacade. */
	private async importMail() {
		// the request may wait for the login, further clicks must not queue more imports of the same file
		if (this.importRequested) return
		this.importRequested = true
		m.redraw()
		try {
			await mailLocator.desktopSystemFacade.importEmlFromWindow()
		} catch (e) {
			console.warn("could not import eml file", e)
			// allow another try
			this.importRequested = false
			m.redraw()
			await Dialog.message("unknownError_msg")
		}
	}
}
