/**
 * Script to build desktop release versions of the app.
 */
import "./ts6-preload.js"
import os from "node:os"
import { checkArchitectureIsSupported, getCanonicalPlatformName, getTutanotaAppVersion, measure } from "./buildUtils.js"
import { dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { Argument, Option, program } from "commander"
import { BlockList } from "node:net"

// dynamic import so it's executed after ts6-preload
const { buildWebapp, createEnvAndBootstrap, getRestUrl } = await import("./buildWebapp.js")

const __dirname = dirname(fileURLToPath(import.meta.url))
const projectRoot = path.join(__dirname, "..")
const tutaTestUrl = new URL("https://app.test.tuta.com")
const tutaAppUrl = new URL("https://app.tuta.com")

await program
	.usage("[options] <test|prod|local|host <url>> (options that take an optional value, like -c, go after the stage)")
	.description("Main build tool for distributable tuta desktop artifacts.")
	.addArgument(new Argument("stage").choices(["test", "prod", "local", "host"]))
	.addArgument(new Argument("host").argOptional())
	.option("-e, --existing", "Use existing prebuilt Webapp files in /build/")
	.option("-p, --platform <platform>", "For which platform to build: linux|win|mac", process.platform)
	.option("-a, --architecture <architecture>", "For which CPU architecture to build: x64|arm_64|universal", process.arch)
	// provide both options so that we can be explicit and default to signed
	.option("--signed", "Whether desktop client checks the signature on update", true)
	.option("--no-signed", "DO NOT check desktop client signature. Dangerous!")
	.addOption(
		new Option(
			"-c,--custom-desktop-release [mode]",
			"use if manually building desktop client from source. the client doesn't check for or install updates.",
		)
			.preset("")
			.choices(["", "localhost"]),
	)
	.option("-d,--disable-minify", "disable minification", false)
	.option("-u,--unpacked", "don't pack the app into an installer", false)
	.option("-o,--out-dir <outDir>", "where to copy the client")
	.option(
		"-n,--name-suffix <suffix>",
		"suffix for app name, app id and install directory, to install the build next to other Tuta clients, e.g. -google-calendar-sync. Must start with a dash.",
	)
	.action(async (stage, host, opts) => {
		if ((stage === "host" && host == null) || (stage !== "host" && host != null)) {
			program.outputHelp()
			process.exit(1)
		}

		opts.stage = stage
		opts.host = host
		if (opts.customDesktopRelease != null) {
			// if --signed wasn't explicitly passed, turn off singing for custom builds
			if (program.getOptionValueSource("signed") === "default") {
				opts.signed = false
			}
			const updateDescription = opts.customDesktopRelease === "localhost" ? "updates from localhost" : "no updates"
			console.log(`Custom desktop release (${updateDescription}, signed ${opts.signed})`)
		}

		if (opts.nameSuffix != null && !/^-[a-z0-9-]+$/.test(opts.nameSuffix)) {
			throw new Error(`Invalid name suffix "${opts.nameSuffix}": must start with a dash and only contain lower case letters, digits and dashes`)
		}

		opts.platform = getCanonicalPlatformName(opts.platform)

		if (!checkArchitectureIsSupported(opts.platform, opts.architecture)) {
			throw new Error(`Platform ${opts.platform} on ${opts.architecture} is not supported`)
		}
		const hostDescription = opts.host ? ` (${opts.host})` : ""

		// Safeguard against accidentally disabling signature checking.
		// JENKINS_HOME is *not* propagated to containers but "JENKINS_URL" is.
		if (Boolean(process.env["JENKINS_URL"]) && opts.signed !== true) {
			throw new Error("Building in Jenkins but not checking for signature on update! Check the parameters to desktop.js")
		}

		console.log(`Building desktop client (dist) ${opts.platform}-${opts.architecture} ${opts.stage}${hostDescription} signed ${opts.signed}`)

		await doBuild(opts)
	})
	.parseAsync(process.argv)

/**
 * @import {ArchParam} from "./DesktopBuilder.js"
 *
 * @typedef Opts
 * @type {object}
 * @property stage {"release" | "test" | "prod" | "local" | "host" }
 * @property [host] {string}
 * @property platform {import("./buildUtils.js").CanonicalPlatformName}
 * @property architecture {ArchParam}
 * @property unpacked {boolean}
 * @property signed {boolean}
 * @property [existing] {boolean}
 * @property [customDesktopRelease] {"" | "localhost"}
 * @property [disableMinify] {boolean}
 * @property [outDir] {string}
 * @property [nameSuffix] {string}
 */

/** @param opts {Opts} */
async function doBuild(opts) {
	try {
		measure()
		const version = await getTutanotaAppVersion()

		if (opts.existing) {
			console.log("Found existing option (-e). Skipping Webapp build.")
		} else {
			if (opts.disableMinify) {
				console.warn("Minification is disabled")
			}
			await buildWebapp({
				version,
				measure,
				minify: !opts.disableMinify,
				projectDir: projectRoot,
				app: "mail",
			})
		}

		const { restUrl, networkDebugging } = getRestUrl(opts.stage, opts.host)
		await createEnvAndBootstrap(restUrl, opts.platform, networkDebugging, "mail")

		await buildDesktopClient(version, opts)

		const now = new Date(Date.now()).toTimeString().substring(0, 5)
		console.log(`\nBuild time: ${measure()}s (${now})`)
		process.exit(0)
	} catch (e) {
		console.error("\nBuild error:", e)
		process.exit(1)
	}
}

/**
 * @param version {string}
 * @param opts {Opts}
 */
async function buildDesktopClient(version, { stage, host, platform, architecture, customDesktopRelease, unpacked, outDir, disableMinify, signed, nameSuffix }) {
	const { buildDesktop } = await import("./DesktopBuilder.js")
	const updateUrlObject = new URL(tutaAppUrl)
	updateUrlObject.pathname = "desktop"

	/** @type {import("./DesktopBuilder.js").BuildDesktopParam} */
	const desktopBaseOpts = {
		projectRoot,
		version,
		platform,
		architecture,
		nameSuffix: "",
		outDir: outDir,
		unpacked: unpacked,
		disableMinify,
		networkDebugging: false,
		signed: signed,
	}
	if (customDesktopRelease == null) {
		desktopBaseOpts.notarize = stage === "prod" || stage === "test"
		desktopBaseOpts.networkDebugging = stage !== "prod" && stage !== "test"

		if (stage === "prod") {
			const updateUrl = new URL(tutaAppUrl)
			updateUrl.pathname = "desktop"
			desktopBaseOpts.updateUrl = updateUrl
		} else if (stage === "test") {
			const updateUrl = new URL(tutaTestUrl)
			updateUrl.pathname = "desktop"
			desktopBaseOpts.updateUrl = updateUrl
			desktopBaseOpts.nameSuffix = "-test"
		} else if (stage === "local") {
			// this is the only way to contact the local server from localhost, a VM and
			// from other machines in the LAN with the same url.
			const networkInterfaces = Object.values(os.networkInterfaces())
			const addr = privateIpv4Address() ?? networkInterfaces[0]?.[0].address
			if (addr == null) {
				throw new Error("Unable to pick auto-update address, please specify manually with 'host'")
			}
			desktopBaseOpts.updateUrl = `http://${addr}:9000/desktop/desktop-snapshot`
			desktopBaseOpts.nameSuffix = "-snapshot"
		} else if (stage === "host") {
			desktopBaseOpts.updateUrl = `${host}/desktop/desktop-snapshot`
			desktopBaseOpts.nameSuffix = "-snapshot"
		}
	} else if (customDesktopRelease === "localhost") {
		desktopBaseOpts.updateUrl = "http://localhost:9000/desktop"
		desktopBaseOpts.notarize = false
		desktopBaseOpts.networkDebugging = true
	} else {
		desktopBaseOpts.updateUrl = customDesktopRelease
		desktopBaseOpts.notarize = false
	}

	if (nameSuffix != null) {
		// overrides the suffix of the stage
		desktopBaseOpts.nameSuffix = nameSuffix
	}

	await buildDesktop(desktopBaseOpts)
}

/**
 * @param address {string}
 * @return {boolean}
 */
function isPrivateIpv4Address(address) {
	const privateRanges = new BlockList()
	privateRanges.addRange("10.0.0.0", "10.255.255.255")
	privateRanges.addRange("172.16.0.0", "172.31.255.255")
	privateRanges.addRange("192.168.0.0", "192.168.255.255")
	return privateRanges.check(address, "ipv4")
}

/** @return {string|undefined} */
function privateIpv4Address() {
	return Object.values(os.networkInterfaces())
		.map((net) => net?.find((a) => a.family === "IPv4"))
		.filter((net) => net != null)
		.filter((net) => !net.internal && isPrivateIpv4Address(net.address))[0]?.address
}
