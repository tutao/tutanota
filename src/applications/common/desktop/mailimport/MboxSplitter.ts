const FROM_LINE = "From "

/**
 * Splits the content of an mbox file (mboxrd format) into the rfc822 sources of the mails.
 * A mail starts with a "From " line, which is only a separator if it is at the start of the file or follows an empty line.
 * The separator lines are not part of the mails and the quoting of "From " lines in the mail bodies (">From ") is reverted.
 */
export function splitMbox(content: Buffer): Buffer[] {
	const separatorLineStarts: number[] = []
	let lineStart = 0
	let previousLineEmpty = true
	while (lineStart < content.length) {
		let lineEnd = content.indexOf(0x0a, lineStart)
		if (lineEnd === -1) lineEnd = content.length
		if (previousLineEmpty && content.toString("latin1", lineStart, lineStart + FROM_LINE.length) === FROM_LINE) {
			separatorLineStarts.push(lineStart)
		}
		// \r\n line endings: a line with only \r is empty as well
		previousLineEmpty = lineEnd === lineStart || (lineEnd === lineStart + 1 && content[lineStart] === 0x0d)
		lineStart = lineEnd + 1
	}

	const mails: Buffer[] = []
	separatorLineStarts.forEach((separatorStart, index) => {
		const separatorEnd = content.indexOf(0x0a, separatorStart)
		if (separatorEnd === -1) return // a separator without a mail
		const isLast = index + 1 >= separatorLineStarts.length
		let mailEnd = isLast ? content.length : separatorLineStarts[index + 1]
		// the empty line in front of the next separator belongs to the separator
		if (!isLast && mailEnd > separatorEnd + 1 && content[mailEnd - 1] === 0x0a) mailEnd--
		if (!isLast && mailEnd > separatorEnd + 1 && content[mailEnd - 1] === 0x0d) mailEnd--
		const source = content.subarray(separatorEnd + 1, mailEnd)
		if (source.length > 0) {
			mails.push(unquoteFromLines(source))
		}
	})
	return mails
}

/** mboxrd quotes lines that start with any number of ">" followed by "From " by adding another ">" */
function unquoteFromLines(source: Buffer): Buffer {
	// latin1 maps each byte to one character so that converting back restores the bytes exactly
	const text = source.toString("latin1")
	const unquoted = text.replace(/^>(>*From )/gm, "$1")
	return unquoted === text ? source : Buffer.from(unquoted, "latin1")
}
