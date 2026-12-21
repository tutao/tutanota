import { Argument, program } from "commander"
import { usePowerShell } from "zx"
import { rm } from "node:fs/promises"
import { NapiCli } from "@napi-rs/cli"
import { getCanonicalPlatformName } from "../../../buildSrc/buildUtils.js"

program
	.usage("[options] [win|linux|darwin|native]")
	.addArgument(new Argument("platform").choices(["Win32", "Linux", "Darwin"]).default(getCanonicalPlatformName(process.platform)).argOptional())
	.option("-c, --clean", "clean build artifacts")
	.option("-r, --release", "run a release build")
	.action(run)
	.parse(process.argv)

/**
 * @param platform {string}
 * @return {string[]}
 */
function getTargets(platform) {
	switch (platform) {
		case "Win32":
			usePowerShell()
			return ["x86_64-pc-windows-msvc"]
		case "Linux":
			return ["x86_64-unknown-linux-gnu"]
		case "Darwin":
			return ["x86_64-apple-darwin", "aarch64-apple-darwin"]
		default:
			throw new Error(`unknown platform ${platform}`)
	}
}

async function run(platform, { clean, release }) {
	if (clean) {
		await rm("./build", { recursive: true, force: true })
		await rm("./target", { recursive: true, force: true })
		await rm("./dist", { recursive: true, force: true })
		await rm("./napi-out", { recursive: true, force: true })
	}

	const targets = getTargets(platform)

	for (const target of targets) {
		await new NapiCli().build({
			outputDir: "napi-out",
			platform: true,
			jsBinding: "binding.js",
			esm: true,
			dts: "binding.d.ts",
			target,
			release: release,
			features: ["javascript"],
			// Even though it is documented as defaulting to true it doesn't seem to actually be the case
			// https://github.com/napi-rs/napi-rs/issues/2419
			dtsCache: true,
		})
	}
}
