import { stringToUtf8Uint8Array } from "../../../platform-kit/utils"
import { EnvProvider } from "../../../platform-kit/app-env"
import { locator } from "../../common/api/main/CommonLocator"
import { getSocialUrl } from "../../common/contactsFunctionality/ContactUtils.js"
import {
	Contact,
	ContactAddress,
	ContactMailAddress,
	ContactMessengerHandle,
	ContactPhoneNumber,
	ContactPronouns,
	ContactRelationship,
	ContactSocialId,
	ContactWebsite,
	createFile,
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
import { convertToDataFile } from "../../common/api/worker/utils/DataFile"
import { lang } from "../../../ui/utils/LanguageViewModel"
import { ContactMessengerHandleTypeToLabel, ContactRelationshipTypeToLabel, ContactSocialTypeToLabel, vCardLineInfo } from "./view/ContactGuiUtils"

EnvProvider.assertMainOrNode()

export function exportContacts(contacts: Contact[]): Promise<void> {
	let vCardFile = contactsToVCard(contacts)
	let data = stringToUtf8Uint8Array(vCardFile)

	// Determine FileName
	let fileName = contacts[0].firstName + contacts[0].lastName
	if (contacts.length > 1 || fileName === "") {
		fileName = "Tuta" + lang.getTranslationText("contacts_label")
	}

	let tmpFile = createFile({
		name: fileName + ".vcf",
		mimeType: "vCard/rfc2426",
		size: String(data.byteLength),
		blobs: [],
		cid: null,
		parent: null,
		subFiles: null,
	})
	return locator.fileController.saveDataFile(convertToDataFile(tmpFile, data))
}

/**
 * Converts an array of contacts to a vCard 3.0 compatible string.
 *
 * @param contacts
 * @returns vCard 3.0 compatible string which is the vCard of each all contacts concatanted.
 */
export function contactsToVCard(contacts: Contact[]): string {
	let vCardFile = ""
	for (const contact of contacts) {
		vCardFile += _contactToVCard(contact)
	}
	return vCardFile
}

/**
 * Export for testing
 */
export function _contactToVCard(contact: Contact): string {
	let itemNum = 1

	let contactToVCardString: string = "BEGIN:VCARD\nVERSION:4.0\n"

	//FN tag must be included in vCard3.0
	let fnString = "FN:"
	fnString += contact.title ? _getVCardEscaped(contact.title) + " " : ""
	fnString += contact.firstName ? _getVCardEscaped(contact.firstName) + " " : ""
	fnString += contact.middleName ? _getVCardEscaped(contact.middleName) + " " : ""
	fnString += contact.lastName ? _getVCardEscaped(contact.lastName) : ""
	fnString += contact.nameSuffix ? ", " + _getVCardEscaped(contact.nameSuffix) : ""
	contactToVCardString += _getFoldedString(fnString.trim()) + "\n"
	//N tag must be included in vCard3.0
	let nString = "N:"
	nString += contact.lastName ? _getVCardEscaped(contact.lastName) + ";" : ";"
	nString += contact.firstName ? _getVCardEscaped(contact.firstName) + ";" : ";"
	nString += contact.middleName ? _getVCardEscaped(contact.middleName) + ";" : ";"
	nString += contact.title ? _getVCardEscaped(contact.title) + ";" : ";"
	nString += contact.nameSuffix ? _getVCardEscaped(contact.nameSuffix) + "" : ""
	contactToVCardString += _getFoldedString(nString) + "\n"
	contactToVCardString += contact.nickname ? _getFoldedString("NICKNAME:" + _getVCardEscaped(contact.nickname)) + "\n" : ""

	//adds oldBirthday converted into a string if present else if available new birthday format is added to contactToVCardString
	if (contact.birthdayIso) {
		contactToVCardString += "BDAY:" + formatISODate(contact.birthdayIso) + "\n"
	}

	const vcardAddresses = _addressesToVCardAddresses(contact.addresses, "ADR")
	for (let addrInfo of vcardAddresses) {
		// About the address format:
		// Standard for vcards is to format: PO Box, Extended Address, Street, Locality, Region, Postal Code, Country Name
		// separated by semicolons. Many other contact apps collect addresses with pre-defined fields for this. We
		// collect addresses as a whole in one text field so we put the whole address into the street field, so it may
		// be imported (albeit imperfectly).
		addrInfo.value = ";;" + addrInfo.value + ";;;;"
	}
	const formatAddresses = _formatvCardLineInfoToString(vcardAddresses, itemNum)
	contactToVCardString += formatAddresses.formattedOutput
	itemNum = formatAddresses.finalItemNum

	const formatEmailAddresses = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact.mailAddresses, "EMAIL"), itemNum)
	contactToVCardString += formatEmailAddresses.formattedOutput
	itemNum = formatEmailAddresses.finalItemNum

	const formatWebsites = _formatvCardLineInfoToString(_websitesToVCardURLS(contact.websites), itemNum)
	contactToVCardString += formatWebsites.formattedOutput
	itemNum = formatWebsites.finalItemNum

	const formatPhoneNumbers = _formatvCardLineInfoToString(_phoneNumbersToVCardPhoneNumbers(contact.phoneNumbers), itemNum)
	contactToVCardString += formatPhoneNumbers.formattedOutput
	itemNum = formatPhoneNumbers.finalItemNum

	const company = contact.company ? _getFoldedString("ORG:" + _getVCardEscaped(contact.company)) : ""
	if (contact.department) {
		contactToVCardString += company + ";" + _getVCardEscaped(contact.department) + "\n"
	} else {
		contactToVCardString += contact.company ? _getFoldedString("ORG:" + _getVCardEscaped(contact.company)) + "\n" : ""
	}
	contactToVCardString += contact.role !== "" ? _getFoldedString("TITLE:" + _getVCardEscaped(contact.role)) + "\n" : ""

	// pronouns will not need to use item numbering, so ignoring that
	contactToVCardString += _formatvCardLineInfoToString(pronounsToVCard(contact.pronouns), itemNum).formattedOutput

	const formatRelationship = _formatvCardLineInfoToString(_relationshipsToVCard(contact.relationships), itemNum)
	contactToVCardString += formatRelationship.formattedOutput
	itemNum = formatRelationship.finalItemNum

	contact.customDate.map((date) => {
		if (date.type === ContactCustomDateType.CUSTOM) {
			contactToVCardString += "item" + itemNum + ".X-ABDATE:"
		} else if (date.type === ContactCustomDateType.ANNIVERSARY) {
			contactToVCardString += "ANNIVERSARY:"
		} else {
			contactToVCardString += "X-ABDATE:"
		}

		contactToVCardString += formatISODate(date.dateIso) + "\n"

		if (date.type === ContactCustomDateType.CUSTOM) {
			contactToVCardString += "item" + itemNum + ".X-ABLABEL:" + _getVCardEscaped(date.customTypeName) + "\n"
			itemNum++
		}
	})

	// These are items that are not in the vcard standard that we collect. Put them with a leading "X" to denote custom field
	if (contact.phoneticFirst) {
		contactToVCardString += "X-PHONETIC-FIRST-NAME:" + _getVCardEscaped(contact.phoneticFirst) + "\n"
	}
	if (contact.phoneticMiddle) {
		contactToVCardString += "X-PHONETIC-MIDDLE-NAME:" + _getVCardEscaped(contact.phoneticMiddle) + "\n"
	}
	if (contact.phoneticLast) {
		contactToVCardString += "X-PHONETIC-LAST-NAME:" + _getVCardEscaped(contact.phoneticLast) + "\n"
	}

	const formatSocialMedia = _formatvCardLineInfoToString(_socialIdsToVCardSocials(contact.socialIds), itemNum)
	contactToVCardString += formatSocialMedia.formattedOutput
	itemNum = formatSocialMedia.finalItemNum

	const formatMessengers = _formatvCardLineInfoToString(_messengerHandlerToVCard(contact.messengerHandles), itemNum)
	contactToVCardString += formatMessengers.formattedOutput
	itemNum = formatMessengers.finalItemNum

	contactToVCardString += contact.comment ? _getFoldedString("NOTE:" + _getVCardEscaped(contact.comment)) + "\n" : ""

	contactToVCardString += "END:VCARD\n\n" //must be included in vCard3.0

	return contactToVCardString
}

/**
 * export for testing
 * Works for mail addresses the same as for addresses
 * Returns all mail-addresses/addresses and their types in an object array
 */
export function _addressesToVCardAddresses(addresses: ContactMailAddress[] | ContactAddress[], property: "ADR" | "EMAIL"): vCardLineInfo[] {
	return addresses.map((ad) => {
		let parameters = new Map<string, string>()

		switch (ad.type) {
			case ContactAddressType.PRIVATE:
				parameters.set("TYPE", "home")
				break

			case ContactAddressType.WORK:
				parameters.set("TYPE", "work")
				break

			default:
		}

		return {
			property,
			value: _getVCardEscaped(ad.address),
			customLabel: ad.customTypeName,
			parameters,
		}
	})
}

/**
 * export for testing
 * Returns all websites and their types in a vCardInfo array
 */
export function _websitesToVCardURLS(websites: ContactWebsite[]): vCardLineInfo[] {
	return websites.map((website) => {
		let parameters = new Map<string, string>()

		switch (website.type) {
			case ContactWebsiteType.PRIVATE:
				parameters.set("TYPE", "home")
				break

			case ContactWebsiteType.WORK:
				parameters.set("TYPE", "work")
				break

			default:
		}

		return {
			property: "URL",
			value: _getVCardEscaped(website.url),
			customLabel: website.customTypeName,
			parameters,
		}
	})
}

/**
 * export for testing
 * Returns all phone numbers and their types in a vCardInfo array
 */
export function _phoneNumbersToVCardPhoneNumbers(numbers: ContactPhoneNumber[]): vCardLineInfo[] {
	return numbers.map((num) => {
		let parameters = new Map<string, string>()

		switch (num.type) {
			case ContactPhoneNumberType.PRIVATE:
				parameters.set("TYPE", "home")
				break

			case ContactPhoneNumberType.WORK:
				parameters.set("TYPE", "work")
				break

			case ContactPhoneNumberType.MOBILE:
				parameters.set("TYPE", "cell")
				break

			case ContactPhoneNumberType.FAX:
				parameters.set("TYPE", "fax")
				break

			default:
		}

		return {
			property: "TEL",
			value: _getVCardEscaped(num.number),
			customLabel: num.customTypeName,
			parameters,
		}
	})
}

/**
 *  export for testing
 *  Returns all socialIds as a Url (if possible) in a vCardInfo array
 */
export function _socialIdsToVCardSocials(socialIds: ContactSocialId[]): vCardLineInfo[] {
	return socialIds.map((sId) => {
		let customType = ""

		if (sId.type === ContactSocialType.CUSTOM && sId.customTypeName) {
			customType = sId.customTypeName
		} else if (sId.type !== ContactSocialType.OTHER) {
			customType = lang.getTranslationText(ContactSocialTypeToLabel[sId.type as ContactSocialType])
		}

		return {
			property: "X-SOCIAL-MEDIA",
			value: getSocialUrl(sId) ?? _getVCardEscaped(sId.socialId),
			customLabel: customType,
			parameters: new Map<string, string>(),
		}
	})
}

/**
 *  export for testing
 *  Returns all relationships in a vCardInfo array
 */
export function _relationshipsToVCard(relationships: ContactRelationship[]): vCardLineInfo[] {
	return relationships.map((relationship) => {
		let parameters = new Map<string, string>()
		let customType = ""

		if (relationship.type === ContactRelationshipType.CUSTOM && relationship.customTypeName) {
			customType = relationship.customTypeName
		} else if (relationship.type === ContactRelationshipType.PARENT) {
			parameters.set("TYPE", "parent")
		} else if (relationship.type === ContactRelationshipType.CHILD) {
			parameters.set("TYPE", "child")
		} else if (relationship.type === ContactRelationshipType.FRIEND) {
			parameters.set("TYPE", "friend")
		} else if (relationship.type === ContactRelationshipType.SPOUSE) {
			parameters.set("TYPE", "spouse")
		} else if (relationship.type !== ContactRelationshipType.OTHER) {
			customType = lang.getTranslationText(ContactRelationshipTypeToLabel[relationship.type as ContactRelationshipType])
		}

		parameters.set("VALUE", "text")
		return {
			property: "RELATED",
			value: _getVCardEscaped(relationship.person),
			customLabel: customType,
			parameters,
		}
	})
}

/**
 *  export for testing
 *  Returns all messengers in a vCardInfo array
 */
export function _messengerHandlerToVCard(messengers: ContactMessengerHandle[]): vCardLineInfo[] {
	return messengers.map((messenger) => {
		let customType = ""

		if (messenger.type === ContactMessengerHandleType.CUSTOM && messenger.customTypeName) {
			customType = messenger.customTypeName
		} else if (messenger.type !== ContactMessengerHandleType.OTHER) {
			customType = lang.getTranslationText(ContactMessengerHandleTypeToLabel[messenger.type as ContactMessengerHandleType])
		}

		return {
			property: "X-MESSENGER-HANDLE",
			value: _getVCardEscaped(messenger.handle),
			customLabel: customType,
			parameters: new Map<string, string>(),
		}
	})
}

/**
 *  Returns all pronouns in a vCardInfo array
 */
function pronounsToVCard(pronouns: ContactPronouns[]): vCardLineInfo[] {
	return pronouns.map((pronoun) => {
		let parameters = new Map<string, string>()

		if (pronoun.language) {
			parameters.set("LANGUAGE", pronoun.language)
		}

		return {
			property: "PRONOUNS",
			value: _getVCardEscaped(pronoun.pronouns),
			parameters,
		}
	})
}

/**
 * export for testing
 * Returns a multiple line string from the before created object arrays of addresses, mail addresses and socialIds
 */
export function _formatvCardLineInfoToString(info: vCardLineInfo[], itemNum: number): { formattedOutput: string; finalItemNum: number } {
	const formattedOutput = info.reduce((result, elem) => {
		let vcardLine = elem.property

		if (elem.parameters) {
			for (const param of elem.parameters) {
				vcardLine += ";" + param[0] + "=" + param[1]
			}
		}

		vcardLine += ":" + elem.value

		if (elem.customLabel) {
			// This adds the label on a seperate line. The item and number is to associate them.
			const line1 = _getFoldedString("item" + itemNum + "." + vcardLine) + "\n"
			const line2 = _getFoldedString("item" + itemNum + ".X-ABLABEL:" + _getVCardEscaped(elem.customLabel)) + "\n"
			itemNum++
			return result + line1 + line2
		} else {
			return result + _getFoldedString(vcardLine) + "\n"
		}
	}, "")
	return { formattedOutput, finalItemNum: itemNum }
}

/**
 * Adds line breaks and padding in a CONTENT line to adhere to the vCard
 * specifications.
 *
 * @param text The text to fold.
 * @returns The same text but folded every 75 characters.
 * @see https://datatracker.ietf.org/doc/html/rfc6350#section-3.2
 */
function _getFoldedString(text: string): string {
	let separateLinesArray: string[] = []

	while (text.length > 75) {
		separateLinesArray.push(text.substring(0, 75))
		text = text.substring(75, text.length)
	}

	separateLinesArray.push(text)
	text = separateLinesArray.join("\n ")
	return text
}

function _getVCardEscaped(content: string): string {
	content = content.replace(/\n/g, "\\n")
	content = content.replace(/;/g, "\\;")
	content = content.replace(/,/g, "\\,")
	return content
}

function formatISODate(isoDate: string): string {
	// The replaceAll regex replaces single '-' but not double.
	// --MM-DD -> --MMDD
	// YYYY-MM-DD -> YYYYMMDD
	return isoDate.replaceAll(/(?<!-)-(?!-)/g, "")
}
