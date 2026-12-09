import { DriveFacade } from "../../../common/api/worker/facades/lazy/DriveFacade"
import { assertNotNull, filterInt, findAllAndRemove } from "@tutao/utils"
import { BlobFacade } from "../../../common/api/worker/facades/lazy/BlobFacade"
import { CancelledError, ProgrammingError } from "@tutao/app-env"
import { handleUncaughtError } from "../../../common/misc/ErrorHandler"
import { FileController } from "../../../common/file/FileController"
import { DataFile, FileReference, WebFile } from "../../../../entities/tutanota/Utils"
import { isOfflineError, PreconditionFailedError } from "@tutao/rest-client/error"
import { DriveFile } from "@tutao/entities/drive"
import { TransferId } from "../../../../entities/drive/Utils"
import { ArchiveDataType } from "../../../../entities/sys/Utils"
import { FileTooLargeError } from "../../../common/api/common/error/FileTooLargeError"
import { UserError } from "../../../common/api/main/UserError"
import { NameTooLongError } from "../../../common/api/common/error/NameTooLongError"
import { drivePreconditionAsUserError } from "../../../common/misc/DriveUtils"
import { showUserError } from "../../../common/misc/ErrorHandlerImpl"

export type DriveTransferType = "upload" | "download"

export interface DriveTransferState {
	id: TransferId
	type: DriveTransferType
	filename: string
	state: "finished" | "failed" | "active" | "waiting"
	transferredBytes: number
	totalBytes: number
	timeRemainingSec: number | undefined
}

type QueuedTransfer =
	| {
			id: TransferId
			state: "waiting" | "active" | "finished" | "failed"
			file: DriveFile
			type: "download"
			transferredBytes: number
			startTime: Date | null
			lastChunkUpdateTime: Date | null
			filename: string
			intent: "download" | "open"
	  }
	| {
			id: TransferId
			state: "waiting" | "active" | "finished" | "failed"
			file: WebFile | FileReference | DataFile
			type: "upload"
			transferredBytes: number
			startTime: Date | null
			lastChunkUpdateTime: Date | null
			filename: string
			targetFolderId: IdTuple
	  }

export interface DriveTransfers {
	/** All the transfers: current batch and the ones from finished batches */
	allTransfers: readonly DriveTransferState[]
	/**
	 * Transfers from the current batch. Newly queued transfers are going here. Some of them can be finished.
	 * Current transfer batch is emptied once all the transfers in it finish or fail.
	 */
	currentTransfers: readonly DriveTransferState[]
	timeRemainingSec: number | null
}

type FileId = TransferId

export class DriveTransferController {
	private queue: QueuedTransfer[] = []
	private finishedTransfers: QueuedTransfer[] = []
	private allTransfersDoneListener: (() => unknown) | null = null
	private completionListeners: Map<WebFile | FileReference | DataFile, () => unknown> = new Map()
	private lastRemainingTime: number = 0

	get state(): DriveTransfers {
		const currentTransfers = this.queue.map(queuedTransferToState)
		const finishedTransfers = this.finishedTransfers.map(queuedTransferToState)
		const allTransfers = [...finishedTransfers, ...currentTransfers]
		const timeRemaining = this.remainingTime()

		return { allTransfers, currentTransfers, timeRemainingSec: timeRemaining }
	}

	private remainingTime(): number | null {
		if (this.queue.length === 0) {
			return null
		}

		let numberOfActiveTransfers: number = 0
		let totalTransferSpeed: number = 0
		for (const queuedTransfer of this.queue) {
			if (queuedTransfer.state === "active") {
				numberOfActiveTransfers++
				const avgSpeed = averageTransferSpeed(queuedTransfer)
				if (avgSpeed) {
					totalTransferSpeed += avgSpeed
				}
			}
		}
		// If nothing is actively transferred, we still want to show a sensible estimate.
		if (numberOfActiveTransfers === 0) {
			return this.lastRemainingTime
		}
		const speed = totalTransferSpeed / numberOfActiveTransfers
		const currentBatchTotalSize = this.queue.reduce((acc, curr) => BigInt(transferSize(curr)) + acc, 0n)
		const currentBatchTransferredSize = this.queue.reduce((acc, curr) => BigInt(curr.transferredBytes) + acc, 0n)
		if (speed !== 0) {
			this.lastRemainingTime = Number((currentBatchTotalSize - currentBatchTransferredSize) / BigInt(Math.round(speed)))
			return this.lastRemainingTime
		} else {
			return this.lastRemainingTime
		}
	}

	constructor(
		private readonly driveFacade: DriveFacade,
		private readonly blobFacade: BlobFacade,
		private readonly updateUi: () => unknown,
		private readonly fileController: FileController,
	) {}

	setAllTransfersDoneListener(listener: () => unknown) {
		this.allTransfersDoneListener = listener
	}

	setCompletionListenerFor(file: WebFile | FileReference | DataFile, listener: () => unknown) {
		if (this.completionListeners.has(file)) {
			throw new ProgrammingError("completion listener for this file already exists")
		} else {
			this.completionListeners.set(file, listener)
		}
	}

	async upload(file: WebFile | FileReference | DataFile, filename: string, targetFolderId: IdTuple): Promise<void> {
		const transferId = await this.blobFacade.generateTransferId()
		this.queue.push({
			id: transferId,
			state: "waiting",
			file,
			filename,
			type: "upload",
			transferredBytes: 0,
			startTime: null,
			lastChunkUpdateTime: null,
			targetFolderId,
		})
		this.drainQueue("upload")
	}

	private async reset(failedTransfer: QueuedTransfer) {
		findAllAndRemove(this.finishedTransfers, (transfer) => transfer.id === failedTransfer.id)

		// reset volatile properties
		failedTransfer.transferredBytes = 0
		failedTransfer.startTime = null
		failedTransfer.lastChunkUpdateTime = null

		// reset state and get the queue moving again
		failedTransfer.state = "waiting"
		this.queue.push(failedTransfer)
		this.drainQueue(failedTransfer.type)
	}

	private drainQueue(transferType: "upload" | "download") {
		if (this.queue.some((item) => item.type === transferType && item.state === "active")) {
			// if there's already an active operation we don't do anything
			return
		}
		const waitingItem = this.queue.find((item) => item.type === transferType && item.state === "waiting")
		if (waitingItem == null) {
			// if there isn't a waiting item we don't do anything
			return
		}
		this.doQueueOperation(waitingItem)
	}

	private async doQueueOperation(transfer: QueuedTransfer) {
		if (transfer.type === "upload") {
			const { id, file, filename, targetFolderId } = transfer
			this.startUpload(transfer)
			try {
				await this.driveFacade.uploadFile(file, id, filename, targetFolderId)
				this.finishUpload(id)
			} catch (e) {
				if (e instanceof CancelledError) {
					this.removeTransfer(transfer.id)
				} else {
					this.transferFailed(id)
					if (e instanceof FileTooLargeError) {
						showUserError(new UserError("nativeFileUploadTooLarge_msg"))
					} else if (e instanceof NameTooLongError) {
						showUserError(new UserError("nameTooLong_msg"))
					} else if (e instanceof PreconditionFailedError) {
						showUserError(drivePreconditionAsUserError(e))
					} else if (!isOfflineError(e)) {
						handleUncaughtError(e)
					}
				}
			} finally {
				this.drainQueue("upload")
			}
		} else {
			const { id, file, intent } = transfer
			this.startDownload(transfer.id)
			try {
				if (intent === "open") {
					await (
						await this.fileController.open(file, ArchiveDataType.DriveFile, transfer.id)
					).promise
				} else {
					await (
						await this.fileController.download(file, ArchiveDataType.DriveFile, transfer.id)
					).promise
				}
				this.finishDownload(transfer.id)
			} catch (e) {
				if (e instanceof CancelledError) {
					this.removeTransfer(transfer.id)
				} else {
					this.transferFailed(id)
					if (!isOfflineError(e)) {
						handleUncaughtError(e)
					}
				}
			} finally {
				this.drainQueue("download")
			}
		}
	}

	private startUpload(transfer: QueuedTransfer) {
		transfer.state = "active"
		transfer.startTime = new Date()
		this.updateUi()
	}

	async onChunkUploaded(transferId: FileId, uploadedBytesSoFar: number): Promise<void> {
		const stateForThisFile = this.transferForId(transferId)
		if (stateForThisFile) {
			stateForThisFile.transferredBytes = uploadedBytesSoFar
			stateForThisFile.lastChunkUpdateTime = new Date()
			this.updateUi()
		} else {
			console.debug(`${transferId} is not part of the state. This can be due to an upload being canceled`)
		}
	}

	private transferForId(fileId: TransferId) {
		return this.queue.find((item) => item.id === fileId) || this.finishedTransfers.find((item) => item.id === fileId)
	}

	async cancelTransfer(transferId: TransferId): Promise<void> {
		const state = this.transferForId(transferId)
		if (state?.state === "active") {
			if (state.type === "upload") {
				await this.blobFacade.abortUpload(transferId)
			} else if (state.type === "download") {
				await this.blobFacade.abortDownload(transferId)
			}
		} else if (state?.state === "waiting") {
			this.removeTransfer(transferId)
		}
	}

	retryTransfer(transferId: TransferId) {
		const state = this.transferForId(transferId)
		if (state) {
			if (state.state === "failed") {
				this.reset(state)
			} else {
				throw new ProgrammingError("wanted to retry non-failed transfer")
			}
		}
	}

	retryFailedTransfers() {
		const failedTransfers = this.finishedTransfers.filter((transfer) => transfer.state === "failed")
		for (const failed of failedTransfers) {
			this.retryTransfer(failed.id)
		}
	}

	async flush() {
		const activeTransfers = this.queue.filter((transfer) => transfer.state === "active" || transfer.state === "waiting")
		this.queue.splice(0, this.queue.length, ...activeTransfers)
		this.finishedTransfers.splice(0)
		this.completionListeners.clear()
	}

	private finishUpload(fileId: FileId) {
		this.finalizeTransfer(fileId, "finished")
	}

	private transferFailed(fileId: FileId) {
		this.finalizeTransfer(fileId, "failed")
	}

	async download(file: DriveFile, intent: "download" | "open") {
		const transferId = await this.blobFacade.generateTransferId()
		this.queue.push({
			id: transferId,
			state: "waiting",
			file: file,
			type: "download",
			transferredBytes: 0,
			startTime: null,
			lastChunkUpdateTime: null,
			filename: file.name,
			intent: intent,
		})
		this.drainQueue("download")
	}

	private startDownload(fileId: TransferId) {
		const stateForThisFile = this.transferForId(fileId)
		if (stateForThisFile) {
			stateForThisFile.state = "active"
			stateForThisFile.startTime = new Date()
			this.updateUi()
		}
	}

	async onChunkDownloaded(transferId: TransferId, completedBytes: number): Promise<void> {
		const fileState = this.transferForId(transferId)
		if (fileState != null) {
			fileState.transferredBytes = completedBytes
			fileState.lastChunkUpdateTime = new Date()
			this.updateUi()
		}
	}

	private finishDownload(transferId: TransferId) {
		this.finalizeTransfer(transferId, "finished")
	}

	private removeTransfer(fileId: TransferId) {
		const index = this.queue.findIndex((item) => item.id === fileId)
		if (index !== -1) {
			this.queue.splice(index, 1)
		}
		this.checkAllTransfersDone()
		this.updateUi()
	}

	private finalizeTransfer(transferId: TransferId, newState: "finished" | "failed") {
		const transfer = this.transferForId(transferId)
		if (transfer) {
			transfer.state = newState

			if (transfer.state === "finished" && transfer.type === "upload" && this.completionListeners.has(transfer.file)) {
				this.completionListeners.get(transfer.file)?.()
				this.completionListeners.delete(transfer.file) // do not remove on failed, it might be retried later
			}
			// once all transfers are done move them to the finished, which are not used for progress
			const allTransfersDone = this.checkAllTransfersDone()
			if (allTransfersDone) {
				this.finishedTransfers.push(...this.queue.splice(0))
			}
			this.updateUi()
		}
	}

	private checkAllTransfersDone(): boolean {
		const done = this.queue.every((transfer) => transfer.state === "finished" || transfer.state === "failed")
		if (done) {
			this.allTransfersDoneListener?.()
		}

		return done
	}
}

function transferSize(transfer: QueuedTransfer): number {
	const chunkSizeBytes = 1024 * 1024 * 10
	if (transfer.file._type === "WebFile") {
		const numberOfChunks = Math.ceil(transfer.file.file.size / chunkSizeBytes)
		// includes overhead after encryption
		return transfer.file.file.size + 65 * numberOfChunks
	} else if (transfer.file._type === "FileReference" || transfer.file._type === "DataFile") {
		const numberOfChunks = Math.ceil(transfer.file.size / chunkSizeBytes)
		//includes overhead after encryption
		return transfer.file.size + 65 * numberOfChunks
	} else {
		let file: DriveFile = transfer.file // assert that this is a DriveFile
		return filterInt(file.size)
	}
}

function queuedTransferToState(transfer: QueuedTransfer): DriveTransferState {
	return {
		id: transfer.id,
		state: transfer.state,
		type: transfer.type,
		filename: transfer.filename,
		totalBytes: transferSize(transfer),
		transferredBytes: transfer.transferredBytes,
		timeRemainingSec: calculateRemainingTimeSec(transfer),
	}
}

function averageTransferSpeed(queuedTransfer: QueuedTransfer): number | undefined {
	if (queuedTransfer.lastChunkUpdateTime == null) {
		return undefined
	} else {
		return (
			queuedTransfer.transferredBytes /
			((assertNotNull(queuedTransfer.lastChunkUpdateTime).getTime() - assertNotNull(queuedTransfer.startTime).getTime()) / 1000)
		)
	}
}

function calculateRemainingTimeSec(queuedTransfer: QueuedTransfer): number | undefined {
	const speed = averageTransferSpeed(queuedTransfer)

	return speed ? (transferSize(queuedTransfer) - queuedTransfer.transferredBytes) / speed : undefined
}
