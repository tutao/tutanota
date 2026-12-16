import { assertNotNull, downcast, isNotNull, isNull, newPromise, Nullable, TimeoutId } from "@tutao/lang-api"

export { promiseMap as promiseMap } from "./PromiseMap.js"

export async function delay(ms: number): Promise<void> {
	if (Number.isNaN(ms) || ms < 0) {
		throw new Error(`Invalid delay: ${ms}`)
	}
	return new Promise((resolve) => {
		setTimeout(resolve, ms)
	})
}

/**
 * Forces long-running microtasks to yield to the queued macrotasks after some time.
 *
 * We need to do this, because the task queue will stall if the microtask queue never clears.
 *
 * For example, if a Promise queues other promises that immediately resolve (and add more immediately resolving/resolved
 * promises - this can be recursively or in a long-running loop), it will just keep adding tasks to the end.
 *
 * If the macrotask queue is stalled, other events (websocket, sleep detection, user events, etc.) won't be handled.
 *
 * This class works by forcing microtasks that await {@link MicrotaskBouncer#bounce} to wait for a new macrotask once
 * the maximum allotted time is reached.
 *
 * See https://developer.mozilla.org/en-US/docs/Web/API/HTML_DOM_API/Microtask_guide
 */
export class MicrotaskBouncer {
	private evictTimestamp: Nullable<number> = null

	// Next macrotask that the microtasks are allowed to run in.
	private nextMacrotaskPromise: Nullable<Promise<void>> = null

	/**
	 * Create a new bouncer
	 * @param maxTimeMillis maximum time in milliseconds; this should be a small number (i.e. 100 ms)
	 * @param dateProvider the current time in milliseconds
	 */
	constructor(
		private readonly maxTimeMillis: number = 100,
		private readonly dateProvider: () => number = () => Date.now(),
	) {}

	/**
	 * If the time slice is over, return a promise that yields to any queued macrotask(s).
	 */
	async bounce(): Promise<void> {
		const now = this.dateProvider()

		if (isNull(this.evictTimestamp)) {
			this.evictTimestamp = now + this.maxTimeMillis
		} else if (now > this.evictTimestamp) {
			if (isNull(this.nextMacrotaskPromise)) {
				// this enqueues a macrotask, forcing anything resolving this to wait until this macrotask is handled
				// rather than create a new microtask
				this.nextMacrotaskPromise = new Promise((resolve) => {
					// no delay = resolve on the next event cycle
					//
					// (this will be put at the *end* of the task queue, after all currently scheduled macrotasks)
					setTimeout(resolve)
				}).then(() => {
					// this will only happen once our new macrotask is reached (thus this is safe from race conditions
					// even if we go beyond our timestamp)
					this.evictTimestamp = null
					this.nextMacrotaskPromise = null
				})
			}

			// this will make all microtasks using this bouncer converge on this promise
			return this.nextMacrotaskPromise
		}

		return Promise.resolve()
	}
}

/**
 * Pass to Promise.then to perform an action while forwarding on the result
 * @param action
 */
export function tap<T, R>(action: (arg0: T) => R): (arg0: T) => T {
	return function (value) {
		action(value)
		return value
	}
}

interface AbstractClass<T> {
	readonly prototype: T
	[Symbol.hasInstance](instance: unknown): boolean
}

/**
 * Helper utility intended to be used with typed exceptions and .catch() method of promise like so:
 *
 * ```js
 *  class SpecificError extends Error {}
 *
 *  Promise.reject(new SpecificError())
 *      .catch(ofClass(SpecificError, (e) => console.log("some error", e)))
 *      .catch((e) => console.log("generic error", e))
 * ```
 *
 * @param cls Class which will be caught
 * @param catcher to handle only errors of type cls
 * @returns handler which either forwards to catcher or rethrows
 */
export function ofClass<E, R>(cls: AbstractClass<E>, catcher: (arg0: E) => R): (arg0: E) => Promise<R> {
	return (e) => {
		if (e instanceof cls) {
			return Promise.resolve(catcher(downcast(e)))
		} else {
			// It's okay to rethrow because:
			// 1. It preserves the original stacktrace
			// 2. Because of 1. it is not that expensive
			throw e
		}
	}
}

export function ofClassAsync<E, R>(cls: AbstractClass<E>, catcher: (arg0: E) => Promise<R>): (arg0: E) => Promise<R> {
	return async (e) => {
		if (e instanceof cls) {
			return catcher(downcast(e))
		} else {
			// It's okay to rethrow because:
			// 1. It preserves the original stacktrace
			// 2. Because of 1. it is not that expensive
			throw e
		}
	}
}

/**
 * Filter iterable. Just like Array.prototype.filter but callback can return promises
 */
export async function promiseFilter<T>(iterable: Iterable<T>, filter: (item: T, index: number) => Promise<boolean>): Promise<Array<T>> {
	let index = 0
	const result: Array<T> = []

	for (let item of iterable) {
		if (await filter(item, index)) {
			result.push(item)
		}

		index++
	}

	return result
}

/** Call the handler for both resolution and rejection. Unlike finally() will not propagate the error. */
export async function settledThen<T, R>(promise: Promise<T>, handler: () => R): Promise<R> {
	return promise.then(handler, handler)
}

export type DeferredObject<T> = {
	resolve: (arg0: T) => void
	reject: (arg0: Error) => void
	promise: Promise<T>
}
export type DeferredObjectWithHandler<T, U> = {
	resolve: (arg0: T) => void
	reject: (arg0: Error) => void
	promise: Promise<U>
}

export function defer<T>(): DeferredObject<T> {
	let deferResolve: Nullable<(value: T) => void> = null
	let deferReject: Nullable<(error: Error) => void> = null

	const deferPromise: Promise<T> = newPromise((resolve, reject) => {
		deferResolve = resolve
		deferReject = reject
	})
	return {
		promise: deferPromise,
		reject: assertNotNull(deferReject),
		resolve: assertNotNull(deferResolve),
	} satisfies DeferredObject<T>
}

/**
 * @TTranspileIgnore this method is only used from UI thread
 */
export function deferWithHandler<T, U>(handler: (arg0: T) => U): DeferredObjectWithHandler<T, U> {
	let deferResolve: Nullable<(value: T) => void> = null
	let deferReject: Nullable<(error: Error) => void> = null

	const deferPromise = newPromise((resolve, reject) => {
		deferResolve = resolve
		deferReject = reject
	}).then(handler)
	return {
		promise: deferPromise,
		reject: assertNotNull(deferReject),
		resolve: assertNotNull(deferResolve),
	} satisfies DeferredObjectWithHandler<T, U>
}

/**
 * Return a function, which executed {@param toThrottle} only after it is not invoked for {@param timeout} ms.
 * Executes function with the last passed arguments
 * @return {Function}
 * @TTranspileIgnore this method is only used from UI thread
 */
export function debounce<F extends (...args: any) => void>(timeout: number, toThrottle: F): F {
	let timeoutId: Nullable<TimeoutID> = null
	let toInvoke: (...args: any) => void
	return downcast((...args: any[]) => {
		if (isNotNull(timeoutId)) {
			clearTimeout(timeoutId)
		}
		toInvoke = toThrottle.bind(null, ...args)
		timeoutId = setTimeout(toInvoke, timeout)
	})
}

/**
 * Returns a debounced function. When invoked for the first time, will just invoke
 * {@param toThrottle}. On subsequent invocations it will either invoke it right away
 * (if {@param timeout} has passed) or will schedule it to be run after {@param timeout}.
 * So the first and the last invocations in a series of invocations always take place
 * but ones in the middle (which happen too often) are discarded.
 *
 * @TTranspileIgnore this method is only used from UI thread
 */
export function debounceStart<F extends (...args: any) => void>(timeout: number, toThrottle: F): F {
	let timeoutId: Nullable<TimeoutId> = null
	let lastInvoked = 0
	return downcast((...args: any) => {
		if (Date.now() - lastInvoked < timeout) {
			if (isNotNull(timeoutId)) clearTimeout(timeoutId)
			timeoutId = setTimeout(() => {
				timeoutId = null
				toThrottle.apply(null, args)
			}, timeout)
		} else {
			toThrottle.apply(null, args)
		}

		lastInvoked = Date.now()
	})
}

/**
 * Returns a throttled function. When invoked for the first time will schedule {@param toThrottle}
 * to be called after {@param periodMs}. On subsequent invocations before {@param periodMs} amount of
 * time passes it will replace the arguments for the scheduled call (without rescheduling). After
 * {@param period} amount of time passes it will finally call {@param toThrottle} with the arguments
 * of the last call. New calls after that will behave like described in the beginning.
 *
 * This makes sure that the function is called not more often but also at most after {@param periodMs}
 * amount of time. Unlike {@link debounce}, it will get called after {@param periodMs} even if it
 * is being called repeatedly.
 *
 * @TTranspileIgnore this method is only used from UI thread
 */
export function throttle<F extends (...args: any) => void>(periodMs: number, toThrottle: F): F {
	let timeoutId: Nullable<TimeoutId> = null
	let lastArgs: any[]

	return ((...args: any) => {
		lastArgs = args

		if (isNull(timeoutId)) {
			timeoutId = setTimeout(() => {
				try {
					toThrottle.apply(null, lastArgs)
				} finally {
					timeoutId = null
				}
			}, periodMs)
		}
	}) as F
}

/**
 * Returns a throttled function. On the first call it is called immediately. For subsequent calls if the next call
 * happens after {@param periodMs} it is invoked immediately. For subsequent calls it will schedule the function to
 * run after {@param periodMs} after the last run of {@param toThrottle}. Only one invocation is scheduled, with the
 * latest arguments.
 *
 * 1--2-34
 * 1---2---4
 *
 * In this case, the first invocation happens immediately. 2 happens shortly before the interval expires
 * so it is run at the end of the interval. Within the next interval, both 3 and 4 are called so at the end of the
 * interval only 4 is called.
 *
 * @TTranspileIgnore this method is only used from UI thread
 */
export function throttleStart<F extends (...args: any[]) => Promise<any>>(periodMs: number, toThrottle: F): F {
	let lastArgs: Nullable<any[]> = null
	let scheduledTimeout: Nullable<TimeoutID> = null
	let scheduledDefer: Nullable<DeferredObject<ReturnType<F>>> = null
	return ((...args: any[]) => {
		if (isNull(scheduledTimeout)) {
			const result = toThrottle(...args)
			scheduledDefer = defer<ReturnType<F>>()
			scheduledTimeout = setTimeout(() => {
				scheduledTimeout = null
				if (isNotNull(lastArgs)) {
					toThrottle(...args).then(
						(result) => scheduledDefer?.resolve(result),
						(error) => scheduledDefer?.reject(error),
					)
				}
			}, periodMs)
			return result
		} else {
			lastArgs = args
			return assertNotNull(scheduledDefer).promise
		}
	}) as F
}

/**
 * Returns an async function that will only be executed once until it has settled. Subsequent calls will return the
 * original promise if it hasn't yet resolved. If it has, it will execute the function again and return its promise.
 */
export function singleAsync<R>(fn: () => Promise<R>): () => Promise<R> {
	let promise: Nullable<Promise<R>> = null
	return async () => {
		if (isNotNull(promise)) {
			return promise
		} else {
			promise = fn().finally(() => {
				promise = null
			})
			return promise
		}
	}
}

/**
 * Returns an async function that will only be executed once. Subsequent calls will return the original promise
 */
export function onceAsync<R>(fn: () => Promise<R>): () => Promise<R> {
	let promise: Nullable<Promise<R>> = null
	return async () => {
		if (isNotNull(promise)) {
			return promise
		} else {
			promise = fn()
			return promise
		}
	}
}

/** Helper to take instead of `typeof setTimeout` which is hellish to reproduce */
export type TimeoutSetter<T> = (fn: () => T, arg1: number) => TimeoutId
