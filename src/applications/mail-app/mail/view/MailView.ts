import m, { Children, Vnode } from "mithril"
import { ViewSlider } from "../../../../ui/nav/ViewSlider.js"
import { ColumnType, ViewColumn } from "../../../../ui/base/ViewColumn"
import { lang } from "../../../../ui/utils/LanguageViewModel"
import { Dialog } from "../../../../ui/base/Dialog"
import { CancelledError, EnvProvider, FeatureType, MAX_LABELS_PER_FREE_USER, UpgradePromptType } from "../../../../platform-kit/app-env"
import { AppHeaderAttrs, Header } from "../../../../ui/Header.js"
import { assertNotNull, first, isEmpty, isNotEmpty, noOp, ofClass, Thunk } from "../../../../platform-kit/utils"
import { MailListView } from "./MailListView"
import { KeyManager, Shortcut } from "../../../../ui/utils/KeyManager"
import { getMailSelectionMessage, MultiItemViewer } from "./MultiItemViewer.js"
import { Icons } from "../../../../ui/base/icons/Icons"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import type { MailboxDetail } from "../../../common/mailFunctionality/MailboxModel.js"
import { locator } from "../../../common/api/main/CommonLocator"
import { PermissionError } from "../../../common/api/common/error/PermissionError"
import { Styles } from "../../../../ui/styles"
import { layout_size, px } from "../../../../ui/size"
import {
	checkMailSetName,
	getCommonShortcuts,
	getConversationTitle,
	moveMails,
	moveMailsToSystemFolder,
	promptAndDeleteMails,
	showLabelsPopup,
} from "./MailGuiUtils"
import { isNewMailActionAvailable } from "../../../common/gui/nav/NavFunctions"
import Stream from "mithril/stream"
import { readLocalFiles } from "../../../common/file/FileController.js"
import { MobileMailActionBar } from "./MobileMailActionBar.js"
import { deviceConfig } from "../../../common/misc/DeviceConfig.js"
import { DrawerMenuAttrs } from "../../../common/gui/nav/DrawerMenu.js"
import { BaseTopLevelView } from "../../../../ui/BaseTopLevelView.js"
import { showEditFolderDialog } from "./EditFolderDialog.js"
import { canImportIntoFolder, importEmlFilesIntoFolder, MAX_DROPPED_EML_FILES, partitionEmlFiles } from "./EmlImport.js"
import { isMboxFile } from "./EmlFile.js"
import { MailFoldersView } from "./MailFoldersView.js"
import { FolderColumnView } from "../../../common/gui/FolderColumnView.js"
import { SidebarSection } from "../../../../ui/SidebarSection.js"
import { EditFoldersDialog } from "./EditFoldersDialog.js"
import { TopLevelAttrs, TopLevelView } from "../../../../ui/base/TopLevelView.js"
import { ConversationViewModel } from "./ConversationViewModel.js"
import { conversationCardMargin, ConversationViewer } from "./ConversationViewer.js"
import { IconButton } from "../../../../ui/base/IconButton.js"
import { BackgroundColumnLayout } from "../../../../ui/BackgroundColumnLayout.js"
import { MailViewerActions, MailViewerToolbarAttrs } from "./MailViewerToolbar.js"
import { theme } from "../../../../ui/theme.js"
import { MobileMailMultiselectionActionBar } from "./MobileMailMultiselectionActionBar.js"
import { SelectAllCheckbox } from "../../../../ui/SelectAllCheckbox.js"
import { DesktopListToolbar, DesktopViewerToolbar } from "../../../../ui/DesktopToolbars.js"
import { MobileHeader } from "../../../../ui/MobileHeader.js"
import { MailQuickSearchBar } from "./MailQuickSearchBar.js"
import { MultiselectMobileHeader } from "../../../../ui/MultiselectMobileHeader.js"
import { MailViewModel } from "./MailViewModel.js"
import { MailActions } from "./MailActions.js"
import { selectionAttrsForList } from "../../../common/misc/ListModel.js"
import { ListLoadingState, MultiselectMode } from "../../../../ui/base/List.js"
import { EnterMultiselectIconButton } from "../../../../ui/EnterMultiselectIconButton.js"
import { MailFilterButton } from "./MailFilterButton.js"
import { listSelectionKeyboardShortcuts } from "../../../../ui/base/ListUtils.js"
import { getMailboxName } from "../../../common/mailFunctionality/SharedMailUtils.js"
import { BottomNav } from "../../gui/BottomNav.js"
import { mailLocator } from "../../mailLocator.js"
import { showSnackBar } from "../../../../ui/base/SnackBar.js"
import { getMailSetName } from "../model/MailUtils.js"
import { canDoDragAndDropExport, getMailActionAttrs, MailFilterType, MailViewerToolbarActions } from "./MailViewerUtils.js"
import { isDraft, isMailDeletable, isMailMovable, isSpamOrTrashFolder } from "../model/MailChecks.js"
import { DropData, DropType, FileDropData, FolderDropData, getDetachedDropdownBounds, MailDropData } from "../../../../ui/base/GuiUtils"
import { fileListToArray } from "../../../../ui/utils/FileUtils.js"
import { UserError } from "../../../common/api/main/UserError"
import { MailViewerViewModel } from "./MailViewerViewModel"
import { MoveMode } from "../model/MailModel"
import { UndoModel } from "../../UndoModel"
import { PosRect } from "../../../../ui/utils/PosRect"
import { ImportedFileMailTypeRef, ImportFileMailState, Mail, MailSet, MailSetEntryTypeRef } from "@tutao/entities/tutanota"
import { FileImportStatus, MailSetKind, SystemFolderType } from "../../../../entities/tutanota/Utils"
import { elementIdPart, elementIdToId, getElementId, isSameId, isSameSingleId } from "../../../../platform-kit/meta"
import { getMailFolderType, isFolder, isFolderReadOnly, isPermanentDeleteAllowedForFolder } from "../MailUtils"
import { windowFacade } from "../../../common/misc/WindowFacade"
import { renderHeaderButtons } from "../../../calendar-app/gui/HeaderButtons"
import { ExpanderPanel } from "../../../../ui/base/Expander"
import { MailLabelsView } from "./MailLabelsView"
import { showEditLabelDialog } from "./EditLabelDialog"
import { ButtonSize } from "../../../../ui/base/ButtonSize"
import { NotFoundError } from "../../../../platform-kit/rest-client/error"
import { Keys } from "../../../../ui/utils/KeyboardKeys"
import { DropdownButtonAttrs } from "../../../../ui/base/Dropdown"
import { showNotAvailableForFreeDialog } from "../../../common/misc/SubscriptionDialogs"
import { IndexingNotSupportedError } from "../../../common/api/common/error/IndexingNotSupportedError"
import { showDeleteFolderPopup } from "./DeleteMailSetPopup"

EnvProvider.assertMainOrNode()

/** State persisted between re-creations. */
export interface MailViewCache {
	/** The preference for if conversation view was used, so we can reset if it was changed */
	conversationViewPreference: boolean | null
}

export interface MailViewAttrs extends TopLevelAttrs {
	drawerAttrs: DrawerMenuAttrs
	cache: MailViewCache
	header: AppHeaderAttrs
	mailViewModel: MailViewModel
	undoModel: UndoModel
}

/**
 * Top-level view for displaying mailboxes.
 */
export class MailView extends BaseTopLevelView implements TopLevelView<MailViewAttrs> {
	private readonly listColumn: ViewColumn
	private readonly folderColumn: ViewColumn
	private readonly mailColumn: ViewColumn
	private readonly viewSlider: ViewSlider
	cache: MailViewCache
	readonly oncreate: TopLevelView["oncreate"]
	readonly onremove: TopLevelView["onremove"]

	private countersStream: Stream<unknown> | null = null

	private readonly collapsedMailGroups: Set<Id>
	private readonly expandedMailSets: Set<Id>
	private ongoingDelayedMailSetExpand: { mailSetId: Id; cancelExpand: Thunk } | null = null
	private readonly mailViewModel: MailViewModel

	private readonly undoModel: UndoModel
	private readonly mailActions: MailActions

	get conversationViewModel(): ConversationViewModel | null {
		return this.mailViewModel.getConversationViewModel()
	}

	constructor(vnode: Vnode<MailViewAttrs>) {
		super()
		const userId = locator.logins.getUserController().userId
		this.expandedMailSets = new Set(deviceConfig.getExpandedFolders(userId))
		this.collapsedMailGroups = new Set(deviceConfig.getCollapsedMailGroups(userId))
		this.cache = vnode.attrs.cache
		this.folderColumn = this.createFolderColumn(null, vnode.attrs.drawerAttrs, userId)
		this.mailViewModel = vnode.attrs.mailViewModel
		this.undoModel = vnode.attrs.undoModel
		this.mailActions = new MailActions(this.mailViewModel, this.undoModel)

		this.listColumn = new ViewColumn(
			{
				view: () => {
					const folder = this.mailViewModel.getMailSet()
					return m(BackgroundColumnLayout, {
						backgroundColor: theme.surface_container,
						desktopToolbar: () => m(DesktopListToolbar, m(SelectAllCheckbox, selectionAttrsForList(this.mailViewModel)), this.renderFilterButton()),
						columnLayout: folder
							? m(
									"",
									{
										style: {
											marginBottom: px(conversationCardMargin),
										},
									},
									m(MailListView, {
										key: getElementId(folder),
										mailViewModel: this.mailViewModel,
										onSingleSelection: (mail) => {
											this.mailViewModel.onSingleSelection(mail)
											if (!this.mailViewModel.listModel?.isInMultiselect()) {
												this.viewSlider.focus(this.mailColumn)

												// Make sure that we mark mail as read if you select the mail again, even if it was selected before.
												// Do it in the next even loop to not rely on what is called first, listModel or us. ListModel changes are
												// sync so this should be enough.
												Promise.resolve().then(() => {
													const conversationViewModel = this.mailViewModel.getConversationViewModel()
													if (conversationViewModel && isSameId(mail._id, conversationViewModel.primaryMail._id)) {
														conversationViewModel?.primaryViewModel().setUnread(false)
													}
												})
											}
										},
										onItemDoubleClicked: EnvProvider.get().isDesktop() ? (mail) => this.openMailInNewWindow(mail) : undefined,
										onSingleInclusiveSelection: (...args) => {
											this.mailViewModel?.onSingleInclusiveSelection(...args)
										},
										onRangeSelectionTowards: (...args) => {
											this.mailViewModel.onRangeSelectionTowards(...args)
										},
										onSingleExclusiveSelection: (...args) => {
											this.mailViewModel.onSingleExclusiveSelection(...args)
										},
										onClearFolder: async () => {
											const folder = this.mailViewModel.getMailSet()
											if (folder == null) {
												console.warn("Cannot delete folder, no folder is selected")
												return
											}
											const confirmed = await Dialog.confirm(
												lang.getTranslation("confirmClearFolder_msg", { "{1}": getMailSetName(folder) }),
											)
											if (confirmed) {
												showProgressDialog("progressDeleting_msg", this.mailViewModel.finallyDeleteAllMailsInSelectedFolder(folder))
											}
										},
										onTrashSwipe: async (ownerGroup, mails) => {
											await this.mailActions.moveMailsToTrash(ownerGroup, mails)
										},
										onMoveSwipe: async (targetFolderType, mails) => {
											this.mailViewModel.clearStickyMail()
											return await moveMailsToSystemFolder({
												mailboxModel: locator.mailboxModel,
												mailModel: this.mailViewModel.mailModel,
												mailIds: mails,
												currentFolder: folder,
												targetFolderType: targetFolderType,
												moveMode: this.mailViewModel.getMoveMode(folder),
												undoModel: this.undoModel,
												contactModel: mailLocator.contactModel,
											})
										},
										contextDropdownAttrs: (mail: Mail): DropdownButtonAttrs[] => {
											if (this.mailViewModel.listModel?.isInMultiselect()) {
												// If there is not a conversation view model, a multi-selection is happening
												// the right-click actions will apply to all the selected mails
												return getMailActionAttrs({
													deleteAction: this.mailActions.getDeleteMailsAction(),
													trash: this.mailActions.getTrashMailsAction(),
													move: this.mailActions.getMoveMailsAction(),
													label: this.mailActions.getLabelsAction(),
													markSpam: this.getReportMailsAsSpamAction(),
													markNotSpam: this.getReportMailsAsNotSpamAction(),
													edit: null,
													cancelScheduled: null,
													reply: null,
													replyAll: null,
													forward: null,
												})
											} else {
												// the mail being viewed might not be the mail in the list being
												// right-clicked on so we need to get the actions for the specific mail

												let actions: MailViewerToolbarActions = {}
												let resolvedMailsPromise = () => this.mailViewModel.getResolvedMails([mail])
												// need to get folder for mail as the folder being viewed may be a label, and some checks like delete and report spam need the folder the mail is actually in
												const mailFolder = this.mailViewModel.mailModel.getMailFolderForMail(mail)

												if (mailFolder && isPermanentDeleteAllowedForFolder(mailFolder) && isMailDeletable(mail)) {
													actions.deleteAction = async () => {
														const resolvedMails = await resolvedMailsPromise()
														promptAndDeleteMails(this.mailViewModel.mailModel, resolvedMails, mailFolder._id, noOp)
													}
												}

												if (isMailMovable(mail, this.mailViewModel.mailModel)) {
													actions.move = (origin: PosRect) => this.mailActions.moveMailsFromFolder(origin, resolvedMailsPromise)

													if (actions.deleteAction == null) {
														actions.trash = async () => {
															const resolvedMails = await resolvedMailsPromise()
															this.mailActions.moveMailsToTrash(assertNotNull(mail._ownerGroup), resolvedMails)
														}
													}
												}

												if (EnvProvider.get().isDesktop()) {
													actions.openInNewWindow = () => this.openMailInNewWindow(mail)
												}

												if (this.mailViewModel.mailModel.isInternalUser()) {
													// If is internal user, can manage labels and spam
													actions.label = (dom: HTMLElement) =>
														showLabelsPopup(this.mailViewModel.mailModel, [mail], resolvedMailsPromise, dom)

													if (mailFolder) {
														if (mailFolder.folderType === MailSetKind.SPAM) {
															actions.markNotSpam = () =>
																moveMailsToSystemFolder({
																	mailboxModel: locator.mailboxModel,
																	mailModel: this.mailViewModel.mailModel,
																	currentFolder: mailFolder,
																	mailIds: [mail._id],
																	targetFolderType: MailSetKind.INBOX,
																	moveMode: MoveMode.Mails,
																	undoModel: this.undoModel,
																	contactModel: mailLocator.contactModel,
																})
														} else if (!isDraft(mail)) {
															actions.markSpam = () =>
																moveMailsToSystemFolder({
																	mailboxModel: locator.mailboxModel,
																	mailModel: this.mailViewModel.mailModel,
																	mailIds: [mail._id],
																	targetFolderType: MailSetKind.SPAM,
																	currentFolder: mailFolder,
																	moveMode: MoveMode.Mails,
																	undoModel: this.undoModel,
																	contactModel: mailLocator.contactModel,
																})
														}
													}
												}

												return getMailActionAttrs(actions)
											}
										},
									}),
								)
							: null,
						mobileHeader: () =>
							this.mailViewModel.listModel?.isInMultiselect()
								? m(MultiselectMobileHeader, {
										...selectionAttrsForList(this.mailViewModel.listModel),
										message: getMailSelectionMessage(this.mailViewModel.listModel.getSelectedAsArray()),
									})
								: m(MobileHeader, {
										...vnode.attrs.header,
										title: this.listColumn.getTitle(),
										columnType: "first",
										actions: [
											this.renderFilterButton(),
											m(EnterMultiselectIconButton, {
												clickAction: () => {
													this.mailViewModel.listModel?.enterMultiselect()
												},
											}),
										],
										primaryAction: () => this.renderHeaderRightView(),
										backAction: () => this.viewSlider.focusPreviousColumn(),
									}),
					})
				},
			},
			ColumnType.Background,
			{
				minWidth: layout_size.second_col_min_width,
				maxWidth: deviceConfig.getMailListSize(userId) ?? layout_size.second_col_max_width,
				headerCenter: () => {
					const folder = this.mailViewModel.getMailSet()
					return folder ? lang.makeTranslation("folder_name", getMailSetName(folder)) : "emptyString_msg"
				},
				resizeCallback: (size: number) => {
					deviceConfig.setMailListSize(userId, size)
				},
			},
		)

		this.mailColumn = new ViewColumn(
			{
				view: () => {
					const viewModel = this.conversationViewModel
					if (viewModel) {
						return this.renderSingleMailViewer(vnode.attrs.header, viewModel)
					} else {
						return this.renderMultiMailViewer(vnode.attrs.header)
					}
				},
			},
			ColumnType.Background,
			{
				minWidth: layout_size.third_col_min_width,
				maxWidth: layout_size.third_col_max_width,
				ariaLabel: () => lang.get("email_label"),
				testId: "mail-area",
			},
		)
		this.viewSlider = new ViewSlider([this.folderColumn, this.listColumn, this.mailColumn], windowFacade)
		this.viewSlider.focusedColumn = this.listColumn

		const shortcuts = this.getShortcuts()
		vnode.attrs.mailViewModel.init()

		this.oncreate = (vnode) => {
			this.countersStream = this.mailViewModel.mailModel.mailboxCounters.map(m.redraw)
			KeyManager.get().registerShortcuts(shortcuts)
			this.cache.conversationViewPreference = deviceConfig.getConversationViewShowOnlySelectedMail()
		}

		this.onremove = () => {
			// cancel the loading if we are destroyed
			this.mailViewModel.listModel?.cancelLoadAll()
			this.mailViewModel.deinit()
			this.countersStream?.end(true)
			this.countersStream = null

			KeyManager.get().unregisterShortcuts(shortcuts)
		}
	}

	private renderFilterButton() {
		return m(MailFilterButton, {
			filter: this.mailViewModel.filterType,
			setFilter: (filter: MailFilterType | null) => this.mailViewModel.setFilter(filter == null ? new Set() : new Set([filter])),
		})
	}

	private mailViewerSingleActions(viewModel: ConversationViewModel) {
		return m(MailViewerActions, this.mailActions.getSingleMailViewerActionsAttrs(viewModel))
	}

	private getReportMailsAsSpamAction(): (() => void) | null {
		const isExternalUser = !locator.logins.isInternalUserLoggedIn()
		const currentMailSet = this.mailViewModel.getSelectedMailSetKind()
		const actionableMails = this.mailViewModel.getActionableMails()
		if (isEmpty(actionableMails)) {
			return null
		}

		// We don't show report action in label view, because mails can be in Spam or Drafts.
		// We could check each mail's folder when in label view, but reporting mails from label view is unlikely.
		// Mails can still be reported as spam from label view by moving them to Spam folder.
		const isExcludedMailSet = currentMailSet && [MailSetKind.SPAM, MailSetKind.DRAFT, MailSetKind.LABEL, MailSetKind.SCHEDULED].includes(currentMailSet)
		if (isExternalUser || isExcludedMailSet) {
			return null
		} else {
			return () => this.moveMailsToSystemFolder(MailSetKind.SPAM)
		}
	}

	private getReportMailsAsNotSpamAction(): (() => void) | null {
		const isExternalUser = !locator.logins.isInternalUserLoggedIn()
		const folder = this.mailViewModel.getMailSet()
		const isSpamFolder = folder?.folderType === MailSetKind.SPAM
		if (isSpamFolder && !isExternalUser) {
			const actionableMails = this.mailViewModel.getActionableMails().filter((mail) => !isDraft(mail))

			return async () => {
				try {
					await showProgressDialog(
						"pleaseWait_msg",
						moveMailsToSystemFolder({
							mailboxModel: locator.mailboxModel,
							mailModel: this.mailViewModel.mailModel,
							currentFolder: folder,
							mailIds: actionableMails.map((mail) => mail._id),
							targetFolderType: MailSetKind.INBOX,
							moveMode: this.mailViewModel.getMoveMode(folder),
							undoModel: this.undoModel,
							contactModel: mailLocator.contactModel,
						}).then(() => this.mailViewModel.reapplyInboxRulesForMails(actionableMails, this.undoModel)),
					)
				} catch (e) {
					// handle the user cancelling the dialog
					if (e instanceof CancelledError) {
						return
					}
					console.log("reportNotSpam error", e.message)
				}
			}
		} else {
			return null
		}
	}

	private getReapplyInboxRulesAction(): (() => void) | null {
		const currentFolder = this.mailViewModel.getMailSet()
		//Inbox reapply rules should only be visible for paying users currently on the inbox folder.
		if (!mailLocator.logins.getUserController().isPaidAccount() || currentFolder?.folderType !== MailSetKind.INBOX) {
			return null
		}

		return async () => {
			try {
				const actionableMails = this.mailViewModel.getActionableMails().filter((mail) => !isDraft(mail))
				await showProgressDialog("pleaseWait_msg", this.mailViewModel.reapplyInboxRulesForMails(actionableMails, this.undoModel))
			} catch (e) {
				// handle the user cancelling the dialog
				if (e instanceof CancelledError) {
					return
				}
				console.log("inboxRulesReapplying error", e.message)
			}
		}
	}

	private renderSingleMailViewer(header: AppHeaderAttrs, viewModel: ConversationViewModel) {
		return m(BackgroundColumnLayout, {
			backgroundColor: theme.surface_container,
			desktopToolbar: () => m(DesktopViewerToolbar, this.mailViewerSingleActions(viewModel)),
			mobileHeader: () =>
				m(MobileHeader, {
					...header,
					backAction: () => {
						this.viewSlider.focusPreviousColumn()
					},
					columnType: "other",
					actions: null,
					multicolumnActions: () => this.mailViewerSingleActions(viewModel),
					primaryAction: () => this.renderHeaderRightView(),
					title: getConversationTitle(viewModel),
				}),
			columnLayout: m(ConversationViewer, {
				// Re-create the whole viewer and its vnode tree if email has changed
				key: getElementId(viewModel.primaryMail),
				viewModel: viewModel,
				actionableMailViewerViewModel: this.actionableMailViewerViewModel(viewModel),
				// this assumes that the viewSlider focus animation is already started
				delayBodyRendering: this.viewSlider.waitForAnimation(),
				deleteAction: (mailViewerModel) => this.mailActions.getDeleteActionForMail(mailViewerModel),
				trash: (mailViewerModel) => this.mailActions.getTrashActionForMail(mailViewerModel),
				moreActions: (mailViewerModel) =>
					this.mailActions.getMoreActionsForMail(mailViewerModel, {
						openInNewWindow: EnvProvider.get().isDesktop() ? () => this.openMailInNewWindow(mailViewerModel.mail) : null,
					}),
			}),
		})
	}

	private actionableMailViewerViewModel(viewModel: ConversationViewModel) {
		return this.mailViewModel.groupMailsByConversation() ? () => viewModel.getLatestMail()?.viewModel : () => viewModel.primaryViewModel()
	}

	private mailViewerMultiActions() {
		return m(MailViewerActions, {
			selectedMails: this.mailViewModel.listModel?.getSelectedAsArray() ?? [],
			selectNone: () => this.mailViewModel.listModel?.selectNone(),
			setUnreadStateAction: this.mailActions.getSetUnreadStateAction(),
			isUnread: null,
			mailViewerActions: {
				deleteAction: this.mailActions.getDeleteMailsAction(),
				trash: this.mailActions.getTrashMailsAction(),
				move: this.mailActions.getMoveMailsAction(),
				label: this.mailActions.getLabelsAction(),
				markSpam: this.getReportMailsAsSpamAction(),
				markNotSpam: this.getReportMailsAsNotSpamAction(),
				edit: null,
				cancelScheduled: null,
				reply: null,
				replyAll: null,
				forward: null,
			},
			mailViewerMoreActions: {
				exportAction: this.mailActions.getExportAction(),
				reapplyInboxRulesAction: this.getReapplyInboxRulesAction(),
			},
		} satisfies MailViewerToolbarAttrs)
	}

	private renderMultiMailViewer(header: AppHeaderAttrs) {
		return m(BackgroundColumnLayout, {
			backgroundColor: theme.surface_container,
			desktopToolbar: () => m(DesktopViewerToolbar, this.mailViewerMultiActions()),
			mobileHeader: () =>
				m(MobileHeader, {
					actions: this.mailViewerMultiActions(),
					primaryAction: () => this.renderHeaderRightView(),
					backAction: () => this.viewSlider.focusPreviousColumn(),
					...header,
					columnType: "other",
				}),
			columnLayout: m(MultiItemViewer, {
				selectedEntities: this.mailViewModel.listModel?.getSelectedAsArray() ?? [],
				selectNone: () => {
					this.mailViewModel.listModel?.selectNone()
				},
				loadAll: () => this.mailViewModel.listModel?.loadAll(),
				stopLoadAll: () => this.mailViewModel.listModel?.cancelLoadAll(),
				loadingAll: this.mailViewModel.listModel?.isLoadingAll()
					? "loading"
					: this.mailViewModel.listModel?.loadingStatus === ListLoadingState.Done
						? "none"
						: "can_load",
				getSelectionMessage: (selected: ReadonlyArray<Mail>) => getMailSelectionMessage(selected),
			}),
		})
	}

	view({ attrs }: Vnode<MailViewAttrs>): Children {
		return m(
			"#mail.main-view",
			{
				ondragover: (ev: DragEvent) => {
					// do not check the data transfer here because it is not always filled, e.g. in Safari
					ev.stopPropagation()
					ev.preventDefault()
				},
				ondrop: (ev: DragEvent) => {
					if (isNewMailActionAvailable() && ev.dataTransfer?.files && ev.dataTransfer.files.length > 0) {
						const fileDrop: FileDropData = {
							dropType: DropType.ExternalFile,
							files: fileListToArray(ev.dataTransfer.files),
						}
						this.handleFileDrop(fileDrop)
					}

					// prevent in any case because firefox tries to open
					// dataTransfer as a URL otherwise.
					ev.stopPropagation()
					ev.preventDefault()
				},
			},
			m(this.viewSlider, {
				header: m(Header, {
					firstColWidth: this.folderColumn.width,
					rightView: this.renderHeaderRightView(),
					searchBar: () =>
						// not showing search for external users
						locator.logins.isInternalUserLoggedIn()
							? m(MailQuickSearchBar, {
									loadResults: (searchQuery) => this.mailViewModel.getSearchResult(searchQuery),
									selectResult: (searchQuery, mail) => {
										this.mailViewModel.selectSearchResult(searchQuery, mail)
									},
									shouldOfferUpgrade: locator.logins.getUserController().isFreeAccount(),
									needsToEnableSearch: async () => !(await mailLocator.mailSearchModel()).indexState().mailIndexEnabled,
									enableSearch: () =>
										mailLocator.indexerFacade
											.enableMailIndexing()
											.then(() => true)
											.catch(
												ofClass(IndexingNotSupportedError, () => {
													Dialog.message(EnvProvider.get().isApp() ? "searchDisabledApp_msg" : "searchDisabled_msg")
													return false
												}),
											),
									indexingSupported: mailLocator.mailModel.indexingSupported,
								})
							: null,
					...attrs.header,
					buttons: renderHeaderButtons(),
				}),
				bottomNav:
					Styles.get().isSingleColumnLayout() && this.viewSlider.focusedColumn === this.mailColumn && this.conversationViewModel
						? m(MobileMailActionBar, {
								deleteMailsAction: this.mailActions.getDeleteMailsAction(),
								trashMailsAction: this.mailActions.getTrashMailsAction(),
								moveMailsAction: this.mailActions.getMoveMailsAction(),
								applyLabelsAction: this.mailActions.getLabelsAction(),
								setUnreadStateAction: this.mailActions.getSetUnreadStateAction(),
								isUnread: this.mailActions.getUnreadState(),
								editDraftAction: this.mailActions.getEditDraftAction(this.conversationViewModel),
								unscheduleMailAction: this.mailActions.getUnscheduleMailAction(this.conversationViewModel),
								replyAction: this.mailActions.getReplyAction(this.conversationViewModel, false),
								replyAllAction: this.mailActions.getReplyAction(this.conversationViewModel, true),
								forwardAction: this.mailActions.getForwardAction(this.conversationViewModel),
								mailViewerMoreActions: {
									...this.conversationViewModel.primaryViewModel().getMailViewerMoreActions(),
									exportAction: this.mailActions.getExportAction(),
									// note: Not spam action is explicitly empty here since it is in main actions
									reportNotSpamAction: undefined,
								},
								reportNotSpamAction: this.conversationViewModel.primaryViewModel().getReportNotSpamAction(),
							})
						: Styles.get().isSingleColumnLayout() && this.mailViewModel.listModel?.isInMultiselect()
							? m(MobileMailMultiselectionActionBar, {
									selectNone: () => this.mailViewModel.listModel?.selectNone(),
									deleteMailsAction: this.mailActions.getDeleteMailsAction(),
									trashMailsAction: this.mailActions.getTrashMailsAction(),
									moveMailsAction: this.mailActions.getMoveMailsAction(),
									applyLabelsAction: this.mailActions.getLabelsAction(),
									setUnreadStateAction: this.mailActions.getSetUnreadStateAction(),
								})
							: m(BottomNav),
			}),
		)
	}

	getViewSlider(): ViewSlider | null {
		return this.viewSlider
	}

	handleBackButton(): boolean {
		const listModel = this.mailViewModel.listModel
		if (listModel && listModel.isInMultiselect()) {
			listModel.selectNone()
			return true
		} else if (this.viewSlider.isFirstBackgroundColumnFocused()) {
			const folder = this.mailViewModel.getMailSet()
			if (folder == null || getMailFolderType(folder) !== MailSetKind.INBOX) {
				this.mailViewModel.switchToFolder(MailSetKind.INBOX)
				return true
			} else {
				return false
			}
		} else {
			return false
		}
	}

	private renderHeaderRightView(): Children {
		return isNewMailActionAvailable()
			? [
					m(IconButton, {
						label: "newMail_action",
						click: () => this.showNewMailDialog().catch(ofClass(PermissionError, noOp)),
						icon: Icons.Write,
					}),
				]
			: null
	}

	private getShortcuts(): Array<Shortcut> {
		const deleteOrTrashAction = () =>
			this.mailViewModel.isPermanentDeleteAllowed() ? this.mailActions.deleteSelectedMails() : this.mailActions.trashSelectedMails()

		return [
			...listSelectionKeyboardShortcuts(MultiselectMode.Enabled, () => this.mailViewModel),
			...getCommonShortcuts(
				// createAction
				() => this.showNewMailDialog().catch(ofClass(PermissionError, noOp)),
				// createFolderAction
				() => {
					// Since the user can have multiple mailboxes, get the current folder to find which mailbox the user selected
					const currentFolder = this.mailViewModel.getMailSet()
					if (currentFolder != null) {
						this.showFolderAddEditDialog(assertNotNull(currentFolder._ownerGroup), null, null)
					}
				},
				// toggleUnreadAction
				() => (this.mailViewModel.listModel ? this.toggleUnreadMails() : noOp()),
				// deleteOrTrashAction
				() => deleteOrTrashAction(),
				// labelAction
				() => this.mailActions.getLabelsAction()?.(null) ?? noOp(),
				// moveMailsToFolderAction
				(targetFolder: SystemFolderType) => this.moveMailsToSystemFolder(targetFolder),
				// moveMailsFromFolderAction
				() => this.mailActions.moveFromFolder(getDetachedDropdownBounds()),
				// switchToFolderAction
				(type: SystemFolderType) => this.mailViewModel.switchToFolder(type),
				// undoAction
				() => this.undoModel.performUndoAction(),
				// isDragAndDropExportEnabled
				canDoDragAndDropExport,
				// isInternalUserLoggedIn
				// if we just pass the function, "this" in locator.logins.isInternalUserLoggedIn becomes null
				// so need to wrap it here
				() => locator.logins.isInternalUserLoggedIn(),
				// isInternalCommunicationEnabled
				() => locator.logins.isEnabled(FeatureType.InternalCommunication),
				// isNewMailActionAvailable
				() => !!this.mailViewModel.getMailSet() && isNewMailActionAvailable(),
			),
			{
				key: Keys.P,
				ctrlOrCmd: true,
				shift: true,
				exec: () => {
					this.pressRelease()
					return true
				},
				help: "emptyString_msg",
				enabled: () => locator.logins.isEnabled(FeatureType.Newsletter),
			},
		]
	}

	// This should be removed once the batch job to add the Scheduled Mail set to all users is run
	private async goToScheduledFolder() {
		try {
			await this.mailViewModel.switchToFolder(MailSetKind.SCHEDULED)
		} catch (e) {
			console.log("SCHEDULED FOLDER NOT FOUND", e)
		}
	}

	private async pressRelease() {
		const { openPressReleaseEditor } = await import("../press/PressReleaseEditor")
		const mailboxDetails = await this.mailViewModel.getMailboxDetails()
		if (mailboxDetails) {
			openPressReleaseEditor(mailboxDetails)
		}
	}

	private async moveMailsToSystemFolder(targetFolderType: SystemFolderType) {
		const folder = this.mailViewModel.getMailSet()
		if (folder == null) {
			return
		}

		const actionableMails = await this.mailViewModel.getResolvedActionableMails()
		if (isEmpty(actionableMails)) {
			return
		}

		moveMailsToSystemFolder({
			mailboxModel: locator.mailboxModel,
			mailModel: this.mailViewModel.mailModel,
			currentFolder: folder,
			mailIds: actionableMails,
			targetFolderType,
			moveMode: this.mailViewModel.getMoveMode(folder),
			undoModel: this.undoModel,
			contactModel: mailLocator.contactModel,
		})
	}

	private createFolderColumn(editingFolderForMailGroup: Id | null = null, drawerAttrs: DrawerMenuAttrs, userId: string) {
		return new ViewColumn(
			{
				view: () => {
					return m(FolderColumnView, {
						drawer: drawerAttrs,
						button: editingFolderForMailGroup
							? null
							: !Styles.get().isUsingBottomNavigation() && isNewMailActionAvailable()
								? {
										label: "newMail_action",
										click: () => this.showNewMailDialog().catch(ofClass(PermissionError, noOp)),
										icon: Icons.Write,
									}
								: null,
						content: this.renderFoldersAndLabels(editingFolderForMailGroup),
						ariaLabel: "folderTitle_label",
					})
				},
			},
			editingFolderForMailGroup ? ColumnType.Background : ColumnType.Foreground,
			{
				minWidth: layout_size.first_col_min_width,
				maxWidth: deviceConfig.getFolderListSize(userId) ?? layout_size.first_col_max_width,
				testId: "mailFolderColumn",
				headerCenter: "folderTitle_label",
				resizeCallback: (size: number) => {
					deviceConfig.setFolderListSize(userId, size)
				},
			},
		)
	}

	private renderFoldersAndLabels(editingFolderForMailGroup: Id | null) {
		const details = locator.mailboxModel.mailboxDetails() ?? []
		const userHasMultipleMailboxes = details.length > 1
		return [
			...details.map((mailboxDetail) => {
				return this.renderFoldersAndLabelsForMailbox(mailboxDetail, editingFolderForMailGroup, userHasMultipleMailboxes)
			}),
		]
	}

	private renderFoldersAndLabelsForMailbox(mailboxDetail: MailboxDetail, editingFolderForMailGroup: string | null, userHasMultipleMailboxes: boolean) {
		const mailGroupId = elementIdToId(mailboxDetail.mailGroup._id)

		// do not display on Edit mode
		const inEditMode = isSameSingleId(editingFolderForMailGroup, elementIdToId(mailboxDetail.mailGroup._id))
		// Only show mailSets for mailbox in which edit was selected
		if (editingFolderForMailGroup && !inEditMode) {
			return null
		} else {
			const isMailGroupCollapsed = this.collapsedMailGroups.has(mailGroupId)
			const folderAndLabelChildren = [
				this.createMailboxFolderItems(mailboxDetail, inEditMode, () => {
					EditFoldersDialog.showEdit(() => this.renderFoldersAndLabels(mailGroupId))
				}),
				mailLocator.mailModel.canManageLabels()
					? this.createMailboxLabelFolderItems(mailboxDetail, inEditMode, () => {
							EditFoldersDialog.showEdit(() => this.renderFoldersAndLabels(mailGroupId))
						})
					: null,
			]
			return m(
				SidebarSection,
				{
					name: lang.makeTranslation("mailbox_name", getMailboxName(locator.logins, mailboxDetail)),
					button:
						userHasMultipleMailboxes && !inEditMode
							? m(IconButton, {
									label: isMailGroupCollapsed ? "show_action" : "hide_action",
									size: ButtonSize.Compact,
									icon: isMailGroupCollapsed ? Icons.ChevronDown : Icons.ChevronUp,
									click: () => {
										this.setCollapsedMailGroups(mailGroupId, isMailGroupCollapsed)
									},
								})
							: null,
				},
				userHasMultipleMailboxes && !inEditMode
					? m(
							ExpanderPanel,
							{
								expanded: !isMailGroupCollapsed,
							},
							folderAndLabelChildren,
						)
					: folderAndLabelChildren,
			)
		}
	}

	private createMailboxFolderItems(mailboxDetail: MailboxDetail, inEditMode: boolean, onEditMailbox: () => void): Children {
		return m(MailFoldersView, {
			mailModel: this.mailViewModel.mailModel,
			mailboxDetail,
			expandedFolders: this.expandedMailSets,
			mailFolderElementIdToSelectedMailId: this.mailViewModel.getMailFolderToSelectedMail(),
			onFolderClick: () => {
				if (!inEditMode) {
					this.viewSlider.focus(this.listColumn)
				}
			},
			onFolderExpanded: (folder, state) => this.setExpandedMailSetState(folder, state),
			onExpandFolderWithDelay: (folder) => this.expandMailSetWithDelay(folder),
			onCancelFolderDelayedExpand: (predicate) => this.cancelOngoingDelayedMailSetExpand(predicate),
			onShowFolderAddEditDialog: (...args) => this.showFolderAddEditDialog(...args),
			onDeleteCustomMailFolder: (folder) => this.deleteCustomMailFolder(mailboxDetail, folder),
			onFolderDrop: (dropData, folder) => {
				if (dropData.dropType === DropType.Folder) {
					this.handleFolderInFolderDrop(dropData, folder)
				} else if (dropData.dropType === DropType.Mail) {
					this.handleFolderMailDrop(dropData, folder)
				} else if (dropData.dropType === DropType.ExternalFile) {
					this.handeFolderFileDrop(dropData, mailboxDetail, folder)
				}
			},
			inEditMode,
			onEditMailbox,
		})
	}

	private createMailboxLabelFolderItems(mailboxDetail: MailboxDetail, inEditMode: boolean, onEditMailbox: () => void): Children {
		return m(MailLabelsView, {
			mailModel: mailLocator.mailModel,
			mailboxDetail,
			expandedLabels: this.expandedMailSets,
			mailLabelElementIdToSelectedMailId: this.mailViewModel.getMailFolderToSelectedMail(),
			onLabelClick: () => {
				if (!inEditMode) {
					this.viewSlider.focus(this.listColumn)
				}
			},
			onLabelExpanded: (folder, state) => this.setExpandedMailSetState(folder, state),
			onExpandLabelWithDelay: (label) => this.expandMailSetWithDelay(label),
			onCancelLabelDelayedExpand: (predicate) => this.cancelOngoingDelayedMailSetExpand(predicate),
			onShowLabelAddEditDialog: (...args) => this.showLabelFolderAddEditDialog(this.mailViewModel, ...args),
			onDeleteCustomMailLabel: (folder) => this.showLabelDeleteDialog(folder),
			onLabelDrop: (dropData: DropData, label) => {
				if (dropData.dropType === DropType.Mail) {
					this.handleLabelMailDrop(dropData, label)
				} else if (dropData.dropType === DropType.Folder) {
					this.handleLabelInLabelDrop(dropData, label)
				}
			},
			inEditMode,
			onEditMailbox,
		})
	}

	private async handleLabelInLabelDrop(dropData: FolderDropData, targetLabel: MailSet) {
		if (
			// cannot set label as its own parent
			isSameSingleId(dropData.folderId, getElementId(targetLabel))
		) {
			return
		}

		const labelFolderSystem = mailLocator.mailModel.getLabelFolderSystemByGroupId(assertNotNull(targetLabel._ownerGroup))
		if (labelFolderSystem == null) return

		const labelToMove = labelFolderSystem.getFolderById(dropData.folderId)
		if (labelToMove == null) {
			// label is likely in a different mailbox
			return
		}

		const isTargetDescendent =
			labelFolderSystem.getDescendantFoldersOfParent(labelToMove._id)?.find((descendant) => isSameId(targetLabel._id, descendant.mailSet._id)) != null
		if (isTargetDescendent) return

		// don't move label into another label that contains child with same name
		const message = checkMailSetName(labelFolderSystem, labelToMove.name, getElementId(labelToMove), targetLabel._id, true)
		if (message != null) {
			await Dialog.message(message)
		} else {
			await mailLocator.mailFacade.updateLabel(labelToMove, labelToMove.name, assertNotNull(labelToMove.color), targetLabel._id)
		}
	}

	private cancelOngoingDelayedMailSetExpand(predicate: (mailSetId: Id) => boolean): void {
		if (this.ongoingDelayedMailSetExpand && predicate(this.ongoingDelayedMailSetExpand.mailSetId)) {
			this.ongoingDelayedMailSetExpand.cancelExpand()
			this.ongoingDelayedMailSetExpand = null
		}
	}

	private expandMailSetWithDelay(mailSet: MailSet, delay = 400): void {
		const timeoutId = setTimeout(() => {
			this.setExpandedMailSetState(mailSet, false)
			m.redraw()
		}, delay)
		this.ongoingDelayedMailSetExpand = { mailSetId: getElementId(mailSet), cancelExpand: () => clearTimeout(timeoutId) }
	}

	private setExpandedMailSetState(folder: MailSet, currentExpansionState: boolean) {
		if (currentExpansionState) {
			this.expandedMailSets.delete(getElementId(folder))
		} else {
			this.expandedMailSets.add(getElementId(folder))
		}
		deviceConfig.setExpandedFolders(locator.logins.getUserController().userId, Array.from(this.expandedMailSets))
	}

	private setCollapsedMailGroups(mailGroupId: Id, currentCollapsedState: boolean) {
		if (currentCollapsedState) {
			this.collapsedMailGroups.delete(mailGroupId)
		} else {
			this.collapsedMailGroups.add(mailGroupId)
		}
		deviceConfig.setCollapsedMailGroups(locator.logins.getUserController().userId, Array.from(this.collapsedMailGroups))
	}

	protected onNewUrl(args: Record<string, any>, requestedPath: string) {
		if (requestedPath.startsWith("/mailto")) {
			if (location.hash.length > 5) {
				let url = location.hash.substring(5)
				let decodedUrl = decodeURIComponent(url)
				Promise.all([locator.mailboxModel.getUserMailboxDetails(), import("../editor/MailEditor")]).then(
					([mailboxDetails, { newMailtoUrlMailEditor }]) => {
						newMailtoUrlMailEditor(decodedUrl, false, mailboxDetails)
							.then((editor) => editor?.show())
							.catch(ofClass(CancelledError, noOp))
						history.pushState("", document.title, window.location.pathname) // remove # from url
					},
				)
			}
		} else if (args.action === "supportMail" && locator.logins.isGlobalAdminUserLoggedIn()) {
			import("../../../common/support/SupportDialog.js").then(({ showSupportDialog }) => showSupportDialog(locator.logins))
		}

		if (EnvProvider.get().isApp()) {
			let userGroupInfo = locator.logins.getUserController().userGroupInfo
			locator.pushService.closePushNotification(
				userGroupInfo.mailAddressAliases.map((alias) => alias.mailAddress).concat(userGroupInfo.mailAddress || []),
			)
		}

		if (typeof args.mail === "string") {
			const [mailListId, mailId] = args.mail.split(",")
			if (mailListId && mailId) {
				this.mailViewModel.showStickyMail([mailListId, mailId], () =>
					showSnackBar({
						message: "mailMoved_msg",
						button: {
							label: "ok_action",
							click: noOp,
						},
					}),
				)
				this.viewSlider.focus(this.mailColumn)
			} else {
				this.showMail(args)
			}
		} else {
			this.showMail(args)
		}
	}

	private showMail(args: Record<string, any>) {
		this.mailViewModel.showMailWithMailSetId(args.folderId, args.mailId)
		if (Styles.get().isSingleColumnLayout() && !args.mailId && this.viewSlider.focusedColumn === this.mailColumn) {
			this.viewSlider.focus(this.listColumn)
		}
	}

	private async handleFileDrop(fileDrop: FileDropData) {
		try {
			const [mailbox, dataFiles, { appendEmailSignature, loadCustomEmailSignatures, EmailSignatureContext }, { newMailEditorFromTemplate }] =
				await Promise.all([
					this.mailViewModel.getMailboxDetails(),
					readLocalFiles(fileDrop.files),
					import("../signature/Signature"),
					import("../editor/MailEditor"),
				])

			if (mailbox != null) {
				const props = locator.logins.getUserController().props
				const signature = appendEmailSignature(
					"",
					props,
					await loadCustomEmailSignatures(locator.entityClient, locator.logins.getUserController()),
					EmailSignatureContext.NewMail,
				)
				const dialog = await newMailEditorFromTemplate(mailbox, {}, "", signature, dataFiles)
				dialog?.show()
			}
		} catch (e) {
			if (!(e instanceof PermissionError)) throw e
		}
	}

	private getDroppedMails(dropData: MailDropData): readonly Mail[] {
		if (this.mailViewModel.listModel) {
			// the dropped mail is among the selected mails, get all selected mails
			if (this.mailViewModel.listModel.isItemSelected(dropData.mailId)) {
				return this.mailViewModel.listModel.getSelectedAsArray()
			} else {
				const entity = this.mailViewModel.listModel.getMail(dropData.mailId)

				if (entity) {
					return [entity]
				}
			}
		}

		return []
	}

	private async handleLabelMailDrop(dropData: MailDropData, targetLabel: MailSet): Promise<void> {
		const mailsToAddLabel = this.getDroppedMails(dropData)

		if (!isEmpty(mailsToAddLabel)) {
			const actionableMails = await this.mailViewModel.getResolvedMails(mailsToAddLabel)
			await this.mailViewModel.applyLabelToMails(actionableMails, targetLabel)
		}
	}

	private async handleFolderInFolderDrop(dropData: FolderDropData, targetFolder: MailSet) {
		if (
			// dragging to Trash/Spam can be added at a later point
			targetFolder.folderType === MailSetKind.TRASH ||
			targetFolder.folderType === MailSetKind.SPAM ||
			// cannot set folder as its own parent
			isSameSingleId(dropData.folderId, getElementId(targetFolder)) ||
			// cannot modify read-only folders
			isFolderReadOnly(targetFolder)
		) {
			return
		}

		const folderSystem = this.mailViewModel.mailModel.getFolderSystemByGroupId(assertNotNull(targetFolder._ownerGroup))
		if (folderSystem == null) return

		const folderToMove = folderSystem.getFolderById(dropData.folderId)
		if (folderToMove == null) {
			// folder is likely in a different mailbox
			return
		}

		const isTargetDescendent =
			folderSystem.getDescendantFoldersOfParent(folderToMove._id)?.find((descendant) => isSameId(targetFolder._id, descendant.mailSet._id)) != null
		if (isTargetDescendent) return

		// don't move folder into another folder that contains child with same name
		const message = checkMailSetName(folderSystem, folderToMove.name, getElementId(folderToMove), targetFolder._id, false)
		if (message != null) {
			await Dialog.message(message)
		} else {
			await this.mailViewModel.mailModel.setParentForFolder(folderToMove, targetFolder._id)
		}
	}

	private async handleFolderMailDrop(dropData: MailDropData, targetFolder: MailSet) {
		if (!isFolder(targetFolder)) {
			return
		}

		const currentFolder = this.mailViewModel.getMailSet()
		if (!currentFolder) {
			return
		}

		const mailsToMove = this.getDroppedMails(dropData)
		if (!isEmpty(mailsToMove)) {
			const actionableMails = await this.mailViewModel.getResolvedMails(mailsToMove)
			this.mailViewModel.clearStickyMail()
			moveMails({
				mailboxModel: locator.mailboxModel,
				mailModel: this.mailViewModel.mailModel,
				targetFolder,
				mailIds: actionableMails,
				moveMode: this.mailViewModel.getMoveMode(currentFolder),
				undoModel: this.undoModel,
				contactModel: mailLocator.contactModel,
			})
		}
	}

	private async openMailInNewWindow(mail: Mail) {
		const { openMailInNewWindow } = await import("./MailPopout.js")
		await openMailInNewWindow(mail)
	}

	/** Shows the mail that was imported from an .eml file in the folder it was imported into. */
	private async showImportedMail(finalState: ImportFileMailState) {
		if (parseInt(finalState.status) !== FileImportStatus.Finished || parseInt(finalState.successfulMails) === 0) return

		const [importedMail] = await locator.entityClient.loadAll(ImportedFileMailTypeRef, finalState.importedMails)
		if (importedMail == null) return
		const mailSetEntry = await locator.entityClient.load(MailSetEntryTypeRef, importedMail.mailSetEntry)
		await this.mailViewModel.showMailWithMailSetId(elementIdPart(finalState.targetFolder), elementIdPart(mailSetEntry.mail))
	}

	private async handeFolderFileDrop(dropData: FileDropData, mailboxDetail: MailboxDetail, mailFolder: MailSet) {
		// importing needs the native importer, in the browser everything is attached as before
		const isDesktop = EnvProvider.get().isDesktop()
		const { eml, other } = isDesktop ? partitionEmlFiles(dropData.files) : { eml: [], other: dropData.files }

		if (isNotEmpty(eml) && !canImportIntoFolder(mailFolder)) {
			showSnackBar({ message: "emlImportNotAllowedInFolder_msg" })
			// mails can't be imported here, everything else is attached as before
			if (isNotEmpty(other)) await this.handleFileDrop({ ...dropData, files: other })
			return
		}

		if (isNotEmpty(other)) {
			await this.handleFileDrop({ ...dropData, files: other })
		}
		if (eml.length > MAX_DROPPED_EML_FILES) {
			const openSettings = await Dialog.confirm(
				lang.getTranslation("emlImportTooManyFiles_msg", { "{1}": String(MAX_DROPPED_EML_FILES) }),
				"emlImportOpenSettings_action",
			)
			if (openSettings) m.route.set("/settings/mailImport")
			return
		}
		if (isNotEmpty(eml)) {
			// the importer expects file URIs, not plain paths
			const fileUris = await Promise.all(eml.map((file) => mailLocator.desktopSystemFacade.pathToFileUrl(window.nativeApp.getPathForFile(file))))
			const finalState = await importEmlFilesIntoFolder(fileUris, mailFolder)
			// an .mbox holds many mails, there is no single one to show
			if (finalState != null && eml.length === 1 && !isMboxFile(eml[0])) {
				await this.showImportedMail(finalState)
			}
		}
	}

	private async showNewMailDialog(): Promise<void> {
		const mailboxDetails = await this.mailViewModel.getMailboxDetails()
		if (mailboxDetails == null) {
			return
		}
		const { newMailEditor } = await import("../editor/MailEditor")
		const dialog = await newMailEditor(mailboxDetails)
		dialog?.show()
	}

	private async deleteCustomMailFolder(mailboxDetail: MailboxDetail, folder: MailSet): Promise<void> {
		if (folder.folderType !== MailSetKind.CUSTOM) {
			throw new Error("Cannot delete non-custom folder: " + String(folder._id))
		}

		// remove any selection to avoid that the next mail is loaded and selected for each deleted mail event
		this.mailViewModel?.listModel?.selectNone()
		const folders = await this.mailViewModel.mailModel.getMailboxFoldersForId(mailboxDetail.mailbox.mailSets._id)

		if (isSpamOrTrashFolder(folders, folder)) {
			const inboxRuleModel = await mailLocator.inboxRuleModel()
			const allInboxRulesBeingModified = await inboxRuleModel.getInboxRulesThatReferenceMailSetSystem(folder, folders)
			const confirmed = await showDeleteFolderPopup(
				getMailSetName(folder),
				allInboxRulesBeingModified.map((rule) => rule.name),
				"delete",
			)
			if (!confirmed) return
			await this.mailViewModel.mailModel.finallyDeleteCustomMailFolder(folder)
		} else {
			const inboxRuleModel = await mailLocator.inboxRuleModel()
			const allInboxRulesBeingModified = await inboxRuleModel.getInboxRulesThatReferenceMailSetSystem(folder, folders)
			const confirmed = await showDeleteFolderPopup(
				getMailSetName(folder),
				allInboxRulesBeingModified.map((rule) => rule.name),
				"trash",
			)
			if (!confirmed) return
			await this.mailViewModel.mailModel.trashFolderAndSubfolders(folder)
		}
	}

	logout() {
		m.route.set("/")
	}

	private async toggleUnreadMails(): Promise<void> {
		const actionableMails = this.mailViewModel.getActionableMails()
		if (isEmpty(actionableMails)) {
			return
		}
		const resolvedMails = await this.mailViewModel.getResolvedMails(actionableMails)
		// set all selected emails to the opposite of the first email's unread state
		const unreadValue = !actionableMails[0].unread
		actionableMails.map((mail) => {
			if (resolvedMails.some((id) => isSameId(id, mail._id))) {
				mail.unread = unreadValue
			}
		})
		await this.mailViewModel.mailModel.markMails(resolvedMails, unreadValue)
	}

	private async showFolderAddEditDialog(mailGroupId: Id, folder: MailSet | null, parentFolder: MailSet | null) {
		const mailboxDetail = await locator.mailboxModel.getMailboxDetailsForMailGroup(mailGroupId)
		await showEditFolderDialog(mailboxDetail, folder, parentFolder)
	}

	private async showLabelFolderAddEditDialog(mailViewModel: MailViewModel, mailGroupId: Id, label: MailSet | null, parentFolder: MailSet | null) {
		if (
			// creating new label?
			!label &&
			// free users can only have 3 labels at once
			locator.logins.getUserController().isFreeAccount() &&
			assertNotNull(this.mailViewModel.mailModel.getLabelsByGroupId(mailGroupId)).size >= MAX_LABELS_PER_FREE_USER
		) {
			await showNotAvailableForFreeDialog(UpgradePromptType.MORE_LABELS_NEEDED)
		} else {
			const mailboxDetail = await locator.mailboxModel.getMailboxDetailsForMailGroup(mailGroupId)
			await showEditLabelDialog(mailboxDetail, mailViewModel, label, parentFolder)
		}
	}

	private async showLabelDeleteDialog(label: MailSet) {
		const labelSystem = mailLocator.mailModel.getLabelFolderSystemByGroupId(assertNotNull(label._ownerGroup))
		if (labelSystem == null) return

		const inboxRuleModel = await mailLocator.inboxRuleModel()
		const allInboxRulesBeingModified = await inboxRuleModel.getInboxRulesThatReferenceMailSetSystem(label, labelSystem)

		const confirmed = await showDeleteFolderPopup(
			getMailSetName(label),
			allInboxRulesBeingModified.map((rule) => rule.name),
			"delete",
		)
		if (!confirmed) return

		await this.mailViewModel.deleteLabel(label).catch(ofClass(NotFoundError, () => console.log("label already deleted")))
	}
	private renderEditMailboxButton(onEditMailbox: () => unknown) {
		return m(IconButton, {
			icon: Icons.PenFilled,
			size: ButtonSize.Compact,
			label: "edit_action",
			click: onEditMailbox,
		})
	}
}
