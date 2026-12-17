/**
 * modified deepEquals from ospec is only needed as long as we use custom classes (TypeRef) and Date is not properly handled
 */
import { RecordKey, TypeChecks } from "@tutao/lang-api"
import { DeepEquals } from "./Utils"
import { mapEquals } from "./CollectionUtils"

/**
 * @TTranspileIgnore as we use bunch of any type here
 */
export function deepEqual(a: any, b: any): boolean {
	if (a === b) return true
	if (xor(TypeChecks.isStrictlyNull(a), TypeChecks.isStrictlyNull(b)) || xor(TypeChecks.isStrictlyUndefined(a), TypeChecks.isStrictlyUndefined(b))) {
		return false
	}

	if (TypeChecks.isObject(a) && TypeChecks.isObject(b)) {
		const aIsArgs = isArguments(a),
			bIsArgs = isArguments(b)

		if (a.length === b.length && ((a instanceof Array && b instanceof Array) || (aIsArgs && bIsArgs))) {
			const aKeys = Object.getOwnPropertyNames(a),
				bKeys = Object.getOwnPropertyNames(b)
			if (aKeys.length !== bKeys.length) return false

			for (let i = 0; i < aKeys.length; i++) {
				if (!hasOwn.call(b, aKeys[i]) || !deepEqual(a[aKeys[i]], b[aKeys[i]])) return false
			}

			return true
		}

		if (a instanceof Uint8Array && b instanceof Uint8Array) {
			if (a.length !== b.length) return false
			for (let i = 0; i < a.length; i++) {
				if (a[i] !== b[i]) return false
			}

			return true
		}

		if (a instanceof Date && b instanceof Date) {
			return a.getTime() === b.getTime()
		}

		if (a instanceof Map && b instanceof Map) {
			return mapEquals(a, b, (v1, v2) => deepEqual(v1, v2))
		}

		// See: DeepEquals interface
		if (TypeChecks.isFunction((a as DeepEquals).deepEquals) && TypeChecks.isFunction((b as DeepEquals).deepEquals)) {
			return a.deepEquals(b)
		}

		if (a instanceof Object && b instanceof Object && !aIsArgs && !bIsArgs) {
			return compareRecords(a, b, deepEqual)
		}

		// @ts-ignore: we would need to include all @types/node for this to work or import it explicitly. Should probably be rewritten for all typed arrays.
		if (TypeChecks.isFunction(Buffer) && a instanceof Buffer && b instanceof Buffer) {
			for (let i = 0; i < a.length; i++) {
				if (a[i] !== b[i]) return false
			}

			return true
		}

		if (a.valueOf() === b.valueOf()) return true
	}

	return false
}

/**
 * @TTranspileIgnore
 * is only used by deepEquals, no way we are transpiling that
 * and TypeMapper. But in TypeMapper it's much better if we have
 * a typed value to represent json, then we wont need this
 */
export function compareRecords<K extends RecordKey, V>(
	firstRecord: Record<NonNullable<K>, V>,
	secondRecord: Record<NonNullable<K>, V>,
	comparator: (v1: V, v2: V) => boolean,
): boolean {
	for (let i in firstRecord) {
		if (!(i in secondRecord) || !comparator(firstRecord[i], secondRecord[i])) return false
	}

	for (let i in secondRecord) {
		if (!(i in firstRecord)) return false
	}

	return true
}

function xor(a: boolean, b: boolean): boolean {
	const aBool = !!a
	const bBool = !!b
	return (aBool && !bBool) || (bBool && !aBool)
}

/**
 * @TTranspileIgnore
 */
function isArguments(a: any): boolean {
	if ("callee" in a) {
		for (let i in a) if (i === "callee") return false

		return true
	}
	return false
}

const hasOwn = Object.hasOwnProperty
