import { CryptoFacade, toInternalRecipientKeyData } from "../../../../../../platform-kit/base/base-crypto/CryptoFacade.js"
import {
	containsId,
	elementIdPart,
	Entity,
	getElementId,
	getLetId,
	getListId,
	idToElementId,
	isSameId,
	isSameSingleId,
	listIdPart,
	OperationType,
} from "@tutao/meta"
import { CryptoProtocolVersion, EncryptionAuthStatus, EnvProvider, MailAuthenticationStatus, ProgrammingError } from "@tutao/app-env"
import {
	AeadCipherVersion,
	Aes,
	Aes256Key,
	AesKey,
	Bcrypt,
	createAuthVerifier,
	cryptoUtils,
	CryptoWrapper,
	KeyEncryption,
	keyToUint8Array,
	murmurHash,
	PublicKeyIdentifierType,
	Randomizer,
	sha256Hash,
	SymmetricCipherUtils,
	VersionedKey,
} from "@tutao/crypto"
import { RecipientsNotFoundError } from "../../../../../../platform-kit/network/error/RecipientsNotFoundError.js"
import { NotFoundError } from "@tutao/rest-client/error"
import {
	addressDomain,
	assertNotNull,
	byteLength,
	defer,
	flatMap,
	getUrlDomain,
	groupBy,
	isEmpty,
	isNotNull,
	noOp,
	Nullable,
	ofClass,
	parseUrl,
	promiseFilter,
	promiseMap,
	splitInChunks,
	stringToBase64UrlCustomId,
} from "@tutao/utils"
import { BlobFacade } from "./BlobFacade.js"
import { EntityClient } from "../../../../../../platform-kit/network/EntityClient.js"
import { getEnabledMailAddressesForGroupInfo, getUserGroupMemberships, isAliasEnabledForGroupInfo } from "../../../../../../platform-kit/network/GroupUtils.js"
import { htmlToText } from "../../../common/utils/IndexUtils.js"
import { MailBodyTooLargeError } from "../../../common/error/MailBodyTooLargeError.js"
import { OwnerEncSessionKeyProvider } from "@tutao/instance-pipeline"
import { IServiceExecutor } from "../../../../../../platform-kit/network/ServiceRequest.js"
import { UserFacade } from "../../../../../../platform-kit/base/facades/UserFacade.js"
import { NativeFileApp } from "../../../../../../app-kit/native-bridge/common/FileApp.js"
import { LoginFacade } from "../../../../../../platform-kit/base/facades/LoginFacade.js"
import { ExternalGroupKeys, KeyLoaderFacade } from "../../../../../../platform-kit/base/base-crypto/KeyLoaderFacade.js"
import PublicEncryptionKeyProvider from "../../../../../../platform-kit/base/base-crypto/PublicEncryptionKeyProvider.js"
import { KeyVerificationMismatchError } from "../../../../../../platform-kit/network/error/KeyVerificationMismatchError"
import { VerifiedPublicEncryptionKey } from "../../../../../../platform-kit/base/facades/lazy/KeyVerificationFacade"
import { UnencryptedProcessInboxDatum } from "../../../../../mail-app/mail/model/ProcessInboxHandler"
import { UnencryptedPopulateClientSpamTrainingDatum } from "../../../../../mail-app/workerUtils/spamClassification/SpamClassifierDataDealer"
import { createSpamMailDatum, SpamMailProcessor } from "../../../common/utils/spamClassificationUtils/SpamMailProcessor"
import {
	BlobReferenceTokenWrapper,
	createGeneratedIdWrapper,
	ExternalUserReference,
	ExternalUserReferenceTypeRef,
	GroupInfoTypeRef,
	GroupRootTypeRef,
	GroupTypeRef,
	InstanceSessionKey,
	User,
	UserTypeRef,
} from "@tutao/entities/sys"
import { ArchiveDataType, GroupType, SYSTEM_GROUP_MAIL_ADDRESS } from "../../../../../../entities/sys/Utils"
import { CounterService_POST, createWriteCounterData } from "@tutao/entities/monitor"
import { CounterType } from "../../../../../../entities/monitor/Utils"
import {
	ApplyLabelService_POST,
	Contact,
	createApplyLabelServicePostIn,
	createAttachmentKeyData,
	createBodyTransferAggregatedType,
	createCreateExternalUserGroupData,
	createCreateMailFolderData,
	createDeleteMailData,
	createDeleteMailFolderData,
	createDraftAttachment,
	createDraftCreateData,
	createDraftData,
	createDraftUpdateData,
	createEncryptedMailAddress,
	createEncryptedMailAddressTransferAggregatedType,
	createExternalUserData,
	createFileTransferAggregatedType,
	createLabelPostTransferAggregatedType,
	createLabelPutTransferAggregatedType,
	createListUnsubscribeData,
	createMailAddressTransferAggregatedType,
	createMailDetailsBlobTransferAggregatedType,
	createMailDetailsTransferAggregatedType,
	createMailSetTransferAggregatedType,
	createMailTransferAggregatedType,
	createManageLabelServiceDeleteIn,
	createManageLabelServicePostIn,
	createManageLabelServicePutIn,
	createMoveMailData,
	createNewDraftAttachment,
	createPopulateClientSpamTrainingDataPostIn,
	createPopulateClientSpamTrainingDatum,
	createProcessInboxDatum,
	createProcessInboxPostIn,
	createRecipientsTransferAggregatedType,
	createReportMailPostData,
	createResolveConversationsServiceGetIn,
	createSecureExternalRecipientKeyData,
	createSendDraftData,
	createSendDraftDeleteIn,
	createSendDraftParameters,
	createSimpleMoveMailPostIn,
	createUnreadMailStatePostIn,
	createUpdateMailFolderData,
	DraftAttachment,
	DraftService_POST,
	DraftService_PUT,
	EncryptedMailAddress,
	EncryptedMailAddressTransferAggregatedType,
	ExternalUserService_POST,
	File,
	FileTypeRef,
	ListUnsubscribeService_POST,
	Mail,
	MailAddressTransferAggregatedType,
	MailDetails,
	MailDetailsBlobTypeRef,
	MailDetailsDraftTypeRef,
	MailFolderService_DELETE,
	MailFolderService_POST,
	MailFolderService_PUT,
	MailService_DELETE,
	MailSet,
	MailTypeRef,
	ManageLabelService_DELETE,
	ManageLabelService_POST,
	ManageLabelService_PUT,
	MovedMails,
	MoveMailService_POST,
	NewDraftAttachment,
	PopulateClientSpamTrainingDataService_POST,
	PopulateClientSpamTrainingDatum,
	ProcessInboxDatum,
	ProcessInboxService_POST,
	ReportedMailFieldMarker,
	ReportMailService_POST,
	ResolveConversationsService_GET,
	SendDraftParametersParams,
	SendDraftReturn,
	SendDraftService_DELETE,
	SendDraftService_POST,
	SimpleMoveMailService_POST,
	TutanotaPropertiesTypeRef,
	UnreadMailStateService_POST,
} from "@tutao/entities/tutanota"
import {
	ConversationType,
	DataFile,
	FileReference,
	isDataFile,
	isFileReference,
	isTutanotaFile,
	MailMethod,
	MailReportType,
	MailSetKind,
	MAX_NBR_OF_CONVERSATIONS,
	MAX_NBR_OF_MAILS_SYNC_OPERATION,
	PartialRecipient,
	PhishingMarkerStatus,
	Recipient,
	RecipientList,
	RecipientType,
	ReportedMailFieldType,
} from "../../../../../../entities/tutanota/Utils"
import { DEFAULT_KDF_TYPE, KdfType } from "../../../../../../platform-kit/base/base-crypto/Constants.js"
import { SimpleMoveMailTarget } from "../../../../../mail-app/mail/MailUtils"
import { EntityUpdateData, isUpdateForTypeRef } from "../../../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { DEFAULT_EXTRA_SERVICE_PARAMS } from "../../../../../../platform-kit/instance-pipeline/RestClientOptions"
import { UNCOMPRESSED_MAX_SIZE } from "../../../../../../platform-kit/instance-pipeline/Compression"
import { InstanceKeyFacade } from "../../../../../../platform-kit/base/base-crypto/InstanceKeyFacade"
import { InboxRuleModel } from "../../../../../mail-app/mail/model/InboxRuleModel"
import { isNull } from "../../../../../../platform-kit/utils/Utils"
import { Singletons } from "../../../../../../platform-kit/singletons/singleton"
import { TsIterable } from "@tutao/lang-api"
import { freshVersioned } from "../../../../../../platform-kit/crypto/CryptoUtils"

EnvProvider.assertWorkerOrNode()
type Attachments = ReadonlyArray<File | DataFile | FileReference>

interface CreateDraftParams {
	subject: string
	bodyText: string
	senderMailAddress: string
	senderName: string
	toRecipients: RecipientList
	ccRecipients: RecipientList
	bccRecipients: RecipientList
	conversationType: ConversationType
	previousMessageId: Id | null
	attachments: Attachments | null
	confidential: boolean
	replyTos: RecipientList
	method: MailMethod
}

interface UpdateDraftParams {
	subject: string
	body: string
	senderMailAddress: string
	senderName: string
	toRecipients: RecipientList
	ccRecipients: RecipientList
	bccRecipients: RecipientList
	attachments: Attachments | null
	confidential: boolean
	draft: Mail
}

export class MailFacade {
	private phishingMarkers: Set<string> = new Set()
	private deferredDraftId: IdTuple | null = null // the mail id of the draft that we are waiting for to be updated via websocket
	private deferredDraftUpdate: Record<string, any> | null = null // this deferred promise is resolved as soon as the update of the draft is received
	private spamMailProcessor: SpamMailProcessor = new SpamMailProcessor()

	constructor(
		private readonly userFacade: UserFacade,
		private readonly entityClient: EntityClient,
		private readonly crypto: CryptoFacade,
		private readonly cryptoWrapper: CryptoWrapper,
		private readonly serviceExecutor: IServiceExecutor,
		private readonly blobFacade: BlobFacade,
		private readonly fileApp: NativeFileApp,
		private readonly loginFacade: LoginFacade,
		private readonly keyLoaderFacade: KeyLoaderFacade,
		private readonly publicEncryptionKeyProvider: PublicEncryptionKeyProvider,
		private readonly instanceKeyFacade: InstanceKeyFacade,
		private readonly random: Randomizer,
		private readonly symmetricCipherUtils: SymmetricCipherUtils,
		private readonly aes: Aes,
		private readonly keyEncryption: KeyEncryption,
		private readonly bcrypt: Bcrypt,

		// this is just for migrations; we can remove this afterwards
		private readonly inboxRuleModel: Nullable<InboxRuleModel>,
	) {}

	async createMailFolder(name: string, parent: IdTuple | null, ownerGroupId: Id): Promise<IdTuple> {
		const mailGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(ownerGroupId)

		const sessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey)

		const mailSet = createMailSetTransferAggregatedType({
			_ownerGroup: ownerGroupId,
			_ownerEncSessionKey: ownerEncSessionKey.key,
			_ownerKeyVersion: ownerEncSessionKey.encryptingKeyVersion.toString(),
			_kdfNonce: this.symmetricCipherUtils.generateKdfNonce(),
			name,
			parentFolder: parent,
		})
		const newFolder = createCreateMailFolderData({
			mailSet,

			// no longer used

			ownerGroup: null,
			ownerEncSessionKey: null,
			ownerKeyVersion: null,
			folderName: null,
			parentFolder: null,
		})
		const postReturn = await this.serviceExecutor.execute(MailFolderService_POST, newFolder, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(ownerGroupId)),
		})
		return postReturn.newFolder
	}

	/**
	 * Updates a mail folder's name, if needed
	 * @param folder to be updated
	 * @param newName - if this is the same as the folder's current name, nothing is done
	 */
	async updateMailFolderName(folder: MailSet, newName: string): Promise<void> {
		if (newName !== folder.name) {
			folder.name = newName
			await this.entityClient.update(folder)
		}
	}

	/**
	 * Updates a mail folder's parent, if needed
	 * @param folder to be updated
	 * @param newParent - if this is the same as the folder's current parent, nothing is done
	 */
	async updateMailFolderParent(folder: MailSet, newParent: IdTuple | null): Promise<void> {
		const isOwnParent = isSameId(folder._id, newParent)
		const isDifferentParent = folder.parentFolder != null && newParent != null && !isSameId(folder.parentFolder, newParent)
		const isNewParent = folder.parentFolder == null && newParent != null
		const isUnsettingParent = folder.parentFolder != null && newParent == null

		if (!isOwnParent && (isDifferentParent || isNewParent || isUnsettingParent)) {
			const updateFolder = createUpdateMailFolderData({
				folder: folder._id,
				newParent: newParent,
			})
			await this.serviceExecutor.execute(MailFolderService_PUT, updateFolder, null)
		}
	}

	/**
	 * Creates a draft mail.
	 * @param subject
	 * @param bodyText The bodyText of the mail formatted as HTML.
	 * @param senderMailAddress
	 * @param senderName
	 * @param toRecipients
	 * @param ccRecipients
	 * @param bccRecipients
	 * @param conversationType
	 * @param previousMessageId The id of the message that this mail is a reply or forward to. Null if this is a new mail.
	 * @param attachments The files that shall be attached to this mail or null if no files shall be attached. TutanotaFiles are already exising on the server, DataFiles are files from the local file system. Attention: the DataFile class information is lost
	 * @param confidential True if the mail shall be sent end-to-end encrypted, false otherwise.
	 * @param replyTos
	 * @param method
	 */
	async createDraft({
		subject,
		bodyText,
		senderMailAddress,
		senderName,
		toRecipients,
		ccRecipients,
		bccRecipients,
		conversationType,
		previousMessageId,
		attachments,
		confidential,
		replyTos,
		method,
	}: CreateDraftParams): Promise<Mail> {
		if (byteLength(bodyText) > UNCOMPRESSED_MAX_SIZE) {
			throw new MailBodyTooLargeError(`Can't update draft, mail body too large (${byteLength(bodyText)})`)
		}

		const senderMailGroupId = await this._getMailGroupIdForMailAddress(this.userFacade.getLoggedInUser(), senderMailAddress)
		const mailGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(senderMailGroupId)

		const sessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey)
		const service = createDraftCreateData({
			previousMessageId: previousMessageId,
			conversationType: conversationType,
			draftData: createDraftData({
				addedAttachments: await this._createAddedAttachments(attachments, [], senderMailGroupId, mailGroupKey),
				removedAttachments: [],
				mail: createMailTransferAggregatedType({
					_ownerEncSessionKey: ownerEncSessionKey.key,
					_ownerKeyVersion: mailGroupKey.version.toString(),
					_kdfNonce: null,
					subject,
					sender: createMailAddressTransferAggregatedType({
						name: senderName,
						address: senderMailAddress,
						contact: null,
					}),
					confidential,
					method,
					firstRecipient: recipientToTransferMailAddress(toRecipients.at(0) ?? ccRecipients.at(0) ?? bccRecipients.at(0) ?? null),
				}),
				mailDetailsBlob: createMailDetailsBlobTransferAggregatedType({
					_ownerEncSessionKey: ownerEncSessionKey.key,
					_ownerKeyVersion: mailGroupKey.version.toString(),
					_kdfNonce: null,
					details: createMailDetailsTransferAggregatedType({
						body: createBodyTransferAggregatedType({
							compressedText: bodyText,
							text: "",
						}),
						recipients: createRecipientsTransferAggregatedType({
							toRecipients: toRecipients.map((partialRecipient) => recipientToTransferMailAddress(partialRecipient)),
							ccRecipients: ccRecipients.map((partialRecipient) => recipientToTransferMailAddress(partialRecipient)),
							bccRecipients: bccRecipients.map((partialRecipient) => recipientToTransferMailAddress(partialRecipient)),
						}),
						replyTos: replyTos.map(recipientToTransferEncryptedMailAddress),
					}),
				}),

				// deprecated attributes, use mail and mailDetailsBlob instead
				subject: null,
				compressedBodyText: null,
				senderMailAddress: null,
				senderName: null,
				confidential: null,
				method: null,
				toRecipients: [],
				ccRecipients: [],
				bccRecipients: [],
				replyTos: [],
				bodyText: null,
				// end of deprecated attributes
			}),

			// deprecated attributes, use mail and mailDetailsBlob instead
			ownerEncSessionKey: null,
			ownerKeyVersion: null,
			// end of deprecated attributes
		})
		const createDraftReturn = await this.serviceExecutor.execute(DraftService_POST, service, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(senderMailGroupId, AeadCipherVersion.WithSessionKey)),
		})
		return this.entityClient.load(MailTypeRef, createDraftReturn.draft)
	}

	async uploadAttachments(providedFile: DataFile | FileReference, senderMailGroupId: Id, mailGroupKey: VersionedKey): Promise<NewDraftAttachment> {
		const fileSessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const transferId = await this.blobFacade.generateTransferId()
		let referenceTokens: Array<BlobReferenceTokenWrapper>
		if (isFileReference(providedFile)) {
			referenceTokens = await this.blobFacade.encryptAndUploadNative(
				ArchiveDataType.Attachments,
				providedFile.location,
				senderMailGroupId,
				fileSessionKey,
				transferId,
			)
		} else {
			// user added attachment
			if (Singletons.envProvider.isApp() || Singletons.envProvider.isDesktop()) {
				const { location } = await this.fileApp.writeDataFile(providedFile)
				referenceTokens = await this.blobFacade.encryptAndUploadNative(
					ArchiveDataType.Attachments,
					location,
					senderMailGroupId,
					fileSessionKey,
					transferId,
				)
			} else {
				referenceTokens = await this.blobFacade.encryptAndUpload(
					ArchiveDataType.Attachments,
					providedFile.data,
					senderMailGroupId,
					fileSessionKey,
					transferId,
				)
			}
		}
		return this.createNewDraftAttachmentWithFile(referenceTokens, fileSessionKey, providedFile, mailGroupKey)
	}

	createNewDraftAttachmentWithFile(
		referenceTokens: BlobReferenceTokenWrapper[],
		fileSessionKey: Aes256Key,
		providedFile: DataFile | FileReference,
		mailGroupKey: VersionedKey,
	): NewDraftAttachment {
		const transferFile = createFileTransferAggregatedType({
			_ownerEncSessionKey: this.keyEncryption.encryptKey(mailGroupKey.object, fileSessionKey),
			_ownerKeyVersion: mailGroupKey.version.toString(),
			_kdfNonce: null,
			name: providedFile.name,
			mimeType: providedFile.mimeType,
			cid: providedFile.cid ?? null,
		})

		return createNewDraftAttachment({
			file: transferFile,
			referenceTokens,

			// deprecated attributes, use file instead
			encCid: null,
			encFileName: null,
			encMimeType: null,
			// end of deprecated attributes
		})
	}

	/**
	 * Updates a draft mail.
	 * @param subject The subject of the mail.
	 * @param body The body text of the mail.
	 * @param senderMailAddress The senders mail address.
	 * @param senderName The name of the sender that is sent together with the mail address of the sender.
	 * @param toRecipients The recipients the mail shall be sent to.
	 * @param ccRecipients The recipients the mail shall be sent to in cc.
	 * @param bccRecipients The recipients the mail shall be sent to in bcc.
	 * @param attachments The files that shall be attached to this mail or null if the current attachments shall not be changed.
	 * @param confidential True if the mail shall be sent end-to-end encrypted, false otherwise.
	 * @param draft The draft to update.
	 * @return The updated draft. Rejected with TooManyRequestsError if the number allowed mails was exceeded, AccessBlockedError if the customer is not allowed to send emails currently because he is marked for approval.
	 */
	async updateDraft({
		subject,
		body,
		senderMailAddress,
		senderName,
		toRecipients,
		ccRecipients,
		bccRecipients,
		attachments,
		confidential,
		draft,
	}: UpdateDraftParams): Promise<Mail> {
		if (byteLength(body) > UNCOMPRESSED_MAX_SIZE) {
			throw new MailBodyTooLargeError(`Can't update draft, mail body too large (${byteLength(body)})`)
		}

		const senderMailGroupId = await this._getMailGroupIdForMailAddress(this.userFacade.getLoggedInUser(), senderMailAddress)

		// we assume that there is an _ownerEncSessionKey anyway, so we can default to 0
		const mailGroupKeyVersion = cryptoUtils.parseKeyVersion(draft._ownerKeyVersion ?? "0")
		const mailGroupKey = {
			version: mailGroupKeyVersion,
			object: await this.keyLoaderFacade.loadSymGroupKey(senderMailGroupId, mailGroupKeyVersion),
		}

		const currentAttachments = await this.getAttachmentIds(draft)
		const replyTos = await this.getReplyTos(draft)

		const draftUpdateData = createDraftUpdateData({
			draft: draft._id,
			draftData: createDraftData({
				removedAttachments: this._getRemovedAttachments(attachments, currentAttachments),
				addedAttachments: await this._createAddedAttachments(attachments, currentAttachments, senderMailGroupId, mailGroupKey),
				mail: createMailTransferAggregatedType({
					_ownerEncSessionKey: draft._ownerEncSessionKey,
					_ownerKeyVersion: draft._ownerKeyVersion,
					_kdfNonce: draft._kdfNonce,
					subject,
					sender: createMailAddressTransferAggregatedType({
						name: senderName,
						address: senderMailAddress,
						contact: null,
					}),
					confidential,
					method: draft.method,
					firstRecipient: recipientToTransferMailAddress(toRecipients.at(0) ?? ccRecipients.at(0) ?? bccRecipients.at(0) ?? null),
				}),
				mailDetailsBlob: createMailDetailsBlobTransferAggregatedType({
					_ownerEncSessionKey: draft._ownerEncSessionKey,
					_ownerKeyVersion: draft._ownerKeyVersion,
					_kdfNonce: draft._kdfNonce,
					details: createMailDetailsTransferAggregatedType({
						body: createBodyTransferAggregatedType({
							compressedText: body,
							text: "",
						}),
						recipients: createRecipientsTransferAggregatedType({
							toRecipients: toRecipients.map((partialRecipient) => recipientToTransferMailAddress(partialRecipient)),
							ccRecipients: ccRecipients.map((partialRecipient) => recipientToTransferMailAddress(partialRecipient)),
							bccRecipients: bccRecipients.map((partialRecipient) => recipientToTransferMailAddress(partialRecipient)),
						}),
						replyTos: replyTos.map(recipientToTransferEncryptedMailAddress),
					}),
				}),

				// deprecated attributes, use mail and mailDetailsBlob instead
				subject: null,
				compressedBodyText: null,
				senderMailAddress: null,
				senderName: null,
				confidential: null,
				method: null,
				toRecipients: [],
				ccRecipients: [],
				bccRecipients: [],
				replyTos: [],
				bodyText: null,
				// end of deprecated attributes
			}),
		})
		this.deferredDraftId = draft._id
		// we have to wait for the updated mail because sendMail() might be called right after this update
		this.deferredDraftUpdate = defer()
		// use a local reference here because this._deferredDraftUpdate is set to null when the event is received async
		const deferredUpdatePromiseWrapper = this.deferredDraftUpdate
		await this.serviceExecutor.execute(DraftService_PUT, draftUpdateData, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPut(senderMailGroupId, draft, AeadCipherVersion.WithSessionKey)),
		})
		return deferredUpdatePromiseWrapper.promise
	}

	/**
	 * Move mails from {@param targetFolder} except those that are in {@param excludeMailSet}.
	 */
	async moveMails(mails: readonly IdTuple[], targetFolder: IdTuple, excludeMailSet: IdTuple | null): Promise<MovedMails[]> {
		if (isEmpty(mails)) {
			return []
		}

		// group by listId (for locking it on the server) because mails in the same Set can still be from different mail bags.
		const mailsPerList = groupBy(mails, (mailId) => listIdPart(mailId))
		const movedMails: MovedMails[] = []
		for (const [_, mailsInList] of mailsPerList) {
			const mailChunks = splitInChunks(MAX_NBR_OF_MAILS_SYNC_OPERATION, mailsInList)
			for (const mails of mailChunks) {
				const moveMailPostOut = await this.serviceExecutor.execute(
					MoveMailService_POST,
					createMoveMailData({
						mails,
						excludeMailSet,
						targetFolder,
						moveReason: null, // moveReason is not needed anymore from clients using TutanotaModel > 97
					}),
					null,
				)
				movedMails.push(...moveMailPostOut.movedMails)
			}
		}
		return movedMails
	}

	async simpleMoveMails(mails: readonly IdTuple[], targetFolderKind: SimpleMoveMailTarget): Promise<MovedMails[]> {
		if (isEmpty(mails)) {
			return []
		}

		const mailChunks = splitInChunks(MAX_NBR_OF_MAILS_SYNC_OPERATION, mails)
		const movedMails: MovedMails[] = []
		for (const mails of mailChunks) {
			const simpleMove = await this.serviceExecutor.execute(
				SimpleMoveMailService_POST,
				createSimpleMoveMailPostIn({
					mails,
					destinationSetType: targetFolderKind,
					moveReason: null, // moveReason is not needed anymore from clients using TutanotaModel > 97
				}),
				null,
			)
			movedMails.push(...simpleMove.movedMails)
		}
		return movedMails
	}

	async reportMail(mail: Mail, reportType: MailReportType): Promise<void> {
		const mailSessionKey: AesKey = assertNotNull(await this.crypto.resolveSessionKey(mail))
		const postData = createReportMailPostData({
			mailId: mail._id,
			mailSessionKey: keyToUint8Array(mailSessionKey),
			reportType,
		})
		await this.serviceExecutor.execute(ReportMailService_POST, postData, null)
	}

	async deleteMails(mails: readonly IdTuple[], filterMailSet: IdTuple | null): Promise<void> {
		if (isEmpty(mails)) {
			return
		}

		// Must be split by list (mailbag)
		const mailsGrouped = groupBy(mails, listIdPart)
		for (const [_, mails] of mailsGrouped) {
			const mailChunks = splitInChunks(MAX_NBR_OF_MAILS_SYNC_OPERATION, mails)
			for (const mailChunk of mailChunks) {
				const deleteMailData = createDeleteMailData({
					mails: mailChunk,
					folder: filterMailSet,
				})
				await this.serviceExecutor.execute(MailService_DELETE, deleteMailData, null)
			}
		}
	}

	/**
	 * Returns all ids of the files that have been removed, i.e. that are contained in the existingFileIds but not in the provided files
	 */
	_getRemovedAttachments(attachments: Attachments | null, existingFileIds: IdTuple[]): IdTuple[] {
		const removedAttachmentIds: IdTuple[] = []
		if (attachments != null) {
			// check which attachments have been removed
			for (const fileId of existingFileIds) {
				if (
					!attachments.some(
						(attachment) => attachment._type !== "DataFile" && attachment._type !== "FileReference" && isSameId(getLetId(attachment), fileId),
					)
				) {
					removedAttachmentIds.push(fileId)
				}
			}
		}

		return removedAttachmentIds
	}

	/**
	 * Uploads the given data files or sets the file if it is already existing files (e.g. forwarded files) and returns all DraftAttachments
	 */
	async _createAddedAttachments(
		providedFiles: Attachments | null,
		existingFileIds: ReadonlyArray<IdTuple>,
		senderMailGroupId: Id,
		mailGroupKey: VersionedKey,
	): Promise<DraftAttachment[]> {
		if (providedFiles == null || providedFiles.length === 0) return []

		// Verify mime types are correct before uploading
		validateMimeTypesForAttachments(providedFiles)

		return promiseMap(providedFiles, async (providedFile) => {
			// check if this is a new attachment or an existing one
			if (!isTutanotaFile(providedFile)) {
				return createDraftAttachment({
					ownerEncFileSessionKey: null, // this is now set in the newFile, but still needed for the case of existingFile
					ownerKeyVersion: null, // this is now set in the newFile, but still needed for the case of existingFile
					existingFile: null,
					newFile: await this.uploadAttachments(providedFile, senderMailGroupId, mailGroupKey),
				})
			} else if (!containsId(existingFileIds, getLetId(providedFile))) {
				// forwarded attachment which was not in the draft before
				return this.crypto.resolveSessionKey(providedFile).then((fileSessionKey) => {
					const sessionKey = assertNotNull(fileSessionKey, "file session key was not resolved")
					const ownerEncFileSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey)
					return createDraftAttachment({
						ownerEncFileSessionKey: ownerEncFileSessionKey.key,
						ownerKeyVersion: ownerEncFileSessionKey.encryptingKeyVersion.toString(),
						existingFile: getLetId(providedFile),
						newFile: null,
					})
				})
			} else {
				return null
			}
		})
			.then((attachments) => attachments.filter(isNotNull))
			.then((it) => {
				// only delete the temporary files after all attachments have been uploaded
				if (Singletons.envProvider.isApp() || Singletons.envProvider.isDesktop()) {
					this.fileApp.clearFileData().catch((e) => console.warn("Failed to clear files", e))
				}

				return it
			})
	}

	async sendDraft(draft: Mail, recipients: Array<Recipient>, language: string, sendAt: Date | null, allowUndo: boolean = false): Promise<SendDraftReturn> {
		const senderMailGroupId = await this._getMailGroupIdForMailAddress(this.userFacade.getLoggedInUser(), draft.sender.address)
		const bucketKey = this.symmetricCipherUtils.aes256RandomKey()
		const parameters: SendDraftParametersParams = {
			language: language,
			mail: draft._id,
			mailSessionKey: null,
			attachmentKeyData: [],
			calendarMethod: false,
			internalRecipientKeyData: [],
			plaintext: false,
			bucketEncMailSessionKey: null,
			senderNameUnencrypted: null,
			secureExternalRecipientKeyData: [],
			symEncInternalRecipientKeyData: [],
			sessionEncEncryptionAuthStatus: null,
		}

		const attachments = await this.getAttachmentIds(draft)
		for (const fileId of attachments) {
			const file = await this.entityClient.load(FileTypeRef, fileId)
			const fileSessionKey = assertNotNull(await this.crypto.resolveSessionKey(file), "fileSessionKey was null")
			const data = createAttachmentKeyData({
				file: fileId,
				fileSessionKey: null,
				bucketEncFileSessionKey: null,
			})

			if (draft.confidential) {
				data.bucketEncFileSessionKey = this.keyEncryption.encryptKey(bucketKey, fileSessionKey)
			} else {
				data.fileSessionKey = keyToUint8Array(fileSessionKey)
			}

			parameters.attachmentKeyData.push(data)
		}

		await Promise.all([
			this.entityClient.loadRoot(TutanotaPropertiesTypeRef, this.userFacade.getUserGroupId()).then((tutanotaProperties) => {
				parameters.plaintext = tutanotaProperties.sendPlaintextOnly
			}),
			this.crypto.resolveSessionKey(draft).then(async (mailSessionKey) => {
				const sk = assertNotNull(mailSessionKey, "mailSessionKey was null")
				parameters.calendarMethod = draft.method !== MailMethod.NONE

				if (draft.confidential) {
					parameters.bucketEncMailSessionKey = this.keyEncryption.encryptKey(bucketKey, sk)
					const hasExternalSecureRecipient = recipients.some((r) => r.type === RecipientType.EXTERNAL && !!this.getContactPassword(r.contact)?.trim())

					if (hasExternalSecureRecipient) {
						parameters.senderNameUnencrypted = draft.sender.name // needed for notification mail
					}

					await this.addRecipientKeyData(bucketKey, parameters, recipients, senderMailGroupId)
					if (this.isTutaCryptMail(parameters)) {
						parameters.sessionEncEncryptionAuthStatus = this.cryptoWrapper.encryptString(sk, EncryptionAuthStatus.TUTACRYPT_SENDER)
					}
				} else {
					parameters.mailSessionKey = keyToUint8Array(sk)
				}
			}),
		])

		const sendDraftData = createSendDraftData({
			...parameters,
			parameters: createSendDraftParameters(parameters),
			sendAt,
			allowUndo,
		})

		return await this.serviceExecutor.execute(SendDraftService_POST, sendDraftData, null)
	}

	async unscheduleMail(mail: IdTuple) {
		await this.serviceExecutor.execute(
			SendDraftService_DELETE,
			createSendDraftDeleteIn({
				mail,
				sendJob: null,
			}),
			null,
		)
	}

	async undoSendMail(mail: IdTuple, sendJob: IdTuple) {
		await this.serviceExecutor.execute(
			SendDraftService_DELETE,
			createSendDraftDeleteIn({
				mail,
				sendJob,
			}),
			null,
		)
	}

	async getAttachmentIds(draft: Mail): Promise<IdTuple[]> {
		return draft.attachments
	}

	async getReplyTos(draft: Mail): Promise<EncryptedMailAddress[]> {
		const mailDetailsDraftId = assertNotNull(draft.mailDetailsDraft, "draft without mailDetailsDraft")
		const mailDetails = await this.entityClient.loadMultiple(
			MailDetailsDraftTypeRef,
			listIdPart(mailDetailsDraftId),
			[elementIdPart(mailDetailsDraftId)],
			this.keyProviderFromInstance(draft),
		)
		if (mailDetails.length === 0) {
			throw new NotFoundError(`MailDetailsDraft ${draft.mailDetailsDraft}`)
		}
		return mailDetails[0].details.replyTos
	}

	async checkMailForPhishing(
		mail: Mail,
		links: Array<{
			href: string
			innerHTML: string
		}>,
	): Promise<boolean> {
		let score = 0
		const senderAddress = mail.sender.address

		let senderAuthenticated = false
		try {
			const mailDetails = await this.loadMailDetailsBlob(mail)
			senderAuthenticated = mailDetails.authStatus === MailAuthenticationStatus.AUTHENTICATED
		} catch (e) {
			if (!(e instanceof NotFoundError)) {
				throw e
			}
		}

		if (senderAuthenticated) {
			if (this._checkFieldForPhishing(ReportedMailFieldType.FROM_ADDRESS, senderAddress)) {
				score += 6
			} else {
				const senderDomain = addressDomain(senderAddress)

				if (this._checkFieldForPhishing(ReportedMailFieldType.FROM_DOMAIN, senderDomain)) {
					score += 6
				}
			}
		} else {
			if (this._checkFieldForPhishing(ReportedMailFieldType.FROM_ADDRESS_NON_AUTH, senderAddress)) {
				score += 6
			} else {
				const senderDomain = addressDomain(senderAddress)

				if (this._checkFieldForPhishing(ReportedMailFieldType.FROM_DOMAIN_NON_AUTH, senderDomain)) {
					score += 6
				}
			}
		}

		// We check that subject exists because when there's an encryption error it will be missing
		if (mail.subject && this._checkFieldForPhishing(ReportedMailFieldType.SUBJECT, mail.subject)) {
			score += 3
		}

		for (const link of links) {
			if (this._checkFieldForPhishing(ReportedMailFieldType.LINK, link.href)) {
				score += 6
				break
			} else {
				const domain = getUrlDomain(link.href)

				if (domain && this._checkFieldForPhishing(ReportedMailFieldType.LINK_DOMAIN, domain)) {
					score += 6
					break
				}
			}
		}

		const hasSuspiciousLink = links.some(({ href, innerHTML }) => {
			const innerText = htmlToText(innerHTML)
			const textUrl = parseUrl(innerText)
			const hrefUrl = parseUrl(href)
			return textUrl && hrefUrl && textUrl.hostname !== hrefUrl.hostname
		})

		if (hasSuspiciousLink) {
			score += 6
		}

		return Promise.resolve(7 < score)
	}

	async deleteFolder(id: IdTuple): Promise<void> {
		const deleteMailFolderData = createDeleteMailFolderData({
			folders: [id],
		})
		await this.serviceExecutor.execute(MailFolderService_DELETE, deleteMailFolderData, { ...DEFAULT_EXTRA_SERVICE_PARAMS })
	}

	async fixupCounterForFolder(groupId: Id, folder: MailSet, unreadMails: number): Promise<void> {
		const counterId = getElementId(folder)
		const data = createWriteCounterData({
			counterType: CounterType.UnreadMails,
			row: groupId,
			column: counterId,
			value: String(unreadMails),
		})
		await this.serviceExecutor.execute(CounterService_POST, data, null)
	}

	_checkFieldForPhishing(type: ReportedMailFieldType, value: string): boolean {
		const hash = phishingMarkerValue(type, value)
		return this.phishingMarkers.has(hash)
	}

	private async addRecipientKeyData(
		bucketKey: AesKey,
		sendDraftParameters: SendDraftParametersParams,
		recipients: Array<Recipient>,
		senderMailGroupId: Id,
	): Promise<void> {
		const notFoundRecipients: string[] = []
		const keyVerificationMismatchRecipients: string[] = []

		for (const recipient of recipients) {
			if (recipient.address === SYSTEM_GROUP_MAIL_ADDRESS || !recipient) {
				notFoundRecipients.push(recipient.address)
				continue
			}

			// copy password information if this is an external contact
			// otherwise load the key information from the server
			const isSharedMailboxSender = !isSameSingleId(this.userFacade.getGroupId(GroupType.Mail), senderMailGroupId)

			if (recipient.type === RecipientType.EXTERNAL) {
				const passphrase = this.getContactPassword(recipient.contact)
				if (passphrase == null || isSharedMailboxSender) {
					// no password given and prevent sending to secure externals from shared group
					notFoundRecipients.push(recipient.address)
					continue
				}

				const salt = this.bcrypt.generateRandomSalt()
				const kdfType = DEFAULT_KDF_TYPE
				const passwordKey = await this.loginFacade.deriveUserPassphraseKey({ kdfType, passphrase, salt })
				const passwordVerifier = createAuthVerifier(passwordKey)
				const externalGroupKeys = await this.getExternalGroupKeys(recipient.address, kdfType, passwordKey, passwordVerifier)
				const ownerEncBucketKey = this.cryptoWrapper.encryptKeyWithVersionedKey(externalGroupKeys.currentExternalMailGroupKey, bucketKey)
				const data = createSecureExternalRecipientKeyData({
					mailAddress: recipient.address,
					kdfVersion: kdfType,
					ownerEncBucketKey: ownerEncBucketKey.key,
					ownerKeyVersion: ownerEncBucketKey.encryptingKeyVersion.toString(),
					passwordVerifier: passwordVerifier,
					salt: salt,
					saltHash: sha256Hash(salt),
					pwEncCommunicationKey: this.keyEncryption.encryptKey(passwordKey, externalGroupKeys.currentExternalUserGroupKey.object),
					userGroupKeyVersion: String(externalGroupKeys.currentExternalUserGroupKey.version),
				})
				sendDraftParameters.secureExternalRecipientKeyData.push(data)
			} else {
				const keyData = await this.crypto.encryptBucketKeyForInternalRecipientMailAddress(
					isSharedMailboxSender ? senderMailGroupId : this.userFacade.getLoggedInUser().userGroup.group,
					bucketKey,
					recipient.address,
					notFoundRecipients,
					keyVerificationMismatchRecipients,
				)
				if (keyData == null) {
					// cannot add recipient because of notFoundError
					// we do not throw here because we want to collect all not found recipients first
				} else if (keyData.symEncRecipientKeyData != null) {
					sendDraftParameters.symEncInternalRecipientKeyData.push(keyData.symEncRecipientKeyData)
				} else if (keyData.pubEncRecipientKeyData != null) {
					const pubEncKeyData = keyData.pubEncRecipientKeyData
					const internalRecipientKeyData = toInternalRecipientKeyData(pubEncKeyData)
					sendDraftParameters.internalRecipientKeyData.push(internalRecipientKeyData)
				}
			}
		}

		if (notFoundRecipients.length > 0) {
			throw new RecipientsNotFoundError(notFoundRecipients.join("\n"))
		}
		if (keyVerificationMismatchRecipients.length > 0) {
			throw new KeyVerificationMismatchError("key verification mismatch when sending mail", keyVerificationMismatchRecipients)
		}
	}

	/**
	 * Checks if the given send draft data contains only encrypt keys that have been encrypted with TutaCrypt protocol.
	 * @VisibleForTesting
	 * @param sendDraftParameters The send draft parameters for the mail that should be sent
	 */
	isTutaCryptMail(sendDraftParameters: SendDraftParametersParams) {
		// if a secure external recipient is involved in the conversation we do not use asymmetric encryption
		if (sendDraftParameters.symEncInternalRecipientKeyData.length > 0 || sendDraftParameters.secureExternalRecipientKeyData.length) {
			return false
		}
		if (isEmpty(sendDraftParameters.internalRecipientKeyData)) {
			return false
		}
		return sendDraftParameters.internalRecipientKeyData.every((recipientData) => recipientData.protocolVersion === CryptoProtocolVersion.TUTA_CRYPT)
	}

	private getContactPassword(contact: Contact | null): string | null {
		return contact?.presharedPassword ?? null
	}

	/**
	 * Checks that an external user instance with a mailbox exists for the given recipient. If it does not exist, it is created.
	 * Returns the user group key and the user mail group key of the external recipient.
	 * @param recipientMailAddress
	 * @param externalUserKdfType the kdf type used to derive externalUserPwKey
	 * @param externalUserPwKey The external user's password key.
	 * @param verifier The external user's verifier, base64 encoded.
	 * @return Resolves to the external user's group key and the external user's mail group key, rejected if an error occurred
	 */
	private async getExternalGroupKeys(
		recipientMailAddress: string,
		externalUserKdfType: KdfType,
		externalUserPwKey: AesKey,
		verifier: Uint8Array<ArrayBuffer>,
	): Promise<ExternalGroupKeys> {
		const groupRoot = await this.entityClient.loadRoot(GroupRootTypeRef, this.userFacade.getUserGroupId())
		const cleanedMailAddress = recipientMailAddress.trim().toLocaleLowerCase()
		const mailAddressId = stringToBase64UrlCustomId(cleanedMailAddress)

		let externalUserReference: ExternalUserReference
		try {
			externalUserReference = await this.entityClient.load(ExternalUserReferenceTypeRef, [groupRoot.externalUserReferences, mailAddressId])
		} catch (e) {
			if (e instanceof NotFoundError) {
				return this.createExternalUser(cleanedMailAddress, externalUserKdfType, externalUserPwKey, verifier)
			}
			throw e
		}

		const externalUser = await this.entityClient.load(UserTypeRef, idToElementId(externalUserReference.user))
		const externalUserGroupId = externalUserReference.userGroup
		const externalMailGroupId = assertNotNull(
			externalUser.memberships.find((m) => m.groupType === GroupType.Mail),
			"no mail group membership on external user",
		).group
		return await this.keyLoaderFacade.getCurrentExternalGroupKeys(externalMailGroupId, externalUserGroupId)
	}

	getRecipientKeyData(mailAddress: string): Promise<VerifiedPublicEncryptionKey | null> {
		return this.publicEncryptionKeyProvider
			.loadCurrentPublicEncryptionKey({
				identifierType: PublicKeyIdentifierType.MAIL_ADDRESS,
				identifier: mailAddress,
			})
			.then((value) => value)
			.catch(ofClass(NotFoundError, () => null))
	}

	onEntityUpdatesReceived(updates: readonly EntityUpdateData[]): Promise<void> {
		return promiseMap(updates, (update) => {
			if (
				this.deferredDraftUpdate != null &&
				this.deferredDraftId != null &&
				update.operation === OperationType.UPDATE &&
				isUpdateForTypeRef(MailTypeRef, update) &&
				isSameId(this.deferredDraftId, [assertNotNull(update.instanceListId), update.instanceId])
			) {
				return this.entityClient
					.load(MailTypeRef, this.deferredDraftId)
					.then((mail) => {
						const deferredPromiseWrapper = assertNotNull(this.deferredDraftUpdate, "deferredDraftUpdate went away?")
						this.deferredDraftUpdate = null
						deferredPromiseWrapper.resolve(mail)
					})
					.catch(
						ofClass(NotFoundError, () => {
							console.log(`Could not find updated mail ${JSON.stringify([update.instanceListId, update.instanceId])}`)
						}),
					)
			}
			return Promise.resolve()
		}).then(noOp)
	}

	/**
	 * @param markers only phishing (not spam) markers will be sent as event bus updates
	 */
	phishingMarkersUpdateReceived(markers: ReportedMailFieldMarker[]) {
		for (const marker of markers) {
			if (marker.status === PhishingMarkerStatus.INACTIVE) {
				this.phishingMarkers.delete(marker.marker)
			} else {
				this.phishingMarkers.add(marker.marker)
			}
		}
	}

	private async createExternalUser(cleanedMailAddress: string, externalUserKdfType: KdfType, externalUserPwKey: AesKey, verifier: Uint8Array<ArrayBuffer>) {
		const internalUserGroupKey = this.userFacade.getCurrentUserGroupKey()
		const internalMailGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(this.userFacade.getGroupId(GroupType.Mail))

		const currentExternalUserGroupKey = freshVersioned(this.symmetricCipherUtils.aes256RandomKey())
		const currentExternalMailGroupKey = freshVersioned(this.symmetricCipherUtils.aes256RandomKey())
		const externalUserGroupInfoSessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const externalMailGroupInfoSessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const tutanotaPropertiesSessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const mailboxSessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const externalUserEncEntropy = this.cryptoWrapper.encryptBytes(currentExternalUserGroupKey.object, this.random.generateRandomData(32))

		const internalUserEncGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(internalUserGroupKey, currentExternalUserGroupKey.object)
		const userGroupData = createCreateExternalUserGroupData({
			mailAddress: cleanedMailAddress,
			externalPwEncUserGroupKey: this.keyEncryption.encryptKey(externalUserPwKey, currentExternalUserGroupKey.object),
			internalUserEncUserGroupKey: internalUserEncGroupKey.key,
			internalUserGroupKeyVersion: internalUserEncGroupKey.encryptingKeyVersion.toString(),
		})

		const externalUserEncUserGroupInfoSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(
			currentExternalUserGroupKey,
			externalUserGroupInfoSessionKey,
		)
		const externalUserEncMailGroupKey = this.cryptoWrapper.encryptKeyWithVersionedKey(currentExternalUserGroupKey, currentExternalMailGroupKey.object)
		const externalUserEncTutanotaPropertiesSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(
			currentExternalUserGroupKey,
			tutanotaPropertiesSessionKey,
		)

		const externalMailEncMailGroupInfoSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(
			currentExternalMailGroupKey,
			externalMailGroupInfoSessionKey,
		)
		const externalMailEncMailBoxSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(currentExternalMailGroupKey, mailboxSessionKey)

		const internalMailEncUserGroupInfoSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(internalMailGroupKey, externalUserGroupInfoSessionKey)
		const internalMailEncMailGroupInfoSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(internalMailGroupKey, externalMailGroupInfoSessionKey)

		// the internal mail group is the owner group of the external [user|mail] group info instances
		const externalUserGroupInfoKdfNonce = this.symmetricCipherUtils.generateKdfNonce()
		const currentExternalUserGroupInfoInstanceKey = this.instanceKeyFacade.deriveInstanceKey(internalMailGroupKey, externalUserGroupInfoKdfNonce)
		const externalUserEncUserGroupInfoInstanceKey = this.cryptoWrapper.encryptKeyWithVersionedKey(
			currentExternalUserGroupKey,
			currentExternalUserGroupInfoInstanceKey.object,
		)

		const externalMailGroupInfoKdfNonce = this.symmetricCipherUtils.generateKdfNonce()
		const currentExternalMailGroupInfoInstanceKey = this.instanceKeyFacade.deriveInstanceKey(internalMailGroupKey, externalMailGroupInfoKdfNonce)
		const externalMailEncMailGroupInfoInstanceKey = this.cryptoWrapper.encryptKeyWithVersionedKey(
			currentExternalMailGroupKey,
			currentExternalMailGroupInfoInstanceKey.object,
		)

		const externalUserData = createExternalUserData({
			verifier,
			userGroupData,
			kdfVersion: externalUserKdfType,

			externalUserEncEntropy,
			externalUserEncUserGroupInfoSessionKey: externalUserEncUserGroupInfoSessionKey.key,
			externalUserEncMailGroupKey: externalUserEncMailGroupKey.key,
			externalUserEncTutanotaPropertiesSessionKey: externalUserEncTutanotaPropertiesSessionKey.key,

			externalMailEncMailGroupInfoSessionKey: externalMailEncMailGroupInfoSessionKey.key,
			externalMailEncMailBoxSessionKey: externalMailEncMailBoxSessionKey.key,

			internalMailEncUserGroupInfoSessionKey: internalMailEncUserGroupInfoSessionKey.key,
			internalMailEncMailGroupInfoSessionKey: internalMailEncMailGroupInfoSessionKey.key,
			internalMailGroupKeyVersion: internalMailGroupKey.version.toString(),
			externalMailEncMailGroupInfoInstanceKey: externalMailEncMailGroupInfoInstanceKey.key,
			externalMailGroupInfoInstanceKeyVersion: currentExternalMailGroupInfoInstanceKey.version.toString(),
			externalUserEncUserGroupInfoInstanceKey: externalUserEncUserGroupInfoInstanceKey.key,
			externalUserGroupInfoInstanceKeyVersion: currentExternalUserGroupInfoInstanceKey.version.toString(),
			externalUserGroupInfoKdfNonce,
			externalMailGroupInfoKdfNonce,
		})
		await this.serviceExecutor.execute(ExternalUserService_POST, externalUserData, null)
		return {
			currentExternalUserGroupKey,
			currentExternalMailGroupKey,
		}
	}

	_getMailGroupIdForMailAddress(user: User, mailAddress: string): Promise<Id> {
		return promiseFilter(getUserGroupMemberships(user, GroupType.Mail), (groupMembership) => {
			return this.entityClient.load(GroupTypeRef, idToElementId(groupMembership.group)).then((mailGroup) => {
				if (mailGroup.user == null) {
					return this.entityClient
						.load(GroupInfoTypeRef, groupMembership.groupInfo)
						.then((mailGroupInfo) => isAliasEnabledForGroupInfo(mailGroupInfo, mailAddress))
				} else if (isSameId(idToElementId(mailGroup.user), user._id)) {
					return this.entityClient
						.load(GroupInfoTypeRef, user.userGroup.groupInfo)
						.then((userGroupInfo) => isAliasEnabledForGroupInfo(userGroupInfo, mailAddress))
				} else {
					// not supported
					return false
				}
			})
		}).then((filteredMemberships) => {
			if (filteredMemberships.length === 1) {
				return filteredMemberships[0].group
			} else {
				throw new NotFoundError("group for mail address not found " + mailAddress)
			}
		})
	}

	/**
	 * loads main user address, all enabled aliases and shared mailbox address
	 * @param user
	 *
	 * @return main user address, all enabled aliases and shared mailbox address
	 */
	async getAllMailAddressesForUser(user: User): Promise<string[]> {
		const userGroupInfo = await this.entityClient.load(GroupInfoTypeRef, user.userGroup.groupInfo)
		const mailAddressesForUserGroup = getEnabledMailAddressesForGroupInfo(userGroupInfo)

		const mailAddressesForMailGroups = await promiseMap(getUserGroupMemberships(user, GroupType.Mail), async (groupMembership) => {
			const mailGroupInfo = await this.entityClient.load(GroupInfoTypeRef, groupMembership.groupInfo)
			return getEnabledMailAddressesForGroupInfo(mailGroupInfo)
		})
		const allMailAddressesForMailGroups = flatMap(mailAddressesForMailGroups, (mailAddresses) => mailAddresses)

		return mailAddressesForUserGroup.concat(allMailAddressesForMailGroups)
	}

	async clearFolder(folderId: IdTuple) {
		const deleteMailData = createDeleteMailData({
			folder: folderId,
			mails: [],
		})
		await this.serviceExecutor.execute(MailService_DELETE, deleteMailData, null)
	}

	async unsubscribe(mailId: IdTuple, postUrl: string) {
		const postData = createListUnsubscribeData({
			mail: mailId,
			postLink: postUrl,
		})
		await this.serviceExecutor.execute(ListUnsubscribeService_POST, postData, null)
	}

	async loadAttachments(mail: Mail): Promise<File[]> {
		if (mail.attachments.length === 0) {
			return []
		}
		const attachmentsListId = listIdPart(mail.attachments[0])
		const attachmentElementIds = mail.attachments.map(elementIdPart)

		const ownerEncSessionKeyProvider = mail.bucketKey != null ? await this.createOwnerEncSessionKeyProviderForAttachments([mail]) : undefined
		return await this.entityClient.loadMultiple(FileTypeRef, attachmentsListId, attachmentElementIds, ownerEncSessionKeyProvider)
	}

	/**
	 * @param mail in case it is a mailDetailsBlob
	 */
	async loadMailDetailsBlob(mail: Mail): Promise<MailDetails> {
		// if isDraft
		if (mail.mailDetailsDraft != null) {
			throw new ProgrammingError("not supported, must be mail details blob")
		} else {
			if (isNull(mail.mailDetails)) {
				throw new NotFoundError(`null mailDetails on non-draft mail with id: ${getListId(mail)}/${getElementId(mail)}`)
			}

			const mailDetailsBlobId = assertNotNull(mail.mailDetails)

			const mailDetailsBlobs = await this.entityClient.loadMultiple(
				MailDetailsBlobTypeRef,
				listIdPart(mailDetailsBlobId),
				[elementIdPart(mailDetailsBlobId)],
				this.keyProviderFromInstance(mail),
			)
			if (mailDetailsBlobs.length === 0) {
				throw new NotFoundError(`MailDetailsBlob ${mailDetailsBlobId}`)
			}
			return mailDetailsBlobs[0].details
		}
	}

	private keyProviderFromInstance(mail: Mail): OwnerEncSessionKeyProvider | undefined {
		// only use the provider if there is an _ownerEncSessionKey
		// this is not guaranteed in case of (temporary) decryption failures!
		return mail._ownerEncSessionKey != null
			? async () => ({
					key: assertNotNull(mail._ownerEncSessionKey),
					encryptingKeyVersion: cryptoUtils.parseKeyVersion(mail._ownerKeyVersion ?? "0"),
				})
			: undefined
	}

	/**
	 * @param mail in case it is a mailDetailsDraft
	 */
	async loadMailDetailsDraft(mail: Mail): Promise<MailDetails> {
		// if not isDraft
		if (mail.mailDetailsDraft == null) {
			throw new ProgrammingError("not supported, must be mail details draft")
		} else {
			const detailsDraftId = assertNotNull(mail.mailDetailsDraft)

			const mailDetailsDrafts = await this.entityClient.loadMultiple(
				MailDetailsDraftTypeRef,
				listIdPart(detailsDraftId),
				[elementIdPart(detailsDraftId)],
				this.keyProviderFromInstance(mail),
			)
			if (mailDetailsDrafts.length === 0) {
				throw new NotFoundError(`MailDetailsDraft ${detailsDraftId}`)
			}
			return mailDetailsDrafts[0].details
		}
	}

	/**
	 * Create a label (aka MailSet aka {@link MailSet} of kind {@link MailSetKind.LABEL}) for the group {@param mailGroupId}.
	 */
	async createLabel(mailGroupId: Id, labelData: { name: string; color: string; parentLabelId?: IdTuple }) {
		const mailGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(mailGroupId)
		const sessionKey = this.symmetricCipherUtils.aes256RandomKey()
		const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sessionKey)

		const mailSet = createLabelPostTransferAggregatedType({
			_ownerGroup: mailGroupId,
			_ownerEncSessionKey: ownerEncSessionKey.key,
			_ownerKeyVersion: String(ownerEncSessionKey.encryptingKeyVersion),
			_kdfNonce: this.symmetricCipherUtils.generateKdfNonce(),
			name: labelData.name,
			parentFolder: labelData.parentLabelId ?? null,
			color: labelData.color,
		})

		const data = createManageLabelServicePostIn({
			mailSet,

			// no longer used

			ownerGroup: null,
			ownerEncSessionKey: null,
			ownerKeyVersion: null,
			data: null,
		})

		const manageLabelPostOut = await this.serviceExecutor.execute(ManageLabelService_POST, data, {
			...DEFAULT_EXTRA_SERVICE_PARAMS,
			...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPost(mailGroupId)),
		})
		return manageLabelPostOut.label
	}

	/*
	 * Update a label, if needed
	 * @param label existing label
	 * @param name possible new name for label
	 * @param color possible new color for label
	 */
	async updateLabel(label: MailSet, name: string, color: string, parentLabelId?: IdTuple) {
		const isOwnParent = isSameId(label._id, parentLabelId ?? null)
		const isDifferentParent = label.parentFolder != null && parentLabelId != null && !isSameId(label.parentFolder, parentLabelId)
		const isNewParent = label.parentFolder == null && parentLabelId != null
		const isUnsettingParent = label.parentFolder != null && parentLabelId == null
		const isColorChange = label.color !== color
		const isNameChange = label.name !== name

		if (!isOwnParent && (isDifferentParent || isNewParent || isUnsettingParent || isColorChange || isNameChange)) {
			const mailSet = createLabelPutTransferAggregatedType({
				_ownerEncSessionKey: label._ownerEncSessionKey,
				_ownerKeyVersion: label._ownerKeyVersion,
				_kdfNonce: await this.entityClient.ensureKdfNonce(label),
				name,
				parentFolder: parentLabelId ?? null,
				color: assertNotNull(color),
			})
			const manageLabelServicePutIn = createManageLabelServicePutIn({
				label: label._id,
				mailSet,

				// no longer used

				data: null,
			})

			const ownerGroup = assertNotNull(label._ownerGroup)
			await this.serviceExecutor.execute(ManageLabelService_PUT, manageLabelServicePutIn, {
				...DEFAULT_EXTRA_SERVICE_PARAMS,
				...(await this.keyLoaderFacade.assembleServiceEncryptionParamsForPut(ownerGroup, label)),
			})
		}
	}

	async deleteLabel(label: MailSet) {
		await this.serviceExecutor.execute(
			ManageLabelService_DELETE,
			createManageLabelServiceDeleteIn({
				label: label._id,
			}),
			null,
		)
	}

	async applyLabels(mailIds: IdTuple[], addedLabels: readonly MailSet[], removedLabels: readonly MailSet[]) {
		const postIn = createApplyLabelServicePostIn({
			mails: mailIds,
			addedLabels: addedLabels.map((label) => label._id),
			removedLabels: removedLabels.map((label) => label._id),
		})
		await this.serviceExecutor.execute(ApplyLabelService_POST, postIn, null)
	}

	/**
	 * Mark the given mails as read/unread
	 * @param mails mail ids to mark as unread
	 * @param unread new unread status (mails that are already this status will not be modified)
	 */
	async markMails(mails: readonly IdTuple[], unread: boolean) {
		await promiseMap(
			splitInChunks(MAX_NBR_OF_MAILS_SYNC_OPERATION, mails),
			async (mails) =>
				this.serviceExecutor.execute(
					UnreadMailStateService_POST,
					createUnreadMailStatePostIn({
						unread,
						mails,
					}),
					null,
				),
			{ concurrency: 5 },
		)
	}

	private async encryptUnencryptedProcessInboxData(
		mailGroupId: Id,
		unencryptedProcessInboxData: readonly UnencryptedProcessInboxDatum[],
	): Promise<ProcessInboxDatum[]> {
		const processInboxData: ProcessInboxDatum[] = []
		for (const unencryptedProcessInboxDatum of unencryptedProcessInboxData) {
			const { targetMoveFolder, classifierType, mailId, vectorLegacy, vectorWithServerClassifiers } = unencryptedProcessInboxDatum
			const mailGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(mailGroupId)
			const sk = this.symmetricCipherUtils.aes256RandomKey()
			const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sk)
			const processInboxDatum = createProcessInboxDatum({
				ownerEncVectorSessionKey: ownerEncSessionKey.key,
				ownerKeyVersion: ownerEncSessionKey.encryptingKeyVersion.toString(),
				encVectorLegacy: this.aes.aesEncrypt(sk, vectorLegacy),
				encVectorWithServerClassifiers: this.aes.aesEncrypt(sk, vectorWithServerClassifiers),
				classifierType,
				mailId,
				targetMoveFolder,
				ownerEncMailSessionKeys: unencryptedProcessInboxDatum.ownerEncMailSessionKeys,
			})
			processInboxData.push(processInboxDatum)
		}
		return processInboxData
	}

	async processNewMails(mailGroupId: Id, unencryptedProcessInboxData: readonly UnencryptedProcessInboxDatum[]) {
		const processInboxData = await this.encryptUnencryptedProcessInboxData(mailGroupId, unencryptedProcessInboxData)
		await promiseMap(
			splitInChunks(MAX_NBR_OF_MAILS_SYNC_OPERATION, processInboxData),
			async (inboxData) =>
				this.serviceExecutor.execute(
					ProcessInboxService_POST,
					createProcessInboxPostIn({
						mailOwnerGroup: mailGroupId,
						processInboxData: inboxData,
					}),
					null,
				),
			{ concurrency: 5 },
		)
	}

	private async encryptUnencryptedPopulateClientSpamTrainingDatum(
		mailGroupId: Id,
		unencryptedPopulateClientSpamTrainingData: ReadonlyArray<UnencryptedPopulateClientSpamTrainingDatum>,
	): Promise<Array<PopulateClientSpamTrainingDatum>> {
		const populateClientSpamTrainingData: PopulateClientSpamTrainingDatum[] = []
		for (const unencryptedProcessInboxDatum of unencryptedPopulateClientSpamTrainingData) {
			const mailGroupKey = await this.keyLoaderFacade.getCurrentSymGroupKey(mailGroupId)
			const sk = this.symmetricCipherUtils.aes256RandomKey()
			const ownerEncSessionKey = this.cryptoWrapper.encryptKeyWithVersionedKey(mailGroupKey, sk)
			const { isSpam, confidence, mailId, vector, vectorNewFormat } = unencryptedProcessInboxDatum
			const populateClientSpamTrainingDatum = createPopulateClientSpamTrainingDatum({
				ownerEncVectorSessionKey: ownerEncSessionKey.key,
				ownerKeyVersion: ownerEncSessionKey.encryptingKeyVersion.toString(),
				encVectorLegacy: this.aes.aesEncrypt(sk, vector),
				encVectorWithServerClassifiers: this.aes.aesEncrypt(sk, vectorNewFormat),
				isSpam,
				mailId,
				confidence,
			})
			populateClientSpamTrainingData.push(populateClientSpamTrainingDatum)
		}
		return populateClientSpamTrainingData
	}

	async populateClientSpamTrainingData(
		mailGroupId: Id,
		unencryptedPopulateClientSpamTrainingData: ReadonlyArray<UnencryptedPopulateClientSpamTrainingDatum>,
	) {
		const populateClientSpamTrainingData = await this.encryptUnencryptedPopulateClientSpamTrainingDatum(
			mailGroupId,
			unencryptedPopulateClientSpamTrainingData,
		)
		await promiseMap(
			splitInChunks(MAX_NBR_OF_MAILS_SYNC_OPERATION, populateClientSpamTrainingData),
			async (clientSpamTrainingData) =>
				this.serviceExecutor.execute(
					PopulateClientSpamTrainingDataService_POST,
					createPopulateClientSpamTrainingDataPostIn({
						mailOwnerGroup: mailGroupId,
						populateClientSpamTrainingData: clientSpamTrainingData,
					}),
					null,
				),
			{ concurrency: 5 },
		)
	}

	async createModelInputAndUploadableVectors(
		mail: Mail,
		mailDetails: MailDetails,
	): Promise<{
		modelInput: number[]
		uploadableVectorLegacy: Uint8Array<ArrayBuffer>
		uploadableVector: Uint8Array<ArrayBuffer>
	}> {
		const datum = createSpamMailDatum(mail, mailDetails)
		const modelInput = await this.spamMailProcessor.processSpamMailDatum(datum)
		const { uploadableVectorLegacy, uploadableVector } = await this.spamMailProcessor.makeUploadableVectors(datum)
		return { modelInput, uploadableVectorLegacy, uploadableVector }
	}

	/** Resolve conversation list ids to the IDs of mails in those conversations. */
	async resolveConversations(conversationListIds: readonly Id[]): Promise<IdTuple[]> {
		const chunkedConversationListIds = splitInChunks(MAX_NBR_OF_CONVERSATIONS, conversationListIds)
		const result = await promiseMap(
			TsIterable.fromArray(chunkedConversationListIds),
			async (conversationListIds) =>
				this.serviceExecutor.execute(
					ResolveConversationsService_GET,
					createResolveConversationsServiceGetIn({
						conversationLists: conversationListIds.map((id) => createGeneratedIdWrapper({ value: id })),
					}),
					null,
				),
			{ concurrency: 2 },
		)
		return result.flatMap((response) => response.mailIds).map((idTupleWrapper) => [idTupleWrapper.listId, idTupleWrapper.listElementId])
	}

	/**
	 * Create an OwnerEncSessionKeyProvider that can be passed into an EntityClient for resolving files' session keys.
	 *
	 * This function CANNOT be called over IPC and MUST be called from the worker thread.
	 *
	 * @param mails an iterator of mails to resolve
	 */
	async createOwnerEncSessionKeyProviderForAttachments(mails: Iterable<Mail>): Promise<OwnerEncSessionKeyProvider> {
		// Initially when e2e encrypted mails are received they are encrypted using public key encryption.
		// There are multiple entities indirectly encrypted with one public key (mail itself, mail details, attachments).
		// It goes something like this: public key -> bucket key -> entity session key.
		// We don't want to do public key encryption every time so once we decrypt the bucket key we write the
		// session key to every instance.
		//
		// The code here tries to handle both cases.
		//
		// Since we might be downloading many attachments at once we put all the keys encrypted with the bucket key
		// into the big map so that when it's time to decrypt the attachment we can just use it.
		const sessionKeys: Map<Id, InstanceSessionKey> = new Map()

		for (const mail of mails) {
			if (mail.bucketKey != null) {
				const resolvedSessionKeys = await this.crypto.resolveWithBucketKey(mail)
				for (const key of resolvedSessionKeys.instanceSessionKeys) {
					sessionKeys.set(key.instanceId, key)
				}
			}
		}

		return async (instanceElementId: Id, entity: Entity) => {
			// If the mail was already decrypted there will not be a bucket key anymore, but there must be an
			// _ownerEncSessionKey on all related instances instead. We have to use it if there is no bucketKey
			// anymore.
			if (entity._ownerEncSessionKey) {
				return {
					key: entity._ownerEncSessionKey,
					encryptingKeyVersion: cryptoUtils.parseKeyVersion(entity._ownerKeyVersion ?? "0"),
				}
			}

			const keyData = assertNotNull(sessionKeys.get(instanceElementId), `could not load session key for ${instanceElementId}`)
			return {
				key: keyData.symEncSessionKey,
				encryptingKeyVersion: cryptoUtils.parseKeyVersion(keyData.symKeyVersion),
			}
		}
	}

	async triggerInboxRuleMigration() {
		await this.inboxRuleModel?.triggerInboxRuleMigration()
	}
}

export function phishingMarkerValue(type: ReportedMailFieldType, value: string): string {
	return type + murmurHash(value.replace(/\s/g, ""))
}

export function recipientToEncryptedMailAddress(recipient: PartialRecipient): EncryptedMailAddress {
	return createEncryptedMailAddress({
		name: recipient.name ?? "",
		address: recipient.address,
	})
}

export function recipientToTransferMailAddress(recipient: PartialRecipient): MailAddressTransferAggregatedType
export function recipientToTransferMailAddress(recipient: Nullable<PartialRecipient>): Nullable<MailAddressTransferAggregatedType>
export function recipientToTransferMailAddress(recipient: Nullable<PartialRecipient>): Nullable<MailAddressTransferAggregatedType> {
	if (recipient == null) return null
	return createMailAddressTransferAggregatedType({
		name: recipient.name ?? "",
		address: recipient.address,
		contact: null,
	})
}

export function recipientToTransferEncryptedMailAddress(recipient: PartialRecipient): EncryptedMailAddressTransferAggregatedType {
	return createEncryptedMailAddressTransferAggregatedType({
		name: recipient.name ?? "",
		address: recipient.address,
	})
}

/**
 * Verify all attachments contain correctly formatted MIME types. This ensures that they can be sent.
 *
 * Note that this does not verify that the mime type actually corresponds to a known MIME type.
 * @param attachments
 * @throws {ProgrammingError} if a MIME type is somehow not correctly formatted for at least one attachment
 */
export function validateMimeTypesForAttachments(attachments: Attachments) {
	const regex = /^\w+\/[\w.+-]+?(;\s*[\w.+-]+=([\w.+-]+|"[\w\s,.+-]+"))*$/g
	for (const attachment of attachments) {
		if (isDataFile(attachment) || isFileReference(attachment)) {
			if (!attachment.mimeType.match(regex)) {
				throw new ProgrammingError(`${attachment.mimeType} is not a correctly formatted mimetype (${attachment.name})`)
			}
		}
	}
}
