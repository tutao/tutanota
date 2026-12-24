import util from "node:util"
import { exec } from "node:child_process"
import path from "node:path"

export async function buildLibOqs(resolvedBuildDir) {
	const outputPath = path.join(resolvedBuildDir, "liboqs.wasm")
	const includePath = path.join(resolvedBuildDir, "liboqs_include")
	let workingDir
	if (process.cwd().endsWith("/admin")) {
		workingDir = `${process.cwd()}/../../tutanota/libs/webassembly/`
	} else if (process.cwd().endsWith("/test")) {
		workingDir = `${process.cwd()}/../libs/webassembly/`
	} else {
		workingDir = `${process.cwd()}/libs/webassembly/`
	}
	// Make receives these paths through Git Bash on Windows. Use forward slashes so
	// the shell does not interpret Windows path backslashes as escape characters.
	const makeOutputPath = outputPath.replaceAll("\\", "/")
	const makeIncludePath = includePath.replaceAll("\\", "/")
	await runCommand("make -f Makefile_liboqs build", {
		workingDir: workingDir,
		env: { WASM: makeOutputPath, WASM_INCLUDE_DIR: makeIncludePath },
	})
}

export async function buildArgon2(resolvedBuildDir) {
	const outputPath = path.join(resolvedBuildDir, "argon2.wasm")
	let workingDir
	if (process.cwd().endsWith("/admin")) {
		workingDir = `${process.cwd()}/../../tutanota/libs/webassembly/`
	} else if (process.cwd().endsWith("/test")) {
		workingDir = `${process.cwd()}/../libs/webassembly/`
	} else {
		workingDir = `${process.cwd()}/libs/webassembly/`
	}
	await runCommand("make -f Makefile_argon2 build", {
		workingDir: workingDir,
		env: { WASM: outputPath },
	})
}

// export interface WasmGeneratorOptions {
// 	workingDir?: string
// 	env?: Record<string, any>
// }
async function runCommand(command, options /*WasmGeneratorOptions*/) {
	const runner = util.promisify(exec)
	const promise = runner(`${command}`, {
		env: {
			...process.env,
			...options.env,
		},
		maxBuffer: Infinity,
		cwd: options.workingDir ?? process.cwd(),
	})
	promise.child.stdout?.on("data", (data) => {
		console.log("wasm build:", data)
	})
	promise.child.stderr?.on("data", (data) => {
		console.log("wasm build:", data)
	})
	await promise
}
