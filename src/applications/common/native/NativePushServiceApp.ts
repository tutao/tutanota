import { assertNotNull, isNull } from "@tutao/utils"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { LoginController } from "../api/main/LoginController"
import { AppType, EnvProviderSingleton, PushServiceType } from "@tutao/app-env"
import { DeviceConfig } from "../misc/DeviceConfig"
import { locator } from "../api/main/CommonLocator"
import { DeviceStorageUnavailableError } from "../api/common/error/DeviceStorageUnavailableError"
import { NativePushFacade } from "@tutao/native-bridge/generatedIpc/types"
import { ExtendedNotificationMode } from "@tutao/native-bridge/generatedIpc/enums"
import { CalendarFacade } from "../api/worker/facades/lazy/CalendarFacade.js"
import { CryptoFacade } from "../../../platform-kit/base/base-crypto/CryptoFacade"
import { EntityClient } from "../../../platform-kit/network/EntityClient"
import { createPushIdentifier, PushIdentifier, PushIdentifierTypeRef, sysModelInfo } from "@tutao/entities/sys"
import { elementIdToId, getElementId } from "@tutao/meta"
import { AlarmFacade } from "../api/worker/facades/lazy/AlarmFacade"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"
import { PreconditionFailedError } from "@tutao/http-client/error"

// keep in sync with SYS_MODEL_VERSION in app-android/gradle.properties
// keep in sync with app-ios/TutanotaSharedFramework/Utils/Utils.swift
const MOBILE_SYS_MODEL_VERSION = 126

function effectiveModelVersion(): number {
	// on desktop, we use generated classes
	// on mobile, we use handwritten classes
	return EnvProviderSingleton.envProvider.isDesktop() ? sysModelInfo.version : MOBILE_SYS_MODEL_VERSION
}

interface CurrentPushIdentifier {
	identifier: string
	disabled: boolean
}

export class NativePushServiceApp {
	private _currentIdentifier: CurrentPushIdentifier | null = null

	constructor(
		private readonly nativePushFacade: NativePushFacade,
		private readonly logins: LoginController,
		private readonly cryptoFacade: CryptoFacade,
		private readonly entityClient: EntityClient,
		private readonly deviceConfig: DeviceConfig,
		private readonly calendarFacade: CalendarFacade,
		private readonly alarmFacade: AlarmFacade,
		private readonly app: AppType,
	) {}

	async register(): Promise<void> {
		console.log(`Registering for push notifications for app type ${this.app}`)
		if (EnvProviderSingleton.envProvider.isAndroidApp() || EnvProviderSingleton.envProvider.isDesktop()) {
			try {
				const identifier = (await this.loadPushIdentifierFromNative()) ?? (await locator.workerFacade.generateSsePushIdentifier())
				const pushIdentifier = (await this.loadPushIdentifier(identifier)) ?? (await this.createPushIdentifierInstance(identifier, PushServiceType.SSE))
				this._currentIdentifier = { identifier, disabled: pushIdentifier.disabled }

				await this.storePushIdentifierLocally(pushIdentifier) // Also sets the extended notification mode to SENDER_AND_SUBJECT if the user is new

				const userId = this.logins.getUserController().userId
				if (!(await locator.pushService.allowReceiveCalendarNotifications())) {
					await this.nativePushFacade.invalidateAlarmsForUser(userId)
				} else {
					await this.scheduleAlarmsIfNeeded(pushIdentifier)
				}

				await this.initPushNotifications()
			} catch (e) {
				if (e instanceof DeviceStorageUnavailableError) {
					console.warn("Device storage is unavailable, cannot register for push notifications", e)
				} else {
					throw e
				}
			}
		} else if (EnvProviderSingleton.envProvider.isIOSApp()) {
			const identifier = await this.loadPushIdentifierFromNative()

			if (identifier) {
				const pushIdentifier = (await this.loadPushIdentifier(identifier)) ?? (await this.createPushIdentifierInstance(identifier, PushServiceType.IOS))

				this._currentIdentifier = { identifier, disabled: pushIdentifier.disabled }

				if (pushIdentifier.language !== lang.code) {
					pushIdentifier.language = lang.code
					locator.entityClient.update(pushIdentifier)
				}

				await this.storePushIdentifierLocally(pushIdentifier)
				const userId = this.logins.getUserController().userId
				if (!(await locator.pushService.allowReceiveCalendarNotifications())) {
					await this.nativePushFacade.invalidateAlarmsForUser(userId)
				} else {
					await this.scheduleAlarmsIfNeeded(pushIdentifier)
				}
			} else {
				console.log("Push notifications were rejected by user")
			}
		}
	}

	async reRegister(): Promise<void> {
		console.log("re-registering for push notifications, setting no alarms as scheduled")
		this.deviceConfig.setNoAlarmsScheduled()

		if (this.logins.isUserLoggedIn()) {
			await this.logins.waitForFullLogin()
			return this.register()
		} else {
			return Promise.resolve()
		}
	}

	async invalidateAlarmsForUser(userId: Id) {
		return this.nativePushFacade.invalidateAlarmsForUser(userId)
	}

	removeUserFromNotifications(userId: Id): Promise<void> {
		return this.nativePushFacade.removeUser(userId)
	}

	loadPushIdentifierFromNative(): Promise<string | null> {
		return this.nativePushFacade.getPushIdentifier()
	}

	private async storePushIdentifierLocally(pushIdentifier: PushIdentifier): Promise<void> {
		const userId = this.logins.getUserController().user._id
		const origin = assertNotNull(env.staticUrl)
		const sk = assertNotNull(await this.cryptoFacade.resolveSessionKeyForInstanceBinary(pushIdentifier))
		await this.nativePushFacade.storePushIdentifierLocally(pushIdentifier.identifier, elementIdToId(userId), origin, getElementId(pushIdentifier), sk)
	}

	private async loadPushIdentifier(identifier: string): Promise<PushIdentifier | null> {
		const list = assertNotNull(this.logins.getUserController().user.pushIdentifierList, "No local push identifier list to load")

		const identifiers = await this.entityClient.loadAll(PushIdentifierTypeRef, list.list)
		return identifiers.find((i) => i.identifier === identifier) ?? null
	}

	private async createPushIdentifierInstance(identifier: string, pushServiceType: PushServiceType): Promise<PushIdentifier> {
		const list = assertNotNull(this.logins.getUserController().user.pushIdentifierList?.list, "No local push identifier list when creating")
		const pushIdentifier = createPushIdentifier({
			displayName: ClientDetectorSingleton.clientDetector.getIdentifier(),
			pushServiceType: pushServiceType,
			identifier,
			language: lang.code,
			disabled: false,
			lastUsageTime: new Date(),
			lastNotificationDate: null,
			app: this.app,
		})
		pushIdentifier._area = "0"
		pushIdentifier._owner = this.logins.getUserController().userGroupInfo.group
		pushIdentifier._ownerGroup = this.logins.getUserController().userGroupInfo.group

		let id: string
		try {
			id = assertNotNull(await this.entityClient.setup(list, pushIdentifier))
		} catch (error) {
			if (error instanceof PreconditionFailedError && error.data?.startsWith("existingId:")) {
				// If the local cache is out of sync, an existing push identifier may already exist.
				// In this case the server throws an error and gives the already existing Id, which is then loaded
				console.warn(`Cannot create new push identifier, server said this identifier ${identifier} was already registered: ${error.data}`)
				id = error.data.substring("existingId:".length)
			} else {
				throw error
			}
		}

		return this.entityClient.load(PushIdentifierTypeRef, [list, id])
	}

	async closePushNotification(addresses: string[]) {
		await this.nativePushFacade.closePushNotifications(addresses)
	}

	getLoadedPushIdentifier(): CurrentPushIdentifier | null {
		return this._currentIdentifier
	}

	getExtendedNotificationMode(): Promise<ExtendedNotificationMode> {
		return this.nativePushFacade.getExtendedNotificationConfig(this.logins.getUserController().userId)
	}

	async setExtendedNotificationMode(type: ExtendedNotificationMode) {
		await this.nativePushFacade.setExtendedNotificationConfig(this.logins.getUserController().userId, type)
	}

	private initPushNotifications(): Promise<void> {
		return this.nativePushFacade.initPushNotifications()
	}

	private async scheduleAlarmsIfNeeded(pushIdentifier: PushIdentifier): Promise<void> {
		if (this._currentIdentifier?.disabled) {
			return
		}

		const userId = elementIdToId(this.logins.getUserController().user._id)

		// The native part might have alarms stored for the older model version, and they might miss some new fields.
		// We need to remove all of them, re-download and re-schedule all of them.
		const scheduledAlarmsModelVersion = this.deviceConfig.getScheduledAlarmsModelVersion(userId)
		if (scheduledAlarmsModelVersion == null || scheduledAlarmsModelVersion < effectiveModelVersion()) {
			console.log(`Alarms not scheduled for user ${userId} (stored v ${scheduledAlarmsModelVersion}), scheduling`)
			await this.nativePushFacade.invalidateAlarmsForUser(userId)
			const eventsWithAlarms = await this.calendarFacade.loadAlarmEvents()
			await this.alarmFacade.scheduleAlarmsForNewDevice(pushIdentifier, eventsWithAlarms)
			// tell native to delete all alarms for the user
			this.deviceConfig.setScheduledAlarmsModelVersion(userId, effectiveModelVersion())
		}
	}

	async setReceiveCalendarNotificationConfig(value: boolean) {
		await this.nativePushFacade.setReceiveCalendarNotificationConfig(this.getLoadedPushIdentifier()!.identifier, value)
	}

	async getReceiveCalendarNotificationConfig() {
		const pushIdentifier = this.getLoadedPushIdentifier()
		if (!pushIdentifier) return true
		return await this.nativePushFacade.getReceiveCalendarNotificationConfig(pushIdentifier.identifier)
	}

	async allowReceiveCalendarNotifications() {
		return !EnvProviderSingleton.envProvider.isApp() || (await this.getReceiveCalendarNotificationConfig())
	}
}
