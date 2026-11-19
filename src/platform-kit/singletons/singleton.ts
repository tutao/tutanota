import { AppType, EnvProvider, EnvType } from "@tutao/app-env"
import { ClientDetector } from "../app-env/boot/ClientDetector"
import { assert, assertNotNull, isNull, Nullable, structuredClone } from "@tutao/lang-api"

export class Singletons {
	private static _envProvider: Nullable<EnvProvider> = null
	private static _clientDetector: Nullable<ClientDetector> = null

	public static async init(userAgent: string, platform: string, appType: AppType): Promise<void> {
		Singletons._clientDetector = await ClientDetector.init(Singletons.envProvider, userAgent, platform, appType)
	}

	public static get clientDetector(): ClientDetector {
		return assertNotNull(Singletons._clientDetector, "ClientDetector is not yet initialized")
	}

	public static get envProvider(): EnvProvider {
		if (isNull(Singletons._envProvider)) {
			Singletons._envProvider = new EnvProvider(assertNotNull(globalThis.env, "global env is not yet defined"))
		}
		return Singletons._envProvider
	}

	public static initClientDetectorForTest(): void {
		assert(EnvProvider.isTest(), "This method is only supposed to be used from test")
		Singletons._clientDetector = new ClientDetector(Singletons.envProvider, "", AppType.Calendar, false, "")
	}

	public static async withOverriddenEnvForTest<R>(override: Partial<EnvType>, action: () => R): Promise<R> {
		assert(EnvProvider.isTest(), "This method is only meant for testing")

		const previousEnv = structuredClone(globalThis.env)
		Object.assign(globalThis.env, override)
		try {
			return await action()
		} finally {
			Object.assign(globalThis.env, previousEnv)
		}
	}
}
