import { Argument, Option, program } from "commander"
import { buildWebapp, createEnvAndBootstrap, getRestUrl } from "./buildWebapp.js"
import { prepareMobileBuild } from "./prepareMobileBuild.js"
import { getTutanotaAppVersion, measure } from "./buildUtils.js"
import path from "node:path"

program
	.addArgument(new Argument("stage").choices(["local", "prod", "test", "host"]))
	.addArgument(new Argument("host").argOptional())
	.addOption(new Option("-a, --app <app>", "App to build").choices(["mail", "calendar", "drive"]))
	.action(async (stage, host, opts) => {
		if (stage === "host" && host == null) {
			throw new Error("host url is not passed")
		} else if (stage !== "host" && host != null) {
			throw new Error(`Does not need a host url when building for stage: ${stage}`)
		}

		const app = opts.app
		const { restUrl, networkDebugging } = getRestUrl(stage, host)
		const version = await getTutanotaAppVersion()

		await buildWebapp({
			version,
			measure,
			minify: true,
			projectDir: path.resolve("."),
			app,
		})
		await createEnvAndBootstrap(restUrl, "Ios", networkDebugging, app)
		await prepareMobileBuild({ app })
	})
	.parse(process.argv)
