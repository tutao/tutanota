import { assert, downcast, isNotNull, Nullable, Tuple, TypeChecks } from "@tutao/lang-api"

export {
	TypeChecks,
	isNotNull,
	isNull,
	assert,
	assertNotNull,
	assertNull,
	assertNotNaN,
	assertNonNull,
	neverNull,
	downcast,
	lazy,
	lazyAsync,
	Thunk,
	Nullable,
} from "@tutao/lang-api"

export async function asyncFind<T>(array: ReadonlyArray<T>, finder: (item: T, index: number, arrayLength: number) => Promise<boolean>): Promise<Nullable<T>> {
	for (let i = 0; i < array.length; i++) {
		const item = array[i]

		if (await finder(item, i, array.length)) {
			return item
		}
	}

	return null
}

export async function asyncFindAndMap<T, R>(
	array: ReadonlyArray<T>,
	finder: (item: T, index: number, arrayLength: number) => Promise<Nullable<R>>,
): Promise<Nullable<R>> {
	for (let i = 0; i < array.length; i++) {
		const item = array[i]
		const mapped = await finder(item, i, array.length)
		if (isNotNull(mapped)) {
			return mapped
		}
	}

	return null
}

/**
 * Calls an executor function for slices of nbrOfElementsInGroup items of the given array until the executor function returns false.
 */
export async function executeInGroups<T>(
	array: ReadonlyArray<T>,
	nbrOfElementsInGroup: number,
	executor: (items: ReadonlyArray<T>) => Promise<boolean>,
): Promise<void> {
	if (array.length > 0) {
		let nextSlice = Math.min(array.length, nbrOfElementsInGroup)
		return executor(array.slice(0, nextSlice)).then((doContinue) => {
			if (doContinue) {
				return executeInGroups(array.slice(nextSlice), nbrOfElementsInGroup, executor)
			}
		})
	} else {
		return Promise.resolve()
	}
}

export type Callback<T> = (arg: T) => void

/**
 * accept a function taking exactly one argument and returning nothing and return a version of it
 * that will call the original function on the first call and ignore any further calls.
 * @param fn a function taking one argument and returning nothing
 */
export function makeSingleUse<T>(fn: Callback<T>): Callback<T> {
	let called = false
	return (arg) => {
		if (!called) {
			called = true
			fn(arg)
		}
	}
}

/**
 * Function which returns what was passed into it
 */
export function identity<T>(t: T): T {
	return t
}

/**
 * Function which does nothing.
 */
export function noOp(): void {}

export function randomIntFromInterval(min: number, max: number): number {
	return Math.floor(Math.random() * (max - min + 1) + min)
}

export interface DeepEquals {
	deepEquals(other: this): boolean
}

/**
 * Disallow set, delete and clear on Map.
 * Important: It is *not* a deep freeze.
 * @param myMap
 * @return {unknown}
 */
export function freezeMap<K, V>(myMap: ReadonlyMap<K, V>): ReadonlyMap<K, V> {
	function mapSet(key: K, value: V): Map<K, V> {
		throw new Error("Can't add property " + key + ", map is not extensible")
	}

	function mapDelete(key: K): boolean {
		throw new Error("Can't delete property " + key + ", map is frozen")
	}

	function mapClear(): void {
		throw new Error("Can't clear map, map is frozen")
	}

	const anyMap: Map<K, V> = downcast(myMap)
	anyMap.set = mapSet
	anyMap.delete = mapDelete
	anyMap.clear = mapClear
	Object.freeze(anyMap)
	return anyMap
}

export function addressDomain(senderAddress: string): string {
	return senderAddress.slice(senderAddress.lastIndexOf("@") + 1)
}

/**
 * Ignores the fact that Object.keys returns also not owned properties.
 */
export function typedKeys<K extends string, V>(obj: Record<K, V>): Array<K> {
	return downcast(Object.keys(obj))
}

/**
 * Ignores the fact that Object.keys returns also not owned properties.
 */
export function typedEntries<K extends string, V>(obj: Record<K, V>): Array<Tuple<K, V>> {
	return downcast(Object.entries(obj))
}

/**
 * Ignores the fact that Object.keys returns also not owned properties.
 */
export function typedValues<K extends string, V>(obj: Record<K, V>): Array<V> {
	return downcast(Object.values(obj))
}

/**
 * Stricter version of parseInt() from MDN. parseInt() allows some arbitrary characters at the end of the string.
 * Returns NaN in case there's anything non-number in the string.
 */
export function filterInt(value: string): number {
	if (/^\d+$/.test(value)) {
		return parseInt(value, 10)
	} else {
		return NaN
	}
}

export function nanToNull(number: number): Nullable<number> {
	if (isNaN(number)) {
		return null
	} else {
		return number
	}
}

interface Positioned {
	x: number
	y: number
}

interface Sized {
	top: number
	left: number
	bottom: number
	right: number
}

export function insideRect(point: Positioned, rect: Sized): boolean {
	return point.x >= rect.left && point.x < rect.right && point.y >= rect.top && point.y < rect.bottom
}

/**
 * If val is non null, returns the result of val passed to action, else null
 */
export function mapNullable<T, U>(val: Nullable<T>, action: (arg0: NonNullable<T>) => Nullable<U>): Nullable<U> {
	if (isNotNull(val)) {
		const result = action(val)

		if (isNotNull(result)) {
			return result
		}
	}

	return null
}

/**
 * @TTranspileIgnore is only used from SqlValue,
 * But SqlValue should no longer be represented by record but by a Map<> or something more strongly typed
 */
export function mapObject<V, R>(mapper: (arg0: V) => R, obj: Record<string, V>): Record<string, R> {
	const newObj: Record<string, R> = {}

	for (const keyAndValue of Object.entries(obj)) {
		const [key, value] = keyAndValue
		newObj[key] = mapper(value)
	}

	return newObj
}

/**
 * Run jobs with defined max parallelism.
 */
export class BoundedExecutor<T> {
	private runningJobsCount: number = 0
	private currentJob: Nullable<Promise<T>> = null

	constructor(private readonly maxParallelJobs: number) {
		assert(this.maxParallelJobs > 1, "You probably don't need BoundedExecutor if maxParallelJobs is 1")
	}

	async run(job: () => Promise<T>): Promise<T> {
		while (this.runningJobsCount === this.maxParallelJobs) {
			await this.currentJob
		}
		this.runningJobsCount++

		try {
			const jobResult = job()
			this.currentJob = jobResult
			return await jobResult
		} finally {
			this.runningJobsCount--
		}
	}
}

export function assertValidURL(url: string): Nullable<URL> {
	try {
		return new URL(url)
	} catch (e) {
		return null
	}
}

/**
 * Excessive resizing of an observed element can result in one or more resize events being deferred to the next render cycle.
 * When this happens, the browser sends a `ResizeObserver loop completed with undelivered notifications` error.
 * To avoid this, we handle resize events in a `requestAnimationFrame` making sure to cancel any pending requests
 */
export function createResizeObserver(cb: ResizeObserverCallback): ResizeObserver {
	let afRequestId: Nullable<number> = null

	return new ResizeObserver((entries, observer) => {
		if (isNotNull(afRequestId)) {
			cancelAnimationFrame(afRequestId)
		}
		afRequestId = requestAnimationFrame(() => {
			cb(entries, observer)
		})
	})
}

export function isSessionStorageAvailable(): boolean {
	try {
		return TypeChecks.hasProperty("sessionStorage") && isNotNull(sessionStorage)
	} catch (e) {
		return false
	}
}

export function isAsciiChar(char: string): boolean {
	return char.charCodeAt(0) <= 0x7f
}
