import { base64ToUint8Array, getDayShifted, getStartOfDay, typedEntries, uint8ArrayToBase64 } from "@tutao/utils"
import type { LanguageCode } from "../../../ui/utils/LanguageViewModel"
import type { ThemePreference } from "../../../ui/theme"
import { CredentialEncryptionMode, EnvProvider, ProgrammingError, EnvProviderSingleton } from "@tutao/app-env"
import { PersistedAssignmentData, UsageTestStorage } from "./UsageTestModel"
import { NewsItemStorage } from "./news/NewsModel.js"
import { CredentialsInfo } from "@tutao/native-bridge/generatedIpc/types"
import { CalendarViewType } from "../api/common/utils/CommonCalendarUtils.js"
import { SyncStatus } from "../calendar/import/ImportExportUtils.js"
import Stream from "mithril/stream"
import stream from "mithril/stream"
import { ThemeConfigurator } from "../../../ui/ThemeController"
import { CheckBrowser } from "../../../ui/CheckBrowser"

EnvProvider.assertMainOrNodeBoot()
export const defaultThemePreference: ThemePreference = "auto:light|dark"

function normalizeTimeZone(timeZone: string | null): string | null {
	if (timeZone == null) return null
	try {
		return new Intl.DateTimeFormat("en-US", { timeZone }).resolvedOptions().timeZone
	} catch {
		return null
	}
}

export enum ListAutoSelectBehavior {
	NONE,
	OLDER,
	NEWER,
}

export const enum DownloadArchivesOnMeteredConnection {
	UNDECIDED,
	ACCEPTED,
	DECLINED,
}

export const enum MailListDisplayMode {
	CONVERSATIONS = "conversations",
	MAILS = "mails",
}

export type LastExternalCalendarSyncEntry = {
	lastSuccessfulSync: number | undefined | null
	lastSyncStatus: SyncStatus
}

/**
 * Definition of the config object that will be saved to local storage
 */
interface ConfigObject {
	_version: number
	_credentials: Map<Id, DeviceConfigCredentials>
	scheduledAlarmModelVersionPerUser: Record<Id, number>
	_themeId: ThemePreference
	_language: LanguageCode | null
	mailTimeZone: string | null
	lastSelectedCalendarView: Record<Id, CalendarViewType | undefined>
	defaultCalendarViewSetting: Record<Id, CalendarViewType | undefined | null>
	/** map from user id to a list of calendar grouproots*/
	_hiddenCalendars: Record<Id, Id[]>
	/** map from user id to a list of expanded mailSets (elementId)*/
	expandedMailFolders: Record<Id, Id[]>
	_signupToken: string
	_credentialEncryptionMode: CredentialEncryptionMode | null
	_encryptedCredentialsKey: Base64 | null
	/** list of acknowledged news item ids for this device */
	acknowledgedNewsItems: Id[]
	_testDeviceId: string | null
	_testAssignments: PersistedAssignmentData | null
	/** OfflineTimeRangeDateByUser: number - date in millis */
	offlineTimeRangeDateByUser: Record<Id, number>
	conversationViewShowOnlySelectedMail: boolean
	mailListDisplayMode: MailListDisplayMode
	/** Stores each users' definition about contact synchronization */
	syncContactsWithPhonePreference: Record<Id, boolean>
	/** Whether mobile calendar navigation is in the "per week" or "per month" mode */
	isCalendarDaySelectorExpanded: boolean
	/** Stores user's desired behavior to the view when an email is removed from the list */
	mailAutoSelectBehavior: ListAutoSelectBehavior
	/** True if the app has already been run after install */
	isSetupComplete: boolean
	/** True if the credentials have been migrated to native */
	isCredentialsMigratedToNative: boolean
	lastExternalCalendarSync: Record<Id, LastExternalCalendarSyncEntry>
	installationDate: string
	/** Map from user id to the size of the list */
	mailListSize: Record<Id, number>
	folderListSize: Record<Id, number>
	isUndoSendEnabled: boolean
	/** continue indexing even though we are on a metered connection */
	downloadArchivesOnMeteredConnection: DownloadArchivesOnMeteredConnection

	/**
	 * A list of dates on which a user has sent an e-mail or created a calendar event. Each date is represented as the date's timestamp.
	 */
	events: Array<number>

	/**
	 * The last date on which the user was prompted to rate the app as a timestamp.
	 */
	lastRatingPromptedDate?: number

	/**
	 * The date of the earliest possible next date from which another rating can be requested from the user.
	 * This is only for the case the user does not want to rate right now or completely opts out of the in-app ratings.
	 */
	retryRatingPromptAfter?: number

	/**
	 * Which time the three days or week view will scroll to when opened
	 */
	scrollTime: number
	/** map from user id to a list of collapsed mailGroups (mailGroupId)*/
	collapsedMailGroups: Record<Id, Id[]>
}

/**
 * Device config for internal user auto login. Only one config per device is stored.
 */
export class DeviceConfig implements UsageTestStorage, NewsItemStorage, ThemeConfigurator {
	public static readonly Version = 11
	public static readonly LocalStorageKey = "tutanotaConfig"

	private config!: ConfigObject
	private lastSyncStream: Stream<Map<Id, LastExternalCalendarSyncEntry>> = stream(new Map())

	constructor(private readonly localStorage: Storage | null) {
		this.init()
	}

	init() {
		const loadedConfig = this.loadConfigFromLocalStorage() ?? {}

		let doSave = false
		if (loadedConfig._version != null && loadedConfig._version !== DeviceConfig.Version) {
			migrateConfig(loadedConfig)
			doSave = true
		}

		let signupToken
		if (loadedConfig._signupToken) {
			signupToken = loadedConfig._signupToken
		} else {
			let bytes = new Uint8Array(6)
			let crypto = window.crypto
			crypto.getRandomValues(bytes)
			signupToken = uint8ArrayToBase64(bytes)
			doSave = true
		}

		this.config = {
			_version: DeviceConfig.Version,
			_credentials: loadedConfig._credentials ? new Map(typedEntries(loadedConfig._credentials)) : new Map(),
			_credentialEncryptionMode: loadedConfig._credentialEncryptionMode ?? null,
			_encryptedCredentialsKey: loadedConfig._encryptedCredentialsKey ?? null,
			acknowledgedNewsItems: loadedConfig.acknowledgedNewsItems ?? [],
			_themeId: loadedConfig._themeId ?? defaultThemePreference,
			scheduledAlarmModelVersionPerUser: loadedConfig.scheduledAlarmModelVersionPerUser ?? {},
			_language: loadedConfig._language ?? null,
			mailTimeZone: normalizeTimeZone(loadedConfig.mailTimeZone ?? null),
			lastSelectedCalendarView: loadedConfig.lastSelectedCalendarView ?? {},
			defaultCalendarViewSetting: loadedConfig.defaultCalendarViewSetting ?? {},
			_hiddenCalendars: loadedConfig._hiddenCalendars ?? {},
			expandedMailFolders: loadedConfig.expandedMailFolders ?? {},
			_testDeviceId: loadedConfig._testDeviceId ?? null,
			_testAssignments: loadedConfig._testAssignments ?? null,
			_signupToken: signupToken,
			offlineTimeRangeDateByUser: loadedConfig.offlineTimeRangeDateByUser ?? {},
			conversationViewShowOnlySelectedMail: loadedConfig.conversationViewShowOnlySelectedMail ?? false,
			mailListDisplayMode: loadedConfig.mailListDisplayMode ?? MailListDisplayMode.CONVERSATIONS,
			syncContactsWithPhonePreference: loadedConfig.syncContactsWithPhonePreference ?? {},
			isCalendarDaySelectorExpanded: loadedConfig.isCalendarDaySelectorExpanded ?? false,
			mailAutoSelectBehavior:
				loadedConfig.mailAutoSelectBehavior ?? (EnvProviderSingleton.envProvider.isApp() ? ListAutoSelectBehavior.NONE : ListAutoSelectBehavior.OLDER),
			isSetupComplete: loadedConfig.isSetupComplete ?? false,
			isCredentialsMigratedToNative: loadedConfig.isCredentialsMigratedToNative ?? false,
			lastExternalCalendarSync: loadedConfig.lastExternalCalendarSync ?? {},
			mailListSize: loadedConfig.mailListSize ?? {},
			folderListSize: loadedConfig.folderListSize ?? {},
			events: loadedConfig.events ?? [],
			lastRatingPromptedDate: loadedConfig.lastRatingPromptedDate ?? null,
			retryRatingPromptAfter: loadedConfig.retryRatingPromptAfter ?? null,
			scrollTime: loadedConfig.scrollTime ?? 8,
			installationDate: loadedConfig.installationDate ?? getStartOfDay(new Date()).getTime().toString(),
			isUndoSendEnabled: loadedConfig.isUndoSendEnabled ?? true,
			downloadArchivesOnMeteredConnection: loadedConfig.downloadArchivesOnMeteredConnection ?? DownloadArchivesOnMeteredConnection.UNDECIDED,
			collapsedMailGroups: loadedConfig.collapsedMailGroups ?? {},
		}

		this.lastSyncStream(new Map(Object.entries(this.config.lastExternalCalendarSync)))

		// We need to write the config:
		// - if no config existed and we generated a signup token
		// - if there was a migration
		// The config is stored each time when some value changes
		if (doSave) {
			this.writeToStorage()
		}
	}

	private loadConfigFromLocalStorage(): any | null {
		if (this.localStorage == null) {
			return null
		}

		const loadedConfigString = this.localStorage.getItem(DeviceConfig.LocalStorageKey)
		if (loadedConfigString == null) {
			return null
		}

		try {
			return JSON.parse(loadedConfigString)
		} catch (e) {
			console.warn("Could not parse device config")
			return null
		}
	}

	getScrollTime(): number {
		return this.config.scrollTime
	}

	setScrollTime(time: number) {
		this.config.scrollTime = time
		this.writeToStorage()
	}

	storeCredentials(credentials: DeviceConfigCredentials) {
		this.config._credentials.set(credentials.credentialInfo.userId, credentials)

		this.writeToStorage()
	}

	getCredentialsByUserId(userId: Id): DeviceConfigCredentials | null {
		return this.config._credentials.get(userId) ?? null
	}

	getCredentials(): Array<DeviceConfigCredentials> {
		return Array.from(this.config._credentials.values())
	}

	async deleteByUserId(userId: Id): Promise<void> {
		this.config._credentials.delete(userId)

		this.writeToStorage()
	}

	async clearCredentialsData(): Promise<void> {
		this.config._credentials.clear()
		this.config._encryptedCredentialsKey = null
		this.config._credentialEncryptionMode = null

		this.writeToStorage()
	}

	getSignupToken(): string {
		return this.config._signupToken
	}

	getScheduledAlarmsModelVersion(userId: Id): number | null {
		return this.config.scheduledAlarmModelVersionPerUser[userId] ?? null
	}

	setScheduledAlarmsModelVersion(userId: Id, version: number): void {
		this.config.scheduledAlarmModelVersionPerUser[userId] = version
		this.writeToStorage()
	}

	setNoAlarmsScheduled() {
		this.config.scheduledAlarmModelVersionPerUser = {}
		this.writeToStorage()
	}

	getIsSetupComplete(): boolean {
		return this.config.isSetupComplete ?? false
	}

	setIsSetupComplete(value: boolean): void {
		this.config.isSetupComplete = value
		this.writeToStorage()
	}

	getIsCredentialsMigratedToNative(): boolean {
		return this.config.isCredentialsMigratedToNative ?? false
	}

	setIsCredentialsMigratedToNative(value: boolean): void {
		this.config.isCredentialsMigratedToNative = value
		this.writeToStorage()
	}

	getLastExternalCalendarSync(): Map<Id, LastExternalCalendarSyncEntry> {
		return this.lastSyncStream()
	}

	setLastExternalCalendarSync(value: Map<Id, LastExternalCalendarSyncEntry>): void {
		this.config.lastExternalCalendarSync = Object.fromEntries(value)
		this.writeToStorage()
		this.lastSyncStream(value)
	}

	updateLastSync(groupId: Id, lastSyncStatus: SyncStatus = SyncStatus.Success) {
		const lastExternalCalendarSync = this.getLastExternalCalendarSync()
		const lastSuccessfulSync = lastSyncStatus === SyncStatus.Success ? Date.now() : lastExternalCalendarSync.get(groupId)?.lastSuccessfulSync
		lastExternalCalendarSync.set(groupId, { lastSuccessfulSync, lastSyncStatus })
		this.setLastExternalCalendarSync(lastExternalCalendarSync)
	}

	getLastSyncStream() {
		return this.lastSyncStream
	}

	removeLastSync(groupId: Id) {
		const lastExternalCalendarSync = this.getLastExternalCalendarSync()
		if (lastExternalCalendarSync.delete(groupId)) this.setLastExternalCalendarSync(lastExternalCalendarSync)
	}

	getLanguage(): LanguageCode | null {
		return this.config._language
	}

	setLanguage(language: LanguageCode | null) {
		this.config._language = language
		this.writeToStorage()
	}

	getMailTimeZone(): string | null {
		return this.config.mailTimeZone
	}

	setMailTimeZone(timeZone: string | null) {
		const normalizedTimeZone = normalizeTimeZone(timeZone)
		if (this.config.mailTimeZone !== normalizedTimeZone) {
			this.config.mailTimeZone = normalizedTimeZone
			this.writeToStorage()
		}
	}

	private writeToStorage() {
		try {
			if (this.localStorage != null) {
				this.localStorage.setItem(
					DeviceConfig.LocalStorageKey,
					JSON.stringify(this.config, (key, value) => {
						if (key === "_credentials") {
							return Object.fromEntries(this.config._credentials.entries())
						} else {
							return value
						}
					}),
				)
			}
		} catch (e) {
			// may occur in Safari < 11 in incognito mode because it throws a QuotaExceededError
			// DOMException will occurr if all cookies are disabled
			console.log("could not store config", e)
		}
	}

	getTheme(): ThemePreference {
		return this.config._themeId
	}

	setTheme(theme: ThemePreference) {
		if (this.config._themeId !== theme) {
			this.config._themeId = theme

			this.writeToStorage()
		}
	}

	getLastSelectedCalendarView(userId: Id): CalendarViewType | null {
		return this.config.lastSelectedCalendarView[userId] ?? null
	}

	setLastSelectedCalendarView(userId: Id, defaultView: CalendarViewType) {
		if (this.config.lastSelectedCalendarView[userId] !== defaultView) {
			this.config.lastSelectedCalendarView[userId] = defaultView

			this.writeToStorage()
		}
	}

	getDefaultCalenderViewSetting(userId: Id): CalendarViewType | null {
		return this.config.defaultCalendarViewSetting[userId] ?? null
	}

	setDefaultCalendarViewSetting(userId: Id, setting: CalendarViewType | null) {
		if (this.config.defaultCalendarViewSetting[userId] !== setting) {
			this.config.defaultCalendarViewSetting[userId] = setting

			this.writeToStorage()
		}
	}

	getDefaultCalendarView(userId: Id): CalendarViewType {
		const setting = this.getDefaultCalenderViewSetting(userId)
		const lastSelected = this.getLastSelectedCalendarView(userId)
		return setting ?? lastSelected ?? CalendarViewType.MONTH
	}

	getHiddenCalendars(user: Id): Id[] {
		return this.config._hiddenCalendars[user] ?? []
	}

	setHiddenCalendars(user: Id, calendars: Id[]) {
		if (this.config._hiddenCalendars[user] !== calendars) {
			this.config._hiddenCalendars[user] = calendars

			this.writeToStorage()
		}
	}

	getExpandedFolders(user: Id): Id[] {
		return this.config.expandedMailFolders[user] ?? []
	}

	getCollapsedMailGroups(user: Id): Id[] {
		return this.config.collapsedMailGroups[user] ?? []
	}

	setExpandedFolders(user: Id, folders: Id[]) {
		if (this.config.expandedMailFolders[user] !== folders) {
			this.config.expandedMailFolders[user] = folders

			this.writeToStorage()
		}
	}

	setCollapsedMailGroups(user: Id, collapsedMailGroups: Id[]) {
		if (this.config.collapsedMailGroups[user] !== collapsedMailGroups) {
			this.config.collapsedMailGroups[user] = collapsedMailGroups

			this.writeToStorage()
		}
	}

	hasAcknowledgedNewsItemForDevice(newsItemId: Id): boolean {
		return this.config.acknowledgedNewsItems.includes(newsItemId)
	}

	acknowledgeNewsItemForDevice(newsItemId: Id) {
		if (!this.config.acknowledgedNewsItems.includes(newsItemId)) {
			this.config.acknowledgedNewsItems.push(newsItemId)
			this.writeToStorage()
		}
	}

	async getCredentialEncryptionMode(): Promise<CredentialEncryptionMode | null> {
		return this.config._credentialEncryptionMode
	}

	async getCredentialsEncryptionKey(): Promise<Uint8Array<ArrayBuffer> | null> {
		return this.config._encryptedCredentialsKey ? base64ToUint8Array(this.config._encryptedCredentialsKey) : null
	}

	async getTestDeviceId(): Promise<string | null> {
		return this.config._testDeviceId
	}

	async storeTestDeviceId(testDeviceId: string): Promise<void> {
		this.config._testDeviceId = testDeviceId
		this.writeToStorage()
	}

	async getAssignments(): Promise<PersistedAssignmentData | null> {
		return this.config._testAssignments
	}

	async storeAssignments(persistedAssignmentData: PersistedAssignmentData): Promise<void> {
		this.config._testAssignments = persistedAssignmentData
		this.writeToStorage()
	}

	getOfflineTimeRangeDate(userId: Id): Date | null {
		const dateMillis = this.config.offlineTimeRangeDateByUser[userId]
		if (dateMillis != null) {
			return new Date(dateMillis)
		} else {
			return null
		}
	}

	setOfflineTimeRangeDate(userId: Id, date: Date) {
		this.config.offlineTimeRangeDateByUser[userId] = date.getTime()
		this.writeToStorage()
	}

	getConversationViewShowOnlySelectedMail(): boolean {
		return this.config.conversationViewShowOnlySelectedMail
	}

	setConversationViewShowOnlySelectedMail(setting: boolean) {
		this.config.conversationViewShowOnlySelectedMail = setting
		this.writeToStorage()
	}

	getMailListDisplayMode(): MailListDisplayMode {
		return this.config.mailListDisplayMode
	}

	setMailListDisplayMode(setting: MailListDisplayMode) {
		this.config.mailListDisplayMode = setting
		this.writeToStorage()
	}

	getUserSyncContactsWithPhonePreference(id: Id): boolean | null {
		return this.config.syncContactsWithPhonePreference[id] ?? null
	}

	setUserSyncContactsWithPhonePreference(user: Id, value: boolean) {
		this.config.syncContactsWithPhonePreference[user] = value
		this.writeToStorage()
	}

	isCalendarDaySelectorExpanded(): boolean {
		return this.config.isCalendarDaySelectorExpanded
	}

	setCalendarDaySelectorExpanded(expanded: boolean) {
		this.config.isCalendarDaySelectorExpanded = expanded
		this.writeToStorage()
	}

	getMailAutoSelectBehavior(): ListAutoSelectBehavior {
		return this.config.mailAutoSelectBehavior
	}

	setMailAutoSelectBehavior(action: ListAutoSelectBehavior) {
		this.config.mailAutoSelectBehavior = action
		this.writeToStorage()
	}

	getFolderListSize(user: Id): number | null {
		return this.config.folderListSize[user] ?? null
	}

	setFolderListSize(user: Id, folderListSize: number): void {
		this.config.folderListSize[user] = folderListSize
		this.writeToStorage()
	}

	getMailListSize(user: Id): number | null {
		return this.config.mailListSize[user] ?? null
	}

	setMailListSize(user: Id, mailListSize: number): void {
		this.config.mailListSize[user] = mailListSize
		this.writeToStorage()
	}

	public writeEvents(events: Date[]): void {
		this.config.events = events.map((date) => date.getTime())
		this.writeToStorage()
	}

	getIsUndoSendEnabled(): boolean {
		return this.config.isUndoSendEnabled
	}

	setIsUndoSendEnabled(status: boolean) {
		this.config.isUndoSendEnabled = status
		this.writeToStorage()
	}

	getContinueDownloadArchivesOnMeteredConnection() {
		return this.config.downloadArchivesOnMeteredConnection
	}

	setContinueDownloadArchivesOnMeteredConnection(decision: DownloadArchivesOnMeteredConnection) {
		this.config.downloadArchivesOnMeteredConnection = decision
		this.writeToStorage()
	}

	/**
	 * Gets a list of dates on which a certain event has occurred. Could be email sent, replied, contact created etc.
	 */
	public getEvents(): Date[] {
		return (this.config.events ?? []).flatMap((timestamp) => {
			try {
				return new Date(timestamp)
			} catch (e) {
				return []
			}
		})
	}

	public setLastRatingPromptedDate(date: Date): void {
		this.config.lastRatingPromptedDate = date.getTime()
		this.writeToStorage()
	}

	/**
	 * Gets the last date on which the user was prompted to rate the app.
	 */
	public getLastRatingPromptedDate(): Date | null {
		if (this.config.lastRatingPromptedDate == null) {
			return null
		}

		try {
			return new Date(this.config.lastRatingPromptedDate)
		} catch (e) {
			return null
		}
	}

	public setNextEvaluationDate(date: Date): void {
		this.config.retryRatingPromptAfter = date.getTime()
		this.writeToStorage()
	}

	public getNextEvaluationDate(): Date | null {
		if (this.config.retryRatingPromptAfter == null) {
			return null
		}

		try {
			return new Date(this.config.retryRatingPromptAfter)
		} catch (e) {
			return null
		}
	}

	public getInstallationDate(): Date {
		return new Date(parseInt(this.config.installationDate))
	}
}

export function migrateConfig(loadedConfig: any) {
	if (loadedConfig === DeviceConfig.Version) {
		throw new ProgrammingError("Should not migrate credentials, current version")
	}

	if (loadedConfig._version < 2) {
		loadedConfig._credentials = []
	}

	if (loadedConfig._version < 3) {
		migrateConfigV2to3(loadedConfig)
	}

	// version 4 had no migration

	if (loadedConfig._version < 5) {
		loadedConfig.mailListDisplayMode = MailListDisplayMode.MAILS
	}

	if (loadedConfig._version < 6) {
		migrateConfigV5to6(loadedConfig, new Date())
	}

	if (loadedConfig._version < 7) {
		loadedConfig.installationDate = getStartOfDay(new Date()).getTime().toString()
	}

	if (loadedConfig._version < 8) {
		loadedConfig.lastSelectedCalendarView = loadedConfig._defaultCalendarView
		delete loadedConfig._defaultCalendarView
	}
}

/**
 * Migrate from V2 of the config to V3
 *
 * Exported for testing
 */
export function migrateConfigV2to3(loadedConfig: any) {
	const oldCredentialsArray = loadedConfig._credentials
	loadedConfig._credentials = {}

	for (let credential of oldCredentialsArray) {
		let login, type
		if (credential.mailAddress.includes("@")) {
			login = credential.mailAddress
			type = "internal"
		} else {
			// in version 2 external users had userId as their email address
			// We use encryption stub in this version
			login = credential.userId
			type = "external"
		}

		loadedConfig._credentials[credential.userId] = {
			credentialInfo: {
				login,
				userId: credential.userId,
				type,
			},
			encryptedPassword: credential.encryptedPassword,
			accessToken: credential.accessToken,
			encryptedPassphraseKey: null, // should not be present
		}
	}
}

export function migrateConfigV5to6(loadedConfig: any, now: Date) {
	const ranges = loadedConfig.offlineTimeRangeDaysByUser

	if (ranges != null) {
		loadedConfig.offlineTimeRangeDateByUser = {}
		for (const [user, days] of Object.entries(ranges)) {
			loadedConfig.offlineTimeRangeDateByUser[user] = getStartOfDay(getDayShifted(now, -(days as number))).getTime()
		}
		delete loadedConfig.offlineTimeRangeDaysByUser
	}
}

/**
 * Credentials as they are stored in DeviceConfig (byte arrays replaced with strings as DeviceConfig can only deal with strings).
 * @private visibleForTesting
 */
export interface DeviceConfigCredentials {
	readonly credentialInfo: CredentialsInfo
	readonly accessToken: string
	readonly databaseKey: Base64 | null
	readonly encryptedPassword: string
	readonly encryptedPassphraseKey: Base64 | null
}

export const deviceConfig: DeviceConfig = new DeviceConfig(CheckBrowser.haveLocalStorage() ? localStorage : null)
