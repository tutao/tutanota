import { DesktopSystemFacade, PopoutMail } from "@tutao/native-bridge/generatedIpc/types"
import { WindowManager } from "./DesktopWindowManager.js"
import { ApplicationWindow } from "./ApplicationWindow.js"
import { Socketeer } from "./Socketeer.js"
import { pathToFileURL } from "node:url"
import path from "node:path"
import fs from "node:fs"
import type { DataFile } from "../../../entities/tutanota/Utils.js"
import { createDataFile } from "../api/worker/utils/DataFile.js"
import { ProgrammingError } from "@tutao/app-env"

export class DesktopDesktopSystemFacade implements DesktopSystemFacade {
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

	async openMailInNewWindow(mail: PopoutMail): Promise<void> {
		await this.wm.openPopoutWindow({ mail, source: this.window })
	}

	async getPopoutMail(): Promise<PopoutMail | null> {
		return this.window.popout?.mail ?? null
	}

	async openPopoutAttachment(attachmentId: string): Promise<void> {
		await this.getPopoutSource().desktopFacade.openMailAttachment(attachmentId, false)
	}

	async savePopoutAttachment(attachmentId: string): Promise<void> {
		await this.getPopoutSource().desktopFacade.openMailAttachment(attachmentId, true)
	}

	private getPopoutSource(): ApplicationWindow {
		const popout = this.window.popout
		if (popout == null) throw new ProgrammingError("not a pop-out window")
		return popout.source
	}

	async importEmlFromWindow(): Promise<void> {
		const emlPath = this.window.emlPath
		if (emlPath == null) throw new ProgrammingError("not an eml window")
		// the import needs a login, the app window takes care of it
		const appWindow = await this.wm.getLastFocused(true)
		appWindow.focus()
		await appWindow.commonNativeFacade.handleFileImport([pathToFileURL(emlPath).toString()])
	}
}
