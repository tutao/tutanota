import Stream from "mithril/stream"
import stream from "mithril/stream"
import { CalendarInfo, CalendarModel } from "../../../calendar-app/calendar/model/CalendarModel.js"
import {
	addDaysForEventInstance,
	addDaysForRecurringEvent,
	CalendarTimeRange,
	generateBirthdayEventId,
	generateUid,
	isBirthdayEvent,
	isLongEvent,
} from "./CalendarUtils.js"
import { getElementId, getListId, idToElementId, isSameId, isSameSingleId, listIdPart, OperationType } from "@tutao/meta"
import { DateTime } from "luxon"
import { CalendarFacade } from "../../api/worker/facades/lazy/CalendarFacade.js"
import { EntityClient } from "../../../../platform-kit/network/EntityClient.js"
import { deepEqual, findAllAndRemove, isNotEmpty, mod, stringToBase64 } from "@tutao/utils"
import { TutanotaConstants } from "@tutao/app-env"
import { NotAuthorizedError, NotFoundError } from "@tutao/rest-client/error"
import { EventController } from "../../api/main/EventController.js"

import { isAllDayEventByTimes } from "../../api/common/utils/CommonCalendarUtils.js"
import { ContactModel } from "../../contactsFunctionality/ContactModel.js"
import { LoginController } from "../../api/main/LoginController.js"
import { EventWrapper } from "../../../calendar-app/calendar/view/CalendarViewModel.js"
import { ProgressMonitorInterface } from "../../../../platform-kit/network/ProgressMonitorInterface"
import {
	CalendarEvent,
	CalendarEventTypeRef,
	Contact,
	ContactTypeRef,
	createCalendarEvent,
	UserSettingsGroupRoot,
	UserSettingsGroupRootTypeRef,
} from "@tutao/entities/tutanota"
import { EntityUpdateData, isUpdateForTypeRef, ListenerPriority } from "../../../../platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { lang } from "../../../../ui/utils/LanguageViewModel"
import { isoDateToBirthday } from "../../api/common/utils/BirthdayUtils"

const LIMIT_PAST_EVENTS_YEARS = 100

const UNKNOWN_BIRTH_YEAR_PLACEHOLDER = -99999

const TAG = "[CalendarEventRepository]"

/** Map from timestamp of beginnings of days to events that occur on those days. */
export type DaysToEvents = Map<number, EventWrapper[]>

/**
 * Loads and keeps calendar events up to date.
 *
 * If you need to load calendar events there's a good chance you should just use this
 */
export class CalendarEventsRepository {
	/** timestamps of the beginning of months that we already loaded */
	private daysToEvents: Stream<DaysToEvents> = stream(new Map())
	private calendarMemberships: string[]
	private monthToLoadedCalendarIds = new Map<YearAndMonthMapKey, Id[]>()
	private birthdaysLoadedFromContacts = false
	private contactIdToBirthdayMonth = new Map<Id, number>()
	private monthToBirthdayEventProgenitors: [
		// This array is just a placeholder because there is no month with number 0
		CalendarEvent[],
		//
		CalendarEvent[],
		CalendarEvent[],
		CalendarEvent[],
		//
		CalendarEvent[],
		CalendarEvent[],
		CalendarEvent[],
		//
		CalendarEvent[],
		CalendarEvent[],
		CalendarEvent[],
		//
		CalendarEvent[],
		CalendarEvent[],
		CalendarEvent[],
	] = [[], [], [], [], [], [], [], [], [], [], [], [], []]

	constructor(
		private readonly calendarModel: CalendarModel,
		private readonly calendarFacade: CalendarFacade,
		private readonly zone: string,
		private readonly entityClient: EntityClient,
		eventController: EventController,
		private readonly contactModel: ContactModel,
		private readonly logins: LoginController,
	) {
		eventController.addEntityUpdatesListener({
			id: "CalendarEventsRepository",
			onEntityUpdatesReceived: (updates, eventOwnerGroupId) => this.onEntityUpdatesReceived(updates, eventOwnerGroupId),
			priority: ListenerPriority.NORMAL,
		})
		this.calendarMemberships = this.logins
			.getUserController()
			.getCalendarMemberships()
			.map((membership) => membership.group)
		// Detect when group infos has been reset and reset our data in turn.
		// There is probably another way, we could reduce and also compute symmetric difference.
		// This might fire right away but it should be harmless then.
		this.calendarModel.getCalendarInfosStream().map((infos) => {
			if (infos.size === 0) {
				this.monthToLoadedCalendarIds.clear()
				this.daysToEvents(new Map())
			}
		})
	}

	getDaysToEvents(): Stream<DaysToEvents> {
		return this.daysToEvents
	}

	async canLoadBirthdaysCalendar(): Promise<boolean> {
		return this.logins.getUserController().isInternalUser() && (await this.logins.getUserController().isNewPaidPlan())
	}

	async loadMonthsIfNeeded(
		months: YearAndMonth[],
		abortSignal: AbortSignal | null,
		progressMonitor: ProgressMonitorInterface | null,
		forceLoad: boolean = false,
	): Promise<void> {
		const calendarInfos = await this.calendarModel.getCalendarInfos()

		for (const yearAndMonth of months) {
			if (abortSignal && abortSignal.aborted) return

			let monthNeedsLoad = forceLoad || !this.monthToLoadedCalendarIds.has(yearAndMonthToMapKey(yearAndMonth))
			if (monthNeedsLoad) {
				await this.loadMonth(yearAndMonth, calendarInfos)
			}
			progressMonitor?.workDone(1)
		}
	}

	private addOrUpdateEvent(calendarInfo: CalendarInfo | null, eventWrapper: EventWrapper) {
		if (calendarInfo == null) {
			return
		}

		const eventListId = getListId(eventWrapper.event)
		const shouldGoIntoLongEventsList =
			isSameSingleId(calendarInfo.groupRoot.longEvents, eventListId) ||
			isLongEvent(eventWrapper.event, eventWrapper.event.repeatRule?.timeZone ?? this.zone)
		if (shouldGoIntoLongEventsList) {
			this.removeExistingEvent(eventWrapper.event)

			for (const mapKey of this.monthToLoadedCalendarIds.keys()) {
				const monthRange = getMonthRange(mapKeyToYearAndMonth(mapKey))

				if (eventWrapper.event.repeatRule != null) {
					this.addDaysForRecurringEvent(eventWrapper, monthRange)
				} else {
					this.addDaysForEvent(eventWrapper, monthRange)
				}
			}

			return
		}

		// to prevent unnecessary churn, we only add the event if we have the months it covers loaded.
		let startMonth: YearAndMonth
		let endMonth: YearAndMonth
		if (isAllDayEventByTimes(eventWrapper.event.startTime, eventWrapper.event.endTime)) {
			startMonth = {
				year: eventWrapper.event.startTime.getUTCFullYear(),
				month: eventWrapper.event.startTime.getUTCMonth() + 1,
			}
			const endJSDate = eventWrapper.event.endTime
			endJSDate.setUTCDate(endJSDate.getUTCDate() - 1)
			endMonth = {
				year: endJSDate.getUTCFullYear(),
				month: endJSDate.getUTCMonth() + 1,
			}
		} else {
			startMonth = {
				year: eventWrapper.event.startTime.getFullYear(),
				month: eventWrapper.event.startTime.getMonth() + 1,
			}
			endMonth = {
				year: eventWrapper.event.endTime.getFullYear(),
				month: eventWrapper.event.endTime.getMonth() + 1,
			}
		}

		if (this.isCalendarLoadedForMonth(startMonth, eventWrapper.event._ownerGroup)) {
			this.addDaysForEvent(eventWrapper, getMonthRange(startMonth))
		}
		// no short event covers more than two months, so this should cover everything.
		if (
			(startMonth.year !== endMonth.year || startMonth.month !== endMonth.month) &&
			this.isCalendarLoadedForMonth(endMonth, eventWrapper.event._ownerGroup)
		) {
			this.addDaysForEvent(eventWrapper, getMonthRange(endMonth))
		}
	}

	private cloneEvents(): Map<number, Array<EventWrapper>> {
		return new Map(Array.from(this.daysToEvents().entries()).map(([day, events]) => [day, events.slice()]))
	}

	private removeEventForCalendar(calendarId: string) {
		const isValidEvent = (ev: CalendarEvent) => !(ev._ownerGroup === calendarId)
		const mapExistingEvents = ([day, events]: [number, EventWrapper[]]): [number, EventWrapper[]] => [
			day,
			events.slice().filter((ev) => isValidEvent(ev.event)),
		]

		let filtered_events = new Map(Array.from(this.daysToEvents().entries()).map(mapExistingEvents))
		this.daysToEvents(filtered_events)
	}

	private addDaysForRecurringEvent(eventWrapper: EventWrapper, monthRange: CalendarTimeRange): void {
		if (!isBirthdayEvent(eventWrapper.event) && -DateTime.fromJSDate(eventWrapper.event.startTime).diffNow("year").years > LIMIT_PAST_EVENTS_YEARS) {
			console.log("repeating event is too far into the past", eventWrapper)
			return
		}

		const newMap = this.cloneEvents()

		addDaysForRecurringEvent(newMap, eventWrapper, monthRange, this.zone)

		this.daysToEvents(newMap)
	}

	private removeDaysForEvent(id: IdTuple): void {
		const newMap = this.cloneEvents()

		for (const dayEvents of newMap.values()) {
			findAllAndRemove(dayEvents, (e) => isSameId(e.event._id, id))
		}

		this.daysToEvents(newMap)
	}

	/**
	 * Removes {@param eventToRemove} from {@param events} using isSameEvent()
	 */
	private removeExistingEvent(eventToRemove: CalendarEvent) {
		const newMap = this.cloneEvents()

		for (const dayEvents of newMap.values()) {
			findAllAndRemove(dayEvents, (e) => isSameId(e.event._id, eventToRemove._id))
		}

		this.daysToEvents(newMap)
	}

	private addDaysForEvent(event: EventWrapper, month: CalendarTimeRange) {
		const newMap = this.cloneEvents()
		addDaysForEventInstance(newMap, event, month, this.zone)
		this.daysToEvents(newMap)
	}

	private async onEntityUpdatesReceived(updates: ReadonlyArray<EntityUpdateData>, eventOwnerGroupId: string) {
		let calendarInfos: ReadonlyMap<Id, CalendarInfo> | null = null
		for (const update of updates) {
			if (isUpdateForTypeRef(CalendarEventTypeRef, update)) {
				if (!calendarInfos) {
					calendarInfos = await this.calendarModel.getCalendarInfos()
				}
				await this.handleCalendarEventUpdate(update, eventOwnerGroupId, calendarInfos)
			} else if (this.logins.getUserController().isUpdateForLoggedInUserInstance(update, eventOwnerGroupId)) {
				// Possible accepting/leaving a shared calendar, check if memberships has changed
				await this.handleMembershipChanges()
			} else if (isUpdateForTypeRef(UserSettingsGroupRootTypeRef, update)) {
				await this.handleCalendarGroupSettingsUpdate(update)
			}
		}
	}

	private async handleCalendarGroupSettingsUpdate(update: EntityUpdateData) {
		const userSettingsGroupRoot = await this.entityClient.load(UserSettingsGroupRootTypeRef, idToElementId(update.instanceId))
		const daysToEvents = this.daysToEvents()
		for (const events of daysToEvents.values()) {
			for (let i = 0; i < events.length; ++i) {
				events[i] = this.updateEventWrapperColor(events[i], userSettingsGroupRoot)
			}
		}
		// Notify observers that the map is updated
		this.daysToEvents(daysToEvents)
	}

	private updateEventWrapperColor(eventWrapper: EventWrapper, userSettingsGroupRoot: UserSettingsGroupRoot) {
		let updatedCalendarColor = TutanotaConstants.DEFAULT_CALENDAR_COLOR
		if (eventWrapper.event._ownerGroup) {
			if (eventWrapper.flags.isBirthdayEvent) {
				updatedCalendarColor = this.calendarModel.getBirthdayCalendarInfo().color
			} else {
				const groupSettings = userSettingsGroupRoot.groupSettings.find((groupSettings) => groupSettings.group === eventWrapper.event._ownerGroup)
				if (groupSettings && groupSettings.color) {
					updatedCalendarColor = groupSettings.color
				}
			}
		}
		const newEventWrapper: EventWrapper = {
			event: eventWrapper.event,
			flags: eventWrapper.flags,
			color: updatedCalendarColor,
		}
		return newEventWrapper
	}

	private async handleCalendarEventUpdate(update: EntityUpdateData, eventOwnerGroupId: string, calendarInfos: ReadonlyMap<Id, CalendarInfo>) {
		if (update.operation === OperationType.CREATE || update.operation === OperationType.UPDATE) {
			try {
				const event = await this.entityClient.load(CalendarEventTypeRef, [update.instanceListId!, update.instanceId])
				const wrapper: EventWrapper = {
					event,
					flags: {
						isGhost: !!event.pendingInvitation,
						hasAlarms: isNotEmpty(event.alarmInfos),
						isAlteredInstance: Boolean(event.recurrenceId),
					},
					color: calendarInfos.get(eventOwnerGroupId)?.color ?? TutanotaConstants.DEFAULT_CALENDAR_COLOR,
				}
				this.addOrUpdateEvent(calendarInfos.get(eventOwnerGroupId) ?? null, wrapper)
			} catch (e) {
				if (e instanceof NotFoundError || e instanceof NotAuthorizedError) {
					console.log(TAG, e.name, "updated event is not accessible anymore")
				}
				throw e
			}
		} else if (update.operation === OperationType.DELETE) {
			this.removeDaysForEvent([update.instanceListId!, update.instanceId])
		}
	}

	private async handleMembershipChanges() {
		const updatedMemberships = this.logins.getUserController().getCalendarMemberships()
		if (!deepEqual(this.calendarMemberships, updatedMemberships)) {
			const newCalendars = updatedMemberships.filter((membership) => !this.calendarMemberships.includes(membership.group))
			const removedCalendars = this.calendarMemberships.filter((membership) => !updatedMemberships.some((it) => it.group === membership))

			// Load events from the new calendars and add them to the event map by calling loadMonth on all for each
			// loaded month, with the calendarInfos of the new calendars.
			const calendarInfos = await this.calendarModel.getCalendarInfos()
			const newCalendarInfos: Map<string, CalendarInfo> = new Map()
			for (const newCalendar of newCalendars) {
				const calendarInfo = calendarInfos.get(newCalendar.group)
				if (calendarInfo) {
					newCalendarInfos.set(newCalendar.group, calendarInfo)
				} else {
					console.warn(`${TAG} Calendar with group id="${newCalendar.group}" not in calendar infos: skipping!`)
				}
			}
			for (const mapKey of this.monthToLoadedCalendarIds.keys()) {
				await this.loadMonth(mapKeyToYearAndMonth(mapKey), newCalendarInfos)
			}

			for (const calendar of removedCalendars) {
				this.removeEventForCalendar(calendar)
			}

			this.calendarMemberships = updatedMemberships.map((it) => it.group)
		}
	}

	private async loadMonth(yearAndMonth: YearAndMonth, calendarInfos: ReadonlyMap<string, CalendarInfo>) {
		let eventsMap: DaysToEvents
		try {
			eventsMap = await this.calendarFacade.updateEventMap(getMonthRange(yearAndMonth), calendarInfos, this.daysToEvents(), this.zone)
		} catch (e) {
			// If we fail update the event map with new events, then mark the month as not loaded, so we can retry again
			// in the future.
			this.monthToLoadedCalendarIds.delete(yearAndMonthToMapKey(yearAndMonth))
			throw e
		}

		// Add birthday events for the month to the event map
		const birthdayEventsInMonth = this.monthToBirthdayEventProgenitors[yearAndMonth.month]
		for (const birthdayEvent of birthdayEventsInMonth) {
			const birthYear = birthdayEvent.startTime.getUTCFullYear()
			const birthdayMonth = birthdayEvent.startTime.getUTCMonth() + 1
			if (birthYear === UNKNOWN_BIRTH_YEAR_PLACEHOLDER || yearAndMonth.year >= birthYear) {
				this.addBirthdayOccurrenceToEventMap(yearAndMonth.year, birthdayMonth, birthdayEvent, eventsMap)
			}
		}

		// Mark the month as loaded
		const mapKey = yearAndMonthToMapKey(yearAndMonth)
		let loadedCalendarIds = this.monthToLoadedCalendarIds.get(mapKey)
		let deduplicate
		if (loadedCalendarIds) {
			loadedCalendarIds.push(...calendarInfos.keys())
			deduplicate = true
		} else {
			loadedCalendarIds = [...calendarInfos.keys()]
			this.monthToLoadedCalendarIds.set(mapKey, loadedCalendarIds)
		}
		// Sort and deduplicate loadedCalendarIds
		loadedCalendarIds.sort()
		if (deduplicate && loadedCalendarIds.length > 1) {
			let previousCalendarId = loadedCalendarIds[0]
			let destinationIndex = 0
			for (let sourceIndex = 1; sourceIndex < loadedCalendarIds.length; ++sourceIndex) {
				const calendarId = loadedCalendarIds[sourceIndex]
				if (calendarId !== previousCalendarId) {
					loadedCalendarIds[destinationIndex] = calendarId
					++destinationIndex
					previousCalendarId = calendarId
				}
			}
			loadedCalendarIds.length = destinationIndex
		}

		this.daysToEvents(eventsMap)
	}

	private isCalendarLoadedForMonth(yearAndMonth: YearAndMonth, calendarId: string | null | undefined): boolean {
		if (calendarId == null) {
			return false
		}

		const loadedCalendarIds = this.monthToLoadedCalendarIds.get(yearAndMonthToMapKey(yearAndMonth))
		if (loadedCalendarIds) {
			return loadedCalendarIds.includes(calendarId)
		} else {
			return false
		}
	}

	async loadBirthdaysFromContacts() {
		if (this.birthdaysLoadedFromContacts) {
			// After a first load we don't need to load it again because we handle contact entity events in the CalendarViewModel
			console.info(`${TAG} Birthdays already loaded, skipping new load attempt.`)
			return
		}

		const listId = await this.contactModel.getContactListId()

		if (listId == null) {
			console.warn(`${TAG} Missing listId during birthdays load`)
			return
		}

		const contacts = await this.entityClient.loadAll(ContactTypeRef, listId)

		const daysToEvents = this.daysToEvents()
		let didUpdateEventMap = false
		const userId = this.logins.getUserController().userId
		for (const contact of contacts) {
			if (this.createBirthdayForContact(contact, userId, daysToEvents)) {
				didUpdateEventMap = true
			}
		}
		if (didUpdateEventMap) {
			this.daysToEvents(daysToEvents)
		}
		this.birthdaysLoadedFromContacts = true
	}

	async handleContactEvent(operation: OperationType, id: IdTuple) {
		let didUpdateEventMap = false
		const daysToEvents = this.daysToEvents()

		if (operation === OperationType.CREATE) {
			const contact = await this.contactModel.loadContactFromId(id)
			didUpdateEventMap = this.createBirthdayForContact(contact, this.logins.getUserController().userId, daysToEvents)
		} else if (operation === OperationType.UPDATE) {
			const contact = await this.contactModel.loadContactFromId(id)
			didUpdateEventMap = this.removeBirthdaysForContact(id, daysToEvents)
			if (this.createBirthdayForContact(contact, this.logins.getUserController().userId, daysToEvents)) {
				didUpdateEventMap = true
			}
		} else if (operation === OperationType.DELETE) {
			didUpdateEventMap = this.removeBirthdaysForContact(id, daysToEvents)
		}

		if (didUpdateEventMap) {
			this.daysToEvents(daysToEvents)
		}

		console.info(`${TAG} Processed contact entity event, operation type`, operation, "for contact id", id)
	}

	private createBirthdayForContact(contact: Contact, userId: Id, daysToEvents: Map<number, EventWrapper[]>): boolean {
		if (!contact.birthdayIso) {
			return false
		}

		const birthday = isoDateToBirthday(contact.birthdayIso)

		// If the year is missing from the ISO string, e.g. "--01-01", we set it to 0, to indicate that it is missing
		const birthYear = birthday.year ?? UNKNOWN_BIRTH_YEAR_PLACEHOLDER
		const birthdayMonth = birthday.month
		const birthdayDay = birthday.day
		const startDate = getAllDateUTCFromYearMonthDay(birthYear, birthdayMonth, birthdayDay)
		const endDate = getAllDateUTCFromYearMonthDay(birthYear, birthdayMonth, birthdayDay + 1)

		const listElementId = generateBirthdayEventId(contact._id, userId, startDate.getTime())
		const calendarId = listIdPart(listElementId)
		const uid = generateUid(calendarId, Date.now())
		const summary = lang.get("birthdayEvent_title", {
			"{name}": contact.firstName,
		})

		const birthdayEventProgenitor = createCalendarEvent({
			sequence: "0",
			recurrenceId: null,
			sender: null,
			hashedUid: null,
			summary: summary,
			startTime: startDate,
			endTime: endDate,
			location: "",
			description: "", // The only visible part of the event will be the title
			alarmInfos: [],
			organizer: null,
			attendees: [],
			invitedConfidentially: null,
			repeatRule: null,
			uid,
			pendingInvitation: null,
			startTimeZone: null,
			endTimeZone: null,
		})
		birthdayEventProgenitor._id = listElementId
		birthdayEventProgenitor._ownerGroup = calendarId

		this.contactIdToBirthdayMonth.set(getElementId(contact), birthdayMonth)
		this.monthToBirthdayEventProgenitors[birthdayMonth].push(birthdayEventProgenitor)

		let didUpdateEventMap = false
		for (const mapKey of this.monthToLoadedCalendarIds.keys()) {
			const { year, month } = mapKeyToYearAndMonth(mapKey)
			if ((year === UNKNOWN_BIRTH_YEAR_PLACEHOLDER || year >= birthYear) && month === birthdayMonth) {
				if (this.addBirthdayOccurrenceToEventMap(year, birthdayMonth, birthdayEventProgenitor, daysToEvents)) {
					didUpdateEventMap = true
				}
			}
		}

		return didUpdateEventMap
	}

	private removeBirthdaysForContact(contactId: IdTuple, daysToEvents: Map<number, EventWrapper[]>): boolean {
		let birthdayMonth = this.contactIdToBirthdayMonth.get(contactId[1])
		if (!birthdayMonth) {
			return false
		}

		let didUpdateEventMap = false

		const encodedContactId = stringToBase64(contactId.join("/"))

		const birthdayEventsInMonth = this.monthToBirthdayEventProgenitors[birthdayMonth]
		let didRemoveFromBirthdayEventsInMonth = false
		let destinationIndex = 0
		for (let sourceIndex = 0; sourceIndex < birthdayEventsInMonth.length; ++sourceIndex) {
			const event = birthdayEventsInMonth[sourceIndex]
			if (getElementId(event).includes(encodedContactId)) {
				if (didRemoveFromBirthdayEventsInMonth) {
					// If you see this warning, it's a bug: fix it
					console.warn(`${TAG} Duplicate birthday event "${event.summary}" in month=${birthdayMonth} in monthToFirstBirthdays`)
				}
				didRemoveFromBirthdayEventsInMonth = true

				const birthYear = event.startTime.getUTCFullYear()
				birthdayMonth = event.startTime.getUTCMonth() + 1
				const birthdayDay = event.startTime.getDate()
				for (const mapKey of this.monthToLoadedCalendarIds.keys()) {
					const { year, month } = mapKeyToYearAndMonth(mapKey)
					if ((year === UNKNOWN_BIRTH_YEAR_PLACEHOLDER || year >= birthYear) && month === birthdayMonth) {
						const daysToEventsKey = getDaysToEventsKey(year, birthdayMonth, birthdayDay)
						const eventsOnDay = daysToEvents.get(daysToEventsKey)
						if (eventsOnDay) {
							if (this.removeBirthdayOccurrenceFromEventsOnDay(eventsOnDay, encodedContactId)) {
								didUpdateEventMap = true
							}
							if (eventsOnDay.length === 0) {
								daysToEvents.delete(daysToEventsKey)
							}
						} else {
							// If you see this warning, it's a bug: fix it
							console.warn(
								`${TAG} Expected birthday occurrences for contact with id=${contactId[1]} on day ${year}-${birthdayMonth}-${birthdayDay}`,
							)
						}
					}
				}
			} else {
				birthdayEventsInMonth[destinationIndex] = event
				++destinationIndex
			}
		}
		if (!didRemoveFromBirthdayEventsInMonth) {
			// If you see this warning, it's a bug: fix it
			console.warn(`${TAG} Expected to find birthday event in month=${birthdayMonth} in monthToFirstBirthdays`)
		}
		birthdayEventsInMonth.length = destinationIndex

		return didUpdateEventMap
	}

	private addBirthdayOccurrenceToEventMap(
		year: number,
		month: number,
		birthdayEventProgenitor: CalendarEvent,
		daysToEvents: Map<number, EventWrapper[]>,
	): boolean {
		const birthYear = birthdayEventProgenitor.startTime.getUTCFullYear()
		let birthYearIsUnknown = birthYear === UNKNOWN_BIRTH_YEAR_PLACEHOLDER
		let age = 0
		if (!birthYearIsUnknown) {
			age = year - birthYear
			if (age < 0) {
				return false
			}
		}

		const birthdayMonth = birthdayEventProgenitor.startTime.getUTCMonth() + 1
		if (birthdayMonth !== month) {
			// If you see this warning, it's a bug: fix it
			console.warn(`${TAG} Birthday month=${birthdayMonth} of "${birthdayEventProgenitor.summary}" does not match month=${month}!`)
			return false
		}
		const birthdayDay = birthdayEventProgenitor.startTime.getUTCDate()

		const daysToEventsKey = getDaysToEventsKey(year, birthdayMonth, birthdayDay)
		let eventsOnDay = daysToEvents.get(daysToEventsKey)
		if (!eventsOnDay) {
			eventsOnDay = []
			daysToEvents.set(daysToEventsKey, eventsOnDay)
		}

		let event: CalendarEvent
		if (year === birthYear) {
			event = birthdayEventProgenitor
		} else {
			event = {
				...birthdayEventProgenitor,
				summary:
					!birthYearIsUnknown && age > 0
						? `${birthdayEventProgenitor.summary} (${lang.get("birthdayEventAge_title", { "{age}": age })})`
						: birthdayEventProgenitor.summary,
				startTime: getAllDateUTCFromYearMonthDay(year, birthdayMonth, birthdayDay),
				endTime: getAllDateUTCFromYearMonthDay(year, birthdayMonth, birthdayDay + 1),
			}
		}

		// Remove any pre-existing birthday events on the day to avoid duplicates
		const encodedContactId = getElementId(birthdayEventProgenitor).split("#")[1]
		this.removeBirthdayOccurrenceFromEventsOnDay(eventsOnDay, encodedContactId)

		eventsOnDay.push({
			event,
			color: this.logins.getUserController().userSettingsGroupRoot.birthdayCalendarColor ?? TutanotaConstants.DEFAULT_BIRTHDAY_CALENDAR_COLOR,
			flags: {
				isBirthdayEvent: true,
				isAlteredInstance: false,
				hasAlarms: false,
			},
		})
		return true
	}

	private removeBirthdayOccurrenceFromEventsOnDay(eventsOnDay: EventWrapper[], encodedContactId: string): boolean {
		let didRemoveEvent = false
		let destinationIndex = 0
		for (let sourceIndex = 0; sourceIndex < eventsOnDay.length; ++sourceIndex) {
			const eventWrapper = eventsOnDay[sourceIndex]
			if (getElementId(eventWrapper.event).includes(encodedContactId)) {
				if (didRemoveEvent) {
					// If you see this warning, it's a bug: fix it
					console.warn(`${TAG} Duplicate birthday event "${eventWrapper.event.summary}" in eventMap!`)
				}
				didRemoveEvent = true
			} else {
				eventsOnDay[destinationIndex] = eventWrapper
				++destinationIndex
			}
		}
		eventsOnDay.length = destinationIndex
		return didRemoveEvent
	}
}

function getDaysToEventsKey(year: number, month: number, day: number): number {
	const dayDate = new Date(0)
	// We use setFullYear instead of the Date constructor to avoid years 0-99 being converted to 1900-1999
	dayDate.setFullYear(year, month - 1, day)
	return dayDate.setHours(0, 0, 0, 0)
}

function getMonthRange({ year, month }: YearAndMonth): CalendarTimeRange {
	const startDate = new Date(0)
	const endDate = new Date(0)
	// We use setFullYear instead of the Date constructor to avoid years 0-99 being converted to 1900-1999
	startDate.setFullYear(year, month - 1, 1)
	endDate.setFullYear(year, month, 1)
	return {
		start: startDate.setHours(0, 0, 0, 0),
		end: endDate.setHours(0, 0, 0, 0),
	}
}

function getAllDateUTCFromYearMonthDay(year: number, month: number, day: number) {
	const date = new Date(0)
	// We use setUTCFullYear instead of the Date constructor to avoid years 0-99 being converted to 1900-1999
	date.setUTCFullYear(year, month - 1, day)
	return date
}

/**
 * A 6-digit number encoding the year and the month: the highest 4 digits encode the year and the lower two digits encode the month.
 * For example, February 2026 is encoded as 202602.
 * Note that month values range from 1 to 12, **starting at 1.**
 */
type YearAndMonthMapKey = number
export type YearAndMonth = {
	month: number
	year: number
}

function yearAndMonthToMapKey({ year, month }: YearAndMonth): YearAndMonthMapKey {
	return year * 100 + month
}

function mapKeyToYearAndMonth(mapKey: YearAndMonthMapKey): YearAndMonth {
	return { year: Math.floor(mapKey / 100), month: mod(mapKey, 100) }
}
