import path from "node:path"
import { getTargetTupleWithLibc, removeNpmNamespacePrefix, resolveArch } from "./buildUtils.js"
import fs from "node:fs"

/**
 * Copies module that was already built with napi-rs.
 * Assumes that the .node file resides next to the entry point dictated by the "main" in package.json.
 * Assumes that the file name contains platform triple.
 */
export function napiPlugin({ modulePath, platform, architecture }) {
	return {
		name: "napiPlugin",
		async writeBundle(opts) {
			const moduleName = removeNpmNamespacePrefix(modulePath)
			modulePath = path.join(path.resolve(modulePath), "/napi-out")
			for (let arch of resolveArch(architecture)) {
				const targetTuple = getTargetTupleWithLibc(platform, arch)
				const fileName = `${moduleName}.${targetTuple}.node`.toLowerCase()
				const normalizedDstDir = path.normalize(opts.dir)
				await fs.promises.mkdir(normalizedDstDir, { recursive: true })
				// napi outputs the platform name lower-cased and we want canonical platform names everywhere.
				await fs.promises.copyFile(path.join(modulePath, fileName.toLowerCase()), path.join(normalizedDstDir, fileName))
			}
		},
	}
}
