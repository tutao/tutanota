export enum DesktopConfigKey {
	heartbeatTimeoutInSeconds = "heartbeatTimeoutInSeconds",
	defaultDownloadPath = "defaultDownloadPath",
	enableAutoUpdate = "enableAutoUpdate",
	showAutoUpdateOption = "showAutoUpdateOption",
	runAsTrayApp = "runAsTrayApp",
	lastBounds = "lastBounds",
	pushEncSessionKeys = "pushEncSessionKeys",
	scheduledAlarms = "scheduledAlarms",
	lastProcessedNotificationId = "lastProcessedNotificationId",
	lastMissedNotificationCheckTime = "lastMissedNotificationCheckTime",
	desktopConfigVersion = "desktopConfigVersion",
	mailExportMode = "mailExportMode",
	spellcheck = "spellcheck",
	selectedTheme = "selectedTheme",
	themes = "themes",
	/** the app password salt for encrypting the credentials key */
	appPassSalt = "appPassSalt",
	webConfigLocation = "webConfigLocation",
	extendedNotificationMode = "extendedNotificationMode",
	mailboxExportState = "mailboxExportState",
	/** Google Calendar availability sync: OAuth client id configured on this device */
	googleCalendarSyncClientId = "googleCalendarSyncClientId",
}

export enum DesktopConfigEncKey {
	sseInfo = "sseInfo",
	/** Google Calendar availability sync: tokens and settings per Tuta user id */
	googleCalendarSync = "googleCalendarSync",
	/** Google Calendar availability sync: OAuth client secret configured on this device */
	googleCalendarSyncClientSecret = "googleCalendarSyncClientSecret",
}

export enum BuildConfigKey {
	pollingInterval = "pollingInterval",
	checkUpdateSignature = "checkUpdateSignature",
	appUserModelId = "appUserModelId",
	initialSseConnectTimeoutInSeconds = "initialSseConnectTimeoutInSeconds",
	maxSseConnectTimeoutInSeconds = "maxSseConnectTimeoutInSeconds",
	defaultDesktopConfig = "defaultDesktopConfig",
	iconName = "iconName",
	fileManagerTimeout = "fileManagerTimeout",
	pubKeys = "pubKeys",
	updateUrl = "updateUrl",
}
