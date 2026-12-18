import o from "@tutao/otest"
import "./misc/WebsocketConnectivityModelTest"
import "./restClient/RestErrorTest.js"
import "./app-env/TutanotaErrorTest.js"
import "./api/common/mail/CommonMailUtilsTest.js"
import "./api/common/utils/BirthdayUtilsTest.js"
import "./api/common/utils/CommonFormatterTest.js"
import "./typerefs/EntityUtilsTest.js"
import "./typerefs/EntityFunctionsTest.js"
import "./api/common/utils/FileUtilsTest.js"
import "./api/common/utils/LoggerTest.js"
import "./api/common/utils/PlainTextSearchTest.js"
import "./api/common/utils/migrationImportUtils/MigrationImportUtilsTest.js"
import "./api/common/utils/PlainTextToHtmlConverterTest.js"
import "./api/worker/facades/MailboxMigrationFacadeTest.js"
import "./api/worker/facades/ImportMailFacadeTest.js"
import "./api/worker/utils/migration/MailboxImporterTest"
import "./settings/migration/MailboxMigrationControllerTest.js"
import "./settings/migration/oauth/OAuthHandlerTest.js"
import "./settings/migration/oauth/MigrationErrorHandlerTest.js"
import "./settings/googleCalendarSync/GoogleCalendarAvailabilityTest.js"
import "./settings/googleCalendarSync/GoogleCalendarSyncControllerTest.js"
import "./api/main/EntropyCollectorTest.js"
import "./api/main/SyncTrackerTest.js"
import "./instance-pipeline/CompressionTest.js"
import "./api/worker/EventBusClientTest.js"
import "./api/worker/EventBusEventCoordinatorTest.js"
import "./restClient/SuspensionHandlerTest"
import "./api/worker/UrlifierTest.js"
import "./network/crypto/AsymmetricCryptoFacadeTest.js"
import "./api/worker/crypto/CompatibilityTest.js"
import "./instance-pipeline/CryptoMapperTest.js"
import "./instance-pipeline/InstancePipelineTest.js"
import "./instance-pipeline/EncryptionContextPathTest.js"
import "./network/crypto/CryptoFacadeTest.js"
import "./instance-pipeline/CryptoWrapperTest.js"
import "./instance-pipeline/EntityAdapterTest.js"
import "./instance-pipeline/ModelMapperTest.js"
import "./instance-pipeline/EntityUtilsTest.js"
import "./instance-pipeline/ModelMapperTransformationsTest.js"
import "./instance-pipeline/TypeMapperTest.js"
import "./instance-pipeline/ApplicationTypesFacadeTest.js"
import "./instance-pipeline/CanonicalIdTest.js"
import "./instance-pipeline/InstanceTypeContextTest.js"
import "./network/facades/BlobAccessTokenFacadeTest.js"
import "./api/worker/facades/BlobFacadeTest.js"
import "./api/worker/facades/CalendarFacadeTest.js"
import "./api/worker/facades/AlarmFacadeTest.js"
import "./api/worker/facades/IndexedDbConfigurationDatabaseTest.js"
import "./api/worker/facades/ContactFacadeTest.js"
import "./api/worker/facades/DriveFacadeTest.js"
import "./api/worker/facades/DriveFileSharingFacadeTest.js"
import "./network/facades/lazy/GroupManagementFacadeTest.js"
import "./network/facades/lazy/ShareFacadeTest.js"
import "./network/crypto/facades/AdminKeyLoaderFacadeTest.js"
import "./api/worker/facades/IdentityKeyCreatorTest.js"
import "./api/worker/facades/InstanceKeyFacadeTest.js"
import "./api/worker/facades/InstanceKeyProviderMakerTest.js"
import "./network/crypto/facades/KeyAuthenticationFacadeTest.js"
import "./network/crypto/facades/KeyCacheTest.js"
import "./network/crypto/facades/KeyLoaderFacadeTest.js"
import "./network/crypto/facades/KeyRotationFacadeTest.js"
import "./network/crypto/facades/KyberFacadeTest.js"
import "./network/LoginFacadeTest.js"
import "./api/worker/facades/MailAddressFacadeTest.js"
import "./api/worker/facades/CustomerFacadeTest.js"
import "./api/worker/facades/MailExportFacadeTest.js"
import "./api/worker/facades/MailExportTokenFacadeTest.js"
import "./api/worker/facades/MailFacadeTest.js"
import "./network/crypto/facades/PQFacadeTest.js"
import "./network/crypto/facades/PQMessageTest.js"
import "./network/crypto/facades/PublicEncryptionKeyProviderTest.js"
import "./network/crypto/facades/PublicEncryptionKeyCacheTest.js"
import "./network/crypto/facades/PublicIdentityKeyProviderTest.js"
import "./network/offline/IdentityKeyTrustDatabaseTest.js"
import "./network/crypto/facades/RolloutFacadeTest.js"
import "./api/worker/facades/RsaPqPerformanceTest.js"
import "./network/UserFacadeTest.js"
import "./network/crypto/facades/PublicKeySignatureFacadeTest.js"
import "./network/crypto/facades/InstanceSessionKeysCacheTest.js"
import "./api/worker/invoicegen/PdfInvoiceGeneratorTest.js"
import "./api/worker/invoicegen/XRechnungInvoiceGeneratorTest.js"
import "./api/worker/pdf/DeflaterTest.js"
import "./api/worker/pdf/PdfDocumentTest.js"
import "./api/worker/pdf/PdfObjectTest.js"
import "./api/worker/pdf/PdfWriterTest.js"
import "./api/worker/rest/CacheStorageProxyTest.js"
import "./api/worker/rest/CborDateEncoderTest.js"
import "./api/worker/rest/EntityRestCacheTest.js"
import "./network/EntityRestClientTest.js"
import "./api/worker/rest/EphemeralCacheStorageTest.js"
import "./network/offline/CachingOfflineStorageTest.js"
import "./instance-pipeline/PatchGeneratorTest.js"
import "./instance-pipeline/ParsedValueTest.js"
import "./network/ServiceExecutorTest.js"
import "./api/worker/search/BulkMailLoaderTest.js"
import "./api/worker/search/ContactIndexerTest.js"
import "./api/worker/search/EventQueueTest.js"
import "./api/worker/search/IndexUtilsTest.js"
import "./api/worker/search/IndexerCoreTest.js"
import "./api/worker/search/IndexerPromiseUtilsTest.js"
import "./api/worker/search/IndexedDbIndexerTest.js"
import "./api/worker/search/WebMailIndexerTest.js"
import "./api/worker/search/OfflineMailIndexerTest.js"
import "./api/worker/search/MailIndexerTest.js"
import "./api/worker/search/IndexedDbMailIndexerBackendTest.js"
import "./api/worker/search/IndexedDbSearchFacadeTest.js"
import "./api/worker/search/SearchIndexEncodingTest.js"
import "./api/worker/search/SuggestionFacadeTest.js"
import "./serviceworker/SwTest.js"
import "./network/crypto/facades/lazy/KeyVerificationFacadeTest.js"
import "./api/worker/utils/SleepDetectorTest.js"
import "./api/worker/utils/spamClassification/HashingVectorizerTest.js"
import "./api/worker/utils/spamClassification/SpamClassifierDataDealerTest.js"
import "./api/worker/utils/spamClassification/PreprocessPatternsTest.js"
import "./calendar/AlarmSchedulerTest.js"
import "./calendar/CalendarAgendaViewTest.js"
import "./calendar/CalendarGuiUtilsTest.js"
import "./calendar/ics-export/CalendarExporterTest.js"
import "./calendar/ics-import/CalendarImporterTest.js"
import "./calendar/ics-import/ImportExportUtilsTest.js"
import "./calendar/ics-import/EventSeriesResolverTest.js"
import "./calendar/CalendarInvitesTest.js"
import "./calendar/CalendarModelTest.js"
import "./calendar/CalendarEventUpdateCoordinatorTest.js"
import "./calendar/CalendarUtilsTest.js"
import "./calendar/CalendarViewModelTest.js"
import "./calendar/date/TimeTest.js"
import "./calendar/EventDragHandlerTest.js"
import "./calendar/eventeditor/CalendarEventAlarmModelTest.js"
import "./calendar/eventeditor/CalendarEventModelTest.js"
import "./calendar/eventeditor/CalendarEventWhenModelTest.js"
import "./calendar/eventeditor/CalendarEventWhoModelTest.js"
import "./calendar/eventeditor/CalendarNotificationModelTest.js"
import "./calendar/CalendarEventsRepositoryTest.js"
import "./calendar/DateTimeTextFormatterUtilsTest.js"
import "./calendar/ics-import/CalendarParserTest"
import "./contacts/ContactListEditorTest.js"
import "./contacts/ContactMergeUtilsTest.js"
import "./contacts/ContactUtilsTest.js"
import "./contacts/VCardExporterTest.js"
import "./contacts/VCardImporterTest.js"
import "./drive/DriveViewModelTest.js"
import "./drive/DriveMimeUtilsTest.js"
import "./file/FileControllerTest.js"
import "./gui/ColorTest.js"
import "./gui/GuiUtilsTest.js"
import "./gui/ScopedRouterTest.js"
import "./gui/ThemeControllerTest.js"
import "./gui/animation/AnimationsTest.js"
import "./gui/base/QrCodeScannerTest.js"
import "./gui/base/WizardDialogNTest.js"
import "./gui/base/WizardTest.js"
import "./login/LoginViewModelTest.js"
import "./login/PostLoginUtilsTest.js"
import "./mail/inboxrules/InboxRuleHandlerTest.js"
import "./mail/inboxrules/LegacyInboxRuleHandlerTest.js"
import "./mail/inboxrules/ExpandedInboxRuleHandlerTest.js"
import "./mail/ProcessInboxHandlerTest.js"
import "./mail/KnowledgeBaseSearchFilterTest.js"
import "./mail/MailModelTest.js"
import "./mail/MailUtilsSignatureTest.js"
import "./mail/CompanyEmailSignatureTest.js"
import "./mail/SendMailModelTest.js"
import "./mail/TemplateSearchFilterTest.js"
import "./mail/export/BundlerTest.js"
import "./mail/export/ExporterTest.js"
import "./mail/model/ConversationListModelTest.js"
import "./mail/model/FolderSystemTest.js"
import "./mail/model/MailListModelTest.js"
import "./mail/view/ConversationViewModelTest.js"
import "./mail/view/MailViewModelTest.js"
import "./mail/view/MailViewerViewModelTest.js"
import "./mail/editor/ParsePastedInputTest.js"
import "./mail/gui/date/TimeOverviewTest"
import "./app-env/ClientDetectorTest.js"
import "./misc/DeviceConfigTest.js"
import "./misc/FormatValidatorTest.js"
import "./misc/FormatterTest.js"
import "./misc/HtmlSanitizerTest.js"
import "./misc/UserSatisfactionDialogTests.js"
import "./misc/RecipientKeyVerificationRecoveryModelTest.js"
import "./misc/LanguageViewModelTest.js"
import "./misc/ListElementListModelTest.js"
import "./misc/ListModelTest.js"
import "./misc/NewsModelTest.js"
import "./misc/OutOfOfficeNotificationTest.js"
import "./misc/ParserTest.js"
import "./misc/PasswordGeneratorTest.js"
import "./misc/PasswordModelTest.js"
import "./misc/PasswordUtilsTest.js"
import "./misc/RecipientsModelTest.js"
import "./misc/SchedulerTest.js"
import "./misc/UsageTestModelTest.js"
import "./misc/credentials/CredentialsProviderTest.js"
import "./misc/news/items/ReferralLinkNewsTest.js"
import "./misc/parsing/MailAddressParserTest.js"
import "./misc/webauthn/WebauthnClientTest.js"
import "./native/main/MailExportControllerTest.js"
import "./settings/TemplateEditorModelTest.js"
import "./settings/UserDataExportTest.js"
import "./settings/login/secondfactor/SecondFactorEditModelTest.js"
import "./settings/mailaddress/MailAddressTableModelTest.js"
import "./settings/whitelabel/CustomColorEditorViewModelTest.js"
import "./settings/keymanagement/KeyVerificationModelTest.js"
import "./subscription/CreditCardViewModelTest.js"
import "./subscription/PriceUtilsTest.js"
import "./subscription/SignupFormTest.js"
import "./subscription/CaptchaTest.js"
import "./subscription/SubscriptionUtilsTest.js"
import "./support/FaqModelTest.js"
import "./translations/TranslationKeysTest.js"
import "./api/worker/search/IndexedDbContactIndexerBackendTest.js"
import "./api/worker/search/IndexedDbContactSearchFacadeTest.js"
import "./api/worker/search/OfflineStorageContactIndexerBackendTest.js"
import "./api/worker/search/OfflineStorageContactSearchFacadeTest.js"
import "./api/worker/rest/CustomUserCacheHandlerTest.js"
import "./api/common/utils/QueryTokenUtilsTest.js"
import "./instance-pipeline/PatchMergerTest.js"
import "./contacts/ContactModelTest.js"
import "./api/worker/search/OfflinestorageIndexerTest.js"
import "./misc/parsing/ParserCombinatorTest.js"
import "./sharing/GroupSettingsModelTest.js"
import "./mail/editor/OpenLocallySavedDraftActionTest.js"
import "./mail/SpamClassificationHandlerTest.js"
import "./misc/quickactions/QuickActionsModelTest.js"
import "./calendar/CalendarTimeGridTest"
import "./calendar/AllDaySectionTest"
import "./mail/view/LabelsPopupViewModelTest.js"
import "./settings/NotificationSettingsViewerModelTest.js"
import "./drive/DriveTransferControllerTest.js"
import "./api/worker/IndexedDbLastProcessedEventBatchStorageFacadeTest.js"
import "./licc/ParserTest.js"
import "./crypto/AesTest.js"
import "./crypto/AesKeyTest.js"
import "./crypto/BcryptTest.js"
import "./crypto/Argon2idTest.js"
import "./crypto/SymmetricCipherUtilsTest.js"
import "./crypto/SymmetricKeyDeriverTest.js"
import "./crypto/SymmetricCipherFacadeTest.js"
import "./crypto/AesCbcFacadeTest.js"
import "./crypto/Ed25519Test.js"
import "./crypto/KeyEncryptionTest.js"
import "./crypto/MurmurHashTest.js"
import "./crypto/RandomizerTest.js"
import "./crypto/RsaTest.js"
import "./crypto/Sha1Test.js"
import "./crypto/Sha256Test.js"
import "./crypto/HkdfTest.js"
import "./crypto/TotpVerifierTest.js"
import "./crypto/X25519Test.js"
import "./crypto/KyberTest.js"
import "./crypto/HmacTest.js"
import "./crypto/Blake3Test.js"
import "./crypto/AeadFacadeTest.js"
import "./ui/AttachmentBubbleTest.js"
import "./usagetests/UsageTestAll.js"
import "./utils/UtilsTest.js"
import "./utils/MapUtilsTest.js"
import "./utils/ArrayUtilsTest.js"
import "./utils/CollectionUtilsTest.js"
import "./utils/EncodingTest.js"
import "./utils/PromiseUtilTest.js"
import "./utils/SortedArrayTest.js"
import "./utils/MathUtilsTest.js"
import "./utils/LazyLoadedTest.js"
import "./utils/CsvTest.js"
import "./utils/TokenizerTest.js"
import "./utils/FormatUtilsTest.js"
import "./app-env/TimeConstants.js"
import "./crypto/InstanceDecryptorTest.js"
import "./crypto/ParsedCiphertextTest.js"
import "./crypto/ValueDecryptorTest.js"
import "./drive/DriveFilePickerTest.js"
import "./drive/DriveTransferStackTest.js"
import "./calendar/CalendarSearchTest.js"
import "./drive/DriveSearchModelTest.js"
import "./drive/DriveModelTest.js"
import "./plugin-kit/sdk/PluginIdTest.js"
import "./plugin-kit/sdk/PluginApiTest.js"
import "./plugin-kit/plugin-manager/hostApi/UiHostTest.js"
import "./plugin-kit/plugin-manager/hostApi/WindowHostTest.js"
import "./plugin-kit/plugin-manager/hostApi/PluginHostTest.js"
import "./plugin-kit/plugin-manager/PluginManagerTest.js"
import "./plugin-kit/plugins/nextcloud/NextcloudPluginTest.js"
import "./plugin-kit/plugins/nextcloud/NextcloudApiTest.js"
import "./drive/DriveUtilsTest.js"

import * as td from "testdouble"
import { EntropySource } from "../../src/platform-kit/crypto"
import { EnvProvider, Mode } from "../../src/platform-kit/app-env"
import { assert } from "../../src/lang-api/common"

export async function run({
	integration,
	filter,
	regexp,
	exclude,
}: {
	integration?: boolean
	filter?: string
	regexp?: string
	exclude?: string
} = {}) {
	await setupSuite({ integration })
	const result = await o.run({ filter, regexp, exclude })

	o.printReport(result)

	return result
}

async function setupSuite({ integration }: { integration?: boolean }) {
	const { random } = await import("../../src/platform-kit/crypto")
	const { WorkerImpl } = await import("../../src/applications/mail-app/workerUtils/worker/WorkerImpl")
	globalThis.testWorker = WorkerImpl

	if (typeof process !== "undefined") {
		if (integration) {
			console.log("\nRunning with integration tests because was run with -i\n")
			await import("./api/main/WorkerTest.js")
			await import("./IntegrationTest.js")
		} else {
			console.log("\nRunning without integration tests because run without -i\n")
		}
	}

	if (typeof process !== "undefined") {
		// set up the Entropy for all testcases

		await random.addEntropy([{ data: 36, entropy: 256, source: EntropySource.Key }])
		await import("./api/worker/utils/spamClassification/SparseVectorCompressorTest.js")
		await import("./api/worker/utils/spamClassification/SpamMailProcessorTest.js")
		await import("./api/worker/utils/spamClassification/SpamClassifierTest.js")
		await import("./network/offline/OfflineStorageMigratorTest.js")
		await import("./network/offline/migrations/offline-v14.js")
		await import("./network/offline/migrations/offline-v15.js")
		await import("./network/offline/OfflineStorageTest.js")
		await import("./desktop/ApplicationWindowTest.js")
		await import("./desktop/DesktopContextMenuTest.js")
		await import("./desktop/DesktopCryptoFacadeTest.js")
		await import("./desktop/DesktopKeyStoreFacadeTest.js")
		await import("./desktop/notifications/DesktopNotifierTest.js")
		await import("./desktop/CommandExecutorTest.js")
		await import("./desktop/notifications/WindowsNotificationFactoryTest.js")
		await import("./desktop/ElectronUpdaterTest.js")
		await import("./desktop/PathUtilsTest.js")
		await import("./desktop/SocketeerTest.js")
		await import("./desktop/config/ConfigFileTest.js")
		await import("./desktop/config/DesktopConfigTest.js")
		await import("./desktop/DesktopUtilsTest.js")
		await import("./desktop/config/migrations/DesktopConfigMigratorTest.js")
		await import("./desktop/credentials/AppPassHandlerTest.js")
		await import("./desktop/credentials/DesktopCredentialsStorageTest.js")
		await import("./desktop/credentials/DesktopNativeCredentialsFacadeTest.js")
		await import("./desktop/credentials/KeychainEncryptionTest.js")
		await import("./desktop/db/OfflineDbFacadeTest.js")
		await import("./desktop/db/dbUtilsTest.js")
		await import("./desktop/export/DesktopExportFacadeTest.js")
		await import("./desktop/files/DesktopFileFacadeTest.js")
		await import("./desktop/migration/DesktopMigrationSyncSystemFacadeTest.js")
		await import("./desktop/migration/mailparser/MailParserUtilsTest.js")
		await import("./desktop/DesktopOauthWindowFacadeTest.js")
		await import("./desktop/migration/imapsync/ImapSyncSessionTest.js")
		await import("./desktop/migration/imapsync/DifferentialUidLoaderTest.js")
		await import("./desktop/migration/imapsync/ImapSyncSessionProcessTest.js")
		await import("./desktop/migration/m365sync/M365SyncSessionTest.js")
		await import("./desktop/migration/m365sync/GraphApiClientTest.js")
		await import("./desktop/migration/gmailsync/GmailSyncSessionTest.js")
		await import("./desktop/migration/gmailsync/GmailApiClientTest.js")
		await import("./desktop/migration/ApiClientRequestPacerTest.js")
		await import("./desktop/googlecalendarsync/DesktopGoogleCalendarSyncFacadeTest.js")
		await import("./desktop/files/TempFsTest.js")
		await import("./desktop/files/TempFsTest.js")
		await import("./desktop/integration/DesktopIntegratorTest.js")
		await import("./desktop/integration/WindowsRegistryFacadeTest.js")
		await import("./desktop/net/ProtocolProxyTest.js")
		await import("./desktop/net/NetAgentTest.js")
		await import("./desktop/sse/DesktopAlarmSchedulerTest.js")
		await import("./desktop/sse/DesktopAlarmStorageTest.js")
		await import("./desktop/sse/SecretStorageTest.js")
		await import("./desktop/sse/SseClientTest.js")
		await import("./desktop/sse/TutaNotificationHandlerTest.js")
		await import("./desktop/sse/TutaSseFacadeTest.js")
		await import("./api/worker/search/OfflineStoragePersistenceTest.js")
		await import("./api/worker/search/OfflineStorageSearchFacadeTest.js")
		await import("./api/worker/facades/OfflineStorageAutosaveFacadeTest.js")
		await import("./api/worker/facades/OfflineStorageSpamClassifierStorageFacadeTest.js")
		await import("./restClient/RestClientTest.js")
		await import("./api/worker/facades/OfflineConfigurationDatabaseTest.js")
	}

	// testdouble complains about certain mocking related code smells, and also prints a warning whenever you replace a property on an object.
	// it's very very noisy, so we turn it off
	td.config({
		ignoreWarnings: true,
	})

	o.before(async function () {
		// setup the Entropy for all testcases
		await random.addEntropy([{ data: 36, entropy: 256, source: EntropySource.Key }])
	})

	o.beforeEach(() => {
		assert(EnvProvider.isTest(), `Expected to be test. Got: ${globalThis.env.mode}`)
	})

	o.afterEach(() => {
		td.reset()
		Object.assign(globalThis.env, { mode: Mode.Test })
	})
}
