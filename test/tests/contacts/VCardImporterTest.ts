import o from "@tutao/otest"

import { neverNull } from "../../../src/platform-kit/utils"
import { vCardFileToVCards, vCardListToContacts } from "../../../src/applications/mail-app/contacts/VCardImporter.js"
import en from "../../../src/ui/translations/en.js"
import { lang } from "../../../src/ui/utils/LanguageViewModel.js"
import { createContact, createContactAddress, createContactMailAddress, createContactPhoneNumber } from "@tutao/entities/tutanota"
import { ContactAddressType, ContactCustomDateType } from "../../../src/entities/tutanota/Utils"

o.spec("VCardImporterTest", function () {
	o.before(async function () {
		// @ts-ignore
		window.whitelabelCustomizations = null

		if (globalThis.isBrowserTest) {
			globalThis.TextDecoder = window.TextDecoder
		} else {
			// @ts-ignore
			globalThis.TextDecoder = (await import("node:util")).TextDecoder
		}

		lang.init(en)
	})
	o.test("testFileToVCards", function () {
		let str = `BEGIN:VCARD
VERSION:4.0
FN:proto type
N:type;proto;;;
ADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\nBerlin;;12345;Deutschland
END:VCARD

BEGIN:VCARD
VERSION:4.0
FN:Test Kontakt
N:Kontakt;Test;;;
ORG:Tuta
BDAY:2001-01-01
EMAIL;TYPE=WORK:k1576147@mvrht.net
TEL;TYPE=CELL,WORK:123456789
TEL;TYPE=VOICE,HOME:789456123
ADR;TYPE=WORK:;;Strasse 30, 67890 hamburg ;;;;
END:VCARD

`
		let expected = [
			`VERSION:4.0
FN:proto type
N:type;proto;;;
ADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\nBerlin;;12345;Deutschland`,
			`VERSION:4.0
FN:Test Kontakt
N:Kontakt;Test;;;
ORG:Tuta
BDAY:2001-01-01
EMAIL;TYPE=WORK:k1576147@mvrht.net
TEL;TYPE=CELL,WORK:123456789
TEL;TYPE=VOICE,HOME:789456123
ADR;TYPE=WORK:;;Strasse 30, 67890 hamburg ;;;;`,
		]
		//prepares for further usage --> removes Begin and End tag and pushes the content between those tags into an array
		o(vCardFileToVCards(str)!).deepEquals(expected)
	})
	o.test("testImportEmpty", function () {
		o(vCardFileToVCards("")).equals(null)
	})
	o.test("testImportWithoutLinefeed", function () {
		let str = `BEGIN:VCARD
VERSION:4.0
FN:proto type
N:type;proto;;;
ADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\nBerlin;;12345;Deutschlan
 d
END:VCARD
BEGIN:VCARD
VERSION:4.0
FN:Test Kontakt
N:Kontakt;Test;;;
ORG:Tuta
BDAY:2001-01-01
EMAIL;TYPE=WORK:k1576147@mvrht.net
TEL;TYPE=CELL,WORK:123456789
TEL;TYPE=VOICE,HOME:789456123
ADR;TYPE=WORK:;;Strasse 30, 67890 hamburg ;;;;
END:VCARD`
		let expected = [
			`VERSION:4.0
FN:proto type
N:type;proto;;;
ADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\nBerlin;;12345;Deutschland`,
			`VERSION:4.0
FN:Test Kontakt
N:Kontakt;Test;;;
ORG:Tuta
BDAY:2001-01-01
EMAIL;TYPE=WORK:k1576147@mvrht.net
TEL;TYPE=CELL,WORK:123456789
TEL;TYPE=VOICE,HOME:789456123
ADR;TYPE=WORK:;;Strasse 30, 67890 hamburg ;;;;`,
		]
		//Unfolding lines for content lines longer than 75 characters
		o(vCardFileToVCards(str)!).deepEquals(expected)
	})
	o.test("TestBEGIN:VCARDinFile", function () {
		let str = `BEGIN:VCARD
VERSION:4.0
FN:proto type
N:type;proto;;;
ADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\\nBerlin;;12345;Deutschland
END:VCARD

BEGIN:VCARD
VERSION:4.0
FN:Test Kontakt
N:Kontakt;Test;;;
ORG:Tuta
BDAY:2001-01-01
EMAIL;TYPE=WORK:k1576147@mvrht.net
TEL;TYPE=CELL,WORK:123456789
TEL;TYPE=VOICE,HOME:789456123
ADR;TYPE=WORK:;;Strasse 30\\, 67890 hamburg ;;;;
NOTE:BEGIN:VCARD\\n i Love VCARDS;
END:VCARD

`
		let expected = [
			`VERSION:4.0
FN:proto type
N:type;proto;;;
ADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\\nBerlin;;12345;Deutschland`,
			`VERSION:4.0
FN:Test Kontakt
N:Kontakt;Test;;;
ORG:Tuta
BDAY:2001-01-01
EMAIL;TYPE=WORK:k1576147@mvrht.net
TEL;TYPE=CELL,WORK:123456789
TEL;TYPE=VOICE,HOME:789456123
ADR;TYPE=WORK:;;Strasse 30\\, 67890 hamburg ;;;;
NOTE:BEGIN:VCARD\\n i Love VCARDS;`,
		]
		o(vCardFileToVCards(str)!).deepEquals(expected)
	})
	o.test("windowsLinebreaks", function () {
		let str =
			"BEGIN:VCARD\r\nVERSION:4.0\r\nFN:proto type\r\nN:type;proto;;;\r\nADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\\nBerlin;;12345;Deutschland\r\nEND:VCARD\r\n"
		let expected = [
			`VERSION:4.0
FN:proto type
N:type;proto;;;
ADR;TYPE=HOME,PREF:;;Humboldstrasse 5;\\nBerlin;;12345;Deutschland`,
		]
		o(vCardFileToVCards(str)!).deepEquals(expected)
	})
	o.test("testToContactNames", function () {
		const vcardData = ["N:Public\\\\;John\\;Quinlan;Lange;Mr.;Esq.\nBDAY:2016-09-09\nADR:Die Heide 81\\nBasche\nNOTE:Hello World\\nHier ist ein Umbruch"]
		const parsedContacts = vCardListToContacts(vcardData, "")
		const expectedContact = createContact({
			firstName: "John;Quinlan",
			lastName: "Public\\",
			role: "",
			company: "",
			oldBirthdayDate: null,
			comment: "Hello World\nHier ist ein Umbruch",
			presharedPassword: null,
			nickname: null,
			title: "Mr.",
			birthdayIso: "2016-09-09",
			middleName: "Lange",
			nameSuffix: "Esq.",
			phoneticFirst: null,
			phoneticMiddle: null,
			phoneticLast: null,
			department: null,
			mailAddresses: [],
			phoneNumbers: [],
			addresses: [
				createContactAddress({
					address: "Die Heide 81\nBasche",
					customTypeName: "",
					type: "2",
				}),
			],
			socialIds: [],
			oldBirthdayAggregate: null,
			photo: null,
			customDate: [],
			websites: [],
			relationships: [],
			messengerHandles: [],
			pronouns: [],
		})
		expectedContact._id = ["dummyContactListId", "dummyContactElementId0"]
		expectedContact._ownerGroup = ""
		o(parsedContacts).deepEquals([expectedContact])
	})
	o.test("testEmptyAddressElements", function () {
		const vcardData = ["N:Public\\\\;John\\;Quinlan;;Mr.;Esq.\nBDAY:2016-09-09\nADR:Die Heide 81;; ;;Basche"]
		const parsedContacts = vCardListToContacts(vcardData, "")
		const expectedContact = createContact({
			firstName: "John;Quinlan",
			lastName: "Public\\",
			role: "",
			company: "",
			oldBirthdayDate: null,
			comment: "",
			presharedPassword: null,
			nickname: null,
			title: "Mr.",
			birthdayIso: "2016-09-09",
			middleName: "",
			nameSuffix: "Esq.",
			phoneticFirst: null,
			phoneticMiddle: null,
			phoneticLast: null,
			department: null,
			mailAddresses: [],
			phoneNumbers: [],
			addresses: [
				createContactAddress({
					address: "Die Heide 81\nBasche",
					customTypeName: "",
					type: "2",
				}),
			],
			socialIds: [],
			oldBirthdayAggregate: null,
			photo: null,
			customDate: [],
			websites: [],
			relationships: [],
			messengerHandles: [],
			pronouns: [],
		})
		expectedContact._id = ["dummyContactListId", "dummyContactElementId0"]
		expectedContact._ownerGroup = ""
		o(parsedContacts).deepEquals([expectedContact])
	})

	o.test("testTooManySpaceElements", function () {
		const vcardData = ["N:Public\\\\; John\\; Quinlan;;Mr.    ;Esq.\nBDAY: 2016-09-09\nADR: Die Heide 81;;;; Basche"]
		const parsedContacts = vCardListToContacts(vcardData, "")
		const expectedContact = createContact({
			firstName: "John; Quinlan",
			lastName: "Public\\",
			role: "",
			company: "",
			oldBirthdayDate: null,
			comment: "",
			presharedPassword: null,
			nickname: null,
			title: "Mr.",
			birthdayIso: "2016-09-09",
			middleName: "",
			nameSuffix: "Esq.",
			phoneticFirst: null,
			phoneticMiddle: null,
			phoneticLast: null,
			department: null,
			mailAddresses: [],
			phoneNumbers: [],
			addresses: [
				createContactAddress({
					address: "Die Heide 81\nBasche",
					customTypeName: "",
					type: "2",
				}),
			],
			socialIds: [],
			oldBirthdayAggregate: null,
			photo: null,
			customDate: [],
			websites: [],
			relationships: [],
			messengerHandles: [],
			pronouns: [],
		})
		expectedContact._id = ["dummyContactListId", "dummyContactElementId0"]
		expectedContact._ownerGroup = ""
		o(parsedContacts).deepEquals([expectedContact])
	})

	o.test("testVCard4", function () {
		let aContent = "VERSION:4.0\nN:Public\\\\;John\\;Quinlan;;Mr.;Esq.\nBDAY:2016-09-09\nADR:Die Heide 81;Basche\nNOTE:Hello World\\nHier ist ein Umbruch"
		let a = `BEGIN:VCARD\n${aContent}\nEND:VCARD\n`
		let bContent = "version:4.0\nFN:John B"
		let b = `begin:vcard\n${bContent}\nend:vcard\n`
		o(vCardFileToVCards(a + b)).deepEquals([aContent, bContent])
	})
	o.test("testTypeInUserText", function () {
		const vcardContent = ["EMAIL;TYPE=WORK:HOME@mvrht.net\nADR;TYPE=WORK:Street;HOME;;\nTEL;TYPE=WORK:HOME01923825434"]
		const parsedContacts = vCardListToContacts(vcardContent, "")
		const expectedContact = createContact({
			firstName: "",
			lastName: "",
			role: "",
			company: "",
			oldBirthdayDate: null,
			comment: "",
			presharedPassword: null,
			nickname: null,
			title: null,
			birthdayIso: null,
			middleName: null,
			nameSuffix: null,
			phoneticFirst: null,
			phoneticMiddle: null,
			phoneticLast: null,
			department: null,
			mailAddresses: [
				createContactMailAddress({
					address: "HOME@mvrht.net",
					customTypeName: "",
					type: "1",
				}),
			],
			phoneNumbers: [
				createContactPhoneNumber({
					customTypeName: "",
					number: "HOME01923825434",
					type: "1",
				}),
			],
			addresses: [
				createContactAddress({
					address: "Street\nHOME",
					customTypeName: "",
					type: "1",
				}),
			],
			socialIds: [],
			oldBirthdayAggregate: null,
			photo: null,
			customDate: [],
			websites: [],
			relationships: [],
			messengerHandles: [],
			pronouns: [],
		})
		expectedContact._id = ["dummyContactListId", "dummyContactElementId0"]
		expectedContact._ownerGroup = ""
		o(parsedContacts[0]).deepEquals(expectedContact)
	})
	o.test("test vcard 4.0 date format", function () {
		let vcards = `BEGIN:VCARD
VERSION:4.0
BDAY:19540331
END:VCARD
BEGIN:VCARD
VERSION:4.0
BDAY:--0626
END:VCARD`
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].birthdayIso)).equals("1954-03-31")
		o(neverNull(contacts[1].birthdayIso)).equals("--06-26")
	})
	o.test("simple vcard 4.0 import with v4 date format", function () {
		let vcards = `BEGIN:VCARD
VERSION:4.0
BDAY:19540331
END:VCARD
BEGIN:VCARD
VERSION:4.0
BDAY:--0626
END:VCARD`
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].birthdayIso)).equals("1954-03-31")
		o(neverNull(contacts[1].birthdayIso)).equals("--06-26")
	})
	o.test("test import without year", function () {
		let vcards = `BEGIN:VCARD
VERSION:4.0
BDAY:1111-03-31
END:VCARD
BEGIN:VCARD
VERSION:4.0
BDAY:11110331
END:VCARD`
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].birthdayIso)).equals("--03-31")
		o(neverNull(contacts[1].birthdayIso)).equals("--03-31")
	})
	o.test("quoted printable utf-8 entirely encoded", function () {
		let vcards =
			"BEGIN:VCARD\n" +
			"VERSION:2.1\n" +
			"N:Mustermann;Max;;;\n" +
			"FN:Max Mustermann\n" +
			"ADR;HOME;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;;=54=65=73=74=73=74=72=61=C3=9F=65=20=34=32;;;;\n" +
			"END:VCARD"
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].addresses[0].address)).equals("Teststraße 42")
	})
	o.test("quoted printable utf-8 partially encoded", function () {
		let vcards =
			"BEGIN:VCARD\n" +
			"VERSION:2.1\n" +
			"N:Mustermann;Max;;;\n" +
			"FN:Max Mustermann\n" +
			"ADR;HOME;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;;Teststra=C3=9Fe 42;;;;\n" +
			"END:VCARD"
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].addresses[0].address)).equals("Teststraße 42")
	})
	o.test("base64 utf-8", function () {
		let vcards =
			"BEGIN:VCARD\n" +
			"VERSION:2.1\n" +
			"N:Mustermann;Max;;;\n" +
			"FN:Max Mustermann\n" +
			"ADR;HOME;CHARSET=UTF-8;ENCODING=BASE64:;;w4TDpMOkaGhtbQ==;;;;\n" +
			"END:VCARD"
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].addresses[0].address)).equals("Ääähhmm")
	})
	o.test("test with latin charset", function () {
		let vcards =
			"BEGIN:VCARD\n" +
			"VERSION:2.1\n" +
			"N:Mustermann;Max;;;\n" +
			"FN:Max Mustermann\n" +
			"ADR;HOME;CHARSET=ISO-8859-1;ENCODING=QUOTED-PRINTABLE:;;Rua das Na=E7=F5es;;;;\n" +
			"END:VCARD"
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].addresses[0].address)).equals("Rua das Nações")
	})
	o.test("test with no charset but encoding", function () {
		let vcards = "BEGIN:VCARD\n" + "VERSION:2.1\n" + "N;ENCODING=QUOTED-PRINTABLE:=4E;\n" + "END:VCARD\nD"
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o(neverNull(contacts[0].lastName)).equals("N")
	})
	o.test("base64 implicit utf-8", function () {
		let vcards =
			"BEGIN:VCARD\n" +
			"VERSION:2.1\n" +
			"N:Mustermann;Max;;;\n" +
			"FN:Max Mustermann\n" +
			"ADR;HOME;ENCODING=BASE64:;;w4TDpMOkaGhtbQ==;;;;\n" +
			"END:VCARD"
		let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vcards)), "")
		o.check(neverNull(contacts[0].addresses[0].address)).equals("Ääähhmm")
		o.check(contacts[0].addresses[0].type).equals(ContactAddressType.PRIVATE)
	})
	o.spec("protonmail exports are imported correctly", function () {
		o.test("protonmail v4.0 simple import", function () {
			let vCard =
				"BEGIN:VCARD\n" +
				"VERSION:4.0\n" +
				"PRODID;VALUE=TEXT:-//ProtonMail//ProtonMail vCard 1.0.0//EN\n" +
				"FN;PREF=1:johnsuser@test.tuta.com\n" +
				"UID:proton-autosave-19494094-e26d-4e59-b4fb-766afcf82fa5\n" +
				"ITEM1.EMAIL;PREF=1:johnsuser@test.tuta.com\n" +
				"END:VCARD"

			let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vCard)), "")
			o(contacts.length).equals(1)
			o(contacts[0].firstName).equals("johnsuser@test.tuta.com")
			o(contacts[0].lastName).equals("")
			o(contacts[0].nickname).equals(null)
			o(contacts[0].mailAddresses.length).equals(1)
			o(contacts[0].mailAddresses[0].address).equals("johnsuser@test.tuta.com")
		})
		o.test("protonmail v4.0 complicated import", function () {
			let vCard =
				"BEGIN:VCARD\n" +
				"VERSION:4.0\n" +
				"ADR;PREF=1:;;9 S 3 W;City;UT;;USA\n" +
				"NOTE:This is a note\n" +
				"TEL;PREF=1:8013194412\n" +
				"TEL;TYPE=cell;PREF=2:+49530112345\n" +
				"FN;PREF=1:Jane Test\n" +
				"ITEM1.EMAIL;PREF=1:jane.test@tutanota.de\n" +
				"UID:proton-web-3466d132-2347-2541-3375-391fc3423bf3\n" +
				"END:VCARD"

			let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vCard)), "")
			o(contacts.length).equals(1)
			o(contacts[0].firstName).equals("Jane Test")
			o(contacts[0].lastName).equals("")
			o(contacts[0].nickname).equals(null)
			o(contacts[0].mailAddresses.length).equals(1)
			o(contacts[0].mailAddresses[0].address).equals("jane.test@tutanota.de")
			o(contacts[0].phoneNumbers.length).equals(2)
			o(contacts[0].phoneNumbers[0].number).equals("8013194412")
			o(contacts[0].phoneNumbers[1].number).equals("+49530112345")
			o(contacts[0].comment).equals("This is a note")
		})
		o.test("More that two items import correctly", function () {
			const vCard = `BEGIN:VCARD
VERSION:4.0
FN:A A
N:A;A;;;
EMAIL;TYPE=INTERNET,HOME;PREF=1:aa@tutao.com
ITEM1.EMAIL;TYPE=HOME:custom@tuta.com
ITEM2.URL:tuta.com
ITEM3.URL:tuta.io
ITEM4.URL:tutanota.de
END:VCARD`

			let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vCard)), "")
			o(contacts.length).equals(1)
			o(contacts[0].mailAddresses.length).equals(2)
			o(contacts[0].mailAddresses[0].address).equals("aa@tutao.com")
			o(contacts[0].mailAddresses[0].type).equals(ContactAddressType.OTHER)
			o(contacts[0].mailAddresses[1].address).equals("custom@tuta.com")
			o(contacts[0].mailAddresses[1].type).equals(ContactAddressType.PRIVATE)
			o(contacts[0].websites.length).equals(3)
			o(contacts[0].websites[0].url).equals("tuta.com")
			o(contacts[0].websites[1].url).equals("tuta.io")
			o(contacts[0].websites[2].url).equals("tutanota.de")
		})
		o.test("Custom labels import correctly", function () {
			const vCard = `BEGIN:VCARD
VERSION:4.0
FN:A A
N:A;A;;;
EMAIL;TYPE=INTERNET,HOME;PREF=1:aa@tutao.com
ITEM1.EMAIL;TYPE=INTERNET:custom@tuta.com
ITEM1.X-ABLABEL:tztuz
ITEM2.URL:tuta.com
ITEM2.X-ABLABEL:HomePage
ITEM3.URL:tuta.io
ITEM3.X-ABLABEL:school
ITEM4.URL:tutanota.de
ITEM4.X-ABLABEL:Hidden
END:VCARD`

			let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vCard)), "")
			o(contacts.length).equals(1)
			o(contacts[0].mailAddresses.length).equals(2)
			o(contacts[0].mailAddresses[0].address).equals("aa@tutao.com")
			o(contacts[0].mailAddresses[0].type).equals(ContactAddressType.OTHER)
			o(contacts[0].mailAddresses[0].customTypeName).equals("")
			o(contacts[0].mailAddresses[1].address).equals("custom@tuta.com")
			o(contacts[0].mailAddresses[1].type).equals(ContactAddressType.CUSTOM)
			o(contacts[0].mailAddresses[1].customTypeName).equals("tztuz")
			o(contacts[0].websites.length).equals(3)
			o(contacts[0].websites[0].url).equals("tuta.com")
			o(contacts[0].websites[0].type).equals(ContactAddressType.CUSTOM)
			o(contacts[0].websites[0].customTypeName).equals("HomePage")
			o(contacts[0].websites[1].url).equals("tuta.io")
			o(contacts[0].websites[1].type).equals(ContactAddressType.CUSTOM)
			o(contacts[0].websites[1].customTypeName).equals("school")
			o(contacts[0].websites[2].url).equals("tutanota.de")
			o(contacts[0].websites[2].type).equals(ContactAddressType.CUSTOM)
			o(contacts[0].websites[2].customTypeName).equals("Hidden")
		})
		o.test("Anniversary gets imported", function () {
			const vCard = `BEGIN:VCARD
VERSION:4.0
FN:A A
N:A;A;;;
EMAIL;TYPE=INTERNET,HOME;PREF=1:aa@tutao.com
ANNIVERSARY;VALUE=DATE:--0822
END:VCARD`

			let contacts = vCardListToContacts(neverNull(vCardFileToVCards(vCard)), "")
			o(contacts.length).equals(1)
			o(contacts[0].customDate.length).equals(1)
			o(contacts[0].customDate[0].type).equals(ContactCustomDateType.ANNIVERSARY)
			o(contacts[0].customDate[0].dateIso).equals("--08-22")
		})
	})
})
