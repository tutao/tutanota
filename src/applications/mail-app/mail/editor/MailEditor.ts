import m, { Children, Component, Vnode } from "mithril"
import stream from "mithril/stream"
import Stream from "mithril/stream"
import {
	Contact,
	ContactTypeRef,
	ConversationEntry,
	ConversationEntryTypeRef,
	createTranslationGetIn,
	Mail,
	MailboxProperties,
	MailDetails,
	TranslationService_GET,
} from "@tutao/entities/tutanota"
import {
	Attachment,
	ConversationType,
	DataFile,
	ExternalImageRule,
	FileReference,
	isTutanotaFile,
	MailMethod,
	RecipientType,
	VerificationRecipients,
} from "../../../../entities/tutanota/Utils"
import { Editor, ImagePasteEvent } from "../../../../ui/editor/Editor"
import { createEditorFindTarget, FindReplaceBar, FindReplaceTarget } from "../../../../ui/editor/FindReplaceBar.js"
import {
	InitAsResponseArgs,
	SEND_LATER_MAX_DAYS_IN_FUTURE,
	SEND_LATER_MIN_MINUTES_IN_FUTURE,
	SendAtStatus,
	SendMailModel,
} from "../../../common/mailFunctionality/SendMailModel.js"
import { Dialog } from "../../../../ui/base/Dialog"
import { InfoLink, lang, Translation } from "../../../../ui/utils/LanguageViewModel"
import { MailboxDetail, MailboxModel } from "../../../common/mailFunctionality/MailboxModel.js"
import { checkApprovalStatus } from "../../../common/misc/LoginUtils"
import { locator } from "../../../common/api/main/CommonLocator"
import {
	ALLOWED_IMAGE_FORMATS,
	EnvProvider,
	FeatureType,
	MailAuthenticationStatus,
	ProgrammingError,
	TimeConstants,
	UNDO_SEND_TIMEOUT_SECONDS,
	UpgradePromptType,
} from "../../../../platform-kit/app-env"
import { isOfflineError, TooManyRequestsError } from "../../../../platform-kit/rest-client/error"
import type { DialogHeaderBarAttrs } from "../../../../ui/base/DialogHeaderBar"
import { Button, ButtonColor, ButtonType } from "../../../../ui/base/Button.js"
import { DropType, renderDragElement } from "../../../../ui/base/GuiUtils.js"
import { attachDropdown, createDropdown, DropdownChildAttrs } from "../../../../ui/base/Dropdown.js"
import { Icons } from "../../../../ui/base/icons/Icons"
import { animations, onbeforeremoveColapseAnimation, oncreateExpandAnimation, opacity } from "../../../../ui/animation/Animations"
import type { LegacyTextFieldAttrs } from "../../../../ui/base/LegacyTextField.js"
import { Autocomplete, LegacyTextField } from "../../../../ui/base/LegacyTextField.js"
import { attachDriveFile, chooseAndAttachFile, cleanupInlineAttachments, createAttachmentBubbleAttrs, getConfidentialStateMessage } from "./MailEditorViewModel"
import { ExpanderPanel } from "../../../../ui/base/Expander"
import { windowFacade } from "../../../common/misc/WindowFacade"
import { UserError } from "../../../common/api/main/UserError"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import { getHtmlSanitizer, HtmlSanitizer } from "../../../common/misc/HtmlSanitizer"
import { DropDownSelector, SelectorItemList } from "../../../../ui/base/DropDownSelector.js"
import { FileOpenError } from "../../../common/api/common/error/FileOpenError"
import {
	assertNotNull,
	cleanMatch,
	debounce,
	downcast,
	isEmpty,
	isNotEmpty,
	isNotNull,
	last,
	lazy,
	LazyLoaded,
	noOp,
	ofClass,
	promiseMap,
	throttle,
	typedValues,
} from "../../../../platform-kit/utils"
import {
	AttachmentDownloader,
	createInlineImage,
	replaceCidsWithInlineImages,
	replaceInlineImagesWithCids,
	showDownloadProgressDialog,
	showUndoMailSnackbar,
	UndoSnackbarResult,
} from "../view/MailGuiUtils"
import {
	appendEmailSignature,
	applyDarkThemeFixToSignatureHtml,
	EmailSignature,
	EmailSignatureContext,
	getAppliedSignatureElement,
	getSelectedEmailSignatureName,
	loadCustomEmailSignatures,
	replaceEmailSignature,
} from "../signature/Signature"
import { showTemplatePopupInEditor } from "../../templates/view/TemplatePopup"
import { registerTemplateShortcutListener } from "../../templates/view/TemplateShortcutListener"
import { TemplatePopupModel } from "../../templates/model/TemplatePopupModel"
import { createKnowledgeBaseDialogInjection } from "../../knowledgebase/view/KnowledgeBaseDialog"
import { KnowledgeBaseModel } from "../../knowledgebase/model/KnowledgeBaseModel"
import { Styles } from "../../../../ui/styles"
import { showMinimizedMailEditor } from "../view/MinimizedMailEditorOverlay"
import { MinimizedMailEditorViewModel, SaveErrorReason, SaveStatus, SaveStatusEnum } from "../model/MinimizedMailEditorViewModel"
import { fileListToArray } from "../../../../ui/utils/FileUtils"
import { parseMailtoUrl } from "../../../common/misc/parsing/MailAddressParser"
import { Shortcut } from "../../../../ui/utils/KeyManager"
import { showUserError } from "../../../common/misc/ErrorHandlerImpl"
import { MailRecipientsTextField } from "../../../common/gui/MailRecipientsTextField.js"
import { getContactDisplayName } from "../../../common/contactsFunctionality/ContactUtils.js"
import { ResolvableRecipient } from "../../../common/api/main/RecipientsModel"
import { animateToolbar, RichTextToolbar } from "../../../../ui/editor/RichTextToolbar.js"
import { FileController, readLocalFiles } from "../../../common/file/FileController"
import { IconButton, IconButtonAttrs } from "../../../../ui/base/IconButton.js"
import { BaseButton } from "../../../../ui/base/buttons/BaseButton.js"
import { EditorIcon, EditorIcons } from "../../../../ui/editor/EditorIcons.js"
import { IconSize } from "../../../../ui/base/Icon.js"
import { ToggleButton, ToggleButtonAttrs } from "../../../../ui/base/buttons/ToggleButton.js"
import { ButtonSize } from "../../../../ui/base/ButtonSize.js"
import { DialogInjectionRightAttrs } from "../../../../ui/base/DialogInjectionRight.js"
import { KnowledgebaseDialogContentAttrs } from "../../knowledgebase/view/KnowledgeBaseDialogContent.js"
import { RecipientsSearchModel } from "../../../common/misc/RecipientsSearchModel.js"
import { AttachmentBubble } from "../../../../ui/AttachmentBubble.js"
import { ContentBlockingStatus } from "../view/MailViewerViewModel.js"
import { BannerButtonAttrs, InfoBanner } from "../../../../ui/base/InfoBanner.js"
import { isCustomizationEnabledForCustomer } from "../../../common/api/common/utils/CustomerUtils.js"
import { PasswordField } from "../../../common/misc/passwords/PasswordField.js"
import { InlineImages } from "../../../common/mailFunctionality/inlineImagesUtils.js"
import {
	checkAttachmentSize,
	createNewContact,
	dialogTitleTranslationKey,
	getMailAddressDisplayText,
	getMailboxName,
	isUserMailbox,
	RecipientField,
} from "../../../common/mailFunctionality/SharedMailUtils.js"
import { mailLocator } from "../../mailLocator.js"

import { isDarkTheme, theme } from "../../../../ui/theme"
import { px, size } from "../../../../ui/size"

import type { AutosaveFacade, LocalAutosavedDraftData } from "../../../common/api/worker/facades/lazy/AutosaveFacade"
import { showOverwriteDraftDialog, showOverwriteRemoteDraftDialog } from "./OverwriteDraftDialogs"
import { DatePicker } from "../../../calendar-app/calendar/gui/pickers/DatePicker"
import { TimePicker, TimePickerAttrs } from "../../../calendar-app/calendar/gui/pickers/TimePicker"
import { Time } from "../../../common/calendar/Time"
import { getStartOfTheWeekOffsetForUser } from "../../../common/misc/weekOffset"
import { getTimeFormatForUser } from "../../../common/api/common/utils/UserUtils"
import { showNotAvailableForFreeDialog } from "../../../common/misc/SubscriptionDialogs"
import { deviceConfig } from "../../../common/misc/DeviceConfig"
import { showInfoSnackbar } from "../../../../ui/base/SnackBar"
import { loadMailDetails } from "../view/MailViewerUtils"
import { canSeeTutaLinks } from "../../../common/gui/base/TutaLinkUtils"
import { createDataFile } from "../../../common/api/worker/utils/DataFile"
import { ClientDetector } from "../../../../platform-kit/app-env/boot/ClientDetector"
import { Keys } from "../../../../ui/utils/KeyboardKeys"
import { DriveFile } from "@tutao/entities/drive"
import { ArchiveDataType } from "../../../../entities/sys/Utils"
import { TransferProgressDispatcher } from "../../../common/api/main/TransferProgressDispatcher"
import type { NativeFileApp } from "../../../../app-kit/native-bridge/common/FileApp"
import { formatDate, formatDateWithWeekdayAndYear } from "../../../../ui/utils/Formatter"
import { AriaPopupType } from "../../../../ui/AriaUtils"
import { keyboardEventFrom } from "../../../../ui/base/GuiUtils" // Interval where we save drafts locally.

// Interval where we save drafts locally.
//
// This will save while the user is typing, thus the user only loses a few seconds of progress at most if the app
// unexpectedly closes (crash, power outage, etc.).
const AUTOSAVE_LOCAL_TIMEOUT: number = TimeConstants.secondsToMillis(5)

// If the editor is left untouched for this amount of time, then the draft will automatically save to the server.
const AUTOSAVE_REMOTE_TIMEOUT: number = TimeConstants.minutesToMillis(5)

// Maximum allowed time before the undo button hides.
const UNDO_SEND_TIMEOUT: number = TimeConstants.secondsToMillis(UNDO_SEND_TIMEOUT_SECONDS)

export type MailEditorAttrs = {
	model: SendMailModel
	attachmentDownloader: AttachmentDownloader
	doBlockExternalContent: Stream<boolean>
	doShowToolbar: Stream<boolean>
	onChange?: () => unknown
	onclose?: (...args: Array<any>) => any
	selectedNotificationLanguage: Stream<string>
	dialog: lazy<Dialog>
	templateModel: TemplatePopupModel | null
	knowledgeBaseInjection: (editor: Editor) => Promise<DialogInjectionRightAttrs<KnowledgebaseDialogContentAttrs> | null>
	search: RecipientsSearchModel
	alwaysBlockExternalContent: boolean
}

export function createMailEditorAttrs(
	model: SendMailModel,
	attachmentDownloader: AttachmentDownloader,
	doBlockExternalContent: boolean,
	doFocusEditorOnLoad: boolean,
	dialog: lazy<Dialog>,
	templateModel: TemplatePopupModel | null,
	knowledgeBaseInjection: (editor: Editor) => Promise<DialogInjectionRightAttrs<KnowledgebaseDialogContentAttrs> | null>,
	search: RecipientsSearchModel,
	alwaysBlockExternalContent: boolean,
): MailEditorAttrs {
	return {
		model,
		attachmentDownloader,
		doBlockExternalContent: stream(doBlockExternalContent),
		doShowToolbar: stream<boolean>(false),
		selectedNotificationLanguage: stream(""),
		dialog,
		templateModel,
		knowledgeBaseInjection: knowledgeBaseInjection,
		search,
		alwaysBlockExternalContent,
	}
}

export class MailEditor implements Component<MailEditorAttrs> {
	private attrs: MailEditorAttrs

	editor: Editor

	private readonly recipientFieldTexts = {
		to: stream(""),
		cc: stream(""),
		bcc: stream(""),
	}

	templateModel: TemplatePopupModel | null
	knowledgeBaseInjection: DialogInjectionRightAttrs<KnowledgebaseDialogContentAttrs> | null = null
	sendMailModel: SendMailModel
	private areDetailsExpanded: boolean
	private recipientShowConfidential: Map<string, boolean> = new Map()
	private blockExternalContent: boolean
	private readonly alwaysBlockExternalContent: boolean = false
	// if we're set to block external content, but there is no content to block,
	// we don't want to show the banner.
	private blockedExternalContent: number = 0
	private shouldCollapseQuotedReply: boolean = true
	private collapsedReply: HTMLElement | null = null
	private forceLightMode: boolean = false
	private findBarVisible: boolean = false
	private findBarShowReplace: boolean = false
	private findBarInitialQuery: string = ""
	private findBarInstanceKey: number = 0
	private readonly findTarget: FindReplaceTarget

	private readonly htmlSanitizer: HtmlSanitizer = getHtmlSanitizer()

	private dateComponents: LazyLoaded<{ DatePicker: Class<DatePicker>; TimePicker: Class<TimePicker> }> = new LazyLoaded(async () => {
		const [{ DatePicker }, { TimePicker }] = await Promise.all([
			import("../../../calendar-app/calendar/gui/pickers/DatePicker.js"),
			import("../../../calendar-app/calendar/gui/pickers/TimePicker.js"),
		])
		m.redraw()
		return { DatePicker, TimePicker }
	})

	constructor(vnode: Vnode<MailEditorAttrs>) {
		const a = vnode.attrs
		this.attrs = a
		const model = a.model
		this.sendMailModel = model
		this.templateModel = a.templateModel
		this.blockExternalContent = a.doBlockExternalContent()
		this.alwaysBlockExternalContent = a.alwaysBlockExternalContent

		// if we have any CC/BCC recipients, we should show these so, should the user send the mail, they know where it will be going to
		this.areDetailsExpanded = model.bccRecipients().length + model.ccRecipients().length > 0

		this.editor = new Editor(
			200,
			(html, isPaste) => {
				const sanitized = this.htmlSanitizer.sanitizeFragment(html, {
					blockExternalContent: !isPaste && this.blockExternalContent,
				})

				if (isPaste && EnvProvider.get().isIOSApp()) {
					// For iOS, we want to clear styling because WebKit, when copying, includes way more styling than
					// desired (regardless of the origin of the text) and all of this styling is then pasted in. This
					// results in emails being sent with light text and sans-serif fonts that the user did not manually
					// put in.
					function stripStylingFromNode(n: HTMLElement | Node) {
						if (!("style" in n)) {
							// likely a text node (and either way won't have children)
							return
						}

						n.removeAttribute("style")

						for (const childElement of Array.from(n.children)) {
							stripStylingFromNode(childElement)
						}
					}

					for (const childElement of Array.from(sanitized.fragment.childNodes)) {
						stripStylingFromNode(childElement)
					}
				}

				this.blockedExternalContent = sanitized.blockedExternalContent

				return sanitized.fragment
			},
			null,
		)
		this.findTarget = createEditorFindTarget(this.editor)
		this.editor.setFindReplaceHandler((showReplace, initialQuery) => {
			this.findBarVisible = true
			this.findBarShowReplace = showReplace
			this.findBarInitialQuery = initialQuery
			this.findBarInstanceKey++
			m.redraw()
		})

		const startInlineAttachmentCleanup = debounce(50, () => {
			cleanupInlineAttachments(
				[this.editor.getDOM(), this.collapsedReply],
				model.getAttachments(),
				model.getRemovedInlineImages(),
				model.getNonInlineAttachmentsCids(),
			)
		})

		const onEditorChanged = () => {
			startInlineAttachmentCleanup()
			model.markAsChangedIfNecessary(true)
			m.redraw()
		}

		// call this async because the editor is not initialized before this mail editor dialog is shown
		this.editor.initialized.promise.then(() => {
			this.setEditorHtml(model.getBody())

			const editorDom = this.editor.getDOM()

			this.processInlineImages()
			const htmlBeforeProcessQuotedReply = editorDom.innerHTML
			this.editor.modifyDocument(() => {
				this.processQuotedReply(editorDom)
			})

			// Add mutation observer to remove attachments when corresponding DOM element is removed
			new MutationObserver(onEditorChanged).observe(this.editor.getDOM(), {
				attributes: false,
				childList: true,
				subtree: true,
			})
			// since the editor is the source for the body text, the model won't know if the body has changed unless we tell it
			this.editor.addChangeListener(() => {
				const editorDom = this.editor.getDOM()

				// Reset collapsed reply processing when all changes are undone
				if (editorDom.innerHTML === htmlBeforeProcessQuotedReply) {
					this.shouldCollapseQuotedReply = true
					this.collapsedReply = null
				}
				this.editor.modifyDocument(() => {
					// We process with modifyDocument to not raise an input event as that would cause an infinite loop
					this.processQuotedReply(editorDom)
				})

				model.setBody(this.getBodyHtml(editorDom))
			})
			this.editor.addEventListener("pasteImage", ({ detail }: ImagePasteEvent) => {
				const items = Array.from(detail.clipboardData.items)
				const imageItems = items.filter((item) => /image/.test(item.type))
				if (!imageItems.length) {
					return false
				}
				const file = imageItems[0]?.getAsFile()
				if (file == null) {
					return false
				}
				const reader = new FileReader()
				reader.onload = () => {
					if (reader.result == null || "string" === typeof reader.result) {
						return
					}
					const newInlineImages = [createDataFile(file.name, file.type, new Uint8Array(reader.result))]
					model.attachFiles(newInlineImages)
					this.insertInlineImages(model, newInlineImages)
				}
				reader.readAsArrayBuffer(file)
			})

			if (a.templateModel) {
				a.templateModel.init().then((templateModel) => {
					// add this event listener to handle quick selection of templates inside the editor
					registerTemplateShortcutListener(this.editor, templateModel)
				})
			}
		})

		model.onMailChanged.map(() => {
			this.attrs.onChange?.()
			m.redraw()
		})
		// Leftover text in recipient field is an error
		model.setOnBeforeSendFunction(() => {
			let invalidText = ""
			for (const leftoverText of typedValues(this.recipientFieldTexts)) {
				if (leftoverText().trim() !== "") {
					invalidText += "\n" + leftoverText().trim()
				}
			}

			if (invalidText !== "") {
				throw new UserError(lang.makeTranslation("invalidRecipients_msg", lang.get("invalidRecipients_msg") + invalidText))
			}

			if (model.getSendAtDate() != null && model.getSendAtStatus() !== SendAtStatus.WithinRange) {
				throw new UserError(lang.getTranslation("invalidSendLaterDate_msg"))
			}
		})
		const dialog = a.dialog()

		if (model.getConversationType() === ConversationType.REPLY || model.toRecipients().length) {
			dialog.setFocusOnLoadFunction(() => {
				this.editor.initialized.promise.then(() => this.editor.focus())
			})
		}

		const allowEditorOrNativeShortcut = () => true
		const shortcuts: Shortcut[] = [
			{
				key: Keys.SPACE,
				ctrlOrCmd: true,
				exec: () => this.openTemplates(),
				help: "openTemplatePopup_msg",
			}, // B (bold), I (italic), U (underline), K (link), Shift+V (plain paste), Z / Shift+Z (undo/redo) are handled by Squire / native inputs
			{
				key: Keys.B,
				ctrlOrCmd: true,
				exec: allowEditorOrNativeShortcut,
				help: "formatTextBold_msg",
			},
			{
				key: Keys.I,
				ctrlOrCmd: true,
				exec: allowEditorOrNativeShortcut,
				help: "formatTextItalic_msg",
			},
			{
				key: Keys.U,
				ctrlOrCmd: true,
				exec: allowEditorOrNativeShortcut,
				help: "formatTextUnderline_msg",
			},
			{
				key: Keys.K,
				ctrlOrCmd: true,
				exec: allowEditorOrNativeShortcut,
				help: "makeLink_action",
			},
			{
				key: Keys.V,
				ctrlOrCmd: true,
				shift: true,
				exec: allowEditorOrNativeShortcut,
				help: "pasteWithoutFormatting_action",
			},
			{
				key: Keys.Z,
				ctrlOrCmd: true,
				exec: allowEditorOrNativeShortcut,
				help: "undo_action",
			},
			{
				key: Keys.Z,
				ctrlOrCmd: true,
				shift: true,
				exec: allowEditorOrNativeShortcut,
				help: "redo_action",
			},
			{
				key: Keys.F,
				ctrlOrCmd: true,
				exec: () => {
					this.editor.openFindReplace(false)
				},
				help: "search_label",
			},
			{
				key: Keys.H,
				ctrlOrCmd: true,
				exec: () => {
					this.editor.openFindReplace(true)
				},
				help: "editorFindReplace_action",
			},
		]
		for (const shortcut of shortcuts) {
			dialog.addShortcut(shortcut)
		}
		this.editor.initialized.promise.then(() => {
			a.knowledgeBaseInjection(this.editor).then((injection) => {
				this.knowledgeBaseInjection = injection
				m.redraw()
			})
		})
	}

	private processQuotedReply(dom: HTMLElement): void {
		if (!this.shouldCollapseQuotedReply && this.collapsedReply == null) {
			// Nothing to collapse
			return
		}

		const alreadyCollapsedReply: HTMLElement | null = dom.querySelector("[tuta-collapsed-quote=true]")
		if (alreadyCollapsedReply == null && this.collapsedReply != null) {
			// Collapsed reply was removed from the dom at some point

			// It's possible there are more than one collapsable reply, but we only ever collapse one, so when it's removed, we expand,
			// this is to avoid collapsing another reply, which can lead to it being incorrectly replaced by the old one when expanding after undo.
			this.shouldCollapseQuotedReply = false
			return
		}

		// There's a chance there are more than one collapsable reply (this is the case for draft with inline replies),
		// we only select the last one, since it's likely to be the one with the most nested replies.
		let collapsableReply: HTMLElement | null = null
		if (this.collapsedReply == null) {
			this.collapsedReply = collapsableReply = dom.querySelector(".text_editor>.tutanota_quote:last-of-type>.tutanota_quote:last-of-type")
		}

		if (this.shouldCollapseQuotedReply) {
			const elementToReplace = alreadyCollapsedReply ?? collapsableReply
			if (elementToReplace != null) {
				// We recreate the already collapsed reply to re-add the click handler that would otherwise be removed by undo
				this.collapseQuotedReply(elementToReplace)
			} else {
				// Nothing to collapse
				this.shouldCollapseQuotedReply = false
			}
		} else {
			// Expands removed collapsed reply after undo
			this.expandQuotedReply(assertNotNull(alreadyCollapsedReply))
		}
	}

	private collapseQuotedReply(elementToReplace: HTMLElement): void {
		const quoteWrap = document.createElement("div")
		quoteWrap.setAttribute("tuta-collapsed-quote", "true")

		elementToReplace.replaceWith(quoteWrap)

		const quoteIndicator = document.createElement("div")
		quoteIndicator.style.borderLeft = `2px solid ${theme.outline}`
		quoteIndicator.style.paddingLeft = "2px"
		quoteIndicator.style.marginTop = px(size.spacing_16)

		m.render(
			quoteIndicator,
			m(
				".ml-8.fit-content",
				{
					style: {
						borderRadius: "25%",
						border: `1px solid ${theme.outline}`,
					},
				},
				m(IconButton, {
					icon: Icons.More,
					label: "showText_action",
					size: ButtonSize.Small,
					colors: ButtonColor.MailTextEditor,
					click: () => this.expandQuotedReply(quoteWrap),
				}),
			),
		)

		quoteWrap.appendChild(quoteIndicator)
	}

	private expandQuotedReply(quoteWrap: HTMLElement): void {
		this.shouldCollapseQuotedReply = false
		this.editor.modifyDocument(() => {
			quoteWrap.replaceWith(assertNotNull(this.collapsedReply))
		})
	}

	private setEditorHtml(html: string) {
		const template = document.createElement("template")
		template.innerHTML = html
		const signatureElement = getAppliedSignatureElement(template.content)
		if (signatureElement != null) {
			signatureElement.innerHTML = applyDarkThemeFixToSignatureHtml(signatureElement.innerHTML)
		}
		this.editor.setHTML(template.innerHTML)
	}

	private getBodyHtml(editorDom: HTMLElement): string {
		const modifiedDom = replaceInlineImagesWithCids(editorDom)
		const collapsedQuote = modifiedDom.querySelector("[tuta-collapsed-quote=true]")
		if (collapsedQuote != null) {
			// Note that the user may have deleted the quote, but if not, we can expand it here
			collapsedQuote.replaceWith(assertNotNull(this.collapsedReply))
		}
		return modifiedDom.innerHTML
	}

	private async downloadInlineImage(model: SendMailModel, cid: string) {
		const tutanotaFiles = model.getAttachments().filter((attachment) => isTutanotaFile(attachment))
		const inlineAttachment = tutanotaFiles.find((attachment) => attachment.cid === cid)

		if (inlineAttachment && isTutanotaFile(inlineAttachment)) {
			const downloadReturn = await locator.fileController.open(inlineAttachment)
			showDownloadProgressDialog(locator.transferProgressDispatcher, [inlineAttachment], downloadReturn, () =>
				locator.fileController.abortDownload(downloadReturn),
			).catch(ofClass(FileOpenError, () => Dialog.message("canNotOpenFileOnDevice_msg")))
		}
	}

	view(vnode: Vnode<MailEditorAttrs>): Children {
		const a = vnode.attrs
		this.attrs = a
		const { model, attachmentDownloader } = a
		this.sendMailModel = model

		const showConfidentialButton = model.containsExternalRecipients()
		const isConfidential = model.isConfidential() && showConfidentialButton
		const confidentialButtonAttrs: ToggleButtonAttrs = {
			title: "confidential_action",
			onToggled: (_, e) => {
				e.stopPropagation()
				model.setConfidential(!model.isConfidential())
			},
			icon: model.isConfidential() ? Icons.GenericLockFilled : Icons.LockOpenFilled,
			toggled: model.isConfidential(),
			size: ButtonSize.Compact,
		}

		let sendAt: Date | null = model.getSendAtDate()
		const displaySendAtUi = sendAt !== null
		// components displayed after clicking the "send at" icon button are in a separate chunk, so we load them
		// on-demand
		// not using LazyComponent because we only want to render the date picker line once we have both components
		// loaded to animate to their intrinsic height.
		if (displaySendAtUi) {
			this.dateComponents.load()
		}
		const dateComponents = this.dateComponents.getSync()

		const attachFilesButtonAttrs: IconButtonAttrs = {
			label: "attachFiles_action",
			click: (ev, dom) => chooseAndAttachFile(model, dom.getBoundingClientRect()).then(() => m.redraw()),
			icon: Icons.Paperclip,
			size: ButtonSize.Compact,
		}
		const attachDriveFilesButtonAttrs: IconButtonAttrs = {
			label: "openDriveDestinationPickerForAttachment_action",
			click: (ev, dom) => attachDriveFile(model).then(() => m.redraw()),
			icon: Icons.DriveFilled,
			size: ButtonSize.Compact,
		}
		const templatePopupButtonAttrs: IconButtonAttrs = {
			label: "openTemplatePopup_msg",
			click: () => {
				this.openTemplates()
			},
			icon: Icons.Template,
			size: ButtonSize.Compact,
		}

		const darkTheme = isDarkTheme()

		// The actual client theme can change at any time, so we do not want to actually do anything in the case that
		// the client suddenly switches to the light theme.
		const forcedLightMode = darkTheme && this.forceLightMode

		const plaintextFormatting = locator.logins.getUserController().props.sendPlaintextOnly
		this.editor.setCreatesLists(!plaintextFormatting)

		const toolbarButton = () =>
			!plaintextFormatting
				? m(ToggleButton, {
						title: "showRichTextToolbar_action",
						icon: Icons.TextHeight,
						size: ButtonSize.Compact,
						toggled: a.doShowToolbar(),
						onToggled: (_, e) => {
							a.doShowToolbar(!a.doShowToolbar())
							// Stop the subject bar from being focused
							e.stopPropagation()
							this.editor.focus()
						},
					})
				: null

		const availableEmailSignatures = this.sendMailModel.getAvailableEmailSignatures()
		const appliedSignatureName = getSelectedEmailSignatureName(this.sendMailModel.getBody())
		const signatureSelectButton = isNotEmpty(availableEmailSignatures)
			? m(
					IconButton,
					attachDropdown({
						mainButtonAttrs: {
							label: "selectSignature_action",
							icon: Icons.SignatureFilled,
							size: ButtonSize.Compact,
						},
						childAttrs: async () => {
							const applySignature = (signature: EmailSignature | null) => {
								// the user changed the signature that is currently applied, so we must not throw their changes away
								this.setEditorHtml(replaceEmailSignature(this.sendMailModel.getBody(), signature))
								this.sendMailModel.setBody(this.getBodyHtml(this.editor.getDOM()))
							}
							return availableEmailSignatures
								.map((signature) => ({
									label: lang.makeTranslation("signature", signature.name),
									click: () => applySignature(signature),
									icon: appliedSignatureName === signature.name ? Icons.Checkmark : undefined,
								}))
								.concat({
									label: lang.getTranslation("comboBoxSelectionNone_msg"),
									click: () => applySignature(null),
									icon: appliedSignatureName === null ? Icons.Checkmark : undefined,
								})
						},
					}),
				)
			: null

		const subjectFieldAttrs: LegacyTextFieldAttrs = {
			label: "subject_label",
			helpLabel: () => getConfidentialStateMessage(model.isConfidential()),
			value: model.getSubject(),
			oninput: (val) => model.setSubject(val),
		}

		const attachmentBubbleAttrs = createAttachmentBubbleAttrs(
			model,
			attachmentDownloader,
			() => {
				return this.editor.getDOM()
			},
			this.sendMailModel.isDriveEnabled(),
		)

		let editCustomNotificationMailAttrs: IconButtonAttrs | null = null

		if (locator.logins.getUserController().isGlobalAdmin()) {
			editCustomNotificationMailAttrs = attachDropdown({
				mainButtonAttrs: {
					label: "more_label",
					icon: Icons.More,
					size: ButtonSize.Compact,
				},
				childAttrs: async () => [
					{
						label: "add_action",
						click: () => {
							import("../../../common/settings/EditNotificationEmailDialog.js").then(({ showAddOrEditNotificationEmailDialog }) =>
								showAddOrEditNotificationEmailDialog(locator.logins.getUserController()),
							)
						},
					},
					{
						label: "edit_action",
						click: () => {
							import("../../../common/settings/EditNotificationEmailDialog.js").then(({ showAddOrEditNotificationEmailDialog }) =>
								showAddOrEditNotificationEmailDialog(locator.logins.getUserController(), model.getSelectedNotificationLanguageCode()),
							)
						},
					},
				],
			})
		}

		const wordStats = this.getWordAndCharCount()

		return m(
			"#mail-editor.full-height.text.touch-callout.flex.flex-column.mail-editor-shell",
			{
				onclick: (e: MouseEvent) => {
					if (e.target === this.editor.getDOM()) {
						this.editor.focus()
					}
				},
				ondragover: (ev: DragEvent) => {
					// do not check the data transfer here because it is not always filled, e.g. in Safari
					ev.stopPropagation()
					ev.preventDefault()
				},
				ondrop: (ev: DragEvent) => {
					if (ev.dataTransfer?.files && ev.dataTransfer.files.length > 0) {
						let nativeFiles = fileListToArray(ev.dataTransfer.files)
						readLocalFiles(nativeFiles)
							.then((dataFiles) => {
								model.attachFiles(dataFiles as any)
								m.redraw()
							})
							.catch((e) => {
								console.log(e)
								return Dialog.message("couldNotAttachFile_msg")
							})
						ev.stopPropagation()
						ev.preventDefault()
					}
				},
			},
			[
				m(".mail-editor-header-card.content-bg", [
					m(".rel", this.renderRecipientField(RecipientField.TO, this.recipientFieldTexts.to, a.search)),
					m(
						".rel",
						m(
							ExpanderPanel,
							{
								expanded: this.areDetailsExpanded,
							},
							m(".details", [
								this.renderRecipientField(RecipientField.CC, this.recipientFieldTexts.cc, a.search),
								this.renderRecipientField(RecipientField.BCC, this.recipientFieldTexts.bcc, a.search),
							]),
						),
					),
					m(".wrapping-row", [
						m(
							"",
							{
								style: {
									"min-width": "250px",
								},
							},
							m(DropDownSelector, {
								label: "sender_label",
								items: this.getEnabledSenderAddresses(model),
								selectedValue: a.model.getSender(),
								selectedValueDisplay: getMailAddressDisplayText(a.model.getSenderName(), a.model.getSender(), false),
								selectionChangedHandler: (selection: string) => model.selectSender(selection).then(() => m.redraw()),
								dropdownWidth: 250,
							}),
						),
						isConfidential
							? m(
									".flex",
									{
										style: {
											"min-width": "250px",
										},
										oncreate: (vnode) => {
											const htmlDom = vnode.dom as HTMLElement
											htmlDom.style.opacity = "0"
											return animations.add(htmlDom, opacity(0, 1, true))
										},
										onbeforeremove: (vnode) => {
											const htmlDom = vnode.dom as HTMLElement
											htmlDom.style.opacity = "1"
											return animations.add(htmlDom, opacity(1, 0, true))
										},
									},
									[
										m(
											".flex-grow",
											m(DropDownSelector, {
												label: "notificationMailLanguage_label",
												items: model.getAvailableNotificationTemplateLanguages().map((language) => {
													return {
														name: lang.get(language.textId),
														value: language.code,
													}
												}),
												selectedValue: model.getSelectedNotificationLanguageCode(),
												selectionChangedHandler: (v: string) => model.setSelectedNotificationLanguageCode(v),
												dropdownWidth: 250,
											}),
										),
										editCustomNotificationMailAttrs
											? m(".pt-16.flex-no-grow.flex-end.border-bottom.flex.items-center", m(IconButton, editCustomNotificationMailAttrs))
											: null,
									],
								)
							: null,
					]),
					isConfidential ? this.renderPasswordFields() : null,
					displaySendAtUi && dateComponents != null
						? m(
								"",
								{
									oncreate: (vnode) => oncreateExpandAnimation(vnode.dom as HTMLElement),
									onbeforeremove: (vnode) => onbeforeremoveColapseAnimation(vnode.dom as HTMLElement),
								},
								[
									m(
										// The negative margin is for the subject line below which has padding 16
										// That padding makes the subject line look a little too far away
										".wrapping-row.mb-negative-12",

										[
											m(
												"",
												{
													style: {
														minWidth: "125px",
													},
												},
												this.renderDatePicker(dateComponents, sendAt, model),
											),
											m(
												"",
												{
													style: {
														minWidth: "125px",
													},
												},
												m(dateComponents.TimePicker, {
													time: Time.fromDate(sendAt),
													onTimeSelected: (time: Time) => model.setSendAtTime(time),
													timeFormat: getTimeFormatForUser(model.logins.getUserController().userSettingsGroupRoot),
													ariaLabel: lang.getTranslation("sendTime_label"),
													forMailSendTime: true,
												} satisfies TimePickerAttrs),
											),
											this.renderInvalidSendAtMessage(),
										],
									),
								],
							)
						: null,
					m(".row", m(LegacyTextField, subjectFieldAttrs)),
					model.getAttachments().length > 0
						? m(
								".mail-editor-attachments.flex-start.flex-wrap.gap-12",
								attachmentBubbleAttrs.map((a) => m(AttachmentBubble, a)),
							)
						: null,
				]),
				m(".mail-editor-composer-card.content-bg.flex.flex-column.flex-grow", [
					// Toolbar icons, ordered: confidential, light theme toggle, knowledgebase, schedule, text toolbar, attach
					// schedule, text toolbar, attach are always there and should not move around when the others appear
					m(".mail-editor-actions.row.flex-end.items-center", [
						model.user().isInternalUser() ? signatureSelectButton : null,
						showConfidentialButton ? m(ToggleButton, confidentialButtonAttrs) : null,
						isDarkTheme()
							? m(IconButton, {
									label: "viewInLightMode_action",
									click: (e) => {
										this.forceLightMode = !forcedLightMode
										// Stop the subject bar from being focused
										e.stopPropagation()
										this.editor.focus()
										m.redraw()
									},
									// reflect the current mode in the bulb
									icon: forcedLightMode ? Icons.LightbulbFilled : Icons.LightbulbOutline,
									size: ButtonSize.Compact,
								})
							: null,
						this.knowledgeBaseInjection ? this.renderToggleKnowledgeBase(this.knowledgeBaseInjection) : null,
						model.user().isInternalUser()
							? m(ToggleButton, {
									title: "sendLater_action",
									onToggled: async (e) => {
										if (await model.logins.getUserController().isNewPaidPlan()) {
											if (model.getSendAtDate()) {
												// if it is set to send later, it should be toggled off
												model.setSendAtDate(null)
											} else {
												model.setDefaultSendAtDate()
											}
										} else {
											showNotAvailableForFreeDialog(UpgradePromptType.SEND_LATER)
										}
									},
									icon: Icons.SendlaterFilled,
									size: ButtonSize.Compact,
									toggled: model.getSendAtDate() != null,
								})
							: null,
						this.templateModel ? m(IconButton, templatePopupButtonAttrs) : null,
						toolbarButton(),
						m(IconButton, attachFilesButtonAttrs),
						this.sendMailModel.isDriveEnabled() && !EnvProvider.get().isApp() ? m(IconButton, attachDriveFilesButtonAttrs) : null,
					]),
					a.doShowToolbar() ? this.renderToolbar(model) : null,
					this.findBarVisible
						? m(FindReplaceBar, {
								instanceKey: this.findBarInstanceKey,
								target: this.findTarget,
								showReplace: this.findBarShowReplace,
								initialQuery: this.findBarInitialQuery,
								onClose: () => {
									this.findBarVisible = false
									this.findTarget.clearHighlights()
									m.redraw()
								},
							})
						: null,
					this.renderExternalContentBanner(this.attrs),
					m(
						".mail-editor-body.text.scroll-x.break-word-links.flex.flex-column.flex-grow" +
							(forcedLightMode ? ".mail-editor-body-light.bg-white.content-black.bg-fix-quoted" : ""),
						{
							onclick: () => this.editor.focus(),
						},
						m(this.editor),
					),
					m(
						".mail-editor-footer.flex.items-center.justify-end.small",
						lang.get("editorWordCount_label", { "{words}": wordStats.words, "{chars}": wordStats.chars }),
					),
				]),
				m(".pb-16"),
			],
		)
	}

	private getWordAndCharCount(): { words: number; chars: number } {
		const dom = this.editor.domElement
		if (!dom) {
			return { words: 0, chars: 0 }
		}
		const raw = (dom.textContent ?? "").replace(/\u200B/g, "")
		const trimmed = raw.trim()
		if (!trimmed) {
			return { words: 0, chars: 0 }
		}
		return {
			words: trimmed.split(/\s+/).length,
			chars: trimmed.length,
		}
	}

	private renderDatePicker(
		dateComponents: {
			DatePicker: Class<DatePicker>
			TimePicker: Class<TimePicker>
		},
		sendAt: Date,
		model: SendMailModel,
	): Children {
		return m(dateComponents.DatePicker, {
			date: sendAt,
			onDateSelected: (date) => {
				model.setSendAtDate(date)
			},
			startOfTheWeekOffset: getStartOfTheWeekOffsetForUser(model.logins.getUserController().userSettingsGroupRoot),
			label: lang.getTranslation("sendDate_label"),
			renderCustomTextField: ({ value, label, disabled, focused, onfocus, onkeydown, oncreateTextField, onblur, oninput }) =>
				m(LegacyTextField, {
					value: focused ? value : formatDate(sendAt),
					label,
					disabled,
					helpLabel: () => formatDateWithWeekdayAndYear(sendAt),
					hasPopup: AriaPopupType.Dialog,
					onDomInputCreated: (_, vnode) => {
						oncreateTextField(vnode)
					},
					keyHandler: (key) => {
						onkeydown(keyboardEventFrom(key))
						return true // HACK for TS
					},
					oninput: () => {
						oninput({} as InputEvent)
					},
					onfocus: () => {
						onfocus({ relatedTarget: null } as FocusEvent)
					},
					onblur,
				}),
		})
	}

	private renderInvalidSendAtMessage(): Children | null {
		let message: Translation
		switch (this.sendMailModel.getSendAtStatus()) {
			case SendAtStatus.WithinRange:
				return null
			case SendAtStatus.NotSet:
				message = lang.getTranslation("sendLaterDateNotSet_msg")
				break
			case SendAtStatus.InThePast:
				message = lang.getTranslation("sendLaterDateInThePast_msg", { "{1}": SEND_LATER_MIN_MINUTES_IN_FUTURE })
				break
			case SendAtStatus.TooFarInTheFuture:
				message = lang.getTranslation("sendLaterDateTooFarInTheFuture_msg", { "{1}": SEND_LATER_MAX_DAYS_IN_FUTURE })
				break
		}

		return m("small.noselect", { "data-testid": message.testId }, message.text)
	}

	private renderExternalContentBanner(attrs: MailEditorAttrs): Children | null {
		if (!this.blockExternalContent || this.alwaysBlockExternalContent || this.blockedExternalContent === 0) {
			return null
		}

		const showButton: BannerButtonAttrs = {
			label: "showBlockedContent_action",
			click: () => {
				this.updateExternalContentStatus(ContentBlockingStatus.Show)
				this.processInlineImages()
			},
		}

		return m(InfoBanner, {
			message: "contentBlocked_msg",
			icon: Icons.PictureFilled,
			helpLink: canSeeTutaLinks(attrs.model.logins) ? InfoLink.LoadImages : null,
			buttons: [showButton],
		})
	}

	private updateExternalContentStatus(status: ContentBlockingStatus) {
		this.blockExternalContent = status === ContentBlockingStatus.Block || status === ContentBlockingStatus.AlwaysBlock

		const sanitized = this.htmlSanitizer.sanitizeHTML(this.editor.getHTML(), {
			blockExternalContent: this.blockExternalContent,
		})

		this.editor.setHTML(sanitized.html)
	}

	private processInlineImages() {
		replaceCidsWithInlineImages(this.editor.getDOM(), this.sendMailModel.loadedInlineImages, (cid, event, dom) => {
			const downloadClickHandler = createDropdown({
				lazyButtons: () => [
					{
						label: "download_action",
						click: () => this.downloadInlineImage(this.sendMailModel, cid),
					},
				],
			})
			downloadClickHandler(downcast(event), dom)
		})
	}

	private renderToggleKnowledgeBase(knowledgeBaseInjection: DialogInjectionRightAttrs<KnowledgebaseDialogContentAttrs>) {
		return m(ToggleButton, {
			title: "openKnowledgebase_action",
			toggled: knowledgeBaseInjection.visible(),
			onToggled: () => {
				if (knowledgeBaseInjection.visible()) {
					knowledgeBaseInjection.visible(false)
				} else {
					knowledgeBaseInjection.componentAttrs.model.sortEntriesByMatchingKeywords(this.editor.getValue())
					knowledgeBaseInjection.visible(true)
					knowledgeBaseInjection.componentAttrs.model.init()
				}
			},
			icon: Icons.BookFilled,
			size: ButtonSize.Compact,
		})
	}

	private renderToolbar(model: SendMailModel): Children {
		// Toolbar is not removed from DOM directly, only it's parent (array) is so we have to animate it manually.
		// m.fragment() gives us a vnode without actual DOM element so that we can run callback on removal
		return m.fragment(
			{
				onbeforeremove: ({ dom }) => animateToolbar(dom.children[0] as HTMLElement, false),
			},
			[
				m(
					".mail-editor-toolbar-wrap",
					m(RichTextToolbar, {
						editor: this.editor,
						//Inline images require transporting over IPC boundary and we have not implemented a suitable way yet
						imageButtonClickHandler: EnvProvider.get().isApp()
							? null
							: (event: Event) => this.imageButtonClickHandler(model, (event.target as HTMLElement).getBoundingClientRect()),
					}),
				),
			],
		)
	}

	private async imageButtonClickHandler(model: SendMailModel, rect: DOMRect): Promise<void> {
		const files = await chooseAndAttachFile(model, rect, ALLOWED_IMAGE_FORMATS)
		if (!files || files.length === 0) return
		return await this.insertInlineImages(model, files)
	}

	private async insertInlineImages(model: SendMailModel, files: ReadonlyArray<DataFile | FileReference>): Promise<void> {
		for (const file of files) {
			const img = createInlineImage(file as DataFile)
			model.loadedInlineImages.set(img.cid, img)
			this.editor.insertImage(img.objectUrl, {
				cid: img.cid,
				style: "max-width: 100%",
			})
		}
		m.redraw()
	}

	private renderPasswordFields(): Children {
		return m(
			".external-recipients.overflow-hidden",
			{
				oncreate: (vnode) => oncreateExpandAnimation(vnode.dom as HTMLElement),
				onbeforeremove: (vnode) => onbeforeremoveColapseAnimation(vnode.dom as HTMLElement),
			},
			this.sendMailModel
				.allRecipients()
				.filter((r) => r.type === RecipientType.EXTERNAL)
				.map((recipient) => {
					if (!this.recipientShowConfidential.has(recipient.address)) this.recipientShowConfidential.set(recipient.address, false)

					return m(PasswordField, {
						oncreate: (vnode) => oncreateExpandAnimation(vnode.dom as HTMLElement),
						onbeforeremove: (vnode) => onbeforeremoveColapseAnimation(vnode.dom as HTMLElement),
						label: lang.getTranslation("passwordFor_label", { "{1}": recipient.address }),
						value: this.sendMailModel.getPassword(recipient.address),
						passwordStrength: this.sendMailModel.getPasswordStrength(recipient),
						status: "auto",
						autocompleteAs: Autocomplete.off,
						oninput: (val) => this.sendMailModel.setPassword(recipient.address, val),
					})
				}),
		)
	}

	private getEnabledSenderAddresses(model: SendMailModel): SelectorItemList<string> {
		const senders = model.getSelectableSenders()
		let mailboxDetails = Array.from(new Set(senders.map((s) => s.mailboxDetails)))
		mailboxDetails = mailboxDetails.sort((mailboxDetail) => (isUserMailbox(mailboxDetail) ? -1 : 0))

		return mailboxDetails.flatMap((mailboxDetail) =>
			senders
				.filter((s) => s.mailboxDetails === mailboxDetail)
				.map((s) => s.address)
				.sort()
				.map((address) => ({
					name: address,
					value: address,
					group: mailboxDetails.length > 1 ? getMailboxName(locator.logins, mailboxDetail) : undefined,
				})),
		)
	}

	private renderRecipientField(field: RecipientField, fieldText: Stream<string>, search: RecipientsSearchModel): Children {
		const label = (
			{
				to: "to_label",
				cc: "cc_label",
				bcc: "bcc_label",
			} as const
		)[field]

		return m(MailRecipientsTextField, {
			label,
			text: fieldText(),
			onTextChanged: (text) => fieldText(text),
			recipients: this.sendMailModel.getRecipientList(field),
			onRecipientAdded: async (address, name) => {
				try {
					await this.sendMailModel.addRecipient(field, { address, name })
				} catch (e) {
					if (isOfflineError(e)) {
						// we are offline but we want to show the error dialog only when we click on send.
					} else if (e instanceof TooManyRequestsError) {
						await Dialog.message("tooManyAttempts_msg")
					} else {
						throw e
					}
				}
			},
			onRecipientRemoved: (address) => this.sendMailModel.removeRecipientByAddress(address, [field]),
			getRecipientClickedDropdownAttrs: (address) => {
				const recipient = this.sendMailModel.getRecipient(field, address)!
				return this.getRecipientClickedContextButtons(recipient, field)
			},
			disabled: !this.sendMailModel.logins.isInternalUserLoggedIn(),
			onRecipientDragStart: (address, event) => {
				const recipient = this.sendMailModel.getRecipient(field, address)
				event.dataTransfer?.setDragImage(renderDragElement(recipient?.name || address, Icons.PersonFilled, 1), 10, 10)
				event.dataTransfer?.setData(DropType.Recipient, JSON.stringify({ data: address, recipientField: field }))
				// the collapsed cc and bcc fields have to be visible to be dropped on. Delayed, because changing the DOM in dragstart cancels the drag
				setTimeout(() => {
					this.areDetailsExpanded = true
					m.redraw()
				}, 0)
			},
			canDrop: (event) => event.dataTransfer?.types.includes(DropType.Recipient.toLowerCase()) ?? false,
			onDrop: (event) => {
				const { data, recipientField } = JSON.parse(event.dataTransfer!.getData(DropType.Recipient))
				this.sendMailModel.moveRecipient(data, recipientField, field)
			},
			injectionsRight:
				field === RecipientField.TO && this.sendMailModel.logins.isInternalUserLoggedIn()
					? m(
							"",
							m(ToggleButton, {
								title: "show_action",
								icon: Icons.PaddedArrowDown,
								size: ButtonSize.Compact,
								toggled: this.areDetailsExpanded,
								onToggled: (_, e) => {
									e.stopPropagation()
									this.areDetailsExpanded = !this.areDetailsExpanded
								},
							}),
						)
					: null,
			search,
		})
	}

	private async getRecipientClickedContextButtons(recipient: ResolvableRecipient, field: RecipientField): Promise<DropdownChildAttrs[]> {
		const { entity, contactModel } = this.sendMailModel

		const canEditBubbleRecipient = locator.logins.getUserController().isInternalUser() && !locator.logins.isEnabled(FeatureType.DisableContacts)

		const canRemoveBubble = locator.logins.getUserController().isInternalUser()

		const createdContactReceiver = (contactElementId: Id) => {
			const mailAddress = recipient.address

			contactModel.getContactListId().then((contactListId: string) => {
				if (!contactListId) return
				const id: IdTuple = [contactListId, contactElementId]
				entity.load(ContactTypeRef, id).then((contact: Contact) => {
					if (contact.mailAddresses.some((ma) => cleanMatch(ma.address, mailAddress))) {
						recipient.setName(getContactDisplayName(contact))
						recipient.setContact(contact)
					} else {
						this.sendMailModel.removeRecipient(recipient, field)
					}
				})
			})
		}

		const contextButtons: Array<DropdownChildAttrs> = []

		if (canEditBubbleRecipient) {
			if (recipient.contact && recipient.contact._id) {
				contextButtons.push({
					label: "editContact_label",
					click: () => {
						import("../../contacts/ContactEditor").then(({ ContactEditor }) => new ContactEditor(entity, recipient.contact).show())
					},
				})
			} else {
				contextButtons.push({
					label: "createContact_action",
					click: () => {
						// contact list
						contactModel.getContactListId().then((contactListId: Id) => {
							const newContact = createNewContact(locator.logins.getUserController().user, recipient.address, recipient.name)
							import("../../contacts/ContactEditor").then(({ ContactEditor }) => {
								// external users don't see edit buttons
								new ContactEditor(entity, newContact, assertNotNull(contactListId), createdContactReceiver).show()
							})
						})
					},
				})
			}
		}

		if (canRemoveBubble) {
			contextButtons.push({
				label: "remove_action",
				click: () => this.sendMailModel.removeRecipient(recipient, field),
			})
		}

		return contextButtons
	}

	private openTemplates() {
		if (this.templateModel) {
			this.templateModel.init().then((templateModel) => {
				showTemplatePopupInEditor(templateModel, this.editor, null, this.editor.getSelectedText())
			})
		}
	}
}

/**
 * Creates a new Dialog with a MailEditor inside.
 * @param model
 * @param attachmentDownloader
 * @param blockExternalContent
 * @param alwaysBlockExternalContent
 * @returns {Dialog}
 * @private
 */
async function createMailEditorDialog(
	model: SendMailModel,
	attachmentDownloader: AttachmentDownloader,
	blockExternalContent = false,
	alwaysBlockExternalContent = false,
): Promise<Dialog> {
	let dialog: Dialog
	let mailEditorAttrs: MailEditorAttrs
	let isSending = false

	const save = async (manuallySave: boolean = true): Promise<SaveStatus> => {
		// Create an autosave now in case this errors
		await model.makeLocalAutosave()

		// Wait for sync if needed
		await model.waitForSaveReady()

		if (model.hasDraftDataChangedOnServer()) {
			const result: "cancel" | "overwrite" | "discard" = await showOverwriteRemoteDraftDialog(model.getMailRemotelyUpdatedAt())

			if (result === "cancel") {
				// the user closed the dialog without making a choice
				return { status: SaveStatusEnum.NotSaved, reason: SaveErrorReason.CancelledByUser }
			} else if (result === "discard") {
				// Discard and do not save
				await model.clearLocalAutosave()

				// if we have a minimized editor, delete it, too
				const draftMail = model.getDraft()
				const minimizedEditor = draftMail && mailLocator.minimizedMailModel.getEditorForDraft(draftMail)
				if (minimizedEditor != null) {
					mailLocator.minimizedMailModel.removeMinimizedEditor(minimizedEditor)
				}

				return {
					status: SaveStatusEnum.NotSaved,
					reason: SaveErrorReason.CancelledByUser,
				}
			}
			// Nothing needs to be done if the result is "overwrite", it will go on to the save code below
		}

		const savePromise = model.saveDraft(MailMethod.NONE)

		if (manuallySave) {
			await showProgressDialog("save_msg", savePromise)
		} else {
			await savePromise
		}

		await model.clearLocalAutosave()
		return { status: SaveStatusEnum.Saved }
	}

	// This will be called once the user stops typing.
	const autosaveRemote = debounce(AUTOSAVE_REMOTE_TIMEOUT, () => {
		// Autosaving should stop working if the dialog is closed.
		if (!dialog.visible) {
			return
		}

		// If the mail was already saved before this was triggered, don't save again.
		if (!model.hasMailChanged()) {
			return
		}

		// Don't try to save remotely until everything is synced (and can thus determine if there's a conflict).
		//
		// This is highly unlikely to return false given the user has to be inactive for a large amount of time for this
		// function to be called, but we really should still check.
		if (!model.autosaveReady()) {
			return
		}

		// Check if there's a conflict between what is on the server and what the user is editing.
		//
		// If we were to run save() with a conflict, we'll get a confirmation dialog, and the email won't be remotely
		// saved until the user chooses an option.
		//
		// Since autosaveRemote is being triggered after a very long period of inactivity, the user is almost certainly
		// not present to do that. As such, autosaveRemote() cannot actually autosave remotely.
		if (model.hasDraftDataChangedOnServer()) {
			return
		}

		// The user is currently sending the email, and that is going to save the email for us.
		if (isSending) {
			return
		}

		save(false)
	})

	// This will be invoked while the user is typing.
	const autosaveLocal = throttle(AUTOSAVE_LOCAL_TIMEOUT, async () => {
		// Autosaving should stop working if the dialog is closed.
		if (!dialog.visible) {
			return
		}

		// If the mail was already saved before this was triggered, don't save again.
		if (!model.hasMailChanged()) {
			return
		}

		// The user is currently sending the email, and that is going to save the email for us.
		if (isSending) {
			return
		}

		await model.makeLocalAutosave()
	})

	const send = async () => {
		if (model.isSharedMailbox() && model.containsExternalRecipients() && model.isConfidential()) {
			await Dialog.message("sharedMailboxCanNotSendConfidentialExternal_msg")
			return
		}

		isSending = true
		try {
			// Note: model.send() will save without checking for conflicts, but unlike saving, send() will only ever be
			// triggered by the user, so this is acceptable.
			const sendAtDate = model.getSendAtDate()
			const allowUndo = model.undoModel != null && deviceConfig.getIsUndoSendEnabled()

			const { success, sendJob } = await model.send(
				MailMethod.NONE,
				Dialog.confirm,
				showProgressDialog,
				sendAtDate,
				sendAtDate ? "tooManyScheduledMails_msg" : undefined,
				allowUndo,
			)
			if (success) {
				dispose()
				dialog.close()

				// Undoing is not possible for approval mails, and scheduled mails (should just go to the scheduled folder and cancel it)
				// But for consistency we always show something to confirm the email was sent/scheduled, since it will be expected for a snackbar to appear
				if (allowUndo && sendJob != null) {
					// sent mail that can be undone
					const sentMail = assertNotNull(model.draft?._id)

					showUndoMailSnackbar(
						model.undoModel,
						async () => {
							if (model.draft) {
								await model.mailFacade.undoSendMail(sentMail, sendJob)
								const conversationEntry = await model.entity.load(ConversationEntryTypeRef, model.draft.conversationEntry)
								// blockExternalContent is just passed as true here, this should be fine as the lookup should find the actual setting and this is just used as a fallback
								const editorDialog = await newMailEditorFromDraft(
									attachmentDownloader,
									model.draft,
									await loadMailDetails(model.mailFacade, model.draft),
									conversationEntry,
									model.getAttachments(),
									model.loadedInlineImages,
									true,
									undefined,
									model.mailboxDetails,
								)
								editorDialog?.show()
							}
						},
						lang.getTranslation("emailSent_msg"),
						UNDO_SEND_TIMEOUT,
					).then(async (result) => {
						if (result !== UndoSnackbarResult.Undo) {
							await model.updatePreviousMail()
						}
					})
				} else if (sendAtDate) {
					// scheduled mail
					showInfoSnackbar("emailScheduled_msg")
				} else {
					// sent mail that cannot be undone, like approval mail
					showInfoSnackbar("emailSent_msg")
				}

				const { handleRatingByEvent } = await import("../../../common/ratings/UserSatisfactionDialog.js")
				void handleRatingByEvent("Mail")
			}
		} catch (e) {
			if (e instanceof UserError) {
				showUserError(e)
			} else {
				throw e
			}
		} finally {
			isSending = false
		}
	}

	// keep track of things we need to dispose of when the editor is completely closed
	const disposables: { dispose: () => unknown }[] = []

	const dispose = () => {
		model.dispose()
		if (templatePopupModel) templatePopupModel.dispose()
		for (const disposable of disposables) {
			disposable.dispose()
		}
	}

	const minimize = () => {
		let saveStatus = stream<SaveStatus>({ status: SaveStatusEnum.Saving })
		if (model.hasMailChanged()) {
			save(false)
				.then((status) => saveStatus(status))
				.catch((e) => {
					const reason = isOfflineError(e) ? SaveErrorReason.ConnectionLost : SaveErrorReason.Unknown

					saveStatus({ status: SaveStatusEnum.NotSaved, reason })

					// If we don't show the error in the minimized error dialog,
					// Then we need to communicate it in a dialog or as an unhandled error
					if (reason === SaveErrorReason.Unknown) {
						if (e instanceof UserError) {
							showUserError(e)
						} else {
							throw e
						}
					}
				})
				.finally(() => m.redraw())
		} else if (!model.draft) {
			// If the mail is unchanged and there was no preexisting draft, close instead of saving and return to not show minimized mail editor
			dispose()
			dialog.close()
			return
		} else {
			// If the mail is unchanged and there /is/ a preexisting draft, there was no change and the mail is already saved
			model.clearLocalAutosave()
			saveStatus = stream<SaveStatus>({ status: SaveStatusEnum.Saved })
		}

		if (ClientDetector.get().isCalendarApp()) {
			return dialog.close()
		}

		showMinimizedMailEditor(dialog, model, mailLocator.minimizedMailModel, locator.eventController, dispose, saveStatus)
	}

	let windowCloseUnsubscribe = () => {}

	const headerBarAttrs: DialogHeaderBarAttrs = {
		leftChildren: () =>
			Styles.get().isMobileLayout()
				? m(
						".ml-negative-8",
						m(IconButton, {
							label: "close_alt",
							click: () => minimize(),
							icon: Icons.X,
							colors: ButtonColor.Primary,
						}),
					)
				: m(Button, {
						label: "close_alt",
						click: () => minimize(),
						type: ButtonType.Secondary,
					}),
		rightChildren: () => {
			const scheduledMail = model.getSendAtDate() != null
			const canToggleDock = !Styles.get().isMobileLayout() && !Styles.get().isSingleColumnLayout()
			const isDocked = dialog != null && dialog.isDocked()

			return Styles.get().isMobileLayout()
				? m(IconButton, {
						label: scheduledMail ? "sendLater_action" : "send_action",
						click: () => {
							send()
						},
						icon: scheduledMail ? Icons.SendlaterFilled : Icons.SendFilled,
						colors: ButtonColor.Primary,
					})
				: m(".flex.items-center.gap-4", [
						canToggleDock
							? m(BaseButton, {
									label: isDocked ? "editorComposeExpand_action" : "editorComposeDock_action",
									icon: m(EditorIcon, {
										icon: isDocked ? EditorIcons.ExpandWindow : EditorIcons.DockWindow,
										size: IconSize.PX20,
									}),
									class: "icon-button state-bg compact",
									onclick: () => dialog.toggleDocked(),
								})
							: null,
						m(Button, {
							label: scheduledMail ? "sendLater_action" : "send_action",
							click: () => {
								send()
							},
							type: ButtonType.Primary,
						}),
					])
		},
		middle: dialogTitleTranslationKey(model.getConversationType()),
		create: () => {
			if (EnvProvider.get().isBrowser()) {
				// Have a simple listener on browser, so their browser will make the user ask if they are sure they want to close when closing the tab/window
				windowCloseUnsubscribe = windowFacade.addWindowCloseListener(() => {})
			} else if (EnvProvider.get().isDesktop()) {
				// Simulate clicking the Close button when on the desktop so they can see they can save a draft rather than completely closing it
				windowCloseUnsubscribe = windowFacade.addWindowCloseListener(() => {
					minimize()
				})
			}
		},
		remove: () => {
			windowCloseUnsubscribe()
		},
	}
	const templatePopupModel = locator.logins.isInternalUserLoggedIn()
		? new TemplatePopupModel(locator.eventController, locator.logins, locator.entityClient)
		: null

	const createKnowledgebaseButtonAttrs = async (editor: Editor) => {
		if (locator.logins.isInternalUserLoggedIn()) {
			const customer = await locator.logins.getUserController().reloadCustomer()
			// only create knowledgebase button for internal users with valid template group and enabled KnowledgebaseFeature
			if (
				Styles.get().isDesktopLayout() &&
				templatePopupModel &&
				locator.logins.getUserController().getTemplateMemberships().length > 0 &&
				isCustomizationEnabledForCustomer(customer, FeatureType.KnowledgeBase)
			) {
				const knowledgebaseModel = new KnowledgeBaseModel(locator.eventController, locator.entityClient, locator.logins.getUserController())
				await knowledgebaseModel.init()

				// make sure we dispose knowledbaseModel once the editor is closed
				disposables.push(knowledgebaseModel)

				const knowledgebaseInjection = createKnowledgeBaseDialogInjection(knowledgebaseModel, templatePopupModel, editor)
				dialog.setInjectionRight(knowledgebaseInjection)
				return knowledgebaseInjection
			} else {
				return null
			}
		} else {
			return null
		}
	}

	mailEditorAttrs = createMailEditorAttrs(
		model,
		attachmentDownloader,
		blockExternalContent,
		model.toRecipients().length !== 0,
		() => dialog,
		templatePopupModel,
		createKnowledgebaseButtonAttrs,
		await locator.recipientsSearchModel(),
		alwaysBlockExternalContent,
	)

	const shortcuts: Shortcut[] = [
		{
			key: Keys.ESC,
			exec: () => {
				minimize()
			},
			help: "close_alt",
		},
		{
			key: Keys.S,
			ctrlOrCmd: true,
			exec: () => {
				save(true).catch(ofClass(UserError, showUserError))
			},
			help: "save_action",
		},
		{
			key: Keys.S,
			ctrlOrCmd: true,
			shift: true,
			exec: () => {
				send()
			},
			help: "sendOrSendLater_label",
		},
		{
			key: Keys.RETURN,
			ctrlOrCmd: true,
			exec: () => {
				send()
			},
			help: "sendOrSendLater_label",
		},
	]

	mailEditorAttrs.onChange = () => {
		autosaveLocal()
		autosaveRemote()
	}

	dialog = Dialog.mailEditorDialog(headerBarAttrs, MailEditor, mailEditorAttrs)
	dialog.setCloseHandler(() => minimize())

	for (let shortcut of shortcuts) {
		dialog.addShortcut(shortcut)
	}

	return dialog
}

/**
 * open a MailEditor
 * @param mailboxDetails details to use when sending an email
 * @returns {*}
 * @private
 * @throws PermissionError
 */
export async function newMailEditor(mailboxDetails: MailboxDetail): Promise<Dialog | null> {
	// We check approval status so as to get a dialog informing the user that they cannot send mails
	// but we still want to open the mail editor because they should still be able to contact invoice@tutao.de
	await checkApprovalStatus(locator.logins, false)
	const props = locator.logins.getUserController().props
	const signature = appendEmailSignature(
		"",
		props,
		await loadCustomEmailSignatures(locator.entityClient, locator.logins.getUserController()),
		EmailSignatureContext.NewMail,
	)
	const detailsProperties = await getMailboxDetailsAndProperties(mailboxDetails)
	return newMailEditorFromTemplate(detailsProperties.mailboxDetails, {}, "", signature)
}

async function getExternalContentRulesForEditor(model: SendMailModel, currentStatus: boolean) {
	let contentRules
	const previousMail = model.getPreviousMail()

	if (!previousMail) {
		contentRules = {
			alwaysBlockExternalContent: false,
			// external content in a mail for which we don't have a
			// previous mail must have been put there by us.
			blockExternalContent: false,
		}
	} else {
		const externalImageRule = await locator.configFacade.getExternalImageRule(previousMail.sender.address).catch((e: unknown) => {
			console.log("Error getting external image rule:", e)
			return ExternalImageRule.None
		})

		const mailDetails = await locator.mailFacade.loadMailDetailsBlob(previousMail)
		const isAuthenticatedMail = mailDetails.authStatus === MailAuthenticationStatus.AUTHENTICATED

		if (externalImageRule === ExternalImageRule.Block || (externalImageRule === ExternalImageRule.None && model.isUserPreviousSender())) {
			contentRules = {
				// When we have an explicit rule for blocking images we don´t
				// want to prompt the user about showing images again
				alwaysBlockExternalContent: externalImageRule === ExternalImageRule.Block,
				blockExternalContent: true,
			}
		} else if (externalImageRule === ExternalImageRule.Allow && isAuthenticatedMail) {
			contentRules = {
				alwaysBlockExternalContent: false,
				blockExternalContent: false,
			}
		} else {
			contentRules = {
				alwaysBlockExternalContent: false,
				blockExternalContent: currentStatus,
			}
		}
	}

	return contentRules
}

export async function newMailEditorAsResponse(
	args: InitAsResponseArgs,
	blockExternalContent: boolean,
	inlineImages: InlineImages,
	attachmentDownloader: AttachmentDownloader,
	mailboxDetails?: MailboxDetail,
): Promise<Dialog | null> {
	if (!(await confirmNewEditor(mailLocator.autosaveFacade, mailLocator.minimizedMailModel))) {
		return null
	}

	const detailsProperties = await getMailboxDetailsAndProperties(mailboxDetails)
	const model = await locator.sendMailModel(detailsProperties.mailboxDetails, detailsProperties.mailboxProperties)
	await model.initAsResponse(args, inlineImages)

	const externalImageRules = await getExternalContentRulesForEditor(model, blockExternalContent)
	return createMailEditorDialog(model, attachmentDownloader, externalImageRules?.blockExternalContent, externalImageRules?.alwaysBlockExternalContent)
}

export async function newMailEditorFromDraft(
	attachmentDownloader: AttachmentDownloader,
	mail: Mail,
	mailDetails: MailDetails,
	conversationEntry: ConversationEntry,
	attachments: Attachment[],
	inlineImages: InlineImages,
	blockExternalContent: boolean,
	localDraftData?: LocalAutosavedDraftData,
	mailboxDetails?: MailboxDetail,
): Promise<Dialog | null> {
	if (localDraftData == null && !(await confirmNewEditor(mailLocator.autosaveFacade, mailLocator.minimizedMailModel))) {
		return null
	}

	const detailsProperties = await getMailboxDetailsAndProperties(mailboxDetails)
	const model = await locator.sendMailModel(detailsProperties.mailboxDetails, detailsProperties.mailboxProperties)
	await model.initWithDraft(mail, mailDetails, conversationEntry, attachments, inlineImages)
	const externalImageRules = await getExternalContentRulesForEditor(model, blockExternalContent)

	if (localDraftData) {
		model.markAsChangedIfNecessary(true)
		model.setWaitUntilSync(true)
		model.setMailRemotelyUpdatedAt(localDraftData.lastUpdatedTime)
		model.setMailSavedAt(localDraftData.editedTime)
		model.setBody(localDraftData.body)
		model.setSender(localDraftData.senderAddress)
		model.setSubject(localDraftData.subject)
		model.setConfidential(localDraftData.confidential)

		for (const to of model.toRecipients()) {
			model.removeRecipient(to, RecipientField.TO)
		}
		for (const cc of model.ccRecipients()) {
			model.removeRecipient(cc, RecipientField.CC)
		}
		for (const bcc of model.bccRecipients()) {
			model.removeRecipient(bcc, RecipientField.BCC)
		}

		await model.addRecipients({ to: localDraftData.to, cc: localDraftData.cc, bcc: localDraftData.bcc })
	}

	return createMailEditorDialog(model, attachmentDownloader, externalImageRules?.blockExternalContent, externalImageRules?.alwaysBlockExternalContent)
}

async function confirmNewEditor(autosaveFacade: AutosaveFacade, minimizedEditorViewModel: MinimizedMailEditorViewModel): Promise<boolean> {
	const data = await autosaveFacade.getAutosavedDraftData()
	if (data == null) {
		return true
	}

	const action: "cancel" | "discard" = await showOverwriteDraftDialog()

	if (action === "discard") {
		// Create a new draft
		await autosaveFacade.clearAutosavedDraftData()
		const existingEditor = data.mailId && minimizedEditorViewModel.getEditorForDraftById(data.mailId)

		if (existingEditor != null) {
			minimizedEditorViewModel.removeMinimizedEditor(existingEditor)
		}
		return true
	}
	return false
}

/**
 * Process attach params from mailto URL.
 *
 * Prompts for confirmation, resolves attachments, check for the size limit.
 */
async function processMailtoAttachmentsOnDesktop(fileApp: NativeFileApp, rawAttachmentUrls: readonly string[]): Promise<Attachment[]> {
	if (!EnvProvider.get().isDesktop()) {
		throw new ProgrammingError()
	}
	// Limit number of attachments as untrusted URL could lock up the app otherwise
	const attachmentUrls = rawAttachmentUrls.slice(0, 15)

	// Convert files to paths so that they can be displayed to the user in a prompt.
	// This also has a nice side effect of discarding non-file URLs early, even though it does not touch the file system.
	const filePaths = (await promiseMap(attachmentUrls, (url) => fileApp.fileUrlToDisplayPath(url))).filter(isNotNull)
	if (isEmpty(filePaths)) {
		return []
	}

	// Prompt user with the file list, make sure the user is aware which files will be attached.
	// Do this before resolving them (which should be harmless but better be safe).
	const attachmentsConfirmed = await Dialog.confirm("attachmentWarning_msg", "attachFiles_action", () =>
		filePaths.map((filePath) =>
			// for each path show the last part (usually the name) and the whole path
			m(".flex.col.mt-12", [m(".text-break.selectable", last(filePath.split("/"))), m(".text-break.selectable.smaller", filePath)]),
		),
	)
	if (!attachmentsConfirmed) {
		return []
	}

	// If confirmed, resolve the files. This will filter out invalid files and not-actually-a-file files.
	const resolvedAttachments = (
		await promiseMap(attachmentUrls, (fileUri) =>
			fileApp.uriToFileRef(fileUri).catch((e) => {
				console.log("could not read mailto attachment url at ", fileUri, e)
				return null
			}),
		)
	).filter(isNotNull)
	const { attachableFiles, tooBigFiles } = checkAttachmentSize(resolvedAttachments)

	if (tooBigFiles.length > 0) {
		// Let user know which files won't be attached but still proceed with the rest.
		await Dialog.message("tooBigAttachment_msg", () => tooBigFiles.map((file) => m(".text-break.selectable", file)))
	}

	return attachableFiles
}

/**
 * Create a mail editor from a possibly untrusted mailto: URL.
 * @param mailtoUrl
 * @param confidential if new mail editor should be started in a confidential/E2E mode
 * @param mailboxDetails what mailbox to use for the editor. Default to user mailbox.
 */
export async function newMailtoUrlMailEditor(mailtoUrl: string, confidential: boolean, mailboxDetails?: MailboxDetail): Promise<Dialog | null> {
	// mailto URL is completely untrusted at this point, treat it as toxic
	const logins = locator.logins

	const detailsProperties = await getMailboxDetailsAndProperties(mailboxDetails)

	const props = logins.getUserController().props
	const mailTo = parseMailtoUrl(mailtoUrl)
	let attachments: readonly Attachment[]

	if (EnvProvider.get().isDesktop() && mailTo.attach) {
		attachments = await processMailtoAttachmentsOnDesktop(locator.fileApp, mailTo.attach)
	} else {
		attachments = []
	}

	return newMailEditorFromTemplate(
		detailsProperties.mailboxDetails,
		mailTo.recipients,
		mailTo.subject || "",
		/** bodyText= */ appendEmailSignature(
			mailTo.body || "",
			props,
			await loadCustomEmailSignatures(locator.entityClient, locator.logins.getUserController()),
			EmailSignatureContext.NewMail,
		),
		attachments,
		confidential,
		/** senderMailAddress= */ undefined,
		/** initialChangedState= */ true, // emails created with mailto should always save as draft
	)
}

export async function newMailEditorFromTemplate(
	mailboxDetails: MailboxDetail,
	recipients: VerificationRecipients,
	subject: string,
	bodyText: string,
	attachments?: ReadonlyArray<Attachment>,
	confidential?: boolean,
	senderMailAddress?: string,
	initialChangedState?: boolean,
): Promise<Dialog | null> {
	if (!(await confirmNewEditor(mailLocator.autosaveFacade, mailLocator.minimizedMailModel))) {
		return null
	}

	const mailboxProperties = await locator.mailboxModel.getMailboxProperties(mailboxDetails.mailboxGroupRoot)
	const model = await locator.sendMailModel(mailboxDetails, mailboxProperties)
	await model.initWithTemplate(recipients, subject, bodyText, attachments, confidential, senderMailAddress, initialChangedState)
	const driveModel = await mailLocator.driveModel()
	return await createMailEditorDialog(
		model,
		new AttachmentDownloader(
			locator.fileController,
			EnvProvider.get().isBrowser() ? null : mailLocator.fileApp,
			locator.transferProgressDispatcher,
			driveModel,
			(action) => mailLocator.showDriveDestinationPickerDialog(action),
		),
	)
}

/**
 * Opens a new mail editor from local draft data.
 *
 * This is called if the mail has not been saved to the server before and thus there is no mail ID yet.
 *
 * @param mailboxModel
 * @param draft
 */
export async function newMailEditorFromLocalDraftData(
	mailboxModel: MailboxModel,
	attachmentDownloader: AttachmentDownloader,
	draft: LocalAutosavedDraftData,
): Promise<Dialog | null> {
	const details = await mailboxModel.getMailboxDetailsForMailGroup(draft.mailGroupId)
	const recipients = {
		to: draft.to,
		cc: draft.cc,
		bcc: draft.bcc,
	}

	const mailboxProperties = await locator.mailboxModel.getMailboxProperties(details.mailboxGroupRoot)
	const model = await locator.sendMailModel(details, mailboxProperties)
	await model.initWithTemplate(recipients, draft.subject, draft.body, [], draft.confidential, draft.senderAddress, true)
	model.markAsChangedIfNecessary(true)
	return await createMailEditorDialog(model, attachmentDownloader)
}

/**
 * Create and show a new mail editor with an invite message
 * @param referralLink
 * @returns {*}
 */
export async function writeInviteMail(referralLink: string) {
	const detailsProperties = await getMailboxDetailsAndProperties(null)
	const username = locator.logins.getUserController().userGroupInfo.name
	const body = lang.get("invitationMailBody_msg", {
		"{registrationLink}": referralLink,
		"{username}": username,
	})
	const { invitationSubject } = await locator.serviceExecutor.execute(TranslationService_GET, createTranslationGetIn({ lang: lang.code }), null)
	const dialog = await newMailEditorFromTemplate(detailsProperties.mailboxDetails, {}, invitationSubject, body, [], false)
	dialog?.show()
}

/**
 * Create and show a new mail editor with an invite message
 * @param link the link to the giftcard
 * @param mailboxDetails
 * @returns {*}
 */
export async function writeGiftCardMail(link: string, mailboxDetails?: MailboxDetail) {
	const detailsProperties = await getMailboxDetailsAndProperties(mailboxDetails)
	const bodyText = lang
		.get("defaultShareGiftCardBody_msg", {
			"{link}": '<a href="' + link + '">' + link + "</a>",
			"{username}": locator.logins.getUserController().userGroupInfo.name,
		})
		.split("\n")
		.join("<br />")
	const { giftCardSubject } = await locator.serviceExecutor.execute(TranslationService_GET, createTranslationGetIn({ lang: lang.code }), null)
	const driveModel = await mailLocator.driveModel()
	locator
		.sendMailModel(detailsProperties.mailboxDetails, detailsProperties.mailboxProperties)
		.then(async (model) => {
			const props = locator.logins.getUserController().props
			const signatures = await loadCustomEmailSignatures(locator.entityClient, locator.logins.getUserController())
			return model.initWithTemplate({}, giftCardSubject, appendEmailSignature(bodyText, props, signatures, EmailSignatureContext.NewMail), [], false)
		})
		.then((model) =>
			createMailEditorDialog(
				model,
				new AttachmentDownloader(
					locator.fileController,
					EnvProvider.get().isBrowser() ? null : locator.fileApp,
					locator.transferProgressDispatcher,
					driveModel,
					(action) => mailLocator.showDriveDestinationPickerDialog(action),
				),
				false,
			),
		)
		.then((dialog) => dialog.show())
}

async function getMailboxDetailsAndProperties(
	mailboxDetails: MailboxDetail | null | undefined,
): Promise<{ mailboxDetails: MailboxDetail; mailboxProperties: MailboxProperties }> {
	mailboxDetails = mailboxDetails ?? (await locator.mailboxModel.getUserMailboxDetails())
	const mailboxProperties = await locator.mailboxModel.getMailboxProperties(mailboxDetails.mailboxGroupRoot)
	return { mailboxDetails, mailboxProperties }
}

export async function newMailEditorForDriveFiles(
	mailboxModel: MailboxModel,
	fileController: FileController,
	transferProgressDispatcher: TransferProgressDispatcher,
	file: DriveFile,
): Promise<Dialog | null> {
	const downloadReturn = await fileController.downloadToAppDirectory(file, ArchiveDataType.DriveFile)
	await showDownloadProgressDialog(transferProgressDispatcher, [file], downloadReturn, () => fileController.abortDownload(downloadReturn))
	const fileData = await downloadReturn.promise
	return await newMailEditorFromTemplate(await mailboxModel.getUserMailboxDetails(), {}, "", "", [fileData])
}
