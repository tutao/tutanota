import { spawnSync } from "node:child_process"

const exitCode = spawnSync("node", ["buildSrc/make.js", "sign-desktop-clients"], { stdio: "inherit" }).status
process.exit(exitCode)
