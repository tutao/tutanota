import o, { assertThrows, verify } from "@tutao/otest"
import { DEFAULT_REST_CLIENT_OPTIONS, RestClient } from "../../../src/platform-kit/rest-client"
import { HttpMethod, MediaType, RestClientOptions, RestTextBody } from "../../../src/platform-kit/rest-client/types"
import { CryptoFacade } from "../../../src/platform-kit/base/base-crypto/CryptoFacade.js"
import { matchers, object, when } from "testdouble"
import { DeleteService, GetService, NULL_ENTITY, NullEntityTypeRef, PostService, PutService, ServerTypeModel } from "../../../src/platform-kit/meta"
import { assert, deepEqual, downcast } from "../../../src/platform-kit/utils"
import { ProgrammingError } from "../../../src/platform-kit/app-env"
import { clientInitializedTypeModelResolver, createTestEntity, removeOriginals, withOverriddenEnv } from "../TestUtils.js"
import { InstancePipeline, LoggedInUserProvider, TypeModelResolver } from "../../../src/platform-kit/instance-pipeline"
import {
	Aes,
	AesCbcFacade,
	AesKey,
	KeyEncryption,
	PartialSubKeyInfoAesCbcThenHmac,
	random,
	SessionKeyDecryptor,
	sessionKeyProviderFromAvailableSessionKey,
	SymmetricCipherFacade,
	SymmetricCipherUtils,
	SymmetricEncryptionScheme,
	VersionedEncryptedKey,
	VersionedKey,
} from "../../../src/platform-kit/crypto"
import { LoginIncompleteError } from "../../../src/platform-kit/rest-client/error"
import { CustomerAccountReturnTypeRef, CustomerAccountService_GET } from "@tutao/entities/accounting"
import {
	AlarmNotificationTransferAggregatedTypeTypeRef,
	AlarmServicePost,
	AlarmServicePostTypeRef,
	GiftCardCreateData,
	GiftCardCreateDataTypeRef,
	GiftCardTransferAggregatedTypeTypeRef,
	NotificationTransferAggregatedTypeTypeRef,
	SaltData,
	SaltDataTypeRef,
	UserAlarmInfoTransferAggregatedTypeTypeRef,
} from "@tutao/entities/sys"
import { ServiceExecutor } from "../../../src/platform-kit/network/ServiceExecutor"
import { IncomingServerJson } from "../../../src/platform-kit/instance-pipeline/TypeMapper"
import { DEFAULT_EXTRA_SERVICE_PARAMS } from "../../../src/platform-kit/instance-pipeline/RestClientOptions"
import { AeadFacade } from "@tutao/crypto/aead-facade"
import { SymmetricKeyDeriver } from "@tutao/crypto/symmetric-key-deriver"

const { anything } = matchers

o.spec("ServiceExecutor", function () {
	let symmetricCipherUtils: SymmetricCipherUtils
	let keyEncryption: KeyEncryption
	const service = {
		app: "testApp",
		name: "testService",
	}
	let restClient: RestClient
	let authHeaders: Record<string, string> = {}
	let instancePipeline: InstancePipeline
	let cryptoFacade: CryptoFacade
	let executor: ServiceExecutor
	let fullyLoggedIn: boolean = true
	let sessionKey: AesKey
	let ownerKey: VersionedKey
	let ownerEncSessionKey: VersionedEncryptedKey
	let alarmServicePostData: AlarmServicePost
	let alarmServicePostDataTypeModel: ServerTypeModel
	let saltDataTypeModel: ServerTypeModel
	let saltData: SaltData
	let saltDataJson: string
	let alarmServicePostDataJson: string
	let typeModelResolver: TypeModelResolver

	const authDataProvider: LoggedInUserProvider = downcast({
		createAuthHeaders(): Dict {
			return authHeaders
		},
		isFullyLoggedIn(): boolean {
			return fullyLoggedIn
		},
		getDefaultSymmetricEncryptionScheme(): SymmetricEncryptionScheme {
			return SymmetricEncryptionScheme.AesCbc
		},
	})

	o.beforeEach(async () => {
		symmetricCipherUtils = new SymmetricCipherUtils(random)

		restClient = object()
		authHeaders = {}
		fullyLoggedIn = true

		typeModelResolver = clientInitializedTypeModelResolver()
		const symmetricCipherFacade = new SymmetricCipherFacade(
			new AesCbcFacade(),
			new AeadFacade(symmetricCipherUtils),
			new SymmetricKeyDeriver(),
			symmetricCipherUtils,
		)
		keyEncryption = new KeyEncryption(symmetricCipherFacade, new Aes(symmetricCipherFacade))
		instancePipeline = new InstancePipeline(
			typeModelResolver,
			() => null!,
			symmetricCipherFacade,
			authDataProvider,
			() => object(),
			random,
		)
		sessionKey = symmetricCipherUtils.aes256RandomKey()
		ownerKey = { object: symmetricCipherUtils.aes256RandomKey(), version: 0 }
		ownerEncSessionKey = { key: keyEncryption.encryptKey(ownerKey.object, sessionKey), encryptingKeyVersion: ownerKey.version }

		cryptoFacade = object()
		executor = new ServiceExecutor(restClient, authDataProvider, instancePipeline, () => cryptoFacade, typeModelResolver)

		saltData = createTestEntity(SaltDataTypeRef, { mailAddress: "someuser@example.org" }, { populateAggregates: true })
		alarmServicePostData = createTestEntity(AlarmServicePostTypeRef, {
			notification: createTestEntity(
				NotificationTransferAggregatedTypeTypeRef,
				{
					alarms: [createTestEntity(AlarmNotificationTransferAggregatedTypeTypeRef, {}, { populateAggregates: true })],
					_ownerEncSessionKey: ownerEncSessionKey.key,
					_ownerKeyVersion: ownerKey.version.toString(),
				},
				{ populateAggregates: true },
			),
			userAlarmInfo: [
				createTestEntity(
					UserAlarmInfoTransferAggregatedTypeTypeRef,
					{
						_ownerEncSessionKey: ownerEncSessionKey.key,
						_ownerKeyVersion: ownerKey.version.toString(),
					},
					{ populateAggregates: true },
				),
			],
		})
		alarmServicePostData.notification!.alarms[0].user = "some-user"

		alarmServicePostDataJson = (
			await instancePipeline.mapAndEncryptWithSubKeyInfo(
				alarmServicePostData._type,
				alarmServicePostData,
				new PartialSubKeyInfoAesCbcThenHmac(new SessionKeyDecryptor(ownerKey, keyEncryption)),
				ownerKey,
			)
		).getJsonRepresentation()
		saltDataJson = (await instancePipeline.mapAndEncrypt(saltData._type, saltData, sessionKey)).getJsonRepresentation()

		alarmServicePostDataTypeModel = await typeModelResolver.resolveServerTypeReference(alarmServicePostData._type)
		saltDataTypeModel = await typeModelResolver.resolveServerTypeReference(saltData._type)
		assert(alarmServicePostDataTypeModel.encrypted, "AlarmServicePostTypeRef is used to test encrypted-related paths")
		assert(!saltDataTypeModel.encrypted, "SaltDataTypeRef is used to test encrypted-related paths")
	})

	function assertThatNoRequestsWereMade() {
		verify(restClient.request(anything(), anything(), anything()), { ignoreExtraArgs: true, times: 0 })
	}

	function respondWith(response: string | null) {
		when(restClient.request(anything(), anything(), anything()), { ignoreExtraArgs: true }).thenResolve(response ?? undefined)
	}

	o("decryptResponse removes network debugging info", async function () {
		const testService_GET = new GetService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)
		const testService_POST = new PostService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)
		const testService_PUT = new PutService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)
		const testService_DELETE = new DeleteService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)

		await withOverriddenEnv({ networkDebugging: true }, async () => {
			const dataWithDebug = await instancePipeline.mapAndEncrypt(saltData._type, saltData, sessionKey)
			respondWith(dataWithDebug.getJsonRepresentation())

			const getResponse = await executor.execute(testService_GET, NULL_ENTITY, null)
			const postResponse = await executor.execute(testService_POST, NULL_ENTITY, null)
			const putResponse = await executor.execute(testService_PUT, NULL_ENTITY, null)
			const deleteResponse = await executor.execute(testService_DELETE, NULL_ENTITY, null)
			o(getResponse).deepEquals(saltData)
			o(postResponse).deepEquals(saltData)
			o(putResponse).deepEquals(saltData)
			o(deleteResponse).deepEquals(saltData)
		})
	})

	o.spec("GET", function () {
		o("encrypts data", async function () {
			const getService = new GetService(service.app, service.name, AlarmServicePostTypeRef, NullEntityTypeRef)
			respondWith(null)

			const response = await executor.execute(getService, alarmServicePostData, {
				...DEFAULT_EXTRA_SERVICE_PARAMS,
				sessionKeyDecryptor: new SessionKeyDecryptor(ownerKey, keyEncryption),
			})

			o(response).equals(NULL_ENTITY)

			const requestCaptor = matchers.captor()
			verify(restClient.request("/rest/testapp/testservice", HttpMethod.GET, requestCaptor.capture()))

			const requestedEntity = await instancePipeline.decryptAndMap<AlarmServicePost>(
				IncomingServerJson.expectSingleInstance((requestCaptor.value.body as RestTextBody).payload, alarmServicePostDataTypeModel),
				sessionKeyProviderFromAvailableSessionKey(sessionKey),
			)

			o(removeOriginals(requestedEntity)).deepEquals(alarmServicePostData)
		})

		o("maps unencrypted response data to instance", async function () {
			const getService = new GetService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)

			respondWith(saltDataJson)
			const response = await executor.execute(getService, NULL_ENTITY, null)

			o(removeOriginals(response!)).deepEquals(saltData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.GET,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})
		o("maps encrypted response data to instance", async function () {
			const getService = new GetService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)

			respondWith(alarmServicePostDataJson)
			const response = await executor.execute(getService, NULL_ENTITY, { ...DEFAULT_EXTRA_SERVICE_PARAMS, sessionKey })

			o(removeOriginals(response!)).deepEquals(alarmServicePostData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.GET,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})
		o("when get returns encrypted data and we are not logged in it throws an error", async function () {
			const getService = new GetService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)
			fullyLoggedIn = false
			await assertThrows(LoginIncompleteError, () => executor.execute(getService, NULL_ENTITY, null))
			assertThatNoRequestsWereMade()
		})

		o("when get returns encrypted data and we are not logged in but we have a session key it returns decrypted data", async function () {
			const getService = new GetService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)
			fullyLoggedIn = false

			respondWith(alarmServicePostDataJson)
			const response = await executor.execute(getService, NULL_ENTITY, { ...DEFAULT_EXTRA_SERVICE_PARAMS, sessionKey })

			o(removeOriginals(response!)).deepEquals(alarmServicePostData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.GET,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})

		o("when get returns unencrypted data and we are not logged in it does not throw an error", async function () {
			const getService = new GetService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)
			fullyLoggedIn = false

			respondWith(saltDataJson)
			const response = await executor.execute(getService, NULL_ENTITY, null)

			o(removeOriginals(response!)).deepEquals(saltData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.GET,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})
	})

	o.spec("POST", function () {
		o("encrypts data", async function () {
			const postService = new PostService(service.app, service.name, AlarmServicePostTypeRef, NullEntityTypeRef)

			respondWith(null)
			const response = await executor.execute(postService, alarmServicePostData, {
				...DEFAULT_EXTRA_SERVICE_PARAMS,
				sessionKeyDecryptor: new SessionKeyDecryptor(ownerKey, keyEncryption),
			})

			const requestOptionsCaptor = matchers.captor()
			verify(restClient.request("/rest/testapp/testservice", HttpMethod.POST, requestOptionsCaptor.capture()))
			const postedJson = IncomingServerJson.expectSingleInstance((requestOptionsCaptor.value.body as RestTextBody).payload, alarmServicePostDataTypeModel)
			const requestedEntity = await instancePipeline.decryptAndMap<AlarmServicePost>(postedJson, sessionKeyProviderFromAvailableSessionKey(sessionKey))

			o(response).equals(NULL_ENTITY)
			o(removeOriginals(requestedEntity!)).deepEquals(alarmServicePostData)
		})

		o("decrypts response data", async function () {
			const postService = new PostService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)

			respondWith(alarmServicePostDataJson)

			const response = await executor.execute(postService, NULL_ENTITY, { ...DEFAULT_EXTRA_SERVICE_PARAMS, sessionKey })
			o(removeOriginals(response!)).deepEquals(alarmServicePostData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.POST,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})
		o("when post returns encrypted data and we are not logged in it throws an error", async function () {
			const postService = new PostService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)
			fullyLoggedIn = false
			await assertThrows(LoginIncompleteError, () => executor.execute(postService, NULL_ENTITY, null))
			assertThatNoRequestsWereMade()
		})

		o("when post returns encrypted data and we are not logged in but we have a session key it returns decrypted data", async function () {
			const postService = new PostService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)

			fullyLoggedIn = false
			respondWith(alarmServicePostDataJson)

			const response = await executor.execute(postService, NULL_ENTITY, { ...DEFAULT_EXTRA_SERVICE_PARAMS, sessionKey })
			o(removeOriginals(response!)).deepEquals(alarmServicePostData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.POST,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})
	})

	o.spec("PUT", function () {
		o("encrypts data", async function () {
			const putService = new PutService(service.app, service.name, AlarmServicePostTypeRef, NullEntityTypeRef)

			respondWith(null)
			const response = await executor.execute(putService, alarmServicePostData, {
				...DEFAULT_EXTRA_SERVICE_PARAMS,
				sessionKeyDecryptor: new SessionKeyDecryptor(ownerKey, keyEncryption),
			})

			const optionsCaptor = matchers.captor()
			verify(restClient.request("/rest/testapp/testservice", HttpMethod.PUT, optionsCaptor.capture()))
			const putJson = IncomingServerJson.expectSingleInstance((optionsCaptor.value.body as RestTextBody).payload, alarmServicePostDataTypeModel)
			const putEntity = await instancePipeline.decryptAndMap<AlarmServicePost>(putJson, sessionKeyProviderFromAvailableSessionKey(sessionKey))
			o(removeOriginals(putEntity!)).deepEquals(alarmServicePostData)
			o(response).equals(NULL_ENTITY)
		})

		o("decrypts response data", async function () {
			const putService = new PutService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)
			respondWith(alarmServicePostDataJson)

			const response = await executor.execute(putService, NULL_ENTITY, { ...DEFAULT_EXTRA_SERVICE_PARAMS, sessionKey })
			o(removeOriginals(response!)).deepEquals(alarmServicePostData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.PUT,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})
		o("when put returns encrypted data and we are not logged in it throws an error", async function () {
			const putService = new PutService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)
			fullyLoggedIn = false
			await assertThrows(LoginIncompleteError, () => executor.execute(putService, NULL_ENTITY, null))
			assertThatNoRequestsWereMade()
		})
	})

	o.spec("DELETE", function () {
		o("encrypts data", async function () {
			const deleteService = new DeleteService(service.app, service.name, AlarmServicePostTypeRef, NullEntityTypeRef)
			respondWith(null)

			const response = await executor.execute(deleteService, alarmServicePostData, {
				...DEFAULT_EXTRA_SERVICE_PARAMS,
				sessionKeyDecryptor: new SessionKeyDecryptor(ownerKey, keyEncryption),
			})

			const optionsCaptor = matchers.captor()
			verify(restClient.request("/rest/testapp/testservice", HttpMethod.DELETE, optionsCaptor.capture()))
			const deleteJson = IncomingServerJson.expectSingleInstance((optionsCaptor.value.body as RestTextBody).payload, alarmServicePostDataTypeModel)
			const deleteEntity = await instancePipeline.decryptAndMap<AlarmServicePost>(deleteJson, sessionKeyProviderFromAvailableSessionKey(sessionKey))
			o(removeOriginals(deleteEntity)).deepEquals(alarmServicePostData)
			o(response).equals(NULL_ENTITY)
		})

		o("decrypts response data", async function () {
			const deleteService = new DeleteService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)
			respondWith(alarmServicePostDataJson)
			const response = await executor.execute(deleteService, NULL_ENTITY, { ...DEFAULT_EXTRA_SERVICE_PARAMS, sessionKey })

			o(removeOriginals(response!)).deepEquals(alarmServicePostData)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.DELETE,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})

		o("when delete returns encrypted data and we are not logged in it throws an error", async function () {
			const deleteService = new DeleteService(service.app, service.name, NullEntityTypeRef, AlarmServicePostTypeRef)
			fullyLoggedIn = false
			await assertThrows(LoginIncompleteError, () => executor.execute(deleteService, NULL_ENTITY, null))
			assertThatNoRequestsWereMade()
		})
	})

	o.spec("params", function () {
		o("adds query params", async function () {
			const getService = new GetService(service.app, service.name, SaltDataTypeRef, NullEntityTypeRef)
			const query = Object.freeze({ myQueryParam: "2" })

			respondWith(null)
			const response = await executor.execute(getService, saltData, { ...DEFAULT_EXTRA_SERVICE_PARAMS, queryParams: query, sessionKey })

			o(response).equals(NULL_ENTITY)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.GET,
					matchers.argThat((opts: RestClientOptions) => deepEqual(opts.queryParams, query)),
				),
			)
		})

		o("adds extra headers", async function () {
			const getService = new GetService(service.app, service.name, SaltDataTypeRef, NullEntityTypeRef)

			respondWith(null)
			const response = await executor.execute(getService, saltData, { ...DEFAULT_EXTRA_SERVICE_PARAMS, extraHeaders: { myHeader: "2" } })
			o(response).equals(NULL_ENTITY)

			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.GET,
					matchers.argThat((opts: RestClientOptions) =>
						deepEqual(opts.headers, {
							v: String(saltDataTypeModel.version),
							myHeader: "2",
						}),
					),
				),
			)
		})

		o("adds auth headers", async function () {
			const getService = new GetService(service.app, service.name, SaltDataTypeRef, NullEntityTypeRef)
			const data = createTestEntity(SaltDataTypeRef, { mailAddress: "test" })
			const accessToken = "myAccessToken"
			authHeaders = { accessToken }

			respondWith(null)
			const response = await executor.execute(getService, data, null)

			o(response).equals(NULL_ENTITY)
			verify(
				restClient.request(
					"/rest/testapp/testservice",
					HttpMethod.GET,
					matchers.argThat((opts: RestClientOptions) =>
						deepEqual(opts.headers, {
							v: String(saltDataTypeModel.version),
							accessToken,
						}),
					),
				),
			)
		})
	})

	o.spec("keys decrypt", function () {
		o.beforeEach(() => {
			executor = new ServiceExecutor(restClient, authDataProvider, instancePipeline, () => cryptoFacade, clientInitializedTypeModelResolver())
		})

		o("uses resolved key to decrypt response x", async function () {
			const customerAccountReturn = createTestEntity(CustomerAccountReturnTypeRef, {
				outstandingBookingsPrice: "42",
				balance: "123",
				postings: [],
			})

			const sk = symmetricCipherUtils.aes256RandomKey()
			const untypedInstance = await instancePipeline.mapAndEncrypt(CustomerAccountReturnTypeRef, customerAccountReturn, sk)
			when(cryptoFacade.resolveServiceSessionKey(anything())).thenResolve(sk)

			respondWith(untypedInstance.getJsonRepresentation())
			const response = await executor.execute(CustomerAccountService_GET, NULL_ENTITY, null)

			o(removeOriginals(response!)).deepEquals(customerAccountReturn)
			verify(
				restClient.request(
					"/rest/accounting/customeraccountservice",
					HttpMethod.GET,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})

		o("uses passed key to decrypt response", async function () {
			const customerAccountReturn = createTestEntity(CustomerAccountReturnTypeRef, {
				outstandingBookingsPrice: "42",
				balance: "123",
				postings: [],
			})

			const sessionKey = symmetricCipherUtils.aes256RandomKey()
			const untypedInstance = await instancePipeline.mapAndEncrypt(CustomerAccountReturnTypeRef, customerAccountReturn, sessionKey)
			when(cryptoFacade.resolveServiceSessionKey(anything())).thenResolve(null)

			respondWith(untypedInstance.getJsonRepresentation())

			const response = await executor.execute(CustomerAccountService_GET, NULL_ENTITY, {
				...DEFAULT_EXTRA_SERVICE_PARAMS,
				sessionKey,
			})
			o(removeOriginals(response!)).deepEquals(customerAccountReturn)
			verify(
				restClient.request(
					"/rest/accounting/customeraccountservice",
					HttpMethod.GET,
					matchers.argThat((options: RestClientOptions) => options.responseType === MediaType.Json),
				),
			)
		})
	})

	o.spec("keys encrypt", function () {
		o("uses passed owner key to decrypt session key to encrypt request data", async function () {
			const getService = new GetService(service.app, service.name, GiftCardCreateDataTypeRef, NullEntityTypeRef)
			const giftCardTypeModel = await typeModelResolver.resolveServerTypeReference(GiftCardCreateDataTypeRef)
			const giftCardCreateData = createTestEntity(GiftCardCreateDataTypeRef, {
				giftCard: createTestEntity(GiftCardTransferAggregatedTypeTypeRef, {
					_ownerEncSessionKey: ownerEncSessionKey.key,
					_ownerKeyVersion: ownerKey.version.toString(),
					message: "test",
				}),
			})

			respondWith(null)
			const response = await executor.execute(getService, giftCardCreateData, {
				...DEFAULT_EXTRA_SERVICE_PARAMS,
				sessionKeyDecryptor: new SessionKeyDecryptor(ownerKey, keyEncryption),
			})

			const optionsCaptor = matchers.captor()
			verify(restClient.request("/rest/testapp/testservice", HttpMethod.GET, optionsCaptor.capture()))
			const getJson = IncomingServerJson.expectSingleInstance((optionsCaptor.value.body as RestTextBody).payload, giftCardTypeModel)
			const getEntity = await instancePipeline.decryptAndMap<GiftCardCreateData>(getJson, sessionKeyProviderFromAvailableSessionKey(sessionKey))
			o(removeOriginals(getEntity)).deepEquals(giftCardCreateData)
			o(response).equals(NULL_ENTITY)
		})

		o("when data is encrypted and the owner key is not passed it throws", async function () {
			const getService = new GetService(service.app, service.name, GiftCardCreateDataTypeRef, NullEntityTypeRef)
			const giftCardCreateData = createTestEntity(GiftCardCreateDataTypeRef, {
				giftCard: createTestEntity(GiftCardTransferAggregatedTypeTypeRef, {
					_ownerEncSessionKey: ownerEncSessionKey.key,
					_ownerKeyVersion: ownerKey.version.toString(),
					message: "test",
				}),
			})

			await o(() => executor.execute(getService, giftCardCreateData, null)).asyncThrows(ProgrammingError)
			verify(restClient.request(anything(), anything(), DEFAULT_REST_CLIENT_OPTIONS), { ignoreExtraArgs: true, times: 0 })
		})
	})

	o.spec("no entity is replaced with NonExistantDataTransfer", () => {
		o("when input data is NonExistantDataTransferTypeRef then nothing is sent as body", async () => {
			const getServiceTakesNothing = new GetService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)
			const postServiceTakesNothing = new PostService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)
			const putServiceTakesNothing = new PutService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)
			const deleteServiceTakesNothing = new DeleteService(service.app, service.name, NullEntityTypeRef, SaltDataTypeRef)

			respondWith((await instancePipeline.mapAndEncrypt(saltData._type, saltData, sessionKey)).getJsonRepresentation())

			await executor.execute(getServiceTakesNothing, NULL_ENTITY, null)
			await executor.execute(postServiceTakesNothing, NULL_ENTITY, null)
			await executor.execute(putServiceTakesNothing, NULL_ENTITY, null)
			await executor.execute(deleteServiceTakesNothing, NULL_ENTITY, null)

			verify(
				restClient.request(
					anything(),
					anything(),
					matchers.argThat((options: RestClientOptions) => {
						o(options.body).equals(null)
						return true
					}),
				),
				{ times: 4 },
			)
		})
	})
})
