//@bundleInto:common-min

import { TutanotaError } from "./TutanotaError"

export class SQLError extends TutanotaError {
	constructor(message: string) {
		super("SQLError", message, null)
	}
}
