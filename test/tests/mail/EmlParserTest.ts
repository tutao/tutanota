import o from "@tutao/otest"
import { NativeEmlParser, UnsupportedEmlParser } from "../../../src/applications/mail-app/mail/model/EmlParser.js"
import { createDataFile } from "../../../src/applications/common/api/worker/utils/DataFile.js"
import type { ParsedEml } from "../../../src/app-kit/native-bridge/common/generatedipc/types/index-desktop.js"
import type { HtmlSanitizer } from "../../../src/applications/common/misc/HtmlSanitizer.js"

o.spec("EmlParser", () => {
	o.spec("UnsupportedEmlParser", () => {
		o.test("is not supported and rejects", async () => {
			const parser = new UnsupportedEmlParser()
			o.check(parser.isSupported()).equals(false)
			await o.check(() => parser.parse(createDataFile("a.eml", "message/rfc822", new Uint8Array()))).asyncThrows(Error)
		})
	})

	o.spec("NativeEmlParser", () => {
		const sanitizer = {
			sanitizeHTML: (html: string, config: { blockExternalContent: boolean }) => ({
				html: `sanitized(${html})`,
				blockedExternalContent: 0,
			}),
		} as unknown as HtmlSanitizer

		const parsed: ParsedEml = {
			subject: "Hello",
			body: "<p>Hi</p>",
			headers: "Subject: Hello",
			date: 60_000,
			from: [{ mailAddress: "alice@example.com", name: "Alice" }],
			to: [{ mailAddress: "bob@example.com", name: "" }],
			cc: [],
			bcc: [],
			replyTo: [],
			attachments: [{ fileName: "a.csv", mimeType: "text/csv", contentId: null, content: new Uint8Array([1, 2, 3]) }],
		}

		o.test("passes the file content to the native side and maps the result", async () => {
			let received = undefined as Uint8Array | undefined
			const facade = {
				parseEml: async (content: Uint8Array<ArrayBuffer>) => {
					received = content
					return parsed
				},
			}
			const content = new Uint8Array([4, 5, 6])
			const parser = new NativeEmlParser(facade, () => Promise.resolve(sanitizer))

			const result = await parser.parse(createDataFile("a.eml", "message/rfc822", content))

			o.check(parser.isSupported()).equals(true)
			o.check(received).equals(content)
			o.check(result.subject).equals("Hello")
			o.check(result.body).equals("sanitized(<p>Hi</p>)")
			o.check(result.date?.getTime()).equals(60_000)
			o.check(result.from).deepEquals([{ address: "alice@example.com", name: "Alice" }])
			o.check(result.to).deepEquals([{ address: "bob@example.com", name: undefined }])
			o.check(result.attachments.length).equals(1)
			o.check(result.attachments[0].name).equals("a.csv")
			o.check(result.attachments[0].size).equals(3)
			o.check(result.attachments[0].cid).equals(undefined)
		})

		o.test("external content is blocked by default and can be shown", async () => {
			const withImages = {
				sanitizeHTML: (html: string, config: { blockExternalContent: boolean }) => ({
					html: config.blockExternalContent ? "blocked" : "unblocked",
					blockedExternalContent: config.blockExternalContent ? 1 : 0,
				}),
			} as unknown as HtmlSanitizer
			const parser = new NativeEmlParser({ parseEml: async () => parsed }, () => Promise.resolve(withImages))

			const result = await parser.parse(createDataFile("a.eml", "message/rfc822", new Uint8Array()))

			o.check(result.body).equals("blocked")
			o.check(result.bodyWithExternalContent).equals("unblocked")
			o.check(result.hasExternalContent).equals(true)
		})

		o.test("a mail without external content", async () => {
			const parser = new NativeEmlParser({ parseEml: async () => parsed }, () => Promise.resolve(sanitizer))

			const result = await parser.parse(createDataFile("a.eml", "message/rfc822", new Uint8Array()))

			o.check(result.hasExternalContent).equals(false)
			o.check(result.bodyWithExternalContent).equals(result.body)
		})

		o.test("a mail without a date has no date", async () => {
			const facade = { parseEml: async () => ({ ...parsed, date: null }) }
			const parser = new NativeEmlParser(facade, () => Promise.resolve(sanitizer))

			const result = await parser.parse(createDataFile("a.eml", "message/rfc822", new Uint8Array()))

			o.check(result.date).equals(null)
		})
	})
})
