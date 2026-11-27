// Attention! Be very careful with this file, there are some trailing whitespaces in multiline strings that can mess things up if your editor does not respect
// them.

import o from "@tutao/otest"
import {
	_addressesToVCardAddresses,
	_formatvCardLineInfoToString,
	_phoneNumbersToVCardPhoneNumbers,
	_relationshipsToVCard,
	_socialIdsToVCardSocials,
	contactsToVCard,
} from "../../../src/applications/mail-app/contacts/VCardExporter.js"
import { neverNull } from "../../../src/platform-kit/utils"
import { vCardFileToVCards, vCardListToContacts } from "../../../src/applications/mail-app/contacts/VCardImporter.js"
import { createTestEntity } from "../TestUtils.js"

import {
	ContactAddressType,
	ContactCustomDateType,
	ContactPhoneNumberType,
	ContactRelationshipType,
	ContactSocialType,
	ContactWebsiteType,
} from "../../../src/entities/tutanota/Utils"
import {
	BirthdayTypeRef,
	Contact,
	ContactAddressTypeRef,
	ContactCustomDateTypeRef,
	ContactMailAddressTypeRef,
	ContactPhoneNumberTypeRef,
	ContactRelationshipTypeRef,
	ContactSocialIdTypeRef,
	ContactTypeRef,
	ContactWebsiteTypeRef,
} from "@tutao/entities/tutanota"

import { lang } from "../../../src/ui/utils/LanguageViewModel"
import en from "../../../src/ui/translations/en"

let idCounter = 0
o.spec("VCardExporterTest", function () {
	o.before(async () => {
		// we do this in some tests already and the browser tests need it
		await lang.init(en)
	})

	//turns given contacts into a vCard format string
	o.test("contactsToVCardsTest", function () {
		let contactArray: Contact[] = []
		let contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["diaspora.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
			["tuta.com", "tutanota.com"],
		)
		contactArray.push(contact1)
		let c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Mr. Ant Lange Ste, Jr.\nN:Ste;Ant;Lange;Mr.;Jr.\nNICKNAME:Buffalo\nADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123;;;;\nEMAIL;TYPE=work:antste@antste.de\nEMAIL;TYPE=work:bentste@bentste.de\nURL:tuta.com\nURL:tutanota.com\nTEL;TYPE=work:123123123\nTEL;TYPE=work:321321321\nORG:Tutao;IT\nX-SOCIAL-MEDIA:diaspora.de\nNOTE:Hello World!\nEND:VCARD\n\n`
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contactArray = []
		contact1 = createFilledContact("", "", "", "", "", "", "", "", "", [], [], [], [])
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:\nN:;;;;\nEND:VCARD\n\n`
		contactArray.push(contact1)
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contactArray = []
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nEND:VCARD\n\n`
		contactArray.push(contact1)
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contact1 = createFilledContact("Ant", "Tut", "", "", "", "", "", "", "", [], [], [], [])
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:4.0\nFN:Ant Tut\nN:Tut;Ant;;;\nEND:VCARD\n\n`
		contactArray.push(contact1)
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["diaspora.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
			["tuta.com", "tutanota.com"],
		)
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:4.0\nFN:Ant Tut\nN:Tut;Ant;;;\nEND:VCARD\n\nBEGIN:VCARD\nVERSION:4.0\nFN:Mr. Ant Lange Ste, Jr.\nN:Ste;Ant;Lange;Mr.;Jr.\nNICKNAME:Buffalo\nADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123;;;;\nEMAIL;TYPE=work:antste@antste.de\nEMAIL;TYPE=work:bentste@bentste.de\nURL:tuta.com\nURL:tutanota.com\nTEL;TYPE=work:123123123\nTEL;TYPE=work:321321321\nORG:Tutao;IT\nX-SOCIAL-MEDIA:diaspora.de\nNOTE:Hello World!\nEND:VCARD\n\n`
		contactArray.push(contact1)
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contactArray = []
		contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["diaspora.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
			["tuta.com", "tutanota.com"],
		)
		contactArray.push(contact1)
		contactArray.push(contact1)
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Mr. Ant Lange Ste, Jr.\nN:Ste;Ant;Lange;Mr.;Jr.\nNICKNAME:Buffalo\nADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123;;;;\nEMAIL;TYPE=work:antste@antste.de\nEMAIL;TYPE=work:bentste@bentste.de\nURL:tuta.com\nURL:tutanota.com\nTEL;TYPE=work:123123123\nTEL;TYPE=work:321321321\nORG:Tutao;IT\nX-SOCIAL-MEDIA:diaspora.de\nNOTE:Hello World!\nEND:VCARD\n
BEGIN:VCARD\nVERSION:4.0\nFN:Mr. Ant Lange Ste, Jr.\nN:Ste;Ant;Lange;Mr.;Jr.\nNICKNAME:Buffalo\nADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123;;;;\nEMAIL;TYPE=work:antste@antste.de\nEMAIL;TYPE=work:bentste@bentste.de\nURL:tuta.com\nURL:tutanota.com\nTEL;TYPE=work:123123123\nTEL;TYPE=work:321321321\nORG:Tutao;IT\nX-SOCIAL-MEDIA:diaspora.de\nNOTE:Hello World!\nEND:VCARD\n\n`
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contactArray = []
		contact1 = createFilledContact(
			"Ant",
			"Ste",
			"",
			"Tutao",
			"Mr.",
			"",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			[],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
			["tuta.com", "tutanota.com"],
		)
		contactArray.push(contact1)
		contact1 = createFilledContact(
			"Bob",
			"Kev",
			"",
			"Tuta",
			"Phd.",
			"",
			"Manthey",
			"VI",
			"HR",
			["bobkev@antste.de", "bobkev@bentste.de"],
			["89", "78"],
			[],
			["Housestreet 890\nTown 098\nState 098\nCountry 789"],
			["tuta.com.br", "tutanota.com.br"],
		)
		contactArray.push(contact1)
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Mr. Ant Lange Ste, Jr.\nN:Ste;Ant;Lange;Mr.;Jr.\nADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123;;;;\nEMAIL;TYPE=work:antste@antste.de\nEMAIL;TYPE=work:bentste@bentste.de\nURL:tuta.com\nURL:tutanota.com\nTEL;TYPE=work:123123123\nTEL;TYPE=work:321321321\nORG:Tutao;IT\nEND:VCARD\n
BEGIN:VCARD\nVERSION:4.0\nFN:Phd. Bob Manthey Kev, VI\nN:Kev;Bob;Manthey;Phd.;VI\nADR;TYPE=work:;;Housestreet 890\\nTown 098\\nState 098\\nCountry 789;;;;\nEMAIL;TYPE=work:bobkev@antste.de\nEMAIL;TYPE=work:bobkev@bentste.de\nURL:tuta.com.br\nURL:tutanota.com.br\nTEL;TYPE=work:89\nTEL;TYPE=work:78\nORG:Tuta;HR\nEND:VCARD\n\n`
		o.check(contactsToVCard(contactArray)).equals(c1String)
	})
	o.test("birthdayToVCardsFormatString", function () {
		//oldBirthday
		let contactArray: Contact[] = []
		let contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "2000-09-09"
		let c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:20000909\nEND:VCARD\n\n`
		contactArray.push(contact1)
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contactArray = []
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "2000-10-10"
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:20001010\nEND:VCARD\n\n`
		contactArray.push(contact1)
		o.check(contactsToVCard(contactArray)).equals(c1String)
		contactArray = []
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "1800-10-10"
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:18001010\nEND:VCARD\n\n`
		contactArray.push(contact1)
		o.check(contactsToVCard(contactArray)).equals(c1String)
		//Birthday
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "2000-09-01"
		o.check(contactsToVCard([contact1])).equals(`BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:20000901\nEND:VCARD\n\n`)
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "2000-09-09"
		o.check(contactsToVCard([contact1])).equals(`BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:20000909\nEND:VCARD\n\n`)
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "1991-10-10"
		o.check(contactsToVCard([contact1])).equals(`BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:19911010\nEND:VCARD\n\n`)
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "1943-10-10"
		o.check(contactsToVCard([contact1])).equals(`BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:19431010\nEND:VCARD\n\n`)
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "1800-01-31"
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:18000131\nEND:VCARD\n\n`
		o.check(contactsToVCard([contact1])).equals(c1String)
		contact1 = createFilledContact("Ant", "", "", "", "", "", "", "", "", [], [], [], [])
		contact1.birthdayIso = "--10-10"
		c1String = `BEGIN:VCARD\nVERSION:4.0\nFN:Ant\nN:;Ant;;;\nBDAY:--1010\nEND:VCARD\n\n`
		o.check(contactsToVCard([contact1])).equals(c1String)
	})

	o.spec("contactsToVCards more than 75 char content line", function () {
		o.test("ADR", async function () {
			//todo Birthday test
			const contact = createFilledContact(
				"Ant",
				"Ste",
				"Hello World!",
				"Tutao",
				"Mr.",
				"Buffalo",
				"Lange",
				"Jr.",
				"IT",
				["antste@antste.de", "bentste@bentste.de"],
				["123123123", "321321321"],
				["diaspora.de"],
				["Housestreet 123\nTown 123\nState 123\nCountry 123 this is so there is a line break in this contact"],
				["tuta.com", "tutanota.com"],
			)
			const expected = `BEGIN:VCARD
VERSION:4.0
FN:Mr. Ant Lange Ste, Jr.
N:Ste;Ant;Lange;Mr.;Jr.
NICKNAME:Buffalo
ADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123 this is s\n o there is a line break in this contact;;;;
EMAIL;TYPE=work:antste@antste.de
EMAIL;TYPE=work:bentste@bentste.de
URL:tuta.com
URL:tutanota.com
TEL;TYPE=work:123123123
TEL;TYPE=work:321321321
ORG:Tutao;IT
X-SOCIAL-MEDIA:diaspora.de
NOTE:Hello World!
END:VCARD

`
			o.check(contactsToVCard([contact])).equals(expected)
		})

		o.test("URL", async function () {
			const contact = createFilledContact(
				"Ant",
				"Ste",
				"Hello World!",
				"Tutao is the best mail client for your privacy just go for it and youll see it will be amazing!!!!!",
				"Mr.",
				"Buffalo",
				"Lange",
				"Jr.",
				"IT",
				["antste@antste.de", "bentste@bentste.de"],
				["123123123", "321321321"],
				["diaspora.de", "facebook.com/aaaa/bbb/cccccc/DDDDDDD/llllllll/uuuuuuu/ppppp/aaaaaaaaaaaaaaaaaaaaa"],
				["Housestreet 123\nTown 123\nState 123\nCountry 123 this is so there is a line break in this contact"],
				["tuta.com", "tutanota.com"],
			)
			const expected = `BEGIN:VCARD
VERSION:4.0
FN:Mr. Ant Lange Ste, Jr.
N:Ste;Ant;Lange;Mr.;Jr.
NICKNAME:Buffalo
ADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123 this is s\n o there is a line break in this contact;;;;
EMAIL;TYPE=work:antste@antste.de
EMAIL;TYPE=work:bentste@bentste.de
URL:tuta.com
URL:tutanota.com
TEL;TYPE=work:123123123
TEL;TYPE=work:321321321
ORG:Tutao is the best mail client for your privacy just go for it and youll
  see it will be amazing!!!!!;IT
X-SOCIAL-MEDIA:diaspora.de
X-SOCIAL-MEDIA:facebook.com/aaaa/bbb/cccccc/DDDDDDD/llllllll/uuuuuuu/ppppp/
 aaaaaaaaaaaaaaaaaaaaa
NOTE:Hello World!
END:VCARD

`
			o.check(contactsToVCard([contact])).equals(expected)
		})
	})

	o.test("contactsToVCardsEscapingTest", function () {
		let contactArray: Contact[] = []
		//todo Birthday test
		let contact1 = createFilledContact(
			"Ant,",
			"Ste;",
			"Hello::: World!",
			"Tutao;:",
			"Mr.:",
			"Buffalo;p",
			"Lange,",
			"Jr.,",
			"IT,",
			[":antste@antste.de;", "bentste@bent:ste.de"],
			["1;23123123", "32132:1321"],
			["https://diaspora.de"],
			["Housestreet 123\nTo:wn 123\nState 123\nCountry 123"],
		)
		contactArray.push(contact1)
		let c1String = `BEGIN:VCARD
VERSION:4.0
FN:Mr.: Ant\\, Lange\\, Ste\\;, Jr.\\,
N:Ste\\;;Ant\\,;Lange\\,;Mr.:;Jr.\\,
NICKNAME:Buffalo\\;p
ADR;TYPE=work:;;Housestreet 123\\nTo:wn 123\\nState 123\\nCountry 123;;;;
EMAIL;TYPE=work::antste@antste.de\\;
EMAIL;TYPE=work:bentste@bent:ste.de
TEL;TYPE=work:1\\;23123123
TEL;TYPE=work:32132:1321
ORG:Tutao\\;:;IT\\,
X-SOCIAL-MEDIA:https://diaspora.de
NOTE:Hello::: World!
END:VCARD

`
		o.check(contactsToVCard(contactArray)).equals(c1String)
	})
	o.test("addressesToVcardFormatString", function () {
		let contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["diaspora.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
		)

		let c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.addresses, "ADR"), 0)

		// these don't have the semicolons separating the different fields of the address, since we add them manually in the vcard exporter at a later step
		let expectedResult = `ADR;TYPE=work:Housestreet 123\\nTown 123\\nState 123\\nCountry 123\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.addresses[0].type = ContactAddressType.PRIVATE
		c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.addresses, "ADR"), 0)
		expectedResult = `ADR;TYPE=home:Housestreet 123\\nTown 123\\nState 123\\nCountry 123\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.addresses[0].type = ContactAddressType.CUSTOM
		c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.addresses, "ADR"), 0)
		expectedResult = `ADR:Housestreet 123\\nTown 123\\nState 123\\nCountry 123\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.addresses[0].type = ContactAddressType.OTHER
		c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.addresses, "ADR"), 0)
		expectedResult = `ADR:Housestreet 123\\nTown 123\\nState 123\\nCountry 123\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
	})
	o.test("mailAddressesToVCardString", function () {
		let contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["diaspora.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
		)

		let c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.mailAddresses, "EMAIL"), 0)

		let expectedResult = `EMAIL;TYPE=work:antste@antste.de\nEMAIL;TYPE=work:bentste@bentste.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.mailAddresses[0].type = ContactAddressType.PRIVATE
		c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.mailAddresses, "EMAIL"), 0)
		expectedResult = `EMAIL;TYPE=home:antste@antste.de\nEMAIL;TYPE=work:bentste@bentste.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.mailAddresses[1].type = ContactAddressType.CUSTOM
		c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.mailAddresses, "EMAIL"), 0)
		expectedResult = `EMAIL;TYPE=home:antste@antste.de\nEMAIL:bentste@bentste.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.mailAddresses[0].type = ContactAddressType.OTHER
		c1String = _formatvCardLineInfoToString(_addressesToVCardAddresses(contact1.mailAddresses, "EMAIL"), 0)
		expectedResult = `EMAIL:antste@antste.de\nEMAIL:bentste@bentste.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
	})
	o.test("phoneNumbersToVCardString", function () {
		let contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["diaspora.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
		)

		let c1String = _formatvCardLineInfoToString(_phoneNumbersToVCardPhoneNumbers(contact1.phoneNumbers), 0)

		let expectedResult = `TEL;TYPE=work:123123123\nTEL;TYPE=work:321321321\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.phoneNumbers[0].type = ContactPhoneNumberType.PRIVATE
		c1String = _formatvCardLineInfoToString(_phoneNumbersToVCardPhoneNumbers(contact1.phoneNumbers), 0)
		expectedResult = `TEL;TYPE=home:123123123\nTEL;TYPE=work:321321321\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.phoneNumbers[1].type = ContactPhoneNumberType.CUSTOM
		c1String = _formatvCardLineInfoToString(_phoneNumbersToVCardPhoneNumbers(contact1.phoneNumbers), 0)
		expectedResult = `TEL;TYPE=home:123123123\nTEL:321321321\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.phoneNumbers[0].type = ContactPhoneNumberType.OTHER
		c1String = _formatvCardLineInfoToString(_phoneNumbersToVCardPhoneNumbers(contact1.phoneNumbers), 0)
		expectedResult = `TEL:123123123\nTEL:321321321\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.phoneNumbers[0].type = ContactPhoneNumberType.FAX
		c1String = _formatvCardLineInfoToString(_phoneNumbersToVCardPhoneNumbers(contact1.phoneNumbers), 0)
		expectedResult = `TEL;TYPE=fax:123123123\nTEL:321321321\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
	})
	o.test("socialIdsToVCardString", function () {
		let contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["TutanotaTeam", "xing.com", "facebook.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
		)

		contact1.socialIds[0].type = ContactSocialType.LINKED_IN

		let c1String = _formatvCardLineInfoToString(_socialIdsToVCardSocials(contact1.socialIds), 0)
		let expectedResult = `item0.X-SOCIAL-MEDIA:https://linkedin.com/in/TutanotaTeam\nitem0.X-ABLABEL:LinkedIn\nX-SOCIAL-MEDIA:xing.com\nX-SOCIAL-MEDIA:facebook.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 1 }).deepEquals(c1String)
		contact1.socialIds[0].type = ContactSocialType.TWITTER
		c1String = _formatvCardLineInfoToString(_socialIdsToVCardSocials(contact1.socialIds), 0)
		expectedResult = `item0.X-SOCIAL-MEDIA:https://twitter.com/TutanotaTeam\nitem0.X-ABLABEL:Twitter\nX-SOCIAL-MEDIA:xing.com\nX-SOCIAL-MEDIA:facebook.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 1 }).deepEquals(c1String)
		contact1.socialIds[1].type = ContactSocialType.CUSTOM
		c1String = _formatvCardLineInfoToString(_socialIdsToVCardSocials(contact1.socialIds), 0)
		expectedResult = `item0.X-SOCIAL-MEDIA:https://twitter.com/TutanotaTeam\nitem0.X-ABLABEL:Twitter\nitem1.X-SOCIAL-MEDIA:xing.com\nitem1.X-ABLABEL:Custom\nX-SOCIAL-MEDIA:facebook.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 2 }).deepEquals(c1String)
		contact1.socialIds[1].type = ContactSocialType.OTHER
		c1String = _formatvCardLineInfoToString(_socialIdsToVCardSocials(contact1.socialIds), 0)
		expectedResult = `item0.X-SOCIAL-MEDIA:https://twitter.com/TutanotaTeam\nitem0.X-ABLABEL:Twitter\nX-SOCIAL-MEDIA:xing.com\nX-SOCIAL-MEDIA:facebook.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 1 }).deepEquals(c1String)
		contact1.socialIds[0].type = ContactSocialType.FACEBOOK
		c1String = _formatvCardLineInfoToString(_socialIdsToVCardSocials(contact1.socialIds), 0)
		expectedResult = `item0.X-SOCIAL-MEDIA:https://facebook.com/TutanotaTeam\nitem0.X-ABLABEL:Facebook\nX-SOCIAL-MEDIA:xing.com\nX-SOCIAL-MEDIA:facebook.de\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 1 }).deepEquals(c1String)
	})
	o.test("relationshipsToVCardString", function () {
		let contact1 = createFilledContact(
			"Ant",
			"Ste",
			"Hello World!",
			"Tutao",
			"Mr.",
			"Buffalo",
			"Lange",
			"Jr.",
			"IT",
			["antste@antste.de", "bentste@bentste.de"],
			["123123123", "321321321"],
			["TutanotaTeam", "xing.com", "facebook.de"],
			["Housestreet 123\nTown 123\nState 123\nCountry 123"],
			["website.com"],
			"19700101",
			["Anna", "Berta", "Christoph", "Dörchen"],
		)

		contact1.relationships[0].type = ContactRelationshipType.CHILD

		let c1String = _formatvCardLineInfoToString(_relationshipsToVCard(contact1.relationships), 0)
		let expectedResult = `RELATED;TYPE=child;VALUE=text:Anna\nRELATED;VALUE=text:Berta\nRELATED;VALUE=text:Christoph\nRELATED;VALUE=text:Dörchen\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 0 }).deepEquals(c1String)
		contact1.relationships[0].type = ContactRelationshipType.MANAGER
		c1String = _formatvCardLineInfoToString(_relationshipsToVCard(contact1.relationships), 0)
		expectedResult = `item0.RELATED;VALUE=text:Anna\nitem0.X-ABLABEL:Manager\nRELATED;VALUE=text:Berta\nRELATED;VALUE=text:Christoph\nRELATED;VALUE=text:Dörchen\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 1 }).deepEquals(c1String)
		contact1.relationships[1].type = ContactRelationshipType.CUSTOM
		c1String = _formatvCardLineInfoToString(_relationshipsToVCard(contact1.relationships), 0)
		expectedResult = `item0.RELATED;VALUE=text:Anna\nitem0.X-ABLABEL:Manager\nitem1.RELATED;VALUE=text:Berta\nitem1.X-ABLABEL:Custom\nRELATED;VALUE=text:Christoph\nRELATED;VALUE=text:Dörchen\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 2 }).deepEquals(c1String)
		contact1.relationships[1].customTypeName = "Gute Bekannte"
		c1String = _formatvCardLineInfoToString(_relationshipsToVCard(contact1.relationships), 0)
		expectedResult = `item0.RELATED;VALUE=text:Anna\nitem0.X-ABLABEL:Manager\nitem1.RELATED;VALUE=text:Berta\nitem1.X-ABLABEL:Gute Bekannte\nRELATED;VALUE=text:Christoph\nRELATED;VALUE=text:Dörchen\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 2 }).deepEquals(c1String)
		contact1.relationships[0].type = ContactRelationshipType.OTHER
		c1String = _formatvCardLineInfoToString(_relationshipsToVCard(contact1.relationships), 0)
		expectedResult = `RELATED;VALUE=text:Anna\nitem0.RELATED;VALUE=text:Berta\nitem0.X-ABLABEL:Gute Bekannte\nRELATED;VALUE=text:Christoph\nRELATED;VALUE=text:Dörchen\n`
		o.check({ formattedOutput: expectedResult, finalItemNum: 1 }).deepEquals(c1String)
	})
	o.test("testSpecialCharsInVCard", function () {
		let a = `BEGIN:VCARD\nVERSION:4.0\nFN:Mr. John\\;Quinlan Public\nN:Public;John\\;Quinlan;;Mr.;\nBDAY:20160909\nADR:;;Die Heide 81\\nBasche;;;;\nNOTE:Hello World\\nHier ist ein Umbruch\nEND:VCARD\n\n`
		let b = createTestEntity(ContactTypeRef)
		let bday = createTestEntity(BirthdayTypeRef)
		let contacts = [b]
		b._ownerGroup = ""
		b.addresses[0] = createTestEntity(ContactAddressTypeRef, {
			_id: neverNull(null),
			address: "Die Heide 81\nBasche",
			customTypeName: "",
			type: "2",
		})
		b.firstName = "John;Quinlan"
		b.lastName = "Public"
		b.comment = "Hello World\nHier ist ein Umbruch"
		b.company = ""
		b.role = ""
		b.title = "Mr."
		b.nickname = neverNull(null)
		b.birthdayIso = "2016-09-09"
		o.check(JSON.stringify(contactsToVCard(contacts))).equals(JSON.stringify(a))
	})
	o.test("import export roundtrip", function () {
		const cString = `BEGIN:VCARD
VERSION:4.0
FN:Mr. John\\;Quinlan Public
N:Public;John\\;Quinlan;;Mr.;
BDAY:20160909
ADR:;;Die Heide 81\\nBasche;;;;
NOTE:Hello World\\nHier ist ein Umbruch
END:VCARD

BEGIN:VCARD
VERSION:4.0
FN:Mr. Ant Ste
N:Ste;Ant;;Mr.;
NICKNAME:Buffalo
ADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123 this is s\n o there is a line break in this contact;;;;
EMAIL;TYPE=work:antste@antste.de
EMAIL;TYPE=work:bentste@bentste.de
URL:https://diaspora.de
TEL;TYPE=work:123123123
TEL;TYPE=work:321321321
ORG:Tutao
NOTE:Hello World!
END:VCARD

BEGIN:VCARD
VERSION:4.0
FN:Mr. Ant Ste
N:Ste;Ant;;Mr.;
NICKNAME:Buffalo
ADR;TYPE=work:;;Housestreet 123\\nTown 123\\nState 123\\nCountry 123;;;;
EMAIL;TYPE=work:antste@antste.de
EMAIL;TYPE=home:bentste@bentste.de
URL:https://diaspora.de
TEL;TYPE=work:123123123
TEL;TYPE=work:321321321
ORG:Tutao
PRONOUNS;LANGUAGE=EN:he/him
RELATED;VALUE=text:Hackerman
item1.RELATED;VALUE=text:Tatu
item1.X-ABLABEL:Maskottchen
NOTE:Hello World!
END:VCARD

`
		o.check(contactsToVCard(vCardListToContacts(neverNull(vCardFileToVCards(cString)), ""))).equals(cString)
	})
})

export function createFilledContact(
	firstName: string,
	lastName: string,
	comment: string,
	company: string,
	title: string,
	nickname: string,
	middleName: string,
	nameSuffix: string,
	department: string,
	emailAddresses?: string[] | null | undefined,
	phoneNumbers?: string[] | null | undefined,
	socialIds?: Array<string | string[]> | null | undefined,
	addresses?: string[] | null | undefined,
	websites?: Array<string>,
	birthdayIso?: string | null | undefined,
	relatedPersons?: Array<string>,
	customDates?: Array<string>,
): Contact {
	let c = createTestEntity(ContactTypeRef)
	c._id = ["0", String(idCounter++)]
	c.firstName = firstName
	c.lastName = lastName

	if (emailAddresses) {
		for (const m of emailAddresses) {
			let a = createTestEntity(ContactMailAddressTypeRef)
			a.address = m
			a.type = ContactAddressType.WORK
			a.customTypeName = ""
			c.mailAddresses.push(a)
		}
	}

	if (phoneNumbers) {
		for (const m of phoneNumbers) {
			let a = createTestEntity(ContactPhoneNumberTypeRef)
			a.number = m
			a.type = ContactAddressType.WORK
			a.customTypeName = ""
			c.phoneNumbers.push(a)
		}
	}

	if (addresses) {
		for (const m of addresses) {
			let a = createTestEntity(ContactAddressTypeRef)
			a.address = m
			a.type = ContactAddressType.WORK
			a.customTypeName = ""
			c.addresses.push(a)
		}
	}

	if (socialIds) {
		for (const m of socialIds) {
			let a = createTestEntity(ContactSocialIdTypeRef)
			if (typeof m === "string") {
				a.socialId = m
				a.type = ContactSocialType.OTHER
			} else {
				a.socialId = m[0]
				a.type = m[1] || ContactSocialType.OTHER
			}
			a.customTypeName = ""
			c.socialIds.push(a)
		}
	}

	if (websites) {
		for (const website of websites) {
			let entity = createTestEntity(ContactWebsiteTypeRef)
			entity.url = website
			entity.type = ContactWebsiteType.OTHER
			c.websites.push(entity)
		}
	}

	if (relatedPersons) {
		for (const person of relatedPersons) {
			let entity = createTestEntity(ContactRelationshipTypeRef)
			entity.person = person
			entity.type = ContactRelationshipType.OTHER
			c.relationships.push(entity)
		}
	}

	if (customDates) {
		for (const date of customDates) {
			let entity = createTestEntity(ContactCustomDateTypeRef)
			entity.dateIso = date
			entity.type = ContactCustomDateType.OTHER
			c.customDate.push(entity)
		}
	}

	c.title = title
	c.comment = comment
	c.company = company
	c.nickname = nickname
	c.birthdayIso = birthdayIso ?? null
	c.middleName = middleName
	c.nameSuffix = nameSuffix
	c.department = department
	return c
}
