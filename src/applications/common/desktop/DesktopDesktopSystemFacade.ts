import { DesktopSystemFacade } from "@tutao/native-bridge/generatedIpc/types"
import { WindowManager } from "./DesktopWindowManager.js"
import { ApplicationWindow } from "./ApplicationWindow.js"
import { Socketeer } from "./Socketeer.js"
import { fileURLToPath, pathToFileURL } from "node:url"
import path from "node:path"
import fs from "node:fs"
import type { DataFile } from "../../../entities/tutanota/Utils.js"
import { createDataFile } from "../api/worker/utils/DataFile.js"
import { ProgrammingError } from "@tutao/app-env"

export class DesktopDesktopSystemFacade implements DesktopSystemFacade {
	private readonly importingEmlPaths = new Set<string>()

	constructor(
		private readonly wm: WindowManager,
		private readonly window: ApplicationWindow,
		private readonly sock: Socketeer,
	) {}

	async focusApplicationWindow(): Promise<void> {
		this.window.focus()
	}

	async openNewWindow(): Promise<void> {
		await this.wm.newWindow(true)
	}

	async sendSocketMessage(message: string): Promise<void> {
		this.sock.sendSocketMessage(message)
	}

	async requestVideoPermission(): Promise<boolean> {
		const { systemPreferences } = await import("electron")
		return systemPreferences.askForMediaAccess("camera")
	}

	async pathToFileUrl(path: string): Promise<string> {
		return pathToFileURL(path).toString()
	}

	async getEmlWindowFile(): Promise<DataFile> {
		const emlPath = this.window.emlPath
		if (emlPath == null) throw new ProgrammingError("not an eml window")
		const data = await fs.promises.readFile(emlPath)
		return createDataFile(path.basename(emlPath), "message/rfc822", new Uint8Array(data))
	}

	async openMailInNewWindow(mailId: string): Promise<void> {
		const userId = this.window.getUserId()
		if (userId == null) throw new ProgrammingError("a mail can only be popped out of a window that is logged in")
		await this.wm.openPopoutWindow({ mailId, userId })
	}

	async getPopoutMailId(): Promise<string | null> {
		return this.window.popout?.mailId ?? null
	}

	async closeEmlWindows(fileUrl: string): Promise<void> {
		const emlPath = fileURLToPath(fileUrl)
		const emlWindows = this.wm.getAll().filter((window) => window.emlPath === emlPath)
		await Promise.all(emlWindows.map((window) => window.close()))
	}

	async importEmlFromWindow(): Promise<void> {
		const emlPath = this.window.emlPath
		if (emlPath == null) throw new ProgrammingError("not an eml window")
		// the request waits for the login, a repeated request for the same file must not queue another import
		if (this.importingEmlPaths.has(emlPath)) return
		this.importingEmlPaths.add(emlPath)
		try {
			const appWindow = await this.wm.getLastFocused(true)
			appWindow.focus()
			await appWindow.commonNativeFacade.handleFileImport([pathToFileURL(emlPath).toString()])
		} finally {
			this.importingEmlPaths.delete(emlPath)
		}
	}
}
