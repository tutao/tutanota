import { NotFoundError } from "@tutao/http-client/error"
import { BusyInterval, GoogleCalendarListEntry } from "@tutao/native-bridge/generatedIpc/types"
import {
	API_CLIENT_MAX_REQUEST_ATTEMPTS,
	API_CLIENT_REQUEST_TIMEOUT,
	GmailApiError,
	isRetryableGmailError,
	parseRetryAfterMs,
} from "../migration/ApiClientRequestUtils"

const CALENDAR_API_BASE_URL = "https://www.googleapis.com/calendar/v3"
const TOKEN_URL = "https://oauth2.googleapis.com/token"
const REVOKE_URL = "https://oauth2.googleapis.com/revoke"
const GONE_STATUS = 410
const UNAUTHORIZED_STATUS = 401
const MAX_RETRY_DELAY_MS = 60 * 1000
/** max page size allowed by the events.list endpoint */
const EVENTS_PAGE_SIZE = 2500

/**
 * Name of the private extended property that marks the busy blocks created by Tuta. The value is the sync tag of the Tuta user,
 * so that we never touch events that we did not create ourselves.
 */
export const AVAILABILITY_EVENT_PROPERTY = "tutaAvailabilitySync"
/** title of the busy blocks. Deliberately generic: no data of the Tuta event is transferred. */
export const BUSY_EVENT_SUMMARY = "Busy"

export type GoogleEventTime = { dateTime?: string; date?: string }
export type GoogleCalendarEvent = { id: string; start: GoogleEventTime; end: GoogleEventTime }

export type GoogleTokenResponse = {
	accessToken: string
	/** seconds */
	expiresIn: number | null
}

/** Thrown when Google rejects the refresh token. The user has to connect the account again. */
export class GoogleReauthenticationRequiredError extends Error {}

export async function refreshGoogleAccessToken(
	fetchFunction: typeof fetch,
	clientId: string,
	clientSecret: string,
	refreshToken: string,
): Promise<GoogleTokenResponse> {
	const response = await fetchFunction(TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }).toString(),
		signal: AbortSignal.timeout(API_CLIENT_REQUEST_TIMEOUT),
	})
	let body: any = null
	try {
		body = await response.json()
	} catch {
		// keep null, handled below
	}
	if (!response.ok) {
		// invalid_grant: revoked or expired refresh token, invalid_client: the client id/secret entered by the user is wrong
		if (body?.error === "invalid_grant" || body?.error === "invalid_client" || body?.error === "unauthorized_client") {
			throw new GoogleReauthenticationRequiredError(body.error_description ?? body.error)
		}
		throw new GmailApiError(body?.error_description ?? response.statusText, response.status)
	}
	return { accessToken: body.access_token, expiresIn: typeof body.expires_in === "number" ? body.expires_in : null }
}

export async function revokeGoogleToken(fetchFunction: typeof fetch, token: string): Promise<void> {
	await fetchFunction(REVOKE_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ token }).toString(),
		signal: AbortSignal.timeout(API_CLIENT_REQUEST_TIMEOUT),
	})
}

export function getGoogleEventTime(time: GoogleEventTime): number {
	return Date.parse(time.dateTime ?? time.date ?? "")
}

/**
 * Minimal client for the parts of the Google Calendar API needed to publish availability.
 * Retries throttled and failed requests with exponential backoff and refreshes the access token once on 401.
 */
export class GoogleCalendarApiClient {
	constructor(
		/** @param forceRefresh true if the last token was rejected */
		private readonly getAccessToken: (forceRefresh: boolean) => Promise<string>,
		private readonly fetchFunction: typeof fetch = fetch,
		private readonly sleep: (ms: number) => Promise<unknown> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	) {}

	async listWritableCalendars(): Promise<GoogleCalendarListEntry[]> {
		const result: GoogleCalendarListEntry[] = []
		let pageToken: string | null = null
		do {
			const query: Record<string, string> = { minAccessRole: "writer", showHidden: "false" }
			if (pageToken) query.pageToken = pageToken
			const page: { items?: Array<{ id: string; summary?: string; summaryOverride?: string; primary?: boolean }>; nextPageToken?: string } =
				await this.request("GET", "/users/me/calendarList", query)
			for (const item of page.items ?? []) {
				result.push({ id: item.id, summary: item.summaryOverride ?? item.summary ?? item.id, primary: item.primary ?? false })
			}
			pageToken = page.nextPageToken ?? null
		} while (pageToken)
		return result
	}

	/**
	 * Lists the busy blocks created for syncTag in the calendar. If a time range is given only events overlapping it are returned.
	 */
	async listAvailabilityEvents(calendarId: string, syncTag: string, timeMin: number | null, timeMax: number | null): Promise<GoogleCalendarEvent[]> {
		const result: GoogleCalendarEvent[] = []
		let pageToken: string | null = null
		do {
			const query: Record<string, string> = {
				privateExtendedProperty: `${AVAILABILITY_EVENT_PROPERTY}=${syncTag}`,
				singleEvents: "true",
				showDeleted: "false",
				maxResults: EVENTS_PAGE_SIZE.toString(),
			}
			if (timeMin != null) query.timeMin = new Date(timeMin).toISOString()
			if (timeMax != null) query.timeMax = new Date(timeMax).toISOString()
			if (pageToken) query.pageToken = pageToken
			const page: { items?: GoogleCalendarEvent[]; nextPageToken?: string } = await this.request("GET", this.eventsPath(calendarId), query)
			result.push(...(page.items ?? []))
			pageToken = page.nextPageToken ?? null
		} while (pageToken)
		return result
	}

	async insertBusyEvent(calendarId: string, syncTag: string, interval: BusyInterval): Promise<void> {
		await this.request(
			"POST",
			this.eventsPath(calendarId),
			{},
			{
				summary: BUSY_EVENT_SUMMARY,
				start: { dateTime: new Date(interval.start).toISOString() },
				end: { dateTime: new Date(interval.end).toISOString() },
				transparency: "opaque",
				visibility: "private",
				reminders: { useDefault: false, overrides: [] },
				extendedProperties: { private: { [AVAILABILITY_EVENT_PROPERTY]: syncTag } },
			},
		)
	}

	async deleteEvent(calendarId: string, eventId: string): Promise<void> {
		try {
			await this.request("DELETE", `${this.eventsPath(calendarId)}/${encodeURIComponent(eventId)}`, { sendUpdates: "none" })
		} catch (e) {
			// already deleted
			if (e instanceof GmailApiError && (e.status === NotFoundError.CODE || e.status === GONE_STATUS)) return
			throw e
		}
	}

	private eventsPath(calendarId: string): string {
		return `/calendars/${encodeURIComponent(calendarId)}/events`
	}

	private async request<T>(method: string, path: string, query: Record<string, string>, body?: unknown): Promise<T> {
		const url = new URL(`${CALENDAR_API_BASE_URL}${path}`)
		for (const [key, value] of Object.entries(query)) {
			url.searchParams.set(key, value)
		}
		let forceTokenRefresh = false
		let lastError: unknown = null
		for (let attempt = 1; attempt <= API_CLIENT_MAX_REQUEST_ATTEMPTS; attempt++) {
			try {
				const accessToken = await this.getAccessToken(forceTokenRefresh)
				const response = await this.fetchFunction(url, {
					method,
					headers: {
						Authorization: `Bearer ${accessToken}`,
						...(body !== undefined ? { "Content-Type": "application/json" } : {}),
					},
					body: body !== undefined ? JSON.stringify(body) : undefined,
					signal: AbortSignal.timeout(API_CLIENT_REQUEST_TIMEOUT),
				})
				if (response.ok) {
					const text = await response.text()
					return (text === "" ? null : JSON.parse(text)) as T
				}
				const error = await this.toApiError(response)
				if (error.status === UNAUTHORIZED_STATUS && !forceTokenRefresh) {
					forceTokenRefresh = true
					lastError = error
					continue
				}
				throw error
			} catch (e) {
				if (e instanceof GoogleReauthenticationRequiredError || !isRetryableGmailError(e) || attempt === API_CLIENT_MAX_REQUEST_ATTEMPTS) {
					throw e
				}
				lastError = e
				const retryAfter = e instanceof GmailApiError ? parseRetryAfterMs(e.retryAfter) : null
				await this.sleep(retryAfter ?? Math.min(1000 * 2 ** (attempt - 1), MAX_RETRY_DELAY_MS))
			}
		}
		throw lastError
	}

	private async toApiError(response: Response): Promise<GmailApiError> {
		let message = response.statusText
		let reason: string | undefined
		try {
			const body = await response.json()
			message = body?.error?.message ?? message
			reason = body?.error?.errors?.[0]?.reason
		} catch {
			// non-JSON error body, keep the status text
		}
		return new GmailApiError(message, response.status, reason, response.headers.get("Retry-After"))
	}
}
