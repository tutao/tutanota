import o from "@tutao/otest"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { countMboxMails, readMboxMails, resolveMboxFile } from "../../../../src/applications/common/desktop/files/MboxReader.js"

o.spec("MboxReader", function () {
	let dir: string

	o.beforeEach(function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), "mbox-test-"))
	})
	o.afterEach(function () {
		fs.rmSync(dir, { recursive: true, force: true })
	})

	async function read(content: string): Promise<string[]> {
		const file = path.join(dir, "test.mbox")
		fs.writeFileSync(file, content)
		const mails: string[] = []
		for await (const mail of readMboxMails(file)) {
			mails.push(mail.toString("utf8"))
		}
		return mails
	}

	o.test("splits mails at From_ lines and drops the separator", async function () {
		const mails = await read("From a@b.c Fri Feb  2 20:57:39 2024\nSubject: one\n\nbody 1\n\nFrom d@e.f Fri Feb  2 20:58:39 2024\nSubject: two\n\nbody 2\n")
		o.check(mails).deepEquals(["Subject: one\n\nbody 1\n", "Subject: two\n\nbody 2\n"])
	})

	o.test("keeps CRLF line breaks", async function () {
		const mails = await read("From a@b.c x\r\nSubject: one\r\n\r\nbody 1\r\n\r\nFrom d@e.f x\r\nSubject: two\r\n\r\nbody 2\r\n")
		o.check(mails).deepEquals(["Subject: one\r\n\r\nbody 1\r\n", "Subject: two\r\n\r\nbody 2\r\n"])
	})

	o.test("unescapes mboxrd From lines in the body", async function () {
		const mails = await read("From a@b.c x\nSubject: one\n\n>From here\n>>From there\n>Fromage\n")
		o.check(mails).deepEquals(["Subject: one\n\nFrom here\n>From there\n>Fromage\n"])
	})

	o.test("ignores text before the first From_ line and handles empty files", async function () {
		o.check(await read("garbage\nFrom a@b.c x\nSubject: one\n\nbody\n")).deepEquals(["Subject: one\n\nbody\n"])
		o.check(await read("")).deepEquals([])
	})

	o.test("counts the mails", async function () {
		const file = path.join(dir, "count.mbox")
		fs.writeFileSync(file, "From a x\nSubject: 1\n\nb\n\nFrom b x\nSubject: 2\n\nb\n\nFrom c x\nSubject: 3\n\nb\n")
		o.check(await countMboxMails(file)).equals(3)
	})

	o.test("resolveMboxFile accepts files and Apple Mail export directories", function () {
		const file = path.join(dir, "a.mbox")
		fs.writeFileSync(file, "")
		const appleDir = path.join(dir, "b.mbox")
		fs.mkdirSync(appleDir)
		fs.writeFileSync(path.join(appleDir, "mbox"), "")
		const emptyDir = path.join(dir, "c.mbox")
		fs.mkdirSync(emptyDir)
		o.check(resolveMboxFile(file)).equals(file)
		o.check(resolveMboxFile(appleDir)).equals(path.join(appleDir, "mbox"))
		o.check(resolveMboxFile(emptyDir)).equals(null)
		o.check(resolveMboxFile(path.join(dir, "x.eml"))).equals(null)
	})
})
