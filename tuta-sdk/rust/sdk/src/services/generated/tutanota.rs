// @generated
#![allow(unused_imports, dead_code, unused_variables)]
use crate::ApiCallError;
use crate::entities::Entity;
use crate::services::{PostService, GetService, PutService, DeleteService, Service, Executor, ExtraServiceParams};
use crate::bindings::rest_client::HttpMethod;
use crate::services::hidden::Nothing;
use crate::entities::generated::tutanota::ApplyLabelServicePostIn;
use crate::entities::generated::tutanota::UserAreaGroupPostData;
use crate::entities::generated::tutanota::CreateGroupPostReturn;
use crate::entities::generated::tutanota::CalendarDeleteIn;
use crate::entities::generated::tutanota::ChangePrimaryAddressServicePutIn;
use crate::entities::generated::tutanota::ClientClassifierResultPostIn;
use crate::entities::generated::tutanota::UserAreaGroupDeleteData;
use crate::entities::generated::tutanota::CustomerAccountCreateData;
use crate::entities::generated::tutanota::DraftCreateData;
use crate::entities::generated::tutanota::DraftCreateReturn;
use crate::entities::generated::tutanota::DraftUpdateData;
use crate::entities::generated::tutanota::DraftUpdateReturn;
use crate::entities::generated::tutanota::EncryptTutanotaPropertiesData;
use crate::entities::generated::tutanota::EntropyData;
use crate::entities::generated::tutanota::ExternalUserData;
use crate::entities::generated::tutanota::GroupInvitationPostData;
use crate::entities::generated::tutanota::GroupInvitationPostReturn;
use crate::entities::generated::tutanota::GroupInvitationPutData;
use crate::entities::generated::tutanota::GroupInvitationDeleteData;
use crate::entities::generated::tutanota::ImapFolderPostIn;
use crate::entities::generated::tutanota::ImapFolderPostOut;
use crate::entities::generated::tutanota::ImapFolderDeleteIn;
use crate::entities::generated::tutanota::ImapPostIn;
use crate::entities::generated::tutanota::ImapPostOut;
use crate::entities::generated::tutanota::ImapPutIn;
use crate::entities::generated::tutanota::ImapDeleteIn;
use crate::entities::generated::tutanota::ImportMailPostIn;
use crate::entities::generated::tutanota::ImportMailPostOut;
use crate::entities::generated::tutanota::ImportMailGetIn;
use crate::entities::generated::tutanota::ImportMailGetOut;
use crate::entities::generated::tutanota::ListUnsubscribeData;
use crate::entities::generated::tutanota::MailExportTokenServicePostOut;
use crate::entities::generated::tutanota::CreateMailFolderData;
use crate::entities::generated::tutanota::CreateMailFolderReturn;
use crate::entities::generated::tutanota::UpdateMailFolderData;
use crate::entities::generated::tutanota::DeleteMailFolderData;
use crate::entities::generated::tutanota::MailForwardingPostIn;
use crate::entities::generated::tutanota::MailForwardingPostOut;
use crate::entities::generated::tutanota::MailForwardingPutIn;
use crate::entities::generated::tutanota::MailForwardingDeleteIn;
use crate::entities::generated::tutanota::MailForwardingVerificationPostIn;
use crate::entities::generated::tutanota::MailForwardingVerificationPostOut;
use crate::entities::generated::tutanota::MailForwardingVerificationPutIn;
use crate::entities::generated::tutanota::MailForwardingVerificationPutOut;
use crate::entities::generated::tutanota::CreateMailGroupData;
use crate::entities::generated::tutanota::MailGroupPostOut;
use crate::entities::generated::tutanota::DeleteGroupData;
use crate::entities::generated::tutanota::DeleteMailData;
use crate::entities::generated::tutanota::MailboxMigrationFolderPostIn;
use crate::entities::generated::tutanota::MailboxMigrationFolderPostOut;
use crate::entities::generated::tutanota::MailboxMigrationFolderDeleteIn;
use crate::entities::generated::tutanota::MailboxMigrationOauthConfigGetIn;
use crate::entities::generated::tutanota::MailboxMigrationOauthConfigGetOut;
use crate::entities::generated::tutanota::MailboxMigrationPostIn;
use crate::entities::generated::tutanota::MailboxMigrationPostOut;
use crate::entities::generated::tutanota::MailboxMigrationPutIn;
use crate::entities::generated::tutanota::MailboxMigrationDeleteIn;
use crate::entities::generated::tutanota::ManageLabelServicePostIn;
use crate::entities::generated::tutanota::ManageLabelServicePostOut;
use crate::entities::generated::tutanota::ManageLabelServicePutIn;
use crate::entities::generated::tutanota::ManageLabelServiceDeleteIn;
use crate::entities::generated::tutanota::MoveMailData;
use crate::entities::generated::tutanota::MoveMailPostOut;
use crate::entities::generated::tutanota::NewsIn;
use crate::entities::generated::tutanota::NewsOut;
use crate::entities::generated::tutanota::PopulateClientSpamTrainingDataPostIn;
use crate::entities::generated::tutanota::ProcessInboxPostIn;
use crate::entities::generated::tutanota::ReceiveInfoServiceData;
use crate::entities::generated::tutanota::ReceiveInfoServicePostOut;
use crate::entities::generated::tutanota::ReportMailPostData;
use crate::entities::generated::tutanota::ResolveConversationsServiceGetIn;
use crate::entities::generated::tutanota::ResolveConversationsServiceGetOut;
use crate::entities::generated::tutanota::SendDraftData;
use crate::entities::generated::tutanota::SendDraftReturn;
use crate::entities::generated::tutanota::SendDraftDeleteIn;
use crate::entities::generated::tutanota::SimpleMoveMailPostIn;
use crate::entities::generated::tutanota::TranslationGetIn;
use crate::entities::generated::tutanota::TranslationGetOut;
use crate::entities::generated::tutanota::UnreadMailStatePostIn;
use crate::entities::generated::tutanota::UserAccountCreateData;
use crate::entities::generated::tutanota::UserAccountPostOut;
pub struct ApplyLabelService;

crate::service_impl!(declare, ApplyLabelService, "tutanota/applylabelservice", 120);
crate::service_impl!(POST, ApplyLabelService, ApplyLabelServicePostIn, ());


pub struct CalendarService;

crate::service_impl!(declare, CalendarService, "tutanota/calendarservice", 120);
crate::service_impl!(POST, CalendarService, UserAreaGroupPostData, CreateGroupPostReturn);
crate::service_impl!(DELETE, CalendarService, CalendarDeleteIn, ());


pub struct ChangePrimaryAddressService;

crate::service_impl!(declare, ChangePrimaryAddressService, "tutanota/changeprimaryaddressservice", 120);
crate::service_impl!(PUT, ChangePrimaryAddressService, ChangePrimaryAddressServicePutIn, ());


pub struct ClientClassifierResultService;

crate::service_impl!(declare, ClientClassifierResultService, "tutanota/clientclassifierresultservice", 120);
crate::service_impl!(POST, ClientClassifierResultService, ClientClassifierResultPostIn, ());


pub struct ContactListGroupService;

crate::service_impl!(declare, ContactListGroupService, "tutanota/contactlistgroupservice", 120);
crate::service_impl!(POST, ContactListGroupService, UserAreaGroupPostData, CreateGroupPostReturn);
crate::service_impl!(DELETE, ContactListGroupService, UserAreaGroupDeleteData, ());


pub struct CustomerAccountService;

crate::service_impl!(declare, CustomerAccountService, "tutanota/customeraccountservice", 120);
crate::service_impl!(POST, CustomerAccountService, CustomerAccountCreateData, ());


pub struct DraftService;

crate::service_impl!(declare, DraftService, "tutanota/draftservice", 120);
crate::service_impl!(POST, DraftService, DraftCreateData, DraftCreateReturn);
crate::service_impl!(PUT, DraftService, DraftUpdateData, DraftUpdateReturn);


pub struct EncryptTutanotaPropertiesService;

crate::service_impl!(declare, EncryptTutanotaPropertiesService, "tutanota/encrypttutanotapropertiesservice", 120);
crate::service_impl!(POST, EncryptTutanotaPropertiesService, EncryptTutanotaPropertiesData, ());


pub struct EntropyService;

crate::service_impl!(declare, EntropyService, "tutanota/entropyservice", 120);
crate::service_impl!(PUT, EntropyService, EntropyData, ());


pub struct ExternalUserService;

crate::service_impl!(declare, ExternalUserService, "tutanota/externaluserservice", 120);
crate::service_impl!(POST, ExternalUserService, ExternalUserData, ());


pub struct GroupInvitationService;

crate::service_impl!(declare, GroupInvitationService, "tutanota/groupinvitationservice", 120);
crate::service_impl!(POST, GroupInvitationService, GroupInvitationPostData, GroupInvitationPostReturn);
crate::service_impl!(PUT, GroupInvitationService, GroupInvitationPutData, ());
crate::service_impl!(DELETE, GroupInvitationService, GroupInvitationDeleteData, ());


pub struct ImapFolderService;

crate::service_impl!(declare, ImapFolderService, "tutanota/imapfolderservice", 120);
crate::service_impl!(POST, ImapFolderService, ImapFolderPostIn, ImapFolderPostOut);
crate::service_impl!(DELETE, ImapFolderService, ImapFolderDeleteIn, ());


pub struct ImapService;

crate::service_impl!(declare, ImapService, "tutanota/imapservice", 120);
crate::service_impl!(POST, ImapService, ImapPostIn, ImapPostOut);
crate::service_impl!(PUT, ImapService, ImapPutIn, ());
crate::service_impl!(DELETE, ImapService, ImapDeleteIn, ());


pub struct ImportMailService;

crate::service_impl!(declare, ImportMailService, "tutanota/importmailservice", 120);
crate::service_impl!(POST, ImportMailService, ImportMailPostIn, ImportMailPostOut);
crate::service_impl!(GET, ImportMailService, ImportMailGetIn, ImportMailGetOut);


pub struct ListUnsubscribeService;

crate::service_impl!(declare, ListUnsubscribeService, "tutanota/listunsubscribeservice", 120);
crate::service_impl!(POST, ListUnsubscribeService, ListUnsubscribeData, ());


pub struct MailExportTokenService;

crate::service_impl!(declare, MailExportTokenService, "tutanota/mailexporttokenservice", 120);
crate::service_impl!(POST, MailExportTokenService, (), MailExportTokenServicePostOut);


pub struct MailFolderService;

crate::service_impl!(declare, MailFolderService, "tutanota/mailfolderservice", 120);
crate::service_impl!(POST, MailFolderService, CreateMailFolderData, CreateMailFolderReturn);
crate::service_impl!(PUT, MailFolderService, UpdateMailFolderData, ());
crate::service_impl!(DELETE, MailFolderService, DeleteMailFolderData, ());


pub struct MailForwardingService;

crate::service_impl!(declare, MailForwardingService, "tutanota/mailforwardingservice", 120);
crate::service_impl!(POST, MailForwardingService, MailForwardingPostIn, MailForwardingPostOut);
crate::service_impl!(PUT, MailForwardingService, MailForwardingPutIn, ());
crate::service_impl!(DELETE, MailForwardingService, MailForwardingDeleteIn, ());


pub struct MailForwardingVerificationService;

crate::service_impl!(declare, MailForwardingVerificationService, "tutanota/mailforwardingverificationservice", 120);
crate::service_impl!(POST, MailForwardingVerificationService, MailForwardingVerificationPostIn, MailForwardingVerificationPostOut);
crate::service_impl!(PUT, MailForwardingVerificationService, MailForwardingVerificationPutIn, MailForwardingVerificationPutOut);


pub struct MailGroupService;

crate::service_impl!(declare, MailGroupService, "tutanota/mailgroupservice", 120);
crate::service_impl!(POST, MailGroupService, CreateMailGroupData, MailGroupPostOut);
crate::service_impl!(DELETE, MailGroupService, DeleteGroupData, ());


pub struct MailService;

crate::service_impl!(declare, MailService, "tutanota/mailservice", 120);
crate::service_impl!(DELETE, MailService, DeleteMailData, ());


pub struct MailboxMigrationFolderService;

crate::service_impl!(declare, MailboxMigrationFolderService, "tutanota/mailboxmigrationfolderservice", 120);
crate::service_impl!(POST, MailboxMigrationFolderService, MailboxMigrationFolderPostIn, MailboxMigrationFolderPostOut);
crate::service_impl!(DELETE, MailboxMigrationFolderService, MailboxMigrationFolderDeleteIn, ());


pub struct MailboxMigrationOauthConfigService;

crate::service_impl!(declare, MailboxMigrationOauthConfigService, "tutanota/mailboxmigrationoauthconfigservice", 120);
crate::service_impl!(GET, MailboxMigrationOauthConfigService, MailboxMigrationOauthConfigGetIn, MailboxMigrationOauthConfigGetOut);


pub struct MailboxMigrationService;

crate::service_impl!(declare, MailboxMigrationService, "tutanota/mailboxmigrationservice", 120);
crate::service_impl!(POST, MailboxMigrationService, MailboxMigrationPostIn, MailboxMigrationPostOut);
crate::service_impl!(PUT, MailboxMigrationService, MailboxMigrationPutIn, ());
crate::service_impl!(DELETE, MailboxMigrationService, MailboxMigrationDeleteIn, ());


pub struct ManageLabelService;

crate::service_impl!(declare, ManageLabelService, "tutanota/managelabelservice", 120);
crate::service_impl!(POST, ManageLabelService, ManageLabelServicePostIn, ManageLabelServicePostOut);
crate::service_impl!(PUT, ManageLabelService, ManageLabelServicePutIn, ());
crate::service_impl!(DELETE, ManageLabelService, ManageLabelServiceDeleteIn, ());


pub struct MoveMailService;

crate::service_impl!(declare, MoveMailService, "tutanota/movemailservice", 120);
crate::service_impl!(POST, MoveMailService, MoveMailData, MoveMailPostOut);


pub struct NewsService;

crate::service_impl!(declare, NewsService, "tutanota/newsservice", 120);
crate::service_impl!(POST, NewsService, NewsIn, ());
crate::service_impl!(GET, NewsService, (), NewsOut);


pub struct PopulateClientSpamTrainingDataService;

crate::service_impl!(declare, PopulateClientSpamTrainingDataService, "tutanota/populateclientspamtrainingdataservice", 120);
crate::service_impl!(POST, PopulateClientSpamTrainingDataService, PopulateClientSpamTrainingDataPostIn, ());


pub struct ProcessInboxService;

crate::service_impl!(declare, ProcessInboxService, "tutanota/processinboxservice", 120);
crate::service_impl!(POST, ProcessInboxService, ProcessInboxPostIn, ());


pub struct ReceiveInfoService;

crate::service_impl!(declare, ReceiveInfoService, "tutanota/receiveinfoservice", 120);
crate::service_impl!(POST, ReceiveInfoService, ReceiveInfoServiceData, ReceiveInfoServicePostOut);


pub struct ReportMailService;

crate::service_impl!(declare, ReportMailService, "tutanota/reportmailservice", 120);
crate::service_impl!(POST, ReportMailService, ReportMailPostData, ());


pub struct ResolveConversationsService;

crate::service_impl!(declare, ResolveConversationsService, "tutanota/resolveconversationsservice", 120);
crate::service_impl!(GET, ResolveConversationsService, ResolveConversationsServiceGetIn, ResolveConversationsServiceGetOut);


pub struct SendDraftService;

crate::service_impl!(declare, SendDraftService, "tutanota/senddraftservice", 120);
crate::service_impl!(POST, SendDraftService, SendDraftData, SendDraftReturn);
crate::service_impl!(DELETE, SendDraftService, SendDraftDeleteIn, ());


pub struct SimpleMoveMailService;

crate::service_impl!(declare, SimpleMoveMailService, "tutanota/simplemovemailservice", 120);
crate::service_impl!(POST, SimpleMoveMailService, SimpleMoveMailPostIn, MoveMailPostOut);


pub struct TemplateGroupService;

crate::service_impl!(declare, TemplateGroupService, "tutanota/templategroupservice", 120);
crate::service_impl!(POST, TemplateGroupService, UserAreaGroupPostData, CreateGroupPostReturn);
crate::service_impl!(DELETE, TemplateGroupService, UserAreaGroupDeleteData, ());


pub struct TranslationService;

crate::service_impl!(declare, TranslationService, "tutanota/translationservice", 120);
crate::service_impl!(GET, TranslationService, TranslationGetIn, TranslationGetOut);


pub struct UnreadMailStateService;

crate::service_impl!(declare, UnreadMailStateService, "tutanota/unreadmailstateservice", 120);
crate::service_impl!(POST, UnreadMailStateService, UnreadMailStatePostIn, ());


pub struct UserAccountService;

crate::service_impl!(declare, UserAccountService, "tutanota/useraccountservice", 120);
crate::service_impl!(POST, UserAccountService, UserAccountCreateData, UserAccountPostOut);
