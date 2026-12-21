import { KeyLoaderFacade } from "../../../../../../platform-kit/base/base-crypto/KeyLoaderFacade"
import { EntityClient, loadMultipleFromLists } from "../../../../../../platform-kit/network/EntityClient"
import { IServiceExecutor } from "../../../../../../platform-kit/network/ServiceRequest"
import { ProgrammingError } from "@tutao/app-env"
import { BlobFacade } from "./BlobFacade"
import { UserFacade } from "../../../../../../platform-kit/base/facades/UserFacade"
import { AeadCipherVersion, CryptoWrapper, SymmetricCipherUtils, VersionedKey } from "@tutao/crypto"
import { assertNotNull, first, groupBy, isEmpty, isNotNull, Nullable, partition, promiseMap, Require, stringToUtf8Uint8Array } from "@tutao/utils"
import { getElementId, getListId, idToElementId, isSameId, listIdPart } from "@tutao/meta"
import { BlobReferenceTokenWrapper } from "@tutao/entities/sys"
import { ArchiveDataType, GroupType } from "../../../../../../entities/sys/Utils"
import { CryptoFacade } from "../../../../../../platform-kit/base/base-crypto/CryptoFacade"
import { ConnectionError, NotFoundError } from "@tutao/rest-client/error"
import { MoveCycleError } from "../../../common/error/MoveCycleError"
import { MoveToTrashError } from "../../../common/error/MoveToTrashError"
import { MoveDestinationIsSourceError } from "../../../common/error/MoveDestinationIsSourceError"
import { isWebFile } from "../../../../../../ui/utils/FileUtils"
import { DataFile, FileReference, isDataFile, isFileReference, WebFile } from "../../../../../../entities/tutanota/Utils"
import {
	createDriveCopyServicePostIn,
	createDriveFileNameTransferAggregatedType,
	createDriveFileTransferAggregatedType,
	createDriveFolderNameTransferAggregatedType,
	createDriveFolderServiceDeleteIn,
	createDriveFolderServicePostIn,
	createDriveFolderServicePutIn,
	createDriveFolderTransferAggregatedType,
	createDriveItemDeleteIn,
	createDriveItemPostIn,
	createDriveItemPutIn,
	createDrivePostIn,
	createDriveRenameData,
	createDriveUploadedFile,
	DriveCopyService_POST,
	DriveFile,
	DriveFileNameTransferAggregatedType,
	DriveFileRef,
	DriveFileRefTypeRef,
	DriveFileTypeRef,
	DriveFolder,
	DriveFolderNameTransferAggregatedType,
	DriveFolderService_DELETE,
	DriveFolderService_POST,
	DriveFolderService_PUT,
	DriveFolderTypeRef,
	DriveGroupRoot,
	DriveGroupRootTypeRef,
	DriveItemService_DELETE,
	DriveItemService_POST,
	DriveItemService_PUT,
	DriveRenameData,
	DriveService_POST,
} from "@tutao/entities/drive"
import { TransferId } from "../../../../../../entities/drive/Utils"
import { getCleanedMimeType } from "../../utils/DataFile"
import { ExposedCacheStorage } from "../../../../../../app-kit/local-store/CacheStorage"
import { DEFAULT_EXTRA_SERVICE_PARAMS } from "../../../../../../platform-kit/instance-pipeline/RestClientOptions"
import { isDriveFile, isDriveFolder } from "../../../common/drive/DriveUtils"
import { NameTooLongError } from "../../../common/error/NameTooLongError"

export interface BreadcrumbEntry {
	folderName: string
	folder: IdTuple
}

export type DriveCryptoInfo = {
	fileGroupId: string
	fileGroupKey: VersionedKey
}

export interface FolderContents {
	files: DriveFile[]
	folders: DriveFolder[]
}

export interface DriveRootFolders {
	root: IdTuple
	trash: IdTuple
}

export const enum DriveFolderType {
	Regular = "0",
	Root = "1",
	Trash = "2",
}

/**
 * Exposes operations on the Drive.
 */
export class DriveFacade {
	constructor(
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly blobFacade: BlobFacade,
		private readonly userFacade: UserFacade,
		private readonly entityClient: EntityClient,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly cryptoFacade: CryptoFacade,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly cacheStorage: ExposedCacheStorage,
		private readonly symmetricCipherUtils: SymmetricCipherUtils,
	) {}

	/**
	 * @throws NameTooLongError
	 */
	public async rename(item: DriveFile | DriveFolder, newName: string) {
		ensureValidNameLength(newName)

		let fileWithNewName: Nullable<DriveFileNameTransferAggregatedType> = null
		if (isDriveFile(item)) {
			fileWithNewName = createDriveFileNameTransferAggregatedType({
				_ownerEncSessionKey: item._ownerEncSessionKey,
				_ownerKeyVersion: item._ownerKeyVersion,
				_kdfNonce: item._kdfNonce,
				name: newName,
			})
		}

		let folderWithNewName: Nullable<DriveFolderNameTransferAggregatedType> = null
		if (isDriveFolder(item)) {
			folderWithNewName = createDriveFolderNameTransferAggregatedType({
				_ownerEncSessionKey: item._ownerEncSessionKey,
				_ownerKeyVersion: item._ownerKeyVersion,
				_kdfNonce: item._kdfNonce,
				name: newName,
			})
		}

		const data = createDriveItemPutIn({
			file: isDriveFile(item) ? item._id : null,
			folder: isDriveFolder(item) ? item._id : null,
			fileWithNewName,
			folderWithNewName,

			// no longer used

			newName: null,
		})

		await this.serviceExecutor.execute(DriveItemService_PUT, data, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPut(
				this.userFacade.getGroupId(GroupType.File),
				item,
				AeadCipherVersion.WithSessionKey,
			)),
		})
	}

	public async moveToTrash(fileIds: readonly IdTuple[], folderIds: readonly IdTuple[]) {
		for (const { left: filesChunk, right: foldersChunk } of splitListElementsIntoChunksByList(50, listIdPart, fileIds, folderIds)) {
			const deleteData = createDriveFolderServiceDeleteIn({
				files: filesChunk,
				folders: foldersChunk,
				restore: false,
			})
			await this.serviceExecutor.execute(DriveFolderService_DELETE, deleteData, null)
		}
	}

	public async restoreFromTrash(fileIds: readonly IdTuple[], folderIds: readonly IdTuple[]) {
		for (const { left: fileChunk, right: foldersChunk } of splitListElementsIntoChunksByList(50, listIdPart, fileIds, folderIds)) {
			const deleteData = createDriveFolderServiceDeleteIn({
				files: fileChunk,
				folders: foldersChunk,
				restore: true,
			})
			await this.serviceExecutor.execute(DriveFolderService_DELETE, deleteData, null)
		}
	}

	public async deleteFromTrash(items: readonly (DriveFile | DriveFolder)[]): Promise<Id> {
		const [files, folders] = partition(items, isDriveFile)

		const deleteData = createDriveItemDeleteIn({
			files: files.map((f) => f._id),
			folders: folders.map((f) => f._id),
		})
		const result = await this.serviceExecutor.execute(DriveItemService_DELETE, deleteData, null)
		return result.operationId
	}

	/**
	 * @throws ConnectionError
	 * @return DriveRootFolders or null if DriveGroupRoot does not exist (i.e. Drive is not set up for this user)
	 */
	public async loadRootFolders(cacheMode: "cached" | "withNetwork"): Promise<DriveRootFolders | null> {
		const fileGroupId = this.userFacade.getGroupId(GroupType.File)

		let driveGroupRoot: DriveGroupRoot
		if (cacheMode === "withNetwork") {
			try {
				driveGroupRoot = await this.entityClient.load(DriveGroupRootTypeRef, idToElementId(fileGroupId))
			} catch (e) {
				if (e instanceof NotFoundError) {
					return null
				} else {
					throw e
				}
			}
		} else {
			const maybeDriveGroupRoot = await this.cacheStorage.get(DriveGroupRootTypeRef, null, fileGroupId)
			if (maybeDriveGroupRoot) {
				driveGroupRoot = maybeDriveGroupRoot
			} else {
				throw new ConnectionError("cannot load DriveGroupRoot from cache")
			}
		}

		return { root: driveGroupRoot.root, trash: driveGroupRoot.trash }
	}

	public async getFolderContents(folderId: IdTuple): Promise<FolderContents> {
		const folder = await this.entityClient.load(DriveFolderTypeRef, folderId)
		const refs = await this.entityClient.loadAll(DriveFileRefTypeRef, folder.files)
		const isFileRef = (ref: DriveFileRef): ref is Require<"file", DriveFileRef> => isNotNull(ref.file)
		const [fileRefs, folderRefs] = partition(refs, isFileRef)
		const files = await loadMultipleFromLists(
			DriveFileTypeRef,
			this.entityClient,
			fileRefs.map((ref) => assertNotNull(ref.file)),
		)
		const folders = await loadMultipleFromLists(
			DriveFolderTypeRef,
			this.entityClient,
			folderRefs.map((ref) => assertNotNull(ref.folder)),
		)
		return { files, folders }
	}

	/**
	 * @param file
	 * @param fileId
	 * @param fileName
	 * @param to this is the folder where the file will be uploaded
	 * @throws NameTooLongError
	 */
	public async uploadFile(file: WebFile | FileReference | DataFile, fileId: TransferId, fileName: string, to: IdTuple): Promise<DriveFile | null> {
		const { fileGroupId, fileGroupKey } = await this.getCryptoInfo()

		ensureValidNameLength(fileName)

		const sessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKey(fileGroupKey.object, sessionKey)

		const blobRefTokens: BlobReferenceTokenWrapper[] = []
		if (isWebFile(file)) {
			for await (const { referenceTokenWrapper } of this.blobFacade.streamEncryptAndUpload(
				ArchiveDataType.DriveFile,
				file.file,
				assertNotNull(fileGroupId),
				sessionKey,
				fileId,
			)) {
				blobRefTokens.push(referenceTokenWrapper)
			}
		} else if (isFileReference(file)) {
			const tokens = await this.blobFacade.encryptAndUploadNative(
				ArchiveDataType.DriveFile,
				file.location,
				assertNotNull(fileGroupId),
				sessionKey,
				fileId,
			)
			blobRefTokens.push(...tokens)
		} else if (isDataFile(file)) {
			const tokens = await this.blobFacade.encryptAndUpload(ArchiveDataType.DriveFile, file.data, assertNotNull(fileGroupId), sessionKey, fileId)
			blobRefTokens.push(...tokens)
		}

		if (blobRefTokens.length === 0) {
			console.debug("No blob reference tokens, looks like this upload has been cancelled.")
			return null
		}

		const transferFile = createDriveFileTransferAggregatedType({
			_ownerEncSessionKey: ownerEncSessionKey,
			_ownerKeyVersion: String(fileGroupKey.version),
			_kdfNonce: null,
			name: fileName,
			mimeType: getCleanedMimeType(isWebFile(file) ? file.file.type : file.mimeType),
		})
		const uploadedFile = createDriveUploadedFile({
			referenceTokens: blobRefTokens,
			file: transferFile,

			// no longer used

			ownerEncSessionKey: null,
			ownerKeyVersion: null,
			fileName: null,
			mimeType: null,
		})
		const data = createDriveItemPostIn({ uploadedFile: uploadedFile, parent: to })
		const response = await this.serviceExecutor.execute(DriveItemService_POST, data, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(
				this.userFacade.getGroupId(GroupType.File),
				AeadCipherVersion.WithSessionKey,
			)),
		})

		return await this.entityClient.load(DriveFileTypeRef, response.createdFile)
	}

	/**
	 * @param folderName the name of the folder, duh
	 * @param parentFolder not implemented yet, used for creating a folder inside a folder that is not the root drive
	 * @throws NameTooLongError
	 */
	public async createFolder(folderName: string, parentFolder: IdTuple): Promise<DriveFolder> {
		const { fileGroupKey } = await this.getCryptoInfo()

		ensureValidNameLength(folderName)

		const sessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKey(fileGroupKey.object, sessionKey)

		const folder = createDriveFolderTransferAggregatedType({
			_ownerEncSessionKey: ownerEncSessionKey,
			_ownerKeyVersion: String(fileGroupKey.version),
			_kdfNonce: null,
			name: folderName,
			parent: parentFolder,
		})
		const newFolder = createDriveFolderServicePostIn({
			folder,

			// no longer used

			ownerEncSessionKey: null,
			ownerKeyVersion: null,
			folderName: null,
			parent: null,
		})
		const response = await this.serviceExecutor.execute(DriveFolderService_POST, newFolder, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(
				this.userFacade.getGroupId(GroupType.File),
				AeadCipherVersion.WithSessionKey,
			)),
		})
		return this.entityClient.load(DriveFolderTypeRef, response.folder)
	}

	/**
	 * @throws MoveToTrashError
	 */
	public async copyItems(files: readonly DriveFile[], folders: readonly DriveFolder[], destination: DriveFolder, renamedFiles: Map<Id, string>): Promise<Id> {
		if (destination.type === DriveFolderType.Trash) {
			throw new MoveToTrashError("Cannot copy to trash")
		}
		const fileItems = await promiseMap(files, async (file) => {
			const sk = assertNotNull(await this.cryptoFacade.resolveSessionKey(file))

			const newName = renamedFiles.get(getElementId(file)) ?? file.name
			const encNewName = this.cryptoWrapper.encryptString(sk, newName)
			return createDriveRenameData({
				file: file._id,
				folder: null,
				encNewName,
			})
		})
		const folderItems = await promiseMap(folders, async (folder) => {
			const sk = assertNotNull(await this.cryptoFacade.resolveSessionKey(folder))
			const newName = renamedFiles.get(getElementId(folder)) ?? folder.name
			const encNewName = this.cryptoWrapper.encryptString(sk, newName)
			return createDriveRenameData({
				file: null,
				folder: folder._id,
				encNewName,
			})
		})
		const copyData = createDriveCopyServicePostIn({
			items: [...fileItems, ...folderItems],
			destination: destination._id,
		})
		const result = await this.serviceExecutor.execute(DriveCopyService_POST, copyData, null)
		return result.operationId
	}

	/**
	 * @throws MoveCycleError
	 * @throws MoveToTrashError
	 * @throws MoveDestinationIsSourceError
	 */
	public async move(files: readonly DriveFile[], folders: readonly DriveFolder[], destinationId: IdTuple, renamedFiles: Map<Id, string>) {
		if (files.some((file) => isSameId(file.folder, destinationId)) || folders.some((folder) => isSameId(folder.parent, destinationId))) {
			throw new MoveDestinationIsSourceError("Cannot move items to the location they are already in")
		}

		const destination = await this.entityClient.load(DriveFolderTypeRef, destinationId)
		if (destination.type === DriveFolderType.Trash) {
			throw new MoveToTrashError("Cannot move to the trash")
		}
		const parents = new Set((await this.getFolderParents(destinationId)).map(getElementId))
		if (folders.some((f) => parents.has(getElementId(f)) || isSameId(f._id, destinationId))) {
			throw new MoveCycleError(`Cannot move folder into its child ${destinationId.join("/")}`)
		}

		for (const { left: filesChunk, right: foldersChunk } of splitListElementsIntoChunksByList(50, getListId, files, folders)) {
			const items: DriveRenameData[] = [
				...(await promiseMap(filesChunk, async (file) => {
					let encNewName: Uint8Array<ArrayBuffer> | null
					const newName = renamedFiles.get(getElementId(file))
					if (newName) {
						const sk = assertNotNull(await this.cryptoFacade.resolveSessionKey(file))
						encNewName = this.cryptoWrapper.encryptString(sk, newName)
					} else {
						encNewName = null
					}
					return createDriveRenameData({ file: file._id, folder: null, encNewName })
				})),
				...(await promiseMap(foldersChunk, async (folder) => {
					let encNewName: Uint8Array<ArrayBuffer> | null
					const newName = renamedFiles.get(getElementId(folder))
					if (newName) {
						const sk = assertNotNull(await this.cryptoFacade.resolveSessionKey(folder))
						encNewName = this.cryptoWrapper.encryptString(sk, newName)
					} else {
						encNewName = null
					}

					return createDriveRenameData({ file: null, folder: folder._id, encNewName })
				})),
			]

			const data = createDriveFolderServicePutIn({
				items,
				destination: destinationId,
			})
			await this.serviceExecutor.execute(DriveFolderService_PUT, data, null)
		}
	}

	async getFolderParents(folderId: IdTuple): Promise<DriveFolder[]> {
		const folder = await this.entityClient.load(DriveFolderTypeRef, folderId)
		if (folder.parent == null) return []
		const result: DriveFolder[] = []
		let currentParent: DriveFolder = folder
		do {
			currentParent = await this.entityClient.load(DriveFolderTypeRef, assertNotNull(currentParent.parent))
			result.unshift(currentParent)
		} while (currentParent.parent != null)
		return result
	}
	async getFileGroupId(): Promise<Id> {
		return this.userFacade.getGroupId(GroupType.File)
	}

	private async getCryptoInfo(): Promise<DriveCryptoInfo> {
		const fileGroupId = this.userFacade.getGroupId(GroupType.File)
		const fileGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(fileGroupId)
		return { fileGroupId, fileGroupKey }
	}

	public async createGroupRoot(): Promise<DriveGroupRoot> {
		const fileGroupId = this.userFacade.getGroupId(GroupType.File)
		const fileGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(fileGroupId)
		const rootFolderSessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const trashFolderSessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const encRootFolderSessionKey = this.cryptoWrapper.encryptKey(fileGroupKey.object, rootFolderSessionKey)
		const encTrashFolderSessionKey = this.cryptoWrapper.encryptKey(fileGroupKey.object, trashFolderSessionKey)
		const data = createDrivePostIn({
			fileGroupId: fileGroupId,
			ownerKeyVersion: String(fileGroupKey.version),
			ownerEncRootFolderSessionKey: encRootFolderSessionKey,
			ownerEncTrashFolderSessionKey: encTrashFolderSessionKey,
		})
		await this.serviceExecutor.execute(DriveService_POST, data, null)
		return this.entityClient.load(DriveGroupRootTypeRef, idToElementId(fileGroupId))
	}
}

/**
 * Takes two lists of list entities and produces a sequence of chunks. Each chunk will have a total of
 * {@param chunkSize} items in it. Each group in each chunk will have the same list id.
 *
 * @private visibleForTesting
 */
export function* splitListElementsIntoChunksByList<I, L extends I, R extends I>(
	chunkSize: number,
	itemListId: (item: I) => Id,
	leftItems: readonly L[],
	rightItems: readonly R[],
): Generator<{ left: L[]; right: R[] }> {
	if (Number.isNaN(chunkSize) || chunkSize < 1) {
		throw new ProgrammingError("chunkSize must be positive")
	}

	// can't use itemListId directly because it fucks up the inference
	const leftById = Array.from(groupBy(leftItems, (item) => itemListId(item)).values())
	const rightById = Array.from(groupBy(rightItems, (item) => itemListId(item)).values())

	// while there's at least a list of files or list of folders to process
	while (!isEmpty(leftById) || !isEmpty(rightById)) {
		const leftList = first(leftById)
		// if we still have a list of files to process, take it
		let leftItems: L[]
		if (leftList) {
			// remove the first chunk from the current list
			leftItems = leftList.splice(0, chunkSize)
			if (isEmpty(leftList)) {
				// if we exhausted the list, yeet it out
				leftById.shift()
			}
		} else {
			leftItems = []
		}
		const rightList = first(rightById)
		let rightItems: R[]
		if (rightList) {
			rightItems = rightList.splice(0, chunkSize - leftItems.length)
			if (isEmpty(rightList)) {
				rightById.shift()
			}
		} else {
			rightItems = []
		}
		yield { left: leftItems, right: rightItems }
	}
}

/**
 * @throws NameTooLongError
 */
function ensureValidNameLength(name: string) {
	const bytes = stringToUtf8Uint8Array(name).length
	// 4943 is the maximum byte count that still fits into a 5000 byte payload after AES encryption
	if (bytes > 4943) {
		throw new NameTooLongError(`name is ${bytes} bytes large`)
	}
}
