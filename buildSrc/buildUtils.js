/**
 * This file contains some utilities used from various build scripts in this directory.
 */
import fsAsync from "node:fs/promises"
import { existsSync } from "node:fs"
import path, { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import stream from "node:stream"

const __dirname = dirname(fileURLToPath(import.meta.url))

/** global used by the measure() function to mark the start of measurement
 * @type {number | undefined} **/
let measureStartTime

/**
 * Returns tutanota app version (as in package.json).
 * @returns {Promise<string>}
 */
export async function getTutanotaAppVersion() {
	let rootDir = path.join(__dirname)
	while (!existsSync(path.join(rootDir, "package.json"))) {
		rootDir = path.join(rootDir, "..")
	}
	const packageJson = JSON.parse(await fsAsync.readFile(path.join(rootDir, "package.json"), "utf8"))
	return packageJson.version.trim()
}

/**
 * Returns the elapsed time between the last and current call of measure().
 * @returns {number}
 */
export function measure() {
	if (!measureStartTime) {
		measureStartTime = Date.now()
	}
	return (Date.now() - measureStartTime) / 1000
}

/**
 * Returns the (absolute) path to the default dist directory/prefix.
 * @returns {string}
 */
export function getDefaultDistDirectory() {
	return path.resolve("build")
}

/** Throws if result has a value other than 0.
 * @param result {import("node:child_process").SpawnSyncReturns<unknown>} **/
export function exitOnFail(result) {
	if (result.status !== 0) {
		throw new Error("error invoking process" + JSON.stringify(result))
	}
}

/**
 * Utility for writing to a logging function when a Writable is expected
 */
export class LogWriter extends stream.Writable {
	/**
	 * @param logger {(_: string) => void}
	 */
	constructor(logger) {
		super({
			autoDestroy: true,
			write(chunk, encoding, callback) {
				logger(chunk.toString().trim())
				callback()
			},
		})
	}
}

/**
 * Check if a file exists and is a normal file
 * @param filePath {string}
 * @returns {Promise<boolean>}
 */
export async function fileExists(filePath) {
	return fsAsync
		.stat(filePath)
		.then((stats) => stats.isFile())
		.catch(() => false)
}

/** @typedef {"Darwin"|"Win32"|"Linux"} CanonicalPlatformName */

/**
 * There are various possibilities for how a given platform could be identified
 * We need to make sure to be consistent at certain points, such as when caching files or processing CLI args
 * @param platformName {string}
 * @returns {CanonicalPlatformName}
 */
export function getCanonicalPlatformName(platformName) {
	switch (platformName) {
		case "mac":
		case "darwin":
			return "Darwin"
		case "win":
		case "win32":
			return "Win32"
		case "linux":
		case "Linux":
			return "Linux"
		default:
			throw new Error(`Unknown platform name ${platformName}`)
	}
}

/**
 * Checks whether the combination of OS & architecture is supported by the build system
 * @param platformName {CanonicalPlatformName}
 * @param architecture {NodeJS.Architecture|"universal"}
 * @returns {architecture is "x64"|"arm64"|"universal"}
 */
export function checkArchitectureIsSupported(platformName, architecture) {
	switch (architecture) {
		case "x64":
			return true
		case "arm64":
		case "universal":
			return platformName.toLowerCase() === "darwin"
		default:
			return false
	}
}

/**
 *
 * @param platformName {CanonicalPlatformName}
 * @param architecture {NodeJS.Architecture|"universal"}
 * @return {"x64"|"arm64"|"universal"}
 */
export function getValidArchitecture(platformName, architecture) {
	if (!checkArchitectureIsSupported(platformName, architecture)) {
		throw new Error(`Unsupported architecture: ${platformName} ${architecture}`)
	}
	return architecture
}

/**
 * @param name {string}
 * @param cmd {() => Promise<unknown> | unknown}
 * @return {Promise<void>}
 */
export async function runStep(name, cmd) {
	const before = Date.now()
	console.log("Build >", name)
	await cmd()
	console.log("Build >", name, "took", Date.now() - before, "ms")
}

/**
 * @param targetFile {string}
 * @param content {string}
 * @return {Promise<void>}
 */
export function writeFile(targetFile, content) {
	return fsAsync.mkdir(path.dirname(targetFile), { recursive: true }).then(() => fsAsync.writeFile(targetFile, content, "utf-8"))
}

/**
 * @param target {string}
 * @return {string}
 */
export function normalizeCopyTarget(target) {
	return removeNpmNamespacePrefix(changeHypenToUnderscore(target))
}

/**
 * @param target {string}
 * @return {string}
 */
export function changeHypenToUnderscore(target) {
	// because its name is used as a C identifier
	return target.replace("-", "_")
}

/**
 * @param target {string}
 * @return {string}
 */
export function removeNpmNamespacePrefix(target) {
	// gets us the moduleName out of @tutao/moduleName
	return target.split("/").at(-1) ?? ""
}

/**
 * @param arch {NodeJS.Architecture|"universal"}
 * @returns {Array<import("./nativeLibraryProvider.js").BuildArch>}
 */
export function resolveArch(arch) {
	if (arch === "universal") {
		return ["x64", "arm64"]
	} else if (arch === "x64" || arch === "arm64") {
		return [arch]
	} else {
		throw new Error(`Unsupported arch: ${arch}`)
	}
}

/**
 * napi appends abi to the architecture (see https://napi.rs/docs/cli/napi-config)
 *
 * NOTE: this is not a triple as in "target triple" known to rust, it is a "tuple" with Clib appended to it.
 *
 * @param platform {NodeJS.Platform}
 * @param architecture {NodeJS.Architecture}
 */
export function getTargetTupleWithLibc(platform, architecture) {
	if (platform === "Linux") {
		return `${platform}-${architecture}-gnu`
	} else if (platform === "Win32") {
		return `${platform}-${architecture}-msvc`
	} else {
		return `${platform}-${architecture}`
	}
}
