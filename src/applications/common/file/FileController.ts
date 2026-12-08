import { Dialog } from "../../../ui/base/Dialog.js"
import { EnvProvider, EnvProviderSingleton } from "@tutao/app-env"
import { assertNotNull, filterInt, isNotNull, neverNull, newPromise, promiseMap } from "@tutao/utils"
import { lang, TranslationKey } from "../../../ui/utils/LanguageViewModel.js"
import { deduplicateFilenames, sanitizeFilename } from "../../../ui/utils/FileUtils"
import { BlobFacade } from "../api/worker/facades/lazy/BlobFacade.js"
import { ConnectionError, isOfflineError } from "@tutao/rest-client/error"
import { CryptoError } from "@tutao/crypto/error"
import { locator } from "../api/main/CommonLocator.js"
import { PermissionError } from "../api/common/error/PermissionError.js"
import { FileNotFoundError } from "../api/common/error/FileNotFoundError.js"
import { ArchiveDataType } from "../../../entities/sys/Utils"
import { DataFile, FileReference, WebFile } from "../../../entities/tutanota/Utils"
import { TransferId } from "../../../entities/drive/Utils"
import { convertToDataFile, createDataFile } from "../api/worker/utils/DataFile.js"
import { BrowserType } from "../../../platform-kit/app-env/boot/ClientConstants"
import { createReferencingInstance, DownloadableFileEntity } from "../../../entities/storage/BlobUtils"
import { DiskFolder } from "../../drive-app/drive/view/DriveUtils"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

EnvProvider.assertMainOrNode()

export const enum DownloadPostProcessing {
	Open,
	Write,
}

export interface DownloadReturn {
	/** Transfer IDs for all the files */
	transferIds: readonly TransferId[]
	/** Will be resolved once download finishes or fails */
	promise: Promise<unknown>
}

export interface DownloadParam {
	file: DownloadableFileEntity
	transferId: TransferId
}

/**
 * coordinates single and multiple downloads on different platforms
 */
export abstract class FileController {
	protected constructor(protected readonly blobFacade: BlobFacade) {}

	private async doDownload(
		entitiesToDownload: readonly DownloadParam[],
		action: DownloadPostProcessing,
		options: {
			archiveType: ArchiveDataType
		} = {
			archiveType: ArchiveDataType.Attachments,
		},
	): Promise<void> {
		let { archiveType } = options

		const downloadedFiles: Array<FileReference | DataFile> = []
		try {
			let isOffline = false
			let downloadFilesBytes = 0
			for (const { file, transferId } of entitiesToDownload) {
				try {
					const downloadedFile = await this.downloadAndDecrypt(file, transferId, archiveType)
					downloadedFiles.push(downloadedFile)
					downloadFilesBytes += filterInt(file.size)
				} catch (e) {
					handleDownloadErrors(e, (msg) => {
						if (msg === "couldNotAttachFile_msg") {
							isOffline = true
						} else {
							Dialog.message(lang.makeTranslation("error_msg", lang.get(msg) + " " + file.name))
						}
					})
					if (isOffline) break // don't try to download more files, but the previous ones (if any) will still be downloaded
				}
			}
			if (downloadedFiles.length > 0) {
				if (action === DownloadPostProcessing.Open) {
					this.openDownloadedFiles(downloadedFiles)
				} else {
					await this.writeDownloadedFiles(downloadedFiles)
				}
			}
			if (isOffline) {
				throw new ConnectionError("currently offline")
			}
		} finally {
			// we don't necessarily know when the user is done with the temporary file that was opened
			// because we don't have a handle to the opening application/process.
			if (action !== DownloadPostProcessing.Open) await this.cleanUp(downloadedFiles)
		}
	}

	/**
	 * Download the entity as a DataFile without writing anything to disk
	 */
	async getAsDataFile(file: DownloadableFileEntity, archiveType: ArchiveDataType = ArchiveDataType.Attachments): Promise<DataFile> {
		// using the browser's built-in download since we don't want to write anything to disk here
		return downloadAndDecryptFromArchive(file, this.blobFacade, archiveType, await this.blobFacade.generateTransferId())
	}

	async abortDownload(downloadReturn: DownloadReturn) {
		for (const transferId of downloadReturn.transferIds) {
			await this.blobFacade.abortDownload(transferId)
		}
	}

	/**
	 * Save a DataFile locally
	 */
	abstract saveDataFile(file: DataFile): Promise<void>

	/**
	 * Open in memory DataFile
	 */
	abstract openDataFile(file: DataFile): Promise<void>

	/**
	 * Download a file from the server to the Downloads folder.
	 */
	async download(file: DownloadableFileEntity, archiveType: ArchiveDataType = ArchiveDataType.Attachments, transferId?: TransferId): Promise<DownloadReturn> {
		transferId ??= await this.blobFacade.generateTransferId()
		return { transferIds: [transferId], promise: this.doDownload([{ file, transferId }], DownloadPostProcessing.Write, { archiveType }) }
	}

	/**
	 * Download all provided files to the download folder
	 *
	 * Temporary files are deleted afterward in apps.
	 */
	async downloadAll(files: readonly DownloadableFileEntity[], archiveType: ArchiveDataType): Promise<DownloadReturn> {
		const preparedParams = await promiseMap(files, async (file) => {
			return { file, transferId: await this.blobFacade.generateTransferId() }
		})
		return { transferIds: preparedParams.map((p) => p.transferId), promise: this.doDownload(preparedParams, DownloadPostProcessing.Write, { archiveType }) }
	}

	/**
	 * Open a file in the host system
	 * Temporary files are deleted afterward in apps.
	 */
	async open(file: DownloadableFileEntity, archiveType: ArchiveDataType = ArchiveDataType.Attachments, transferId?: TransferId): Promise<DownloadReturn> {
		transferId ??= await this.blobFacade.generateTransferId()
		return { transferIds: [transferId], promise: this.doDownload([{ file, transferId }], DownloadPostProcessing.Open, { archiveType }) }
	}

	protected abstract writeDownloadedFiles(downloadedFiles: readonly (FileReference | DataFile)[]): Promise<void>

	protected abstract openDownloadedFiles(downloadedFiles: readonly (FileReference | DataFile)[]): Promise<void>

	protected abstract cleanUp(downloadedFiles: readonly (FileReference | DataFile)[]): Promise<void>

	/**
	 * Download a file from the server, decrypt and save it to the directory inside app files.
	 */
	public async downloadToAppDirectory(
		file: DownloadableFileEntity,
		archiveType: ArchiveDataType,
	): Promise<{ transferIds: readonly TransferId[]; promise: Promise<FileReference | DataFile> }> {
		const transferId = await this.blobFacade.generateTransferId()

		return {
			transferIds: [transferId],
			promise: this.downloadAndDecrypt(file, transferId, archiveType),
		}
	}
	/**
	 * Download a file from the server, decrypt and save it to the directory inside app files.
	 */
	protected abstract downloadAndDecrypt(file: DownloadableFileEntity, transferId: TransferId, archiveType: ArchiveDataType): Promise<FileReference | DataFile>
}

export function handleDownloadErrors<R>(e: Error, errorAction: (msg: TranslationKey) => R): R {
	if (isOfflineError(e)) {
		return errorAction("couldNotAttachFile_msg")
	} else if (e instanceof CryptoError) {
		return errorAction("corrupted_msg")
	} else {
		throw e
	}
}

export function readLocalFiles(nativeFiles: Array<File>): Promise<Array<DataFile>> {
	return promiseMap(
		nativeFiles,
		(nativeFile) => {
			return newPromise((resolve, reject) => {
				let reader = new FileReader()

				reader.onloadend = function (evt: ProgressEvent) {
					const target: any = evt.target

					if (target.readyState === reader.DONE && target.result) {
						// DONE == 2
						resolve(convertToDataFile(nativeFile, new Uint8Array(target.result)))
					} else {
						reject(new Error("could not load file"))
					}
				}

				reader.readAsArrayBuffer(nativeFile)
			})
		},
		{
			concurrency: 5,
		},
	)
}

export const enum FileChooserMultiMode {
	Single,
	Multi,
}

export const enum FileChooserFileMode {
	File,
	Folder,
}

/**
 * @param multiMode
 * @param fileMode if {@link FileChooserFileMode#Folder} is passed it `webkitdirectory` is added to the input element
 * which presents the user with a folder picker instead. `change` even still contains only files but the files do have
 * `webkitRelativePath` available to them.
 * @param allowedExtensions Array of extensions strings without "."
 */
export function runFileChooser(multiMode: FileChooserMultiMode, fileMode: FileChooserFileMode, allowedExtensions?: ReadonlyArray<string>): Promise<File[]> {
	// each time when called create a new file chooser to make sure that the same file can be selected twice directly after another
	// remove the last file input
	const fileInput = document.getElementById("hiddenFileChooser")
	const body = neverNull(document.body)

	if (fileInput) {
		// remove the old one because it may contain a file already
		body.removeChild(fileInput)
	}

	const newFileInput = document.createElement("input")
	newFileInput.setAttribute("type", "file")
	if (fileMode === FileChooserFileMode.Folder) {
		newFileInput.setAttribute("webkitdirectory", "true")
	}

	if (multiMode === FileChooserMultiMode.Multi) {
		newFileInput.setAttribute("multiple", "multiple")
	}

	newFileInput.setAttribute("id", "hiddenFileChooser")

	if (allowedExtensions) {
		newFileInput.setAttribute("accept", allowedExtensions.map((e) => "." + e).join(","))
	}

	newFileInput.style.display = "none"
	const promise: Promise<File[]> = newPromise((resolve) => {
		newFileInput.addEventListener("change", (e: Event) => {
			resolve(newFileInput.files != null ? Array.from(newFileInput.files) : [])
		})
		newFileInput.addEventListener("cancel", () => resolve([]))
	})
	// the file input must be put into the dom, otherwise it does not work in IE
	body.appendChild(newFileInput)
	newFileInput.click()
	return promise
}

export async function showFileChooser(multiMode: FileChooserMultiMode, allowedExtensions?: ReadonlyArray<string>): Promise<Array<DataFile>> {
	const files = await runFileChooser(multiMode, FileChooserFileMode.File, allowedExtensions)
	return readLocalFiles(files).catch(async (e) => {
		console.log(e)
		await Dialog.message("couldNotAttachFile_msg")
		return []
	})
}

export async function showStandardsFileChooser(multiMode: FileChooserMultiMode, allowedExtensions?: Array<string>): Promise<Array<WebFile>> {
	const selectedFiles = await runFileChooser(multiMode, FileChooserFileMode.File, allowedExtensions)
	return selectedFiles.map((f) => {
		return { _type: "WebFile", file: f }
	})
}

export async function showBrowserFolderChooser(multiMode: FileChooserMultiMode): Promise<DiskFolder<WebFile>[]> {
	const selectedFiles = await runFileChooser(multiMode, FileChooserFileMode.Folder)
	return buildDirectoryStructure(selectedFiles)
}

export function buildDirectoryStructure(filesWithRelativePaths: readonly File[]): DiskFolder<WebFile>[] {
	const virtualRootFolder: DiskFolder<WebFile> = {
		folders: [],
		files: [],
		name: "\0",
	}
	for (const file of filesWithRelativePaths) {
		const pathComponents = file.webkitRelativePath.split("/")
		pathComponents.pop() // remove the file name itself
		let currentLevelFolder: DiskFolder<WebFile> = virtualRootFolder
		for (const component of pathComponents) {
			const matchingFolder = currentLevelFolder.folders.find((folder) => folder.name === component)
			if (isNotNull(matchingFolder)) {
				currentLevelFolder = matchingFolder
			} else {
				const newFolder: DiskFolder<WebFile> = { folders: [], files: [], name: component }
				currentLevelFolder.folders.push(newFolder)
				currentLevelFolder = newFolder
			}
		}
		currentLevelFolder.files.push({ file: file, _type: "WebFile" })
	}
	return virtualRootFolder.folders
}

/**
 * takes a list of DataFiles and creates one DataFile from them that represents a zip
 * containing the the other files
 *
 * currently waits on all DataFiles being available before starting to add them to the zip.
 * It may be even faster to create the zip asap and adding the datafiles as they resolve.
 *
 * duplicate file names lead to the second file added overwriting the first one.
 *
 * @param dataFiles Promise resolving to an array of DataFiles
 * @param name the name of the new zip file
 */
export async function zipDataFiles(dataFiles: readonly DataFile[], name: string): Promise<DataFile> {
	const jsZip = await import("jszip")
	const zip = jsZip.default()
	const deduplicatedMap = deduplicateFilenames(dataFiles.map((df) => sanitizeFilename(df.name)))
	for (let file of dataFiles) {
		const filename = assertNotNull(deduplicatedMap[sanitizeFilename(file.name)].shift())
		zip.file(filename, file.data, { binary: true })
	}
	// jszip currently doesn't have the types to support Uint8Array<ArrayBuffer> directly here.
	const zipData = await zip.generateAsync({ type: "arraybuffer" })
	return createDataFile(name, "application/zip", new Uint8Array(zipData))
}

export async function openDataFileInBrowser(dataFile: DataFile): Promise<void> {
	try {
		const URL = window.URL ?? window.webkitURL

		// Workaround for new behaviour in firefox 98 where PDF attachments open in the same tab by default
		// Users can always change their settings to "always ask" or somesuch, but it's very not nice for this to happen at all
		// because the app gets clobbered, logging users out as well as losing their non-persistent sessions
		// There is a bug report: https://bugzilla.mozilla.org/show_bug.cgi?id=1756980
		// It is unclear whether this will be fixed on the firefox side as it seems that they consider it to be expected behaviour
		// Maybe it will gain enough traction that it will be reverted
		// It's unclear to me why target=_blank is being ignored. If there is a way to ensure that it always opens a new tab,
		// Then we should do that instead of this, because it's preferable to keep the mime type.
		const needsPdfWorkaround =
			dataFile.mimeType === "application/pdf" &&
			ClientDetectorSingleton.clientDetector.browser === BrowserType.FIREFOX &&
			ClientDetectorSingleton.clientDetector.browserVersion! >= 98

		const mimeType = needsPdfWorkaround ? "application/octet-stream" : dataFile.mimeType

		const blob = new Blob([dataFile.data], { type: mimeType })
		const url = URL.createObjectURL(blob)
		const a = document.createElement("a")

		if (typeof a.download !== "undefined") {
			a.href = url
			a.download = dataFile.name
			a.style.display = "none"
			a.target = "_blank"
			document.body.appendChild(a)
			a.click()
			document.body.removeChild(a)
			// Do not revoke object URL right away so that the browser has a chance to open it
			setTimeout(() => {
				window.URL.revokeObjectURL(url)
			}, 2000)
		} else {
			if (
				ClientDetectorSingleton.clientDetector.isIos() &&
				ClientDetectorSingleton.clientDetector.browser === BrowserType.CHROME &&
				typeof FileReader === "function"
			) {
				const reader = new FileReader()
				const downloadPromise = newPromise((resolve) => {
					reader.onloadend = async function () {
						const url = reader.result as any
						resolve(await Dialog.legacyDownload(dataFile.name, url))
					}
				})
				reader.readAsDataURL(blob)
				await downloadPromise
			} else {
				// if the download attribute is not supported try to open the link in a new tab.
				await Dialog.legacyDownload(dataFile.name, url)
			}
		}
	} catch (e) {
		console.log(e)
		return Dialog.message("canNotOpenFileOnDevice_msg")
	}
}

export async function downloadAndDecryptFromArchive(
	file: DownloadableFileEntity,
	blobFacade: BlobFacade,
	archiveDataType: ArchiveDataType,
	transferId: TransferId,
): Promise<DataFile> {
	const bytes = await blobFacade.downloadAndDecrypt(archiveDataType, createReferencingInstance(file), transferId)
	return convertToDataFile(file, bytes)
}

export async function showNativeFilePicker(fileTypes?: Array<string>, isFileOnly: boolean = false): Promise<ReadonlyArray<DataFile>> {
	if (EnvProviderSingleton.envProvider.isApp()) {
		const rect = { width: 0, height: 0, left: 0, top: 0 } as DOMRect
		try {
			const fileApp = locator.fileApp
			const fileList = await fileApp.openFileChooser(rect, fileTypes, isFileOnly)
			const readFiles: DataFile[] = []
			for (const file of fileList) {
				const data = await fileApp.readDataFile(file.location)

				if (!data) continue

				readFiles.push(data)
			}

			return Promise.resolve(readFiles)
		} catch (err) {
			if (err instanceof PermissionError) {
				Dialog.message("fileAccessDeniedMobile_msg")
			} else if (err instanceof FileNotFoundError) {
				Dialog.message("couldNotAttachFile_msg")
			}

			console.log("Failed read files", err)
		}
	}

	return Promise.resolve([])
}
