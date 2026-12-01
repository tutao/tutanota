import o from "@tutao/otest"
import { partitionEmlFiles } from "../../../src/applications/mail-app/mail/view/EmlImport.js"

function file(name: string, type: string) {
	return { name, type }
}

o.spec("EmlImport", () => {
	o.test("splits eml files from other files", () => {
		const eml = file("mail.eml", "message/rfc822")
		const noType = file("Mail.EML", "")
		const jpg = file("a.jpg", "image/jpeg")
		const { eml: emls, other } = partitionEmlFiles([eml, jpg, noType])
		o.check(emls).deepEquals([eml, noType])
		o.check(other).deepEquals([jpg])
	})

	o.test("only non-eml files", () => {
		const { eml, other } = partitionEmlFiles([file("a.csv", "text/csv")])
		o.check(eml).deepEquals([])
		o.check(other.length).equals(1)
	})
})
