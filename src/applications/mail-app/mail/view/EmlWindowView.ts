import m, { Children, Vnode } from "mithril"
import type { TopLevelView } from "../../../../ui/base/TopLevelView.js"
import { IconButton } from "../../../../ui/base/IconButton.js"
import { InfoBanner } from "../../../../ui/base/InfoBanner.js"
import { Icons } from "../../../../ui/base/icons/Icons.js"
import { Dialog } from "../../../../ui/base/Dialog.js"
import { progressIcon } from "../../../../ui/base/Icon.js"
import { isFileReference } from "../../../../entities/tutanota/Utils.js"
import { isNotNull } from "../../../../platform-kit/utils"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { isDarkTheme, theme } from "../../../../ui/theme.js"
import { px, size } from "../../../../ui/size.js"
import { mailLocator } from "../../mailLocator.js"
import { EmlMailViewer } from "./EmlMailViewer.js"
import type { EmlMail } from "../model/EmlParser.js"

type LoadState = { state: "loading" } | { state: "failed" } | { state: "loaded"; mail: EmlMail }

/**
 * Content of the standalone window that is opened for an .eml file, see ApplicationWindow.emlPath.
 * It shows only the mail and a bar with actions. Nothing here needs a login except for the import, which is handed over to the app window.
 */
export class EmlWindowView implements TopLevelView {
	private loadState: LoadState = { state: "loading" }
	private showExternalContent = false
	private forceLightMode = false
	private showImportBanner = true
	/** a mail of the mailbox that was popped out of the app window, it does not need to be imported and is not "from a file" */
	private fromMailbox = false

	constructor() {
		this.view = this.view.bind(this)
		this.load()
	}

	private async load() {
		try {
			const { desktopSystemFacade, emlParser } = mailLocator
			// either a mail that is already loaded in another window or a file
			const popout = await desktopSystemFacade.getPopoutMail()
			this.fromMailbox = popout != null
			const mail = popout != null ? await emlParser.fromPopoutMail(popout) : await emlParser.parse(await desktopSystemFacade.getEmlWindowFile())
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
		return m(".fill-absolute.flex.col", { style: { backgroundColor: theme.surface_container } }, [
			loadState.state === "loaded" ? this.renderActions(loadState.mail) : null,
			m(".flex-grow.rel", this.renderContent(loadState)),
		])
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
					// the bytes of the attachments of a mail from a mailbox are not here, the window that the mail comes from gets them
					openAttachment: (attachment) =>
						isFileReference(attachment)
							? mailLocator.desktopSystemFacade.openPopoutAttachment(attachment.location)
							: mailLocator.fileController.openDataFile(attachment),
					saveAttachment: (attachment) =>
						isFileReference(attachment)
							? mailLocator.desktopSystemFacade.savePopoutAttachment(attachment.location)
							: mailLocator.fileController.saveDataFile(attachment),
				})
		}
	}

	private renderActions(mail: EmlMail): Children {
		return m(
			// hidden when printing, only the mail is printed
			".flex.items-center.noprint.plr-8.gap-4",
			{ style: { minHeight: px(size.core_48), borderBottom: `1px solid ${theme.outline_variant}` } },
			[
				m(IconButton, { icon: Icons.PrinterFilled, label: "print_action", click: () => window.print() }),
				m(IconButton, { icon: Icons.UnorderedList, label: "showHeaders_action", click: () => this.showHeaders(mail) }),
				mail.hasExternalContent && !this.showExternalContent
					? m(IconButton, { icon: Icons.PictureFilled, label: "showImages_action", click: () => (this.showExternalContent = true) })
					: null,
				isDarkTheme()
					? m(IconButton, {
							icon: this.forceLightMode ? Icons.LightbulbOutline : Icons.LightbulbFilled,
							label: this.forceLightMode ? "viewInDarkMode_action" : "viewInLightMode_action",
							click: () => (this.forceLightMode = !this.forceLightMode),
						})
					: null,
				m(".flex-grow"),
				this.fromMailbox ? null : m(IconButton, { icon: Icons.CloudDownloadFilled, label: "import_action", click: () => this.importMail() }),
			],
		)
	}

	/** The warnings in the header of the mail. Add new ones here. */
	private renderBanners(mail: EmlMail): Children[] {
		return [this.showImportBanner && !this.fromMailbox ? this.renderImportBanner() : null, this.renderExternalContentBanner(mail)].filter(isNotNull)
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
				icon: Icons.CloudDownloadFilled,
				buttons: [
					{ label: "import_action", click: () => this.importMail() },
					{ label: "close_alt", click: () => (this.showImportBanner = false) },
				],
			}),
		)
	}

	private async showHeaders(mail: EmlMail) {
		const { showHeaderDialog } = await import("./MailViewerUtils.js")
		await showHeaderDialog(Promise.resolve(mail.headers))
	}

	/** The app window asks for the login if necessary and imports the file, see DesktopDesktopSystemFacade. */
	private async importMail() {
		try {
			await mailLocator.desktopSystemFacade.importEmlFromWindow()
		} catch (e) {
			console.warn("could not import eml file", e)
			await Dialog.message("unknownError_msg")
		}
	}
}
