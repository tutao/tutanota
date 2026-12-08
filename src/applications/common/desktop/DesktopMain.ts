import { mp } from "./DesktopMonkeyPatch"
import { DesktopConfig } from "./config/DesktopConfig"
import * as electron from "electron"
import { app, type Session } from "electron"
import { DesktopUtils } from "./DesktopUtils"
import { setupAssetProtocol, WindowManager } from "./DesktopWindowManager"
import { DesktopNotifier } from "./notifications/DesktopNotifier"
import { ElectronUpdater } from "./ElectronUpdater.js"
import { Socketeer } from "./Socketeer"
import { DesktopAlarmStorage } from "./sse/DesktopAlarmStorage"
import { DesktopAlarmScheduler } from "./sse/DesktopAlarmScheduler"
import { InfoLink, lang } from "../../../ui/utils/LanguageViewModel"
import { DesktopNetworkClient } from "./net/DesktopNetworkClient.js"
import { DesktopNativeCryptoFacade } from "./DesktopNativeCryptoFacade"
import { DesktopTray } from "./tray/DesktopTray"
import { log } from "./DesktopLog"
import { UpdaterWrapper } from "./UpdaterWrapper"
import { createNotificationFactory } from "./notifications/NotificationFactory"
import { preselectGnomeLibsecret, SafeStorageSecretStorage } from "./sse/SecretStorage"
import fs from "node:fs"
import { DesktopIntegrator, getDesktopIntegratorForPlatform } from "./integration/DesktopIntegrator"
import net from "node:net"
import child_process from "node:child_process"
import { LocalShortcutManager } from "./electron-localshortcut/LocalShortcut"
import { DesktopConfigMigrator } from "./config/migrations/DesktopConfigMigrator"
import { DesktopKeyStoreFacade } from "./DesktopKeyStoreFacade.js"
import { SchedulerImpl } from "../api/common/utils/Scheduler.js"
import { DesktopThemeFacade } from "./DesktopThemeFacade"
import { BuildConfigKey, DesktopConfigKey, ProgrammingError } from "@tutao/app-env"
import { DesktopNativeCredentialsFacade } from "./credentials/DesktopNativeCredentialsFacade.js"
import { WebDialogController } from "./WebDialog.js"
import path from "node:path"
import { DesktopContextMenu } from "./DesktopContextMenu.js"
import { DesktopNativePushFacade } from "./sse/DesktopNativePushFacade.js"
import { CommonNativeFacade, NativeCredentialsFacade, SqlCipherFacade } from "@tutao/native-bridge/generatedIpc/types"
import { DesktopGlobalDispatcher } from "@tutao/native-bridge/generatedIpc/dispatchers"
import { ExposedNativeInterface } from "../../../app-kit/native-bridge/common/NativeInterface.js"
import { DispatcherFactory, FacadeHandler, RemoteBridge, WindowCleanup } from "./ipc/RemoteBridge.js"
import { DesktopSettingsFacade } from "./config/DesktopSettingsFacade.js"
import { ApplicationWindow } from "./ApplicationWindow.js"
import { DesktopCommonSystemFacade } from "./DesktopCommonSystemFacade.js"
import { DesktopDesktopSystemFacade } from "./DesktopDesktopSystemFacade.js"
import { DesktopExportFacade } from "./export/DesktopExportFacade.js"
import { DesktopFileFacade } from "./files/DesktopFileFacade.js"
import { DesktopSearchTextInAppFacade } from "./DesktopSearchTextInAppFacade.js"
import { DesktopWebauthnFacade } from "./2fa/DesktopWebauthnFacade.js"
import { DesktopPostLoginActions } from "./DesktopPostLoginActions.js"
import { DesktopInterWindowEventFacade } from "./ipc/DesktopInterWindowEventFacade.js"
import { OfflineDbFactory, PerWindowSqlCipherFacade } from "./db/PerWindowSqlCipherFacade.js"
import { LazyLoaded, lazyMemoized, noOp, Nullable } from "../../../platform-kit/utils"
import dns from "node:dns"
import { getConfigFile } from "./config/ConfigFile.js"
import { OfflineDbRefCounter } from "./db/OfflineDbRefCounter.js"
import { WorkerSqlCipher } from "./db/WorkerSqlCipher.js"
import { TempFs } from "./files/TempFs.js"
import { makeDbPath } from "./db/DbUtils.js"
import { DesktopCredentialsStorage } from "./db/DesktopCredentialsStorage.js"
import { AppPassHandler } from "./credentials/AppPassHandler.js"
import { SseClient } from "./sse/SseClient.js"
import TutaNotificationHandler from "./sse/TutaNotificationHandler.js"
import { TutaSseFacade } from "./sse/TutaSseFacade.js"
import { SseStorage } from "./sse/SseStorage.js"
import { DesktopSseDelay } from "./sse/reconnectDelay.js"
import { KeychainEncryption } from "./credentials/KeychainEncryption.js"
import {
	Aes,
	AesCbcFacade,
	Argon2IDExports,
	InstanceKeyProvider,
	KeyEncryption,
	random,
	SymmetricCipherFacade,
	SymmetricCipherUtils,
} from "../../../platform-kit/crypto"
import { DelayedImpls, exposeLocalDelayed } from "../api/common/WorkerProxy.js"
import { DefaultDateProvider } from "../calendar/date/CalendarUtils.js"
import { AlarmScheduler } from "../calendar/date/AlarmScheduler.js"
import { DesktopExternalCalendarFacade } from "./ipc/DesktopExternalCalendarFacade.js"
import { customFetch, netAgent } from "./net/NetAgent"
import { DesktopMailImportFacade } from "./mailimport/DesktopMailImportFacade.js"
import { DesktopFileMailSourceFacade } from "./mailimport/DesktopFileMailSourceFacade.js"
import { MailboxExportPersistence } from "./export/MailboxExportPersistence.js"
import { DesktopExportLock } from "./export/DesktopExportLock"
import { ClientOnlyTypeModelResolver, InstanceKeyProviderMakerInterface, InstancePipeline, NamedClientModel } from "../../../platform-kit/instance-pipeline"
import { CommandExecutor } from "./CommandExecutor"
import { makeSuspensionAwareFetch } from "./net/SuspensionAwareFetch"
import { restSuspension } from "../../../platform-kit/rest-client"
import { DesktopErrorHandler } from "./DesktopErrorHandler"
import { AppNameEnum, PersistentEntity } from "@tutao/meta"
import { baseModelInfo, baseTypeModels } from "@tutao/entities/base"
import { sysModelInfo, sysTypeModels } from "@tutao/entities/sys"
import { tutanotaModelInfo, tutanotaTypeModels } from "@tutao/entities/tutanota"
import { driveModelInfo, driveTypeModels } from "@tutao/entities/drive"
import { storageModelInfo, storageTypeModels } from "@tutao/entities/storage"
import { monitorModelInfo, monitorTypeModels } from "@tutao/entities/monitor"
import { usageModelInfo, usageTypeModels } from "@tutao/entities/usage"
import { accountingModelInfo, accountingTypeModels } from "@tutao/entities/accounting"
import { initClientModels } from "../api/common/ClientModelInfoInitializer"
import { loadWasmFromFileOrNetwork } from "../../../platform-kit/utils/WebAssembly"
import { DesktopOauthWindowFacade } from "./DesktopOauthWindowFacade"
import { MigrationSyncEventListener } from "./migration/MigrationSyncEventListener"
import { DesktopMigrationSyncSystemFacade, MigrationInitFolderSyncFactory, MigrationSyncFactory } from "./migration/DesktopMigrationSyncSystemFacade"
import { CertificateProvider } from "./CertificateProvider"
import { CryptoFunctions } from "./CryptoFunctions"
import { AeadFacade } from "../../../platform-kit/crypto/encryption/symmetric/AeadFacade"
import { SymmetricKeyDeriver } from "../../../platform-kit/crypto/encryption/symmetric/SymmetricKeyDeriver"
import { MigrationFetchMethod } from "../api/common/utils/migrationImportUtils/MigrationKnownConfigs"
import { MigrationSyncSession } from "./migration/MigrationSyncSession"
import { createImapSyncSession } from "./migration/imapsync/ImapSyncSession"
import { createGmailSyncSession } from "./migration/gmailsync/GmailSyncSession"
import { createM365SyncSession } from "./migration/m365sync/M365SyncSession"
import { DesktopArchiveDownloaderFacade } from "./DesktopArchiveDownloaderFacade"

mp()

// node (by default) tries to autoselect address family (IPv4 vs IPv6). It does it by trying each address family in
// order.
// For every attempt except for the last it uses `defaultAutoSelectFamilyAttemptTimeout`:
// (see https://beta.docs.nodejs.org/net/Socket#socketconnectoptions-connectlistener).
// With the settings below it will try IPv6 first for 2s, then attempt IPv4 with a regular timeout.
// We try IPv6 first because it's more prone to being broken so we want to try more reliable IPv4 last, will full
// timeout.
dns.setDefaultResultOrder("ipv6first")
net.setDefaultAutoSelectFamilyAttemptTimeout(2000)

setupAssetProtocol(electron)

const TAG = "[DesktopMain]"

type Components = {
	readonly wm: WindowManager
	readonly tfs: TempFs
	readonly sse: TutaSseFacade
	readonly conf: DesktopConfig
	readonly keyStoreFacade: DesktopKeyStoreFacade
	readonly notifier: DesktopNotifier
	readonly sock: Socketeer
	readonly updater: ElectronUpdater
	readonly integrator: DesktopIntegrator
	readonly tray: DesktopTray
	readonly desktopThemeFacade: DesktopThemeFacade
	readonly credentialsEncryption: NativeCredentialsFacade
}

const windowsRegistryFacade = new LazyLoaded(async () => {
	const { WindowsRegistryFacade } = await import("./integration/WindowsRegistryFacade.js")
	return new WindowsRegistryFacade(commandExecutor)
})

const symmetricCipherUtils = new SymmetricCipherUtils(random)
const symmetricCipherFacade = new SymmetricCipherFacade(
	new AesCbcFacade(),
	new AeadFacade(symmetricCipherUtils),
	new SymmetricKeyDeriver(),
	symmetricCipherUtils,
)
const cryptoFns = new CryptoFunctions(random, symmetricCipherUtils, symmetricCipherFacade)
const aes = new Aes(symmetricCipherFacade)
const keyEncryption = new KeyEncryption(symmetricCipherFacade, aes)

const tfs = new TempFs(fs, electron, cryptoFns)
const commandExecutor = new CommandExecutor(child_process)
const desktopUtils = new DesktopUtils(process, tfs, electron, commandExecutor, windowsRegistryFacade)

// Argon2 is already built for the web part, we don't need to have another copy.
const loadArgon2 = (): Promise<Argon2IDExports> => loadWasmFromFileOrNetwork("../argon2.wasm", import.meta.url)
const desktopCrypto = new DesktopNativeCryptoFacade(fs, cryptoFns, tfs, loadArgon2())
const opts = {
	registerAsMailHandler: process.argv.some((arg) => arg === "-r"),
	unregisterAsMailHandler: process.argv.some((arg) => arg === "-u"),
	wasAutoLaunched: process.platform !== "darwin" ? process.argv.some((arg) => arg === "-a") : app.getLoginItemSettings().wasOpenedAtLogin,
}

// In windows, we require elevated permissions in order to be able to register/deregister as a mailto handler, since it requires registry
// modifications. If we don't have admin rights, apparently the easiest way to get them is just to spin up a new instance of the app
// with admin privileges, and then call DesktopUtils.[un]registerAsMailHandler from that instance.
// Tutanota isn't a CLI app, so while this functionality is technically available to users, we don't publicise it as such
if (opts.registerAsMailHandler && opts.unregisterAsMailHandler) {
	console.log("Incompatible options '-r' and '-u'")
	app.exit(1)
} else if (opts.registerAsMailHandler) {
	//register as mailto handler, then quit
	desktopUtils
		.doRegisterMailtoOnWin32WithCurrentUser()
		.then(() => app.exit(0))
		.catch((e) => {
			log.error("there was a problem with registering as default mail app:", e)
			app.exit(1)
		})
} else if (opts.unregisterAsMailHandler) {
	//unregister as mailto handler, then quit
	desktopUtils
		.doUnregisterMailtoOnWin32WithCurrentUser()
		.then(() => app.exit(0))
		.catch((e) => {
			log.error("there was a problem with unregistering as default mail app:", e)
			app.exit(1)
		})
} else {
	createComponents()
		.then(startupInstance)
		.catch((e) => {
			log.error(TAG, "fatal error during startup, no window will be shown:", e)
		})
}

const err: DesktopErrorHandler = new DesktopErrorHandler(desktopUtils)

async function createComponents(): Promise<Components> {
	const en = (await import("../../../ui/translations/en.js")).default
	lang.init(en)
	preselectGnomeLibsecret(electron)
	const secretStorage = new SafeStorageSecretStorage(electron, fs, path)
	const keyStoreFacade = new DesktopKeyStoreFacade(secretStorage, desktopCrypto)
	const configMigrator = new DesktopConfigMigrator(desktopCrypto, keyStoreFacade, electron)
	const conf = new DesktopConfig(configMigrator, keyStoreFacade, desktopCrypto)

	// Fire config loading, don't wait for it
	conf.init(getConfigFile(app.getAppPath(), "package.json", fs), getConfigFile(app.getPath("userData"), "conf.json", fs)).catch((e) => {
		console.error("Could not load config", e)
		process.exit(1)
	})

	// We will eventually need to get the app icon and make a notification factory, though.
	// LazyLoaded is fine for this, since it will likely be done loading by the time any of these need to be made.
	const appIcon = new LazyLoaded(async () => {
		const iconName = await conf.getConst(BuildConfigKey.iconName)
		return desktopUtils.getIconByName(iconName)
	})
	const notificationFactory = new LazyLoaded(() => createNotificationFactory(conf, app))

	const desktopNet = new DesktopNetworkClient()
	const sock = new Socketeer(net, app)
	const tray = new DesktopTray(conf)
	const notifier = new DesktopNotifier(tray, notificationFactory)

	console.log("registering for tuta protocol", process.execPath, app.getAppPath())
	app.setAsDefaultProtocolClient("tuta", process.execPath, [app.getAppPath()])

	const dateProvider = new DefaultDateProvider()

	const apps: Array<NamedClientModel> = [
		{ app: AppNameEnum.Base, clientModel: baseTypeModels, modelInfo: baseModelInfo },
		{ app: "sys", clientModel: sysTypeModels, modelInfo: sysModelInfo },
		{ app: "tutanota", clientModel: tutanotaTypeModels, modelInfo: tutanotaModelInfo },
		{ app: "drive", clientModel: driveTypeModels, modelInfo: driveModelInfo },
		{ app: "storage", clientModel: storageTypeModels, modelInfo: storageModelInfo },
		{ app: "monitor", clientModel: monitorTypeModels, modelInfo: monitorModelInfo },
		{ app: "usage", clientModel: usageTypeModels, modelInfo: usageModelInfo },
		{ app: "accounting", clientModel: accountingTypeModels, modelInfo: accountingModelInfo },
	]
	const clientModelInfo = initClientModels(apps)

	// We need a custom instance pipeline for everything native as we only process them with the client type model
	// When upgrading things in SseFacade and AlarmStorage, we need to deprecate the old clients potentially
	const nativeInstancePipeline = InstancePipeline.newNativeOnly(
		new ClientOnlyTypeModelResolver(clientModelInfo),
		() => {
			// Alarms are always encrypted using session keys by the client and never by the server.
			// That is because, as they need to work offline, they cannot rely on being able to load group keys.
			throw new ProgrammingError("trying to use group keys for alarm encryption")
		},
		symmetricCipherFacade,
		(): InstanceKeyProviderMakerInterface => {
			return {
				async makeInstanceKeyProvider(_: PersistentEntity): Promise<Nullable<InstanceKeyProvider>> {
					return null
				},
			}
		},
		random,
		keyEncryption,
	)
	const sseStorage = new SseStorage(conf)
	const shortcutManager = new LocalShortcutManager()
	const alarmStorage = new DesktopAlarmStorage(conf, desktopCrypto, keyStoreFacade, nativeInstancePipeline, keyEncryption)
	const wm = new WindowManager(conf, tray, notifier, electron, shortcutManager, appIcon)
	const schedulerImpl = new SchedulerImpl(dateProvider, global, global)
	const updater = new ElectronUpdater(conf, wm, notifier, desktopCrypto, app, appIcon, new UpdaterWrapper(), fs, schedulerImpl)
	const credentialsDb = new DesktopCredentialsStorage(makeDbPath("credentials"), app)
	const appPassHandler = new AppPassHandler(desktopCrypto, conf, loadArgon2(), lang, async () => {
		const last = await wm.getLastFocused(true)
		return last.commonNativeFacade
	})
	const keychainManager = new KeychainEncryption(appPassHandler, desktopCrypto, keyStoreFacade)

	const nativeCredentialsFacade = new DesktopNativeCredentialsFacade(desktopCrypto, credentialsDb, keychainManager)

	/** functions to create and delete the physical db file on disk */
	const offlineDbFactory: OfflineDbFactory = {
		async create(userId: string, key: Uint8Array, retry: boolean = true): Promise<SqlCipherFacade> {
			const db = new WorkerSqlCipher(makeDbPath(`offline_${userId}`), true)
			try {
				await db.openDb(userId, key)
			} catch (e) {
				if (!retry) throw e
				log.warn("retrying to create db", userId, e)
				await this.delete(userId)
				return this.create(userId, key, false)
			}
			return db
		},
		async delete(userId: string): Promise<void> {
			log.debug("deleting db for", userId)
			const dbPath = makeDbPath(`offline_${userId}`)
			// force to suppress ENOENT which is not a problem.
			// maxRetries should reduce EBUSY
			await fs.promises.rm(dbPath, { maxRetries: 3, force: true })
		},
	}

	const offlineDbRefCounter = new OfflineDbRefCounter(offlineDbFactory)

	const desktopExportLock = new DesktopExportLock()
	const themeFacade = new DesktopThemeFacade(conf, wm, electron.nativeTheme)
	const alarmScheduler = new AlarmScheduler(dateProvider, schedulerImpl)
	const desktopAlarmScheduler = new DesktopAlarmScheduler(wm, notifier, alarmStorage, alarmScheduler)
	desktopAlarmScheduler.rescheduleAll().catch((e) => {
		log.error("Could not reschedule alarms", e)
		return pushFacade.resetStoredState()
	})
	const webDialogController = new WebDialogController()

	electron.app.on("session-created", async (session) => {
		const updateUrl = await conf.getConst(BuildConfigKey.updateUrl)
		const dictUrl = updateUrl ? updateUrl + "/dictionaries/" : "https://app.tuta.com/desktop/dictionaries/"
		manageDownloadsForSession(session, dictUrl, conf)
		if (process.platform !== "darwin") {
			// This is part of a workaround due to an electron issue with spellcheck
			// Changing the spellcheck language later causes the spellcheck to work
			const spellchecklang = await conf.getVar(DesktopConfigKey.spellcheck)
			wm._setSpellcheckLang(spellchecklang === "fr" ? "en" : "fr")
		}
	})

	// Insert or remove the icon when the 'run in background' setting is changed
	conf.on(DesktopConfigKey.runAsTrayApp, async (value: boolean) => {
		if (value) {
			await tray.create()
			await tray.update(notifier)
		} else {
			tray.destroy()
		}
	})

	tray.setWindowManager(wm)

	const suspensionAwareFetch = makeSuspensionAwareFetch(new restSuspension.SuspensionHandler(globalThis, noOp))

	const notificationHandler = new TutaNotificationHandler(
		wm,
		nativeCredentialsFacade,
		sseStorage,
		notifier,
		desktopAlarmScheduler,
		alarmStorage,
		lang,
		suspensionAwareFetch,
		app.getVersion(),
		nativeInstancePipeline,
	)
	const sseClient = new SseClient(desktopNet, new DesktopSseDelay(), schedulerImpl)
	const sse = new TutaSseFacade(
		sseStorage,
		notificationHandler,
		sseClient,
		alarmStorage,
		desktopAlarmScheduler,
		app.getVersion(),
		suspensionAwareFetch,
		dateProvider,
		nativeInstancePipeline,
	)

	// It should be ok to await this, all we are waiting for is dynamic imports
	const integrator = await getDesktopIntegratorForPlatform(
		electron,
		fs,
		child_process,
		new LazyLoaded(async () => {
			const { WindowsRegistryFacade } = await import("./integration/WindowsRegistryFacade.js")
			return new WindowsRegistryFacade(commandExecutor)
		}),
	)

	const dragIcons = {
		eml: desktopUtils.getIconByName("eml.png"),
		msg: desktopUtils.getIconByName("msg.png"),
	}
	const pushFacade = new DesktopNativePushFacade(sse, desktopAlarmScheduler, alarmStorage, sseStorage, nativeInstancePipeline)
	const settingsFacade = new DesktopSettingsFacade(conf, desktopUtils, integrator, updater, lang)
	const desktopImportFacade = new DesktopMailImportFacade(electron, notifier, lang)

	const dispatcherFactory: DispatcherFactory = (window: ApplicationWindow) => {
		// @ts-ignore
		const logger: Logger = global.logger
		const desktopCommonSystemFacade = new DesktopCommonSystemFacade(window, logger, desktopNet)
		const sqlCipherFacade = new PerWindowSqlCipherFacade(offlineDbRefCounter)
		const mailboxExportPersistence = new MailboxExportPersistence(conf)
		const windowCleanup: WindowCleanup = {
			async onCleanup(userId: Id): Promise<void> {
				desktopExportLock.unlock(userId)
				log.debug(TAG, `closing offline db for userId ${userId}`)
				await sqlCipherFacade.closeDb()
			},
		}
		// re-wrapping it because commonNativeFacade will be re-created after reload to it should be lazy but FileFacade doesn't have to know that
		const progressTracker: Pick<CommonNativeFacade, "downloadProgress" | "uploadProgress"> = {
			async downloadProgress(fileId: string, bytes: number) {
				await window.commonNativeFacade.downloadProgress(fileId, bytes)
			},
			async uploadProgress(fileId: string, bytes: number) {
				await window.commonNativeFacade.uploadProgress(fileId, bytes)
			},
		}
		const certificateProvider = new CertificateProvider(commandExecutor)
		const createMigrationSync = (fetchMethod: MigrationFetchMethod, listener: MigrationSyncEventListener): MigrationSyncSession => {
			switch (fetchMethod) {
				case MigrationFetchMethod.GraphApi:
					return createM365SyncSession(listener)
				case MigrationFetchMethod.GoogleApi:
					return createGmailSyncSession(listener)
				case MigrationFetchMethod.Imap:
					return createImapSyncSession(listener, certificateProvider)
			}
		}
		const migrationSyncFactory: MigrationSyncFactory = (migrationSyncId: IdTuple, fetchMethod: MigrationFetchMethod) => {
			const wrappedListener: MigrationSyncEventListener = {
				onMultipleMails: async (mails, type) => await window.migrationSyncFacade.onMultipleMails(migrationSyncId, mails, type),
				onMailbox: async (mb, type) => await window.migrationSyncFacade.onMailbox(migrationSyncId, mb, type),
				onMailboxStatus: async (stat) => await window.migrationSyncFacade.onMailboxStatus(migrationSyncId, stat),
				onPostpone: async (until) => await window.migrationSyncFacade.onPostpone(migrationSyncId, until),
				onFinish: async () => await window.migrationSyncFacade.onFinish(migrationSyncId),
				onError: async (err) => await window.migrationSyncFacade.onError(migrationSyncId, err),
			}
			return createMigrationSync(fetchMethod, wrappedListener)
		}
		const migrationInitFolderSyncFactory: MigrationInitFolderSyncFactory = (fetchMethod: MigrationFetchMethod) => {
			const noopListener = {
				onMultipleMails: async () => {},
				onMailbox: async () => {},
				onMailboxStatus: async () => {},
				onPostpone: async () => {},
				onFinish: async () => {},
				onError: async () => {},
			}
			return createMigrationSync(fetchMethod, noopListener)
		}
		const dispatcher = new DesktopGlobalDispatcher(
			new DesktopArchiveDownloaderFacade(customFetch, sqlCipherFacade),
			desktopCommonSystemFacade,
			new DesktopDesktopSystemFacade(wm, window, sock),
			new DesktopExportFacade(tfs, electron, conf, window, dragIcons, mailboxExportPersistence, fs, dateProvider, desktopExportLock),
			new DesktopExternalCalendarFacade(electron.app.userAgentFallback),
			new DesktopFileFacade(window, conf, dateProvider, customFetch, electron, tfs, fs, path, commandExecutor, process, progressTracker),
			new DesktopInterWindowEventFacade(window, wm),
			new DesktopMigrationSyncSystemFacade(migrationSyncFactory, migrationInitFolderSyncFactory),
			nativeCredentialsFacade,
			desktopCrypto,
			new DesktopFileMailSourceFacade(),
			desktopImportFacade,
			pushFacade,
			new DesktopOauthWindowFacade(electron, path, shortcutManager),
			new DesktopSearchTextInAppFacade(window),
			settingsFacade,
			sqlCipherFacade,
			themeFacade,
			new DesktopWebauthnFacade(window, webDialogController),
		)
		return { desktopCommonSystemFacade, windowCleanup, dispatcher }
	}

	const facadeHandlerFactory = (window: ApplicationWindow): FacadeHandler => {
		return exposeLocalDelayed<DelayedImpls<ExposedNativeInterface>, "facade">({
			postLoginActions: lazyMemoized(async () => new DesktopPostLoginActions(wm, err, notifier, window.id)),
		})
	}

	const remoteBridge = new RemoteBridge(dispatcherFactory, facadeHandlerFactory)

	const contextMenu = new DesktopContextMenu(electron, wm)
	wm.lateInit(contextMenu, themeFacade, remoteBridge)
	log.debug("version:  ", app.getVersion())
	return {
		wm,
		tfs,
		sse,
		conf,
		keyStoreFacade: keyStoreFacade,
		sock,
		notifier,
		updater,
		integrator,
		tray,
		desktopThemeFacade: themeFacade,
		credentialsEncryption: nativeCredentialsFacade,
	}
}

async function startupInstance(components: Components) {
	const { wm, sse, tfs, notifier } = components
	if (!(await desktopUtils.cleanupOldInstance())) return
	sse.connect().catch((e) => log.warn("unable to start sse client", e))
	// The second-instance event fires when we call app.requestSingleInstanceLock inside DesktopUtils.makeSingleInstance
	app.on("second-instance", async (_ev, args) => {
		desktopUtils.handleSecondInstance(wm, notifier, args)
	})
	app.on("open-url", (e, url) => {
		// MacOS mailto handling
		e.preventDefault()

		if (url.startsWith("mailto:")) {
			app.whenReady().then(() => desktopUtils.handleMailto(wm, url))
		}
	})
	// macOS passes opened files here and not as command line arguments
	app.on("open-file", (e, path) => {
		e.preventDefault()
		if (!path.toLowerCase().endsWith(".eml")) return
		app.whenReady().then(() => desktopUtils.openEmlFiles(wm, [path]))
	})
	app.on("will-quit", () => tfs.clear())
	await app.whenReady()
	await onAppReady(components)
}

async function onAppReady(components: Components) {
	// This listener is fired off only sometimes, presumably when the OS is not too busy?
	electron.powerMonitor.on("resume", () => {
		log.debug("resume from suspend, resetting net agent")
		netAgent.reset()
	})
	const { wm, keyStoreFacade, conf } = components
	err.init(wm)
	// We await for it to not open any windows on top of keychain dialogs
	await unlockDeviceKeychain(keyStoreFacade, wm, conf, desktopUtils)
	app.on("window-all-closed", async () => {
		if (!(await conf.getVar(DesktopConfigKey.runAsTrayApp))) {
			app.quit()
		}
	})
	// only create a window if there are none (may already have created one, e.g. for mailto handling)
	// also don't show the window when we're an autolaunched tray app
	// when we were started to read .eml files we don't need a window for the mailbox, it is created when needed
	await desktopUtils.openEmlFiles(wm, desktopUtils.emlArgs)
	const w = desktopUtils.emlArgs.length > 0 ? null : await wm.getLastFocused(!((await conf.getVar(DesktopConfigKey.runAsTrayApp)) && opts.wasAutoLaunched))
	log.debug("default mailto handler:", app.isDefaultProtocolClient("mailto"))
	if (w != null && process.env.ELECTRON_START_WITH_DEV_TOOLS === "true") {
		w._browserWindow.webContents.openDevTools({ mode: "detach" })
	}
	await main(components)
}

async function main(components: Components) {
	const { tray, notifier, sock, wm, updater, integrator, desktopThemeFacade } = components
	tray.update(notifier)

	desktopThemeFacade.init()

	if (process.argv.indexOf("-s") !== -1) {
		sock.startServer()
	}

	log.debug("Webapp ready")
	app.on("activate", () => {
		// macOS
		// this is fired for almost every interaction and on launch
		// so set listener later to avoid the call on launch
		wm.getLastFocused(true)
		tray.clearBadge()
	})
	notifier.start(2000)
	updater.start()
	integrator.runIntegration(wm)
	await desktopUtils.handleMailto(components.wm)
}

function manageDownloadsForSession(session: Session, dictUrl: string, conf: DesktopConfig) {
	log.debug(TAG, "getting dictionaries from:", dictUrl)
	session.setSpellCheckerDictionaryDownloadURL(dictUrl)
	session
		.removeAllListeners("spellcheck-dictionary-download-failure")
		.on("spellcheck-dictionary-initialized", (_ev, lcode) => {
			// This is part of a workaround due to an electron issue with spellcheck
			// The spellcheck language is set to a different language at startup, and then here it is switched to the correct language
			conf.getVar(DesktopConfigKey.spellcheck).then((l) => {
				if (lcode !== l) {
					session.setSpellCheckerLanguages(l === "" ? [] : [l])
				}
			})
			log.debug(TAG, "spellcheck-dictionary-initialized", lcode)
		})
		.on("spellcheck-dictionary-download-begin", (_ev, lcode) => log.debug(TAG, "spellcheck-dictionary-download-begin", lcode))
		.on("spellcheck-dictionary-download-success", (_ev, lcode) => log.debug(TAG, "spellcheck-dictionary-download-success", lcode))
		.on("spellcheck-dictionary-download-failure", (_ev, lcode) => log.debug(TAG, "spellcheck-dictionary-download-failure", lcode))
}

async function unlockDeviceKeychain(keyStoreFacade: DesktopKeyStoreFacade, wm: WindowManager, conf: DesktopConfig, utils: DesktopUtils) {
	await keyStoreFacade.getDeviceKey().catch(async () => {
		const { response } = await electron.dialog.showMessageBox({
			type: "error",
			title: "Tuta",
			message: lang.getTranslation("secretStorageError_msg", { "{url}": InfoLink.SecretStorage }).text,
			buttons: [lang.getTranslation("continue_action").text, lang.getTranslation("clearLocalData_action").text, lang.getTranslation("quit_action").text],
			defaultId: 2,
			cancelId: 0,
		})
		switch (response) {
			case 0:
				break
			case 1:
				for (const window of wm.getAll()) {
					log.debug("Closing window ", window.id)
					// ideally we would destroy the window, but it leads to obscure segfaults
					await window.close()
				}

				log.debug("Deleting conf")
				await conf.delete()
				log.debug("Invalidating keychain")
				await keyStoreFacade.invalidateKeychain()
				log.debug("Quitting app")
				log.debug("App exited")
				utils.exit()
				break
			case 2:
				utils.exit()
				break
			default:
				throw new ProgrammingError("Invalid choice")
		}
	})
}
