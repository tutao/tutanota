import { isNull, Nullable } from "./Utils"

/**
 * Metrics sum up of time periods
 */
class Sumup {
	public timeSum: number = 0
	public amount: number = 0

	constructor() {}

	add(time: number): void {
		this.timeSum += time
		this.amount++
	}
}

export class SingleTimeMeasurement {
	public category: Category
	public syncMetrics: SyncMetrics
	public start: number = performance.now()

	constructor(category: Category, syncMetrics: SyncMetrics) {
		this.category = category
		this.syncMetrics = syncMetrics
	}

	public endMeasurement(): void {
		const result = performance.now() - this.start
		this.syncMetrics.getSumup(this.category).add(result)
	}
}

export enum Category {
	Decrypt,
	LoadMultipleRest,
	LoadRest,
	ProvideMultipleDb,
	ProvideRangeDb,
	GetDb,
	PutDb,
	PutMultipleDb,
}

export class SyncMetrics {
	metrics: Map<Category, Sumup> = new Map()
	start: number = performance.now()

	constructor() {}

	beginMeasurement(category: Category): SingleTimeMeasurement {
		return new SingleTimeMeasurement(category, this)
	}

	getResults(): string {
		return `SYNC metrics
		Full sync:           ${roundAndFormat(performance.now() - this.start)}ms
		Decrypt:             ${this.formatResult(Category.Decrypt)}
		LoadMultiple REST:   ${this.formatResult(Category.LoadMultipleRest)}
		Load         REST:   ${this.formatResult(Category.LoadRest)}
		ProvideMultiple DB:  ${this.formatResult(Category.ProvideMultipleDb)}
		ProvideRange    DB:  ${this.formatResult(Category.ProvideRangeDb)}
		Get             DB:  ${this.formatResult(Category.GetDb)}
		Put             DB:  ${this.formatResult(Category.PutDb)}
		PutMultiple     DB:  ${this.formatResult(Category.PutMultipleDb)}
		`
	}

	getSumup(category: Category): Sumup {
		let measurement: Nullable<Sumup> = this.metrics.get(category) ?? null
		if (isNull(measurement)) {
			measurement = new Sumup()
			this.metrics.set(category, measurement)
		}
		return measurement
	}

	formatResult(category: Category): string {
		let sumup = this.getSumup(category)
		return `${roundAndFormat(sumup.timeSum)}ms | ${roundAndFormat(sumup.amount)}`
	}
}

function roundAndFormat(sum: number): string {
	return Math.round(sum).toString().padStart(6, " ")
}

export let syncMetrics: Nullable<SyncMetrics> = null

export function newSyncMetrics(): void {
	syncMetrics = new SyncMetrics()
}

export function purgeSyncMetrics(): void {
	syncMetrics = null
}
