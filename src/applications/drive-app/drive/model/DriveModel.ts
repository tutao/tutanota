import Stream from "mithril/stream"
import stream from "mithril/stream"
import {
	deduplicateItemNames,
	DiskFolder,
	DriveOperationType,
	FileFolderItem,
	FolderItem,
	folderItemEntity,
	FolderItemId,
	folderItemToId,
	itemsIntoIds,
	loadFolderContents,
	moveItems,
	OperationUpdate,
	pickNewFileName,
	RunningOperation,
	walkTree,
} from "../view/DriveUtils"
import { DriveTransferController, DriveTransfers, DriveTransferState } from "../view/DriveTransferController"
import { DownloadProgressInfo, TransferId, UploadProgressInfo } from "../../../../entities/drive/Utils"
import { OperationStatus, EnvProviderSingleton } from "@tutao/app-env"
import { DriveFacade } from "../../../common/api/worker/facades/lazy/DriveFacade"
import { MoveCycleError } from "../../../common/api/common/error/MoveCycleError"
import { UserError } from "../../../common/api/main/UserError"
import { MoveToTrashError } from "../../../common/api/common/error/MoveToTrashError"
import { MoveDestinationIsSourceError } from "../../../common/api/common/error/MoveDestinationIsSourceError"
import { assertNotNull, filterInt, first, isNotEmpty, lazyMemoized, noOp, ofClass, partition } from "@tutao/utils"
import { EntityClient, loadMultipleFromLists } from "../../../../platform-kit/network/EntityClient"
import { DriveFile, DriveFileTypeRef, DriveFolder, DriveFolderTypeRef, DriveGroupRoot, DriveGroupRootTypeRef } from "@tutao/entities/drive"
import { handleRestError, NotFoundError, PreconditionFailedError } from "@tutao/rest-client/error"
import { EventController } from "../../../common/api/main/EventController"
import { TransferProgressDispatcher } from "../../../common/api/main/TransferProgressDispatcher"
import { DataFile, FileReference, WebFile } from "../../../../entities/tutanota/Utils"
import { isWebFile } from "../../../../ui/utils/FileUtils"
import { WindowFacade } from "../../../common/misc/WindowFacade"
import { isDriveFile } from "../../../common/api/common/drive/DriveUtils"
import { DuplicateFilesDialogDecision } from "../view/DriveDuplicateFileDialog"
import { EntityUpdateData, isUpdateForTypeRef, ListenerPriority } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { idToElementId, OperationType } from "@tutao/meta"
import { ClientDetector, ClientDetectorSingleton } from "../../../../platform-kit/app-env/boot/ClientDetector"
import { LoginController } from "../../../common/api/main/LoginController"
import { drivePreconditionAsUserError } from "../../../common/misc/DriveUtils"

export const enum ClipboardAction {
	Cut,
	Copy,
}

export interface DriveClipboard {
	items: readonly FolderItemId[]
	action: ClipboardAction
}

function wrapInNicerErrorIfPossible(e: PreconditionFailedError): PreconditionFailedError | UserError {
	return e instanceof PreconditionFailedError ? drivePreconditionAsUserError(e) : e
}

export class DriveModel {
	#operationUpdates: Stream<OperationUpdate | null> = stream(null)
	/** Un-buffered (only stores `null`) stream of operation updates. */
	get operationUpdates(): Stream<OperationUpdate | null> {
		return this.#operationUpdates
	}
	private readonly runningOperations: Map<Id, RunningOperation> = new Map()
	private _clipboard: DriveClipboard | null = null
	get clipboard(): DriveClipboard | null {
		return this._clipboard
	}
	private readonly uploadListener = (info: UploadProgressInfo) => {
		this.transferController.onChunkUploaded(info.transferId, info.uploadedBytes)
	}
	private readonly downloadListener = (info: DownloadProgressInfo) => {
		this.transferController.onChunkDownloaded(info.transferId, info.downloadedBytes)
	}
	private deleteWindowCloseListener: (() => unknown) | null = null

	/** DriveGroupRoot if drive is initialized for the current user */
	private driveGroupRoot: DriveGroupRoot | null = null

	constructor(
		private readonly transferController: DriveTransferController,
		private readonly driveFacade: DriveFacade,
		private readonly entityClient: EntityClient,
		private readonly eventController: EventController,
		private readonly transferProgressDispatcher: TransferProgressDispatcher,
		private readonly windowFacade: WindowFacade,
		private readonly logins: LoginController,
		private readonly showWindowCloseConfirmation: () => Promise<boolean>,
	) {
		this.setAllTransfersDoneListener()
	}
	private ensureWindowCloseListener() {
		if (this.deleteWindowCloseListener == null) {
			this.deleteWindowCloseListener = this.windowFacade.addWindowCloseListener(async () => {
				if (EnvProviderSingleton.envProvider.isDesktop()) {
					const cancelAndClose: boolean = await this.showWindowCloseConfirmation()

					if (cancelAndClose) {
						this.deleteWindowCloseListener?.()
						this.windowFacade.closeWindow()
					}
				}
			})
		}
	}

	readonly init = lazyMemoized(async () => {
		this.eventController.addOperationStatusUpdateListener(async (update) => {
			const op = this.runningOperations.get(update.operationId)
			if (op != null) {
				let error: Error | null
				if (update.status === OperationStatus.FAILURE) {
					error = handleRestError(filterInt(assertNotNull(update.statusCode)), undefined, undefined, update.reason)
				} else {
					error = null
				}

				this.sendOperationUpdate({
					type: op.type,
					count: op.count,
					status: update.status as OperationStatus,
					error,
				})
				if (update.status === OperationStatus.SUCCESS || update.status === OperationStatus.FAILURE) {
					this.runningOperations.delete(update.operationId)
				}
			}
		})

		this.eventController.addEntityUpdatesListener({
			id: "driveModel",
			priority: ListenerPriority.NORMAL,
			onEntityUpdatesReceived: async (updates) => await this.onEntityUpdatesReceived(updates),
		})

		this.transferProgressDispatcher.addUploadListener(this.uploadListener)
		this.transferProgressDispatcher.addDownloadListener(this.downloadListener)

		// load GroupRoot on init because it will be queried synchronously later
		await this.loadDriveGroupRoot()
	})

	private async loadDriveGroupRoot() {
		const fileGroupMembership = first(this.logins.getUserController().getFileGroupMemberships())
		if (fileGroupMembership != null) {
			this.driveGroupRoot = await this.entityClient
				.load(DriveGroupRootTypeRef, idToElementId(fileGroupMembership.group))
				// if there's a group root but no drive it has not been initialized yet
				.catch(ofClass(NotFoundError, () => null))
		}
	}

	private async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>) {
		for (const update of updates) {
			if (isUpdateForTypeRef(DriveGroupRootTypeRef, update) && update.operation === OperationType.CREATE) {
				this.driveGroupRoot = await this.entityClient.load(DriveGroupRootTypeRef, idToElementId(update.instanceId))
			}
		}
	}

	/** Whether actions requiring initialized drive can be used. */
	areDriveActionsAvailable(): boolean {
		return (
			(EnvProviderSingleton.envProvider.isBrowser() ||
				EnvProviderSingleton.envProvider.isDesktop() ||
				ClientDetectorSingleton.clientDetector.isDriveApp()) &&
			this.driveGroupRoot != null
		)
	}

	cut(items: readonly FolderItem[]) {
		this._clipboard = {
			items: items.map(folderItemToId),
			action: ClipboardAction.Cut,
		}
	}

	copy(items: readonly FolderItem[]) {
		this._clipboard = {
			items: items.map(folderItemToId),
			action: ClipboardAction.Copy,
		}
	}
	async paste(currentFolder: DriveFolder): Promise<void> {
		if (this.clipboard?.action === ClipboardAction.Cut) {
			const clipboardItems = this.clipboard.items
			await this.moveItems(clipboardItems, currentFolder._id)
			this.clearClipboard()
		} else if (this.clipboard?.action === ClipboardAction.Copy) {
			const clipboardItems = this.clipboard.items
			await this.copyItems(clipboardItems, currentFolder)
		}
	}
	private async copyItems(items: readonly FolderItemId[], destination: DriveFolder) {
		const [fileItems, folderItems] = partition(items, (item) => item.type === "file")
		const files = await loadMultipleFromLists(
			DriveFileTypeRef,
			this.entityClient,
			fileItems.map((item) => item.id),
		)
		const folders = await loadMultipleFromLists(
			DriveFolderTypeRef,
			this.entityClient,
			folderItems.map((item) => item.id),
		)
		const renamedFiles = await deduplicateItemNames(await loadFolderContents(this.driveFacade, destination._id), files, folders)

		try {
			const operationId = await this.driveFacade.copyItems(files, folders, destination, renamedFiles)
			this.runningOperations.set(operationId, { type: DriveOperationType.Copy, count: items.length })
		} catch (e) {
			if (e instanceof MoveToTrashError) {
				throw new UserError("cannotCopyToTrash_msg")
			} else throw wrapInNicerErrorIfPossible(e)
		}
	}

	/**
	 *
	 * @return true if anything is getting uploaded, false otherwise
	 */
	async uploadFiles(
		files: readonly (WebFile | FileReference | DataFile)[],
		targetFolderId: IdTuple,
		showDuplicateFilesChoiceDialog: (fileName: string, fileCount: number) => Promise<DuplicateFilesDialogDecision>,
		folders?: readonly DiskFolder<WebFile | FileReference>[],
	): Promise<void> {
		let choice: DuplicateFilesDialogDecision["choice"] | null = "keepBoth"
		let applyToAll: boolean = false

		const folderItems = await this.driveFacade.getFolderContents(targetFolderId)
		const fileNames = folderItems.files.map((i) => i.name)
		const folderNames = folderItems.folders.map((i) => i.name)
		const takenFileNames: Set<string> = new Set([...fileNames, ...folderNames])

		for (const file of files) {
			let fileName = isWebFile(file) ? file.file.name : file.name
			if (takenFileNames.has(fileName)) {
				if (!applyToAll) {
					const result = await showDuplicateFilesChoiceDialog(fileName, files.length)
					applyToAll = result.applyToAll
					choice = result.choice
				}

				if (choice === "cancel") {
					break
				} else if (choice === "skip") {
					continue
				} else if (choice === "keepBoth") {
					fileName = pickNewFileName(fileName, takenFileNames)
				} else if (choice === "replace") {
					const itemToReplace = assertNotNull(
						folderItems.files.find((item) => item.name === fileName) ?? folderItems.folders.find((item) => item.name === fileName) ?? null,
					)
					this.transferController.setCompletionListenerFor(file, async () => {
						try {
							const { fileIds, folderIds } = itemsIntoIds([{ id: itemToReplace._id, type: isDriveFile(itemToReplace) ? "file" : "folder" }])
							this.driveFacade.moveToTrash(fileIds, folderIds)
						} catch (e) {
							console.log(`Couldn't automatically delete file ${JSON.stringify(itemToReplace._id)}`, e)
						}
					})
				}
			}

			takenFileNames.add(fileName)

			this.ensureWindowCloseListener()
			await this.transferController.upload(file, fileName, targetFolderId)
		}

		for (const folder of folders ?? []) {
			folder.name = pickNewFileName(folder.name, takenFileNames)
			await walkTree({ folder, parent: targetFolderId }, async ({ folder: currentFolder, parent }) => {
				const createdFolder = await this.driveFacade.createFolder(currentFolder.name, parent)
				for (const childFile of currentFolder.files) {
					const fileName = isWebFile(childFile) ? childFile.file.name : childFile.name
					this.ensureWindowCloseListener()
					await this.transferController.upload(childFile, fileName, createdFolder._id)
				}
				return currentFolder.folders.map((f) => ({ folder: f, parent: createdFolder._id }))
			})
		}
	}

	clearClipboard() {
		this._clipboard = null
	}

	transfers(): DriveTransfers {
		return this.transferController.state
	}

	cancelTransfer(transferId: TransferId) {
		this.transferController.cancelTransfer(transferId)
	}

	retryTransfer(transferId: TransferId) {
		this.transferController.retryTransfer(transferId)
	}

	retryFailedTransfers() {
		this.transferController.retryFailedTransfers()
	}

	flushTransfers() {
		this.transferController.flush()
	}

	async moveToTrash(items: readonly FolderItemId[]): Promise<void> {
		const { fileIds, folderIds } = itemsIntoIds(items)
		try {
			await this.driveFacade.moveToTrash(fileIds, folderIds)
			this.sendOperationUpdate({
				type: DriveOperationType.Trash,
				count: items.length,
				status: OperationStatus.SUCCESS,
				error: null,
			})
		} catch (e) {
			this.sendOperationUpdate({
				type: DriveOperationType.Trash,
				count: items.length,
				status: OperationStatus.FAILURE,
				error: wrapInNicerErrorIfPossible(e),
			})
		}
	}
	async deleteFromTrash(items: readonly FolderItem[]) {
		const operationId = await this.driveFacade.deleteFromTrash(items.map(folderItemEntity))
		this.runningOperations.set(operationId, { type: DriveOperationType.Delete, count: items.length })
	}
	async restoreFromTrash(items: readonly FolderItem[]) {
		const { fileIds, folderIds } = itemsIntoIds(items.map(folderItemToId))
		try {
			await this.driveFacade.restoreFromTrash(fileIds, folderIds)
			this.sendOperationUpdate({
				type: DriveOperationType.Restore,
				count: items.length,
				status: OperationStatus.SUCCESS,
				error: null,
			})
		} catch (e) {
			this.sendOperationUpdate({
				type: DriveOperationType.Restore,
				count: items.length,
				status: OperationStatus.FAILURE,
				error: wrapInNicerErrorIfPossible(e),
			})
		}
	}
	async moveItems(items: readonly FolderItemId[], destinationId: IdTuple): Promise<void> {
		try {
			await moveItems(this.entityClient, this.driveFacade, items, destinationId)
			this.sendOperationUpdate({
				type: DriveOperationType.Move,
				count: items.length,
				status: OperationStatus.SUCCESS,
				error: null,
			})
		} catch (e) {
			if (e instanceof MoveCycleError) {
				throw new UserError("cannotMoveFolderIntoItself_msg")
			} else if (e instanceof MoveToTrashError) {
				throw new UserError("cannotMoveToTrash_msg")
			} else if (e instanceof MoveDestinationIsSourceError) {
				noOp()
			} else {
				this.sendOperationUpdate({
					type: DriveOperationType.Move,
					count: items.length,
					status: OperationStatus.FAILURE,
					error: wrapInNicerErrorIfPossible(e),
				})
			}
		}
	}
	async cancelAllTransfers(confirmationDialog: (activeTransfers: DriveTransferState[]) => Promise<boolean>) {
		const { currentTransfers } = this.transfers()
		const activeTransfers = currentTransfers.filter((transfer) => transfer.state === "active" || transfer.state === "waiting")
		if (isNotEmpty(activeTransfers)) {
			const ok = activeTransfers.length === 1 ? true : await confirmationDialog(activeTransfers)
			if (ok) {
				for (const { id } of currentTransfers) {
					this.cancelTransfer(id)
				}
				this.flushTransfers()
			}
		} else {
			this.flushTransfers()
		}
	}
	isDownloadPermitted(items: readonly FolderItem[]): items is FileFolderItem[] {
		return !items.some((item) => item.type === "folder")
	}
	async downloadFile(file: DriveFile): Promise<void> {
		this.ensureWindowCloseListener()
		this.transferController.download(file, "download")
	}
	async openFile(file: DriveFile): Promise<void> {
		this.ensureWindowCloseListener()
		this.transferController.download(file, "open")
	}
	rename(item: FolderItem, newName: string) {
		this.driveFacade.rename(folderItemEntity(item), newName)
	}
	setAllTransfersDoneListener() {
		this.transferController.setAllTransfersDoneListener(() => {
			if (this.deleteWindowCloseListener != null) {
				this.deleteWindowCloseListener()
				this.deleteWindowCloseListener = null
			}
		})
	}

	private sendOperationUpdate(update: OperationUpdate) {
		this.#operationUpdates(update)
		this.#operationUpdates(null)
	}
}
