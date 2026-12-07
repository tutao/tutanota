import m, { Children, Component, Vnode, VnodeDOM } from "mithril"
import { lang } from "../../../../ui/utils/LanguageViewModel.js"
import { isDarkTheme, theme } from "../../../../ui/theme.js"
import { Styles } from "../../../../ui/styles.js"
import { applyDarkThemeFix } from "./MailGuiUtils.js"
import { px, size } from "../../../../ui/size.js"
import { isSpaciousCardSpacing, responsiveCardHMargin, responsiveCardHPadding } from "../../../../ui/cards.js"
import { AttachmentBubble, getAttachmentType } from "../../../../ui/AttachmentBubble.js"
import { formatDateWithWeekdayAndTime } from "../../../../ui/utils/Formatter.js"
import { getMailAddressDisplayText, MailBundleRecipient } from "../../../common/mailFunctionality/SharedMailUtils.js"
import type { DataFile } from "../../../../entities/tutanota/Utils.js"
import type { EmlMail } from "../model/EmlParser.js"

export type EmlMailViewerAttrs = {
	mail: EmlMail
	/** whether the external content of the mail (e.g. remote images) is displayed */
	showExternalContent: boolean
	/** show the mail like on paper even if the app is in dark mode */
	forceLightMode: boolean
	/** warnings shown in the header of the mail, like in the header of a mail from a mailbox */
	banners: ReadonlyArray<Children>
	openAttachment: (file: DataFile) => unknown
	saveAttachment: (file: DataFile) => unknown
}

/**
 * Read-only display of a mail that was read from an .eml file and is not stored in a mailbox.
 *
 * It intentionally does not share code with {@link MailViewer} which is built around a persisted mail
 * (loading, entity updates, reply/move/label actions, content blocking, quote collapsing).
 */
export class EmlMailViewer implements Component<EmlMailViewerAttrs> {
	private shadowRoot: ShadowRoot | null = null
	private renderedMail: EmlMail | null = null
	private renderedKey: string | null = null

	view({ attrs }: Vnode<EmlMailViewerAttrs>): Children {
		const { mail } = attrs
		// same structure as ConversationViewer and MailViewer so that the card looks like the one of any other mail
		return m(".fill-absolute.nav-bg.flex.col", [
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
								// so that the end of the scrolling is not exactly where the card ends
								marginBottom: px(size.spacing_16),
								// column resize element takes some space, reduce margin to make the gap smaller
								marginLeft: isSpaciousCardSpacing() && !Styles.get().isSingleColumnLayout() ? px(size.spacing_16) : undefined,
							},
						},
						m(".mail-viewer.overflow-x-hidden", [
							m(".header.selectable", [
								this.renderAddressesAndDate(mail),
								this.renderAttachments(attrs),
								// like in MailViewerHeader the banners take the place of the divider
								attrs.banners.length > 0
									? attrs.banners.map((banner) => m("." + responsiveCardHMargin(), banner))
									: m("hr.hr.mt-4." + responsiveCardHMargin()),
							]),
							m("h4.font-weight-600.mt-16.mb-16.text-break.selectable." + responsiveCardHMargin(), mail.subject),
							// the body is rendered into a shadow root so that the styles of the mail can not leak into the app
							m(
								".flex-grow.scroll-x.pt-16.pb-16.border-radius-12" + (isDarkTheme() && attrs.forceLightMode ? ".bg-white.content-black" : ""),
								{ class: responsiveCardHPadding() },
								m(".body"),
							),
						]),
					),
				),
			),
		])
	}

	oncreate(vnode: VnodeDOM<EmlMailViewerAttrs>) {
		this.renderBody(vnode)
	}

	onupdate(vnode: VnodeDOM<EmlMailViewerAttrs>) {
		this.renderBody(vnode)
	}

	private renderBody(vnode: VnodeDOM<EmlMailViewerAttrs>) {
		const { mail, showExternalContent, forceLightMode } = vnode.attrs
		const key = `${showExternalContent}-${forceLightMode}-${isDarkTheme()}`
		if (this.renderedMail === mail && this.renderedKey === key && this.shadowRoot?.isConnected) return
		const dom = vnode.dom.querySelector(".body") as HTMLElement
		// attachShadow throws if the element already has a shadow root, i.e. when the element was kept by mithril
		this.shadowRoot = dom.shadowRoot ?? dom.attachShadow({ mode: "open" })
		this.shadowRoot.replaceChildren()

		const wrapNode = document.createElement("div")
		wrapNode.className = "drag selectable touch-callout break-word-links"
		wrapNode.style.lineHeight = "1.5"
		// the body was sanitized by the EmlParser
		const template = document.createElement("template")
		template.innerHTML = showExternalContent ? mail.bodyWithExternalContent : mail.body
		wrapNode.appendChild(isDarkTheme() && !forceLightMode ? applyDarkThemeFix(template.content) : template.content)
		// "align" on the top level content causes overflow, see MailViewer
		for (const child of Array.from(wrapNode.children)) {
			child.removeAttribute("align")
		}
		this.shadowRoot.appendChild(Styles.get().getStyleSheetElement("main"))
		this.shadowRoot.appendChild(wrapNode)
		this.renderedMail = mail
		this.renderedKey = key
	}

	private renderAddressesAndDate(mail: EmlMail): Children {
		const sender = mail.from.map(this.displayText).join(", ")
		const recipients = [...mail.to, ...mail.cc, ...mail.bcc]
		return m(".flex.col.pt-16.pb-4", { class: responsiveCardHMargin() }, [
			m(".small.text-break", sender),
			m(".flex", [
				m(".small.text-break.flex-grow", lang.get("to_label") + ": " + recipients.map(this.displayText).join(", ")),
				mail.date ? m(".small.font-weight-600.no-wrap.ml-8", { style: { color: theme.on_surface } }, formatDateWithWeekdayAndTime(mail.date)) : null,
			]),
		])
	}

	private displayText(recipient: MailBundleRecipient): string {
		return getMailAddressDisplayText(recipient.name ?? null, recipient.address, false)
	}

	private renderAttachments(attrs: EmlMailViewerAttrs): Children {
		const { attachments } = attrs.mail
		if (attachments.length === 0) return null
		return m(
			".flex.flex-wrap.gap-8.mt-8",
			{ class: responsiveCardHMargin() },
			attachments.map((file) => this.renderAttachment(file, attrs)),
		)
	}

	private renderAttachment(file: DataFile, attrs: EmlMailViewerAttrs): Children {
		return m(AttachmentBubble, {
			attachment: file,
			remove: null,
			download: () => attrs.saveAttachment(file),
			open: () => attrs.openAttachment(file),
			attachmentExtensionButton: [],
			saveToDrive: null,
			fileImport: null,
			type: getAttachmentType(file.mimeType, file.name),
		})
	}
}
