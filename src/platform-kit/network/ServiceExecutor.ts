import { DataTransferEntity, Entity, isSameTypeRef, NULL_ENTITY, ServiceDefinition, TypeRef } from "@tutao/meta"
import { RestClient } from "@tutao/rest-client"
import { HttpMethod, MediaType, RestTextBody, validateHttpMethod } from "@tutao/rest-client/types"
import { IServiceExecutor } from "./ServiceRequest.js"
import { assert, assertNotNull, downcast, isNotNull, lazy, Nullable } from "@tutao/utils"
import { EnvProvider, ProgrammingError } from "@tutao/app-env"
import { EntityAdapter, InstancePipeline, LoggedInUserProvider, SessionAndInstanceKeyResolver, TypeModelResolver } from "@tutao/instance-pipeline"
import { LoginIncompleteError } from "@tutao/rest-client/error"
import { DEFAULT_REST_CLIENT_OPTIONS, ExtraServiceParams } from "../instance-pipeline/RestClientOptions"
import { IncomingServerJson, OutgoingServerJson } from "../instance-pipeline/TypeMapper"
import { isNull } from "../utils/Utils"
import { AeadCipherVersion, SubKeyInfoWithSessionKeyCbcThenHmac } from "@tutao/crypto"
import { PaymentDataService_PUT } from "@tutao/entities/sys"

EnvProvider.assertWorkerOrNode()

export class ServiceExecutor implements IServiceExecutor {
	constructor(
		private readonly restClient: RestClient,
		private readonly authDataProvider: LoggedInUserProvider,
		private readonly instancePipeline: InstancePipeline,
		private readonly sessionKeyResolver: lazy<SessionAndInstanceKeyResolver>,
		private readonly typeModelResolver: TypeModelResolver,
	) {}

	public async execute<In extends DataTransferEntity, Out extends DataTransferEntity>(
		service: ServiceDefinition<In, Out>,
		requestEntity: In,
		params: Nullable<ExtraServiceParams>,
	): Promise<Out> {
		const method = validateHttpMethod(service.httpMethod)
		assert(method !== HttpMethod.PATCH, "Patch method for services are not yet implemented!")
		const requestTypeRef = service.requestTypeRef
		const returnTypeRef = service.returnTypeRef

		if (
			isNotNull(returnTypeRef) &&
			isNull(params?.sessionKey ?? null) &&
			(await this.typeModelResolver.resolveClientTypeReference(returnTypeRef)).encrypted &&
			!this.authDataProvider.isFullyLoggedIn()
		) {
			// Short-circuit before we do an actual request which we can't decrypt
			// If we have a session key passed it doesn't mean that it is for the return type, but it is likely
			// so we allow the request.
			throw new LoginIncompleteError(
				`Tried to make service request with encrypted return type but is not fully logged in yet, service: ${service.fullServiceName}`,
			)
		}

		// This is some kind of hack because we don't generate data for the whole model anywhere (unfortunately).
		let modelVersionOpt: Nullable<number> = null
		if (isNotNull(returnTypeRef)) {
			modelVersionOpt = (await this.typeModelResolver.resolveClientTypeReference(returnTypeRef)).version
		} else if (isNotNull(requestTypeRef)) {
			modelVersionOpt = (await this.typeModelResolver.resolveClientTypeReference(requestTypeRef)).version
		}

		const modelVersion = assertNotNull(modelVersionOpt)
		const headers = { ...this.authDataProvider.createAuthHeaders(), ...params?.extraHeaders, v: String(modelVersion) }
		const encryptedEntity = await this.encryptDataIfNeeded(requestEntity, service, params ?? null)
		const data: Nullable<string> = await this.restClient.request(service.serviceRestPath, method, {
			...DEFAULT_REST_CLIENT_OPTIONS,
			queryParams: params?.queryParams ?? null,
			headers,
			responseType: MediaType.Json,
			body: isNotNull(encryptedEntity) ? new RestTextBody(encryptedEntity.getJsonRepresentation()) : null,
			suspensionBehavior: params?.suspensionBehavior ?? DEFAULT_REST_CLIENT_OPTIONS.suspensionBehavior,
			baseUrl: params?.baseUrl ?? null,
		})

		if (isNull(returnTypeRef)) {
			return downcast<Out>(NULL_ENTITY)
		}
		const returnData = assertNotNull(
			data,
			`Expected service ${service.fullServiceName} to return data of type: ${returnTypeRef.toString()}. But got no response`,
		)
		return await this.decryptResponse<Out>(returnTypeRef, returnData, params)
	}

	private async encryptDataIfNeeded<In extends DataTransferEntity, Out extends DataTransferEntity>(
		requestEntity: Entity | null,
		service: ServiceDefinition<In, Out>,
		params: ExtraServiceParams | null,
	): Promise<Nullable<OutgoingServerJson>> {
		const requestTypeRef = service.requestTypeRef
		if (isNotNull(requestTypeRef)) {
			if (requestEntity == null || !isSameTypeRef(requestTypeRef, requestEntity._type)) {
				throw new ProgrammingError(`Invalid service data! ${service.fullServiceName}`)
			}

			const ownerKey = params?.ownerKey ?? null

			// TODO: remove this when AccountingInfo has been dealt with
			if (service === PaymentDataService_PUT) {
				const sessionKey = params?.sessionKey ?? null
				if (sessionKey == null) {
					throw new ProgrammingError(`Must provide a session key for encrypting values for AccountingInfo in: ${service.fullServiceName}`)
				}
				return await this.instancePipeline.mapAndEncryptWithSubKeyInfo(
					requestEntity._type,
					requestEntity,
					new SubKeyInfoWithSessionKeyCbcThenHmac(sessionKey),
					ownerKey,
				)
			}

			const requestTypeModel = await this.typeModelResolver.resolveClientTypeReference(requestTypeRef)
			// A root instance that has encrypted values and carries its own session key (e.g. ownerEncSessionKey of ImportMailGetIn) is encrypted with that
			// session key. The sub-key info of the data transfer is only completed for aggregated types, see CryptoMapper.makeSubKeyProviderForTransferAggregatedType.
			if (requestTypeModel.encrypted && params?.sessionKeyDecryptor == null && params?.sessionKey != null) {
				return await this.instancePipeline.mapAndEncryptWithSubKeyInfo(
					requestEntity._type,
					requestEntity,
					new SubKeyInfoWithSessionKeyCbcThenHmac(params.sessionKey),
					ownerKey,
				)
			}
			if (requestTypeModel.encrypted && params?.sessionKeyDecryptor == null) {
				throw new ProgrammingError(`Must provide a session key decryptor for an encrypted data transfer type: ${service.fullServiceName}`)
			}

			let aeadCipherVersion: AeadCipherVersion
			if (requestTypeModel.encrypted) {
				aeadCipherVersion = params?.aeadCipherVersion ?? AeadCipherVersion.WithInstanceKey
				if (aeadCipherVersion === AeadCipherVersion.Unencrypted) {
					throw new ProgrammingError(`Invalid cipher version for encrypted data transfer type`)
				}
			} else {
				aeadCipherVersion = AeadCipherVersion.Unencrypted
			}
			const sessionKeyDecryptor = params?.sessionKeyDecryptor ?? null

			return await this.instancePipeline.mapAndEncryptForDataTransferType(
				requestEntity._type,
				requestEntity,
				ownerKey,
				aeadCipherVersion,
				sessionKeyDecryptor,
			)
		} else {
			return null
		}
	}

	private async decryptResponse<T extends Entity>(typeRef: TypeRef<T>, data: string, params: Nullable<ExtraServiceParams> = null): Promise<T> {
		const typeModel = await this.typeModelResolver.resolveServerTypeReference(typeRef)
		const incomingJson = IncomingServerJson.expectSingleInstance(data, typeModel)
		const encryptedParsedInstance = await this.instancePipeline.typeMapper.parseServerJson(incomingJson)
		const entityAdapter = await EntityAdapter.fromEncryptedParsedInstance(
			encryptedParsedInstance,
			this.instancePipeline.modelMapper,
			this.instancePipeline.cryptoMapper,
		)
		const sessionKey = (await this.sessionKeyResolver().resolveServiceSessionKey(entityAdapter)) ?? params?.sessionKey ?? null

		return await this.instancePipeline.decryptAndMap(incomingJson, sessionKey)
	}
}
