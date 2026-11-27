import { assertNotNull, decodeBase64, decodeQuotedPrintable, isNotNull, isNull } from "../../../platform-kit/utils"
import { birthdayToIsoDate, isValidDate } from "../../common/api/common/utils/BirthdayUtils"
import { ParsingError } from "../../common/api/common/error/ParsingError"
import { EnvProvider } from "../../../platform-kit/app-env"
import {
	Birthday,
	Contact,
	ContactAddress,
	ContactCustomDate,
	ContactMailAddress,
	ContactMessengerHandle,
	ContactPhoneNumber,
	ContactPronouns,
	ContactRelationship,
	ContactSocialId,
	ContactWebsite,
	createBirthday,
	createContact,
	createContactAddress,
	createContactCustomDate,
	createContactMailAddress,
	createContactMessengerHandle,
	createContactPhoneNumber,
	createContactPronouns,
	createContactRelationship,
	createContactSocialId,
	createContactWebsite,
} from "@tutao/entities/tutanota"
import {
	ContactAddressType,
	ContactCustomDateType,
	ContactMessengerHandleType,
	ContactPhoneNumberType,
	ContactRelationshipType,
	ContactSocialType,
	ContactWebsiteType,
} from "../../../entities/tutanota/Utils"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { vCardLineInfo } from "./view/ContactGuiUtils"

EnvProvider.assertMainOrNode()

/**
 * split file content with multiple vCards into a list of vCard strings
 * @param vCardFileData
 */
export function vCardFileToVCards(vCardFileData: string): string[] | null {
	let V4 = "\nVERSION:4.0"
	let V3 = "\nVERSION:3.0"
	let V2 = "\nVERSION:2.1"
	let B = "BEGIN:VCARD\n"
	let E = "END:VCARD"
	vCardFileData = vCardFileData.replace(/begin:vcard/g, "BEGIN:VCARD")
	vCardFileData = vCardFileData.replace(/end:vcard/g, "END:VCARD")
	vCardFileData = vCardFileData.replace(/version:2.1/g, "VERSION:2.1")

	if (
		vCardFileData.indexOf("BEGIN:VCARD") > -1 &&
		vCardFileData.indexOf(E) > -1 &&
		(vCardFileData.indexOf(V4) > -1 || vCardFileData.indexOf(V3) > -1 || vCardFileData.indexOf(V2) > -1)
	) {
		vCardFileData = vCardFileData.replace(/\r/g, "")
		vCardFileData = vCardFileData.replace(/\n /g, "") //folding symbols removed

		vCardFileData = vCardFileData.replace(/\nEND:VCARD\n\n/g, "")
		vCardFileData = vCardFileData.replace(/\nEND:VCARD\n/g, "")
		vCardFileData = vCardFileData.replace(/\nEND:VCARD/g, "")
		vCardFileData = vCardFileData.substring(vCardFileData.indexOf(B) + B.length)
		return vCardFileData.split(B)
	} else {
		return null
	}
}

export function vCardEscapingSplit(details: string): string[] {
	details = details.replace(/\\\\/g, "--bslashbslash++")
	details = details.replace(/\\;/g, "--semiColonsemiColon++")
	details = details.replace(/\\:/g, "--dPunktdPunkt++")
	let array = details.split(";")
	array = array.map((elem) => {
		return elem.trim()
	})
	return array
}

export function vCardReescapingArray(details: string[]): string[] {
	return details.map((a) => {
		a = a.replace(/--bslashbslash\+\+/g, "\\")
		a = a.replace(/--semiColonsemiColon\+\+/g, ";")
		a = a.replace(/--dPunktdPunkt\+\+/g, ":")
		a = a.replace(/\\n/g, "\n")
		a = a.replace(/\\,/g, ",")
		return a
	})
}

export function vCardEscapingSplitAdr(addressDetails: string): string[] {
	addressDetails = addressDetails.replace(/\\\\/g, "--bslashbslash++")
	addressDetails = addressDetails.replace(/\\;/g, "--semiColonsemiColon++")
	let array = addressDetails.split(";")
	return array.map((elem) => {
		if (elem.trim().length > 0) {
			return elem.trim().concat("\n")
		} else {
			// needed for only Space elements in Address
			return ""
		}
	})
}

function _decodeTag(encoding: string, charset: string, text: string): string {
	let decoder = (cs: string, l: string) => l

	switch (encoding.toLowerCase()) {
		case "quoted-printable":
			decoder = decodeQuotedPrintable
			break

		case "base64":
			decoder = decodeBase64
	}

	return text
		.split(";")
		.map((line) => decoder(charset, line))
		.join(";")
}

function parseImType(imRawType: string): { imType: ContactMessengerHandleType; customTypeName: string } {
	let imType: ContactMessengerHandleType
	let customTypeName = ""

	switch (imRawType.toLowerCase()) {
		case "telegram":
			imType = ContactMessengerHandleType.TELEGRAM
			break
		case "whatsapp":
			imType = ContactMessengerHandleType.WHATSAPP
			break
		case "signal":
			imType = ContactMessengerHandleType.SIGNAL
			break
		case "discord":
			imType = ContactMessengerHandleType.DISCORD
			break
		case "matrix":
			imType = ContactMessengerHandleType.MATRIX
			break
		default:
			if (imRawType.trim() !== "") {
				imType = ContactMessengerHandleType.CUSTOM
				customTypeName = imRawType.trim()
			} else {
				imType = ContactMessengerHandleType.OTHER
			}
	}
	return { imType, customTypeName }
}

// Returns date as isoString
function parseDate(parseString: string): string | null {
	let indexOfT = parseString.indexOf("T")
	// originally just used for birthday, but Birthday is just year, month, day so using for other dates works
	let dateDetails: Birthday | null = null

	if (parseString.match(/--\d{4}/g)) {
		dateDetails = createBirthday({
			month: parseString.substring(2, 4),
			day: parseString.substring(4, 6),
			year: null,
		})
	} else if (parseString.match(/\d{4}-\d{2}-\d{2}/g)) {
		let bDay = parseString.substring(0, indexOfT !== -1 ? indexOfT : parseString.length).split("-")
		dateDetails = createBirthday({
			year: bDay[0].trim(),
			month: bDay[1].trim(),
			day: bDay[2].trim(),
		})
	} else if (parseString.match(/\d{8}/g)) {
		dateDetails = createBirthday({
			year: parseString.substring(0, 4),
			month: parseString.substring(4, 6),
			day: parseString.substring(6, 8),
		})
	} else if (parseString.match(/--\d{2}-\d{2}/g)) {
		dateDetails = createBirthday({
			month: parseString.substring(2, 4),
			day: parseString.substring(5, 7),
			year: null,
		})
	} else {
		// We do not cover this format
		return null
	}

	if (dateDetails && dateDetails.year === "1111") {
		// we use 1111 as marker if no year has been defined as vcard 3.0 does not support dates without year
		dateDetails.year = null
	}

	try {
		return dateDetails && isValidDate(dateDetails) ? birthdayToIsoDate(dateDetails) : null
	} catch (e) {
		if (e instanceof ParsingError) {
			return null
		} else {
			throw e
		}
	}
}

// All text in the Property and Parameters fields will be uppercase
// returns null if there was an issue parsing line
function parseLineToVCardLineInfo(line: string): vCardLineInfo | null {
	// everything before the ":" is information about line, everything after is the value. See comment on vCardLineInfo for more info
	const valueIndexBreak = line.indexOf(":")
	let tagInfo = line.substring(0, valueIndexBreak).toUpperCase().split(";")

	let property = tagInfo.shift() //The first item is always the name
	let tagValue = line.substring(valueIndexBreak + 1)

	let parameters = new Map<string, string>()
	for (const info of tagInfo) {
		const infoBreak = info.split("=")
		if (infoBreak.length === 2) {
			parameters.set(infoBreak[0], infoBreak[1])
		} else if (infoBreak.length === 1) {
			// A valid vCard should have TYPE=WORK, but some only include the type value. Work and Home are most common
			if (infoBreak[0].includes("WORK")) {
				parameters.set("TYPE", "WORK")
			} else if (infoBreak[0].includes("HOME")) {
				parameters.set("TYPE", "HOME")
			}
		}
	}

	if (isNull(property)) {
		return null
	}

	const encoding: string = parameters.get("ENCODING") ?? ""
	const charset: string = parameters.get("CHARSET") ?? "utf-8"
	tagValue = _decodeTag(encoding, charset, tagValue)

	return {
		property,
		value: tagValue,
		parameters,
	}
}

/**
 * @returns The list of created Contact instances (but not yet saved) or null if vCardFileData is not a valid vCard string.
 */
export function vCardListToContacts(vCardList: string[], ownerGroupId: Id): Contact[] {
	let contacts: Contact[] = []

	for (let i = 0; i < vCardList.length; i++) {
		let newContact = createContact({
			mailAddresses: [],
			title: null,
			socialIds: [],
			role: "",
			presharedPassword: null,
			photo: null,
			phoneNumbers: [],
			oldBirthdayDate: null,
			nickname: null,
			lastName: "",
			firstName: "",
			company: "",
			comment: "",
			birthdayIso: null,
			addresses: [],
			oldBirthdayAggregate: null,
			department: null,
			middleName: null,
			nameSuffix: null,
			phoneticFirst: null,
			phoneticLast: null,
			phoneticMiddle: null,
			customDate: [],
			messengerHandles: [],
			pronouns: [],
			relationships: [],
			websites: [],
		})

		// unimportableFields: if the line cannot be parsed put it here and at the end it will be added to the comment field
		// This way that data is at least not lost, and the user can decide what to do
		let unimportableFields: string = ""
		// Some fields may have information collected on multiple lines. They are collected here and added at the end
		let items: Map<string, vCardLineInfo> = new Map<string, vCardLineInfo>()

		let vCardLines = vCardList[i].split("\n")

		for (let j = 0; j < vCardLines.length; j++) {
			let vCardLine = parseLineToVCardLineInfo(vCardLines[j])

			if (isNull(vCardLine)) {
				// Something went wrong with parsing the line, record it and move on
				unimportableFields += vCardLines[j] + "\n"
				continue
			}

			// set when an item value is encountered, if itemVal is set collect all information for that itemVal and add at the end
			let itemVal: string | null = null

			if (vCardLine.property.startsWith("ITEM")) {
				// If there is item the format is item[NUM].[property] see vCardLineInfo customLabel comment for more info

				let itemInfo = vCardLine.property.split(".")
				itemVal = itemInfo[0]
				vCardLine.property = itemInfo[1]
				if (vCardLine.property.includes("LABEL")) {
					if (items.has(itemVal)) {
						let item = assertNotNull(items.get(itemVal))
						// The way this line would have been parse, vCardLine value is the custom label
						// If a custom label is set, it overrides whatever other type may be set to CUSTOM
						item.customLabel = vCardReescapingArray(vCardEscapingSplit(vCardLine.value)).join("")
					} else {
						// Not exactly sure what happened, but do not want data loss so add it in comment section
						unimportableFields += vCardLines[j] + "\n"
					}
					continue
				}
			}

			switch (vCardLine.property) {
				case "N": {
					let nameDetails = vCardReescapingArray(vCardEscapingSplit(vCardLine.value))

					for (let i = nameDetails.length; nameDetails.length < 4; i++) {
						nameDetails.push("")
					}

					newContact.lastName = nameDetails[0]
					newContact.firstName = nameDetails[1]
					newContact.middleName = nameDetails[2]
					newContact.title = nameDetails[3]
					newContact.nameSuffix = nameDetails[4]
					break
				}

				case "FN":
					//Thunderbird can export FULLNAME tag if that is given with the email address automatic contact creation. If there is no first name or second name the namestring will be saved as full name.
					if (
						newContact.firstName === "" &&
						newContact.lastName === "" &&
						(isNull(newContact.title) || newContact.title === "") &&
						(isNull(newContact.middleName) || newContact.middleName === "") &&
						(isNull(newContact.nameSuffix) || newContact.nameSuffix === "")
					) {
						let fullName = vCardReescapingArray(vCardEscapingSplit(vCardLine.value))
						newContact.firstName = fullName.join(" ").replace(/"/g, "") //Thunderbird saves the Fullname in "quoteations marks" they are deleted here
					}

					break

				case "BDAY": {
					const bday = parseDate(vCardLine.value)
					if (isNull(bday)) {
						// was unable to parse for some reason, put it in the comment so the user can see it
						unimportableFields += vCardLines[j]
					} else {
						newContact.birthdayIso = bday
					}
					break
				}

				case "ORG": {
					let orgDetails = vCardReescapingArray(vCardEscapingSplit(vCardLine.value))
					for (let i = orgDetails.length; orgDetails.length < 2; i++) {
						orgDetails.push("")
					}

					newContact.department = orgDetails.pop() ?? ""
					newContact.company = orgDetails.join(" ")
					break
				}

				case "NOTE": {
					let note = vCardReescapingArray(vCardEscapingSplit(vCardLine.value))
					if (newContact.comment !== "") {
						newContact.comment += "\n"
					}
					newContact.comment += note.join(" ")
					break
				}
				case "ADR":
				case "EMAIL":
				case "TEL":
				case "URL":
				case "RELATED":
				case "X-ABDATE":
				case "X-SOCIAL-MEDIA":
				case "X-MESSENGER-HANDLE":
				case "IMPP": {
					if (isNull(itemVal)) {
						addVCardInfo(vCardLine, newContact)
					} else {
						// We may get more item information later
						items.set(itemVal, vCardLine)
					}

					break
				}
				case "NICKNAME": {
					let nick = vCardReescapingArray(vCardEscapingSplit(vCardLine.value))
					newContact.nickname = nick.join(" ")
					break
				}

				case "PHOTO":
					// if (indexAfterTag < tagValue.indexOf(":")) {
					// 	indexAfterTag = tagValue.indexOf(":")
					// }
					// /*Here will be the photo import*/
					break

				case "ROLE":
				case "TITLE": {
					let vcardRole = vCardReescapingArray(vCardEscapingSplit(vCardLine.value))
					newContact.role += (" " + vcardRole.join(" ")).trim()
					break
				}
				case "PRONOUNS": {
					const lang = vCardLine.parameters.get("LANGUAGE")
					addPronouns(vCardLine.value, newContact.pronouns, lang)
					break
				}
				case "ANNIVERSARY": {
					const anniDate = parseDate(vCardLine.value)
					if (isNull(anniDate)) {
						// was unable to parse for some reason, put it in the comment so the user can see it
						unimportableFields += vCardLines[j]
					} else {
						newContact.customDate.push(createContactCustomDate({ dateIso: anniDate, type: ContactCustomDateType.ANNIVERSARY, customTypeName: "" }))
					}
					break
				}
				case "X-PHONETIC-FIRST-NAME":
				case "X-YOMI-FNAME": {
					// tuta, gmail: "X-PHONETIC-FIRST-NAME", outlook: "X-YOMI-FNAME"
					newContact.phoneticFirst = vCardReescapingArray(vCardEscapingSplit(vCardLine.value)).join("")
					break
				}
				case "X-PHONETIC-MIDDLE-NAME": {
					// tuta, gmail: "X-PHONETIC-MIDDLE-NAME"
					newContact.phoneticMiddle = vCardReescapingArray(vCardEscapingSplit(vCardLine.value)).join("")
					break
				}
				case "X-PHONETIC-LAST-NAME":
				case "X-YOMI-LNAME": {
					// tuta, gmail: "X-PHONETIC-LAST-NAME", outlook: "X-YOMI-LNAME"
					newContact.phoneticLast = vCardReescapingArray(vCardEscapingSplit(vCardLine.value)).join("")
					break
				}
				case "VERSION":
				case "UID":
					// We do not care about these lines and they do not need to be reported to the user
					break
				default:
					unimportableFields += vCardLines[j] + "\n"
					break
			}
		}

		for (let item of items.values()) {
			addVCardInfo(item, newContact)
		}

		if (unimportableFields !== "") {
			newContact.comment += "\n\n" + lang.getTranslationText("couldNotImportContactField_msg") + "\n"
			newContact.comment += unimportableFields
		}

		contacts[i] = newContact
		contacts[i]._id = ["dummyContactListId", "dummyContactElementId" + i]
		contacts[i]._ownerGroup = ownerGroupId
	}

	function addVCardInfo(vCardLine: vCardLineInfo, contact: Contact) {
		switch (vCardLine.property) {
			case "ADR":
				_addAddress(vCardLine, contact.addresses)
				break
			case "EMAIL":
				_addMailAddress(vCardLine, contact.mailAddresses)
				break
			case "TEL":
				_addPhoneNumber(vCardLine, contact.phoneNumbers)
				break
			case "URL":
				addWebsite(vCardLine, contact.websites)
				break
			case "RELATED":
				addRelationship(vCardLine, contact.relationships)
				break
			case "X-ABDATE":
				addCustomDate(vCardLine, contact.customDate)
				break
			case "X-SOCIAL-MEDIA":
				addSocialMedia(vCardLine, contact.socialIds)
				break
			case "X-MESSENGER-HANDLE":
			case "IMPP":
				addMessengerHandle(vCardLine, contact.messengerHandles)
				break
		}
	}

	function _addAddress(vCardAddressInfo: vCardLineInfo, addresses: Array<ContactAddress>) {
		let addressType = ContactAddressType.OTHER

		if (isNotNull(vCardAddressInfo.customLabel)) {
			addressType = ContactAddressType.CUSTOM
		} else if (vCardAddressInfo.parameters.get("TYPE") === "HOME") {
			addressType = ContactAddressType.PRIVATE
		} else if (vCardAddressInfo.parameters.get("TYPE") === "WORK") {
			addressType = ContactAddressType.WORK
		}

		let addressDetails = vCardReescapingArray(vCardEscapingSplitAdr(vCardAddressInfo.value))
		let address = createContactAddress({
			type: addressType,
			address: addressDetails.join("").trim(),
			customTypeName: vCardAddressInfo.customLabel ?? "",
		})
		addresses.push(address)
	}

	function _addPhoneNumber(vCardPhoneNumberInfo: vCardLineInfo, phoneNumbers: Array<ContactPhoneNumber>) {
		vCardPhoneNumberInfo.value = vCardPhoneNumberInfo.value.replace(/[\u2000-\u206F]/g, "")
		let phoneType = ContactPhoneNumberType.OTHER

		if (isNotNull(vCardPhoneNumberInfo.customLabel)) {
			phoneType = ContactPhoneNumberType.CUSTOM
		} else if (vCardPhoneNumberInfo.parameters.get("TYPE") === "HOME") {
			phoneType = ContactPhoneNumberType.PRIVATE
		} else if (vCardPhoneNumberInfo.parameters.get("TYPE") === "WORK") {
			phoneType = ContactPhoneNumberType.WORK
		} else if (vCardPhoneNumberInfo.parameters.get("TYPE") === "FAX") {
			phoneType = ContactPhoneNumberType.FAX
		} else if (vCardPhoneNumberInfo.parameters.get("TYPE") === "CELL") {
			phoneType = ContactPhoneNumberType.MOBILE
		}

		let phoneNumber = createContactPhoneNumber({
			type: phoneType,
			number: vCardPhoneNumberInfo.value,
			customTypeName: vCardPhoneNumberInfo.customLabel ?? "",
		})
		phoneNumbers.push(phoneNumber)
	}

	function _addMailAddress(vCardMailAddressInfo: vCardLineInfo, mailAddresses: Array<ContactMailAddress>) {
		let emailType = ContactAddressType.OTHER

		if (isNotNull(vCardMailAddressInfo.customLabel)) {
			emailType = ContactAddressType.CUSTOM
		} else if (vCardMailAddressInfo.parameters.get("TYPE") === "HOME") {
			emailType = ContactAddressType.PRIVATE
		} else if (vCardMailAddressInfo.parameters.get("TYPE") === "WORK") {
			emailType = ContactAddressType.WORK
		}

		let email = createContactMailAddress({
			type: emailType,
			address: vCardMailAddressInfo.value,
			customTypeName: vCardMailAddressInfo.customLabel ?? "",
		})
		mailAddresses.push(email)
	}

	function addRelationship(relationshipInfo: vCardLineInfo, relationships: Array<ContactRelationship>) {
		let type = ContactRelationshipType.OTHER

		if (isNotNull(relationshipInfo.customLabel)) {
			type = ContactRelationshipType.CUSTOM
		} else if (relationshipInfo.parameters.get("TYPE") === "FRIEND") {
			type = ContactRelationshipType.FRIEND
		} else if (relationshipInfo.parameters.get("TYPE") === "CHILD") {
			type = ContactRelationshipType.CHILD
		} else if (relationshipInfo.parameters.get("TYPE") === "PARENT") {
			type = ContactRelationshipType.PARENT
		} else if (relationshipInfo.parameters.get("TYPE") === "SPOUSE") {
			type = ContactRelationshipType.SPOUSE
		}

		const relationship = createContactRelationship({
			type: type,
			person: vCardReescapingArray(vCardEscapingSplit(relationshipInfo.value)).join(""),
			customTypeName: relationshipInfo.customLabel ?? "",
		})

		relationships.push(relationship)
	}

	function addPronouns(pronouns: string, pronounsArray: Array<ContactPronouns>, lang: string | undefined) {
		const pronounsToAdd = createContactPronouns({
			language: lang ?? "",
			pronouns,
		})
		pronounsArray.push(pronounsToAdd)
	}

	function addMessengerHandle(vCardLine: vCardLineInfo, messengerHandleArray: Array<ContactMessengerHandle>) {
		let imType = ContactMessengerHandleType.OTHER

		if (isNotNull(vCardLine.customLabel)) {
			imType = ContactMessengerHandleType.CUSTOM
		} else {
			const parsedImType = parseImType(vCardLine.parameters.get("TYPE") ?? "")
			imType = parsedImType.imType
			vCardLine.customLabel = parsedImType.customTypeName
		}
		// Remove the im:/xmpp: added by the vcard standard
		const handle = vCardLine.value.indexOf(":") > -1 ? vCardLine.value.substring(vCardLine.value.indexOf(":") + 1) : vCardLine.value

		const newHandle = createContactMessengerHandle({
			handle,
			type: imType,
			customTypeName: vCardLine.customLabel,
		})
		messengerHandleArray.push(newHandle)
	}

	function addWebsite(websiteInfo: vCardLineInfo, websites: Array<ContactWebsite>) {
		let urlType = ContactWebsiteType.OTHER

		if (isNotNull(websiteInfo.customLabel)) {
			urlType = ContactWebsiteType.CUSTOM
		} else if (websiteInfo.parameters.get("TYPE") === "HOME") {
			urlType = ContactWebsiteType.PRIVATE
		} else if (websiteInfo.parameters.get("TYPE") === "WORK") {
			urlType = ContactWebsiteType.WORK
		}

		let website = createContactWebsite({
			type: urlType,
			url: vCardReescapingArray(vCardEscapingSplit(websiteInfo.value)).join(""),
			customTypeName: websiteInfo.customLabel ?? "",
		})
		websites.push(website)
	}

	function addCustomDate(dateInfo: vCardLineInfo, customDates: Array<ContactCustomDate>): boolean {
		const anniDate = parseDate(dateInfo.value)

		if (isNull(anniDate)) {
			return false
		} else {
			let dateType = ContactCustomDateType.OTHER

			if (isNotNull(dateInfo.customLabel)) {
				dateType = ContactCustomDateType.CUSTOM
			}

			customDates.push(createContactCustomDate({ dateIso: anniDate, type: dateType, customTypeName: dateInfo.customLabel ?? "" }))
			return true
		}
	}

	function addSocialMedia(socialMediaInfo: vCardLineInfo, socialMedias: Array<ContactSocialId>) {
		let type = ContactSocialType.OTHER

		if (isNotNull(socialMediaInfo.customLabel)) {
			type = ContactSocialType.CUSTOM
		}

		socialMedias.push(
			createContactSocialId({
				type,
				socialId: vCardReescapingArray(vCardEscapingSplit(socialMediaInfo.value)).join(""),
				customTypeName: socialMediaInfo.customLabel ?? "",
			}),
		)
	}

	return contacts
}
