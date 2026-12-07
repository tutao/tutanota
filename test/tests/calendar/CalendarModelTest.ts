import o from "@tutao/otest"

import { getFirstOrThrow, neverNull, Require } from "../../../src/platform-kit/utils"
import { CalendarModel } from "../../../src/applications/calendar-app/calendar/model/CalendarModel.js"
import { RepeatPeriod } from "../../../src/platform-kit/app-env"
import { DateTime } from "luxon"
import { EventController } from "../../../src/applications/common/api/main/EventController.js"
import { Notifications } from "../../../src/ui/Notifications.js"
import { LoginController } from "../../../src/applications/common/api/main/LoginController.js"
import { ProgressTracker } from "../../../src/applications/common/api/main/ProgressTracker.js"
import { EntityClient } from "../../../src/platform-kit/network/EntityClient.js"
import {
	AlarmInfoTemplate,
	CachingMode,
	CalendarEventAlteredInstance,
	CalendarEventProgenitor,
	CalendarFacade,
	CreateCalendarEventsResult,
	ResolvedUidIndexEntry,
} from "../../../src/applications/common/api/worker/facades/lazy/CalendarFacade.js"
import { FileController } from "../../../src/applications/common/file/FileController.js"
import { createTestEntity } from "../TestUtils.js"
import { MailboxModel } from "../../../src/applications/common/mailFunctionality/MailboxModel.js"
import { ExternalCalendarFacade } from "../../../src/app-kit/native-bridge/common/generatedipc/types"
import { DeviceConfig } from "../../../src/applications/common/misc/DeviceConfig.js"
import { SyncTracker } from "../../../src/applications/common/api/main/SyncTracker.js"
import { lang, LanguageViewModel } from "../../../src/ui/utils/LanguageViewModel.js"
import { NativePushServiceApp } from "../../../src/applications/common/native/NativePushServiceApp.js"
import { AlarmScheduler } from "../../../src/applications/common/calendar/date/AlarmScheduler"
import { IServiceExecutor } from "../../../src/platform-kit/network/ServiceRequest"
import { ContactModel } from "../../../src/applications/common/contactsFunctionality/ContactModel"
import { OperationProgressTracker } from "../../../src/applications/common/api/main/OperationProgressTracker"
import {
	CalendarEvent,
	CalendarEventAttendeeTypeRef,
	CalendarEventTypeRef,
	CalendarGroupRoot,
	CalendarGroupRootTypeRef,
	Contact,
	ContactMailAddressTypeRef,
	ContactTypeRef,
	DefaultAlarmInfo,
	DefaultAlarmInfoTypeRef,
	EncryptedMailAddressTypeRef,
	GroupSettings,
	GroupSettingsTypeRef,
	UserSettingsGroupRoot,
} from "@tutao/entities/tutanota"
import {
	AlarmInfoTypeRef,
	createDateWrapper,
	GroupInfo,
	GroupInfoTypeRef,
	GroupMember,
	GroupMembership,
	GroupMembershipTypeRef,
	GroupMemberTypeRef,
	GroupTypeRef,
	MailAddressAlias,
	RepeatRuleTypeRef,
	User,
	UserAlarmInfoListType,
	UserAlarmInfoListTypeTypeRef,
	UserAlarmInfoTypeRef,
} from "@tutao/entities/sys"
import { clone, elementIdPart, elementIdToId, getListId, idToElementId, listIdPart } from "../../../src/platform-kit/meta"
import { ProgressMonitorInterface } from "../../../src/platform-kit/network/ProgressMonitorInterface"
import { EntityUpdateData } from "../../../src/platform-kit/instance-pipeline/utils/EntityUpdateUtils"
import { GroupType } from "../../../src/entities/sys/Utils"
import { CalendarAttendeeStatus, CalendarMethod } from "../../../src/entities/tutanota/Utils"
import { IcsCalendarEvent, ParsedCalendarData, ParsedEventAlarmTuple } from "../../../src/applications/calendar-app/calendar/export/CalendarParser"
import en from "../../../src/ui/translations/en"
import td, { DoubledObject, matchers, object, verify, when } from "testdouble"
import { CommonLocator } from "../../../src/applications/common/api/main/CommonLocator"
import { generateEventElementId } from "../../../src/applications/common/api/common/utils/CommonCalendarUtils"

o.spec("CalendarModel", function () {
	const { anything } = matchers

	const uid = "uid"
	const UNKNOWN_SENDER = "sender@example.com"
	const ORGANIZER = "organizer@example.com"
	const GUEST = "guest@example.com"
	const CALENDAR_GROUP_ID = "calendar-group-id"
	const STUB_PROGRESS_TRACKER_PROCESS_ID = 42
	const baseStartTime = DateTime.fromObject(
		{
			year: 1993,
			month: 5,
			day: 1,
		},
		{ zone: "UTC" },
	).toJSDate()

	const baseEndTime = DateTime.fromObject(
		{
			year: 1993,
			month: 5,
			day: 2,
		},
		{ zone: "UTC" },
	).toJSDate()

	let locatorMock: CommonLocator
	let calendarGroupRoot: CalendarGroupRoot
	let calendarModel: CalendarModel
	let notificationsMock: Notifications
	let schedulerMock: AlarmScheduler
	let eventControllerMock: EventController
	let serviceExecutorMock: IServiceExecutor
	let loginControllerMock: LoginController
	let progressTrackerMock: ProgressTracker
	let operationProgressTracker: OperationProgressTracker
	let entityClientMock: EntityClient
	let mailboxModelMock: MailboxModel
	let calendarFacadeMock: CalendarFacade
	let fileControllerMock: FileController
	let deviceConfigMock: DeviceConfig
	let nativePushServiceAppMock: NativePushServiceApp
	let syncTrackMock: SyncTracker
	let languageViewModelMock: LanguageViewModel
	let groupMemberMock: GroupMember
	let calendarGroupSettingsMock: GroupSettings

	let baseInvitation: ParsedCalendarData
	let baseExistingProgenitor: CalendarEvent
	let baseCalendarEventUidIndexEntry: ResolvedUidIndexEntry

	let userControllerMock: DoubledObject<{
		user: User
		userGroupInfo: GroupInfo
		getCalendarMemberships: () => Array<GroupMembership>
		userSettingsGroupRoot: UserSettingsGroupRoot
	}>
	let userMock: User

	let calendarGroupMembership: GroupMembership
	let externalCalendarFacadeMock: ExternalCalendarFacade
	let userGroupInfo: GroupInfo
	let contactModelMock: ContactModel
	let userSettingsGroupRootMock: UserSettingsGroupRoot

	o.before(() => {
		// CalendarModel needs LanguageViewModel initialized
		lang.init(en)
	})

	o.beforeEach(function () {
		notificationsMock = object()
		eventControllerMock = object()
		schedulerMock = object()
		serviceExecutorMock = object()
		loginControllerMock = object()
		userControllerMock = object()
		progressTrackerMock = object<ProgressTracker>()
		operationProgressTracker = object()
		entityClientMock = object()
		mailboxModelMock = object()
		calendarFacadeMock = object()
		fileControllerMock = object()
		contactModelMock = object()
		deviceConfigMock = object()
		nativePushServiceAppMock = object()
		syncTrackMock = object()
		languageViewModelMock = object()
		externalCalendarFacadeMock = object()
		userSettingsGroupRootMock = object()

		when(loginControllerMock.getUserController()).thenReturn(userControllerMock)
		const userId = "user-id"
		userMock = object<User>()
		userMock._id = idToElementId(userId)
		userMock.alarmInfoList = createTestEntity(UserAlarmInfoListTypeTypeRef, {
			alarms: "user-alarm-list-id",
		})
		userControllerMock.user = userMock

		userControllerMock.getCalendarMemberships = () => {
			return [calendarGroupMembership]
		}

		calendarGroupSettingsMock = createTestEntity(GroupSettingsTypeRef, { group: CALENDAR_GROUP_ID })

		userControllerMock.userSettingsGroupRoot = userSettingsGroupRootMock
		userSettingsGroupRootMock.groupSettings = [calendarGroupSettingsMock]

		userGroupInfo = object()
		userGroupInfo.mailAddressAliases = new Array<MailAddressAlias>()
		userGroupInfo.mailAddress = ORGANIZER
		userControllerMock.userGroupInfo = userGroupInfo

		const progressMonitorMock = object<ProgressMonitorInterface>()
		when(progressTrackerMock.registerMonitorSync(anything())).thenReturn(STUB_PROGRESS_TRACKER_PROCESS_ID)
		when(progressTrackerMock.getMonitor(anything())).thenReturn(progressMonitorMock)

		calendarGroupMembership = createTestEntity(GroupMembershipTypeRef, {
			group: CALENDAR_GROUP_ID,
			groupType: GroupType.Calendar,
			groupInfo: ["group-info-listId", "calendar-group-info-id"],
		})

		calendarGroupRoot = createTestEntity(CalendarGroupRootTypeRef, {
			_id: idToElementId(calendarGroupMembership.group),
			longEvents: "longEvents",
			shortEvents: "shortEvents",
		})

		const calendarGroupInfo = createTestEntity(GroupInfoTypeRef, {
			_id: calendarGroupMembership.groupInfo,
			group: calendarGroupMembership.group,
			groupType: GroupType.Calendar,
		})

		groupMemberMock = createTestEntity(GroupMemberTypeRef, {
			_id: ["group-member-list-id", "group-member-element-id"],
			group: elementIdToId(calendarGroupRoot._id),
			user: elementIdToId(userMock._id),
			userGroupInfo: calendarGroupInfo._id,
		})

		const calendarGroup = createTestEntity(GroupTypeRef, {
			_id: idToElementId(calendarGroupMembership.group),
			members: "group-member-list-id",
		})

		const organizerMailAddress = createTestEntity(ContactMailAddressTypeRef, { address: ORGANIZER })
		const guestMailAddress = createTestEntity(ContactMailAddressTypeRef, { address: GUEST })

		const organizerContactMock = createTestEntity(ContactTypeRef, { mailAddresses: [organizerMailAddress] })
		const guestContactMock: Contact = createTestEntity(ContactTypeRef, { mailAddresses: [guestMailAddress] })

		when(contactModelMock.searchForContact(ORGANIZER)).thenResolve(organizerContactMock)
		when(contactModelMock.searchForContact(GUEST)).thenResolve(guestContactMock)

		when(entityClientMock.loadAll(GroupMemberTypeRef, getListId(groupMemberMock))).thenResolve([groupMemberMock])
		when(entityClientMock.load(CalendarGroupRootTypeRef, calendarGroupRoot._id)).thenResolve(calendarGroupRoot)
		when(entityClientMock.load(GroupInfoTypeRef, calendarGroupInfo._id)).thenResolve(calendarGroupInfo)

		when(entityClientMock.loadMultiple(CalendarGroupRootTypeRef, null, [calendarGroupRoot._id[1]])).thenResolve([calendarGroupRoot])
		when(entityClientMock.loadMultiple(GroupInfoTypeRef, calendarGroupInfo._id[0], [calendarGroupInfo._id[1]])).thenResolve([calendarGroupInfo])
		when(entityClientMock.loadMultiple(GroupTypeRef, null, [calendarGroup._id[1]])).thenResolve([calendarGroup])

		when(calendarFacadeMock.createCalendarEvent(anything(), anything())).thenResolve({})

		calendarModel = new CalendarModel(
			notificationsMock,
			() => Promise.resolve(schedulerMock),
			eventControllerMock,
			serviceExecutorMock,
			loginControllerMock,
			progressTrackerMock,
			operationProgressTracker,
			entityClientMock,
			mailboxModelMock,
			calendarFacadeMock,
			fileControllerMock,
			contactModelMock,
			"Europe/Berlin",
			externalCalendarFacadeMock,
			deviceConfigMock,
			nativePushServiceAppMock,
			syncTrackMock,
			languageViewModelMock,
		)

		baseExistingProgenitor = createTestEntity(CalendarEventTypeRef, {
			_id: ["listId", "eventId"],
			uid,
			_ownerGroup: elementIdToId(calendarGroupRoot._id),
			summary: "v1",
			organizer: createTestEntity(EncryptedMailAddressTypeRef, {
				address: ORGANIZER,
			}),
			attendees: [
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						address: ORGANIZER,
					}),
					status: CalendarAttendeeStatus.ACCEPTED,
				}),
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						address: GUEST,
					}),
					status: CalendarAttendeeStatus.NEEDS_ACTION,
				}),
			],
			alarmInfos: [],
			startTime: baseStartTime,
			endTime: baseEndTime,
		})

		baseCalendarEventUidIndexEntry = object()
		baseCalendarEventUidIndexEntry.ownerGroup = elementIdToId(calendarGroupRoot._id)
		baseCalendarEventUidIndexEntry.progenitor = baseExistingProgenitor as CalendarEventProgenitor
		baseCalendarEventUidIndexEntry.alteredInstances = []
	})

	const noPatchesAndInstance: Pick<EntityUpdateData, "instance" | "patches"> = {
		instance: null,
		patches: null,
	}

	o.spec("processCalendarData - CalendarMethod.REPLY", function () {
		let baseParsedCalendarData: ParsedCalendarData
		let baseParsedEventReply: ParsedEventAlarmTuple

		o.beforeEach(function () {
			baseParsedEventReply = {
				icsCalendarEvent: createTestEntity(CalendarEventTypeRef, {
					uid,
					summary: baseExistingProgenitor.summary,
					attendees: [
						createTestEntity(CalendarEventAttendeeTypeRef, {
							address: createTestEntity(EncryptedMailAddressTypeRef, {
								address: GUEST,
							}),
							status: CalendarAttendeeStatus.ACCEPTED,
						}),
					],
				}) as Require<"uid", CalendarEvent>,
				alarms: [],
			}

			baseParsedCalendarData = {
				method: CalendarMethod.REPLY,
				contents: [baseParsedEventReply],
				parseEventErrors: [],
			}

			userGroupInfo = object()
			userGroupInfo.mailAddressAliases = new Array<MailAddressAlias>()
			userGroupInfo.mailAddress = ORGANIZER
			userControllerMock.userGroupInfo = userGroupInfo
		})

		o("reply is ignored if sender is not a guest or organizer", async function () {
			when(calendarFacadeMock.getEventsByUid(uid, anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(UNKNOWN_SENDER, baseParsedCalendarData)
			verify(calendarFacadeMock.updateCalendarEvent(anything(), anything(), anything()), { times: 0 })
		})

		o("reply from guest doesnt change any field from organizer's event besides its own status", async function () {
			when(calendarFacadeMock.getEventsByUid(uid, anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)
			baseExistingProgenitor.pendingInvitation = false

			baseParsedEventReply.icsCalendarEvent.summary = "Summary modified by the guest"
			baseParsedEventReply.icsCalendarEvent.attendees!.push(
				createTestEntity(CalendarEventAttendeeTypeRef, {
					address: createTestEntity(EncryptedMailAddressTypeRef, {
						address: ORGANIZER,
					}),
					status: CalendarAttendeeStatus.NEEDS_ACTION,
				}),
			)

			const guest = baseExistingProgenitor.attendees.find((attendee) => attendee.address.address === GUEST)!
			guest.status = baseParsedEventReply.icsCalendarEvent.attendees![0].status

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(GUEST, baseParsedCalendarData)

			const eventCaptor = matchers.captor()
			verify(calendarFacadeMock.updateCalendarEvent(eventCaptor.capture(), anything(), anything()))
			const createdEvent: CalendarEvent = eventCaptor.value
			o(createdEvent).deepEquals(baseExistingProgenitor)
			o(createdEvent.pendingInvitation).deepEquals(false)
		})
	})

	o.spec("processCalendarData - CalendarMethod.REQUEST", function () {
		o.beforeEach(function () {
			userGroupInfo = object()
			userGroupInfo.mailAddressAliases = new Array<MailAddressAlias>()
			userGroupInfo.mailAddress = GUEST
			userControllerMock.userGroupInfo = userGroupInfo

			baseInvitation = {
				method: CalendarMethod.REQUEST,
				contents: [
					{
						icsCalendarEvent: baseExistingProgenitor as CalendarEventProgenitor,
						alarms: [],
					},
				],
				parseEventErrors: [],
			}

			const createCalendarEventsResult: CreateCalendarEventsResult = object()
			createCalendarEventsResult.failedEvents = []
			createCalendarEventsResult.failedAlarms = []

			when(calendarFacadeMock.createCalendarEvent(anything(), anything())).thenResolve(createCalendarEventsResult)
		})

		o.spec("Pending events", function () {
			o("New REQUEST invite saves new event to db and sets pendingInvitation true according to guest status", async function () {
				// Arrange

				// Act
				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, baseInvitation)

				// ASSERT
				// checks that update route was not taken
				verify(calendarFacadeMock.updateCalendarEvent(anything(), anything(), anything()), { times: 0 })

				// capture created event
				const eventCaptor = matchers.captor()
				verify(calendarFacadeMock.createCalendarEvent(eventCaptor.capture(), anything()))

				const capturedEventInput: CalendarEvent = eventCaptor.value
				o.check(capturedEventInput.pendingInvitation).equals(true)
			})

			// Repeat Rules
			o("New REQUEST invite to repeating event sets pendingInvitation true", async function () {
				// Arrange
				baseInvitation.contents[0].icsCalendarEvent.repeatRule = createTestEntity(RepeatRuleTypeRef, {
					frequency: RepeatPeriod.DAILY,
					interval: "1",
				})

				// Act
				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, baseInvitation)

				// ASSERT
				// capture created event
				verify(calendarFacadeMock.updateCalendarEvent(anything(), anything(), anything()), { times: 0 })
				const eventCaptor = matchers.captor()
				verify(calendarFacadeMock.createCalendarEvent(eventCaptor.capture(), anything()))

				const capturedEventInput: CalendarEvent = eventCaptor.value
				o.check(capturedEventInput.pendingInvitation).equals(true)
				o.check(capturedEventInput.repeatRule?.frequency).equals(RepeatPeriod.DAILY)
				o.check(capturedEventInput.repeatRule?.interval).equals("1")
			})

			o("Invite to an altered instance, without being invited to original repeating series, should create new pendingInvitation", async function () {
				// Arrange -- base invitation needs recurrence ID, not repeat rule
				const recurrenceId = new Date()
				baseInvitation.contents[0].icsCalendarEvent.recurrenceId = recurrenceId

				// Act
				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, baseInvitation)

				// ASSERT
				// capture created event
				verify(calendarFacadeMock.updateCalendarEvent(anything(), anything(), anything()), { times: 0 })
				const eventCaptor = matchers.captor()
				verify(calendarFacadeMock.createCalendarEvent(eventCaptor.capture(), anything()))

				const capturedEventInput: CalendarEvent = eventCaptor.value
				o.check(capturedEventInput.pendingInvitation).equals(true)
				o.check(capturedEventInput.recurrenceId).equals(recurrenceId)
			})

			o("Update to a progenitor with guest status as NEEDS_ACTION sets pendingInvitation to true", async function () {
				const eventByUid: ResolvedUidIndexEntry = object()
				baseExistingProgenitor.pendingInvitation = false
				eventByUid.progenitor = baseExistingProgenitor as CalendarEventProgenitor
				eventByUid.alteredInstances = []

				when(calendarFacadeMock.getEventsByUid(anything(), anything(), anything())).thenResolve(eventByUid)

				// Act
				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, baseInvitation)

				const eventCaptor = matchers.captor()
				const oldEventCaptor = matchers.captor()
				verify(calendarFacadeMock.updateCalendarEvent(eventCaptor.capture(), anything(), oldEventCaptor.capture()), { times: 1 })

				const oldEvent: CalendarEvent = oldEventCaptor.value
				o.check(oldEvent).deepEquals(baseExistingProgenitor)

				const updatedEvent: CalendarEvent = eventCaptor.value
				o.check(updatedEvent._id).deepEquals(oldEvent._id)
				o.check(updatedEvent.summary).equals(baseExistingProgenitor.summary)
				o.check(updatedEvent.pendingInvitation).equals(true)
			})

			o(
				"new altered instances with guest status NEEDS_ACTION SHOULD be a pendingInvitation even if progenitor invitation has been accepted, and progenitor pendingInvitation status should not change",
				async function () {
					// Arrange
					baseExistingProgenitor.repeatRule = createTestEntity(RepeatRuleTypeRef, {
						frequency: RepeatPeriod.DAILY,
						interval: "1",
					})
					baseExistingProgenitor.pendingInvitation = false

					when(
						calendarFacadeMock.getEventsByUid(
							neverNull(baseExistingProgenitor.uid),
							neverNull(baseExistingProgenitor._ownerGroup),
							CachingMode.Bypass,
						),
					).thenResolve(baseCalendarEventUidIndexEntry)

					const alteredInstanceInvitation = clone(baseInvitation)
					const guestAttendee = baseInvitation.contents[0].icsCalendarEvent.attendees!.find((attendee) => attendee.address.address === GUEST)!
					guestAttendee.status = CalendarAttendeeStatus.ACCEPTED // Guest has previously accepted the invitation for the whole series

					// recurrenceId must correspond with original start time of scheduled recurrence.  used baseStartTime+1 because the time is one day
					const alteredInstanceRecurrenceId = DateTime.fromJSDate(baseStartTime).plus({ days: 1 }).toJSDate()

					const alteredInstanceStartTime = DateTime.fromJSDate(baseStartTime).plus({ hours: 25 }).toJSDate()
					const alteredInstanceEndTime = DateTime.fromJSDate(baseEndTime).plus({ hours: 25 }).toJSDate()
					const alteredInstanceEvent = alteredInstanceInvitation.contents[0].icsCalendarEvent

					alteredInstanceEvent.summary = "ALTERED INSTANCE" // for identifying during debugging
					alteredInstanceEvent.startTime = alteredInstanceStartTime
					alteredInstanceEvent.endTime = alteredInstanceEndTime
					alteredInstanceEvent.recurrenceId = alteredInstanceRecurrenceId

					alteredInstanceInvitation.contents.push({ icsCalendarEvent: alteredInstanceEvent, alarms: [] })

					// Act
					await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, alteredInstanceInvitation)

					// Assert
					const alteredInstanceCaptor = matchers.captor()
					verify(calendarFacadeMock.createCalendarEvent(alteredInstanceCaptor.capture(), anything()))
					const actualAlteredInstance: CalendarEvent = alteredInstanceCaptor.value
					o.check(actualAlteredInstance.pendingInvitation).equals(true) // true because start time has changed (i.e. does not match recurrenceId) so organizer should send the guest status as NEEDS_ACTION
					o.check(actualAlteredInstance.startTime).equals(alteredInstanceStartTime)
					o.check(actualAlteredInstance.endTime).equals(alteredInstanceEndTime)
					o.check(actualAlteredInstance.recurrenceId).equals(alteredInstanceRecurrenceId)

					const updatedProgenitorCaptor = matchers.captor()
					verify(calendarFacadeMock.updateCalendarEvent(updatedProgenitorCaptor.capture(), anything(), anything()))
					const updatedProgenitor: CalendarEvent = updatedProgenitorCaptor.value
					o.check(updatedProgenitor.pendingInvitation).equals(baseExistingProgenitor.pendingInvitation) // progenitor keeps existing pendingInvitation state
					const excludedDate = getFirstOrThrow(updatedProgenitor.repeatRule!.excludedDates)
					o.check(excludedDate.date.getTime()).equals(alteredInstanceEvent.recurrenceId.getTime())
				},
			)
		})

		o.spec("Previously replied events", function () {
			let sentEvent: IcsCalendarEvent

			o.beforeEach(function () {
				sentEvent = createTestEntity(CalendarEventTypeRef, {
					summary: "v2",
					uid,
					sequence: "2",
					organizer: createTestEntity(EncryptedMailAddressTypeRef, {
						address: ORGANIZER,
					}),
					startTime: baseExistingProgenitor.startTime,
				}) as IcsCalendarEvent
			})

			o("Simple update should NOT create a ghost bubble", async function () {
				const eventByUid: ResolvedUidIndexEntry = object()
				baseExistingProgenitor.pendingInvitation = false
				eventByUid.progenitor = baseExistingProgenitor as CalendarEventProgenitor
				eventByUid.alteredInstances = []
				when(calendarFacadeMock.getEventsByUid(anything(), anything(), anything())).thenResolve(eventByUid)

				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, {
					method: CalendarMethod.REQUEST,
					contents: [
						{
							icsCalendarEvent: sentEvent,
							alarms: [],
						},
					],
					parseEventErrors: [],
				})

				const eventCaptor = matchers.captor()
				const oldEventCaptor = matchers.captor()

				verify(calendarFacadeMock.updateCalendarEvent(eventCaptor.capture(), anything(), oldEventCaptor.capture()))
				const updatedEvent = eventCaptor.value
				const oldEvent = oldEventCaptor.value
				o(updatedEvent.summary).equals(sentEvent.summary)
				o(updatedEvent.sequence).equals(sentEvent.sequence)
				o(updatedEvent.pendingInvitation).equals(false)
				o(oldEvent).deepEquals(baseExistingProgenitor)
			})

			o("Updates should still be applied if the update comes from original sender", async function () {
				const originalSender = "original-sender@tuta.io"
				baseExistingProgenitor.sender = originalSender // Make sure the original event was created with the addres of who sent the invitation
				baseExistingProgenitor.attendees[1].status = CalendarAttendeeStatus.ACCEPTED // User already accepted previous reply
				when(calendarFacadeMock.getEventsByUid(anything(), anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)

				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(originalSender, {
					method: CalendarMethod.REQUEST,
					contents: [
						{
							icsCalendarEvent: sentEvent,
							alarms: [],
						},
					],
					parseEventErrors: [],
				})

				const eventCaptor = matchers.captor()
				const oldEventCaptor = matchers.captor()
				verify(calendarFacadeMock.updateCalendarEvent(eventCaptor.capture(), anything(), oldEventCaptor.capture()))

				const updatedEvent = eventCaptor.value
				const oldEvent = oldEventCaptor.value
				o(updatedEvent.summary).equals(sentEvent.summary)
				o(updatedEvent.sequence).equals(sentEvent.sequence)
				o(updatedEvent.pendingInvitation).equals(false)
				o(oldEvent).deepEquals(baseExistingProgenitor)
			})

			o("Updates should be ignored if the update comes from a different address than the original sender or organizer", async function () {
				const originalSender = "original-sender@tuta.io"
				baseExistingProgenitor.attendees[1].status = CalendarAttendeeStatus.ACCEPTED // User already accepted previous reply
				baseExistingProgenitor.sender = originalSender // Make sure the original event was created with the addres of who sent the invitation
				when(calendarFacadeMock.getEventsByUid(anything(), anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)

				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(UNKNOWN_SENDER, {
					method: CalendarMethod.REQUEST,
					contents: [
						{
							icsCalendarEvent: sentEvent,
							alarms: [],
						},
					],
					parseEventErrors: [],
				})

				td.verify(calendarFacadeMock.getEventsByUid(anything(), anything(), anything()), { times: 1 })
				td.verify(calendarFacadeMock.updateCalendarEvent(anything(), anything(), anything()), { times: 0 })
			})
		})

		o("event entity is re-created when the start time changes", async function () {
			// Arrange
			const mockUserAlarmListInfoType = object<UserAlarmInfoListType>()
			mockUserAlarmListInfoType.alarms = "alarm-id"
			const alarmsListId = neverNull(loginControllerMock.getUserController().user.alarmInfoList).alarms
			const alarmInfo = createTestEntity(AlarmInfoTypeRef, {
				_id: "alarm-id",
			})
			const alarmInfos: IdTuple[] = [[alarmsListId, alarmInfo._id]]
			const userAlarmInfo = createTestEntity(UserAlarmInfoTypeRef, {
				_id: [alarmsListId, alarmInfo._id],
				alarmInfo: alarmInfo,
			})

			when(entityClientMock.loadMultiple(UserAlarmInfoTypeRef, listIdPart(alarmInfos[0]), alarmInfos.map(elementIdPart))).thenResolve([userAlarmInfo])

			baseExistingProgenitor.startTime = DateTime.fromObject(
				{
					year: 2020,
					month: 5,
					day: 10,
				},
				{ zone: "UTC" },
			).toJSDate()
			baseExistingProgenitor.organizer = createTestEntity(EncryptedMailAddressTypeRef, {
				address: ORGANIZER,
			})
			baseExistingProgenitor.alarmInfos = [[alarmsListId, alarmInfo._id]]
			baseExistingProgenitor.pendingInvitation = false

			const icsEvent = clone(baseExistingProgenitor)
			icsEvent.summary = "v2"
			icsEvent.sequence = "2"
			icsEvent.startTime = DateTime.fromObject(
				{
					year: 2020,
					month: 5,
					day: 11,
				},
				{ zone: "UTC" },
			).toJSDate()
			icsEvent.organizer = createTestEntity(EncryptedMailAddressTypeRef, {
				address: ORGANIZER,
			})

			const eventByUid: ResolvedUidIndexEntry = object()
			eventByUid.progenitor = baseExistingProgenitor as CalendarEventProgenitor

			when(calendarFacadeMock.getEventsByUid(anything(), anything(), anything())).thenResolve(eventByUid)

			const expectedNewEvent = clone(baseExistingProgenitor)
			expectedNewEvent.startTime = icsEvent.startTime
			expectedNewEvent.summary = icsEvent.summary
			expectedNewEvent.sequence = icsEvent.sequence

			when(entityClientMock.load<CalendarEvent>(CalendarEventTypeRef, anything())).thenResolve(expectedNewEvent)
			const replaceCalendarEventResult: CreateCalendarEventsResult = object()
			replaceCalendarEventResult.failedEvents = []
			replaceCalendarEventResult.failedAlarms = []
			when(calendarFacadeMock.replaceCalendarEvent(anything(), anything(), anything())).thenResolve(replaceCalendarEventResult)
			// Act
			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, {
				method: CalendarMethod.REQUEST,
				contents: [
					{
						icsCalendarEvent: icsEvent as CalendarEventProgenitor,
						alarms: [],
					},
				],
				parseEventErrors: [],
			})

			const oldEventCaptor = matchers.captor()
			const eventCaptor = matchers.captor()
			const alarmsCaptor = matchers.captor()

			verify(calendarFacadeMock.replaceCalendarEvent(oldEventCaptor.capture(), eventCaptor.capture(), alarmsCaptor.capture()))
			const updatedEvent = eventCaptor.value
			const updatedAlarms = alarmsCaptor.value
			const oldEvent = oldEventCaptor.value

			o(updatedEvent.summary).equals(icsEvent.summary)
			o(updatedEvent.sequence).equals(icsEvent.sequence)
			o(updatedEvent.startTime.toISOString()).equals(icsEvent.startTime.toISOString())
			o(updatedEvent.uid).equals(uid)
			o(updatedAlarms).deepEquals([alarmInfo])
			o(oldEvent).deepEquals(baseExistingProgenitor)
		})
	})

	o.spec("processCalendarData - CalendarMethod.CANCEL", function () {
		let baseParsedCalendarDataCancel: ParsedCalendarData
		let baseParsedEvent: ParsedEventAlarmTuple

		o.beforeEach(function () {
			userGroupInfo = object()
			userGroupInfo.mailAddressAliases = new Array<MailAddressAlias>()
			userGroupInfo.mailAddress = GUEST
			userControllerMock.userGroupInfo = userGroupInfo

			baseParsedEvent = {
				icsCalendarEvent: createTestEntity(CalendarEventTypeRef, {
					uid,
				}) as CalendarEventProgenitor,
				alarms: [],
			}

			baseParsedCalendarDataCancel = {
				method: CalendarMethod.CANCEL,
				contents: [baseParsedEvent],
				parseEventErrors: [],
			}
		})

		o("progenitor is deleted from guest's calendar when cancelled by organizer", async function () {
			when(calendarFacadeMock.getEventsByUid(uid, anything(), CachingMode.Bypass)).thenResolve(baseCalendarEventUidIndexEntry)
			when(calendarFacadeMock.getEventsByUid(uid, anything())).thenResolve(baseCalendarEventUidIndexEntry)

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, baseParsedCalendarDataCancel)

			const deletedEventCaptor = matchers.captor()
			verify(entityClientMock.erase(deletedEventCaptor.capture()), { times: 1 })
			o(deletedEventCaptor.value).deepEquals(baseExistingProgenitor)
		})

		o("altered instance is deleted from guest's calendar when cancelled by organizer and progenitor is not updated", async function () {
			baseParsedEvent.icsCalendarEvent.summary = "Altered Instance"
			baseParsedEvent.icsCalendarEvent.recurrenceId = new Date()
			baseParsedEvent.icsCalendarEvent.repeatRule = null
			baseParsedEvent.icsCalendarEvent.organizer = createTestEntity(EncryptedMailAddressTypeRef, {
				address: ORGANIZER,
			})
			baseCalendarEventUidIndexEntry.alteredInstances.push(baseParsedEvent.icsCalendarEvent as CalendarEventAlteredInstance)
			when(calendarFacadeMock.getEventsByUid(uid, anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, baseParsedCalendarDataCancel)

			const deletedEventCaptor = matchers.captor()
			verify(entityClientMock.erase(deletedEventCaptor.capture()), { times: 1 })
			o(deletedEventCaptor.value).deepEquals(baseParsedEvent.icsCalendarEvent)

			verify(calendarFacadeMock.updateCalendarEvent(anything(), anything(), anything()), { times: 0 })
		})

		o(
			"altered instance is deleted from guest's calendar when cancelled by organizer and updates progenitor by removing its exclusion date",
			async function () {
				baseParsedEvent.icsCalendarEvent.summary = "Altered Instance"
				baseParsedEvent.icsCalendarEvent.recurrenceId = new Date()
				baseParsedEvent.icsCalendarEvent.repeatRule = null
				baseParsedEvent.icsCalendarEvent.organizer = createTestEntity(EncryptedMailAddressTypeRef, {
					address: ORGANIZER,
				})
				baseCalendarEventUidIndexEntry.alteredInstances.push(baseParsedEvent.icsCalendarEvent as CalendarEventAlteredInstance)

				baseExistingProgenitor.repeatRule = createTestEntity(RepeatRuleTypeRef, {
					excludedDates: [createDateWrapper({ date: baseParsedEvent.icsCalendarEvent.recurrenceId })],
				})

				when(calendarFacadeMock.getEventsByUid(uid, anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)

				await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, baseParsedCalendarDataCancel)

				const deletedEventCaptor = matchers.captor()
				verify(entityClientMock.erase(deletedEventCaptor.capture()), { times: 1 })
				o(deletedEventCaptor.value).deepEquals(baseParsedEvent.icsCalendarEvent)

				const progenitorCaptor = matchers.captor()
				verify(calendarFacadeMock.updateCalendarEvent(progenitorCaptor.capture(), anything(), anything()), { times: 1 })
				const capturedProgenitor: CalendarEventProgenitor = progenitorCaptor.value
				o.check(capturedProgenitor.repeatRule?.excludedDates.length).equals(0)
			},
		)

		o("event cannot be cancelled by someone other than organizer", async function () {
			when(calendarFacadeMock.getEventsByUid(uid, anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(UNKNOWN_SENDER, baseParsedCalendarDataCancel)
			verify(entityClientMock.erase(anything()), { times: 0 })

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(GUEST, baseParsedCalendarDataCancel)
			verify(entityClientMock.erase(anything()), { times: 0 })
		})
	})

	o.spec("Untrusted contact - unknown sender (not in contacts)", function () {
		let sentEvent: IcsCalendarEvent

		o.beforeEach(function () {
			userGroupInfo = object()
			userGroupInfo.mailAddressAliases = new Array<MailAddressAlias>()
			userGroupInfo.mailAddress = GUEST
			userControllerMock.userGroupInfo = userGroupInfo

			when(contactModelMock.searchForContact(ORGANIZER)).thenResolve(null)

			sentEvent = {
				summary: "v2",
				uid,
				sequence: "2",
				organizer: createTestEntity(EncryptedMailAddressTypeRef, {
					address: ORGANIZER,
				}),
				startTime: baseExistingProgenitor.startTime,
				endTime: baseExistingProgenitor.endTime,
				attendees: baseExistingProgenitor.attendees,
				description: baseExistingProgenitor.description,
				location: baseExistingProgenitor.location,
				repeatRule: baseExistingProgenitor.repeatRule,
				recurrenceId: baseExistingProgenitor.recurrenceId,
				startTimeZone: baseExistingProgenitor.startTimeZone,
				endTimeZone: baseExistingProgenitor.endTimeZone,
			}
		})

		o("If user has never replied or interacted with this calendarEvent, the CalendarEventUpdates should be ignored", async function () {
			when(calendarFacadeMock.getEventsByUid(anything(), anything(), anything())).thenResolve(null)

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, {
				method: CalendarMethod.REQUEST,
				contents: [
					{
						icsCalendarEvent: sentEvent as CalendarEventProgenitor,
						alarms: [],
					},
				],
				parseEventErrors: [],
			})
			verify(calendarFacadeMock.getEventsByUid(anything(), anything(), anything()), { times: 1 })
			// ASSERT
			// checks that neither update or create route was taken
			verify(calendarFacadeMock.updateCalendarEvent(anything(), anything(), anything()), { times: 0 })
			verify(calendarFacadeMock.createCalendarEvent(anything(), anything()), { times: 0 })
		})

		o("Updates to previously replied/interacted calendarEvents should still be applied if the update comes from the organizer", async function () {
			baseExistingProgenitor.attendees[1].status = CalendarAttendeeStatus.ACCEPTED // User already accepted previous reply
			when(calendarFacadeMock.getEventsByUid(anything(), anything(), anything())).thenResolve(baseCalendarEventUidIndexEntry)
			when(contactModelMock.searchForContact(ORGANIZER)).thenResolve(null)

			await calendarModel.processParsedCalendarDataFromCalendarEventUpdate(ORGANIZER, {
				method: CalendarMethod.REQUEST,
				contents: [
					{
						icsCalendarEvent: sentEvent,
						alarms: [],
					},
				],
				parseEventErrors: [],
			})

			const eventCaptor = matchers.captor()
			const oldEventCaptor = matchers.captor()

			verify(calendarFacadeMock.updateCalendarEvent(eventCaptor.capture(), anything(), oldEventCaptor.capture()))
			const updatedEvent = eventCaptor.value
			const oldEvent = oldEventCaptor.value
			o(updatedEvent.summary).equals(sentEvent.summary)
			o(updatedEvent.sequence).equals(sentEvent.sequence)
			o(updatedEvent.pendingInvitation).equals(false)
			o(oldEvent).deepEquals(baseExistingProgenitor)
		})
	})

	o.spec("Default Alarms tests", function () {
		let defaultAlarmInfo0: DefaultAlarmInfo

		o.beforeEach(function () {
			defaultAlarmInfo0 = createTestEntity(DefaultAlarmInfoTypeRef, { trigger: "-PT30M" })
			calendarGroupSettingsMock.defaultAlarmsList = [defaultAlarmInfo0]

			baseInvitation = {
				method: CalendarMethod.REQUEST,
				contents: [
					{
						icsCalendarEvent: baseExistingProgenitor as CalendarEventProgenitor,
						alarms: [],
					},
				],
				parseEventErrors: [],
			}
		})

		o.test("Default alarms are applied for new event invitations from trusted contacts", async function () {
			// Arrange
			const successfulCreateCalendarEventsResult: CreateCalendarEventsResult = {
				successfulEvents: [baseExistingProgenitor],
				failedEvents: [],
				failedEventErrors: [],
				failedAlarms: [],
				failedAlarmErrors: [],
			}
			when(calendarFacadeMock.createCalendarEvent(anything(), anything())).thenResolve(successfulCreateCalendarEventsResult)

			// Act
			await calendarModel.handleNewCalendarEventInvitationFromIcs(ORGANIZER, baseInvitation, null)

			// Assert
			const createdAlarmsCaptor = matchers.captor()
			verify(calendarFacadeMock.createCalendarEvent(anything(), createdAlarmsCaptor.capture()))

			const capturedAlarms: AlarmInfoTemplate[] = createdAlarmsCaptor.value

			o(capturedAlarms.some((alarmInfoTemplate: AlarmInfoTemplate) => alarmInfoTemplate.trigger === defaultAlarmInfo0.trigger)).equals(true)
		})
		o.test("Default alarms are applied during import operations", async function () {
			// Arrange
			const successfulCreateCalendarEventsResult: CreateCalendarEventsResult = {
				successfulEvents: [baseExistingProgenitor],
				failedEvents: [],
				failedEventErrors: [],
				failedAlarms: [],
				failedAlarmErrors: [],
			}
			when(calendarFacadeMock.createCalendarEvent(anything(), anything())).thenResolve(successfulCreateCalendarEventsResult)

			// Act
			await calendarModel.createCalendarEvents([{ event: baseExistingProgenitor, alarmInfoTemplates: [] }], STUB_PROGRESS_TRACKER_PROCESS_ID)

			// Assert
			const createdEventAlarmTuplesCaptor = matchers.captor()
			verify(calendarFacadeMock.createCalendarEvents(createdEventAlarmTuplesCaptor.capture(), anything()))

			const capturedAlarms: AlarmInfoTemplate[] = createdEventAlarmTuplesCaptor.value[0].alarmInfoTemplates

			o(capturedAlarms.some((alarmInfoTemplate: AlarmInfoTemplate) => alarmInfoTemplate.trigger === defaultAlarmInfo0.trigger)).equals(true)
		})

		o.test("Imported alarms are applied in addition to default alarms", async function () {
			const preexistingAlarmIdentifier = generateEventElementId(Date.now())
			const oneMinTrigger = "-PT1M"

			// Arrange
			const preexistingAlarmInfoTemplate: AlarmInfoTemplate = { alarmIdentifier: preexistingAlarmIdentifier, trigger: oneMinTrigger }

			// Act
			await calendarModel.createCalendarEvents(
				[{ event: baseExistingProgenitor, alarmInfoTemplates: [preexistingAlarmInfoTemplate] }],
				STUB_PROGRESS_TRACKER_PROCESS_ID,
			)

			// Assert
			const createdEventAlarmTuplesCaptor = matchers.captor()
			verify(calendarFacadeMock.createCalendarEvents(createdEventAlarmTuplesCaptor.capture(), anything()))

			const capturedAlarms: AlarmInfoTemplate[] = createdEventAlarmTuplesCaptor.value[0].alarmInfoTemplates

			o(capturedAlarms.length).equals(2)
			o(capturedAlarms.some((alarmInfoTemplate: AlarmInfoTemplate) => alarmInfoTemplate.trigger === defaultAlarmInfo0.trigger)).equals(true)
			o(
				capturedAlarms.some(
					(alarmInfoTemplate: AlarmInfoTemplate) =>
						alarmInfoTemplate.trigger === oneMinTrigger && alarmInfoTemplate.alarmIdentifier === preexistingAlarmIdentifier,
				),
			).equals(true)
		})
	})

	o.spec("loadAlarms", function () {
		o.test("Load only alarms owned by the user", async function () {
			const otherUserAlarmListId = "not-owned-alarm-list"
			const userOwnedAlarms: IdTuple[] = [
				[userMock.alarmInfoList!.alarms, "alarm-1"],
				[userMock.alarmInfoList!.alarms, "alarm-1"],
			]
			const eventAlarmInfosIds: IdTuple[] = [...userOwnedAlarms, [otherUserAlarmListId, "not-owned-alarm-1"], [otherUserAlarmListId, "not-owned-alarm-1"]]

			await calendarModel.loadAlarms(eventAlarmInfosIds, userMock)

			verify(entityClientMock.loadMultiple(UserAlarmInfoTypeRef, userMock.alarmInfoList!.alarms, userOwnedAlarms.map(elementIdPart)), { times: 1 })
		})

		o.test("Result in an empty list when user has no alarms assigned to the event", async function () {
			const otherUserAlarmListId = "not-owned-alarm-list"
			const eventAlarmInfosIds: IdTuple[] = [
				[otherUserAlarmListId, "not-owned-alarm-1"],
				[otherUserAlarmListId, "not-owned-alarm-1"],
			]

			await calendarModel.loadAlarms(eventAlarmInfosIds, userMock)

			verify(entityClientMock.loadMultiple(UserAlarmInfoTypeRef, matchers.anything(), matchers.anything()), { times: 0 })
		})
	})
})
