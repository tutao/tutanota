import { TopLevelAttrs, TopLevelView } from "../../../../ui/base/TopLevelView"
import { DrawerMenuAttrs } from "../../../common/gui/nav/DrawerMenu"
import { AppHeaderAttrs, Header } from "../../../../ui/Header"
import m, { Children, ClassComponent, Vnode } from "mithril"
import { DriveViewModel } from "./DriveViewModel"
import { BaseTopLevelView } from "../../../../ui/BaseTopLevelView"
import { ViewSlider } from "../../../../ui/nav/ViewSlider"
import { ColumnType, ViewColumn } from "../../../../ui/base/ViewColumn"
import { FolderColumnView } from "../../../common/gui/FolderColumnView"
import { layout_size, px, size } from "../../../../ui/size"
import { DriveFolderView, DriveFolderViewAttrs } from "./DriveFolderView"
import { BackgroundColumnLayout } from "../../../../ui/BackgroundColumnLayout"
import { theme } from "../../../../ui/theme"
import { attachDropdown, createDropdown, Dropdown } from "../../../../ui/base/Dropdown"
import { DriveTransferStack, DriveTransferStackAttrs } from "./DriveTransferStack"
import { DriveSidebar } from "./Sidebar"
import { listSelectionKeyboardShortcuts } from "../../../../ui/base/ListUtils"
import { ListState, MultiselectMode } from "../../../../ui/base/List"
import { KeyManager, Shortcut } from "../../../../ui/utils/KeyManager"
import { AppType, CancelledError, EnvProviderSingleton, UpgradePromptType } from "@tutao/app-env"
import { formatStorageSize } from "../../../../ui/utils/Formatter"
import { DriveProgressBar } from "./DriveProgressBar"
import { modal } from "../../../../ui/base/Modal"
import {
	cancelAllTransfersConfirmationDialog,
	driveFolderName,
	driveKeyboardShortcuts,
	isMobileDriveLayout,
	newItemActions,
	operationUpdateSnackbar,
	showNewFolderDialog,
	showRenameDialog,
} from "./DriveGuiUtils"
import { getDetachedDropdownBounds } from "../../../../ui/base/GuiUtils"
import { Dialog } from "../../../../ui/base/Dialog"
import { lang } from "../../../../ui/utils/LanguageViewModel"
import { Styles } from "../../../../ui/styles"
import { MobileHeader } from "../../../../ui/MobileHeader"
import { EnterMultiselectIconButton } from "../../../../ui/EnterMultiselectIconButton"
import { FolderFolderItem, FolderItem, FolderItemId, folderItemToId, OperationUpdate, toFolderItem } from "./DriveUtils"
import { DriveFolderType } from "../../../common/api/worker/facades/lazy/DriveFacade"
import Stream from "mithril/stream"
import { isNotEmpty, isNotNull, lazyAsync } from "@tutao/utils"
import { PickedDestinationAction } from "./DriveItemPicker"
import { Icons } from "../../../../ui/base/icons/Icons"
import { MultiselectMobileHeader } from "../../../../ui/MultiselectMobileHeader"
import { MobileActionAttrs, MobileActionBar } from "../../../../ui/MobileActionBar"
import { DriveSelectedItemsActions } from "./DriveFolderNav"
import { IconButton } from "../../../../ui/base/IconButton"
import { FabMenu, FabMenuAttrs } from "../../../../ui/FabMenu"
import { DriveFilePicker } from "./DriveFilePicker"
import { DriveFile, DriveFolder } from "@tutao/entities/drive"
import { WindowFacadeSingleton } from "../../../common/misc/WindowFacade"
import { DriveMobileSortButton } from "./DriveMobileSortButton"
import { renderHeaderButtons } from "../../../calendar-app/gui/HeaderButtons"
import { DriveQuickSearchBar } from "./DriveQuickSearchBar"
import { DriveFileShareDialog } from "./DriveFileShareDialog"
import { wholeListSelected } from "../../../common/misc/ListModel"
import { showDriveDuplicateFileDialog } from "./DriveDuplicateFileDialog"
import { DriveBetaBanner } from "../../../../ui/base/DriveBetaMessageBanner"
import { ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"
import { TitledCard } from "../../../../ui/TitledCard"
import { PrimaryButton, PrimaryButtonAttrs, SecondaryButton } from "../../../../ui/base/buttons/VariantButtons"
import { showUpgradeWizardOrSwitchSubscriptionDialog } from "../../../common/misc/SubscriptionDialogs"
import { HighestTierPlans } from "../../../../entities/sys/Utils"
import { LogoutUrl } from "../../../../ui/utils/RouteChange"

export type MailFileSender = (item: DriveFile) => unknown

export interface DriveViewAttrs extends TopLevelAttrs {
	drawerAttrs: DrawerMenuAttrs
	header: AppHeaderAttrs
	driveViewModel: DriveViewModel
	showMoveItemDialog: (items: FolderItem[], moveItems: PickedDestinationAction) => unknown
	bottomNav?: () => Children
	filePicker: DriveFilePicker
	sendFileViaMail: MailFileSender | null
	fileShareDialog: lazyAsync<DriveFileShareDialog>
}

export class DriveView extends BaseTopLevelView implements TopLevelView<DriveViewAttrs> {
	private readonly viewSlider: ViewSlider
	private readonly driveNavColumn: ViewColumn
	private readonly mainColumn: ViewColumn

	protected onNewUrl(args: Record<string, any>, requestedPath: string): void {
		if (!this.driveViewModel.isDriveSectionAvailable()) {
			Dialog.message("driveNotEnabled_msg").then(() => {
				WindowFacadeSingleton.windowFacade.reload({})
			})
			return
		}

		this.driveViewModel.waitForInit().then(() => {
			// /drive/folderId/listElementId
			const { folderListId, folderElementId } = args as { folderListId: string; folderElementId: string }

			if (folderListId && folderElementId) {
				this.driveViewModel.displayFolder([folderListId, folderElementId]).then(() => m.redraw())
			} else {
				// /drive
				// No folder given, load the currently open folder or root
				this.driveViewModel.navigateToCurrentOrRootFolder()
			}
		})
	}

	private driveViewModel: DriveViewModel
	private filePicker: DriveFilePicker
	private shortcuts: Shortcut[]
	private operationUpdatesSubscription: Stream<unknown> | null = null

	oncreate() {
		KeyManager.get().registerShortcuts(this.shortcuts)
		this.operationUpdatesSubscription = this.driveViewModel.operationUpdates().map((maybeOperationUpdate: OperationUpdate | null) => {
			operationUpdateSnackbar(maybeOperationUpdate)
		})
	}

	onremove() {
		KeyManager.get().unregisterShortcuts(this.shortcuts)
		this.operationUpdatesSubscription?.end(true)
		this.operationUpdatesSubscription = null
		this.driveViewModel.deinit()
	}

	constructor(vnode: Vnode<DriveViewAttrs>) {
		console.log("running constructor for DriveView")
		super()

		this.driveViewModel = vnode.attrs.driveViewModel
		this.filePicker = vnode.attrs.filePicker
		this.init()
		const onTrash = (itemIds: FolderItemId[]) => {
			this.driveViewModel.moveToTrash(itemIds)
		}
		const onMove = (items: FolderItemId[], destinationId: IdTuple) => {
			this.driveViewModel.moveItems(items, destinationId)
		}
		this.driveNavColumn = this.createDriveNavColumn(vnode.attrs.drawerAttrs, onTrash, onMove) // this is where we see the left bar

		// create the main column
		// this will be a folder view if Drive is set up properly,
		// otherwise some setup instructions / access gate
		this.mainColumn = this.createMainColumn(
			vnode.attrs.header,
			vnode.attrs.showMoveItemDialog,
			vnode.attrs.sendFileViaMail,
			vnode.attrs.fileShareDialog,
			() => this.driveNavColumn.width,
			() => this.driveNavColumn.isVisible,
		)
		this.viewSlider = new ViewSlider([this.driveNavColumn, this.mainColumn], WindowFacadeSingleton.windowFacade)

		this.shortcuts = [
			...listSelectionKeyboardShortcuts(MultiselectMode.Enabled, () => this.driveViewModel.selectionEvents),
			...driveKeyboardShortcuts({
				clear: () => {
					this.driveViewModel.selectionEvents.selectNone()
				},
				rename: () => {
					const selectedItem = this.driveViewModel.getSelectedItem()
					if (selectedItem) {
						this.onRename(selectedItem)
					}
				},
				selectAll: () => {
					this.driveViewModel.selectionEvents.selectAll()
				},
				copy: () => {
					this.driveViewModel.copySelectedItems()
				},
				cut: () => {
					this.driveViewModel.cutSelectedItems()
				},
				paste: () => {
					this.onPaste()
				},
				move: () => {
					const selectedItems = this.driveViewModel.listState().selectedItems

					vnode.attrs.showMoveItemDialog(Array.from(selectedItems), (destination: DriveFolder, items: readonly FolderItemId[]) =>
						this.driveViewModel.moveItems(items, destination._id),
					)
				},
				delete: () => {
					this.onDeleteDwim()
				},
				open: () => {
					this.driveViewModel.openActiveItem()
				},
				create: () => {
					const dropdown = new Dropdown(
						() =>
							newItemActions({
								onUploadFiles: (event, dom) => this.onPickFilesForUpload(dom.getBoundingClientRect()),
								onUploadFolders: (event, dom) => this.onPickFoldersForUpload(dom.getBoundingClientRect()),
								onCreateFolder: () => this.onCreateFolder(),
							}),
						300,
					)
					dropdown.setOrigin(getDetachedDropdownBounds())
					modal.displayUnique(dropdown, false)
				},
			}),
		]
	}

	/** init is called every time the view is opened */
	private async init() {
		await this.driveViewModel.init()
		if (this.driveViewModel.state.type === "done") {
			this.driveViewModel.navigateToRootFolder()
		}
	}

	handleBackButton(): boolean {
		if (this.driveViewModel.currentFolder?.type === DriveFolderType.Regular) {
			this.driveViewModel.goToParentFolder()
			return true
		}

		return false
	}

	private async onPaste() {
		await this.driveViewModel.paste()
	}

	view({ attrs }: Vnode<DriveViewAttrs>): Children {
		return m(
			"#drive.main-view",
			{
				class:
					EnvProviderSingleton.envProvider.isAndroidApp() && Styles.get().isAppNotUsingBottomNav() && !this.driveViewModel.listState().inMultiselect
						? "mb-safe-inset"
						: undefined,
			},
			[
				m(this.viewSlider, {
					header: m(Header, {
						firstColWidth: this.driveNavColumn.width,
						rightView: null,
						...attrs.header,
						buttons: renderHeaderButtons(),
						searchBar: () => {
							if (this.driveViewModel.state.type === "done") {
								return m(DriveQuickSearchBar, {
									loadResults: async (searchQuery) => await this.driveViewModel.getSearchResult(searchQuery),
									selectResult: (searchQuery, driveItem) => {
										this.driveViewModel.selectSearchResult(searchQuery, driveItem)
									},
								})
							} else {
								return null
							}
						},
					}),
					bottomNav:
						Styles.get().isUsingBottomNavigation() && isNotNull(attrs.bottomNav)
							? this.driveViewModel.listState().inMultiselect && this.driveViewModel.listState().selectedItems.size > 0
								? this.renderMobileActionBar(attrs.showMoveItemDialog)
								: attrs.bottomNav()
							: null,
				}),
			],
		)
	}

	private renderMobileActionBar(showMoveItemDialog: DriveViewAttrs["showMoveItemDialog"]): Children {
		const { onCopy, onCut, onDelete, onRestore, onTrash, onMove, onDownload } = this.selectedItemsActions(
			this.driveViewModel.listState(),
			showMoveItemDialog,
		)
		const actionsAttrs: MobileActionAttrs[] = []
		if (onDownload) {
			actionsAttrs.push({
				title: "download_action",
				action: onDownload,
				icon: Icons.DownloadFilled,
			})
		}
		if (onRestore) {
			actionsAttrs.push({
				title: "restoreFromTrash_action",
				action: onRestore,
				icon: Icons.ArrowBackFilled,
			})
		}
		if (onDelete) {
			actionsAttrs.push({
				title: "delete_action",
				action: onDelete,
				icon: Icons.TrashCrossFilled,
			})
		}
		if (onCopy) {
			actionsAttrs.push({
				title: "copy_action",
				action: onCopy,
				icon: Icons.CopyFilled,
			})
		}
		if (onCut) {
			actionsAttrs.push({
				title: "cut_action",
				action: onCut,
				icon: Icons.ScissorsFilled,
			})
		}
		if (onMove) {
			actionsAttrs.push({
				title: "move_action",
				action: onMove,
				icon: Icons.Move,
			})
		}
		if (onTrash) {
			actionsAttrs.push({
				title: "trash_action",
				action: onTrash,
				icon: Icons.TrashFilled,
			})
		}

		return m(MobileActionBar, {
			actions: actionsAttrs,
		})
	}

	private createDriveNavColumn(
		drawerAttrs: DrawerMenuAttrs,
		onTrash: (items: FolderItemId[]) => unknown,
		onMove: (items: FolderItemId[], destination: IdTuple) => unknown,
	) {
		return new ViewColumn(
			{
				view: () => {
					if (this.driveViewModel.state.type === "noDrive") {
						return m(".height-100p.surface-container-background")
					}
					return [
						m(FolderColumnView, {
							drawer: drawerAttrs,
							button: isMobileDriveLayout()
								? null
								: {
										label: "newDriveItem_action",
										click: (ev, dom) => {
											createDropdown({
												lazyButtons: () =>
													newItemActions({
														onUploadFiles: () => this.onPickFilesForUpload(dom.getBoundingClientRect()),
														onUploadFolders: () => this.onPickFoldersForUpload(dom.getBoundingClientRect()),
														onCreateFolder: () => this.onCreateFolder(),
													}),
											})(ev, ev.target as HTMLElement)
										},
										icon: Icons.Plus,
									},
							content: [
								this.driveViewModel.roots
									? m(DriveSidebar, {
											rootFolders: { rootFolderId: this.driveViewModel.roots.root, trashFolderId: this.driveViewModel.roots.trash },
											userEmailAddress: this.driveViewModel.userMailAddress,
											onTrash,
											onMove,
											isDropAllowed: this.driveViewModel.currentFolder?.folder.type !== DriveFolderType.Trash,
											onFolderClick: () => {
												this.viewSlider.focus(this.mainColumn)
											},
										})
									: null,
								m(".flex-grow"),
								m(
									".mlr-8",
									m(DriveBetaBanner, {
										button: {
											label: "shareFeedback_action",
											onclick: async () => {
												const { showUserSatisfactionDialog } = await import("../../../common/ratings/UserSatisfactionDialog")
												await showUserSatisfactionDialog("DriveBeta")
											},
										},
									}),
								),
								this.renderStorage(),
							],
							ariaLabel: "folderTitle_label",
						}),
					]
				},
			},
			ColumnType.Foreground,
			{
				minWidth: layout_size.first_col_min_width,
				maxWidth: layout_size.first_col_max_width,
				headerCenter: "folderTitle_label",
			},
		)
	}

	private renderStorage(): Children {
		let storage = this.driveViewModel.getUsedStorage()
		if (storage == null) {
			return null
		}

		const usedStorage = formatStorageSize(storage.usedBytes)
		const totalStorage = formatStorageSize(storage.totalBytes)
		const usedPercentage = Math.max(2, (storage.usedBytes / storage.totalBytes) * 100)

		return m(".mlr-8.mt-8.mb-8.flex.col", [m(DriveProgressBar, { percentage: usedPercentage }), m(".small.mt-4", [usedStorage, " / ", totalStorage])])
	}

	private createMainColumn(
		headerAttrs: AppHeaderAttrs,
		showMoveItemDialog: DriveViewAttrs["showMoveItemDialog"],
		sendFileAsMail: MailFileSender | null,
		fileShareDialog: lazyAsync<DriveFileShareDialog>,
		getNavColumnWidth: () => number,
		isNavColumnVisible: () => boolean,
	) {
		return new ViewColumn(
			{
				view: () => {
					switch (this.driveViewModel.state.type) {
						case "init":
						case "loading":
							return null
						case "noDrive":
							return m(OnboardingView, {
								type: this.driveViewModel.state.planIncludesDrive ? "enroll" : "upgrade",
								onCreateDrive: () => this.driveViewModel.createDrive(),
								onUpgrade: () => this.onUpgrade(),
								shiftLeft: isNavColumnVisible() ? getNavColumnWidth() : 0,
							})
						case "done":
							break
					}

					const listState = this.driveViewModel.listState()

					return m(BackgroundColumnLayout, {
						backgroundColor: theme.surface_container,
						floatingActionButton: () => {
							return !this.driveViewModel.listState().inMultiselect ? this.renderFab() : null
						},
						desktopToolbar: () => [],
						columnLayout: [
							this.renderFolderView(listState, showMoveItemDialog, sendFileAsMail, fileShareDialog),
							m(DriveTransferStack, {
								driveTransfers: this.driveViewModel.transfers(),
								cancelTransfer: (transferId) => this.driveViewModel.cancelTransfer(transferId),
								cancelAllTransfers: async () => await this.driveViewModel.cancelAllTransfers(cancelAllTransfersConfirmationDialog),
								retryTransfer: (transferId) => this.driveViewModel.retryTransfer(transferId),
								retryFailedTransfers: () => this.driveViewModel.retryFailedTransfers(),
							} satisfies DriveTransferStackAttrs),
						],
						mobileHeader: () => this.renderMobileHeader(headerAttrs, showMoveItemDialog),
					})
				},
			},
			ColumnType.Background,
			{
				minWidth: layout_size.second_col_min_width + layout_size.third_col_min_width,
				maxWidth: layout_size.second_col_max_width + layout_size.third_col_max_width,
			},
		)
	}

	private async onUpgrade() {
		// wait for the upgrade dialog
		await showUpgradeWizardOrSwitchSubscriptionDialog(UpgradePromptType.DRIVE, this.driveViewModel.loginController.getUserController(), HighestTierPlans)
	}

	private renderFab(): Children {
		if (!isMobileDriveLayout() || APP_TYPE !== AppType.Drive) {
			return null
		}
		return m(FabMenu, {
			title: lang.getTranslation("newDriveItem_action"),
			actions: newItemActions({
				onUploadFiles: (event, dom) => this.onPickFilesForUpload(dom.getBoundingClientRect()),
				onUploadFolders: (event, dom) => this.onPickFoldersForUpload(dom.getBoundingClientRect()),
				onCreateFolder: () => this.onCreateFolder(),
			}),
		} satisfies FabMenuAttrs)
	}

	private renderMobileHeader(headerAttrs: AppHeaderAttrs, showMoveItemDialog: DriveViewAttrs["showMoveItemDialog"]): Children {
		const listState = this.driveViewModel.listState()
		const actions = this.selectedItemsActions(listState, showMoveItemDialog)
		const { onPaste } = actions

		if (listState.inMultiselect) {
			return m(MultiselectMobileHeader, {
				message: lang.getTranslation("itemsSelected_label", { "{number}": listState.selectedItems.size }),
				selected: listState.selectedItems.size === listState.items.length,
				selectAll: () =>
					wholeListSelected(listState) ? this.driveViewModel.selectionEvents.selectNone() : this.driveViewModel.selectionEvents.selectAll(),
				selectNone: () => this.driveViewModel.selectionEvents.selectNone(),
			})
		} else {
			const useBackButton = isNotEmpty(this.driveViewModel.parents)
			return m(MobileHeader, {
				...headerAttrs,
				title: this.driveViewModel.currentFolder ? driveFolderName(this.driveViewModel.currentFolder.folder) : undefined,
				columnType: "first",
				actions: [
					m(DriveMobileSortButton, {
						currentSort: this.driveViewModel.getCurrentColumnSortOrder(),
						onSort: (property) => this.driveViewModel.sort(property),
					}),
					onPaste
						? m(IconButton, {
								label: "paste_action",
								icon: Icons.ClipboardFilled,
								click: () => onPaste(),
							})
						: null,
					m(EnterMultiselectIconButton, {
						clickAction: () => this.driveViewModel.enterMultiselect(),
					}),
					APP_TYPE === AppType.Drive
						? ClientDetectorSingleton.clientDetector.isDriveApp()
							? m(IconButton, {
									label: "searchDrive_placeholder",
									icon: Icons.Search,
									click: () => this.driveViewModel.goToSearchMobile(),
								})
							: null
						: m(
								IconButton,
								attachDropdown({
									mainButtonAttrs: { icon: Icons.Plus, label: "newDriveItem_action" },
									childAttrs: async () =>
										newItemActions({
											onUploadFiles: (event, dom) => this.onPickFilesForUpload(dom.getBoundingClientRect()),
											onUploadFolders: (event, dom) => this.onPickFoldersForUpload(dom.getBoundingClientRect()),
											onCreateFolder: () => this.onCreateFolder(),
										}),
								}),
							),
				],
				primaryAction: () => null,
				backAction: () => (useBackButton ? this.driveViewModel.goToParentFolder() : this.viewSlider.focusPreviousColumn()),
				useBackButton,
			})
		}
	}

	private renderFolderView(
		listState: ListState<FolderItem>,
		showMoveItemDialog: DriveViewAttrs["showMoveItemDialog"],
		sendFileAsMail: MailFileSender | null,
		fileShareDialog: lazyAsync<DriveFileShareDialog>,
	): Children {
		return m(DriveFolderView, {
			selectedItemsActions: this.selectedItemsActions(listState, showMoveItemDialog),
			onDropFiles: async (files, folderTransferItems) => {
				this.driveViewModel.filesDropped(files, folderTransferItems)
			},
			currentFolder: this.driveViewModel.currentFolder ? toFolderItem(this.driveViewModel.currentFolder.folder, null) : null,
			parents: this.driveViewModel.parents.map((item) => toFolderItem(item, null)),
			listState: listState,
			selectionEvents: this.driveViewModel.selectionEvents,
			loadParents: () => this.driveViewModel.getMoreParents().then((parents) => parents.map((p) => toFolderItem(p, null))),
			onUploadFiles: (_event, dom) => this.onPickFilesForUpload(dom.getBoundingClientRect()),
			onCreateFolder: () =>
				showNewFolderDialog(
					async (folderName) => this.driveViewModel.createNewFolder(folderName),
					() => m.redraw(),
				),
			onUploadFolders: (_event, dom) => this.onPickFoldersForUpload(dom.getBoundingClientRect()),
			fileActions: {
				onOpenItem: (item) => {
					if (item.type === "folder") {
						this.driveViewModel.navigateToFolder(item.folder._id)
					} else {
						this.driveViewModel.openFile(item.file)
					}
				},
				onDownload: (item: FolderItem) => {
					if (item.type === "file") {
						this.driveViewModel.downloadFile(item.file)
					}
				},
				onCopy: (item) => {
					this.driveViewModel.copy([item])
				},
				onCut: (item) => {
					this.driveViewModel.cut([item])
				},
				onTrash: (item) => {
					this.driveViewModel.moveToTrash([folderItemToId(item)])
				},
				onRestore: (item) => {
					this.driveViewModel.restoreFromTrash([item])
				},
				onDelete: async (item) => {
					this.deleteItems(item)
				},
				onRename: (item) => this.onRename(item),
				onStartMove: (item) => {
					showMoveItemDialog([item], async (destinationFolder, items) => {
						if (items) {
							this.driveViewModel.moveItems(items, destinationFolder._id)
						}
					})
				},
				onSendAsEmail: sendFileAsMail ? (item) => sendFileAsMail(item.file) : null,
				onShare: async (item) => (await fileShareDialog()).show(item),
			},
			onMove: (items: FolderItemId[], into: FolderFolderItem) => {
				this.driveViewModel.moveItems(items, into.folder._id)
			},
			sortOrder: this.driveViewModel.getCurrentColumnSortOrder(),
			onSortColumn: (column) => this.driveViewModel.sort(column),
			clipboard: this.driveViewModel.clipboard,
			onPaste: this.driveViewModel.currentFolder?.type !== DriveFolderType.Trash && this.driveViewModel.clipboard ? () => this.onPaste() : undefined,
		} satisfies DriveFolderViewAttrs)
	}

	private selectedItemsActions(listState: ListState<FolderItem>, showMoveItemDialog: DriveViewAttrs["showMoveItemDialog"]): DriveSelectedItemsActions {
		const isListingTrash = this.driveViewModel.currentFolder?.type === DriveFolderType.Trash
		const selectedItems = Array.from(listState.selectedItems)
		const hasSelectedItems = isNotEmpty(selectedItems)

		return {
			onTrash: isListingTrash || listState.selectedItems.size === 0 ? null : () => this.driveViewModel.moveToTrash(selectedItems.map(folderItemToId)),
			onDelete:
				isListingTrash && hasSelectedItems
					? async () => {
							this.deleteItems()
						}
					: null,
			onRestore: isListingTrash && hasSelectedItems ? () => this.driveViewModel.restoreFromTrash(selectedItems) : null,
			onCut: !isListingTrash && hasSelectedItems ? () => this.driveViewModel.cut(selectedItems) : null,
			onCopy: !isListingTrash && hasSelectedItems ? () => this.driveViewModel.copy(selectedItems) : null,
			onPaste: !isListingTrash && this.driveViewModel.clipboard ? () => this.onPaste() : null,
			onMove:
				!isListingTrash && hasSelectedItems
					? () =>
							showMoveItemDialog(selectedItems, (destinationFolder, items) => {
								if (items) {
									this.driveViewModel.moveItems(items, destinationFolder._id)
								}
							})
					: null,
			onDownload:
				!isListingTrash && hasSelectedItems && this.driveViewModel.isDownloadPermitted(selectedItems)
					? () => {
							for (const item of selectedItems) {
								this.driveViewModel.downloadFile(item.file)
							}
						}
					: null,
		}
	}

	private onRename(item: FolderItem) {
		showRenameDialog(item, (newName) => this.driveViewModel.rename(item, newName))
	}

	async onPickFilesForUpload(boundingRect: DOMRect): Promise<void> {
		const files = await this.filePicker.pickFiles(boundingRect)
		await this.driveViewModel.uploadFiles(files, showDriveDuplicateFileDialog)
	}

	private async onPickFoldersForUpload(boundingRect: DOMRect): Promise<void> {
		try {
			const folders = await this.filePicker.pickFolders(boundingRect)
			await this.driveViewModel.uploadFiles([], showDriveDuplicateFileDialog, folders)
		} catch (e) {
			if (!(e instanceof CancelledError)) {
				throw e
			}
		}
	}

	async onCreateFolder(): Promise<void> {
		await showNewFolderDialog(
			async (folderName) => this.driveViewModel.createNewFolder(folderName),
			() => m.redraw(),
		)
	}

	/**
	 * Does-what-I-mean for deleting files; if the user is in the trash it will ask them to
	 * delete the files forever. Otherwise it will just trash them. This is used for hotkeys such as DELETE.
	 */
	onDeleteDwim() {
		if (this.driveViewModel.currentFolder?.type === DriveFolderType.Trash) {
			this.deleteItems()
		} else {
			this.driveViewModel.trashSelectedItems()
		}
	}

	/**
	 * If passed an item, it will delete this specific item from trash.
	 * If called without arguments, it will delete all currently selected items from trash.
	 */
	async deleteItems(item?: FolderItem) {
		const items = item ? [item] : Array.from(this.driveViewModel.listState().selectedItems)

		const ok = await Dialog.confirm(
			lang.getTranslation("confirmDeleteFilesPermanently_msg", { "{count}": items.length }),
			"confirmDeleteFilesPermanently_action",
		)
		if (ok) this.driveViewModel.deleteFromTrash(items)
	}
}

interface OnboardingViewAttrs {
	type: "upgrade" | "enroll"
	onCreateDrive: () => unknown
	onUpgrade: () => unknown
	shiftLeft: number
}

class OnboardingView implements ClassComponent<OnboardingViewAttrs> {
	// To ensure that the button cannot be clicked multiple times in the same session
	private isSubmitted: boolean = false

	view({ attrs }: Vnode<OnboardingViewAttrs>): Children {
		// On mobile Drive apps, there is currently no way to get back from of the onboarding view,
		// as the sidebar is not populated at this point in time.
		// To make users feel less pressured to upgrade, we are offering a way to go back to the account selector.
		// Also, we are hiding the upgrade button in these scenarios, as payment from Drive app is still unclear.
		const isDriveApp = ClientDetectorSingleton.clientDetector.isDriveApp()

		return m(
			".height-100p.flex.justify-center.items-center.surface-container-background",
			m(
				TitledCard,
				{
					icon: Icons.DriveOutline,
					title: attrs.type === "upgrade" ? lang.getTranslationText("driveOpenBeta_label") : lang.getTranslationText("driveOpenBetaEnroll_label"),
					subTitle: null,
					classes: ["dialog-width-m"],
					style: {
						margin: px(size.spacing_16),
						padding: px(size.spacing_24),

						// This place is not a place of honor. No highly esteemed deed is commemorated here.
						// Nothing valued is here.
						//
						// ... in short, this centers the box horizontally despite the sidebar column
						// being or not being visible and accounting for the actual width it might have
						// at the time of rendering (which is the value of shiftLeft here).
						//
						// This was easier than reworking ViewSlider for this one case that is hopefully
						// going to become unnecessary in a couple of months anyway.
						//
						// -- martin, nov 2026
						position: "relative",
						left: px(0 - attrs.shiftLeft / 2),
					},
				},
				attrs.type === "enroll"
					? [
							m(
								".h6.flex.justify-center.items-center.center.mb-16",
								{ style: { color: theme.on_surface_variant } },
								lang.getTranslationText("driveRequiresAcknowledgement1_msg"),
							),
							m(
								".p.flex.justify-center.items-center.center",
								{ style: { color: theme.on_surface_variant } },
								lang.getTranslationText("driveRequiresAcknowledgement2_msg"),
							),
							m(
								".mt-24.flex.row.justify-center.wrap.gap-8",
								isDriveApp
									? m(SecondaryButton, {
											label: "switchAccount_action",
											onclick: () => m.route.set(LogoutUrl),
											width: "flex",
										})
									: null,
								m(PrimaryButton, {
									label: "startUsingDrive_action",
									onclick: () => {
										this.isSubmitted = true
										attrs.onCreateDrive()
									},
									width: "flex",
									disabled: this.isSubmitted,
								} satisfies PrimaryButtonAttrs),
							),
						]
					: [
							m(
								".h6.flex.justify-center.items-center.center.mb-16",
								{ style: { color: theme.on_surface_variant } },
								lang.getTranslationText("driveRequiresUpgrade1_msg"),
							),
							m(
								".p.flex.justify-center.items-center.center",
								{ style: { color: theme.on_surface_variant } },
								lang.getTranslationText("driveRequiresUpgrade2_msg"),
							),
							m(
								".mt-24.flex.row.justify-center.wrap.gap-8",
								isDriveApp
									? m(SecondaryButton, {
											label: "switchAccount_action",
											onclick: () => m.route.set(LogoutUrl),
											width: "flex",
										})
									: m(PrimaryButton, {
											label: "driveUpgradeForOpenBeta_action",
											onclick: () => {
												attrs.onUpgrade()
											},
											width: "flex",
										} satisfies PrimaryButtonAttrs),
							),
						],
			),
		)
	}
}
