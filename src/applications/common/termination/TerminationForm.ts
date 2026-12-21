import m, { ChildArray, Children, Component, Vnode } from "mithril"
import { lang } from "../../../ui/utils/LanguageViewModel.js"
import { assertNotNull } from "../../../platform-kit/utils"
import { Autocomplete, LegacyTextField, LegacyTextFieldType } from "../../../ui/base/LegacyTextField.js"
import { DropDownSelector } from "../../../ui/base/DropDownSelector.js"
import { TerminationPeriodOptions } from "../../../platform-kit/app-env"
import { DatePicker } from "../../calendar-app/calendar/gui/pickers/DatePicker.js"
import { liveDataAttrs } from "../../../ui/AriaUtils.js"
import { PrimaryButton } from "../../../ui/base/buttons/VariantButtons.js"
import { Button, ButtonType } from "../../../ui/base/Button.js"
import { LeavingUserSurveyData, showLeavingUserSurveyWizard } from "../subscription/LeavingUserSurveyWizard.js"
import { PasswordField } from "../misc/passwords/PasswordField.js"
import { ClientDetectorSingleton } from "../../../platform-kit/app-env/boot/ClientDetector"

export interface TerminationFormAttrs {
	onSubmit: (surveyData: LeavingUserSurveyData | null) => unknown
	mailAddress: string
	onMailAddressChanged: (mailAddress: string) => unknown
	password: string
	onPasswordChanged: (password: string) => unknown
	date: Date
	onDateChanged: (date: Date) => unknown
	terminationPeriodOption: TerminationPeriodOptions
	onTerminationPeriodOptionChanged: (option: TerminationPeriodOptions) => unknown
	helpText?: string
}

export class TerminationForm implements Component<TerminationFormAttrs> {
	mailAddressTextField!: LegacyTextField
	passwordTextField!: LegacyTextField
	surveyResult: LeavingUserSurveyData | null = null

	onremove(vnode: Vnode<TerminationFormAttrs>) {
		this.passwordTextField.domInput.value = ""
	}

	view(vnode: Vnode<TerminationFormAttrs>): Children {
		const a = vnode.attrs

		return m(
			"form",
			{
				onsubmit: (e: SubmitEvent) => {
					// do not post the form, the form is just here to enable browser auto-fill
					e.preventDefault() // a.onSubmit(a.mailAddress(), a.password())
				},
			},
			[
				m(".h3", lang.get("terminationForm_title")),
				m(".mt-8", lang.get("termination_text")),
				m(
					"",
					{
						oncreate: (vnode) => {
							const childArray = assertNotNull(vnode.children) as ChildArray
							const child = childArray[0] as Vnode<unknown, LegacyTextField>
							this.mailAddressTextField = child.state
						},
					},
					m(LegacyTextField, {
						label: "mailAddress_label",
						value: a.mailAddress,
						autocompleteAs: Autocomplete.email,
						oninput: (value) => {
							this.handleAutofill(a)
							a.onMailAddressChanged(value)
						},
						type: LegacyTextFieldType.Email,
						onDomInputCreated: (dom) => {
							if (!ClientDetectorSingleton.clientDetector.isMobileDevice()) {
								dom.focus() // have email address auto-focus so the user can immediately type their username (unless on mobile)
							}
						},
					}),
				),
				m(PasswordField, {
					value: a.password,
					autocompleteAs: Autocomplete.currentPassword,
					oncreate: (vnode) => {
						this.passwordTextField = { ...vnode.state }
					},
					onDomInputCreated: (domInput) => {
						this.passwordTextField.domInput = domInput
					},
					oninput: (value) => {
						this.handleAutofill(a)
						a.onPasswordChanged(value)
					},
				}),
				m(".list-border-bottom.pb-32", [
					m(".h3.mt-32", lang.get("terminationDateRequest_title")),
					m(".mt-8", lang.get("terminationDateRequest_msg")),
					m(DropDownSelector, {
						label: "emptyString_msg",
						class: "", // by specifying an empty class attribute we remove the padding top for the DropDownSelector
						items: [
							{
								name: lang.get("endOfCurrentSubscriptionPeriod"),
								value: TerminationPeriodOptions.EndOfCurrentPeriod,
							},
							{
								name: lang.get("futureDate"),
								value: TerminationPeriodOptions.FutureDate,
							},
						],
						selectedValue: a.terminationPeriodOption,
						selectionChangedHandler: a.onTerminationPeriodOptionChanged,
						dropdownWidth: 350,
						helpLabel: () => this.renderTerminationDateInfo(a.terminationPeriodOption),
					}),
					a.terminationPeriodOption === TerminationPeriodOptions.FutureDate
						? m(DatePicker, {
								date: a.date,
								onDateSelected: a.onDateChanged,
								startOfTheWeekOffset: 0,
								label: lang.getTranslation("date_label"),
								disabled: false,
							})
						: null,
				]),
				m(".mt-32.text-center", lang.get("surveySecondaryMessageDelete_label")),
				m(
					".mt-16.flex-center",
					m(Button, {
						type: ButtonType.Secondary,
						label: "surveyParticipate_action",
						click: () => {
							showLeavingUserSurveyWizard(true, false).then((result) => (this.surveyResult = result))
						},
					}),
				),
				m(
					".mt-16",
					m(PrimaryButton, {
						label: "termination_action",
						onclick: () => {
							a.onSubmit(this.surveyResult)
						},
					}),
				),
				m(".small.center.statusTextColor.mt-16.mb-16", liveDataAttrs(), [a.helpText]),
			],
		)
	}

	private handleAutofill(a: TerminationFormAttrs) {
		// When iOS does auto-filling (always in WebView as of iOS 12.2 and in older Safari)
		// it only sends one input/change event for all fields so we didn't know if fields
		// were updated. So we kindly ask our fields to update themselves with real DOM values.
		requestAnimationFrame(() => {
			const oldAddress = a.mailAddress
			const newAddress = this.mailAddressTextField.domInput.value
			const oldPassword = a.password
			const newPassword = this.passwordTextField.domInput.value
			// only update values when they are different or we get stuck in an infinite loop
			if (oldAddress !== newAddress) a.onMailAddressChanged(newAddress)
			if (oldPassword !== newPassword) a.onPasswordChanged(newPassword)
		})
	}

	private renderTerminationDateInfo(terminationPeriodOption: TerminationPeriodOptions): Children {
		let infoMessage = lang.get(
			terminationPeriodOption === TerminationPeriodOptions.EndOfCurrentPeriod
				? "terminationOptionEndOfSubscriptionInfo_msg"
				: "terminationOptionFutureDateInfo_msg",
		)
		return m(".small", infoMessage + " " + lang.get("terminationUseAccountUntilTermination_msg"))
	}
}
