import o from "@tutao/otest"
import { CalendarEventsRepository, DaysToEvents } from "../../../src/applications/common/calendar/date/CalendarEventsRepository"
import { matchers, object, when } from "testdouble"
import { getTimeZone } from "../../../src/applications/common/calendar/date/CalendarUtils"
import { EventController } from "../../../src/applications/common/api/main/EventController"
import { UserController } from "../../../src/applications/common/api/main/UserController"
import { LoginController } from "../../../src/applications/common/api/main/LoginController"
import { CalendarInfo, CalendarInfoBase, CalendarModel } from "../../../src/applications/calendar-app/calendar/model/CalendarModel"
import Stream from "mithril/stream"
import { TutanotaConstants } from "../../../src/platform-kit/app-env"
import { EntityClient } from "../../../src/platform-kit/network/EntityClient"
import { createTestEntity } from "../TestUtils"
import { CalendarFacade } from "../../../src/applications/common/api/worker/facades/lazy/CalendarFacade"
import { getFirstOrThrow, getStartOfDay } from "../../../src/platform-kit/utils"
import { EventWrapper } from "../../../src/applications/calendar-app/calendar/view/CalendarViewModel"

import { ContactModel } from "../../../src/applications/common/contactsFunctionality/ContactModel"
import {
	CalendarEventTypeRef,
	ContactTypeRef,
	CalendarGroupRootTypeRef,
	GroupSettings,
	UserSettingsGroupRoot,
	UserSettingsGroupRootTypeRef,
} from "@tutao/entities/tutanota"
import { OperationType } from "../../../src/platform-kit/meta"

import { GroupMembership, UserTypeRef } from "@tutao/entities/sys"
import { EntityUpdateData, EntityUpdatesListener } from "../../../src/platform-kit/instance-pipeline/utils/EntityUpdateUtils"

o.spec("CalendarEventRepositoryTest", function () {
	o.spec("onEntityUpdatesReceived", function () {
		const initialCalendarGroupId = "initialCalendarGroupId"
		const userGroupId = "userGroupId"
		const shotEventsListId = "shotEventsListId"
		const timezone = getTimeZone()

		const eventControllerMock: EventController = object()
		/**
		 * Holds the captured callback for handling entityUpdates
		 */
		let entityUpdatesListener: EntityUpdatesListener | null = null

		let userControllerMock: UserController
		let calendarFacade: CalendarFacade
		let loginControllerMock: LoginController
		let calendarModelMock: CalendarModel
		let entityClientMock: EntityClient
		let contactModelMock: ContactModel
		let calendarInfosStreamMock: Stream<ReadonlyMap<Id, CalendarInfo>>
		let calendarEventsRepository: CalendarEventsRepository
		let initialCalendarInfos: Map<string, CalendarInfo>
		let initialCalendarMembership: GroupMembership
		let abortController: AbortController

		o.beforeEach(function () {
			userControllerMock = object<UserController>()
			calendarFacade = object<CalendarFacade>()
			loginControllerMock = object()
			calendarModelMock = object()
			entityClientMock = object<EntityClient>()
			contactModelMock = object<ContactModel>()

			abortController = new AbortController()

			calendarInfosStreamMock = object()

			// Capturing the callback function passed as argument to addEntityListener at CalendarEventsRepository constructor
			when(eventControllerMock.addEntityUpdatesListener(matchers.anything())).thenDo((listener) => {
				entityUpdatesListener = listener
			})

			initialCalendarMembership = object()
			initialCalendarMembership.group = initialCalendarGroupId
			when(userControllerMock.getCalendarMemberships()).thenReturn([initialCalendarMembership])
			when(loginControllerMock.getUserController()).thenReturn(userControllerMock)

			when(calendarModelMock.getCalendarInfosStream()).thenReturn(calendarInfosStreamMock)
			when(calendarInfosStreamMock.map(matchers.anything())).thenDo(() => {})

			const calendarInfo: CalendarInfo = object()
			calendarInfo.groupRoot = createTestEntity(CalendarGroupRootTypeRef, { shortEvents: shotEventsListId })
			initialCalendarInfos = new Map([[initialCalendarGroupId, calendarInfo]])
			when(calendarModelMock.getCalendarInfos()).thenResolve(initialCalendarInfos)

			calendarEventsRepository = new CalendarEventsRepository(
				calendarModelMock,
				calendarFacade,
				timezone,
				entityClientMock,
				eventControllerMock,
				contactModelMock,
				loginControllerMock,
			)
		})

		o.spec("handleContactEvent", function () {
			o.test("new contact birthday is added to an already loaded month of a subsequent year", async function () {
				const contactId: IdTuple = ["contactListId", "contactId"]
				const contact = createTestEntity(ContactTypeRef, { _id: contactId, firstName: "Jane", birthdayIso: "2000-03-15" })
				when(contactModelMock.loadContactFromId(contactId)).thenResolve(contact)
				const otherContactId: IdTuple = ["contactListId", "otherContactId"]
				const otherContact = createTestEntity(ContactTypeRef, { _id: otherContactId, firstName: "Jane", birthdayIso: "2001-03-20" })
				when(contactModelMock.loadContactFromId(otherContactId)).thenResolve(otherContact)
				when(userControllerMock.userId).thenReturn("userId")
				userControllerMock.userSettingsGroupRoot = createTestEntity(UserSettingsGroupRootTypeRef, { birthdayCalendarColor: null })
				when(calendarModelMock.getBirthdayEventTitle("Jane")).thenReturn("Jane's birthday")
				when(calendarModelMock.getAgeString(matchers.anything())).thenReturn("age")

				const nextYear = new Date().getFullYear() + 1
				const march15NextYear = new Date(nextYear, 2, 15)
				when(calendarFacade.updateEventMap(matchers.anything(), matchers.anything(), matchers.anything(), matchers.anything())).thenResolve(new Map())
				// view is on a month in the next year
				await calendarEventsRepository.loadMonthsIfNeeded([march15NextYear], abortController.signal, null)

				await calendarEventsRepository.handleContactEvent(OperationType.CREATE, contactId)
				// a second birthday in the same month must not make the first one disappear from the other year
				await calendarEventsRepository.handleContactEvent(OperationType.CREATE, otherContactId)

				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				const events = daysToEvents.get(getStartOfDay(march15NextYear).getTime())
				o.check(events?.length).equals(1)
				o.check(events?.[0].flags.isBirthdayEvent).equals(true)
				const otherEvents = daysToEvents.get(getStartOfDay(new Date(nextYear, 2, 20)).getTime())
				o.check(otherEvents?.length).equals(1)
			})
		})

		o.spec("createOrUpdateCalendarEvent", function () {
			o.test("new event happens on a not loaded month", async function () {
				// Arrange
				o.check(entityUpdatesListener != null).equals(true)

				const eventStartDate = new Date(2025, 7, 26)
				const event = createTestEntity(CalendarEventTypeRef, {
					_ownerGroup: initialCalendarGroupId,
					_id: [shotEventsListId, "event"],
					startTime: eventStartDate,
					endTime: new Date(2025, 7, 27),
				})
				when(entityClientMock.load(CalendarEventTypeRef, matchers.anything())).thenResolve(event)

				const dateFarFromEvent = new Date(2025, 11, 13)
				const startOfDay = getStartOfDay(dateFarFromEvent).getTime()
				const daysToEventsMock: DaysToEvents = new Map([[startOfDay, []]])
				when(calendarFacade.updateEventMap(matchers.anything(), matchers.anything(), matchers.anything(), matchers.anything())).thenResolve(
					daysToEventsMock,
				)
				// Making sure EventRepository.daysToEvents and EventRepository.loadedMonths is initialized
				await calendarEventsRepository.loadMonthsIfNeeded([dateFarFromEvent], abortController.signal, null)

				// Act
				const calendarEventUpdate: EntityUpdateData = object()
				calendarEventUpdate.typeRef = CalendarEventTypeRef
				calendarEventUpdate.operation = OperationType.CREATE
				const updates: ReadonlyArray<EntityUpdateData> = [calendarEventUpdate]
				await entityUpdatesListener!.onEntityUpdatesReceived(updates, initialCalendarGroupId, true)

				// Assert
				const eventStartOfDay = getStartOfDay(eventStartDate).getTime()
				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				// We expect only the initial dateFarFromEvent to be loaded
				o.check(daysToEvents.size).equals(1)
				// Calling entityUpdatesListener should not add the event since the previously loaded day is in another month
				o.check(daysToEvents.get(eventStartOfDay)).equals(undefined)
			})

			o.test("new event happens on a loaded month", async function () {
				// Arrange
				o.check(entityUpdatesListener != null).equals(true)

				const eventStartDate = new Date(2025, 7, 26, 10, 0, 0)
				const event = createTestEntity(CalendarEventTypeRef, {
					_ownerGroup: initialCalendarGroupId,
					_id: [shotEventsListId, "event"],
					startTime: eventStartDate,
					endTime: new Date(2025, 7, 26, 23, 0, 0),
				})
				when(entityClientMock.load(CalendarEventTypeRef, matchers.anything())).thenResolve(event)

				const startOfDay = getStartOfDay(eventStartDate).getTime()
				const daysToEventsMock: DaysToEvents = new Map([[startOfDay, []]])
				when(calendarFacade.updateEventMap(matchers.anything(), matchers.anything(), matchers.anything(), matchers.anything())).thenResolve(
					daysToEventsMock,
				)
				// Making sure EventRepository.daysToEvents and EventRepository.loadedMonths is initialized
				await calendarEventsRepository.loadMonthsIfNeeded([eventStartDate], abortController.signal, null)

				// Act
				const calendarEventUpdate: EntityUpdateData = object()
				calendarEventUpdate.typeRef = CalendarEventTypeRef
				calendarEventUpdate.operation = OperationType.CREATE
				const updates: ReadonlyArray<EntityUpdateData> = [calendarEventUpdate]
				await entityUpdatesListener!.onEntityUpdatesReceived(updates, initialCalendarGroupId, true)

				// Assert
				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				o(daysToEvents.size).equals(1)
				o.check(daysToEvents.get(startOfDay)?.length).equals(1)
				o.check(daysToEvents.get(startOfDay)?.[0].event).equals(event)
			})

			o.test("new event of a new calendar happens on a loaded month", async function () {
				// Arrange
				o.check(entityUpdatesListener != null).equals(true)

				const eventStartDate = new Date(2025, 7, 26, 10, 0, 0)
				const startOfDay = getStartOfDay(eventStartDate).getTime()
				const daysToEventsMock: DaysToEvents = new Map([[startOfDay, []]])
				when(calendarFacade.updateEventMap(matchers.anything(), matchers.anything(), matchers.anything(), matchers.anything())).thenResolve(
					daysToEventsMock, // Provide a initialized Map with an empty day
				)
				// Making sure EventRepository.daysToEvents and EventRepository.loadedMonths is initialized
				await calendarEventsRepository.loadMonthsIfNeeded([eventStartDate], abortController.signal, null)

				const newCalendarGroupId = "newCalendarGroupId"
				const newCalendarInfo: CalendarInfo = object()
				newCalendarInfo.groupRoot = createTestEntity(CalendarGroupRootTypeRef, { shortEvents: shotEventsListId })
				const calendarInfos = new Map(initialCalendarInfos).set(newCalendarGroupId, newCalendarInfo)
				when(calendarModelMock.getCalendarInfos()).thenResolve(calendarInfos)

				const event = createTestEntity(CalendarEventTypeRef, {
					_ownerGroup: newCalendarGroupId,
					_id: [shotEventsListId, "event"],
					startTime: eventStartDate,
					endTime: new Date(2025, 7, 26, 23, 0, 0),
				})
				when(entityClientMock.load(CalendarEventTypeRef, matchers.anything())).thenResolve(event)

				const userUpdateEventUpdate: EntityUpdateData = object()
				userUpdateEventUpdate.typeRef = UserTypeRef
				userUpdateEventUpdate.operation = OperationType.UPDATE
				when(userControllerMock.isUpdateForLoggedInUserInstance(userUpdateEventUpdate, userGroupId)).thenReturn(true)

				const newCalendarMembership: GroupMembership = object()
				newCalendarMembership.group = newCalendarGroupId
				when(userControllerMock.getCalendarMemberships()).thenReturn([initialCalendarMembership, newCalendarMembership])

				await entityUpdatesListener!.onEntityUpdatesReceived([userUpdateEventUpdate], userGroupId, true)

				// Act
				const calendarEventUpdate: EntityUpdateData = object()
				calendarEventUpdate.typeRef = CalendarEventTypeRef
				calendarEventUpdate.operation = OperationType.CREATE
				await entityUpdatesListener!.onEntityUpdatesReceived([calendarEventUpdate], newCalendarGroupId, true)

				// Assert
				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				o(daysToEvents.size).equals(1)
				o.check(daysToEvents.get(startOfDay)?.length).equals(1)
				o.check(daysToEvents.get(startOfDay)?.[0].event).equals(event)
			})
		})
		o.spec("updateUserSettingsGroupRoot", function () {
			// Test Case for completely empty calendar
			let mockGroupSettings: GroupSettings
			let mockUserSettingsGroupRoot: UserSettingsGroupRoot = object()
			let wrappedEvent: EventWrapper

			o.beforeEach(function () {
				mockGroupSettings = object()
				mockGroupSettings._id = "groupSettingsId"
				mockGroupSettings.group = initialCalendarGroupId

				mockUserSettingsGroupRoot.groupSettings = [mockGroupSettings]
				when(entityClientMock.load(UserSettingsGroupRootTypeRef, matchers.anything())).thenResolve(mockUserSettingsGroupRoot)

				wrappedEvent = object<EventWrapper>()
				wrappedEvent.event = object()
				wrappedEvent.color = "some random color definition"
				wrappedEvent.flags = object()
				wrappedEvent.flags.isBirthdayEvent = false
				wrappedEvent.event._ownerGroup = initialCalendarGroupId
			})

			o.test("update on empty calendar", async function () {
				// arrange
				mockGroupSettings.color = "003CFF"

				// act
				const userSettingsGroupRootUpdate: EntityUpdateData = object()
				userSettingsGroupRootUpdate.typeRef = UserSettingsGroupRootTypeRef
				userSettingsGroupRootUpdate.operation = OperationType.UPDATE
				const updates: ReadonlyArray<EntityUpdateData> = [userSettingsGroupRootUpdate]
				await entityUpdatesListener!.onEntityUpdatesReceived(updates, initialCalendarGroupId, true)

				// assert

				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				o.check(daysToEvents.size).equals(0)
			})

			o.test("update event - default calendar color", async function () {
				mockGroupSettings.color = ""
				// test case for calendar with one simple event
				const eventWrapperArray: ReadonlyArray<EventWrapper> = [wrappedEvent]
				const daysToEventsMap: ReadonlyMap<number, ReadonlyArray<EventWrapper>> = new Map([[1, eventWrapperArray]])
				calendarEventsRepository.getDaysToEvents()(daysToEventsMap)

				// act
				const userSettingsGroupRootUpdate: EntityUpdateData = object()
				userSettingsGroupRootUpdate.typeRef = UserSettingsGroupRootTypeRef
				userSettingsGroupRootUpdate.operation = OperationType.UPDATE
				const updates: ReadonlyArray<EntityUpdateData> = [userSettingsGroupRootUpdate]
				await entityUpdatesListener!.onEntityUpdatesReceived(updates, initialCalendarGroupId, true)

				// assert
				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				const [day, events] = getFirstOrThrow(Array.from(daysToEvents.entries()))
				o.check(getFirstOrThrow(events).color).equals(TutanotaConstants.DEFAULT_CALENDAR_COLOR)
			})

			o.test("update event - apply color from settings", async function () {
				// test case for calendar with one simple event
				const eventWrapperArray: ReadonlyArray<EventWrapper> = [wrappedEvent]
				const daysToEventsMap: ReadonlyMap<number, ReadonlyArray<EventWrapper>> = new Map([[1, eventWrapperArray]])
				calendarEventsRepository.getDaysToEvents()(daysToEventsMap)

				const SETTINGS_COLOR = "FFFFFF"

				mockGroupSettings.color = SETTINGS_COLOR

				// act
				const userSettingsGroupRootUpdate: EntityUpdateData = object()
				userSettingsGroupRootUpdate.typeRef = UserSettingsGroupRootTypeRef
				userSettingsGroupRootUpdate.operation = OperationType.UPDATE
				const updates: ReadonlyArray<EntityUpdateData> = [userSettingsGroupRootUpdate]
				await entityUpdatesListener!.onEntityUpdatesReceived(updates, initialCalendarGroupId, true)

				// assert
				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				const [day, events] = getFirstOrThrow(Array.from(daysToEvents.entries()))
				o.check(getFirstOrThrow(events).color).equals(SETTINGS_COLOR)
			})

			o.test("birthday calendar color is applied for birthday events", async function () {
				// test case for calendar with one simple event

				const birthdayCalendarInfoMock: CalendarInfoBase = object()
				birthdayCalendarInfoMock.color = TutanotaConstants.DEFAULT_BIRTHDAY_CALENDAR_COLOR

				when(calendarModelMock.getBirthdayCalendarInfo()).thenReturn(birthdayCalendarInfoMock)

				wrappedEvent.flags.isBirthdayEvent = true
				const eventWrapperArray: ReadonlyArray<EventWrapper> = [wrappedEvent]
				const daysToEventsMap: ReadonlyMap<number, ReadonlyArray<EventWrapper>> = new Map([[1, eventWrapperArray]])
				calendarEventsRepository.getDaysToEvents()(daysToEventsMap)

				// act
				const userSettingsGroupRootUpdate: EntityUpdateData = object()
				userSettingsGroupRootUpdate.typeRef = UserSettingsGroupRootTypeRef
				userSettingsGroupRootUpdate.operation = OperationType.UPDATE
				const updates: ReadonlyArray<EntityUpdateData> = [userSettingsGroupRootUpdate]
				await entityUpdatesListener!.onEntityUpdatesReceived(updates, initialCalendarGroupId, true)

				// assert
				const daysToEvents = calendarEventsRepository.getDaysToEvents()()
				const [day, events] = getFirstOrThrow(Array.from(daysToEvents.entries()))
				o.check(getFirstOrThrow(events).color).equals(TutanotaConstants.DEFAULT_BIRTHDAY_CALENDAR_COLOR)
			})

			// test case for calendar with multiple events
			// test case for calendar with all day event
			// test case for calendar open in multiday
		})
	})
})
