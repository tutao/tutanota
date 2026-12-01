import fs from "node:fs"
import path from "node:path"

const FROM_LINE = Buffer.from("From ")
const NEWLINE = 0x0a
const GT = 0x3e

/**
 * @return the path of the file with the mails if {@param mboxPath} is an mbox file or an Apple Mail export (a directory called x.mbox that contains a file "mbox"),
 * null otherwise.
 */
export function resolveMboxFile(mboxPath: string): string | null {
	if (!mboxPath.toLowerCase().endsWith(".mbox")) return null
	try {
		const stat = fs.statSync(mboxPath)
		if (stat.isFile()) return mboxPath
		const appleMbox = path.join(mboxPath, "mbox")
		return stat.isDirectory() && fs.statSync(appleMbox).isFile() ? appleMbox : null
	} catch (e) {
		return null
	}
}

/**
 * Reads the mails of an mbox file one by one, only one mail is held in memory at a time.
 *
 * A mail starts at a line that begins with "From " (the "From_" line, which is not part of the mail). In the mboxrd variant lines of the mail that
 * look like this are escaped with a ">" which is removed again here. The blank line that separates the mails is not part of the mail.
 * The bytes of the mail are not touched otherwise.
 */
export async function* readMboxMails(mboxFile: string): AsyncGenerator<Buffer> {
	let current: Buffer[] | null = null
	let pending: Buffer = Buffer.alloc(0)

	const handleLine = (line: Buffer): Buffer | null => {
		if (line.subarray(0, FROM_LINE.length).equals(FROM_LINE)) {
			const finished = current != null ? joinMail(current) : null
			current = []
			return finished
		}
		// text before the first "From_" line is not part of any mail
		if (current == null) return null
		current.push(unescapeFromLine(line))
		return null
	}

	for await (const chunk of fs.createReadStream(mboxFile)) {
		let data: Buffer = pending.length > 0 ? Buffer.concat([pending, chunk as Buffer]) : (chunk as Buffer)
		let start = 0
		let end: number
		while ((end = data.indexOf(NEWLINE, start)) !== -1) {
			const finished = handleLine(data.subarray(start, end + 1))
			if (finished != null) yield finished
			start = end + 1
		}
		pending = data.subarray(start)
	}
	if (pending.length > 0) {
		const finished = handleLine(pending)
		if (finished != null) yield finished
	}
	if (current != null) {
		const last = joinMail(current)
		if (last != null) yield last
	}
}

/** The number of mails in the file, without keeping them in memory. */
export async function countMboxMails(mboxFile: string): Promise<number> {
	let count = 0
	for await (const _ of readMboxMails(mboxFile)) {
		count++
	}
	return count
}

function joinMail(lines: Buffer[]): Buffer | null {
	const mail = Buffer.concat(lines)
	// drop the blank line that separates this mail from the next "From_" line, the mail keeps its own final line break
	let end = mail.length
	if (mail.subarray(end - 4).equals(Buffer.from("\r\n\r\n"))) end -= 2
	else if (mail.subarray(end - 2).equals(Buffer.from("\n\n"))) end -= 1
	return end > 0 ? mail.subarray(0, end) : null
}

/** ">From foo" and ">>From foo" are lines of the mail that were escaped by the mbox writer, see the mboxrd format. */
function unescapeFromLine(line: Buffer): Buffer {
	if (line[0] !== GT) return line
	let i = 0
	while (line[i] === GT) i++
	return line.subarray(i, i + FROM_LINE.length).equals(FROM_LINE) ? line.subarray(1) : line
}
