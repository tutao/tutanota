import { isNull, Nullable } from "@tutao/lang-api"

/**
 * return a list of words contained in a text, lowercased.
 * @param text
 */
export function tokenize(text: Nullable<string>): Array<string> {
	if (isNull(text)) return []
	let currentWord: Array<string> = []
	let words: Array<string> = []

	for (let i = 0; i < text.length; i++) {
		let currentChar = text.charAt(i)

		if (END_OF_WORD_CHARS.has(currentChar)) {
			addCurrentWord(currentWord, words)
			currentWord = []
		} else {
			currentWord.push(currentChar)
		}
	}

	addCurrentWord(currentWord, words)
	return words
}

const END_OF_WORD_CHARS: Set<string> = new Set([
	" ",
	"\n",
	"\r",
	"\t",
	"\x0B",
	"\f",
	".",
	",",
	":",
	";",
	"!",
	"?",
	"&",
	'"',
	"<",
	">",
	"-",
	"+",
	"=",
	"(",
	")",
	"[",
	"]",
	"{",
	"}",
	"/",
	"\\",
	"^",
	"_",
	"`",
	"~",
	"|",
	"@",
])
function addCurrentWord(currentWord: Array<string>, words: Array<string>): void {
	while (currentWord.length > 0 && currentWord[0] === "'") {
		currentWord.shift()
	}

	while (currentWord.length > 0 && currentWord[currentWord.length - 1] === "'") {
		currentWord.pop()
	}

	if (currentWord.length > 0) {
		words.push(currentWord.join("").toLowerCase())
	}
}
