import o from "@tutao/otest"
import { object, verify } from "testdouble"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { DesktopUtils, findEmlPathsInArgv } from "../../../src/applications/common/desktop/DesktopUtils"
import { TempFs } from "../../../src/applications/common/desktop/files/TempFs"
import { ElectronExports } from "../../../src/applications/common/desktop/ElectronExportTypes"
import { CommandExecutor } from "../../../src/applications/common/desktop/CommandExecutor"
import { App } from "electron"
import { WindowsRegistryFacade } from "../../../src/applications/common/desktop/integration/WindowsRegistryFacade"
import { LazyLoaded } from "../../../src/platform-kit/utils"

o.spec("DesktopUtils", function () {
	let desktopUtils: DesktopUtils
	let process: Writeable<Partial<NodeJS.Process>>
	let tempFs: TempFs
	let electron: ElectronExports
	let executor: CommandExecutor
	let registry: WindowsRegistryFacade
	let app: App
	let env: any

	o.beforeEach(async function () {
		env = {}
		process = { env, argv: [] }
		tempFs = object()
		app = object()
		executor = object()
		electron = Object.assign(object<ElectronExports>(), { app })
		registry = object()

		desktopUtils = new DesktopUtils(process as NodeJS.Process, tempFs, electron, executor, new LazyLoaded(() => Promise.resolve(registry)))
	})

	o.test("exit", () => {
		desktopUtils.exit()
		verify(app.exit(0))
		verify(app.quit())
	})

	o.spec("findEmlPathsInArgv", function () {
		let dir: string
		o.beforeEach(() => {
			dir = fs.mkdtempSync(path.join(os.tmpdir(), "eml-argv-"))
		})
		o.afterEach(() => {
			fs.rmSync(dir, { recursive: true, force: true })
		})

		o.test("finds existing eml files regardless of case", () => {
			const a = path.join(dir, "a.eml")
			const b = path.join(dir, "B.EML")
			fs.writeFileSync(a, "")
			fs.writeFileSync(b, "")
			o.check(findEmlPathsInArgv(["/usr/bin/tuta", a, "--flag", b])).deepEquals([a, b])
		})

		o.test("ignores files that do not exist, directories and other files", () => {
			const other = path.join(dir, "a.txt")
			fs.writeFileSync(other, "")
			fs.mkdirSync(path.join(dir, "folder.eml"))
			o.check(findEmlPathsInArgv([path.join(dir, "missing.eml"), path.join(dir, "folder.eml"), other, "mailto:a@b.de"])).deepEquals([])
		})
	})
})
