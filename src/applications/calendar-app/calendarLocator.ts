import { AppType, EnvProvider, EnvProviderSingleton, FeatureType, Mode, ProgrammingError, TutanotaConstants } from "@tutao/app-env"
import { EventController } from "../common/api/main/EventController.js"
import { type MailboxDetail, MailboxModel } from "../common/mailFunctionality/MailboxModel.js"
import { ContactModel } from "../common/contactsFunctionality/ContactModel.js"
import { EntityClient } from "../../platform-kit/network/EntityClient.js"
import { ProgressTracker } from "../common/api/main/ProgressTracker.js"
import { CredentialsProvider } from "../common/misc/credentials/CredentialsProvider.js"
import { bootstrapWorker, WorkerClient } from "../common/api/main/WorkerClient.js"
import { FileController } from "../common/file/FileController.js"
import { SecondFactorHandler } from "../common/misc/2fa/SecondFactorHandler.js"
import { WebauthnClient } from "../common/misc/2fa/webauthn/WebauthnClient.js"
import { LoginFacade } from "../../platform-kit/base/facades/LoginFacade.js"
import { LoginController } from "../common/api/main/LoginController.js"
import { AppHeaderAttrs, Header } from "../../ui/Header.js"
import { CustomerFacade } from "../common/api/worker/facades/lazy/CustomerFacade.js"
import { GiftCardFacade } from "../common/api/worker/facades/lazy/GiftCardFacade.js"
import { GroupManagementFacade } from "../../platform-kit/base/facades/lazy/GroupManagementFacade.js"
import { ConfigurationDatabase } from "../common/api/worker/facades/lazy/ConfigurationDatabase.js"
import { CalendarFacade } from "../common/api/worker/facades/lazy/CalendarFacade.js"
import { MailFacade } from "../common/api/worker/facades/lazy/MailFacade.js"
import { ShareFacade } from "../../platform-kit/base/facades/lazy/ShareFacade.js"
import { CounterFacade } from "../../platform-kit/network/CounterFacade.js"
import { BookingFacade } from "../common/api/worker/facades/lazy/BookingFacade.js"
import { MailAddressFacade } from "../common/api/worker/facades/lazy/MailAddressFacade.js"
import { BlobFacade } from "../common/api/worker/facades/lazy/BlobFacade.js"
import { UserManagementFacade } from "../common/api/worker/facades/lazy/UserManagementFacade.js"
import { RecoverCodeFacade } from "../../platform-kit/base/facades/lazy/RecoverCodeFacade.js"
import { ContactFacade } from "../common/api/worker/facades/lazy/ContactFacade.js"
import { UsageTestController } from "@tutao/usagetests"
import { EphemeralUsageTestStorage, StorageBehavior, UsageTestModel } from "../common/misc/UsageTestModel.js"
import { NewsModel } from "../common/misc/news/NewsModel.js"
import { IServiceExecutor } from "../../platform-kit/network/ServiceRequest.js"
import { CryptoFacade } from "../../platform-kit/base/base-crypto/CryptoFacade.js"
import {
	CommonSystemFacade,
	ContactSuggestion,
	DesktopSystemFacade,
	ExternalCalendarFacade,
	MigrationSyncFacade,
	MobileContactsFacade,
	MobilePaymentsFacade,
	MobileSystemFacade,
	NativeCredentialsFacade,
	SearchTextInAppFacade,
	SettingsFacade,
	SqlCipherFacade,
	ThemeFacade,
} from "@tutao/native-bridge/generatedIpc/types"
import { InterWindowEventFacadeSendDispatcher } from "@tutao/native-bridge/generatedIpc/dispatchers"
import { NativeFileApp } from "../../app-kit/native-bridge/common/FileApp.js"
import { WorkerFacade } from "../common/api/worker/facades/WorkerFacade.js"
import { PageContextLoginListener } from "../common/api/main/PageContextLoginListener.js"
import { WebsocketConnectivityModel } from "../common/misc/WebsocketConnectivityModel.js"
import { OperationProgressTracker } from "../common/api/main/OperationProgressTracker.js"
import { InfoMessageHandler } from "../common/gui/InfoMessageHandler.js"
import { NativeInterfaces } from "../common/native/NativeInterfaceFactory.js"
import { EntropyFacade } from "../../platform-kit/base/facades/EntropyFacade.js"
import { assertNotNull, defer, DeferredObject, lazy, lazyAsync, LazyLoaded, lazyMemoized, noOp } from "@tutao/utils"
import { RecipientsModel } from "../common/api/main/RecipientsModel.js"
import { NoZoneDateProvider } from "../../platform-kit/utils/NoZoneDateProvider.js"
import { SendMailModel } from "../common/mailFunctionality/SendMailModel.js"
import { OfflineIndicatorViewModel } from "../common/gui/base/OfflineIndicatorViewModel.js"
import { Router, ScopedThrottledRouter, ThrottledRouter } from "../../ui/ScopedThrottledRouter.js"
import { DeviceConfig, deviceConfig } from "../common/misc/DeviceConfig.js"
import { SearchRouter } from "../common/search/view/SearchRouter.js"
import { getEnabledMailAddressesWithUser } from "../common/mailFunctionality/SharedMailUtils.js"
import { ReceivedGroupInvitationsModel } from "../common/sharing/model/ReceivedGroupInvitationsModel.js"
import { CalendarViewModel } from "./calendar/view/CalendarViewModel.js"
import type { CalendarEventModel, CalendarOperation } from "./calendar/gui/eventeditor-model/CalendarEventModel.js"
import { CalendarEventsRepository } from "../common/calendar/date/CalendarEventsRepository.js"
import { showProgressDialog } from "../../ui/dialogs/ProgressDialog.js"
import { ContactSuggestionProvider, RecipientsSearchModel } from "../common/misc/RecipientsSearchModel.js"
import { NativeInterfaceMain } from "../common/native/NativeInterfaceMain.js"
import { NativePushServiceApp } from "../common/native/NativePushServiceApp.js"
import { MailAddressNameChanger, MailAddressTableInfo, MailAddressTableModel } from "../common/settings/mailaddress/MailAddressTableModel.js"
import type { GroupInfo } from "@tutao/entities/sys"
import { DrawerMenuAttrs, isPartnerEnabled } from "../common/gui/nav/DrawerMenu.js"
import { DomainConfigProvider } from "../common/api/common/DomainConfigProvider.js"
import { CredentialRemovalHandler } from "../common/login/CredentialRemovalHandler.js"
import { LoginViewModel } from "../common/login/LoginViewModel.js"
import { EntropyCollector } from "../common/api/main/EntropyCollector.js"
import { notifications } from "../../ui/Notifications.js"
import { WindowFacade, WindowFacadeSingleton } from "../common/misc/WindowFacade.js"
import { BrowserWebauthn } from "../common/misc/2fa/webauthn/BrowserWebauthn.js"
import { FileControllerBrowser } from "../common/file/FileControllerBrowser.js"
import { FileControllerNative } from "../common/file/FileControllerNative.js"
import { CalendarInfo, CalendarModel } from "./calendar/model/CalendarModel.js"
import { CalendarInviteHandler } from "./calendar/view/CalendarInvites.js"
import { AlarmScheduler } from "../common/calendar/date/AlarmScheduler.js"
import { SchedulerImpl } from "../common/api/common/utils/Scheduler.js"
import type { CalendarEventPreviewViewModel } from "./calendar/gui/eventpopup/CalendarEventPreviewViewModel.js"
import { isCustomizationEnabledForCustomer } from "../common/api/common/utils/CustomerUtils.js"
import { PostLoginActions } from "../common/login/PostLoginActions.js"
import { CredentialFormatMigrator } from "../common/misc/credentials/CredentialFormatMigrator.js"
import { NativeThemeFacade, ThemeController, WebThemeFacade } from "../../ui/ThemeController.js"
import type { HtmlSanitizer } from "../common/misc/HtmlSanitizer.js"
import { theme } from "../../ui/theme.js"
import { SearchIndexStateInfo } from "../common/api/worker/search/SearchTypes.js"
import { CALENDAR_PREFIX } from "../../ui/utils/RouteChange.js"
import { WorkerRandomizer } from "../common/api/worker/workerInterfaces.js"
import type { CalendarContactPreviewViewModel } from "./calendar/gui/eventpopup/CalendarContactPreviewViewModel.js"
import { SyncTracker } from "../common/api/main/SyncTracker.js"
import { KeyVerificationFacade } from "../../platform-kit/base/facades/lazy/KeyVerificationFacade"
import { getEventWithDefaultTimes, setNextHalfHour } from "../common/api/common/utils/CommonCalendarUtils.js"
import PublicEncryptionKeyProvider from "../../platform-kit/base/base-crypto/PublicEncryptionKeyProvider"
import { CommonLocator, DialogProvider } from "../common/api/main/CommonLocator"
import { SearchToken } from "../../ui/utils/QueryTokenUtils"
import { GroupSettingsModel } from "../common/sharing/model/GroupSettingsModel"
import { IdentityKeyCreator } from "../../platform-kit/base/base-crypto/IdentityKeyCreator"
import { PublicIdentityKeyProvider } from "../../platform-kit/base/base-crypto/PublicIdentityKeyProvider"
import { WhitelabelThemeGenerator } from "../../ui/WhitelabelThemeGenerator"
import type { AutosaveFacade, LocalAutosavedDraftData } from "../common/api/worker/facades/lazy/AutosaveFacade"
import { lang } from "../../ui/utils/LanguageViewModel.js"
import { DriveFacade } from "../common/api/worker/facades/lazy/DriveFacade"
import { TransferProgressDispatcher } from "../common/api/main/TransferProgressDispatcher"
import { CalendarEventUpdateCoordinator } from "./calendar/model/CalendarEventUpdateCoordinator"
import { WebMobileFacade } from "../common/native/WebMobileFacade"
import { SystemPermissionHandler } from "../common/native/SystemPermissionHandler"
import { ExposedCacheStorage } from "../../app-kit/local-store/CacheStorage"
import { CALENDAR_MIME_TYPE } from "../../platform-kit/utils/FileConstants"
import { CalendarEvent, CalendarEventAttendee, Contact, Mail, MailboxProperties } from "@tutao/entities/tutanota"
import { ClientModelInfo } from "@tutao/instance-pipeline"
import { GroupType, ShareableGroupType } from "../../entities/sys/Utils"
import { KdfType } from "../../platform-kit/base/base-crypto/Constants"
import type { ParsedEventAlarmTuple } from "./calendar/export/CalendarParser"
import type { AlarmInterval } from "../common/calendar/date/CalendarUtils"
import { CalendarSearchViewModel } from "./calendar/search/view/CalendarSearchViewModel"
import { CalendarSearchModel } from "./search/model/CalendarSearchModel"
import { PluginManager } from "../../plugin-kit/plugin-manager/PluginManager"
import { PluginConfigurationProvider } from "../common/plugin/PluginConfigurationProvider"
import { ClientDetectorSingleton } from "../../platform-kit/app-env/boot/ClientDetector"

EnvProvider.assertMainOrNode()

class CalendarLocator implements CommonLocator {
	clientModelInfo!: ClientModelInfo
	eventController!: EventController
	mailboxModel!: MailboxModel
	contactModel!: ContactModel
	entityClient!: EntityClient
	progressTracker!: ProgressTracker
	credentialsProvider!: CredentialsProvider
	worker!: WorkerClient
	fileController!: FileController
	secondFactorHandler!: SecondFactorHandler
	webAuthn!: WebauthnClient
	loginFacade!: LoginFacade
	logins!: LoginController
	header!: Header
	customerFacade!: CustomerFacade
	giftCardFacade!: GiftCardFacade
	groupManagementFacade!: GroupManagementFacade
	configFacade!: ConfigurationDatabase
	calendarFacade!: CalendarFacade
	mailFacade!: MailFacade
	shareFacade!: ShareFacade
	counterFacade!: CounterFacade
	bookingFacade!: BookingFacade
	mailAddressFacade!: MailAddressFacade
	keyVerificationFacade!: KeyVerificationFacade
	publicEncryptionKeyProvider!: PublicEncryptionKeyProvider
	publicIdentityKeyProvider!: PublicIdentityKeyProvider
	blobFacade!: BlobFacade
	userManagementFacade!: UserManagementFacade
	recoverCodeFacade!: RecoverCodeFacade
	contactFacade!: ContactFacade
	usageTestController!: UsageTestController
	usageTestModel!: UsageTestModel
	newsModel!: NewsModel
	serviceExecutor!: IServiceExecutor
	cryptoFacade!: CryptoFacade
	searchTextFacade!: SearchTextInAppFacade
	desktopSettingsFacade!: SettingsFacade
	desktopSystemFacade!: DesktopSystemFacade
	webMobileFacade!: WebMobileFacade
	systemPermissionHandler!: SystemPermissionHandler
	interWindowEventSender!: InterWindowEventFacadeSendDispatcher
	cacheStorage!: ExposedCacheStorage
	workerFacade!: WorkerFacade
	loginListener!: PageContextLoginListener
	random!: WorkerRandomizer
	connectivityModel!: WebsocketConnectivityModel
	operationProgressTracker!: OperationProgressTracker
	infoMessageHandler!: InfoMessageHandler
	themeController!: ThemeController
	Const!: Record<string, any>
	syncTracker!: SyncTracker
	identityKeyCreator!: IdentityKeyCreator
	whitelabelThemeGenerator!: WhitelabelThemeGenerator
	driveFacade!: DriveFacade
	transferProgressDispatcher!: TransferProgressDispatcher
	mailboxImporter!: MigrationSyncFacade

	private nativeInterfaces: NativeInterfaces | null = null
	private entropyFacade!: EntropyFacade
	private sqlCipherFacade!: SqlCipherFacade
	pluginManager!: PluginManager

	readonly recipientsModel: lazyAsync<RecipientsModel> = lazyMemoized(async () => {
		const { RecipientsModel } = await import("../common/api/main/RecipientsModel.js")
		return new RecipientsModel(this.contactModel, this.logins, this.mailFacade, this.entityClient)
	})

	async noZoneDateProvider(): Promise<NoZoneDateProvider> {
		return new NoZoneDateProvider()
	}

	async sendMailModel(mailboxDetails: MailboxDetail, mailboxProperties: MailboxProperties): Promise<SendMailModel> {
		const factory = await this.sendMailModelSyncFactory(mailboxDetails, mailboxProperties)
		return factory()
	}

	private readonly redraw: lazyAsync<() => unknown> = lazyMemoized(async () => {
		const m = await import("mithril")
		return m.redraw
	})

	readonly offlineIndicatorViewModel = lazyMemoized(async () => {
		return new OfflineIndicatorViewModel(
			this.cacheStorage,
			this.loginListener,
			this.connectivityModel,
			this.logins,
			this.progressTracker,
			await this.redraw(),
		)
	})

	async appHeaderAttrs(): Promise<AppHeaderAttrs> {
		return {
			offlineIndicatorModel: await this.offlineIndicatorViewModel(),
			newsItemsCount: () => this.newsModel.liveNewsIds.length,
		}
	}

	readonly throttledRouter: lazy<Router> = lazyMemoized(() => new ThrottledRouter())

	readonly scopedSearchRouter: lazyAsync<SearchRouter> = lazyMemoized(async () => {
		const { SearchRouter } = await import("../common/search/view/SearchRouter.js")
		return new SearchRouter(new ScopedThrottledRouter("/search"))
	})

	readonly unscopedSearchRouter: lazyAsync<SearchRouter> = lazyMemoized(async () => {
		const { SearchRouter } = await import("../common/search/view/SearchRouter.js")
		return new SearchRouter(this.throttledRouter())
	})

	async receivedGroupInvitationsModel<TypeOfGroup extends ShareableGroupType>(groupType: TypeOfGroup): Promise<ReceivedGroupInvitationsModel<TypeOfGroup>> {
		const { ReceivedGroupInvitationsModel } = await import("../common/sharing/model/ReceivedGroupInvitationsModel.js")
		return new ReceivedGroupInvitationsModel<TypeOfGroup>(groupType, this.eventController, this.entityClient, this.logins)
	}

	readonly calendarSearchModel: lazyAsync<CalendarSearchModel> = lazyMemoized(async () => {
		const { CalendarSearchModel } = await import("../calendar-app/search/model/CalendarSearchModel.js")
		return new CalendarSearchModel(this.eventController, this.calendarEventsRepository, this.progressTracker)
	})

	readonly calendarViewModel = lazyMemoized<Promise<CalendarViewModel>>(async () => {
		const { CalendarViewModel } = await import("./calendar/view/CalendarViewModel.js")
		const { DefaultDateProvider } = await import("../common/calendar/date/CalendarUtils")
		const timeZone = new DefaultDateProvider().timeZone()
		return new CalendarViewModel(
			this.logins,
			async (mode: CalendarOperation, event: CalendarEvent) => {
				const mailboxDetail = await this.mailboxModel.getUserMailboxDetails()
				const mailboxProperties = await this.mailboxModel.getMailboxProperties(mailboxDetail.mailboxGroupRoot)
				return await this.calendarEventModel(mode, event, mailboxDetail, mailboxProperties, null)
			},
			(...args) => this.calendarEventPreviewModel(...args),
			(...args) => this.calendarContactPreviewModel(...args),
			await this.calendarModel(),
			this.calendarSearchModel,
			await this.calendarEventsRepository(),
			this.entityClient,
			this.eventController,
			this.progressTracker,
			deviceConfig,
			await this.receivedGroupInvitationsModel(GroupType.Calendar),
			timeZone,
			this.mailboxModel,
			this.contactModel,
			this.groupSettingsModel,
			this.operationProgressTracker,
			this.syncTracker,
			await this.unscopedSearchRouter(),
		)
	})

	readonly calendarEventsRepository: lazyAsync<CalendarEventsRepository> = lazyMemoized(async () => {
		const { CalendarEventsRepository } = await import("../common/calendar/date/CalendarEventsRepository.js")
		const { DefaultDateProvider } = await import("../common/calendar/date/CalendarUtils")
		const timeZone = new DefaultDateProvider().timeZone()
		return new CalendarEventsRepository(
			await this.calendarModel(),
			this.calendarFacade,
			timeZone,
			this.entityClient,
			this.eventController,
			this.contactModel,
			this.logins,
		)
	})

	/** This ugly bit exists because CalendarEventWhoModel wants a sync factory. */
	private async sendMailModelSyncFactory(mailboxDetails: MailboxDetail, mailboxProperties: MailboxProperties): Promise<() => SendMailModel> {
		const { SendMailModel } = await import("../common/mailFunctionality/SendMailModel.js")
		const recipientsModel = await this.recipientsModel()
		const dateProvider = await this.noZoneDateProvider()

		const noOpAutosave: AutosaveFacade = {
			async clearAutosavedDraftData(): Promise<void> {},
			async getAutosavedDraftData(): Promise<LocalAutosavedDraftData | null> {
				return null
			},
			async setAutosavedDraftData(_draftData: LocalAutosavedDraftData): Promise<void> {},
		}

		return () =>
			new SendMailModel(
				this.mailFacade,
				this.entityClient,
				this.logins,
				this.mailboxModel,
				this.contactModel,
				this.eventController,
				mailboxDetails,
				recipientsModel,
				dateProvider,
				mailboxProperties,
				noOpAutosave,
				async (mail: Mail) => {
					return false
				},
				this.syncTracker,
				/*undoModel=*/ null,
				/*driveModel=*/ null,
			)
	}

	async calendarEventModel(
		editMode: CalendarOperation,
		event: Partial<CalendarEvent>,
		mailboxDetail: MailboxDetail,
		mailboxProperties: MailboxProperties,
		responseTo: Mail | null,
	): Promise<CalendarEventModel | null> {
		const [{ makeCalendarEventModel }, { getTimeZone }, { calendarNotificationSender }] = await Promise.all([
			import("./calendar/gui/eventeditor-model/CalendarEventModel.js"),
			import("../common/calendar/date/CalendarUtils.js"),
			import("./calendar/view/CalendarNotificationSender.js"),
		])
		const sendMailModelFactory = await this.sendMailModelSyncFactory(mailboxDetail, mailboxProperties)
		const showProgress = <T>(p: Promise<T>) => showProgressDialog("pleaseWait_msg", p)

		return await makeCalendarEventModel(
			editMode,
			event,
			await this.recipientsModel(),
			await this.calendarModel(),
			this.logins,
			mailboxDetail,
			mailboxProperties,
			sendMailModelFactory,
			calendarNotificationSender,
			this.entityClient,
			responseTo,
			await this.calendarInviteHandler(),
			this.pluginManager,
			getTimeZone(),
		)
	}

	async recipientsSearchModel(): Promise<RecipientsSearchModel> {
		const { RecipientsSearchModel } = await import("../common/misc/RecipientsSearchModel.js")
		const suggestionsProvider = await this.contactSuggestionProvider()
		return new RecipientsSearchModel(await this.recipientsModel(), this.contactModel, suggestionsProvider, this.entityClient)
	}

	async inboxRuleModel(): Promise<null> {
		return null
	}

	private async contactSuggestionProvider(): Promise<ContactSuggestionProvider> {
		if (EnvProviderSingleton.envProvider.isApp()) {
			const { MobileContactSuggestionProvider } = await import("../common/native/MobileContactSuggestionProvider.js")
			return new MobileContactSuggestionProvider(this.mobileContactsFacade)
		} else {
			return {
				async getContactSuggestions(_query: string): Promise<readonly ContactSuggestion[]> {
					return []
				},
			}
		}
	}

	get deviceConfig(): DeviceConfig {
		return deviceConfig
	}

	get native(): NativeInterfaceMain {
		return this.getNativeInterface("native")
	}

	get fileApp(): NativeFileApp {
		return this.getNativeInterface("fileApp")
	}

	get pushService(): NativePushServiceApp {
		return this.getNativeInterface("pushService")
	}

	get commonSystemFacade(): CommonSystemFacade {
		return this.getNativeInterface("commonSystemFacade")
	}

	get themeFacade(): ThemeFacade {
		return this.getNativeInterface("themeFacade")
	}

	get externalCalendarFacade(): ExternalCalendarFacade {
		return this.getNativeInterface("externalCalendarFacade")
	}

	get systemFacade(): MobileSystemFacade {
		return this.getNativeInterface("mobileSystemFacade")
	}

	get mobileContactsFacade(): MobileContactsFacade {
		return this.getNativeInterface("mobileContactsFacade")
	}

	get nativeCredentialsFacade(): NativeCredentialsFacade {
		return this.getNativeInterface("nativeCredentialsFacade")
	}

	get mobilePaymentsFacade(): MobilePaymentsFacade {
		return this.getNativeInterface("mobilePaymentsFacade")
	}

	async mailAddressTableModelForOwnMailbox(): Promise<MailAddressTableModel> {
		const { MailAddressTableModel } = await import("../common/settings/mailaddress/MailAddressTableModel.js")
		const { MailForwardingModel } = await import("../common/settings/mailforwarding/MailForwardingModel.js")
		const nameChanger = await this.ownMailAddressNameChanger()
		const redraw = await this.redraw()
		const userController = this.logins.getUserController()
		const mailMembership = userController.getUserMailGroupMembership()
		const forwardingModel =
			mailMembership != null
				? new MailForwardingModel(
						this.entityClient,
						this.serviceExecutor,
						this.customerFacade,
						this.logins,
						this.eventController,
						{
							mailGroupId: mailMembership.group,
							groupInfo: userController.userGroupInfo,
							ownerUserId: userController.userId,
							ownerIsAdmin: userController.isGlobalAdmin(),
						},
						redraw,
					)
				: null
		return new MailAddressTableModel(
			this.entityClient,
			this.serviceExecutor,
			this.mailAddressFacade,
			this.logins,
			this.eventController,
			{ user: userController.user, groupInfo: userController.userGroupInfo },
			nameChanger,
			redraw,
			forwardingModel,
		)
	}

	async mailAddressTableModelForAdmin(mailGroupId: Id, userId: Id, mailAddressTableInfo: MailAddressTableInfo): Promise<MailAddressTableModel> {
		const { MailAddressTableModel } = await import("../common/settings/mailaddress/MailAddressTableModel.js")
		const { MailForwardingModel } = await import("../common/settings/mailforwarding/MailForwardingModel.js")
		const nameChanger = await this.adminNameChanger(mailGroupId, userId)
		const redraw = await this.redraw()
		const ownerIsAdmin = mailAddressTableInfo.user != null && mailAddressTableInfo.user.memberships.some((m) => m.groupType === GroupType.Admin)
		const forwardingModel = new MailForwardingModel(
			this.entityClient,
			this.serviceExecutor,
			this.customerFacade,
			this.logins,
			this.eventController,
			{
				mailGroupId,
				groupInfo: mailAddressTableInfo.groupInfo,
				ownerUserId: userId,
				ownerIsAdmin,
			},
			redraw,
		)
		return new MailAddressTableModel(
			this.entityClient,
			this.serviceExecutor,
			this.mailAddressFacade,
			this.logins,
			this.eventController,
			mailAddressTableInfo,
			nameChanger,
			redraw,
			forwardingModel,
		)
	}

	async mailAddressTableModelForSharedMailbox(mailGroupInfo: GroupInfo): Promise<MailAddressTableModel> {
		const { MailAddressTableModel } = await import("../common/settings/mailaddress/MailAddressTableModel.js")
		const { MailForwardingModel } = await import("../common/settings/mailforwarding/MailForwardingModel.js")
		const nameChanger = await this.sharedMailboxNameChanger(mailGroupInfo.group)
		const redraw = await this.redraw()
		const forwardingModel = new MailForwardingModel(
			this.entityClient,
			this.serviceExecutor,
			this.customerFacade,
			this.logins,
			this.eventController,
			{
				mailGroupId: mailGroupInfo.group,
				groupInfo: mailGroupInfo,
				ownerUserId: null,
				ownerIsAdmin: true,
			},
			redraw,
		)
		return new MailAddressTableModel(
			this.entityClient,
			this.serviceExecutor,
			this.mailAddressFacade,
			this.logins,
			this.eventController,
			{ user: null, groupInfo: mailGroupInfo },
			nameChanger,
			redraw,
			forwardingModel,
		)
	}

	async ownMailAddressNameChanger(): Promise<MailAddressNameChanger> {
		const { OwnMailAddressNameChanger } = await import("../common/settings/mailaddress/OwnMailAddressNameChanger.js")
		return new OwnMailAddressNameChanger(this.mailboxModel, this.entityClient)
	}

	async adminNameChanger(mailGroupId: Id, userId: Id): Promise<MailAddressNameChanger> {
		const { AnotherUserMailAddressNameChanger } = await import("../common/settings/mailaddress/AnotherUserMailAddressNameChanger.js")
		return new AnotherUserMailAddressNameChanger(this.mailAddressFacade, mailGroupId, userId)
	}

	async sharedMailboxNameChanger(mailGroupId: Id): Promise<MailAddressNameChanger> {
		const { SharedMailboxNameChanger } = await import("../common/settings/mailaddress/SharedMailboxNameChanger.js")
		return new SharedMailboxNameChanger(this.mailAddressFacade, mailGroupId)
	}

	async drawerAttrsFactory(): Promise<() => DrawerMenuAttrs> {
		return () => ({
			logins: this.logins,
			newsModel: this.newsModel,
			desktopSystemFacade: this.desktopSystemFacade,
			isPartnerEnabled: isPartnerEnabled(this.logins),
		})
	}

	domainConfigProvider(): DomainConfigProvider {
		return new DomainConfigProvider()
	}

	async credentialsRemovalHandler(): Promise<CredentialRemovalHandler> {
		const { NoopCredentialRemovalHandler, AppsCredentialRemovalHandler } = await import("../common/login/CredentialRemovalHandler.js")
		return EnvProviderSingleton.envProvider.isBrowser()
			? new NoopCredentialRemovalHandler()
			: new AppsCredentialRemovalHandler(this.pushService, this.configFacade, async () => {
					// nothing needs to be specifically done for the calendar app right now.
					noOp()
				})
	}

	async loginViewModelFactory(): Promise<lazy<LoginViewModel>> {
		const { LoginViewModel } = await import("../common/login/LoginViewModel.js")
		const credentialsRemovalHandler = await calendarLocator.credentialsRemovalHandler()
		const { MobileAppLock, NoOpAppLock } = await import("../common/login/AppLock.js")
		const appLock = EnvProviderSingleton.envProvider.isApp()
			? new MobileAppLock(assertNotNull(this.nativeInterfaces).mobileSystemFacade, assertNotNull(this.nativeInterfaces).nativeCredentialsFacade)
			: new NoOpAppLock()
		return () => {
			const domainConfig = EnvProviderSingleton.envProvider.isBrowser()
				? calendarLocator.domainConfigProvider().getDomainConfigForHostname(location.hostname, location.protocol, location.port)
				: // in this case, we know that we have a staticUrl set that we need to use
					calendarLocator.domainConfigProvider().getCurrentDomainConfig()

			return new LoginViewModel(
				calendarLocator.logins,
				calendarLocator.credentialsProvider,
				calendarLocator.secondFactorHandler,
				deviceConfig,
				domainConfig,
				credentialsRemovalHandler,
				EnvProviderSingleton.envProvider.isBrowser() ? null : this.pushService,
				appLock,
			)
		}
	}

	private getNativeInterface<T extends keyof NativeInterfaces>(name: T): NativeInterfaces[T] {
		if (!this.nativeInterfaces) {
			throw new ProgrammingError(`Tried to use ${name} in web`)
		}

		return this.nativeInterfaces[name]
	}

	private readonly _workerDeferred: DeferredObject<WorkerClient>
	private _entropyCollector!: EntropyCollector
	private _deferredInitialized: DeferredObject<void> = defer()

	get initialized(): Promise<void> {
		return this._deferredInitialized.promise
	}

	constructor() {
		this._workerDeferred = defer()
	}

	async init(clientModelInfo: ClientModelInfo): Promise<void> {
		this.clientModelInfo = clientModelInfo
		// Split init in two separate parts: creating modules and causing side effects.
		// We would like to do both on normal init but on HMR we just want to replace modules without a new worker. If we create a new
		// worker we end up losing state on the worker side (including our session).
		this.worker = bootstrapWorker(this)
		await this._createInstances()
		this._entropyCollector = new EntropyCollector(this.entropyFacade, await this.scheduler(), window)

		this._entropyCollector.start()

		this._deferredInitialized.resolve()
	}

	async _createInstances() {
		const {
			loginFacade,
			customerFacade,
			giftCardFacade,
			groupManagementFacade,
			configFacade,
			calendarFacade,
			alarmFacade,
			mailFacade,
			shareFacade,
			counterFacade,
			bookingFacade,
			mailAddressFacade,
			keyVerificationFacade,
			publicEncryptionKeyProvider,
			publicIdentityKeyProvider,
			blobFacade,
			userManagementFacade,
			recoverCodeFacade,
			restInterface,
			serviceExecutor,
			cryptoFacade,
			cacheStorage,
			random,
			eventBus,
			entropyFacade,
			workerFacade,
			sqlCipherFacade,
			contactFacade,
			identityKeyCreator,
		} = this.worker.getWorkerInterface()
		this.loginFacade = loginFacade
		this.customerFacade = customerFacade
		this.giftCardFacade = giftCardFacade
		this.groupManagementFacade = groupManagementFacade
		this.configFacade = configFacade
		this.calendarFacade = calendarFacade
		this.mailFacade = mailFacade
		this.shareFacade = shareFacade
		this.counterFacade = counterFacade
		this.bookingFacade = bookingFacade
		this.mailAddressFacade = mailAddressFacade
		this.keyVerificationFacade = keyVerificationFacade
		this.publicEncryptionKeyProvider = publicEncryptionKeyProvider
		this.publicIdentityKeyProvider = publicIdentityKeyProvider
		this.blobFacade = blobFacade
		this.userManagementFacade = userManagementFacade
		this.recoverCodeFacade = recoverCodeFacade
		this.contactFacade = contactFacade
		this.serviceExecutor = serviceExecutor
		this.sqlCipherFacade = sqlCipherFacade
		this.identityKeyCreator = identityKeyCreator
		this.logins = new LoginController(
			this.loginFacade,
			this.customerFacade,
			async () => this.loginListener,
			() => this.worker.reset(),
		)
		// Should be called elsewhere later e.g. in CommonLocator
		this.logins.init()
		this.progressTracker = new ProgressTracker()
		this.eventController = new EventController(calendarLocator.logins)
		this.syncTracker = new SyncTracker()
		this.entityClient = new EntityClient(restInterface, this.clientModelInfo)
		this.cryptoFacade = cryptoFacade
		this.cacheStorage = cacheStorage
		this.entropyFacade = entropyFacade
		this.workerFacade = workerFacade
		this.connectivityModel = new WebsocketConnectivityModel(eventBus)
		this.mailboxModel = new MailboxModel(this.eventController, this.entityClient, this.logins)
		this.operationProgressTracker = new OperationProgressTracker()
		this.infoMessageHandler = new InfoMessageHandler((state: SearchIndexStateInfo) => {
			// calendar does not have index, so nothing needs to be handled here
			noOp()
		})
		this.whitelabelThemeGenerator = new WhitelabelThemeGenerator()

		this.usageTestModel = new UsageTestModel(
			{
				[StorageBehavior.Persist]: deviceConfig,
				[StorageBehavior.Ephemeral]: new EphemeralUsageTestStorage(),
			},
			{
				now(): number {
					return Date.now()
				},
				timeZone(): string {
					throw new Error("Not implemented by this provider")
				},
			},
			this.serviceExecutor,
			this.entityClient,
			this.logins,
			this.eventController,
			() => this.usageTestController,
			this.clientModelInfo,
		)
		this.usageTestController = new UsageTestController(this.usageTestModel)

		const pluginConfigurationProvider = new PluginConfigurationProvider(this.entityClient, this.logins)
		this.logins.addPostLoginAction(async () => pluginConfigurationProvider)
		this.pluginManager = new PluginManager(EnvProviderSingleton.envProvider, pluginConfigurationProvider, new DialogProvider())
		this.eventController.addEntityUpdatesListener(this.pluginManager.entityUpdatesListener)
		pluginConfigurationProvider.setPluginManager(this.pluginManager)

		this.Const = TutanotaConstants.Const
		if (!EnvProviderSingleton.envProvider.isBrowser()) {
			const { WebDesktopFacade } = await import("../common/native/WebDesktopFacade")
			const { WebMobileFacade } = await import("../common/native/WebMobileFacade.js")
			const { WebCommonNativeFacade } = await import("../common/native/WebCommonNativeFacade.js")
			const { WebInterWindowEventFacade } = await import("../common/native/WebInterWindowEventFacade.js")
			const { WebAuthnFacadeSendDispatcher } = await import("../../app-kit/native-bridge/common/generatedipc/dispatchers/WebAuthnFacadeSendDispatcher.js")
			const { createNativeInterfaces, createDesktopInterfaces } = await import("../common/native/NativeInterfaceFactory.js")
			const { OpenCalendarHandler } = await import("../common/native/OpenCalendarHandler.js")
			const openCalendarHandler = new OpenCalendarHandler(this.logins, async (mode: CalendarOperation, date: Date) => {
				const mailboxDetail = await this.mailboxModel.getUserMailboxDetails()
				const mailboxProperties = await this.mailboxModel.getMailboxProperties(mailboxDetail.mailboxGroupRoot)
				return await this.calendarEventModel(mode, getEventWithDefaultTimes(setNextHalfHour(new Date(date))), mailboxDetail, mailboxProperties, null)
			})
			const { OpenSettingsHandler } = await import("../common/native/OpenSettingsHandler.js")
			const openSettingsHandler = new OpenSettingsHandler(this.logins)

			this.transferProgressDispatcher = new TransferProgressDispatcher()

			// TODO: it would be nice to move this facade out of the ApplicationWindow
			this.mailboxImporter = {} as MigrationSyncFacade
			this.webMobileFacade = new WebMobileFacade(this.connectivityModel, CALENDAR_PREFIX)
			this.nativeInterfaces = createNativeInterfaces(
				this.webMobileFacade,
				new WebDesktopFacade(
					this.logins,
					async () => this.native,
					() => this.desktopSettingsFacade,
				),
				this.mailboxImporter,
				new WebInterWindowEventFacade(this.logins, WindowFacadeSingleton.windowFacade, deviceConfig),
				new WebCommonNativeFacade(
					this.logins,
					this.mailboxModel,
					this.usageTestController,
					async () => this.fileApp,
					async () => this.pushService,
					this.handleFileImport.bind(this),
					async (_userId: string, _address: string, _requestedPath: string | null) => {},
					(userId, action, date, eventId) => openCalendarHandler.openCalendar(userId, action, date, eventId),
					AppType.Calendar,
					(path) => openSettingsHandler.openSettings(path),
					this.blobFacade,
				),
				cryptoFacade,
				calendarFacade,
				alarmFacade,
				this.entityClient,
				this.logins,
				AppType.Calendar,
			)

			if (EnvProviderSingleton.envProvider.isDesktop() || EnvProviderSingleton.envProvider.isAdminClient()) {
				const desktopInterfaces = createDesktopInterfaces(this.native)
				this.searchTextFacade = desktopInterfaces.searchTextFacade
				this.interWindowEventSender = desktopInterfaces.interWindowEventSender
				this.webAuthn = new WebauthnClient(
					new WebAuthnFacadeSendDispatcher(this.native),
					this.domainConfigProvider(),
					EnvProviderSingleton.envProvider.isApp(),
				)
				if (EnvProviderSingleton.envProvider.isDesktop()) {
					this.desktopSettingsFacade = desktopInterfaces.desktopSettingsFacade
					this.desktopSystemFacade = desktopInterfaces.desktopSystemFacade
				}
			} else if (EnvProviderSingleton.envProvider.isAndroidApp() || EnvProviderSingleton.envProvider.isIOSApp()) {
				const { SystemPermissionHandler } = await import("../common/native/SystemPermissionHandler.js")
				this.systemPermissionHandler = new SystemPermissionHandler(this.systemFacade)
				this.webAuthn = new WebauthnClient(
					new WebAuthnFacadeSendDispatcher(this.native),
					this.domainConfigProvider(),
					EnvProviderSingleton.envProvider.isApp(),
				)

				this.systemFacade.storeServerRemoteOrigin(assertNotNull(env.staticUrl)).catch((e) => console.log("Failed to store remote URL: ", e))
			}
		}

		if (this.webAuthn == null) {
			this.webAuthn = new WebauthnClient(
				new BrowserWebauthn(navigator.credentials, this.domainConfigProvider().getCurrentDomainConfig()),
				this.domainConfigProvider(),
				EnvProviderSingleton.envProvider.isApp(),
			)
		}
		this.secondFactorHandler = new SecondFactorHandler(
			this.eventController,
			this.entityClient,
			this.webAuthn,
			this.loginFacade,
			this.domainConfigProvider(),
		)
		this.credentialsProvider = await this.createCredentialsProvider()
		this.loginListener = new PageContextLoginListener(this.secondFactorHandler, this.credentialsProvider)
		this.random = random

		this.newsModel = new NewsModel(this.serviceExecutor, deviceConfig, async (name: string) => {
			switch (name) {
				case "usageOptIn": {
					const { UsageOptInNews } = await import("../common/misc/news/items/UsageOptInNews.js")
					return new UsageOptInNews(this.newsModel, this.usageTestModel)
				}
				case "recoveryCode": {
					const { RecoveryCodeNews } = await import("../common/misc/news/items/RecoveryCodeNews.js")
					return new RecoveryCodeNews(this.newsModel, this.logins.getUserController(), this.recoverCodeFacade)
				}
				case "pinBiometrics": {
					const { PinBiometricsNews } = await import("../common/misc/news/items/PinBiometricsNews.js")
					return new PinBiometricsNews(this.newsModel, this.credentialsProvider, this.logins.getUserController().userId)
				}
				case "referralLink": {
					const { ReferralLinkNews } = await import("../common/misc/news/items/ReferralLinkNews.js")
					const dateProvider = await this.noZoneDateProvider()
					return new ReferralLinkNews(this.newsModel, dateProvider, this.logins.getUserController())
				}
				default:
					console.log(`No implementation for news named '${name}'`)
					return null
			}
		})

		this.fileController =
			this.nativeInterfaces == null ? new FileControllerBrowser(blobFacade) : new FileControllerNative(blobFacade, this.nativeInterfaces.fileApp)

		const { ContactModel } = await import("../common/contactsFunctionality/ContactModel.js")
		this.contactModel = new ContactModel(this.entityClient, this.logins, this.eventController, null)

		// THEME
		// We need it because we want to run tests in node and real HTMLSanitizer does not work there.
		const sanitizerStub: Partial<HtmlSanitizer> = {
			sanitizeHTML: () => {
				return {
					html: "",
					blockedExternalContent: 0,
					inlineImageCids: [],
					links: [],
				}
			},
			sanitizeSVG(svg, configExtra?) {
				throw new Error("stub!")
			},
			sanitizeFragment(html, configExtra?) {
				throw new Error("stub!")
			},
		}
		const selectedThemeFacade =
			EnvProviderSingleton.envProvider.isApp() || EnvProviderSingleton.envProvider.isDesktop()
				? new NativeThemeFacade(new LazyLoaded<ThemeFacade>(async () => calendarLocator.themeFacade))
				: new WebThemeFacade(deviceConfig)
		const lazySanitizer =
			EnvProviderSingleton.envProvider.getMode() === Mode.Test
				? () => Promise.resolve(sanitizerStub as HtmlSanitizer)
				: () => import("../common/misc/HtmlSanitizer").then(({ getHtmlSanitizer }) => getHtmlSanitizer())

		this.themeController = new ThemeController(
			theme,
			selectedThemeFacade,
			lazySanitizer,
			AppType.Calendar,
			this.whitelabelThemeGenerator,
			ClientDetectorSingleton.clientDetector,
		)

		// For native targets WebCommonNativeFacade notifies themeController because Android and Desktop do not seem to work reliably via media queries
		if (selectedThemeFacade instanceof WebThemeFacade) {
			selectedThemeFacade.addDarkListener(() => calendarLocator.themeController.reloadTheme())
		}
	}

	private async handleFileImport(filesUris: ReadonlyArray<string>) {
		const files = await this.fileApp.getFilesMetaData(filesUris)
		const areAllICSFiles = files.every((file) => file.mimeType === CALENDAR_MIME_TYPE)
		if (areAllICSFiles) {
			const [
				{ parseCalendarFile },
				{ CalendarImporter },
				{ importCalendarFile },
				{ EventSeriesResolver },
				{ ImportInteractionHandler },
				{ DefaultDateProvider },
			] = await Promise.all([
				import("../calendar-app/calendar/export/CalendarParser"),
				import("../common/calendar/import/CalendarImporter"),
				import("../common/calendar/gui/CalendarImporterDialog"),
				import("../common/calendar/import/EventSeriesResolver"),
				import("../common/calendar/gui/ImportInteractionHandler"),
				import("../common/calendar/date/CalendarUtils"),
			])
			let parsedEvents: ParsedEventAlarmTuple[] = []
			for (const fileRef of files) {
				const dataFile = await this.fileApp.readDataFile(fileRef.location)
				if (dataFile == null) continue

				const data = parseCalendarFile(dataFile)
				parsedEvents.push(...data.contents)
			}
			const calendarModel = await this.calendarModel()

			const defaultDateProvider = new DefaultDateProvider()
			await importCalendarFile(
				calendarModel,
				this.logins.getUserController(),
				parsedEvents,
				new CalendarImporter(
					calendarModel,
					new ImportInteractionHandler(),
					this.operationProgressTracker,
					new EventSeriesResolver(calendarModel, defaultDateProvider),
					defaultDateProvider.timeZone(),
				),
			)
		}
	}

	readonly calendarModel: () => Promise<CalendarModel> = lazyMemoized(async () => {
		const { DefaultDateProvider } = await import("../common/calendar/date/CalendarUtils")
		const { CalendarModel } = await import("./calendar/model/CalendarModel")
		const timeZone = new DefaultDateProvider().timeZone()
		return new CalendarModel(
			notifications,
			this.alarmScheduler,
			this.eventController,
			this.serviceExecutor,
			this.logins,
			this.progressTracker,
			this.operationProgressTracker,
			this.entityClient,
			this.mailboxModel,
			this.calendarFacade,
			this.fileController,
			this.contactModel,
			timeZone,
			!EnvProviderSingleton.envProvider.isBrowser() ? this.externalCalendarFacade : null,
			deviceConfig,
			!EnvProviderSingleton.envProvider.isBrowser() ? this.pushService : null,
			this.syncTracker,
			lang,
		)
	})

	readonly calendarInviteHandler: () => Promise<CalendarInviteHandler> = lazyMemoized(async () => {
		const { CalendarInviteHandler } = await import("./calendar/view/CalendarInvites.js")
		const { calendarNotificationSender } = await import("./calendar/view/CalendarNotificationSender.js")
		return new CalendarInviteHandler(this.mailboxModel, await this.calendarModel(), this.logins, calendarNotificationSender, (...arg) =>
			this.sendMailModel(...arg),
		)
	})

	readonly calendarEventUpdateCoordinator: () => Promise<CalendarEventUpdateCoordinator> = lazyMemoized(async () => {
		const { CalendarEventUpdateCoordinator } = await import("./calendar/model/CalendarEventUpdateCoordinator")
		const calendarModel = await this.calendarModel()
		const connectivityModel: WebsocketConnectivityModel = this.connectivityModel
		return new CalendarEventUpdateCoordinator(
			connectivityModel,
			calendarModel,
			this.eventController,
			this.entityClient,
			this.mailboxModel,
			this.syncTracker,
		)
	})

	private alarmScheduler: () => Promise<AlarmScheduler> = lazyMemoized(async () => {
		const { AlarmScheduler } = await import("../common/calendar/date/AlarmScheduler")
		const { DefaultDateProvider } = await import("../common/calendar/date/CalendarUtils")
		const dateProvider = new DefaultDateProvider()
		return new AlarmScheduler(dateProvider, await this.scheduler())
	})

	private async scheduler(): Promise<SchedulerImpl> {
		const dateProvider = await this.noZoneDateProvider()
		return new SchedulerImpl(dateProvider, window, window)
	}

	async calendarEventPreviewModel(
		selectedEvent: CalendarEvent,
		calendars: ReadonlyMap<string, CalendarInfo>,
		highlightedTokens: readonly SearchToken[],
	): Promise<CalendarEventPreviewViewModel> {
		const [{ findAttendeeInAddresses }, { getEventType }, { CalendarEventPreviewViewModel }, { resolveAlarmsForEvent }, mailboxDetails] = await Promise.all(
			[
				import("../common/api/common/utils/CommonCalendarUtils.js"),
				import("./calendar/gui/CalendarGuiUtils.js"),
				import("./calendar/gui/eventpopup/CalendarEventPreviewViewModel.js"),
				import("./calendar/gui/eventeditor-model/CalendarEventModel"),
				this.mailboxModel.getUserMailboxDetails(),
			],
		)

		const userController = this.logins.getUserController()

		const [mailboxProperties, customer] = await Promise.all([
			this.mailboxModel.getMailboxProperties(mailboxDetails.mailboxGroupRoot),
			userController.reloadCustomer(),
		])

		const ownMailAddresses = getEnabledMailAddressesWithUser(mailboxDetails, userController.userGroupInfo)
		const ownAttendee: CalendarEventAttendee | null = findAttendeeInAddresses(selectedEvent.attendees, ownMailAddresses)
		const eventType = getEventType(selectedEvent, calendars, ownMailAddresses, userController)
		const hasBusinessFeature = isCustomizationEnabledForCustomer(customer, FeatureType.BusinessFeatureEnabled) || (await userController.isNewPaidPlan())
		const lazyIndexEntry = async () =>
			selectedEvent.uid != null && selectedEvent._ownerGroup != null
				? this.calendarFacade.getEventsByUid(selectedEvent.uid, selectedEvent._ownerGroup)
				: null
		const calendarModel = await this.calendarModel()

		const alarms: Array<AlarmInterval> | Error = await resolveAlarmsForEvent(
			selectedEvent.alarmInfos,
			calendarModel,
			this.logins.getUserController().user,
		).catch((e) => {
			console.error(e)
			return e
		})

		const popupModel = new CalendarEventPreviewViewModel(
			selectedEvent,
			calendarModel,
			eventType,
			hasBusinessFeature,
			ownAttendee,
			lazyIndexEntry,
			async (mode: CalendarOperation, event: CalendarEvent) => this.calendarEventModel(mode, event, mailboxDetails, mailboxProperties, null),
			this.calendarInviteHandler,
			alarms,
			highlightedTokens,
		)

		// If we have a preview model we want to display the description
		// so makes sense to already sanitize it after building the event
		await popupModel.sanitizeDescription()

		return popupModel
	}

	async calendarContactPreviewModel(event: CalendarEvent, contact: Contact, canEdit: boolean): Promise<CalendarContactPreviewViewModel> {
		const { CalendarContactPreviewViewModel } = await import("./calendar/gui/eventpopup/CalendarContactPreviewViewModel.js")
		return new CalendarContactPreviewViewModel(event, contact, canEdit)
	}

	postLoginActions: () => Promise<PostLoginActions> = lazyMemoized(async () => {
		const { PostLoginActions } = await import("../common/login/PostLoginActions")
		return new PostLoginActions(
			this.credentialsProvider,
			this.secondFactorHandler,
			this.connectivityModel,
			this.logins,
			await this.noZoneDateProvider(),
			this.entityClient,
			this.userManagementFacade,
			this.customerFacade,
			this.themeController,
			this.syncTracker,
			() => this.showSetupWizard(),
			() => this.updateClients(),
			this.loginFacade,
			this.pluginManager,
		)
	})

	showSetupWizard = async () => {
		if (EnvProviderSingleton.envProvider.isApp()) {
			const { showSetupWizard } = await import("../common/native/wizard/SetupWizard.js")
			return showSetupWizard(
				this.systemPermissionHandler,
				this.pushService,
				this.webMobileFacade,
				null,
				this.systemFacade,
				this.credentialsProvider,
				null,
				deviceConfig,
				false,
			)
		}
	}

	async updateClients(): Promise<void> {
		if (EnvProviderSingleton.envProvider.isApp()) {
			if (EnvProviderSingleton.envProvider.isAndroidApp()) {
				this.nativeInterfaces?.mobileSystemFacade.openLink("market://details?id=de.tutao.calendar")
			} else if (EnvProviderSingleton.envProvider.isIOSApp()) {
				this.nativeInterfaces?.mobileSystemFacade.openLink("itms-apps://itunes.apple.com/app/id6657977811")
			}
		}
	}

	readonly credentialFormatMigrator: () => Promise<CredentialFormatMigrator> = lazyMemoized(async () => {
		const { CredentialFormatMigrator } = await import("../common/misc/credentials/CredentialFormatMigrator.js")
		if (EnvProviderSingleton.envProvider.isDesktop()) {
			return new CredentialFormatMigrator(deviceConfig, this.nativeCredentialsFacade, null)
		} else if (EnvProviderSingleton.envProvider.isApp()) {
			return new CredentialFormatMigrator(deviceConfig, this.nativeCredentialsFacade, this.systemFacade)
		} else {
			return new CredentialFormatMigrator(deviceConfig, null, null)
		}
	})

	// For testing argon2 migration after login. The production server will reject this request.
	// This can be removed when we enable the migration.
	async changeToBycrypt(passphrase: string): Promise<unknown> {
		const currentUser = this.logins.getUserController().user
		return this.loginFacade.migrateKdfType(KdfType.Bcrypt, passphrase, currentUser)
	}

	/**
	 * Factory method for credentials provider that will return an instance injected with the implementations appropriate for the platform.
	 */
	private async createCredentialsProvider(): Promise<CredentialsProvider> {
		const { CredentialsProvider } = await import("../common/misc/credentials/CredentialsProvider.js")
		if (EnvProviderSingleton.envProvider.isDesktop() || EnvProviderSingleton.envProvider.isApp()) {
			return new CredentialsProvider(
				this.nativeCredentialsFacade,
				this.sqlCipherFacade,
				EnvProviderSingleton.envProvider.isDesktop() ? this.interWindowEventSender : null,
			)
		} else {
			const { WebCredentialsFacade } = await import("../common/misc/credentials/WebCredentialsFacade.js")
			return new CredentialsProvider(new WebCredentialsFacade(deviceConfig), null, null)
		}
	}

	readonly groupSettingsModel: lazy<Promise<GroupSettingsModel>> = lazyMemoized(async () => {
		const { GroupSettingsModel } = await import("../common/sharing/model/GroupSettingsModel.js")
		return new GroupSettingsModel(this.entityClient, this.logins)
	})
	async calendarSearchViewModelFactory(): Promise<() => CalendarSearchViewModel> {
		const { CalendarSearchViewModel } = await import("./calendar/search/view/CalendarSearchViewModel.js")
		const calendarModel = await this.calendarModel()
		const calendarSearchModel = await this.calendarSearchModel()
		const redraw = await this.redraw
		const router = await this.scopedSearchRouter()
		return () =>
			new CalendarSearchViewModel(
				calendarModel,
				this.logins,
				calendarSearchModel,
				router,
				this.eventController,
				this.entityClient,
				this.mailboxModel,
				(...args) => this.calendarEventModel(...args),
				(...args) => this.calendarEventPreviewModel(...args),
				redraw,
			)
	}
}

export type ICalendarLocator = Readonly<CalendarLocator>

export const calendarLocator: ICalendarLocator = new CalendarLocator()

if (typeof window !== "undefined") {
	// window.tutao.locator = calendarLocator
}
