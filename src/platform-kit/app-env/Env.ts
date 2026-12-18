import { assert, assertNotNull, isNotNull, isNull, Nullable, ProgrammingError, RuntimeInfo, structuredClone, TsJson, Url } from "@tutao/lang-api"
import { ClientType } from "./TutanotaConstants"

// keep in sync with LaunchHtml.js meta tag title
export const LOGIN_TITLE: string = "Mail. Done. Right. Tuta Mail Login & Sign up for an Ad-free Mailbox"

export const NEXTCLOUD_PREFIX: string = "/index.php/apps/tutamail"
export const enum IntegrationPlatform {
	Nextcloud = "Nextcloud",
}

export type DomainConfigMap = ReadonlyMap<string, DomainConfig>
export type EnvType = {
	staticUrl: Nullable<string> // if null the url from the browser is used
	mode: Mode
	paymentSetup: PaymentSetup
	dist: boolean
	versionNumber: string
	timeout: number
	domainConfigs: DomainConfigMap
	networkDebugging: boolean
	clientName: Nullable<string>
	integrationPlatform: Nullable<IntegrationPlatform>
	shadowDomAppRoot: Nullable<string>
}

export const enum PaymentSetup {
	// customers can only pay via app store
	Appstore = "appstore",
	// customers can only pay via google play store
	Playstore = "playstore",
	/// credit cards, paypal, invoice etc. this includes fdroid
	Default = "default",
	// this can happen if payment is permanently or temporarily unavailable (mostly when play store billing
	// or StoreKit error out)
	None = "none",
}

/**
 * Different parameters based on the domain the app is running on.
 */
export type DomainConfig = {
	/** Whether it is a well-known domain provided by us. */
	firstPartyDomain: boolean
	/** the other domain in the domain migration for the current staging level */
	partneredDomainTransitionUrl: string
	/**
	 *  What URL should be used for REST requests.
	 * Important! You probably do not want to use it directly but rather through the accessor function
	 */
	apiUrl: string
	websocketUrl: string
	/**
	 * Which URL should be opened for Webauthn flow on desktop for keys associated with our current domain (tuta.com).
	 */
	webauthnUrl: string
	/**
	 * Which URL should b opened for Webauthn flow on desktop for keys associated with our legacy domain (tutanota.com)
	 */
	legacyWebauthnUrl: string
	/** Same as {@link webauthnUrl} but for mobile apps. */
	webauthnMobileUrl: string
	/** Same as {@link legacyWebauthnUrl} but for mobile apps. */
	legacyWebauthnMobileUrl: string
	/** Which URL should be opened for the credit card payment flow. */
	paymentUrl: string
	/** Our current Relying Party ID to register the keys for. Superdomain of our domains. */
	webauthnRpId: string
	/** URL for the legacy U2F API. */
	u2fAppId: string
	/** Which URL to use to build the gift card sharing URL. */
	giftCardBaseUrl: string
	/** Which URL to use to build the referral URL. */
	referralBaseUrl: string
	/** Base URL for requesting any information from de website */
	websiteBaseUrl: string
	/** Base URL for shared Drive files */
	driveFileShareBaseUrl: string
}

export enum Mode {
	Browser = "Browser",
	Android = "Android",
	Ios = "Ios",
	Test = "Test",
	Linux = "Linux",
	Win32 = "Win32",
	Darwin = "Darwin",
	Admin = "Admin",
}

/**
 * A hackaround. Set by bundler.
 * Rolldown doesn't inline const enums at the moment, so we can't assert the loading order.
 * If not set defaults to true
 */
const assertionsEnabled: boolean = false

export class EnvProvider {
	/**
	 * @TTranspileIgnore This is only used in method where are all @TTranspileIgnore'd
	 */
	private static boot: boolean =
		RuntimeInfo._isNode && !RuntimeInfo._isWorker && (EnvProvider.isDesktop(globalThis.env) || EnvProvider.isAdminClient(globalThis.env))
	public readonly activeDomainConfig: DomainConfig

	public constructor(
		private readonly env: EnvType,
		href: Nullable<string>,
	) {
		// It is ambiguous what to do when we run website on one domain but have static URL for another
		// one but this actually shouldn't happen.
		const url = isNotNull(env.staticUrl) ? new Url(env.staticUrl) : new Url(assertNotNull(href, "Expected env.StaticUrl or location.href"))
		const port = url.port
		const hostname = url.hostname
		const protocol = url.protocol

		/** Get domain config for the current domain (staticUrl or the one the app is running on). */
		this.activeDomainConfig = env.domainConfigs.get(hostname) ?? EnvProvider.getDomainConfigForHostname(hostname, protocol, port)
	}

	public getStringifiedEnv(): string {
		return TsJson.stringify(this.env)
	}

	public getVersionNumber(): string {
		return this.env.versionNumber
	}

	public getTimeOutValue(): number {
		return this.env.timeout
	}

	public networkDebuggingEnabled(): boolean {
		return this.env.networkDebugging
	}

	public getClientName(): Nullable<string> {
		return this.env.clientName
	}

	public isIOSApp(): boolean {
		return this.env.mode === Mode.Ios
	}
	public isAndroidApp(): boolean {
		return this.env.mode === Mode.Android
	}

	public isNextCloudPlugin(): boolean {
		return this.env.integrationPlatform === IntegrationPlatform.Nextcloud
	}

	public getPathPrefix(): string {
		return isNotNull(this.env.shadowDomAppRoot) ? this.env.shadowDomAppRoot : ""
	}

	public getClientType(): ClientType {
		if (this.isApp()) {
			return ClientType.App
		} else if (this.isDesktop() || this.isAdminClient()) {
			return ClientType.Desktop
		} else {
			return ClientType.Browser
		}
	}

	public getStaticUrl(): Nullable<Readonly<string>> {
		return this.env.staticUrl
	}

	public setPathPrefix(pathPrefix: string): void {
		this.env.shadowDomAppRoot = pathPrefix
	}

	/**
	 * Return true if an Apple device; used for checking if CTRL or CMD/Meta should be used as the primary modifier
	 */
	public isAppleDevice(): boolean {
		return this.env.mode === Mode.Ios || this.env.mode === Mode.Darwin
	}

	public getPaymentSetup(): PaymentSetup {
		return this.env.paymentSetup
	}

	public isExternalPaymentSetup(): boolean {
		return this.env.paymentSetup === PaymentSetup.Playstore || this.env.paymentSetup === PaymentSetup.Appstore
	}

	public isApp(): boolean {
		return this.env.mode === Mode.Ios || this.env.mode === Mode.Android
	}

	public isDesktopOrApp(): boolean {
		return this.isDesktop() || this.isApp()
	}

	public isDesktop(): boolean {
		return EnvProvider.isDesktop(this.env)
	}
	private static isDesktop(env: EnvType): boolean {
		return env.mode === Mode.Darwin || env.mode === Mode.Win32 || env.mode === Mode.Linux
	}

	public isBrowser(): boolean {
		return this.env.mode === Mode.Browser
	}

	public isWebClient(): boolean {
		return this.env.mode === Mode.Browser
	}

	public isAdminClient(): boolean {
		return EnvProvider.isAdminClient(this.env)
	}

	private static isAdminClient(env: EnvType): boolean {
		return env.mode === Mode.Admin
	}

	public getMode(): Mode {
		return this.env.mode
	}

	isElectronClient(): boolean {
		return this.isDesktop() || this.isAdminClient()
	}

	public static isMainOrNode(): boolean {
		return !RuntimeInfo._isWorker || RuntimeInfo._isNode || EnvProvider.isTest()
	}

	public static isWorkerOrNode(): boolean {
		return RuntimeInfo._isWorker || RuntimeInfo._isNode || EnvProvider.isTest()
	}

	public static isWorker(): boolean {
		return RuntimeInfo._isWorker
	}

	public isTest(): boolean {
		return this.env.mode === Mode.Test
	}

	/**
	 * Whether we will be using an offline cache (doesn't take into account if credentials are stored)
	 */
	public isOfflineStorageAvailable(): boolean {
		return !this.isBrowser() && !this.isAdminClient()
	}

	public static getDomainConfigForHostname(hostname: string, protocol: string, port: Nullable<string> = null): DomainConfig {
		const baseUrl = isNull(port) ? `${protocol}//${hostname}` : `${protocol}//${hostname}:${port}`
		return {
			firstPartyDomain: false,
			partneredDomainTransitionUrl: baseUrl,
			apiUrl: baseUrl,
			websocketUrl: baseUrl,
			webauthnUrl: `${baseUrl}/webauthn`,
			legacyWebauthnUrl: `${baseUrl}/webauthn`,
			webauthnMobileUrl: `${baseUrl}/webauthnmobile`,
			legacyWebauthnMobileUrl: `${baseUrl}/webauthnmobile`,
			driveFileShareBaseUrl: `${baseUrl}/drivefile`,
			webauthnRpId: `${hostname}`,
			u2fAppId: `${baseUrl}/u2f-appid.json`,
			websiteBaseUrl: "https://tuta.com",
			referralBaseUrl: "https://app.tuta.com/signup",
			giftCardBaseUrl: "https://app.tuta.com/giftcard",
			paymentUrl: `https://pay.tutanota.com/braintree.html`,
		} satisfies DomainConfig
	}

	public isFullArchiveSearchAvailable(): boolean {
		return this.isOfflineStorageAvailable() && this.isDesktop()
	}

	/**
	 * @TTranspileIgnore This method is only called from entryPoint of app which is not used from transpiled code
	 */
	public static bootFinished(): void {
		this.boot = false
	}

	/**
	 * @TTranspileIgnore This method is only called from entryPoint of app which is not used from transpiled code
	 * */
	public static isBootFinished(): boolean {
		return EnvProvider.boot
	}

	public getWebsocketBaseUrl(domainConfig: DomainConfig): string {
		// replaces http: with ws: and https: with wss:
		return domainConfig.apiUrl.replace(/^http/, "ws")
	}

	/**
	 * @TTranspileIgnore by the time we make use of transpiled code, this function would not exists
	 */
	public static assertMainOrNode(): void {
		if (!assertionsEnabled) {
			return
		}

		if (!EnvProvider.isMainOrNode()) {
			throw new ProgrammingError("this code must not run in the worker thread")
		}

		if (EnvProvider.isBootFinished()) {
			throw new ProgrammingError("this main code must not be loaded at boot time")
		}
	}

	/** @TTranspileIgnore by the time we make use of transpiled code, this function would not exists */
	public static assertMainOrNodeBoot(): void {
		if (!assertionsEnabled) {
			return
		}

		if (!EnvProvider.isMainOrNode()) {
			throw new ProgrammingError("this code must not run in the worker thread")
		}
	}

	/** @TTranspileIgnore by the time we make use of transpiled code, this function would not exists */
	public static assertWorkerOrNode(): void {
		if (!assertionsEnabled) {
			return
		}

		if (!EnvProvider.isWorkerOrNode()) {
			throw new ProgrammingError("this code must not run in the gui thread")
		}
	}

	/**
	 * Check if the Env is built with "Test" mode
	 * @TTranspileIgnore lowest level where this is used is @tutao/crypto,
	 * 					 we can ignore this until then, and just inject it on places where its used
	 */
	public static isTest(): boolean {
		return globalThis.env.mode === Mode.Test
	}
}

/**
 * @TTranspileIgnore
 */
export class EnvProviderSingleton {
	private static _envProvider: Nullable<EnvProvider> = null
	public static get envProvider(): EnvProvider {
		if (isNull(EnvProviderSingleton._envProvider)) {
			const globalEnv = assertNotNull(globalThis.env, "Global env is not defined in this context")
			const domainConfigRecord = globalEnv.domainConfigs
			globalEnv.domainConfigs = new Map()
			for (const [name, config] of Object.entries(domainConfigRecord)) {
				globalEnv.domainConfigs.set(name, config)
			}

			// globalThis should not be used from transpiled platform-kit code, but this method is ignored, & temporary.
			const locationHref = globalThis.env.mode === "Browser" ? (globalThis as any).location.href : null

			EnvProviderSingleton._envProvider = new EnvProvider(globalEnv, locationHref)
		}
		return EnvProviderSingleton._envProvider
	}

	public static removeSingletonForTest() {
		EnvProviderSingleton._envProvider = null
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
