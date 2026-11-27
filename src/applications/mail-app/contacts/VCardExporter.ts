import { stringToUtf8Uint8Array } from "../../../platform-kit/utils"
import { EnvProvider } from "../../../platform-kit/app-env"
import { locator } from "../../common/api/main/CommonLocator"
import { getSocialUrl, getWebsiteUrl } from "../../common/contactsFunctionality/ContactUtils.js"
import {
	Contact,
	ContactAddress,
	ContactMailAddress,
	ContactMessengerHandle,
	ContactPhoneNumber,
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
import {
	ContactMessengerHandleTypeToLabel,
	ContactRelationshipTypeToLabel,
	ContactSocialTypeToLabel,
	getContactRelationshipTypeToLabel,
} from "./view/ContactGuiUtils"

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

	let contactToVCardString: string = "BEGIN:VCARD\nVERSION:3.0\n" //must be invcluded in vCard3.0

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

	const vcardAddresses = _addressesToVCardAddresses(contact.addresses)
	vcardAddresses.forEach((addrInfo) => {
		// About the address format:
		// Standard for vcards is to format: PO Box, Extended Address, Street, Locality, Region, Postal Code, Country Name
		// seperated by semicolons. Many other contact apps collect addresses with pre-defined fields for this. We
		// collect addresses as a whole in one text field so we put the whole address into the street field, so it may
		// be imported (albeit imperfectly).
		addrInfo.CONTENT = ";;" + addrInfo.CONTENT + ";;;;"
	})
	const formatAddresses = _vCardFormatArrayToString(vcardAddresses, "ADR", itemNum)
	contactToVCardString += formatAddresses.formatedOutput
	itemNum = formatAddresses.finalItemNum

	const formatEmailAddresses = _vCardFormatArrayToString(_addressesToVCardAddresses(contact.mailAddresses), "EMAIL", itemNum)
	contactToVCardString += formatEmailAddresses.formatedOutput
	itemNum = formatEmailAddresses.finalItemNum

	const formatWebsites = _vCardFormatArrayToString(_websitesToVCardURLS(contact.websites), "URL", itemNum)
	contactToVCardString += formatWebsites.formatedOutput
	itemNum = formatWebsites.finalItemNum

	const formatPhoneNumbers = _vCardFormatArrayToString(_phoneNumbersToVCardPhoneNumbers(contact.phoneNumbers), "TEL", itemNum)
	contactToVCardString += formatPhoneNumbers.formatedOutput
	itemNum = formatPhoneNumbers.finalItemNum

	const company = contact.company ? _getFoldedString("ORG:" + _getVCardEscaped(contact.company)) : ""
	if (contact.department) {
		contactToVCardString += company + ";" + _getVCardEscaped(contact.department) + "\n"
	} else {
		contactToVCardString += contact.company ? _getFoldedString("ORG:" + _getVCardEscaped(contact.company)) + "\n" : ""
	}
	contactToVCardString += contact.role !== "" ? _getFoldedString("TITLE:" + _getVCardEscaped(contact.role)) + "\n" : ""

	// TODO: pronouns is v4 field, we need to detect v4 and put it in the output
	contact.pronouns.map((pronouns, index) => {
		contactToVCardString += _getFoldedString("PRONOUNS;LANGUAGE=" + _getVCardEscaped(pronouns.language) + ":" + _getVCardEscaped(pronouns.pronouns)) + "\n"
	})

	contact.customDate.map((date) => {
		if (date.type === ContactCustomDateType.CUSTOM) {
			contactToVCardString += "item" + itemNum + ".X-DATE:"
		} else if (date.type === ContactCustomDateType.ANNIVERSARY) {
			contactToVCardString += "ANNIVERSARY:"
		} else {
			contactToVCardString += "X-DATE:"
		}

		contactToVCardString += formatISODate(date.dateIso) + "\n"

		if (date.type === ContactCustomDateType.CUSTOM) {
			contactToVCardString += "item" + itemNum + ".X-ABLABEL:" + _getVCardEscaped(date.customTypeName) + "\n"
			itemNum++
		}
	})

	// These are items that are not in the vcard standard that we collect. Put them with a leading "X" to denote custom field
	if (contact.phoneticFirst) {
		contactToVCardString += "X-PHONETICFIRSTNAME:" + _getVCardEscaped(contact.phoneticFirst) + "\n"
	}
	if (contact.phoneticMiddle) {
		contactToVCardString += "X-PHONETICMIDDLENAME:" + _getVCardEscaped(contact.phoneticMiddle) + "\n"
	}
	if (contact.phoneticLast) {
		contactToVCardString += "X-PHONETICLASTNAME:" + _getVCardEscaped(contact.phoneticLast) + "\n"
	}

	const formatSocialMedia = _vCardFormatArrayToString(_socialIdsToVCardSocials(contact.socialIds), "X-SOCIALMEDIA", itemNum)
	contactToVCardString += formatSocialMedia.formatedOutput
	itemNum = formatSocialMedia.finalItemNum

	const formatRelationship = _vCardFormatArrayToString(_relationshipsToVCard(contact.relationships), "X-RELATIONSHIP", itemNum)
	contactToVCardString += formatRelationship.formatedOutput
	itemNum = formatRelationship.finalItemNum

	const formatMessengers = _vCardFormatArrayToString(_messengerHandlerToVCard(contact.messengerHandles), "X-MESSENGERHANDLE", itemNum)
	contactToVCardString += formatMessengers.formatedOutput
	itemNum = formatMessengers.finalItemNum

	contactToVCardString += contact.comment ? _getFoldedString("NOTE:" + _getVCardEscaped(contact.comment)) + "\n" : ""

	contactToVCardString += "END:VCARD\n\n" //must be included in vCard3.0

	return contactToVCardString
}

interface vCardInfo {
	TYPE: string
	CONTENT: string
	CUSTOM_TYPE: string
}

/**
 * export for testing
 * Works for mail addresses the same as for addresses
 * Returns all mail-addresses/addresses and their types in an object array
 */
export function _addressesToVCardAddresses(addresses: ContactMailAddress[] | ContactAddress[]): vCardInfo[] {
	return addresses.map((ad) => {
		let type = ""

		switch (ad.type) {
			case ContactAddressType.PRIVATE:
				type = "HOME"
				break

			case ContactAddressType.WORK:
				type = "WORK"
				break

			default:
		}

		return {
			TYPE: type,
			CONTENT: _getVCardEscaped(ad.address),
			CUSTOM_TYPE: ad.customTypeName,
		}
	})
}

/**
 * export for testing
 * Returns all websites and their types in a vCardInfo array
 */
export function _websitesToVCardURLS(websites: ContactWebsite[]): vCardInfo[] {
	return websites.map((website) => {
		let type = ""

		switch (website.type) {
			case ContactWebsiteType.PRIVATE:
				type = "HOME"
				break

			case ContactWebsiteType.WORK:
				type = "WORK"
				break

			default:
		}

		return {
			TYPE: type,
			CONTENT: _getVCardEscaped(website.url),
			CUSTOM_TYPE: website.customTypeName,
		}
	})
}

/**
 * export for testing
 * Returns all phone numbers and their types in a vCardInfo array
 */
export function _phoneNumbersToVCardPhoneNumbers(numbers: ContactPhoneNumber[]): vCardInfo[] {
	return numbers.map((num) => {
		let type = ""

		switch (num.type) {
			case ContactPhoneNumberType.PRIVATE:
				type = "home"
				break

			case ContactPhoneNumberType.WORK:
				type = "work"
				break

			case ContactPhoneNumberType.MOBILE:
				type = "cell"
				break

			case ContactPhoneNumberType.FAX:
				type = "fax"
				break

			default:
		}

		return {
			TYPE: type,
			CONTENT: _getVCardEscaped(num.number),
			CUSTOM_TYPE: num.customTypeName,
		}
	})
}

/**
 *  export for testing
 *  Returns all socialIds as a Url (if possible) in a vCardInfo array
 */
export function _socialIdsToVCardSocials(socialIds: ContactSocialId[]): vCardInfo[] {
	return socialIds.map((sId) => {
		let customType = ""
		if (sId.type === ContactSocialType.CUSTOM && sId.customTypeName) {
			customType = sId.customTypeName
		} else if (sId.type !== ContactSocialType.OTHER) {
			customType = lang.getTranslationText(ContactSocialTypeToLabel[sId.type as ContactSocialType])
		}

		return {
			TYPE: "",
			CONTENT: getSocialUrl(sId) ?? _getVCardEscaped(sId.socialId),
			CUSTOM_TYPE: customType,
		}
	})
}

/**
 *  export for testing
 *  Returns all relationships in a vCardInfo array
 */
export function _relationshipsToVCard(relationships: ContactRelationship[]): vCardInfo[] {
	return relationships.map((relationship) => {
		let customType = ""
		if (relationship.type === ContactRelationshipType.CUSTOM && relationship.customTypeName) {
			customType = relationship.customTypeName
		} else if (relationship.type !== ContactRelationshipType.OTHER) {
			customType = lang.getTranslationText(ContactRelationshipTypeToLabel[relationship.type as ContactRelationshipType])
		}

		return {
			TYPE: "",
			CONTENT: _getVCardEscaped(relationship.person),
			CUSTOM_TYPE: customType,
		}
	})
}

/**
 *  export for testing
 *  Returns all relationships in a vCardInfo array
 */
export function _messengerHandlerToVCard(messengers: ContactMessengerHandle[]): vCardInfo[] {
	return messengers.map((messenger) => {
		let customType = ""
		if (messenger.type === ContactMessengerHandleType.CUSTOM && messenger.customTypeName) {
			customType = messenger.customTypeName
		} else if (messenger.type !== ContactMessengerHandleType.OTHER) {
			customType = lang.getTranslationText(ContactMessengerHandleTypeToLabel[messenger.type as ContactMessengerHandleType])
		}

		return {
			TYPE: "",
			CONTENT: _getVCardEscaped(messenger.handle),
			CUSTOM_TYPE: customType,
		}
	})
}

/**
 * export for testing
 * Returns a multiple line string from the before created object arrays of addresses, mail addresses and socialIds
 */
export function _vCardFormatArrayToString(
	typeAndContentArray: vCardInfo[],
	tagContent: string,
	itemNum: number,
): { formatedOutput: string; finalItemNum: number } {
	const formatedOutput = typeAndContentArray.reduce((result, elem) => {
		if (elem.TYPE) {
			return result + _getFoldedString(tagContent + ";TYPE=" + elem.TYPE + ":" + elem.CONTENT) + "\n"
		} else if (elem.CUSTOM_TYPE) {
			const line1 = _getFoldedString("item" + itemNum + "." + tagContent + ":" + elem.CONTENT) + "\n"
			const line2 = _getFoldedString("item" + itemNum + ".X-ABLABEL:" + _getVCardEscaped(elem.CUSTOM_TYPE)) + "\n"
			itemNum++
			return result + line1 + line2
		} else {
			return result + _getFoldedString(tagContent + ":" + elem.CONTENT) + "\n"
		}
	}, "")
	return { formatedOutput, finalItemNum: itemNum }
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
