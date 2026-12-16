import { build } from "rolldown"
import { Command } from "commander"
import { spawnSync } from "node:child_process"

const program = new Command()
program.command("sign-desktop-clients").action(async () => {
	await build({
		input: {
			signDesktopClients: "./buildSrc/bundled/signDesktopClients.js",
		},
		platform: "node",
		tsconfig: "./tsconfig.json",
		external: [/^node:/, "zx", "fs", "dot", "path", "url"],
		output: {
			dir: "./build",
			format: "esm",
			sourcemap: true,
			entryFileNames: "[name].js",
		},
	})

	const exitCode = spawnSync("node", ["build/signDesktopClients.js"], { stdio: "inherit" }).status
	process.exit(exitCode)
})
await program.parseAsync(process.argv)
