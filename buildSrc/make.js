import esbuild from "esbuild"
import { Command } from "commander"
import { spawnSync } from "node:child_process"

const program = new Command()
program.command("sign-desktop-clients").action(() => {
	esbuild.buildSync({
		entryPoints: {
			signDesktopClients: "./buildSrc/bundled/signDesktopClients.js",
		},
		bundle: true,
		format: "esm",
		tsconfig: "./tsconfig.json",
		platform: "node",
		outdir: "./build",
		sourcemap: true,
		external: ["node:*", "zx", "fs", "dot", "path", "url"],
	})

	const exitCode = spawnSync("node", ["build/signDesktopClients.js"], { stdio: "inherit" }).status
	process.exit(exitCode)
})
program.parse(process.argv)
