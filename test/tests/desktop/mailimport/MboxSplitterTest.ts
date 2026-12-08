import o from "@tutao/otest"
import { splitMbox } from "../../../../src/applications/common/desktop/mailimport/MboxSplitter"

o.spec("MboxSplitter", function () {
	const split = (content: string) => splitMbox(Buffer.from(content)).map((mail) => mail.toString())

	o("splits mails at From lines", function () {
		const mails = split("From a@b.com Tue Nov 14 22:13:20 2023\nSubject: 1\n\nbody 1\n\nFrom c@d.com Tue Nov 14 22:13:20 2023\nSubject: 2\n\nbody 2\n")
		o(mails).deepEquals(["Subject: 1\n\nbody 1\n", "Subject: 2\n\nbody 2\n"])
	})

	o("does not split at From lines that do not follow an empty line", function () {
		const mails = split("From a@b.com Tue Nov 14 22:13:20 2023\nSubject: 1\n\nbody\nFrom here on\n")
		o(mails).deepEquals(["Subject: 1\n\nbody\nFrom here on\n"])
	})

	o("reverts the quoting of From lines in the body", function () {
		const mails = split("From a@b.com Tue Nov 14 22:13:20 2023\nSubject: 1\n\n>From me\n>>From you\n")
		o(mails).deepEquals(["Subject: 1\n\nFrom me\n>From you\n"])
	})

	o("returns nothing for a file that is not an mbox", function () {
		o(split("Subject: 1\n\nbody\n")).deepEquals([])
	})

	o("handles CRLF line endings", function () {
		const mails = split("From a@b.com Tue Nov 14 22:13:20 2023\r\nSubject: 1\r\n\r\nbody\r\n\r\nFrom c@d.com Tue Nov 14 22:13:20 2023\r\nSubject: 2\r\n")
		o(mails.length).equals(2)
	})
})
