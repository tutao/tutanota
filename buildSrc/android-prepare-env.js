// Prepares index-app.js and index-app.html for the specified environment.
// Same thing as android.js does but for F-Droid
import "./ts6-preload.js"
import { Argument, Option, program } from "commander"

await program
	.usage("[options] [test|prod|local|host <url>] ")
	.addArgument(
		new Argument("stage", "the server to connect to. test/local/prod are shorthands for using host <url> of the corresponding staging level server")
			.choices(["test", "prod", "local", "host"])
			.default("prod")
			.argOptional(),
	)
	.addArgument(new Argument("host").argOptional())
	.addOption(new Option("-a, --app <type>", "app to build").choices(["mail", "calendar", "drive"]).makeOptionMandatory(true))
	.action(async (stage, host, { app }) => {
		console.log("RUN", stage, host, app)
		const { createEnvAndBootstrap, getRestUrl } = await import("./buildWebapp.js")

		const { restUrl, networkDebugging } = getRestUrl(stage, host)
		await createEnvAndBootstrap(restUrl, "Android", networkDebugging, app)
	})
	.parseAsync(process.argv)
