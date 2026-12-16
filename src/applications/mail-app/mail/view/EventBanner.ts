import m, { Children, Component, Vnode } from "mithril"
import { LazyLoaded } from "@tutao/utils"
import { ParsedIcalFileContent, ReplyResult } from "../../../calendar-app/calendar/view/CalendarInvites.js"
import { mailLocator } from "../../mailLocator.js"
import { CalendarEventsRepository } from "../../../common/calendar/date/CalendarEventsRepository.js"
import { findAttendeeInAddresses } from "../../../common/api/common/utils/CommonCalendarUtils"
import { showProgressDialog } from "../../../../ui/dialogs/ProgressDialog"
import { Dialog } from "../../../../ui/base/Dialog"
import { locator } from "../../../common/api/main/CommonLocator"
import type { EventBannerImpl, EventBannerImplAttrs } from "../../gui/date/EventBannerImpl"
import { EventBannerSkeleton } from "../../gui/EventBannerSkeleton"
import { Mail } from "@tutao/entities/tutanota"
import { CalendarAttendeeStatus } from "../../../../entities/tutanota/Utils"
import { IcsCalendarEvent } from "../../../calendar-app/calendar/export/CalendarParser"

export type EventBannerAttrs = {
	iCalContents: ParsedIcalFileContent
	mail: Mail
	recipient: string
	eventsRepository: CalendarEventsRepository
	groupColors: Map<Id, string>
	usesAmPmTimeFormat: boolean
}

/**
 * Banner with Calendar Invitation information and reply actions
 *
 * Displayed above a mail that contains a calendar invite.
 * Its main function is to make it possible to inspect the event and the users agenda for the day, to quick respond with
 * your attendance (Accept/Decline/Tentative) while adding the event to your personal calendar
 *
 * @See TimeOverview
 */
export class EventBanner implements Component<EventBannerAttrs> {
	private impl: LazyLoaded<{
		EventBannerImpl: Class<EventBannerImpl>
	}> = new LazyLoaded(() => import("../../gui/date/EventBannerImpl.js").finally(() => m.redraw()))

	oninit() {
		this.impl.load()
	}

	view({ attrs }: Vnode<EventBannerAttrs>): Children {
		const { iCalContents } = attrs
		if (iCalContents == null || iCalContents.events.length === 0) {
			return null
		}

		if (this.impl.isLoaded()) {
			return m(this.impl.getLoaded().EventBannerImpl, {
				...attrs,
				iCalContents,
				sendResponse,
			} satisfies EventBannerImplAttrs)
		} else {
			return m(EventBannerSkeleton)
		}
	}
}

/** show a progress dialog while sending a response to the event's organizer and update the ui. will always send a reply, even if the status did not change. */
export function sendResponse(
	event: IcsCalendarEvent,
	recipient: string,
	status: CalendarAttendeeStatus,
	previousMail: Mail,
	comment?: string,
): Promise<boolean> {
	return showProgressDialog(
		"pleaseWait_msg",
		import("../../../calendar-app/calendar/view/CalendarInvites.js").then(async ({ getLatestEventInPrivateCalendars }) => {
			const latestEvent = await getLatestEventInPrivateCalendars(event)
			const ownAttendee = findAttendeeInAddresses(latestEvent.attendees, [recipient])
			const calendarInviteHandler = await locator.calendarInviteHandler()

			if (ownAttendee == null) {
				Dialog.message("attendeeNotFound_msg")
				return false
			}

			const mailboxDetails = await mailLocator.mailModel.getMailboxDetailsForMail(previousMail)
			if (mailboxDetails == null) return false

			const replyResult = await calendarInviteHandler.replyToEventInvitation(latestEvent, ownAttendee, status, previousMail, mailboxDetails, comment)
			if (replyResult === ReplyResult.ReplySent) {
				// update existing object to display the state in the ui of the EventBanner of the MailViewer immediately
				ownAttendee.status = status
			}
			m.redraw()
			return true
		}),
	)
}
