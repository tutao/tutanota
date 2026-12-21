import { LoginFacade, LoginListener } from "./facades/LoginFacade.js"
import { UserFacade } from "./facades/UserFacade.js"
import {
	AeadFacade,
	Aes,
	AesCbcFacade,
	Bcrypt,
	CryptoWrapper,
	KeyEncryption,
	random,
	Randomizer,
	RsaImplementation,
	SymmetricCipherFacade,
	SymmetricCipherUtils,
	SymmetricKeyDeriver,
	X25519,
} from "../crypto"
import { EntropyFacade } from "./facades/EntropyFacade.js"
import { BlobAccessTokenFacade } from "../network/BlobAccessTokenFacade.js"
import { IServiceExecutor } from "../network/ServiceRequest.js"
import { KeyLoaderFacade } from "./base-crypto/KeyLoaderFacade.js"
import { AdminKeyLoaderFacade } from "./base-crypto/AdminKeyLoaderFacade.js"
import { KeyRotationFacade } from "./base-crypto/KeyRotationFacade.js"
import { KeyAuthenticationFacade } from "../network/KeyAuthenticationFacade.js"
import { AsymmetricCryptoFacade } from "./base-crypto/AsymmetricCryptoFacade.js"
import { DeviceEncryptionFacade } from "./base-crypto/DeviceEncryptionFacade.js"
import { RolloutFacade } from "./facades/RolloutFacade.js"
import { KyberFacade, NativeKyberFacade, WASMKyberFacade } from "./base-crypto/KyberFacade.js"
import { PQFacade } from "./base-crypto/PQFacade.js"
import { Ed25519Facade, NativeEd25519Facade, WASMEd25519Facade } from "./base-crypto/Ed25519Facade.js"
import { PublicKeySignatureFacade } from "./base-crypto/PublicKeySignatureFacade.js"
import PublicEncryptionKeyProvider from "./base-crypto/PublicEncryptionKeyProvider.js"
import { PublicIdentityKeyProvider } from "./base-crypto/PublicIdentityKeyProvider.js"
import type { IdentityKeyCreator } from "./base-crypto/IdentityKeyCreator.js"
import { RestClient, restSuspension } from "../rest-client"
import { EntityRestInterface } from "../network/EntityRestCacheInterface.js"
import { EntityClient } from "../network/EntityClient.js"
import { EntityMigrator, EntityRestClient } from "../network/EntityRestClient.js"
import { LastProcessedEventBatchProvider } from "../network/LastProcessedEventBatchProvider.js"
import type { CounterFacade } from "../network/CounterFacade.js"
import type { ShareFacade } from "./facades/lazy/ShareFacade.js"
import type { RecoverCodeFacade } from "./facades/lazy/RecoverCodeFacade.js"
import type { GroupManagementFacade } from "./facades/lazy/GroupManagementFacade.js"
import type { KeyVerificationFacade } from "./facades/lazy/KeyVerificationFacade.js"
import {
	ApplicationTypesFacade,
	ClientModelInfo,
	InstancePipeline,
	PatchMerger,
	ServerModelInfo,
	SimpleFileFacade,
	TypeModelResolver,
	UpdateAppTypesHashMiddleware,
} from "../instance-pipeline"
import { isNotNull, lazy, lazyAsync, lazyMemoized, Nullable } from "../utils"
import { NoZoneDateProvider } from "../utils/NoZoneDateProvider.js"
import { NativeCryptoFacade } from "../../app-kit/native-bridge/common/generatedipc/types/NativeCryptoFacade"
import { ServiceExecutor } from "../network/ServiceExecutor"
import { DomainConfig, EnvProvider } from "@tutao/app-env"
import { PublicEncryptionKeyCache } from "./base-crypto/persistence/PublicEncryptionKeyCache"
import { InstanceSessionKeysCache } from "./base-crypto/persistence/InstanceSessionKeysCache.js"
import { Argon2idFacade, WASMArgon2idFacade } from "./base-crypto/WasmArgon2idFacade"
import { NativeArgon2idFacade } from "./base-crypto/NativeArgon2idFacade"
import { BrowserData } from "../app-env/boot/ClientConstants"
import { CacheStorageLateInitializer } from "./facades/CacheStorageLateInitializer.js"
import { GetOrPutInstance } from "@tutao/instance-pipeline"
import { CacheManager } from "./base-crypto/persistence/CacheManager.js"
import { IdentityKeyTrustDatabase } from "./base-crypto/persistence/IdentityKeyTrustDatabase"
import { KeyCache } from "./base-crypto/persistence/KeyCache"
import { CryptoFacade } from "./base-crypto/CryptoFacade"
import { InstanceKeyFacade } from "./base-crypto/InstanceKeyFacade"
import { InstanceKeyProviderMaker } from "./base-crypto/InstanceKeyProviderMaker"
import { FormerKeyResolver } from "./base-crypto/FormerKeyResolver"
import { HttpClientJavascript } from "@tuto/jsHttpClient"
import { ServiceEncryptionParamProvider } from "./base-crypto/ServiceEncryptionParamProvider"

export type BaseLocator = {
	random: Randomizer

	symmetricCipherUtils: SymmetricCipherUtils
	cryptoWrapper: CryptoWrapper
	rsa: RsaImplementation
	kyberFacade: KyberFacade
	pqFacade: PQFacade
	ed25519Facade: Ed25519Facade
	argon2idFacade: Argon2idFacade
	publicKeySignatureFacade: PublicKeySignatureFacade
	asymmetricCrypto: AsymmetricCryptoFacade
	aesCbcFacade: AesCbcFacade
	aeadFacade: AeadFacade
	symmetricKeyDeriver: SymmetricKeyDeriver
	symmetricCipherFacade: SymmetricCipherFacade
	aes: Aes
	keyEncryption: KeyEncryption
	bcrypt: Bcrypt

	keyCache: KeyCache
	keyLoader: KeyLoaderFacade
	adminKeyLoader: AdminKeyLoaderFacade
	keyAuthenticationFacade: KeyAuthenticationFacade
	keyRotation: KeyRotationFacade
	deviceEncryptionFacade: DeviceEncryptionFacade

	publicEncryptionKeyProvider: PublicEncryptionKeyProvider
	publicIdentityKeyProvider: PublicIdentityKeyProvider

	user: UserFacade
	login: LoginFacade
	entropyFacade: EntropyFacade
	rolloutFacade: RolloutFacade
	instanceKeyProviderMaker: InstanceKeyProviderMaker
	crypto: CryptoFacade
	instanceKey: InstanceKeyFacade

	counters: lazyAsync<CounterFacade>
	share: lazyAsync<ShareFacade>
	recoverCode: lazyAsync<RecoverCodeFacade>
	groupManagement: lazyAsync<GroupManagementFacade>
	identityKeyCreator: lazyAsync<IdentityKeyCreator>
	keyVerification: lazyAsync<KeyVerificationFacade>

	restClient: RestClient
	suspensionHandler: restSuspension.SuspensionHandler
	serviceExecutor: IServiceExecutor
	blobAccessToken: BlobAccessTokenFacade
	entityMigrator: EntityMigrator
	entityRestClient: EntityRestClient
	instancePipeline: InstancePipeline
	patchMerger: PatchMerger
	applicationTypesFacade: ApplicationTypesFacade
	cache: EntityRestInterface
	cachingEntityClient: EntityClient
	nonCachingEntityClient: EntityClient
	typeModelResolver: TypeModelResolver
	lastProcessedEventBatchStorageFacade: lazyAsync<LastProcessedEventBatchProvider>
	envProvider: EnvProvider
}

export interface BaseLocatorWorker {
	sendError(e: Error): Promise<void>

	getMainInterface(): BaseLocatorMainInterface
}

export type BaseLocatorMainInterface = {
	infoMessageHandler: OnInfoMessage
}

export interface OnInfoMessage {
	onInfoMessage(msg: InfoMessageArgs): void
}

export type InfoMessageArgs = {
	translationKey: string
	args: Record<string, unknown>
}

export type BaseLocatorConfig = {
	envProvider: EnvProvider
	worker: BaseLocatorWorker
	clientModelInfo: ClientModelInfo
	browserData: BrowserData
	loginListenerProvider: (user: UserFacade) => LoginListener
	maybeUninitializedStorage: CacheStorageLateInitializer & GetOrPutInstance
	lastProcessedEventBatchStorageFacade: lazyAsync<LastProcessedEventBatchProvider>
	cacheManagement: lazyAsync<CacheManager>
	identityKeyTrustDatabase: IdentityKeyTrustDatabase
	argon2idFacade: Nullable<Argon2idFacade>
	domainConfig: DomainConfig
	rsa: RsaImplementation
	fileFacade: Nullable<SimpleFileFacade>
	nativeCryptoFacade: Nullable<NativeCryptoFacade>
	entityMigratorFactory: (params: EntityMigratorFactoryParams) => EntityMigrator
	entityRestCache: (
		entityRestClient: EntityRestClient,
		patchMerger: PatchMerger,
		typeModelResolver: TypeModelResolver,
		lastProcessed: lazyAsync<LastProcessedEventBatchProvider>,
	) => EntityRestInterface
}

export type EntityMigratorFactoryParams = {
	cryptoWrapper: CryptoWrapper
	user: UserFacade
	keyLoader: KeyLoaderFacade
	cachingEntityClient: EntityClient
	serviceExecutor: IServiceExecutor
	typeModelResolver: TypeModelResolver
	instancePipeline: InstancePipeline
	restClient: RestClient
	crypto: CryptoFacade
	symmetricCipherUtils: SymmetricCipherUtils
	keyEncryption: KeyEncryption
}

export async function createBaseLocator({
	worker,
	clientModelInfo,
	browserData,
	loginListenerProvider,
	maybeUninitializedStorage,
	lastProcessedEventBatchStorageFacade,
	cacheManagement,
	identityKeyTrustDatabase,
	argon2idFacade: argon2idFacadeOverride,
	domainConfig,
	rsa,
	fileFacade,
	nativeCryptoFacade,
	entityMigratorFactory,
	entityRestCache,
	envProvider,
}: BaseLocatorConfig): Promise<BaseLocator> {
	const keyCache = new KeyCache()
	const symmetricCipherUtils = new SymmetricCipherUtils(random)
	const x25519 = new X25519(random)
	const aesCbcFacade = new AesCbcFacade()
	const aeadFacade = new AeadFacade(symmetricCipherUtils)
	const symmetricKeyDeriver = new SymmetricKeyDeriver()
	const symmetricCipherFacade = new SymmetricCipherFacade(aesCbcFacade, aeadFacade, symmetricKeyDeriver, symmetricCipherUtils)
	const aes = new Aes(symmetricCipherFacade)
	const keyEncryption = new KeyEncryption(symmetricCipherFacade, aes)
	const cryptoWrapper = new CryptoWrapper(symmetricCipherUtils, aes, keyEncryption, x25519)
	const bcrypt = new Bcrypt(random)
	const user = new UserFacade(keyCache, cryptoWrapper)

	const dateProvider = new NoZoneDateProvider()
	const mainInterface = worker.getMainInterface()
	const suspensionHandler = new restSuspension.SuspensionHandler(self, () =>
		mainInterface.infoMessageHandler.onInfoMessage({
			translationKey: "clientSuspensionWait_label",
			args: {},
		}),
	)

	// Declared before serverModelInfo because it's captured by the lazy callback
	let applicationTypesFacade: ApplicationTypesFacade
	const serverModelInfo = ServerModelInfo.getPossiblyUninitializedInstance(clientModelInfo, (expectedHash: Nullable<string>) =>
		applicationTypesFacade.getServerApplicationTypesJson(expectedHash),
	)
	const typeModelResolver = new TypeModelResolver(clientModelInfo, serverModelInfo)

	// Declared before instancePipeline because it's captured by the lazy callback
	let keyLoader: KeyLoaderFacade
	let instanceKeyProviderMaker: InstanceKeyProviderMaker
	const instancePipeline = new InstancePipeline(
		typeModelResolver,
		() => keyLoader,
		symmetricCipherFacade,
		user,
		() => instanceKeyProviderMaker,
		random,
	)
	const restClient = new RestClient(
		envProvider,
		suspensionHandler,
		domainConfig,
		String(browserData.clientPlatform),
		new HttpClientJavascript(envProvider),
	).addMiddleware(new UpdateAppTypesHashMiddleware(serverModelInfo))

	// Declared before serviceExecutor and entityRestClient because it's captured via lazyCrypto
	let crypto: CryptoFacade
	const lazyCrypto: lazy<CryptoFacade> = () => crypto
	const serviceExecutor = new ServiceExecutor(restClient, user, instancePipeline, lazyCrypto, typeModelResolver)
	applicationTypesFacade = new ApplicationTypesFacade(restClient, serverModelInfo, fileFacade)

	const entropyFacade = new EntropyFacade(user, serviceExecutor, random, () => keyLoader, aes)
	const blobAccessToken = new BlobAccessTokenFacade(serviceExecutor, user, dateProvider, typeModelResolver)

	// Declared before entityRestClient because it's captured by the lazy callback
	let entityMigrator: EntityMigrator
	const entityRestClient = new EntityRestClient(
		user,
		restClient,
		lazyCrypto,
		instancePipeline,
		blobAccessToken,
		typeModelResolver,
		lazyCrypto,
		() => entityMigrator,
		symmetricCipherUtils,
	)

	const patchMerger = new PatchMerger(maybeUninitializedStorage, instancePipeline, typeModelResolver, lazyCrypto, symmetricCipherFacade)

	const cache: EntityRestInterface = envProvider.isAdminClient()
		? entityRestClient
		: entityRestCache(entityRestClient, patchMerger, typeModelResolver, lastProcessedEventBatchStorageFacade)

	const cachingEntityClient = new EntityClient(cache, typeModelResolver)
	const nonCachingEntityClient = new EntityClient(entityRestClient, typeModelResolver)

	let kyberFacade: KyberFacade
	let ed25519Facade: Ed25519Facade
	if (isNotNull(nativeCryptoFacade) && (envProvider.isIOSApp() || envProvider.isAndroidApp())) {
		kyberFacade = new NativeKyberFacade(nativeCryptoFacade, random)
		ed25519Facade = new NativeEd25519Facade(nativeCryptoFacade)
	} else {
		kyberFacade = new WASMKyberFacade(random)
		ed25519Facade = new WASMEd25519Facade()
	}

	const pqFacade = new PQFacade(kyberFacade, cryptoWrapper, x25519)
	const publicKeySignatureFacade = new PublicKeySignatureFacade(ed25519Facade, cryptoWrapper)
	const keyAuthenticationFacade = new KeyAuthenticationFacade(cryptoWrapper)
	const formerKeyResolver = new FormerKeyResolver(cachingEntityClient, keyEncryption)
	const serviceEncryptionParamProvider = new ServiceEncryptionParamProvider(keyEncryption)
	keyLoader = new KeyLoaderFacade(keyCache, user, cachingEntityClient, cacheManagement, cryptoWrapper, formerKeyResolver, serviceEncryptionParamProvider)

	const publicIdentityKeyProvider = new PublicIdentityKeyProvider(
		serviceExecutor,
		cachingEntityClient,
		keyAuthenticationFacade,
		keyLoader,
		identityKeyTrustDatabase,
	)

	const keyVerification = lazyMemoized(async () => {
		const { KeyVerificationFacade } = await import("./facades/lazy/KeyVerificationFacade.js")
		return new KeyVerificationFacade(publicKeySignatureFacade, publicIdentityKeyProvider, identityKeyTrustDatabase)
	})

	const publicEncryptionKeyCache = new PublicEncryptionKeyCache()
	const publicEncryptionKeyProvider = new PublicEncryptionKeyProvider(serviceExecutor, keyVerification, publicEncryptionKeyCache)

	// Declared before asymmetricCrypto because it's captured by the lazy callback
	let adminKeyLoader: AdminKeyLoaderFacade
	const asymmetricCrypto = new AsymmetricCryptoFacade(
		rsa,
		pqFacade,
		keyLoader,
		cryptoWrapper,
		serviceExecutor,
		publicEncryptionKeyProvider,
		() => adminKeyLoader,
	)
	adminKeyLoader = new AdminKeyLoaderFacade(
		user,
		cachingEntityClient,
		keyLoader,
		cacheManagement,
		asymmetricCrypto,
		cryptoWrapper,
		keyAuthenticationFacade,
		serviceEncryptionParamProvider,
	)

	// Declared before crypto because it's captured by the lazy callback inside CryptoFacade
	let keyRotation: KeyRotationFacade
	instanceKeyProviderMaker = new InstanceKeyProviderMaker(user, cachingEntityClient, keyLoader, typeModelResolver, formerKeyResolver, cryptoWrapper)
	crypto = new CryptoFacade(
		user,
		cachingEntityClient,
		restClient,
		serviceExecutor,
		instancePipeline,
		cacheManagement,
		keyLoader,
		asymmetricCrypto,
		publicEncryptionKeyProvider,
		new InstanceSessionKeysCache(),
		cryptoWrapper,
		lazyMemoized(() => keyRotation),
		typeModelResolver,
		async (error: Error) => {
			await worker.sendError(error)
		},
		instanceKeyProviderMaker,
		symmetricCipherUtils,
		aes,
		keyEncryption,
	)

	const instanceKey = new InstanceKeyFacade(
		adminKeyLoader,
		keyLoader,
		crypto,
		typeModelResolver,
		cachingEntityClient,
		cryptoWrapper,
		serviceExecutor,
		symmetricCipherUtils,
	)
	// Declared before recoverCode because it's captured inside the lazy callback
	let login: LoginFacade
	const recoverCode = lazyMemoized(async () => {
		const { RecoverCodeFacade } = await import("./facades/lazy/RecoverCodeFacade.js")
		return new RecoverCodeFacade(user, cachingEntityClient, login, keyLoader, keyEncryption, cryptoWrapper)
	})
	const share = lazyMemoized(async () => {
		const { ShareFacade } = await import("./facades/lazy/ShareFacade.js")
		return new ShareFacade(user, crypto, serviceExecutor, cachingEntityClient, keyLoader, cryptoWrapper, instanceKey, symmetricCipherUtils, keyEncryption)
	})
	const counters = lazyMemoized(async () => {
		const { CounterFacade } = await import("../network/CounterFacade.js")
		return new CounterFacade(serviceExecutor)
	})
	const identityKeyCreator = lazyMemoized(async () => {
		const { IdentityKeyCreator } = await import("./base-crypto/IdentityKeyCreator.js")
		return new IdentityKeyCreator(
			user,
			cachingEntityClient,
			serviceExecutor,
			keyLoader,
			adminKeyLoader,
			await cacheManagement(),
			asymmetricCrypto,
			cryptoWrapper,
			keyAuthenticationFacade,
			ed25519Facade,
			publicKeySignatureFacade,
		)
	})
	const groupManagement = lazyMemoized(async () => {
		const { GroupManagementFacade } = await import("./facades/lazy/GroupManagementFacade.js")
		return new GroupManagementFacade(
			user,
			await counters(),
			cachingEntityClient,
			serviceExecutor,
			pqFacade,
			keyLoader,
			adminKeyLoader,
			await cacheManagement(),
			cryptoWrapper,
			await identityKeyCreator(),
		)
	})

	keyRotation = new KeyRotationFacade(
		cachingEntityClient,
		keyLoader,
		pqFacade,
		serviceExecutor,
		cryptoWrapper,
		recoverCode,
		user,
		crypto,
		share,
		groupManagement,
		asymmetricCrypto,
		keyAuthenticationFacade,
		publicEncryptionKeyProvider,
		publicKeySignatureFacade,
		adminKeyLoader,
		instanceKey,
		cacheManagement,
	)

	const rolloutFacade = new RolloutFacade(serviceExecutor, async (error: Error) => {
		await worker.sendError(error)
	})

	let argon2idFacade: Argon2idFacade
	if (isNotNull(argon2idFacadeOverride)) {
		argon2idFacade = argon2idFacadeOverride
	} else if (isNotNull(nativeCryptoFacade) && !envProvider.isBrowser()) {
		argon2idFacade = new NativeArgon2idFacade(nativeCryptoFacade)
	} else {
		argon2idFacade = new WASMArgon2idFacade()
	}

	entityMigrator = entityMigratorFactory({
		cryptoWrapper,
		user,
		keyLoader,
		cachingEntityClient,
		serviceExecutor,
		typeModelResolver,
		instancePipeline,
		restClient,
		crypto,
		symmetricCipherUtils,
		keyEncryption,
	})

	const deviceEncryptionFacade = new DeviceEncryptionFacade(symmetricCipherUtils, aes)
	const { DatabaseKeyFactory } = await import("./base-crypto/DatabaseKeyFactory.js")
	const databaseKeyFactory =
		envProvider.isBrowser() || envProvider.isAdminClient() ? new DatabaseKeyFactory(null) : new DatabaseKeyFactory(deviceEncryptionFacade)

	login = new LoginFacade(
		restClient,
		new EntityClient(cache, typeModelResolver),
		loginListenerProvider(user),
		instancePipeline,
		crypto,
		keyRotation,
		instanceKey,
		maybeUninitializedStorage,
		serviceExecutor,
		user,
		blobAccessToken,
		entropyFacade,
		databaseKeyFactory,
		argon2idFacade,
		nonCachingEntityClient,
		async (error: Error) => {
			await worker.sendError(error)
		},
		cacheManagement,
		typeModelResolver,
		rolloutFacade,
		applicationTypesFacade,
		entityMigrator,
		keyEncryption,
		cryptoWrapper,
		symmetricCipherUtils,
		random,
		bcrypt,
		envProvider,
	)

	if (envProvider.networkDebuggingEnabled()) {
		crypto.enableNetworkDebugging()
		patchMerger.enableNetworkDebugging()
		instancePipeline.enableNetworkDebugging()
	}

	return {
		random,
		symmetricCipherUtils,
		cryptoWrapper,
		rsa,
		kyberFacade,
		pqFacade,
		ed25519Facade,
		publicKeySignatureFacade,
		asymmetricCrypto,
		keyCache,
		keyLoader,
		adminKeyLoader,
		keyAuthenticationFacade,
		keyRotation,
		deviceEncryptionFacade,
		publicEncryptionKeyProvider,
		publicIdentityKeyProvider,
		user,
		login,
		entropyFacade,
		rolloutFacade,
		instanceKeyProviderMaker,
		crypto,
		instanceKey,
		counters,
		share,
		recoverCode,
		groupManagement,
		identityKeyCreator,
		keyVerification,
		restClient,
		suspensionHandler,
		serviceExecutor,
		blobAccessToken,
		entityMigrator,
		entityRestClient,
		instancePipeline,
		patchMerger,
		applicationTypesFacade,
		cache,
		cachingEntityClient,
		nonCachingEntityClient,
		typeModelResolver,
		lastProcessedEventBatchStorageFacade,
		aeadFacade,
		symmetricKeyDeriver,
		aesCbcFacade,
		aes,
		symmetricCipherFacade,
		keyEncryption,
		bcrypt,
		argon2idFacade,
		envProvider,
	}
}
