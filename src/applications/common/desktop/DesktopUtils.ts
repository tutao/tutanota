import path from "node:path"
import fs from "node:fs"
import type { NativeImage, Rectangle } from "electron"
import { delay, LazyLoaded } from "@tutao/utils"
import { log } from "./DesktopLog"
import { swapFilename } from "./PathUtils"
import { makeRegisterKeysTemplate, RegistryRoot, RegistryValue } from "./reg-templater"
import { ProgrammingError } from "@tutao/app-env"
import { getResourcePath } from "./resources.js"
import { TempFs } from "./files/TempFs.js"
import { ElectronExports } from "./ElectronExportTypes.js"
import { WindowManager } from "./DesktopWindowManager.js"
import { DesktopNotifier } from "./notifications/DesktopNotifier"
import { CommandExecutor } from "./CommandExecutor"
import type { WindowsRegistryFacade } from "./integration/WindowsRegistryFacade"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { countMboxMails, readMboxMails, resolveMboxFile } from "./files/MboxReader.js"
import { fileURLToPath } from "node:url"

/** Opening more windows than this at once needs a confirmation by the user. */
const MAX_WINDOWS_WITHOUT_CONFIRMATION = 10

export const TUTA_PROTOCOL_NOTIFICATION_ACTION = "notification"

export class DesktopUtils {
	private mailtoArg: string | null
	/** .eml and .mbox files the app was started with, every mail is opened in its own window */
	readonly emlArgs: ReadonlyArray<string>

	constructor(
		private readonly process: NodeJS.Process,
		private readonly tfs: TempFs,
		private readonly electron: ElectronExports,
		private readonly executor: CommandExecutor,
		private readonly registry: LazyLoaded<WindowsRegistryFacade>,
	) {
		this.mailtoArg = findMailToUrlInArgv(this.process.argv)
		this.emlArgs = findMailFilePathsInArgv(this.process.argv)
	}

	/** Opens every .eml file and every mail of every .mbox file in its own window. */
	async openEmlFiles(wm: WindowManager, emlPaths: ReadonlyArray<string>): Promise<void> {
		for (const emlPath of emlPaths) {
			const mboxFile = resolveMboxFile(emlPath)
			if (mboxFile != null) {
				await this.openMboxFile(wm, mboxFile)
			} else {
				await wm.openEmlWindow(emlPath)
			}
		}
	}

	/** An mbox holds any number of mails, they are written to the temp directory so that the windows can read them like any other .eml file. */
	private async openMboxFile(wm: WindowManager, mboxFile: string): Promise<void> {
		const count = await countMboxMails(mboxFile)
		if (count === 0) {
			log.warn("no mails found in", mboxFile)
			return
		}
		if (count > MAX_WINDOWS_WITHOUT_CONFIRMATION) {
			const { response } = await this.electron.dialog.showMessageBox({
				type: "question",
				title: "Tuta",
				message: lang.getTranslation("emlManyWindows_msg", { "{1}": String(count) }).text,
				buttons: [lang.getTranslation("open_action").text, lang.getTranslation("cancel_action").text],
				defaultId: 1,
				cancelId: 1,
			})
			if (response !== 0) return
		}
		for await (const mail of readMboxMails(mboxFile)) {
			const mailUrl = await this.tfs.writeToDisk(mail, "decrypted", undefined, ".eml")
			await wm.openEmlWindow(fileURLToPath(mailUrl))
		}
	}

	/**
	 * make sure we are allowed to take single-instance lock and clear up remaining tmp data
	 * from previous runs if so.
	 *
	 * @returns true if there is no other instance or we managed to steal the lock
	 */
	async cleanupOldInstance(): Promise<boolean> {
		if (!(await this.makeSingleInstance())) return false
		// doesn't clear tmp if:
		// * we're a second instance, the main instance may be using the tmp (we returned by now)
		// * there's a mailto link in the cli args, attachments may be located in the tmp
		if (this.mailtoArg == null) this.tfs.clear()
		return true
	}

	checkIsMailtoHandler(): boolean {
		return this.electron.app.isDefaultProtocolClient("mailto")
	}

	async registerAsMailtoHandler(): Promise<void> {
		log.debug("trying to register mailto...")

		if (this.isWindows()) {
			await this.doRegisterMailtoOnWin32WithCurrentUser()
		} else if (this.isMacOs()) {
			const didRegister = this.electron.app.setAsDefaultProtocolClient("mailto")
			if (!didRegister) {
				throw new Error("Could not register as mailto handler")
			}
		} else if (this.isLinux()) {
			throw new Error("Registering protocols on Linux does not work")
		} else {
			throw new Error(`Unsupported process.platform for mailto: ${this.process.platform}`)
		}
	}

	async unregisterAsMailtoHandler(): Promise<void> {
		log.debug("trying to unregister mailto...")

		if (this.isWindows()) {
			await this.doUnregisterMailtoOnWin32WithCurrentUser()
		} else if (this.isMacOs()) {
			const didUnregister = this.electron.app.removeAsDefaultProtocolClient("mailto")
			if (!didUnregister) {
				throw new Error("Could not unregister as mailto handler")
			}
		} else if (this.isLinux()) {
			throw new Error("Registering protocols on Linux does not work")
		} else {
			throw new Error(`Unsupported process.platform for mailto: ${this.process.platform}`)
		}
	}

	/**
	 * checks that there's only one instance running while
	 * allowing different versions to steal the single instance lock
	 * from each other.
	 *
	 * should the lock file be unwritable/unreadable, behaves as if all
	 * running instances have the same version, effectively restoring the
	 * default single instance lock behaviour.
	 *
	 * @returns {Promise<boolean>} whether the app was successful in getting the lock
	 */
	async makeSingleInstance(): Promise<boolean> {
		const isOnlyInstance = await this.tfs.acquireSingleInstanceLock()
		if (isOnlyInstance) {
			return true
		}
		// the other instance will decide if it's going to terminate and override
		// the lock again in this time.
		await delay(1500)
		const otherInstanceWillTerminate = await this.tfs.singleInstanceLockOverridden()
		if (otherInstanceWillTerminate) {
			this.electron.app.requestSingleInstanceLock()
		} else {
			this.electron.app.quit()
		}

		return otherInstanceWillTerminate
	}

	/**
	 * after we receive notification about another app instance being started, we need to decide
	 * whether to quit or continue and if we do the latter, handle that instance's cli args and/or
	 * create a new window.
	 */
	async handleSecondInstance(wm: WindowManager, notifier: DesktopNotifier, args: Array<string>): Promise<void> {
		if (await this.tfs.singleInstanceLockOverridden()) {
			this.electron.app.quit()
		} else {
			const emlPaths = findMailFilePathsInArgv(args)
			if (emlPaths.length > 0 && findMailToUrlInArgv(args) == null) {
				// the user only wants to read the files, there is no need to bring up the other windows
				await this.openEmlFiles(wm, emlPaths)
				return
			}
			if (wm.getAll().length === 0) {
				await wm.newWindow(true)
			} else {
				if (this.isWindows()) {
					// Prevent statically importing this as we do not want to load the module during tests
					const { sendDummyKeystroke } = await import("@indutny/simple-windows-notifications")

					// Workaround on Windows so we can focus when in the background - https://www.npmjs.com/package/@signalapp/windows-dummy-keystroke
					sendDummyKeystroke()
				}
				for (const w of wm.getAll()) {
					w.setForegroundWindow()
				}
			}
			const otherInstanceMailToArg = findMailToUrlInArgv(args)
			if (otherInstanceMailToArg) {
				await this.handleMailto(wm, otherInstanceMailToArg)
			} else {
				const tutaArg = args.find((arg) => arg.startsWith("tuta:"))
				if (tutaArg) {
					console.log("got tuta arg: ", tutaArg)
					this.handleTutaProtocol(tutaArg, notifier)
				}
			}
		}
	}

	private handleTutaProtocol(tutaArg: string, notifier: DesktopNotifier) {
		let url
		try {
			url = new URL(tutaArg)
		} catch (e) {
			log.info("Failed to parse tuta: URL", e)
			return
		}

		switch (url.pathname) {
			case TUTA_PROTOCOL_NOTIFICATION_ACTION: {
				const id = url.searchParams.get("id")
				if (id) {
					log.debug("notification click:", id)
					notifier.onNotificationClick(id)
				} else {
					log.warn("notification click without id", url)
				}
				break
			}
			default: {
				log.warn("tuta protocol called with unknown request type", url)
			}
		}
	}

	async doRegisterMailtoOnWin32WithCurrentUser(): Promise<void> {
		if (!this.isWindows()) {
			throw new ProgrammingError("Not win32")
		}
		// any app that wants to use tutanota over MAPI needs to know which dll to load.
		// additionally, the DLL needs to know
		// * which tutanota executable to start (per-user/per-machine/snapshot/test/release)
		// * where to log (this depends on the current user -> %USERPROFILE%)
		// * where to put tmp files (also user-dependent)
		// all these must be set in the registry
		const execPath = this.process.execPath
		const dllPath = swapFilename(execPath, "mapirs.dll")
		// we may be a per-machine installation that's used by multiple users, so the dll will replace %USERPROFILE%
		// with the value of the USERPROFILE env var.
		const appData = path.join("%USERPROFILE%", "AppData")
		const logPath = path.join(appData, "Roaming", this.electron.app.getName(), "logs")

		const tmpRegScript = makeRegisterKeysTemplate(RegistryRoot.CURRENT_USER, { execPath, dllPath, logPath })
		const registryFacade = await this.registry.getAsync()

		for (const entry of tmpRegScript) {
			async function applyScript(root: string, value: RegistryValue) {
				for (const [k, v] of Object.entries(value)) {
					if (typeof v === "string") {
						const subentry = registryFacade.entryWithHive(root)
						await subentry.set(k, v)
					} else {
						await applyScript(`${root}\\${k}`, v)
					}
				}
			}
			await applyScript(entry.root, entry.value)
		}

		this.electron.app.setAsDefaultProtocolClient("mailto")
		await this._openDefaultAppsSettings()
	}

	async doUnregisterMailtoOnWin32WithCurrentUser(): Promise<void> {
		if (!this.isWindows()) {
			throw new ProgrammingError("Not win32")
		}
		this.electron.app.removeAsDefaultProtocolClient("mailto")

		const tmpRegScript = makeRegisterKeysTemplate(RegistryRoot.CURRENT_USER)
		const registryFacade = await this.registry.getAsync()

		for (const entry of tmpRegScript) {
			for (const [k, v] of Object.entries(entry.value)) {
				if (typeof v === "string") {
					await registryFacade.entryWithHive(entry.root).unset(k)
				} else {
					await registryFacade.entryWithHive(`${entry.root}\\${k}`).delete()
				}
			}
		}

		await this._openDefaultAppsSettings()
	}

	private async _openDefaultAppsSettings(): Promise<void> {
		try {
			await this.electron.shell.openExternal("ms-settings:defaultapps")
		} catch (e) {
			// ignoring, this is just a convenience for the user
			console.error("failed to open default apps settings page:", e.message)
		}
	}

	getIconByName(iconName: string): NativeImage {
		const iconPath = getResourcePath(`icons/${iconName}`)
		return this.electron.nativeImage.createFromPath(iconPath)
	}

	async handleMailto(wm: WindowManager, mailToArg = this.mailtoArg) {
		if (mailToArg) {
			const w = await wm.getLastFocused(true)
			return w.commonNativeFacade.createMailEditor(/* filesUris */ [], /* text */ "", /* addresses */ [], /* subject */ "", /* mailtoURL */ mailToArg)
		}
	}

	exit() {
		this.electron.app.quit()
		this.electron.app.exit(0)
	}

	isWindows(): boolean {
		return this.process.platform === "win32"
	}

	isMacOs(): boolean {
		return this.process.platform === "darwin"
	}

	isLinux(): boolean {
		return this.process.platform === "linux"
	}
}

export function isRectContainedInRect(closestRect: Rectangle, lastBounds: Rectangle): boolean {
	return (
		lastBounds.x >= closestRect.x - 10 &&
		lastBounds.y >= closestRect.y - 10 &&
		lastBounds.width + lastBounds.x <= closestRect.width + 10 &&
		lastBounds.height + lastBounds.y <= closestRect.height + 10
	)
}

function findMailToUrlInArgv(argv: readonly string[]): string | null {
	return argv.find((arg) => arg.startsWith("mailto")) ?? null
}

/** @return paths of existing .eml files from the command line arguments */
export function findEmlPathsInArgv(argv: readonly string[]): string[] {
	return argv.filter((arg) => arg.toLowerCase().endsWith(".eml") && fs.existsSync(arg) && fs.statSync(arg).isFile())
}

/** @return paths of existing .eml and .mbox files from the command line arguments */
export function findMailFilePathsInArgv(argv: readonly string[]): string[] {
	return [...findEmlPathsInArgv(argv), ...argv.filter((arg) => resolveMboxFile(arg) != null)]
}
