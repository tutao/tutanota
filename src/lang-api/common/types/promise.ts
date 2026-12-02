import { Nullable } from "./utility"

const TRACE_UNRESOLVED_PROMISE: boolean = false
/**
 * Factory method to allow tracing unresolved promises.
 */
export function newPromise<T>(executor: (resolve: (value: T) => void, reject: (reason?: any) => void) => void, tag?: string): Promise<T> {
	const promise = new Promise<T>((resolve, reject) => {
		executor(resolve, reject)
	})

	// only to be enabled for local debugging purposes
	// eslint-disable-next-line no-unreachable
	if (TRACE_UNRESOLVED_PROMISE) {
		traceUnresolvedPromises(promise, tag)
	}

	return promise
}

function traceUnresolvedPromises<T>(promise: Promise<T>, tag: Nullable<string> = null): void {
	let pending = true
	promise.then(
		() => (pending = false),
		() => (pending = false),
	)
	// beware: tracing stacks might change timings in a way that you are not able to trace down deadlocks anymore
	// const stack = new Error().stack
	const stack = ""
	setTimeout(() => {
		if (pending) {
			console.trace(">>> Programming error: Promise not done after 60s", tag, stack)
		}
	}, 60000)
}
