import { Tuple } from "./primitives"
import { Nullable } from "./utility"

export const TsMath = {
	pow(base: number, raise: number): number {
		return Math.pow(base, raise)
	},
}

export type TimeoutId = ReturnType<typeof setTimeout>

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

export class Url {
	public readonly port: Nullable<Readonly<string>>
	public readonly hostname: Readonly<string>
	public readonly protocol: Readonly<string>

	constructor(urlString: string) {
		const url = new URL(urlString)
		this.port = url.port
		this.protocol = url.protocol
		this.hostname = url.hostname
	}
}

export { tsStructuredClone as structuredClone }
