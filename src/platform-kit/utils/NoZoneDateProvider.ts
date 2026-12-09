import { ProgrammingError } from "@tutao/app-env"
import { DateProvider } from "./DateProvider"

export class NoZoneDateProvider implements DateProvider {
	constructor() {}
	now(): number {
		return Date.now()
	}

	timeZone(): string {
		throw new ProgrammingError("timeZone is not available in worker")
	}
}
