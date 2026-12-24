import { resolveLibs } from "./RollupConfig.js"
import nodeResolve from "@rollup/plugin-node-resolve"
import fs from "node:fs"
import path, { dirname } from "node:path"
import { rollup } from "rollup"
import terser from "@rollup/plugin-terser"
import electronBuilder from "electron-builder"
import generatePackageJson from "./electron-package-json-template.js"
import { create as createEnv, preludeEnvPlugin } from "./env.js"
import cp from "node:child_process"
import util from "node:util"
import { fileURLToPath } from "node:url"
import { getCanonicalPlatformName } from "./buildUtils.js"
import { domainConfigs } from "./DomainConfigs.js"
import commonjs from "@rollup/plugin-commonjs"
import { nodeGypPlugin } from "./nodeGypPlugin.js"
import { napiPlugin } from "./napiPlugin.js"
import replace from "@rollup/plugin-replace"
import typescript from "@rollup/plugin-typescript"

const exec = util.promisify(cp.exec)
const buildSrc = dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(path.join(buildSrc, ".."))

/** @typedef {"x64"|"arm64"|"universal"} ArchParam */

/** @typedef BuildDesktopParam
 * @type {object}
 * @property projectRoot {string} directory this was called from
 * @property version {string} application version that gets built
 * @property platform {"Windows"|"Linux"|"Darwin"} - Canonical platform name of the desktop target to be built
 * @property architecture {ArchParam} the instruction set used in the built desktop binary
 * @property updateUrl {string | undefined} where the client should pull its updates from, if any
 * @property nameSuffix {string} suffix used to distinguish test-, prod- or snapshot builds on the same machine
 * @property notarize {boolean} for the macOS notarization feature
 * @property [outDir] {string} where copy the finished artifacts
 * @property unpacked {boolean} output desktop client without packing it into an installer
 * @property signed {boolean} Whether to check signature when downloading updates
 * @property [publish] {"always"|"never"} Whether to publish the packaged build
 * @property disableMinify {boolean | undefined} whether to disible code minified
 * @property networkDebugging {boolean | undefined} whether the app should be built with API debugging (transmitting human-readible field names)
 **/

/** @param param {BuildDesktopParam} */
export async function buildDesktop({
	projectRoot,
	version,
	platform,
	architecture,
	updateUrl,
	nameSuffix,
	notarize,
	outDir,
	unpacked,
	signed,
	publish,
	disableMinify,
	networkDebugging,
}) {
	// The idea is that we
	// - build desktop code into build/desktop
	// - package the whole dist directory into the app
	// - move installers out of the dist into build/desktop-whatever
	// - cleanup dist directory
	// It's messy

	console.log(`Building ${architecture} ${platform} desktop client for v${version}`)
	updateUrl = updateUrl?.toString()
	const updateSubDir = `desktop${nameSuffix}`
	const distDir = path.join(projectRoot, "build")

	// this prevents us from outputting artifacts into the "desktop" build folder that contains the desktop clients js files that get bundled
	outDir = path.join(outDir ?? distDir, "..", "artifacts", updateSubDir)
	await fs.promises.rm(outDir, { recursive: true, force: true })
	await fs.promises.mkdir(outDir, { recursive: true })

	// We need to get the right build of native dependencies. There's a tool called node-gyp which can build for different architectures
	// and downloads everything it needs. Usually dependencies build themselves in post-install script.
	// Currently we have sqlite which avoids building itself if possible and only build
	console.log("Updating electron-builder config...")
	const content = await generatePackageJson({
		nameSuffix,
		version,
		updateUrl,
		iconPath: path.join(projectRoot, "/resources/desktop-icons/logo-solo-red.png" + (platform === "Win32" ? ".ico" : "")),
		notarize,
		unpacked,
		sign: signed,
		architecture,
	})
	console.log("updateUrl is", updateUrl)
	await fs.promises.writeFile("./build/package.json", JSON.stringify(content), "utf-8")
	if (platform === "Win32") await getMapirs(distDir)

	// prepare files
	try {
		await fs.promises.rm(path.join(distDir, updateSubDir), { recursive: true })
	} catch (/** @type {any} */ e) {
		if (e.code !== "ENOENT") {
			throw e
		}
	}

	console.log("Bundling desktop client")
	await rollupDesktop(projectRoot, path.join(distDir, "desktop"), version, platform, architecture, disableMinify ?? false, networkDebugging ?? false)

	console.log("Starting installer build...")
	if (process.platform.startsWith("darwin")) {
		// dmg-license is required by electron to build the mac installer
		// We can't put dmg-license as a dependency in package.json because
		// it will cause npm install to fail if you do it in linux or windows
		// We could install it in mac and then it will be in package-lock.json
		// but then we will have to be vigilant that it doesn't get removed ever
		await exec("npm install dmg-license")
	}

	// package for linux, win, mac
	await electronBuilder.build({
		// @ts-ignore this is the argument to the cli but it's not in ts types?
		_: ["build"],
		win: platform === "Win32" ? [] : undefined,
		mac: platform === "Darwin" ? [] : undefined,
		linux: platform === "Linux" ? [] : undefined,
		publish: publish ?? "always",
		project: distDir,
		config: {
			// probably has no effect but just in case
			nativeRebuilder: null,
			// the following combo is important!
			// we do not actually want npm rebuild, we take care of building and copying dependencies manually. What we want is to tell electron-builder that
			// `_nodeModulesHandledExternally` (in packager) so that it doesn't try to copy node_modules which is not necessary (we bundle manually) and is
			// likely to fail for universal app build on macOS.
			// To do that we need `beforeBuild` to resolve to `false`, but it is *only* invoked when `npmRebuild` is `true` (which is default but is explicit
			// here.
			npmRebuild: true,
			beforeBuild: () => false,
		},
	})
	console.log("Move output to ", outDir)
	await Promise.all(
		fs
			.readdirSync(path.join(distDir, "/installers"))
			.filter((file) => {
				const matches = file.startsWith(content.name) || file.endsWith(".yml") || file.endsWith("-unpacked")
				if (!matches) {
					console.log("\tSkipping", file)
				}
				return matches
			})
			.map((file) => fs.promises.rename(path.join(distDir, "/installers/", file), path.join(outDir, file))),
	)
	await Promise.all([
		fs.promises.rm(path.join(distDir, "/installers/"), { recursive: true, force: true }),
		fs.promises.rm(path.join(distDir, "/node_modules/"), { recursive: true, force: true }),
		fs.promises.rm(path.join(distDir, "/package.json")),
	])
}

/**
 * @param dirname {string}
 * @param outDir {string}
 * @param version {string}
 * @param platform {import("../src/platform-kit/app-env/Env.ts").PlatformId}
 * @param architecture {ArchParam}
 * @param disableMinify {boolean}
 * @param networkDebugging {boolean}
 * @return {Promise<void>}
 */
async function rollupDesktop(dirname, outDir, version, platform, architecture, disableMinify, networkDebugging) {
	const canonicalPlatform = getCanonicalPlatformName(platform)
	const nodePlatform = canonicalPlatform.toLowerCase()

	const mainFiles = ["src/applications/common/desktop/DesktopBootstrap.ts", "src/applications/common/desktop/sqlworker-bootstrap.ts"]
	const mainBundle = await rollup({
		input: mainFiles,
		// some transitive dep of a transitive dev-dep requires https://www.npmjs.com/package/url
		// which rollup for some reason won't distinguish from the node builtin.
		external: (id, parent, isResolved) => {
			if (parent != null && parent.endsWith("mimimi/napi-out/binding.cjs")) return true
			if (id.endsWith(".node")) return true
			return ["url", "util", "path", "fs", "os", "http", "https", "crypto", "child_process", "electron"].includes(id)
		},
		preserveEntrySignatures: false,
		plugins: [
			replace({
				// AppType.Integrated
				// see src/applications/common/misc/ClientConstants.ts
				APP_TYPE: JSON.stringify("0"),
			}),
			nodeGypPlugin({
				rootDir: projectRoot,
				platform: nodePlatform,
				architecture: architecture,
				nodeModule: "@signalapp/sqlcipher",
				// we build for Electron, but it uses NAPI so it's fine to build for node
				environment: "node",
				targetName: "node_sqlcipher",
			}),
			// the build script for simple-windows-notifications does not build anything on non-win32 so we get errors when trying to copy files
			canonicalPlatform === "Win32"
				? nodeGypPlugin({
						rootDir: projectRoot,
						platform: nodePlatform,
						architecture,
						nodeModule: "@indutny/simple-windows-notifications",
						environment: "node",
						targetName: "simple-windows-notifications",
					})
				: undefined,
			napiPlugin({
				platform: nodePlatform,
				architecture,
				modulePath: "src/app-kit/mimimi",
			}),
			typescript({
				tsconfig: "tsconfig-dist-rollup.json",
				outDir,
			}),
			resolveLibs(),
			nodeResolve({
				preferBuiltins: true,
				// do not pull in random packages from node_modules, only our workspace is allowed
				// simple-windows-notifications is our own fork so it's fine to not vendor it
				resolveOnly: [/^@tutao\/.*$/, "@indutny/simple-windows-notifications"],
			}),
			commonjs(),
			disableMinify ? undefined : terser(),
			// bundleDependencyCheckPlugin(),
			preludeEnvPlugin(createEnv({ staticUrl: null, version, mode: platform, dist: true, domainConfigs, networkDebugging })),
		],
	})
	await mainBundle.write({ sourcemap: true, format: "esm", dir: outDir })
	await fs.promises.copyFile(path.join(dirname, "src/applications/common/desktop/preload.js"), path.join(outDir, "preload.js"))
	await fs.promises.copyFile(path.join(dirname, "src/applications/common/desktop/preload-webdialog.js"), path.join(outDir, "preload-webdialog.js"))
}

/**
 * get the DLL that's needed for the windows client to handle "Send as Mail..." context
 * menu actions.
 * Tries to get a locally built version before delegating to downloadLatestMapirs
 * @param distDir {string} the directory to put the DLL
 * @returns {Promise<void>}
 */
async function getMapirs(distDir) {
	const dllName = "mapirs.dll"
	const dllSrc =
		process.platform === "win32"
			? path.join("../mapirs/target/x86_64-pc-windows-msvc/release", dllName)
			: path.join("../mapirs/target/x86_64-pc-windows-gnu/release", dllName)
	const dllTrg = path.join(distDir, dllName)
	console.log("trying to copy", dllName, "from", dllSrc, "to", dllTrg)
	try {
		await fs.promises.copyFile(dllSrc, dllTrg)
	} catch (e) {
		console.log("no local", dllName, "found, using release from github")
		await downloadLatestMapirs(dllName, dllTrg)
	}
}

/**
 * get the latest mapirs.dll release from github.
 * @param dllName {string} name of the file that should be downloaded from the latest release
 * @param dllTrg {string} path to put the downloaded file
 * @returns {Promise<void>}
 */
async function downloadLatestMapirs(dllName, dllTrg) {
	try {
		const { Octokit } = await import("@octokit/rest")
		const octokit = new Octokit()
		const opts = {
			owner: "tutao",
			repo: "mapirs",
		}
		console.log("getting latest mapirs release")
		const res = await octokit.request("GET /repos/{owner}/{repo}/releases/latest", opts)
		console.log("latest mapirs release", res.url)
		const asset_id = res.data.assets.find((a) => a.name.startsWith(dllName))?.id
		if (asset_id == null) {
			throw new Error(`Cannot find mapirs assert at ${res}`)
		}
		console.log("Downloading mapirs asset", asset_id)
		const assetResponse = await octokit.repos.getReleaseAsset({
			...opts,
			asset_id,
			headers: {
				Accept: "application/octet-stream",
			},
		})
		console.log("Writing mapirs asset")
		// @ts-ignore not clear how to check for response status so that ts is happy
		await fs.promises.writeFile(dllTrg, Buffer.from(assetResponse.data))
		console.log("Mapirs downloaded")
	} catch (e) {
		console.error("Failed to download mapirs!", e)
		throw e
	}
}
