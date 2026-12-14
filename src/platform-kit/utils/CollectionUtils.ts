import { identity, isNotNull, isNull, Nullable } from "./Utils.js"

/**
 * Everything that is in both array1 and array2
 * This is a naive implementation, don't use it on large inputs
 */
export function intersection<T>(set1: Set<T>, set2: Set<T>): Set<T> {
	return new Set(Array.from(set1).filter((item) => set2.has(item)))
}

export function setEquals<T>(set1: ReadonlySet<T>, set2: ReadonlySet<T>): boolean {
	if (set1.size !== set2.size) {
		return false
	}
	for (let item of set1) {
		if (!set2.has(item)) {
			return false
		}
	}
	return true
}

export function mapEquals<K, V>(
	firstMap: ReadonlyMap<NonNullable<K>, V>,
	secondMap: ReadonlyMap<NonNullable<K>, V>,
	compareFn: (v1: V, v2: V) => boolean,
): boolean {
	if (firstMap.size !== secondMap.size) {
		return false
	}
	for (const key of firstMap.keys()) {
		if (!secondMap.has(key)) {
			return false
		}

		const firstValue = firstMap.get(key) ?? null
		const secondValue = secondMap.get(key) ?? null
		if (isNull(firstValue) && isNull(secondValue)) {
			// two nulls are equals, continue
		} else if (isNotNull(firstValue) && isNotNull(secondValue) && compareFn(firstValue, secondValue)) {
			// they are same, continue to next value
		} else {
			return false
		}
	}
	return true
}

export function setMap<T, R>(set: ReadonlySet<T>, mapper: (item: T) => R): Set<R> {
	const result: Set<R> = new Set()
	for (const item of set) {
		result.add(mapper(item))
	}
	return result
}

export function min<T extends Iterable<number>>(set: T): Nullable<number> {
	return minBy(set, identity)
}

export type MinByResult<T> = { item: T; value: number }
export type MaxByResult<T> = { item: T; value: number }

export function minBy<E, T extends Iterable<E>>(collection: T, selector: (item: E) => number): Nullable<E> {
	let min: Nullable<MinByResult<E>> = null
	for (const item of collection) {
		const value = selector(item)
		if (isNull(min) || value < min.value) {
			min = { item, value }
		}
	}
	return min?.item ?? null
}

export function max<T extends Iterable<number>>(set: T): Nullable<number> {
	return maxBy(set, identity)
}

export function maxBy<E, T extends Iterable<E>>(collection: T, selector: (item: E) => number): Nullable<E> {
	let max: Nullable<MaxByResult<E>> = null
	for (const item of collection) {
		const value = selector(item)
		if (isNull(max) || value > max.value) {
			max = { item, value }
		}
	}
	return max?.item ?? null
}

export function setAddAll<T>(set: Set<T>, toAdd: Iterable<T>): void {
	for (const item of toAdd) {
		set.add(item)
	}
}

/**
 * Returns an element of the {@param collection} if it satisfies {@param selector} or {@code null} otherwise.
 */
export function findBy<T>(collection: Iterable<T>, selector: (item: T) => boolean): Nullable<T> {
	for (const item of collection) {
		if (selector(item)) {
			return item
		}
	}
	return null
}

export function mapWith<K, V>(map: ReadonlyMap<K, V>, key: K, value: V): Map<K, V> {
	const newMap = new Map(map)
	newMap.set(key, value)
	return newMap
}

export function mapWithout<K, V>(map: ReadonlyMap<K, V>, key: K): Map<K, V> {
	const newMap = new Map(map)
	newMap.delete(key)
	return newMap
}

export type TrisectionResult<T> = {
	kept: Array<T>
	added: Array<T>
	deleted: Array<T>
}

/**
 * diff two maps by keys
 * @param before the map that's considered the old contents
 * @param after the map that's representing the current contents.
 * @returns arrays containing the kept, added, and deleted values.
 */
export function trisectingDiff<K, V>(before: ReadonlyMap<K, V>, after: ReadonlyMap<K, V>): TrisectionResult<V> {
	const kept: Array<V> = []
	const added: Array<V> = []
	const deleted: Array<V> = []

	const beforeScratch = new Map(before)
	const afterScratch = new Map(after)

	for (const keyAndValue of beforeScratch.entries()) {
		const [k, v] = keyAndValue
		beforeScratch.delete(k)
		if (afterScratch.has(k)) {
			afterScratch.delete(k)
			kept.push(v)
		} else {
			deleted.push(v)
		}
	}

	for (const v of afterScratch.values()) {
		added.push(v)
	}

	return { kept, added, deleted }
}

/**
 * return a new set containing every item from {@param set1} that isn't in {@param set2}
 */
export function setDifference<T>(set1: ReadonlySet<T>, set2: ReadonlySet<T>): Set<T> {
	const result: Set<T> = new Set()
	for (const item of set1) {
		if (!set2.has(item)) {
			result.add(item)
		}
	}
	return result
}

/**
 * Count a sum of all numbers in {@param collection}
 */
export function collectionSum(collection: Iterable<number>): number {
	let sum = 0
	for (const item of collection) {
		sum += item
	}
	return sum
}

/**
 * Return a new collection with only unique members of {@param collection} when mapping each via {@param discriminator}
 */
export function collectionUniqueBy<T>(collection: Iterable<T>, discriminator: (item: T) => string): ArrayIterator<T> {
	const map: Map<string, T> = new Map()
	for (const item of collection) {
		map.set(discriminator(item), item)
	}
	return map.values()
}
