import o, { assertThrows } from "@tutao/otest"
import {
	AlarmInfoTemplate,
	CachingMode,
	CalendarEventAlteredInstance,
	CalendarEventProgenitor,
	CalendarFacade,
	createEventWrappers,
	EventWithUserAlarmInfos,
	ResolvedUidIndexEntry,
	sortByRecurrenceId,
} from "../../../../../src/applications/common/api/worker/facades/lazy/CalendarFacade.js"
import { EntityRestClientMock } from "../rest/EntityRestClientMock.js"
import { DefaultEntityRestCache } from "../../../../../src/applications/common/api/worker/rest/DefaultEntityRestCache.js"
import { assertNotNull, downcast, first, stringToUtf8Uint8Array, uint8arrayToBase64UrlCustomId } from "../../../../../src/platform-kit/utils"
import {
	clone,
	ElementId,
	elementIdPart,
	elementIdToId,
	getElementId,
	getLetId,
	getListId,
	idToElementId,
	isSameId,
	RANGE_ITEM_LIMIT,
} from "../../../../../src/platform-kit/meta"
import { SetupMultipleError } from "../../../../../src/platform-kit/network/error/SetupMultipleError.js"
import { GroupManagementFacade } from "../../../../../src/platform-kit/base/facades/lazy/GroupManagementFacade.js"
import { matchers, object, verify, when } from "testdouble"
import { IServiceExecutor } from "../../../../../src/platform-kit/network/ServiceRequest"
import { UserFacade } from "../../../../../src/platform-kit/base/facades/UserFacade"
import { clientInitializedTypeModelResolver, createTestEntity } from "../../../TestUtils.js"
import { TypeModelResolver } from "../../../../../src/platform-kit/instance-pipeline"
import type { CalendarTimeRange } from "../../../../../src/applications/common/calendar/date/CalendarUtils"

import {
	CalendarEvent,
	CalendarEventAttendee,
	CalendarEventAttendeeParams,
	CalendarEventIndexRefTypeRef,
	CalendarEventTypeRef,
	CalendarEventUidIndex,
	CalendarEventUidIndexTypeRef,
	CalendarGroupRoot,
	CalendarGroupRootTypeRef,
	CalendarRepeatRuleTypeRef,
	GroupSettingsTypeRef,
	UserSettingsGroupRootTypeRef,
	EncryptedMailAddressTypeRef,
	CalendarEventAttendeeTypeRef,
	EncryptedMailAddress,
} from "@tutao/entities/tutanota"
import {
	AlarmInfo,
	AlarmInfoTypeRef,
	CalendarEventRefTypeRef,
	GroupInfo,
	GroupInfoTypeRef,
	GroupMembershipTypeRef,
	PushIdentifierListTypeRef,
	PushIdentifierTypeRef,
	User,
	UserAlarmInfo,
	UserAlarmInfoListType,
	UserAlarmInfoListTypeTypeRef,
	UserAlarmInfoTypeRef,
	UserTypeRef,
} from "@tutao/entities/sys"
import { AlarmFacade } from "../../../../../src/applications/common/api/worker/facades/lazy/AlarmFacade"
import { EventAlarmInfoTemplatesTuple } from "../../../../../src/applications/common/calendar/import/ImportExportUtils"
import { EntityClient, ReverseRangeBetweenItems } from "../../../../../src/platform-kit/network/EntityClient"
import { ExposedOperationProgressTracker } from "../../../../../src/applications/common/api/main/OperationProgressTracker"
import { GroupType } from "../../../../../src/entities/sys/Utils"
import { sha256Hash } from "@tutao/crypto/sha256"
import { NotAuthorizedError, NotFoundError } from "../../../../../src/platform-kit/rest-client/error"
import { RepeatPeriod } from "../../../../../src/platform-kit/app-env"
import { CalendarAttendeeStatus } from "../../../../../src/entities/tutanota/Utils"
import { CalendarInfo } from "../../../../../src/applications/calendar-app/calendar/model/CalendarModel"
import { DaysToEvents } from "../../../../../src/applications/common/calendar/date/CalendarEventsRepository"

o.spec("CalendarFacadeTest", function () {
	let userAlarmInfoListId: Id
	let user: User
	let userFacade: UserFacade
	let groupManagementFacade: GroupManagementFacade
	let restClientMock: EntityRestClientMock
	let entityRestCache: DefaultEntityRestCache
	let calendarFacade: CalendarFacade
	let serviceExecutor: IServiceExecutor
	let typeModelResolver: TypeModelResolver
	let exposedOperationProgressTracker: ExposedOperationProgressTracker
	let alarmFacadeMock: AlarmFacade

	const PRIVATE_CALENDAR_ID = "privateCalendarId"
	const SUBSCRIPTION_CALENDAR_ID = "subscriptionCalendarId"

	function sortEventsWithAlarmInfos(eventsWithAlarmInfos: Array<EventWithUserAlarmInfos>) {
		const idCompare = (el1, el2) => getLetId(el1).join("").localeCompare(getLetId(el2).join(""))

		eventsWithAlarmInfos.sort((a, b) => idCompare(a.event, b.event))

		for (let { userAlarmInfos } of eventsWithAlarmInfos) {
			userAlarmInfos.sort(idCompare)
		}
		return eventsWithAlarmInfos
	}

	// We have to sort because deepEquals takes list order into account
	function assertSortedEquals(actual, expected) {
		o(sortEventsWithAlarmInfos(actual)).deepEquals(sortEventsWithAlarmInfos(expected))
	}

	function makeCalendarEvent(listId: Id, elementId?: Id): CalendarEvent {
		return createTestEntity(CalendarEventTypeRef, {
			_id: [listId, elementId || restClientMock.getNextId()],
			uid: `${listId}-${elementId}`,
		})
	}

	function makeAlarmInfoTemplate(alarmIdentifier: string, trigger: string = "1D"): AlarmInfoTemplate {
		return {
			alarmIdentifier,
			trigger,
		}
	}

	function makeUserAlarmInfo(event: CalendarEvent): UserAlarmInfo {
		return createTestEntity(UserAlarmInfoTypeRef, {
			_id: [userAlarmInfoListId, restClientMock.getNextId()],
			alarmInfo: makeAlarmInfo(event),
		})
	}

	function makeAlarmInfo(event: CalendarEvent): AlarmInfo {
		return createTestEntity(AlarmInfoTypeRef, {
			calendarRef: createTestEntity(CalendarEventRefTypeRef, {
				elementId: getElementId(event),
				listId: getListId(event),
			}),
		})
	}

	o.beforeEach(async function () {
		restClientMock = new EntityRestClientMock()
		userAlarmInfoListId = restClientMock.getNextId()

		user = createTestEntity(UserTypeRef, {
			alarmInfoList: createTestEntity(UserAlarmInfoListTypeTypeRef, {
				alarms: userAlarmInfoListId,
			}),
			pushIdentifierList: createTestEntity(PushIdentifierListTypeRef, { list: "pushIdentifierList" }),
			userGroup: downcast({
				group: "Id",
				groupInfo: "idTuple",
			}),
			_id: idToElementId("userList"),
			memberships: [
				createTestEntity(GroupMembershipTypeRef, {
					group: PRIVATE_CALENDAR_ID,
					groupType: GroupType.Calendar,
				}),
				createTestEntity(GroupMembershipTypeRef, {
					group: SUBSCRIPTION_CALENDAR_ID,
					groupType: GroupType.Calendar,
				}),
			],
		})
		userFacade = downcast({
			getLoggedInUser: () => user,
			getUserGroupId: () => user.userGroup.group,
			getCurrentUserGroupKey: () => object(),
		})
		groupManagementFacade = downcast({})

		entityRestCache = downcast(restClientMock)
		serviceExecutor = object()
		typeModelResolver = clientInitializedTypeModelResolver()
		exposedOperationProgressTracker = object()
		alarmFacadeMock = object()

		calendarFacade = new CalendarFacade(
			userFacade,
			groupManagementFacade,
			entityRestCache,
			new EntityClient(entityRestCache, typeModelResolver),
			exposedOperationProgressTracker,
			serviceExecutor,
			new EntityClient(entityRestCache, typeModelResolver),
			alarmFacadeMock,
		)
	})

	o.spec("updateEventMap", function () {
		//Arrange

		//Dependencies
		//Load current test events
		let cachingEntityClientMock: EntityClient

		let privateCalendarGroupRoot: CalendarGroupRoot

		//Calendar Events
		let personalCalendarEvent: CalendarEvent
		let workCalendarEvent: CalendarEvent

		// Calendar Event Lists
		const shortListId = "shortListId"
		const longListId = "longListId"

		//Time period one month Dec - Jan
		const month: CalendarTimeRange = {
			//receive date as number (in millisecond) therefore .getTime()
			start: new Date("2026-12-01T00:00:00Z").getTime(),
			end: new Date("2027-01-01T00:00:00Z").getTime(),
		}

		let calendarInfo: CalendarInfo

		//Method takes the list of calendar, not one calendar
		let calendarInfos: Map<Id, CalendarInfo>
		let daysToEvents: DaysToEvents
		const zone = "UTC"

		//Test e-mail address for the user-owner of the account
		const organizer = "organizer@example.com"
		const currentGuest = "currentUser@example.com"
		const otherGuest1 = "guest1@example.com"
		const otherGuest2 = "guest2@example.com"

		//Group info of the currently logged-in user
		let currentUserGroupInfo: GroupInfo

		o.beforeEach(function () {
			//test object that will be created before every test
			cachingEntityClientMock = object()

			// Calendar Event Lists - to check both short- and long events and use "makeCalendarEvent" to not build the function from the beginning
			//long events
			personalCalendarEvent = makeCalendarEvent(longListId)
			personalCalendarEvent.startTime = new Date("2026-12-05T10:00:00Z")
			personalCalendarEvent.endTime = new Date("2026-12-26T10:00:00Z")

			//short events
			workCalendarEvent = makeCalendarEvent(shortListId)
			workCalendarEvent.startTime = new Date("2026-12-08T10:00:00Z")
			workCalendarEvent.endTime = new Date("2026-12-08T11:00:00Z")

			//add real test dependency in the class. Other dependencies are already in the parent class.
			calendarFacade = new CalendarFacade(
				userFacade,
				groupManagementFacade,
				entityRestCache,
				new EntityClient(entityRestCache, typeModelResolver),
				exposedOperationProgressTracker,
				serviceExecutor,
				cachingEntityClientMock,
				alarmFacadeMock,
			)

			//The load for short and long events in calendar
			privateCalendarGroupRoot = createTestEntity(CalendarGroupRootTypeRef, {
				_id: idToElementId(PRIVATE_CALENDAR_ID),
				shortEvents: shortListId,
				longEvents: longListId,
			})

			//downcast - allows use not fully filled in object
			calendarInfo = downcast({
				groupRoot: privateCalendarGroupRoot,
				color: "ff0000",
			})

			//Method takes multiple calendars, not one calendar
			calendarInfos = new Map()
			calendarInfos.set(PRIVATE_CALENDAR_ID, calendarInfo)

			daysToEvents = new Map()

			//The load to create group info with the current users mail address: the main mail address and aliases
			currentUserGroupInfo = createTestEntity(GroupInfoTypeRef, { mailAddress: currentGuest, mailAddressAliases: [] })

			//Mock loading the current users group info
			when(cachingEntityClientMock.load(GroupInfoTypeRef, user.userGroup.groupInfo)).thenResolve(currentUserGroupInfo)
		})

		//---------------------------------------------------------

		o.test("the user of the account declined the invitation and has no active alarms, other participants accepted the invitation", async function () {
			//ARRANGE

			// Invited guests
			const attendees = [
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Current User",
						address: currentGuest,
					}),
					status: CalendarAttendeeStatus.DECLINED,
				}),
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Organizer",
						address: organizer,
					}),
					status: CalendarAttendeeStatus.ACCEPTED,
				}),
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Other Attendee",
						address: otherGuest1,
					}),
					status: CalendarAttendeeStatus.ACCEPTED,
				}),
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Another Attendee",
						address: otherGuest2,
					}),
					status: CalendarAttendeeStatus.ACCEPTED,
				}),
			]

			//Add all participants of the event to the short and long event list
			workCalendarEvent.attendees = attendees
			personalCalendarEvent.attendees = attendees

			//add alarms to the list
			workCalendarEvent.alarmInfos.push([userAlarmInfoListId, "testAlarmId"])
			personalCalendarEvent.alarmInfos.push([userAlarmInfoListId, "testAlarmId2"])

			//This object will return our Mock instead the real result from the store
			// select true as we count that the load was completely done
			//This is a prepared result that should return our test dependency
			const shortEventsResult: ReverseRangeBetweenItems<CalendarEvent> = {
				elements: [workCalendarEvent],
				loadedCompletely: true,
			}

			//userEventMap() receive our test short events without the result from store
			//when() define when our Mock should return prepared data
			//matchers.anything() allow not count concrete meaning our arguments
			//thenResolve return our prepared result through Promise
			when(
				cachingEntityClientMock.loadReverseRangeBetween(CalendarEventTypeRef, shortListId, matchers.anything(), matchers.anything(), RANGE_ITEM_LIMIT),
			).thenResolve(shortEventsResult)
			when(cachingEntityClientMock.loadAll(CalendarEventTypeRef, longListId)).thenResolve([personalCalendarEvent])

			// ACT
			const result: DaysToEvents = await calendarFacade.updateEventMap(month, calendarInfos, daysToEvents, zone)

			// ASSERT
			//day of the event
			const dayKey: number = new Date("2026-12-08T00:00:00Z").getTime()

			//receive the array of the events for the specific date and is the events no set for this day the system will not continue to fulfilled.
			const eventsForDay = assertNotNull(result.get(dayKey))

			//Find a special event on this day and this is found
			const shortEventWrapper = assertNotNull(eventsForDay.find((ev) => isSameId(ev.event._id, workCalendarEvent._id)))
			const longEventWrapper = assertNotNull(eventsForDay.find((ev) => isSameId(ev.event._id, personalCalendarEvent._id)))

			o.check(shortEventWrapper.flags.isDeclined).equals(true)
			o.check(shortEventWrapper.flags.hasAlarms).equals(false)
			o.check(longEventWrapper.flags.isDeclined).equals(true)
			o.check(longEventWrapper.flags.hasAlarms).equals(false)
		})

		//Check that another attendees declined status does not affect the current user
		o.test("keeps alarms when the current user accepted and another attendee declined", async function () {
			//ARRANGE
			// Invited guests
			const attendees = [
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Current User",
						address: currentGuest,
					}),
					status: CalendarAttendeeStatus.ACCEPTED,
				}),
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Organizer",
						address: organizer,
					}),
					status: CalendarAttendeeStatus.ACCEPTED,
				}),
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Other Attendee",
						address: otherGuest1,
					}),
					status: CalendarAttendeeStatus.DECLINED,
				}),
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						name: "Another Attendee",
						address: otherGuest2,
					}),
					status: CalendarAttendeeStatus.ACCEPTED,
				}),
			]

			//Add attendees to both short and long events
			workCalendarEvent.attendees = attendees
			personalCalendarEvent.attendees = attendees

			//Add reminders belonging to the current user
			workCalendarEvent.alarmInfos.push([userAlarmInfoListId, "testAlarmId"])
			personalCalendarEvent.alarmInfos.push([userAlarmInfoListId, "testAlarmId2"])

			//Mock loading short and long calendar events
			const shortEventsResult: ReverseRangeBetweenItems<CalendarEvent> = {
				elements: [workCalendarEvent],
				loadedCompletely: true,
			}

			when(
				cachingEntityClientMock.loadReverseRangeBetween(CalendarEventTypeRef, shortListId, matchers.anything(), matchers.anything(), RANGE_ITEM_LIMIT),
			).thenResolve(shortEventsResult)
			when(cachingEntityClientMock.loadAll(CalendarEventTypeRef, longListId)).thenResolve([personalCalendarEvent])

			// ACT
			//Update the event map with the prepared calendar events
			const result: DaysToEvents = await calendarFacade.updateEventMap(month, calendarInfos, daysToEvents, zone)

			//ASSERT
			//Retrieve short and long events for the selected day
			const dayKey: number = new Date("2026-12-08T00:00:00Z").getTime()

			//receive the array of the events for the specific date and is the events no set for this day the system will not continue to fulfilled.
			const eventsForDay = assertNotNull(result.get(dayKey))

			//Find a special event on this day and this is found
			const shortEventWrapper = assertNotNull(eventsForDay.find((ev) => isSameId(ev.event._id, workCalendarEvent._id)))
			const longEventWrapper = assertNotNull(eventsForDay.find((ev) => isSameId(ev.event._id, personalCalendarEvent._id)))

			o.check(shortEventWrapper.flags.isDeclined).equals(false)
			o.check(shortEventWrapper.flags.hasAlarms).equals(true)
			o.check(longEventWrapper.flags.isDeclined).equals(false)
			o.check(longEventWrapper.flags.hasAlarms).equals(true)
		})
	})

	o.spec("createEventWrappers", function () {
		const currentGuestAddress = "currentGuest@tutanota.de"

		const alarmInfoListId = "alarmInfoListId"

		const currentUser: User = object()
		currentUser.alarmInfoList = {
			alarms: alarmInfoListId,
		} as unknown as UserAlarmInfoListType

		const currentUserGroupInfo: GroupInfo = object()
		currentUserGroupInfo.mailAddress = currentGuestAddress
		currentUserGroupInfo.mailAddressAliases = []

		o.test("hasAlarms is set to true on the event wrapper when the current guest has alarms and status ACCEPTED", function () {
			const event = {
				attendees: [{ address: { address: currentGuestAddress }, status: CalendarAttendeeStatus.ACCEPTED } as unknown as CalendarEventAttendee],
				recurrenceId: null,
				pendingInvitation: false,
				alarmInfos: [[alarmInfoListId, "elementId"]],
			} as Partial<CalendarEvent>

			const result = createEventWrappers([event as unknown as CalendarEvent], "#FFFFFF", currentUser, currentUserGroupInfo)

			o.check(result[0].flags.isDeclined).equals(false)
			o.check(result[0].flags.hasAlarms).equals(true)
			o.check(result[0].flags.isAlteredInstance).equals(false)
			o.check(result[0].flags.isGhost).equals(false)
		})

		o.test("isGhost is set to true on the event wrapper when the event has pendingInvitation == true", function () {
			const event = {
				attendees: [{ address: { address: currentGuestAddress }, status: CalendarAttendeeStatus.NEEDS_ACTION } as unknown as CalendarEventAttendee],
				recurrenceId: null,
				pendingInvitation: true,
				alarmInfos: [],
			} as Partial<CalendarEvent>

			const result = createEventWrappers([event as unknown as CalendarEvent], "#FFFFFF", currentUser, currentUserGroupInfo)

			o.check(result[0].flags.isDeclined).equals(false)
			o.check(result[0].flags.hasAlarms).equals(false)
			o.check(result[0].flags.isAlteredInstance).equals(false)
			o.check(result[0].flags.isGhost).equals(true)
		})

		o.test("isAlteredInstance is set to true on the event wrapper when the event has a recurrence ID", function () {
			const event = {
				attendees: [{ address: { address: currentGuestAddress }, status: CalendarAttendeeStatus.NEEDS_ACTION } as unknown as CalendarEventAttendee],
				recurrenceId: new Date("2026-12-01T00:00:00Z"),
				pendingInvitation: false,
				alarmInfos: [],
			} as Partial<CalendarEvent>

			const result = createEventWrappers([event as unknown as CalendarEvent], "#FFFFFF", currentUser, currentUserGroupInfo)

			o.check(result[0].flags.isDeclined).equals(false)
			o.check(result[0].flags.hasAlarms).equals(false)
			o.check(result[0].flags.isAlteredInstance).equals(true)
			o.check(result[0].flags.isGhost).equals(false)
		})

		o.test("Declined is set to true on the event wrapper when the current guest has status DECLINED", function () {
			const event = {
				attendees: [{ address: { address: currentGuestAddress }, status: CalendarAttendeeStatus.DECLINED } as unknown as CalendarEventAttendee],
				recurrenceId: null,
				pendingInvitation: false,
			} as Partial<CalendarEvent>

			const result = createEventWrappers([event as unknown as CalendarEvent], "#FFFFFF", currentUser, currentUserGroupInfo)

			o.check(result[0].flags.isDeclined).equals(true)
			o.check(result[0].flags.hasAlarms).equals(false)
			o.check(result[0].flags.isAlteredInstance).equals(false)
			o.check(result[0].flags.isGhost).equals(false)
		})

		o.test("hasAlarms is set to false on the event wrapper when the current guest has status DECLINED", function () {
			const event = {
				attendees: [{ address: { address: currentGuestAddress }, status: CalendarAttendeeStatus.DECLINED } as unknown as CalendarEventAttendee],
				recurrenceId: null,
				pendingInvitation: false,
				alarmInfos: [[alarmInfoListId, "elementId"]],
			} as Partial<CalendarEvent>

			const result = createEventWrappers([event as unknown as CalendarEvent], "#FFFFFF", currentUser, currentUserGroupInfo)

			o.check(result[0].flags.isDeclined).equals(true)
			o.check(result[0].flags.hasAlarms).equals(false)
			o.check(result[0].flags.isAlteredInstance).equals(false)
			o.check(result[0].flags.isGhost).equals(false)
		})
	})

	o.spec("setupMultipleCalendarEventsForOneList", function () {
		// Calendar Events
		let personalCalendarEvent: CalendarEvent
		let workCalendarEvent: CalendarEvent

		// Calendar Event Lists
		const shortListId = "shortListId"

		// Dependencies
		let nonCachingEntityClientMock: EntityClient
		let cachingEntityClientMock: EntityClient

		o.beforeEach(async function () {
			personalCalendarEvent = makeCalendarEvent(shortListId)
			workCalendarEvent = makeCalendarEvent(shortListId)

			entityRestCache = object()
			nonCachingEntityClientMock = object()
			cachingEntityClientMock = object()

			calendarFacade = new CalendarFacade(
				userFacade,
				groupManagementFacade,
				entityRestCache,
				nonCachingEntityClientMock,
				exposedOperationProgressTracker,
				serviceExecutor,
				cachingEntityClientMock,
				alarmFacadeMock,
			)
		})

		o.spec("SetupMultipleError", function () {
			o.test("when all events fail, all events are in failedEvents and we collect the error message", async function () {
				const calendarEvents = [personalCalendarEvent, workCalendarEvent]

				when(cachingEntityClientMock.setupMultipleEntities(shortListId, matchers.anything())).thenReject(
					new SetupMultipleError("Mock error message", [new Error("Inner error message")], calendarEvents),
				)

				const result = await calendarFacade.setupMultipleCalendarEventsForOneList(calendarEvents, shortListId)

				o.check(result.successfulEvents.length).equals(0)
				o.check(result.failedEventsResult.failedEvents).deepEquals(calendarEvents)
				o.check(result.failedEventsResult.errors.length).equals(1)
			})

			o.test("when there is a partial failure, we still collect the successful events and we collect the error message", async function () {
				const calendarEvents = [personalCalendarEvent, workCalendarEvent]

				when(cachingEntityClientMock.setupMultipleEntities(shortListId, matchers.anything())).thenReject(
					new SetupMultipleError("Mock error message", [new Error("Inner error message")], [workCalendarEvent]),
				)

				const result = await calendarFacade.setupMultipleCalendarEventsForOneList(calendarEvents, shortListId)

				o.check(result.successfulEvents).deepEquals([personalCalendarEvent])
				o.check(result.failedEventsResult.failedEvents).deepEquals([workCalendarEvent])
				o.check(result.failedEventsResult.errors.length).equals(1)
			})
		})

		o.test("when event save fails with a non-SetupMultipleError, all events are in failedEvents and we collect the error message", async function () {
			const calendarEvents = [personalCalendarEvent, workCalendarEvent]

			const unexpectedErrorMessage = "Another unexpected error"
			when(cachingEntityClientMock.setupMultipleEntities(shortListId, calendarEvents)).thenReject(new Error(unexpectedErrorMessage))

			const result = await calendarFacade.setupMultipleCalendarEventsForOneList(calendarEvents, shortListId)

			o.check(result.successfulEvents.length).equals(0)
			o.check(result.failedEventsResult.failedEvents).deepEquals(calendarEvents)
			o.check(result.failedEventsResult.errors.length).equals(1)
			o.check(first(result.failedEventsResult.errors)?.message).equals(unexpectedErrorMessage)
		})

		o.test("when all events succeed, all events are in successfulEvents and no errors are present", async function () {
			const calendarEvents = [personalCalendarEvent, workCalendarEvent]

			when(cachingEntityClientMock.setupMultipleEntities(shortListId, calendarEvents)).thenResolve(
				calendarEvents.map((event) => elementIdPart(event._id)),
			)

			const result = await calendarFacade.setupMultipleCalendarEventsForOneList(calendarEvents, shortListId)

			o.check(result.successfulEvents).deepEquals(calendarEvents)
			o.check(result.failedEventsResult.failedEvents.length).equals(0)
			o.check(result.failedEventsResult.errors.length).equals(0)
		})
	})

	o.spec("createCalendarEvents", function () {
		// Function input
		let eventAlarmInfoTemplatesTuples: EventAlarmInfoTemplatesTuple[]

		// Calendar Events
		let personalCalendarEvent: CalendarEvent
		let personalAlarmTemplate: AlarmInfoTemplate
		let workCalendarEvent: CalendarEvent
		let workAlarmTemplate: AlarmInfoTemplate
		let vacationsCalendarEvent: CalendarEvent
		let vacationsAlarmTemplate: AlarmInfoTemplate

		// Calendar Event Lists
		const shortListId = "shortListId"
		let shortListEvents: CalendarEvent[] = []
		const longListId = "longListId"
		let longListEvents: CalendarEvent[] = []

		// Dependencies
		let nonCachingEntityClientMock: EntityClient
		let cachingEntityClientMock: EntityClient

		o.beforeEach(async function () {
			personalCalendarEvent = makeCalendarEvent(shortListId)
			personalAlarmTemplate = makeAlarmInfoTemplate("personalAlarm")
			workCalendarEvent = makeCalendarEvent(shortListId)
			workAlarmTemplate = makeAlarmInfoTemplate("workAlarm")
			shortListEvents = [personalCalendarEvent, workCalendarEvent]

			vacationsCalendarEvent = makeCalendarEvent(longListId)
			vacationsAlarmTemplate = makeAlarmInfoTemplate("vacationsAlarm")
			longListEvents = [vacationsCalendarEvent]

			eventAlarmInfoTemplatesTuples = [
				{ event: personalCalendarEvent, alarmInfoTemplates: [personalAlarmTemplate] },
				{ event: workCalendarEvent, alarmInfoTemplates: [workAlarmTemplate] },
				{ event: vacationsCalendarEvent, alarmInfoTemplates: [vacationsAlarmTemplate] },
			]

			entityRestCache = object()
			nonCachingEntityClientMock = object()
			cachingEntityClientMock = object()

			calendarFacade = new CalendarFacade(
				userFacade,
				groupManagementFacade,
				entityRestCache,
				nonCachingEntityClientMock,
				exposedOperationProgressTracker,
				serviceExecutor,
				cachingEntityClientMock,
				alarmFacadeMock,
			)
		})

		o.spec("save calendar events failure", function () {
			o.test("when all events fail, all events are in failedEvents and alarms are not attempted", async function () {
				when(cachingEntityClientMock.setupMultipleEntities(shortListId, matchers.anything())).thenReject(
					new SetupMultipleError("Mock error message", [new Error("Inner error message")], shortListEvents),
				)
				when(cachingEntityClientMock.setupMultipleEntities(longListId, matchers.anything())).thenReject(
					new SetupMultipleError("Mock error message", [new Error("Inner error message")], longListEvents),
				)

				const expectedFailedEvents = eventAlarmInfoTemplatesTuples.map((tuple) => tuple.event)

				const result = await calendarFacade.createCalendarEvents(eventAlarmInfoTemplatesTuples, 0)

				o.check(result.failedEvents).deepEquals(expectedFailedEvents)
				o.check(result.failedEventErrors.length).equals(2) // One error per list
				verify(alarmFacadeMock.createAlarms(matchers.anything(), matchers.anything(), matchers.anything()), { times: 0 })
			})

			o.test("when some events fail, only successful events have alarms saved", async function () {
				const expectedFailedEvents = [workCalendarEvent]
				const shortListSuccessTuples = [{ event: personalCalendarEvent, alarmInfoTemplates: [personalAlarmTemplate] }]
				const longListSuccessTuples = [{ event: vacationsCalendarEvent, alarmInfoTemplates: [vacationsAlarmTemplate] }]

				when(cachingEntityClientMock.setupMultipleEntities(shortListId, matchers.anything())).thenReject(
					new SetupMultipleError("Mock error message", [new Error("Inner error message")], expectedFailedEvents),
				)
				when(cachingEntityClientMock.setupMultipleEntities(longListId, matchers.anything())).thenResolve([elementIdPart(vacationsCalendarEvent._id)])
				when(alarmFacadeMock.createAlarms(matchers.anything(), matchers.anything(), matchers.anything())).thenResolve()

				const result = await calendarFacade.createCalendarEvents(eventAlarmInfoTemplatesTuples, 0)

				o.check(result.failedEvents).deepEquals(expectedFailedEvents)
				o.check(result.failedEventErrors.length).equals(1) // We had one error when saving the shortList
				verify(alarmFacadeMock.createAlarms(user, shortListSuccessTuples, matchers.anything()), { times: 1 })
				verify(alarmFacadeMock.createAlarms(user, longListSuccessTuples, matchers.anything()), { times: 1 })
				verify(alarmFacadeMock.createAlarms(matchers.anything(), matchers.anything(), matchers.anything()), { times: 2 })
			})

			o.test("when one list fails entirely, the other list is still processed", async function () {
				const longListSuccessTuples = [{ event: vacationsCalendarEvent, alarmInfoTemplates: [vacationsAlarmTemplate] }]

				when(cachingEntityClientMock.setupMultipleEntities(shortListId, matchers.anything())).thenReject(
					new SetupMultipleError("Mock error message", [new Error("Inner error message")], shortListEvents),
				)
				when(cachingEntityClientMock.setupMultipleEntities(longListId, matchers.anything())).thenResolve([elementIdPart(vacationsCalendarEvent._id)])
				when(alarmFacadeMock.createAlarms(matchers.anything(), matchers.anything(), matchers.anything())).thenResolve()

				const result = await calendarFacade.createCalendarEvents(eventAlarmInfoTemplatesTuples, 0)

				o.check(result.successfulEvents).deepEquals(longListEvents)
				o.check(result.failedEvents).deepEquals(shortListEvents)
				o.check(result.failedEventErrors.length).equals(1) // We had one error when saving the shortList
				verify(alarmFacadeMock.createAlarms(user, longListSuccessTuples, matchers.anything()), { times: 1 })
			})
		})

		o.spec("create alarms failure", function () {
			o.test("when alarm save fails, the affected events remain in successfulEvents but are also reported in failedAlarms", async function () {
				const expectedSuccessfulEvents = shortListEvents.concat(longListEvents)

				when(alarmFacadeMock.createAlarms(user, matchers.anything(), matchers.anything())).thenReject(new Error("Save alarms mock error"))

				const result = await calendarFacade.createCalendarEvents(eventAlarmInfoTemplatesTuples, 0)

				o.check(result.successfulEvents).deepEquals(expectedSuccessfulEvents)
				o.check(result.failedAlarmErrors.length).equals(2) // One error per list
				o.check(result.failedAlarms).deepEquals(eventAlarmInfoTemplatesTuples)
			})
		})

		o.spec("success scenarios", function () {
			o.test("when input is empty, an empty result is returned", async function () {
				const result = await calendarFacade.createCalendarEvents([], 0)

				o.check(result.successfulEvents.length).equals(0)
				o.check(result.failedEvents.length).equals(0)
				o.check(result.failedEventErrors.length).equals(0)
				o.check(result.failedAlarms.length).equals(0)
				o.check(result.failedAlarmErrors.length).equals(0)

				verify(cachingEntityClientMock.loadAll(PushIdentifierTypeRef, matchers.anything()), { times: 0 })
				verify(cachingEntityClientMock.setupMultipleEntities(matchers.anything(), matchers.anything()), { times: 0 })
				verify(alarmFacadeMock.createAlarms(matchers.anything(), matchers.anything(), matchers.anything()), { times: 0 })
			})

			o.test("when all events and alarms succeed, all events are in successfulEvents and no failures are reported", async function () {
				const expectedSuccessfulEvents = shortListEvents.concat(longListEvents)
				const shortListSuccessTuples = [
					{ event: personalCalendarEvent, alarmInfoTemplates: [personalAlarmTemplate] },
					{ event: workCalendarEvent, alarmInfoTemplates: [workAlarmTemplate] },
				]
				const longListSuccessTuples = [{ event: vacationsCalendarEvent, alarmInfoTemplates: [vacationsAlarmTemplate] }]
				when(alarmFacadeMock.createAlarms(user, shortListSuccessTuples, matchers.anything())).thenResolve()
				when(alarmFacadeMock.createAlarms(user, longListSuccessTuples, matchers.anything())).thenResolve()

				const result = await calendarFacade.createCalendarEvents(eventAlarmInfoTemplatesTuples, 0)

				o.check(result.successfulEvents).deepEquals(expectedSuccessfulEvents)
				o.check(result.failedEvents.length).equals(0)
				o.check(result.failedEventErrors.length).equals(0)
				o.check(result.failedAlarms.length).equals(0)
				o.check(result.failedAlarmErrors.length).equals(0)

				verify(alarmFacadeMock.createAlarms(user, shortListSuccessTuples, matchers.anything()), { times: 1 })
				verify(alarmFacadeMock.createAlarms(user, longListSuccessTuples, matchers.anything()), { times: 1 })
			})
			o.test("when events are successful and have no alarms, alarm service is NOT called, to prevent unnecessary server requests", async function () {
				const expectedSuccessfulEvents = shortListEvents.concat(longListEvents)

				// remove alarms from tuples
				eventAlarmInfoTemplatesTuples = eventAlarmInfoTemplatesTuples.map((tuple) => {
					tuple.alarmInfoTemplates = []
					return tuple
				})

				const result = await calendarFacade.createCalendarEvents(eventAlarmInfoTemplatesTuples, 0)

				o.check(result.successfulEvents).deepEquals(expectedSuccessfulEvents)
				verify(alarmFacadeMock.createAlarms(matchers.anything(), matchers.anything(), matchers.anything()), { times: 0 })
			})

			o.test("when events are successful and only 1 event has an alarm, the alarm service is called, only for the relevant event", async function () {
				const expectedSuccessfulEvents = shortListEvents.concat(longListEvents)
				const shortListSuccessTuples = [{ event: workCalendarEvent, alarmInfoTemplates: [workAlarmTemplate] }]

				eventAlarmInfoTemplatesTuples = [
					{ event: personalCalendarEvent, alarmInfoTemplates: [] },
					{ event: workCalendarEvent, alarmInfoTemplates: [workAlarmTemplate] },
					{ event: vacationsCalendarEvent, alarmInfoTemplates: [] },
				]
				when(alarmFacadeMock.createAlarms(user, shortListSuccessTuples, matchers.anything())).thenResolve()

				const result = await calendarFacade.createCalendarEvents(eventAlarmInfoTemplatesTuples, 0)

				o.check(result.successfulEvents).deepEquals(expectedSuccessfulEvents)
				o.check(result.failedEvents.length).equals(0)
				o.check(result.failedEventErrors.length).equals(0)
				o.check(result.failedAlarms.length).equals(0)
				o.check(result.failedAlarmErrors.length).equals(0)

				verify(alarmFacadeMock.createAlarms(user, shortListSuccessTuples, matchers.anything()), { times: 1 })
				// verify not called additional times with any other inputs (e.g. for long list)
				verify(alarmFacadeMock.createAlarms(matchers.anything(), matchers.anything(), matchers.anything()), { times: 1 })
			})
		})
	})

	o.spec("loadAlarmEvents", function () {
		o("no alarms", async function () {
			o(await calendarFacade.loadAlarmEvents()).deepEquals([])
		})
		o("one alarm", async function () {
			const calendarId = restClientMock.getNextId()
			const event = makeCalendarEvent(calendarId)
			const alarm = makeUserAlarmInfo(event)
			restClientMock.addListInstances(event, alarm)
			const actual = await calendarFacade.loadAlarmEvents()
			const expected = [{ event, userAlarmInfos: [alarm] }]
			assertSortedEquals(actual, expected)
		})
		o("multiple alarms, same event", async function () {
			const calendarId = restClientMock.getNextId()
			const event = makeCalendarEvent(calendarId)
			const alarm1 = makeUserAlarmInfo(event)
			const alarm2 = makeUserAlarmInfo(event)
			restClientMock.addListInstances(event, alarm1, alarm2)
			const actual = await calendarFacade.loadAlarmEvents()
			const expected = [{ event, userAlarmInfos: [alarm1, alarm2] }]
			assertSortedEquals(actual, expected)
		})
		o("multiple alarms, different events", async function () {
			const calendarId = restClientMock.getNextId()
			const event1 = makeCalendarEvent(calendarId)
			const event2 = makeCalendarEvent(calendarId)
			const alarm1 = makeUserAlarmInfo(event1)
			const alarm2 = makeUserAlarmInfo(event2)
			const alarm3 = makeUserAlarmInfo(event2)
			restClientMock.addListInstances(event1, event2, alarm1, alarm2, alarm3)
			const actual = await calendarFacade.loadAlarmEvents()
			const expected = [
				{ event: event1, userAlarmInfos: [alarm1] },
				{ event: event2, userAlarmInfos: [alarm2, alarm3] },
			]
			assertSortedEquals(actual, expected)
		})
		o("multiple alarms, different calendar", async function () {
			const calendarId1 = restClientMock.getNextId()
			const calendarId2 = restClientMock.getNextId()
			const event1 = makeCalendarEvent(calendarId1)
			const event2 = makeCalendarEvent(calendarId2)
			const event3 = makeCalendarEvent(calendarId2)
			const alarm1 = makeUserAlarmInfo(event1)
			const alarm2 = makeUserAlarmInfo(event2)
			const alarm3 = makeUserAlarmInfo(event2)
			const alarm4 = makeUserAlarmInfo(event3)
			restClientMock.addListInstances(event1, event2, event3, alarm1, alarm2, alarm3, alarm4)
			const actual = await calendarFacade.loadAlarmEvents()
			const expected = [
				{ event: event1, userAlarmInfos: [alarm1] },
				{ event: event2, userAlarmInfos: [alarm2, alarm3] },
				{ event: event3, userAlarmInfos: [alarm4] },
			]
			assertSortedEquals(actual, expected)
		})

		// Event ids can clash because they are generated client side
		o("multiple alarms, different calendar, clashing event ids", async function () {
			const calendarId1 = restClientMock.getNextId()
			const calendarId2 = restClientMock.getNextId()
			const clashingEventId = restClientMock.getNextId()

			const event1 = makeCalendarEvent(calendarId1)
			const event2 = makeCalendarEvent(calendarId2)
			const clashEvent1 = makeCalendarEvent(calendarId1, clashingEventId)
			const clashEvent2 = makeCalendarEvent(calendarId2, clashingEventId)

			const alarm1 = makeUserAlarmInfo(event1)
			const alarm2 = makeUserAlarmInfo(event2)
			const alarm3 = makeUserAlarmInfo(event2)
			const alarm4 = makeUserAlarmInfo(clashEvent1)
			const alarm5 = makeUserAlarmInfo(clashEvent2)
			const alarm6 = makeUserAlarmInfo(clashEvent2)

			restClientMock.addListInstances(event1, event2, clashEvent1, clashEvent2, alarm1, alarm2, alarm3, alarm4, alarm5, alarm6)

			const actual = await calendarFacade.loadAlarmEvents()
			const expected = [
				{ event: event1, userAlarmInfos: [alarm1] },
				{ event: event2, userAlarmInfos: [alarm2, alarm3] },
				{ event: clashEvent1, userAlarmInfos: [alarm4] },
				{ event: clashEvent2, userAlarmInfos: [alarm5, alarm6] },
			]
			assertSortedEquals(actual, expected)
		})

		// missing event should not be an error
		o("multiple alarms, not all events found", async function () {
			const calendarId = restClientMock.getNextId()
			const event = makeCalendarEvent(calendarId)
			const missingEvent = makeCalendarEvent(calendarId)
			const alarm = makeUserAlarmInfo(event)
			const missingAlarm = makeUserAlarmInfo(missingEvent)
			restClientMock.addListInstances(event, alarm, missingAlarm)
			const actual = await calendarFacade.loadAlarmEvents()
			const expected = [{ event, userAlarmInfos: [alarm] }]
			assertSortedEquals(actual, expected)
		})
	})

	o.spec("sortByRecurrenceId", function () {
		o("sorts empty array", function () {
			const arr = []
			sortByRecurrenceId(arr)
			o(arr).deepEquals([])
		})

		o("sorts array with len 1", function () {
			const arr = [createTestEntity(CalendarEventTypeRef, { recurrenceId: new Date("2023-07-17T13:00") })] as Array<CalendarEventAlteredInstance>
			const expected = clone(arr)
			sortByRecurrenceId(arr)
			o(arr).deepEquals(expected)
		})

		o("sorts array that's not sorted", function () {
			const arr = [
				createTestEntity(CalendarEventTypeRef, { recurrenceId: new Date("2023-07-17T13:00") }),
				createTestEntity(CalendarEventTypeRef, { recurrenceId: new Date("2023-07-16T13:00") }),
			] as Array<CalendarEventAlteredInstance>
			const expected = clone(arr)
			const smaller = expected[1]
			expected[1] = expected[0]
			expected[0] = smaller
			sortByRecurrenceId(arr)
			o(arr).deepEquals(expected)
		})
	})

	o.spec("getEventsByUid", function () {
		let noncachingEntityClient: EntityClient
		let privateCalendarGroupRoot: CalendarGroupRoot
		let subscriptionGroupRoot: CalendarGroupRoot

		o.beforeEach(() => {
			noncachingEntityClient = object()
			calendarFacade = new CalendarFacade(userFacade, object(), object(), noncachingEntityClient, object(), object(), object(), alarmFacadeMock)

			privateCalendarGroupRoot = createTestEntity(CalendarGroupRootTypeRef, {
				_id: idToElementId(PRIVATE_CALENDAR_ID),
				index: createTestEntity(CalendarEventIndexRefTypeRef),
			})

			subscriptionGroupRoot = createTestEntity(CalendarGroupRootTypeRef, {
				_id: idToElementId(SUBSCRIPTION_CALENDAR_ID),
			})

			when(noncachingEntityClient.load(CalendarGroupRootTypeRef, idToElementId(PRIVATE_CALENDAR_ID))).thenResolve(privateCalendarGroupRoot)
			when(noncachingEntityClient.load(CalendarGroupRootTypeRef, idToElementId(SUBSCRIPTION_CALENDAR_ID))).thenResolve(subscriptionGroupRoot)
			when(noncachingEntityClient.load(UserSettingsGroupRootTypeRef, matchers.anything())).thenResolve(
				createTestEntity(UserSettingsGroupRootTypeRef, {
					groupSettings: [
						createTestEntity(GroupSettingsTypeRef, {
							group: SUBSCRIPTION_CALENDAR_ID,
							sourceUrl: "dummyUrl",
						}),
					],
				}),
			)
		})

		o.spec("Successful lookups", function () {
			let testUidIndex: CalendarEventUidIndex
			let privateCalendarEventSeriesProgenitor: CalendarEventProgenitor
			let privateAlteredInstance: CalendarEventAlteredInstance

			o.beforeEach(function () {
				privateCalendarEventSeriesProgenitor = makeCalendarEvent(privateCalendarGroupRoot.longEvents) as CalendarEventProgenitor
				privateCalendarEventSeriesProgenitor.repeatRule = createTestEntity(CalendarRepeatRuleTypeRef, { frequency: RepeatPeriod.DAILY, interval: "1" })

				privateAlteredInstance = makeCalendarEvent(privateCalendarGroupRoot.longEvents) as CalendarEventAlteredInstance
				privateAlteredInstance.recurrenceId = privateAlteredInstance.startTime
				privateAlteredInstance.uid = privateCalendarEventSeriesProgenitor.uid

				testUidIndex = createTestEntity(CalendarEventUidIndexTypeRef, {
					_ownerGroup: elementIdToId(privateCalendarGroupRoot._id),
					progenitor: privateCalendarEventSeriesProgenitor._id,
					alteredInstances: [privateAlteredInstance._id],
				})

				when(
					noncachingEntityClient.load(CalendarEventUidIndexTypeRef, [
						privateCalendarGroupRoot.index!.list,
						uint8arrayToBase64UrlCustomId(sha256Hash(stringToUtf8Uint8Array(privateCalendarEventSeriesProgenitor.uid!))),
					]),
				).thenResolve(testUidIndex)

				when(noncachingEntityClient.load(CalendarEventTypeRef, privateCalendarEventSeriesProgenitor._id)).thenResolve(
					privateCalendarEventSeriesProgenitor,
				)

				when(
					noncachingEntityClient.loadMultiple(CalendarEventTypeRef, privateCalendarGroupRoot.longEvents, [elementIdPart(privateAlteredInstance._id)]),
				).thenResolve([privateAlteredInstance])
			})

			o.test("should return only the progenitor when event series doesnt have altered instances", async function () {
				const privateEventSeriesUid = assertNotNull(privateCalendarEventSeriesProgenitor.uid)
				testUidIndex.alteredInstances = []

				const result = await calendarFacade.getEventsByUid(privateEventSeriesUid, PRIVATE_CALENDAR_ID, CachingMode.Bypass)

				o.check(result?.progenitor).deepEquals(privateCalendarEventSeriesProgenitor)
				o.check(result?.alteredInstances.length).equals(0)
			})

			o.test("should return only altered instances when event series doesnt have a progenitor", async function () {
				const privateEventSeriesUid = assertNotNull(privateCalendarEventSeriesProgenitor.uid)
				testUidIndex.progenitor = null

				const result = await calendarFacade.getEventsByUid(privateEventSeriesUid, PRIVATE_CALENDAR_ID, CachingMode.Bypass)

				o.check(first(result?.alteredInstances!)).deepEquals(privateAlteredInstance)
				o.check(result?.progenitor).equals(null)
			})

			o.test("should fetch and return all events with the given uid from the provided calendar", async function () {
				// Arrange
				const expectedUidIndexEntry: ResolvedUidIndexEntry = {
					ownerGroup: elementIdToId(privateCalendarGroupRoot._id),
					progenitor: privateCalendarEventSeriesProgenitor as CalendarEventProgenitor,
					alteredInstances: [privateAlteredInstance],
				}

				// Act
				const fetchedUidIndexEntry = await calendarFacade.getEventsByUid(
					privateCalendarEventSeriesProgenitor.uid!,
					PRIVATE_CALENDAR_ID,
					CachingMode.Bypass,
				)

				// Verify
				const groupsCaptor = matchers.captor()
				verify(noncachingEntityClient.load(CalendarGroupRootTypeRef, groupsCaptor.capture()), { times: 1 })

				const groupId: ElementId = groupsCaptor.value
				o.check(groupId).deepEquals(idToElementId(PRIVATE_CALENDAR_ID))

				o.check(fetchedUidIndexEntry).deepEquals(expectedUidIndexEntry)
			})
		})

		o.spec("Expected misses", function () {
			o.test("should return null when given calendar group does not have a uid index entry", async function () {
				privateCalendarGroupRoot.index = null

				const result = await calendarFacade.getEventsByUid("dummyUid", PRIVATE_CALENDAR_ID, CachingMode.Bypass)

				o.check(result).equals(null)
			})

			o.test("returns null if uidIndexEntry is not found for the given uid", async () => {
				when(noncachingEntityClient.load(CalendarEventUidIndexTypeRef, [matchers.anything(), matchers.anything()])).thenReject(
					new NotFoundError("Not found"),
				)
				const nullReturnValue = await calendarFacade.getEventsByUid("nonExistentUid", PRIVATE_CALENDAR_ID, CachingMode.Bypass)
				o.check(nullReturnValue).equals(null)
			})

			o.test("returns null if entity client call throws a NotAuthorizedError (e.g. if invoked while user has invalid credentials)", async () => {
				when(noncachingEntityClient.load(CalendarEventUidIndexTypeRef, [matchers.anything(), matchers.anything()])).thenReject(
					new NotAuthorizedError("Not authorized"),
				)
				const nullReturnValue = await calendarFacade.getEventsByUid("nonexistentUid", PRIVATE_CALENDAR_ID, CachingMode.Bypass)
				o.check(nullReturnValue).equals(null)
			})
		})

		o.spec("Error handling for invalid usage", function () {
			o.test("error is thrown if logged in user does not have access to given calendar group membership", async () => {
				await assertThrows(Error, async () => calendarFacade.getEventsByUid("dummyUid", "unknownCalendarGroupId"))
			})
		})
	})
})
