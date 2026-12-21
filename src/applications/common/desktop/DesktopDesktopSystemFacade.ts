import { DesktopSystemFacade } from "@tutao/native-bridge/generatedIpc/types"
import { WindowManager } from "./DesktopWindowManager.js"
import { ApplicationWindow } from "./ApplicationWindow.js"
import { Socketeer } from "./Socketeer.js"
import { pathToFileURL } from "node:url"
import { DesktopUtils } from "./DesktopUtils"

export class DesktopDesktopSystemFacade implements DesktopSystemFacade {
	constructor(
		private readonly wm: WindowManager,
		private readonly window: ApplicationWindow,
		private readonly sock: Socketeer,
		private readonly utils: DesktopUtils,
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

	async forceQuit(): Promise<void> {
		this.utils.exit()
	}
}
