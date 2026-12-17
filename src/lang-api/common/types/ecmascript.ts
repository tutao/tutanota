import { Tuple } from "./primitives"
import { downcast } from "../functional"

export const TsMath = {
	pow(base: number, raise: number): number {
		return Math.pow(base, raise)
	},
}

export type TimeoutId = ReturnType<typeof setTimeout>
export class TsRecord {
	public static empty<K extends string | number, V>(): Record<K, V> {
		return downcast<Record<K, V>>({})
	}
}
export const TsDate = Date

export const TsObject = {
	keys(obj: any): Array<string> {
		return Object.keys(obj)
	},

	freeze<T>(obj: T): Readonly<T> {
		return Object.freeze(obj)
	},

	/**
	 * @deprecated Cannot replicate behaviour of Object.assign in kotlin's & swift's langApi
	 */
	assign: null,
}

export const TsJson = {
	stringify<T>(obj: T): string {
		return JSON.stringify(obj)
	},

	parse<T = any>(jsonString: string): T {
		return JSON.parse(jsonString)
	},
}

function tsStructuredClone<T>(arg: T): T {
	return structuredClone(arg)
}

export type TsIterable<T> = Iterable<T, T, T>

export interface TsIterator<T> {
	next(): IteratorResult<T, T>
}

export const TsIterable = {
	fromArray<T>(array: ReadonlyArray<T>): TsIterable<T> {
		return array.values()
	},
	fromMap<K, V>(map: ReadonlyMap<K, V>): TsIterable<Tuple<K, V>> {
		return map.entries()
	},
}

export const IteratorUtils = {
	fromIterable<T>(iterable: TsIterable<T>): TsIterator<T> {
		return iterable[Symbol.iterator]()
	},
}

export type RecordKey = string | number

export { tsStructuredClone as structuredClone }
