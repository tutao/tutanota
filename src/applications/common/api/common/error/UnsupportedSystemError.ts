//@bundleInto:common-min

import { TutanotaError } from "@tutao/app-env"

export class UnsupportedSystemError extends TutanotaError {
	constructor(m: string) {
		super("UnsupportedSystemError", m)
	}
}
