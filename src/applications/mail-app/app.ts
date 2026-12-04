import { AppType, DomainConfig, EnvProvider, FeatureType, NEXTCLOUD_PREFIX, PaymentSetup, ProgrammingError, SessionType } from "../../platform-kit/app-env"
import m from "mithril"
import Mithril, { Children, ClassComponent, Component, RouteDefs, RouteResolver, Vnode, VnodeDOM } from "mithril"
import { lang, languageCodeToTag, languages } from "../../ui/utils/LanguageViewModel.js"
import { root } from "../../ui/base/RootView.js"
import { assertNotNull, isSessionStorageAvailable } from "../../platform-kit/utils"
import { windowFacade } from "../common/misc/WindowFacade.js"
import { Styles } from "../../ui/styles.js"
import { deviceConfig } from "../common/misc/DeviceConfig.js"
import { Logger, replaceNativeLogger } from "../common/api/common/Logger.js"
import { applicationPaths } from "./ApplicationPaths.js"
import { LoginView, LoginViewAttrs } from "../common/login/LoginView.js"
import { LoginViewModel } from "../common/login/LoginViewModel.js"
import { TerminationView, TerminationViewAttrs } from "../common/termination/TerminationView.js"
import { TerminationViewModel } from "../common/termination/TerminationViewModel.js"
import { MobileWebauthnAttrs, MobileWebauthnView } from "../common/login/MobileWebauthnView.js"
import { BrowserWebauthn } from "../common/misc/2fa/webauthn/BrowserWebauthn.js"
import { CalendarView, CalendarViewAttrs } from "../calendar-app/calendar/view/CalendarView.js"
import { DrawerMenuAttrs } from "../common/gui/nav/DrawerMenu.js"
import { MailView, MailViewAttrs, MailViewCache } from "./mail/view/MailView.js"
import { ContactView, ContactViewAttrs } from "./contacts/view/ContactView.js"
import { SettingsView } from "./settings/SettingsView.js"
import { TopLevelAttrs, TopLevelView } from "../../ui/base/TopLevelView.js"
import { AppHeaderAttrs } from "../../ui/Header.js"
import { CalendarViewModel } from "../calendar-app/calendar/view/CalendarViewModel.js"
import { ExternalLoginView, ExternalLoginViewAttrs, ExternalLoginViewModel } from "./mail/view/ExternalLoginView.js"
import { LoginController } from "../common/api/main/LoginController.js"
import { MailViewModel } from "./mail/view/MailViewModel.js"
import { ContactViewModel } from "./contacts/view/ContactViewModel.js"
import { ContactListViewModel } from "./contacts/view/ContactListViewModel.js"
import { SettingsViewAttrs } from "../common/settings/Interfaces.js"
import { disableErrorHandlingDuringLogout, handleUncaughtError } from "../common/misc/ErrorHandler.js"
import { UndoModel } from "./UndoModel"
import { CommonLocator } from "../common/api/main/CommonLocator"
import { DriveView, DriveViewAttrs } from "../drive-app/drive/view/DriveView"
import { DriveViewModel } from "../drive-app/drive/view/DriveViewModel"
import { PartnerView, PartnerViewAttrs } from "../common/partner/PartnerView"
import type { DriveFilePicker } from "../drive-app/drive/view/DriveFilePicker"
import { ClientDetector } from "../../platform-kit/app-env/boot/ClientDetector"
import { initUiSingletons, MakeViewResolverOptions } from "../common/app-common"
import { AppNameEnum } from "@tutao/meta"
import { baseModelInfo, baseTypeModels } from "@tutao/entities/base"
import { sysModelInfo, sysTypeModels } from "@tutao/entities/sys"
import { Contact, tutanotaModelInfo, tutanotaTypeModels } from "@tutao/entities/tutanota"
import { DriveFile, driveModelInfo, driveTypeModels } from "@tutao/entities/drive"
import { storageModelInfo, storageTypeModels } from "@tutao/entities/storage"
import { monitorModelInfo, monitorTypeModels } from "@tutao/entities/monitor"
import { usageModelInfo, usageTypeModels } from "@tutao/entities/usage"
import { accountingModelInfo, accountingTypeModels } from "@tutao/entities/accounting"
import type { NamedClientModel } from "@tutao/instance-pipeline"
import { initClientModels } from "../common/api/common/ClientModelInfoInitializer"
import { CacheMode, DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS } from "../../platform-kit/instance-pipeline/RestClientOptions"
import { RevocationView, RevocationViewAttrs } from "../common/revocation/RevocationView"
import { RevocationViewModel } from "../common/revocation/RevocationViewModel"
import { MailSearchView, MailSearchViewAttrs } from "./search/view/MailSearchView"
import { MailSearchViewModel } from "./search/view/MailSearchViewModel"
import { ContactSearchView, ContactSearchViewAttrs } from "./search/view/ContactSearchView"
import { ContactSearchViewModel } from "./search/view/ContactSearchViewModel"
import { CalendarSearchView, CalendarSearchViewAttrs } from "../calendar-app/calendar/search/view/CalendarSearchView"
import { CalendarSearchViewModel } from "../calendar-app/calendar/search/view/CalendarSearchViewModel"
import { DriveSearchView, DriveSearchViewAttrs } from "../drive-app/search/view/DriveSearchView"
import { DriveSearchViewModel } from "../drive-app/search/view/DriveSearchViewModel"
import { FolderItem } from "../drive-app/drive/view/DriveUtils"
import { KeyManager } from "../../ui/utils/KeyManager"
import { PickedDestinationAction } from "../drive-app/drive/view/DriveItemPicker"
import { MigrationPreLogoutAction } from "./mail/migration/MigrationPreLogoutAction"
import { DriveFileShareView, DriveFileShareViewAttrs } from "../drive-app/drive/view/DriveFileShareView"
import { DataFile } from "../../entities/tutanota/Utils"

EnvProvider.assertMainOrNodeBoot()
EnvProvider.bootFinished()

// Since it is not easy to migrate app.tutanota.com to app.tuta.com because 2FA data is stored in each domain,
// we dynamically insert a noindex tag that can still be read by Google's crawler.
if (window.location.hostname.includes("tutanota")) {
	const metaRobotsEl = document.createElement("meta")
	metaRobotsEl.name = "robots"
	metaRobotsEl.content = "noindex"
	document.head.appendChild(metaRobotsEl)
}

const urlQueryParams = m.parseQueryString(location.search) as Record<string, string>

if (isSessionStorageAvailable()) {
	const reloadArgs = sessionStorage.getItem("reloadArgs")
	if (reloadArgs) {
		const args = JSON.parse(reloadArgs) as Record<string, string>
		sessionStorage.removeItem("reloadArgs")
		for (const [k, v] of Object.entries(args)) {
			if (v != null && urlQueryParams[k] == null) {
				urlQueryParams[k] = v
			}
		}
	}
}

assignEnvPlatformId(urlQueryParams)
assignEnvPaymentSetup(urlQueryParams)
replaceNativeLogger(window, new Logger())

let currentView: Component<unknown> | null = null
window.tutao = {
	client: ClientDetector.get(),
	m,
	lang,
	root,
	currentView,
	locator: null,
}

ClientDetector.get().init(navigator.userAgent, navigator.platform, AppType.Mail)

if (EnvProvider.get().isBrowser() && !ClientDetector.get().webassembly()) {
	const webAssemblyError = new Error()
	webAssemblyError.name = "NoWASMSupport"
	throw webAssemblyError
}

if (!ClientDetector.get().isSupported()) {
	throw new Error("Unsupported")
}

// Setup exception handling after checking for client support, because in android the Error is caught by the unhandled rejection handler
// and then the "Update WebView" message will never be show
// we still want to do this ASAP so we can handle other errors
setupExceptionHandling()

const startRoute = getStartUrl(urlQueryParams)
const nextCloudPrefix = EnvProvider.get().isNextCloudPlugin() ? NEXTCLOUD_PREFIX : ""
history.replaceState(null, "", nextCloudPrefix + startRoute)

registerForMailto()

import("../../ui/translations/en.js")
	.then((en) => lang.init(en.default))
	.then(async () => {
		// do this after lang initialized

		const { initCommonLocator } = await import("../common/api/main/CommonLocator.js")
		const { mailLocator } = await import("./mailLocator.js")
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
		let shadowRoot: ShadowRoot | null = null
		if (EnvProvider.get().isNextCloudPlugin()) {
			const htmlContainer = assertNotNull(document.getElementById("nextcloud-tutamail"))
			const appRoot = assertNotNull(htmlContainer.getAttribute("app-root"))
			const prefix = new URL(appRoot).pathname.split("/")[1]
			EnvProvider.get().env.shadowDomAppRoot = `/${prefix}/tutamail/js`
			shadowRoot = htmlContainer.attachShadow({ mode: "open" })
		}

		await mailLocator.init(initClientModels(apps))
		initCommonLocator(mailLocator)
		await initUiSingletons(windowFacade, mailLocator.themeController)

		const { setupNavShortcuts } = await import("../common/misc/NavShortcuts.js")
		setupNavShortcuts({ quickActionsModel: () => mailLocator.quickActionsModel(), logins: mailLocator.logins })

		const { BottomNav } = await import("./gui/BottomNav.js")

		// this needs to stay after client.init
		windowFacade.init(mailLocator.logins, mailLocator.connectivityModel)
		if (EnvProvider.get().isDesktop()) {
			import("../common/native/UpdatePrompt.js").then(({ registerForUpdates }) => registerForUpdates(mailLocator.desktopSettingsFacade))
		}

		const userLanguage = deviceConfig.getLanguage() && languages.find((l) => l.code === deviceConfig.getLanguage())

		if (userLanguage) {
			const language = {
				code: userLanguage.code,
				languageTag: languageCodeToTag(userLanguage.code),
			}
			lang.setLanguage(language).catch((e) => {
				console.error("Failed to fetch translation: " + userLanguage.code, e)
			})

			if (EnvProvider.get().isDesktop()) {
				mailLocator.desktopSettingsFacade.changeLanguage(language.code, language.languageTag)
			}
		}

		mailLocator.logins.addPostLoginAction(() => mailLocator.postLoginActions())
		mailLocator.logins.addPostLoginAction(async () => {
			const { setupCalendarModels } = await import("../calendar-app/calendar/login/SetupCalendarModels.js")
			return await setupCalendarModels(
				mailLocator.calendarModel,
				mailLocator.entityClient,
				mailLocator.calendarEventUpdateCoordinator,
				mailLocator.syncTracker,
			)
		})
		mailLocator.logins.addPostLoginAction(async () => {
			return {
				async onPartialLoginSuccess({ sessionType }) {
					if (sessionType === SessionType.Temporary) {
						return
					}
					if (EnvProvider.get().isApp()) {
						mailLocator.fileApp.clearFileData().catch((e) => console.log("Failed to clean file data", e))
						const syncManager = mailLocator.nativeContactsSyncManager()
						if (syncManager.isEnabled() && EnvProvider.get().isIOSApp()) {
							const canSync = await syncManager.canSync()
							if (!canSync) {
								await syncManager.disableSync()
							}
						}
						syncManager.syncContacts()
					}
					await mailLocator.mailboxModel.init()
					await mailLocator.mailModel.init()
					await (await mailLocator.inboxRuleModel()).init()
				},
				async onFullLoginSuccess({ sessionType }) {
					if (sessionType === SessionType.Temporary) {
						return
					}
					// We might have outdated Customer features, force reload the customer to make sure the customizations are up-to-date
					if (!EnvProvider.get().isBrowser() && !EnvProvider.get().isAdminClient()) {
						await mailLocator.logins.loadCustomizations(CacheMode.WriteOnly)
						m.redraw()
					}

					if (mailLocator.mailModel.canManageLabels() && !mailLocator.logins.getUserController().props.defaultLabelCreated) {
						const { TutanotaPropertiesTypeRef } = await import("@tutao/entities/tutanota")
						const reloadTutanotaProperties = await mailLocator.entityClient.loadRoot(
							TutanotaPropertiesTypeRef,
							mailLocator.logins.getUserController().user.userGroup.group,
							{ ...DEFAULT_ENTITY_RESTCLIENT_LOAD_OPTIONS, cacheMode: CacheMode.WriteOnly },
						)

						if (!reloadTutanotaProperties.defaultLabelCreated) {
							const mailboxDetail = await mailLocator.mailboxModel.getMailboxDetails()

							mailLocator.mailFacade
								.createLabel(assertNotNull(mailboxDetail[0].mailbox._ownerGroup), {
									name: lang.get("importantLabel_label"),
									color: "#FEDC59",
								})
								.then(() => {
									mailLocator.logins.getUserController().props.defaultLabelCreated = true
									mailLocator.entityClient.update(mailLocator.logins.getUserController().props)
								})
						}
					}
				},
			}
		})
		mailLocator.logins.addPostLoginAction(async () => {
			return {
				async onFullLoginSuccess() {},
				async onPartialLoginSuccess() {
					if (mailLocator.logins.isInternalUserLoggedIn()) {
						mailLocator.quickActionsModel().then((model) => {
							model.register(async () => {
								const { quickMailActions } = await import("./mail/model/MailQuickActions.js")
								return quickMailActions(mailLocator.mailboxModel, mailLocator.mailModel, mailLocator.logins, mailLocator.throttledRouter())
							})
							model.register(async () => {
								const { quickCalendarActions } = await import("../calendar-app/calendar/view/CalendarQuickActions.js")
								const factory: CommonLocator["calendarEventModel"] = mailLocator.calendarEventModel.bind(mailLocator)
								return quickCalendarActions(
									mailLocator.throttledRouter(),
									mailLocator.mailboxModel,
									await mailLocator.calendarModel(),
									mailLocator.logins,
									factory,
								)
							})
							model.register(async () => {
								const { quickContactsActions } = await import("./contacts/ContactsQuickActions.js")
								return quickContactsActions(mailLocator.contactModel, mailLocator.throttledRouter(), mailLocator.entityClient)
							})
							if (mailLocator.logins.isEnabled(FeatureType.DriveInternalBeta)) {
								model.register(async () => {
									const { quickDriveActions } = await import("../drive-app/drive/model/DriveQuickActions.js")
									return quickDriveActions(
										mailLocator.throttledRouter(),
										await mailLocator.driveViewModel(),
										await mailLocator.driveFilePicker(),
									)
								})
							}
							model.register(async () => {
								const { quickSettingsActions } = await import("../common/settings/SettingsQuickActions.js")
								return quickSettingsActions(mailLocator.throttledRouter(), mailLocator.logins)
							})
						})
					}
				},
			}
		})

		if (!EnvProvider.get().isBrowser() && !EnvProvider.get().isAdminClient()) {
			mailLocator.logins.addPostLoginAction(async () => {
				const { CalendarPostLoginAction } = await import("../common/offline/CalendarPostLoginAction.js")
				return new CalendarPostLoginAction(
					await mailLocator.calendarModel(),
					mailLocator.entityClient,
					mailLocator.progressTracker,
					mailLocator.logins,
					mailLocator.syncTracker,
				)
			})
			mailLocator.logins.addPostLoginAction(async () => {
				const { MailIndexerPostLoginAction } = await import("./search/model/MailIndexerPostLoginAction.js")
				return new MailIndexerPostLoginAction(mailLocator.indexerFacade, mailLocator.syncTracker)
			})
			mailLocator.logins.addPostLoginAction(async () => {
				const { RegisterPushServicePostLoginAction } = await import("../common/native/RegisterPushServicePostLoginAction.js")
				return new RegisterPushServicePostLoginAction(deviceConfig, mailLocator.pushService)
			})
		}

		mailLocator.logins.addPostLoginAction(async () => {
			const { CustomSignatureMigrationPostLoginAction } = await import("./mail/signature/CustomSignatureMigrationPostLoginAction.js")
			return new CustomSignatureMigrationPostLoginAction(mailLocator.logins, mailLocator.entityClient)
		})
		mailLocator.logins.addPostLoginAction(async () => {
			const { SpamClassificationPostLoginAction } = await import("./mail/model/SpamClassificationPostLoginAction.js")
			return new SpamClassificationPostLoginAction(mailLocator.spamClassifier, mailLocator.customerFacade, mailLocator.syncTracker)
		})

		if (EnvProvider.get().isDesktop()) {
			mailLocator.logins.addPostLoginAction(async () => {
				const { MigrationPostLoginAction } = await import("./mail/migration/MigrationPostLoginAction")
				return new MigrationPostLoginAction(
					mailLocator.getMailboxMigrationController(),
					mailLocator.customerFacade,
					mailLocator.entityClient,
					mailLocator.syncTracker,
				)
			})
			mailLocator.logins.addPreLogoutAction(async () => {
				const { MigrationPreLogoutAction } = await import("./mail/migration/MigrationPreLogoutAction")
				return new MigrationPreLogoutAction(mailLocator.getMailboxMigrationController())
			})
		}

		mailLocator.logins.addPostLoginAction(async () => {
			const { OpenLocallySavedDraftAction } = await import("./mail/editor/OpenLocallySavedDraftAction.js")
			const { newMailEditorFromLocalDraftData } = await import("./mail/editor/MailEditor.js")
			const { createEditDraftDialog } = await import("./mail/view/MailViewerUtils.js")
			const { AttachmentDownloader } = await import("./mail/view/MailGuiUtils.js")
			const fileApp = EnvProvider.get().isBrowser() ? null : mailLocator.fileApp
			const driveModel = await mailLocator.driveModel()
			return new OpenLocallySavedDraftAction(
				mailLocator.autosaveFacade,
				mailLocator.mailboxModel,
				new AttachmentDownloader(mailLocator.fileController, fileApp, mailLocator.transferProgressDispatcher, driveModel, (action) =>
					mailLocator.showDriveDestinationPickerDialog(action),
				),
				mailLocator.entityClient,
				{
					newMailEditorFromLocalDraftData,
					createEditDraftDialog,
					mailViewerViewModelFactory: () => mailLocator.mailViewerViewModelFactory(),
				},
			)
		})

		if (EnvProvider.get().isDesktop()) {
			mailLocator.logins.addPostLoginAction(async () => {
				return {
					onPartialLoginSuccess: async () => {},
					onFullLoginSuccess: async (event) => {
						// not a temporary aka signup login
						if (event.sessionType === SessionType.Persistent) {
							const controller = await mailLocator.mailExportController()
							controller.resumeIfNeeded()
						}
					},
				}
			})
		}

		Styles.get().init(mailLocator.themeController, shadowRoot)
		KeyManager.get().initializeKeydownEventListener(shadowRoot)

		const contactViewResolver = makeViewResolver<
			ContactViewAttrs,
			ContactView,
			{
				drawerAttrsFactory: () => DrawerMenuAttrs
				header: AppHeaderAttrs
				contactViewModel: ContactViewModel
				contactListViewModel: ContactListViewModel
			}
		>(
			{
				prepareRoute: async () => {
					const { ContactView } = await import("./contacts/view/ContactView.js")
					const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
					return {
						component: ContactView,
						cache: {
							drawerAttrsFactory,
							header: await mailLocator.appHeaderAttrs(),
							contactViewModel: await mailLocator.contactViewModel(),
							contactListViewModel: await mailLocator.contactListViewModel(),
						},
					}
				},
				prepareAttrs: (cache) => ({
					drawerAttrs: cache.drawerAttrsFactory(),
					header: cache.header,
					contactViewModel: cache.contactViewModel,
					contactListViewModel: cache.contactListViewModel,
				}),
			},
			mailLocator.logins,
		)

		const { makeSignupViewResolver } = await import("../common/signup/SignupViewResolver.js")

		const sendDriveFileViaMail =
			EnvProvider.get().isDesktop() || EnvProvider.get().isWebClient()
				? async (file: DriveFile) => {
						const { newMailEditorForDriveFiles } = await import("./mail/editor/MailEditor.js")
						const editor = await newMailEditorForDriveFiles(
							mailLocator.mailboxModel,
							mailLocator.fileController,
							mailLocator.transferProgressDispatcher,
							file,
						)
						editor?.show()
					}
				: null

		const paths = applicationPaths({
			login: makeViewResolver<LoginViewAttrs, LoginView, { makeViewModel: () => LoginViewModel }>(
				{
					prepareRoute: async () => {
						const migrator = await mailLocator.credentialFormatMigrator()
						await migrator.migrate()

						const { LoginView } = await import("../common/login/LoginView.js")
						const makeViewModel = await mailLocator.loginViewModelFactory()
						return {
							component: LoginView,
							cache: {
								makeViewModel,
							},
						}
					},
					prepareAttrs: ({ makeViewModel }) => ({ targetPath: "/mail", makeViewModel }),
					requireLogin: false,
				},
				mailLocator.logins,
			),
			termination: makeViewResolver<
				TerminationViewAttrs,
				TerminationView,
				{
					makeViewModel: () => TerminationViewModel
					header: AppHeaderAttrs
				}
			>(
				{
					prepareRoute: async () => {
						const { TerminationViewModel } = await import("../common/termination/TerminationViewModel.js")
						const { TerminationView } = await import("../common/termination/TerminationView.js")
						return {
							component: TerminationView,
							cache: {
								makeViewModel: () =>
									new TerminationViewModel(
										mailLocator.logins,
										mailLocator.secondFactorHandler,
										mailLocator.serviceExecutor,
										mailLocator.entityClient,
									),
								header: await mailLocator.appHeaderAttrs(),
							},
						}
					},
					prepareAttrs: ({ makeViewModel, header }) => ({ makeViewModel, header }),
					requireLogin: false,
				},
				mailLocator.logins,
			),
			revocation: makeViewResolver<
				RevocationViewAttrs,
				RevocationView,
				{
					makeViewModel: () => RevocationViewModel
					header: AppHeaderAttrs
				}
			>(
				{
					prepareRoute: async () => {
						const { RevocationViewModel } = await import("../common/revocation/RevocationViewModel.js")
						const { RevocationView } = await import("../common/revocation/RevocationView.js")
						return {
							component: RevocationView,
							cache: {
								makeViewModel: () =>
									new RevocationViewModel(
										mailLocator.logins,
										mailLocator.secondFactorHandler,
										mailLocator.serviceExecutor,
										mailLocator.entityClient,
									),
								header: await mailLocator.appHeaderAttrs(),
							},
						}
					},
					prepareAttrs: ({ makeViewModel, header }) => ({ makeViewModel, header }),
					requireLogin: false,
				},
				mailLocator.logins,
			),
			contact: contactViewResolver,
			contactList: contactViewResolver,
			externalLogin: makeViewResolver<
				ExternalLoginViewAttrs,
				ExternalLoginView,
				{
					header: AppHeaderAttrs
					makeViewModel: () => ExternalLoginViewModel
				}
			>(
				{
					prepareRoute: async () => {
						const { ExternalLoginView } = await import("./mail/view/ExternalLoginView.js")
						const makeViewModel = await mailLocator.externalLoginViewModelFactory()
						return {
							component: ExternalLoginView,
							cache: { header: await mailLocator.appHeaderAttrs(), makeViewModel },
						}
					},
					prepareAttrs: ({ header, makeViewModel }) => ({ header, viewModelFactory: makeViewModel }),
					requireLogin: false,
				},
				mailLocator.logins,
			),
			mail: makeViewResolver<
				MailViewAttrs,
				MailView,
				{
					drawerAttrsFactory: () => DrawerMenuAttrs
					cache: MailViewCache
					header: AppHeaderAttrs
					mailViewModel: MailViewModel
					undoModel: UndoModel
				}
			>(
				{
					prepareRoute: async (previousCache) => {
						const { MailView } = await import("./mail/view/MailView.js")
						return {
							component: MailView,
							cache: previousCache ?? {
								drawerAttrsFactory: await mailLocator.drawerAttrsFactory(),
								cache: {
									mailList: null,
									selectedFolder: null,
									conversationViewModel: null,
									conversationViewPreference: null,
								},
								header: await mailLocator.appHeaderAttrs(),
								mailViewModel: await mailLocator.mailViewModel(),
								undoModel: await mailLocator.undoModel(),
							},
						}
					},
					prepareAttrs: ({ drawerAttrsFactory, cache, header, mailViewModel, undoModel }) => ({
						drawerAttrs: drawerAttrsFactory(),
						cache,
						header,
						desktopSystemFacade: mailLocator.desktopSystemFacade,
						mailViewModel,
						undoModel,
					}),
				},
				mailLocator.logins,
			),
			settings: makeViewResolver<
				SettingsViewAttrs,
				SettingsView,
				{
					drawerAttrsFactory: () => DrawerMenuAttrs
					header: AppHeaderAttrs
				}
			>(
				{
					prepareRoute: async () => {
						const { SettingsView } = await import("./settings/SettingsView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						return {
							component: SettingsView,
							cache: {
								drawerAttrsFactory,
								header: await mailLocator.appHeaderAttrs(),
							},
						}
					},
					prepareAttrs: (cache) => ({
						drawerAttrs: cache.drawerAttrsFactory(),
						header: cache.header,
						logins: mailLocator.logins,
					}),
				},
				mailLocator.logins,
			),
			mailSearch: makeViewResolver<
				MailSearchViewAttrs,
				MailSearchView,
				{
					undoModel: UndoModel
					drawerAttrsFactory: () => DrawerMenuAttrs
					header: AppHeaderAttrs
					makeViewModel: () => MailSearchViewModel
				}
			>(
				{
					prepareRoute: async () => {
						const { MailSearchView } = await import("./search/view/MailSearchView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						const undoModel = await mailLocator.undoModel()
						const makeViewModel = await mailLocator.mailSearchViewModelFactory()
						return {
							component: MailSearchView,
							cache: {
								undoModel,
								drawerAttrsFactory,
								header: await mailLocator.appHeaderAttrs(),
								makeViewModel,
							},
						}
					},
					prepareAttrs: (cache) => {
						return {
							contactModel: mailLocator.contactModel,
							undoModel: cache.undoModel,
							header: cache.header,
							drawerAttrs: cache.drawerAttrsFactory(),
							makeViewModel: cache.makeViewModel,
						}
					},
				},
				mailLocator.logins,
			),
			contactSearch: makeViewResolver<
				ContactSearchViewAttrs,
				ContactSearchView,
				{ drawerAttrsFactory: () => DrawerMenuAttrs; header: AppHeaderAttrs; makeViewModel: () => ContactSearchViewModel }
			>(
				{
					prepareRoute: async () => {
						const { ContactSearchView } = await import("./search/view/ContactSearchView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						const makeViewModel = await mailLocator.contactSearchViewModelFactory()
						return {
							component: ContactSearchView,
							cache: {
								drawerAttrsFactory,
								header: await mailLocator.appHeaderAttrs(),
								makeViewModel: makeViewModel,
							},
						}
					},
					prepareAttrs: (cache) => {
						return {
							makeViewModel: cache.makeViewModel,
							header: cache.header,
							drawerAttrs: cache.drawerAttrsFactory(),
						}
					},
				},
				mailLocator.logins,
			),
			calendarSearch: makeViewResolver<
				CalendarSearchViewAttrs,
				CalendarSearchView,
				{ header: AppHeaderAttrs; drawerAttrsFactory: () => DrawerMenuAttrs; makeViewModel: () => CalendarSearchViewModel }
			>(
				{
					prepareRoute: async () => {
						const { CalendarSearchView } = await import("../calendar-app/calendar/search/view/CalendarSearchView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						const makeViewModel = await mailLocator.calendarSearchViewModelFactory()
						return {
							component: CalendarSearchView,
							cache: {
								header: await mailLocator.appHeaderAttrs(),
								drawerAttrsFactory,
								makeViewModel,
							},
						}
					},
					prepareAttrs: (cache) => {
						return {
							header: cache.header,
							drawerAttrs: cache.drawerAttrsFactory(),
							makeViewModel: cache.makeViewModel,
							editContact: async (contact: Contact) => (await mailLocator.contactEditor(contact)).show(),
						}
					},
				},
				mailLocator.logins,
			),
			driveSearch: makeViewResolver<
				DriveSearchViewAttrs,
				DriveSearchView,
				{
					drawerAttrsFactory: () => DrawerMenuAttrs
					header: AppHeaderAttrs
					makeViewModel: () => DriveSearchViewModel
					showMoveItemDialog: (items: FolderItem[], moveItems: PickedDestinationAction) => unknown
					filePicker: DriveFilePicker
					bottomNav: () => Children
				}
			>(
				{
					prepareRoute: async () => {
						const { DriveSearchView } = await import("../drive-app/search/view/DriveSearchView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						const makeViewModel = await mailLocator.driveSearchViewModelFactory()
						const filePicker = await mailLocator.driveFilePicker()
						return {
							component: DriveSearchView,
							cache: {
								header: await mailLocator.appHeaderAttrs(),
								drawerAttrsFactory,
								makeViewModel,
								showMoveItemDialog: (items, moveItems) => mailLocator.showMoveItemDialog(items, moveItems),
								bottomNav: () => m(BottomNav),
								filePicker,
							},
						}
					},
					prepareAttrs: (cache) => {
						return {
							header: cache.header,
							drawerAttrs: cache.drawerAttrsFactory(),
							makeViewModel: cache.makeViewModel,
							showMoveItemDialog: cache.showMoveItemDialog,
							bottomNav: cache.bottomNav,
							filePicker: cache.filePicker,
							sendFileViaMail: sendDriveFileViaMail,
							fileShareDialog: mailLocator.driveFileShareDialog,
						}
					},
				},
				mailLocator.logins,
			),
			driveFileShare: makeViewResolver<
				DriveFileShareViewAttrs,
				DriveFileShareView,
				{
					downloadFileForShare: DriveFileShareViewAttrs["downloadFileForShare"]
					downloadBlobsForShare: DriveFileShareViewAttrs["downloadBlobsForShare"]
					saveDataFile: (file: DataFile) => Promise<void>
				}
			>(
				{
					requireLogin: false,
					prepareRoute: async () => {
						const { DriveFileShareView } = await import("../drive-app/drive/view/DriveFileShareView.js")
						return {
							component: DriveFileShareView,
							cache: {
								downloadFileForShare: mailLocator.driveFileSharingFacade.loadSharedFile,
								downloadBlobsForShare: mailLocator.driveFileSharingFacade.downloadSharedFileContent,
								saveDataFile: mailLocator.fileController.saveDataFile,
							},
						}
					},
					prepareAttrs: (cache) => {
						return {
							downloadFileForShare: cache.downloadFileForShare,
							downloadBlobsForShare: cache.downloadBlobsForShare,
							saveDataFile: cache.saveDataFile,
						}
					},
				},
				mailLocator.logins,
			),
			calendar: makeViewResolver<
				CalendarViewAttrs,
				CalendarView,
				{
					drawerAttrsFactory: () => DrawerMenuAttrs
					header: AppHeaderAttrs
					calendarViewModel: CalendarViewModel
					bottomNav: () => Children
				}
			>(
				{
					prepareRoute: async (cache) => {
						const { CalendarView } = await import("../calendar-app/calendar/view/CalendarView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						return {
							component: CalendarView,
							cache: cache ?? {
								drawerAttrsFactory,
								header: await mailLocator.appHeaderAttrs(),
								calendarViewModel: await mailLocator.calendarViewModel(),
								bottomNav: () => m(BottomNav),
							},
						}
					},
					prepareAttrs: ({ header, calendarViewModel, drawerAttrsFactory, bottomNav }) => ({
						drawerAttrs: drawerAttrsFactory(),
						header,
						calendarViewModel,
						bottomNav,
					}),
				},
				mailLocator.logins,
			),
			drive: makeViewResolver<
				DriveViewAttrs,
				DriveView,
				{
					drawerAttrsFactory: () => DrawerMenuAttrs
					header: AppHeaderAttrs
					driveViewModel: DriveViewModel
					bottomNav: () => Children
					filePicker: DriveFilePicker
				}
			>(
				{
					prepareRoute: async (cache) => {
						const { DriveView } = await import("../drive-app/drive/view/DriveView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						const filePicker = await mailLocator.driveFilePicker()
						return {
							component: DriveView,
							cache: cache ?? {
								drawerAttrsFactory,
								header: await mailLocator.appHeaderAttrs(),
								driveViewModel: await mailLocator.driveViewModel(),
								bottomNav: () => m(BottomNav),
								filePicker,
							},
						}
					},
					prepareAttrs: ({ header, driveViewModel, drawerAttrsFactory, bottomNav, filePicker }) => ({
						drawerAttrs: drawerAttrsFactory(),
						header,
						driveViewModel,
						bottomNav,
						showMoveItemDialog: (items, moveItems) => mailLocator.showMoveItemDialog(items, moveItems),
						filePicker,
						sendFileViaMail: sendDriveFileViaMail,
						fileShareDialog: mailLocator.driveFileShareDialog,
					}),
				},
				mailLocator.logins,
			),
			partner: makeViewResolver<
				PartnerViewAttrs,
				PartnerView,
				{
					drawerAttrsFactory: () => DrawerMenuAttrs
					header: AppHeaderAttrs
				}
			>(
				{
					prepareRoute: async () => {
						const { PartnerView } = await import("../common/partner/PartnerView.js")
						const drawerAttrsFactory = await mailLocator.drawerAttrsFactory()
						return {
							component: PartnerView,
							cache: {
								drawerAttrsFactory,
								header: await mailLocator.appHeaderAttrs(),
							},
						}
					},
					prepareAttrs: (cache) => ({
						drawerAttrs: cache.drawerAttrsFactory(),
						header: cache.header,
						logins: mailLocator.logins,
					}),
				},
				mailLocator.logins,
			),

			/**
			 * The following resolvers are programmed by hand instead of using createViewResolver() in order to be able to properly redirect
			 * to the login page without having to deal with a ton of conditional logic in the LoginViewModel and to avoid some of the default
			 * behaviour of resolvers created with createViewResolver(), e.g. caching.
			 */
			signup: makeSignupViewResolver(
				makeViewResolver,
				mailLocator.credentialFormatMigrator,
				mailLocator.logins,
				mailLocator.usageTestModel,
				mailLocator.usageTestController,
			),
			giftcard: {
				async onmatch() {
					const { showGiftCardDialog } = await import("../common/misc/LoginUtils.js")
					showGiftCardDialog(location.hash)
					m.route.set("/login", {
						noAutoLogin: true,
						keepSession: true,
					})
					return null
				},
			},
			recover: {
				async onmatch(args: any) {
					const { showRecoverDialog } = await import("../common/misc/LoginUtils.js")
					const resetAction = args.resetAction === "password" || args.resetAction === "secondFactor" ? args.resetAction : "password"
					const mailAddress = typeof args.mailAddress === "string" ? args.mailAddress : ""
					showRecoverDialog(mailAddress, resetAction)
					m.route.set("/login", {
						noAutoLogin: true,
					})
					return null
				},
			},
			webauthn: makeOldViewResolver(
				async () => {
					const { BrowserWebauthn } = await import("../common/misc/2fa/webauthn/BrowserWebauthn.js")
					const { NativeWebauthnView } = await import("../common/login/NativeWebauthnView.js")
					const { WebauthnNativeBridge } = await import("../common/native/WebauthnNativeBridge.js")
					// getCurrentDomainConfig() takes env.staticUrl into account but we actually don't care about it in this case.
					// Scenario when it can differ: local desktop client which opens webauthn window and that window is also built with the static URL because
					// it is the same client build.
					const domainConfig = mailLocator.domainConfigProvider().getDomainConfigForHostname(location.hostname, location.protocol, location.port)
					const creds = navigator.credentials
					return new NativeWebauthnView(new BrowserWebauthn(creds, domainConfig), new WebauthnNativeBridge())
				},
				{
					requireLogin: false,
					cacheView: false,
				},
				mailLocator.logins,
			),
			eml: EnvProvider.get().isDesktop()
				? makeOldViewResolver(
						async () => {
							const { EmlWindowView } = await import("./mail/view/EmlWindowView.js")
							return new EmlWindowView()
						},
						{ requireLogin: false, cacheView: false },
						mailLocator.logins,
					)
				: undefined,
			// the window for a mail that was popped out of an app window. It is logged in, "eml" can not be: it would log out and reload.
			popout: EnvProvider.get().isDesktop()
				? makeOldViewResolver(
						async () => {
							const { PopoutMailView } = await import("./mail/view/PopoutMailView.js")
							return new PopoutMailView()
						},
						{ requireLogin: true, cacheView: false },
						mailLocator.logins,
					)
				: undefined,
			webauthnmobile: makeViewResolver<
				MobileWebauthnAttrs,
				MobileWebauthnView,
				{
					browserWebauthn: BrowserWebauthn
				}
			>(
				{
					prepareRoute: async () => {
						const { MobileWebauthnView } = await import("../common/login/MobileWebauthnView.js")
						const { BrowserWebauthn } = await import("../common/misc/2fa/webauthn/BrowserWebauthn.js")
						// see /webauthn view resolver for the explanation
						const domainConfig = mailLocator.domainConfigProvider().getDomainConfigForHostname(location.hostname, location.protocol, location.port)
						return {
							component: MobileWebauthnView,
							cache: {
								browserWebauthn: new BrowserWebauthn(navigator.credentials, domainConfig),
							},
						}
					},
					prepareAttrs: (cache) => cache,
					requireLogin: false,
				},
				mailLocator.logins,
			),
		})
		// We set the prefix to empty string intentionally here. See (https://mithril.js.org/route.html?utm_source=chatgpt.com#routing-strategies)
		m.route.prefix = EnvProvider.get().isNextCloudPlugin() ? NEXTCLOUD_PREFIX : ""

		// keep in sync with RewriteAppResourceUrlHandler.java
		const resolvers: RouteDefs = {
			"/": {
				onmatch: (args, requestedPath) => forceLogin(args, requestedPath),
			},
		}

		for (let path in paths) {
			resolvers[path] = paths[path]
		}

		// append catch all at the end because mithril will stop at the first match
		resolvers["/:path..."] = {
			onmatch: async () => {
				const { NotFoundPage } = await import("../../ui/base/NotFoundPage.js")
				return {
					view: () => m(root, m(NotFoundPage)),
				}
			},
		}

		if (EnvProvider.get().isNextCloudPlugin()) {
			const mountPoint = document.createElement("div")
			assertNotNull(shadowRoot).appendChild(mountPoint)
			m.route(mountPoint, startRoute, resolvers)
		} else {
			// keep in sync with RewriteAppResourceUrlHandler.java
			m.route(document.body, startRoute, resolvers)
		}

		// We need to initialize native once we start the mithril routing, specifically for the case of mailto handling in android
		// If native starts telling the web side to navigate too early, mithril won't be ready and the requests will be lost
		if (EnvProvider.get().isApp() || EnvProvider.get().isDesktop()) {
			await mailLocator.native.init()
		}
		if (EnvProvider.get().isDesktop()) {
			const { exposeNativeInterface } = await import("../common/api/common/ExposeNativeInterface.js")
			mailLocator.logins.addPostLoginAction(async () => exposeNativeInterface(mailLocator.native).postLoginActions)
		}
		const domainConfig = mailLocator.domainConfigProvider().getCurrentDomainConfig()
		const serviceworker = await import("../common/serviceworker/ServiceWorkerClient.js")
		serviceworker.init(domainConfig)

		printJobsMessage(domainConfig)
	})

function forceLogin(args: Record<string, Dict>, requestedPath: string) {
	if (requestedPath.indexOf("#mail") !== -1) {
		m.route.set(`/ext${location.hash}`)
	} else if (requestedPath.startsWith("/#")) {
		// we do not allow any other hashes except "#mail". this prevents login loops.
		m.route.set("/login")
	} else {
		let pathWithoutParameter = requestedPath.indexOf("?") > 0 ? requestedPath.substring(0, requestedPath.indexOf("?")) : requestedPath

		if (pathWithoutParameter.trim() === "/") {
			let newQueryString = m.buildQueryString(args)
			m.route.set(`/login` + (newQueryString.length > 0 ? "?" + newQueryString : ""))
		} else {
			m.route.set(`/login?requestedPath=${encodeURIComponent(requestedPath)}`)
		}
	}
}

function setupExceptionHandling() {
	window.addEventListener("error", function (evt) {
		/**
		 * evt.error is not always set, e.g. not for "content.js:1963 Uncaught DOMException: Failed to read
		 * the 'selectionStart' property from 'HTMLInputElement': The input element's type ('email')
		 * does not support selection."
		 *
		 * checking for defaultPrevented is necessary to prevent devTools eval errors to be thrown in here until
		 * https://chromium-review.googlesource.com/c/v8/v8/+/3660253
		 * is in the chromium version used by our electron client.
		 * see https://stackoverflow.com/questions/72396527/evalerror-possible-side-effect-in-debug-evaluate-in-google-chrome
		 * */
		if (evt.error && !evt.defaultPrevented) {
			handleUncaughtError(evt.error)
			evt.preventDefault()
		}
	})
	// Handle unhandled native JS Promise rejections
	window.addEventListener("unhandledrejection", function (evt) {
		handleUncaughtError(evt.reason)
		evt.preventDefault()
	})
}

/**
 * Wrap top-level component with necessary logic.
 * Note: I can't make type inference work with attributes and components because of how broken mithril typedefs are so they are "never" by default and you
 * have to specify generic types manually.
 * @template FullAttrs type of the attributes that the component takes
 * @template ComponentType type of the component
 * @template RouteCache info that is prepared async on route change and can be used later to create attributes on every render. Is also persisted between
 * the route changes.
 * @param param
 * @param param.prepareRoute called once per route change. Use it for everything async that should happen before the route change. The result is preserved for
 * as long as RouteResolver lives if you need to persist things between routes. It receives the route cache from the previous call if there was one.
 * @param param.prepareAttrs called once per redraw. The result of it will be added to TopLevelAttrs to make full attributes.
 * @param param.requireLogin enforce login policy to either redirect to the login page or reload
 * @param logins logincontroller to ask about login state
 */
function makeViewResolver<FullAttrs extends TopLevelAttrs = never, ComponentType extends TopLevelView<FullAttrs> = never, RouteCache = undefined>(
	{ prepareRoute, prepareAttrs, requireLogin }: MakeViewResolverOptions<FullAttrs, ComponentType, RouteCache>,
	logins: LoginController,
): RouteResolver {
	requireLogin = requireLogin ?? true
	let cache: RouteCache | null

	// a bit of context for why we do things the way we do. Constraints:
	//  - view must be imported async in onmatch
	//  - view shall not be created manually, we do not want to hold on to the instance
	//  - we want to pass additional parameters to the view
	//  - view should not be created twice and neither its dependencies
	//  - we either need to call updateUrl or pass requestedPath and args as attributes
	return {
		// onmatch() is called for every URL change
		async onmatch(args: Record<string, Dict>, requestedPath: string): Promise<Class<ComponentType> | null> {
			// enforce valid login state first.
			// we have views with requireLogin: true and views with requireLogin: false, each of which enforce being logged in or being logged out respectively.
			// in the logout case (where requireLogin: false) this will force a reload.
			// the login view is special in that it has requirelogin: false, but can be logged in after account creation during signup.
			// to handle back button presses where the user decides to stay on the page after all (we show a confirmation)
			// we need to prevent the logout/reload. this is the purpose of the keepSession argument.
			// the signup wizard that sets it handles the session itself.
			if (requireLogin && !logins.isUserLoggedIn()) {
				forceLogin(args, requestedPath)
				return null
			} else if (!requireLogin && logins.isUserLoggedIn() && !args.keepSession) {
				await disableErrorHandlingDuringLogout()
				await logins.logout(false)
				windowFacade.reload(args)
				return null
			} else {
				const prepared = await prepareRoute(cache)
				cache = prepared.cache
				return prepared.component
			}
		},
		// render() is called on every render
		render(vnode: Vnode<ComponentType>): Children {
			const args = m.route.param()
			const requestedPath = m.route.get()
			// result of onmatch() is passed into m() by mthril and then given to us here
			// It is not what we want as we want to pass few things to it but it's harmless because
			// it just creates a vnode but doesn't render it.
			// What we do is grab the class from that vnode. We could have done it differently but this
			// way we don't do any more caching than Mithril would do anyway.

			// TS can't prove that it's the right component and the mithril typings are generally slightly broken
			const c = vnode.tag as unknown as Class<ClassComponent<FullAttrs>>

			// downcast because we ts can't really prove or enforce that additional attrs have compatible requestedPath and args
			const attrs = { requestedPath, args, ...prepareAttrs(assertNotNull(cache)) } as FullAttrs
			return m(
				root,
				m(c, {
					...attrs,
					oncreate({ state }: VnodeDOM<FullAttrs, ComponentType>) {
						window.tutao.currentView = state
					},
				}),
			)
		},
	}
}

function makeOldViewResolver(
	makeView: (args: object, requestedPath: string) => Promise<TopLevelView>,
	{ requireLogin, cacheView }: { requireLogin?: boolean; cacheView?: boolean } = {},
	logins: LoginController,
): RouteResolver {
	requireLogin = requireLogin ?? true
	cacheView = cacheView ?? true

	const viewCache: { view: TopLevelView | null } = { view: null }
	return {
		onmatch: async (args, requestedPath) => {
			if (requireLogin && !logins.isUserLoggedIn()) {
				forceLogin(args, requestedPath)
			} else if (!requireLogin && logins.isUserLoggedIn()) {
				await disableErrorHandlingDuringLogout()
				await logins.logout(false)
				windowFacade.reload(args)
			} else {
				let promise: Promise<TopLevelView>

				if (viewCache.view == null) {
					promise = makeView(args, requestedPath).then((view) => {
						if (cacheView) {
							viewCache.view = view
						}

						return view
					})
				} else {
					promise = Promise.resolve(viewCache.view)
				}

				Promise.all([promise]).then(([view]) => {
					view.updateUrl?.(args, requestedPath)
					window.tutao.currentView = view
				})
				return promise
			}
		},
		render: (vnode) => {
			return m(root, vnode)
		},
	}
}

// PlatformId is passed by the native part in the URL
function assignEnvPlatformId(urlQueryParams: Mithril.Params) {
	const platformId = urlQueryParams["platformId"]

	if (EnvProvider.get().isApp() || EnvProvider.get().isDesktop()) {
		if (
			(EnvProvider.get().isApp() && (platformId === "android" || platformId === "ios")) ||
			(EnvProvider.get().isDesktop() && (platformId === "linux" || platformId === "win32" || platformId === "darwin"))
		) {
			env.platformId = platformId
		} else {
			throw new ProgrammingError(`Invalid platform id: ${String(platformId)}`)
		}
	}
}

// PaymentSetup is passed by the native part in the URL
function assignEnvPaymentSetup(urlQueryParams: Mithril.Params) {
	const paymentSetup = urlQueryParams["paymentSetup"]

	switch (paymentSetup) {
		case PaymentSetup.Appstore:
			env.paymentSetup = PaymentSetup.Appstore
			break
		case PaymentSetup.Playstore:
			env.paymentSetup = PaymentSetup.Playstore
			break
		case PaymentSetup.None:
			env.paymentSetup = PaymentSetup.None
			break
		case undefined:
			break
		default:
			throw new ProgrammingError(`Invalid payment setup: ${String(paymentSetup)}`)
	}
}

function getStartUrl(urlQueryParams: Mithril.Params): string {
	// Redirection triggered by the server or service worker (e.g. the user reloads /mail/id by pressing
	// F5 and we want to open /login?r=mail/id).

	// We want to build a new URL based on the redirect parameter and our current path and hash.

	// take redirect parameter from the query params
	// remove it from the query params (so that we don't loop)
	let redirectTo = urlQueryParams["r"]
	if (redirectTo) {
		delete urlQueryParams["r"]

		if (typeof redirectTo !== "string") {
			redirectTo = ""
		}
	} else {
		redirectTo = ""
	}

	// build new query, this time without redirect
	let newQueryString = m.buildQueryString(urlQueryParams)

	if (newQueryString.length > 0) {
		newQueryString = "?" + newQueryString
	}

	let target = redirectTo + newQueryString

	if (target === "" || target[0] !== "/") target = "/" + target

	// Only append current hash if there's no hash in the redirect already.
	// Most browsers will keep the hash around even after the redirect unless there's another one provided.
	// In our case the hash is encoded as part of the query and is not deduplicated like described above so we have to manually do it, otherwise we end
	// up with double hashes.
	if (!new URL(target, window.location.href).hash) {
		target += location.hash
	}
	return target
}

function registerForMailto() {
	// don't do this if we're in an iframe, in an app or the navigator doesn't allow us to do this.
	if (window.parent === window && !EnvProvider.get().isDesktop() && typeof navigator.registerProtocolHandler === "function") {
		let origin = location.origin
		try {
			// @ts-ignore third argument removed from spec, but use is still recommended
			navigator.registerProtocolHandler("mailto", origin + "/mailto#url=%s", "Tuta Mail")
		} catch (e) {
			// Catch SecurityError's and some other cases when we are not allowed to register a handler
			console.log("Failed to register a mailto: protocol handler ", e)
		}
	}
}

function printJobsMessage(domainConfig: DomainConfig) {
	if (env.dist && domainConfig.firstPartyDomain) {
		console.log(`

........................................
........................................
........................................
........@@@@@@@@@@@@@@@@@@@@@@@.........
.....@....@@@@@@@@@@@@@@@@@@@@@@@.......
.....@@@....@@@@@@@@@@@@@@@@@@@@@@@.....
.....@@@@@..............................    Do you care about privacy?
.....@@@@@...@@@@@@@@@@@@@@@@@@@@@@.....
.....@@@@...@@@@@@@@@@@@@@@@@@@@@@@.....    Work at Tuta! Fight for our rights!
.....@@@@...@@@@@@@@@@@@@@@@@@@@@@......
.....@@@...@@@@@@@@@@@@@@@@@@@@@@.......    https://tuta.com/jobs
.....@@@...@@@@@@@@@@@@@@@@@@@@@@.......
.....@@...@@@@@@@@@@@@@@@@@@@@@@........
.....@@...@@@@@@@@@@@@@@@@@@@@@@........
.....@...@@@@@@@@@@@@@@@@@@@@@@.........
.....@...@@@@@@@@@@@@@@@@@@@@@@.........
........@@@@@@@@@@@@@@@@@@@@@@..........
.......@@@@@@@@@@@@@@@@@@@@@@...........
.......@@@@@@@@@@@@@@@@@@@@@@...........
........................................
........................................
........................................

`)
	}
}
