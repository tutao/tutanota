import m, { Children, Component, Vnode } from "mithril"
import { AllIcons, Icon, IconSize } from "../../../../../ui/base/Icon.js"
import { theme } from "../../../../../ui/theme.js"
import { Icons } from "../../../../../ui/base/icons/Icons.js"
import { getTimeZone } from "../../../../common/calendar/date/CalendarUtils.js"
import { noOp } from "@tutao/utils"
import { lang, TranslationKey } from "../../../../../ui/utils/LanguageViewModel.js"
import { ColoredThickOutlineButton, ColoredThickOutlineButtonAttrs } from "../../../../../ui/base/buttons/ColoredThickOutlineButton.js"
import { pureComponent } from "../../../../../ui/base/PureComponent.js"
import { isoDateToBirthday } from "../../../../common/api/common/utils/BirthdayUtils.js"
import { createDropdown } from "../../../../../ui/base/Dropdown.js"
import { writeMail } from "../../../../mail-app/contacts/view/ContactView.js"
import { getContactTitle } from "../../../../common/contactsFunctionality/ContactUtils"
import { CalendarEvent, Contact } from "@tutao/entities/tutanota"
import { formatEventDuration } from "../DateTimeTextFormatterUtils"
import { ParsingError } from "../../../../common/api/common/error/ParsingError"
import { ClientDetectorSingleton } from "../../../../../platform-kit/app-env/boot/ClientDetector"

export type ContactPreviewViewAttrs = {
	event: CalendarEvent
	contact: Contact
}

export class ContactPreviewView implements Component<ContactPreviewViewAttrs> {
	view(vnode: Vnode<ContactPreviewViewAttrs>): Children {
		const { event, contact } = vnode.attrs
		const eventTitle = getContactTitle(contact)

		let ageRow: Children | null = null
		if (contact.birthdayIso) {
			try {
				const birthYear = isoDateToBirthday(contact.birthdayIso).year
				if (birthYear != null) {
					const age = event.startTime.getUTCFullYear() - birthYear
					if (age > 0) {
						ageRow = this.renderRow(Icons.GiftFilled, lang.get("birthdayEventAge_title", { "{age}": age }))
					}
				}
			} catch (e) {
				if (e instanceof ParsingError) {
					console.warn(`Invalid contact birthday ISO "${contact.birthdayIso}"!`)
					ageRow = null
				} else {
					throw e
				}
			}
		}

		return m(".flex.col.smaller.scroll.visible-scrollbar", [
			this.renderRow(Icons.CalendarFilled, [m("span.h3", eventTitle)]),
			this.renderRow(Icons.ClockOutlines, [formatEventDuration(event, getTimeZone(), false)]),
			ageRow,
			this.renderActions(contact),
		])
	}

	private renderRow(headerIcon: AllIcons, children: Children, isAlignedLeft?: boolean): Children {
		return m(
			".flex.pb-8",
			{
				class: isAlignedLeft ? "items-start" : "items-center",
			},
			[this.renderSectionIndicator(headerIcon, isAlignedLeft ? { marginTop: "2px" } : undefined), m(".selectable.text-break.full-width", children)],
		)
	}

	private renderSectionIndicator(icon: AllIcons, style: Record<string, any> = {}): Children {
		return m(Icon, {
			icon,
			class: "pr-12",
			size: IconSize.PX24,
			style: Object.assign(
				{
					fill: theme.on_surface,
					display: "block",
				},
				style,
			),
		})
	}

	private renderActions(contact: Contact): Children {
		return m(".flex.pb-8", m(ActionButtons, contact))
	}
}

export function simulateMailToClick(mailAddress: string) {
	const anchorElement: HTMLAnchorElement = document.createElement("a")
	anchorElement.href = `mailto:${mailAddress}`
	anchorElement.target = "_blank"
	anchorElement.click()
}

const ActionButtons = pureComponent((contact: Contact) => {
	interface ButtonColors {
		borderColor: string
		color: string
	}

	const makeActionButtonAttrs = (
		onClick: (e: any, dom: any) => unknown,
		text: TranslationKey,
		colors: ButtonColors,
		icon?: Children,
	): ColoredThickOutlineButtonAttrs => ({
		text,
		class: "width-min-content flex items-center",
		click: onClick,
		icon,
		...colors,
	})

	const renderIcon = (icon: AllIcons, fillColor: string) =>
		m(Icon, {
			icon,
			class: "flex-center items-center mr-4",
			style: {
				fill: fillColor,
			},
		})

	const renderSuffix = (text: string) => (text !== "" ? `(${text}) ` : "")

	const showMailDropdown = createDropdown({
		lazyButtons: () =>
			contact.mailAddresses.map((mailAddress, index) => ({
				label: lang.makeTranslation("mailAddress_label", `${renderSuffix(mailAddress.customTypeName)}${mailAddress.address}`),
				click: () => {
					if (ClientDetectorSingleton.clientDetector.isCalendarApp()) {
						simulateMailToClick(mailAddress.address)
						return
					}
					return writeMail({
						name: `${contact.firstName} ${contact.lastName}`.trim(),
						address: mailAddress.address,
						contact: contact,
					})
				},
			})),
	})
	const showPhoneDropdown = createDropdown({
		lazyButtons: () =>
			contact.phoneNumbers.map((contactPhone, index) => ({
				label: lang.makeTranslation("phoneNumber", `${renderSuffix(contactPhone.customTypeName)}${contactPhone.number}`),
				click: () => {
					const element: HTMLAnchorElement = document.createElement("a")
					element.href = `tel:${contactPhone.number}`
					element.target = "_blank"
					element.click()
				},
			})),
	})

	const emailButtonColors = {
		borderColor: theme.primary,
		color: theme.primary,
	}
	const phoneButtonColors = {
		borderColor: theme.on_surface_variant,
		color: theme.on_surface,
	}

	const singleEmailAdress = contact.mailAddresses.length === 1
	const singlePhoneNumber = contact.phoneNumbers.length === 1

	const onSendMailClick = (event: MouseEvent, dom: HTMLElement) => {
		if (singleEmailAdress) {
			if (ClientDetectorSingleton.clientDetector.isCalendarApp()) {
				return
			} else if (!ClientDetectorSingleton.clientDetector.isCalendarApp()) {
				return writeMail({
					name: `${contact.firstName} ${contact.lastName}`.trim(),
					address: contact.mailAddresses[0].address,
					contact: contact,
				})
			}
		}

		showMailDropdown(event, dom)
	}

	return m(".full-width.flex.items-center.flex-end.mt-8.gap-8.mr-8", [
		contact.mailAddresses.length
			? m(
					singleEmailAdress && ClientDetectorSingleton.clientDetector.isCalendarApp()
						? `a[href="mailto:${contact.mailAddresses[0].address}"][target=_blank].no-text-decoration`
						: "",
					m(
						ColoredThickOutlineButton,
						makeActionButtonAttrs(onSendMailClick, "sendMail_label", emailButtonColors, renderIcon(Icons.MailFilled, emailButtonColors.color)),
					),
				)
			: null,
		contact.phoneNumbers.length
			? m(
					singlePhoneNumber ? `a[href="tel:${contact.phoneNumbers[0].number}"][target=_blank].no-text-decoration` : "",
					m(
						ColoredThickOutlineButton,
						makeActionButtonAttrs(
							singlePhoneNumber ? noOp : showPhoneDropdown,
							"callNumber_label",
							phoneButtonColors,
							renderIcon(Icons.PhoneFilled, phoneButtonColors.color),
						),
					),
				)
			: null,
	])
})
