package de.tutao.langApi.types

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.GlobalScope
import kotlinx.coroutines.async
import kotlin.experimental.ExperimentalTypeInference

@OptIn(kotlinx.coroutines.DelicateCoroutinesApi::class, ExperimentalTypeInference::class)
class Promise<T> internal constructor(private val task: Deferred<T>) {

	constructor(asyncFunc: suspend () -> Promise<T>) : this(GlobalScope.async { asyncFunc().await() })

	companion object {
		fun <T> resolve(value: T): Promise<T> {
			return Promise(CompletableDeferred(value))
		}

		fun resolve(): Promise<Unit> {
			return resolve(Unit)
		}
	}


	suspend fun await(): T {
		return task.await()
	}

	@OverloadResolutionByLambdaReturnType
	@JvmName("thenSync")
	fun <P> then(syncAction: (T) -> P): Promise<P> {
		return settle({ syncAction(it) }, { throw it })
	}

	@OverloadResolutionByLambdaReturnType
	@JvmName("thenAsync")
	fun <P> then(asyncAction: suspend (T) -> Promise<P>): Promise<P> {
		return settle({ asyncAction(it).await() }, { throw it })
	}

	// In TypeScript a callback may ignore its arguments, in Kotlin `() -> P` can not be passed as `(T) -> P`
	@OverloadResolutionByLambdaReturnType
	@JvmName("thenSyncIgnoringValue")
	fun <P> then(syncAction: () -> P): Promise<P> {
		return settle({ syncAction() }, { throw it })
	}

	@OverloadResolutionByLambdaReturnType
	@JvmName("thenAsyncIgnoringValue")
	fun <P> then(asyncAction: suspend () -> Promise<P>): Promise<P> {
		return settle({ asyncAction().await() }, { throw it })
	}

	@JvmName("thenOrRejectedSync")
	fun <P> then(onFulfilled: (T) -> P, onRejected: (KtError) -> P): Promise<P> {
		return settle({ onFulfilled(it) }, { onRejected(asKtError(it)) })
	}

	@JvmName("thenOrRejectedSyncIgnoringValue")
	fun <P> then(onFulfilled: () -> P, onRejected: () -> P): Promise<P> {
		return settle({ onFulfilled() }, { onRejected() })
	}

	@OverloadResolutionByLambdaReturnType
	fun `catch`(action: suspend (KtError) -> Promise<T>): Promise<T> {
		return settle({ it }, { action(asKtError(it)).await() })
	}

	@OverloadResolutionByLambdaReturnType
	fun `catch`(action: (KtError) -> T): Promise<T> {
		return settle({ it }, { action(asKtError(it)) })
	}

	@OverloadResolutionByLambdaReturnType
	fun finally(action: suspend () -> Promise<Unit>): Promise<T> {
		return settle(
			{
				action().await()
				it
			},
			{
				action().await()
				throw it
			},
		)
	}

	@OverloadResolutionByLambdaReturnType
	fun finally(action: () -> Unit): Promise<T> {
		return settle(
			{
				action()
				it
			},
			{
				action()
				throw it
			},
		)
	}

	/**
	 * Calls exactly one of the callbacks once this promise is settled. As in JavaScript, an error thrown by [onFulfilled] is not passed
	 * to [onRejected] but rejects the returned promise.
	 */
	private fun <P> settle(onFulfilled: suspend (T) -> P, onRejected: suspend (Throwable) -> P): Promise<P> {
		return Promise(GlobalScope.async {
			val value: T
			try {
				value = this@Promise.await()
			} catch (e: Throwable) {
				try {
					return@async onRejected(e)
				} catch (thrownByHandler: Throwable) {
					throw unwrapForeignError(thrownByHandler)
				}
			}
			onFulfilled(value)
		})
	}
}

// The executor variants of `new Promise(...)` are functions and not constructors, because `(resolve) -> Unit` and `suspend () -> Promise<T>`
// have the same JVM signature and constructors can not be renamed with @JvmName.

@JvmName("promiseWithResolve")
fun <T> Promise(executor: (resolve: (value: T) -> Unit) -> Unit): Promise<T> {
	return newPromise({ resolve, _ -> executor(resolve) })
}

@JvmName("promiseWithResolveAndReject")
fun <T> Promise(executor: (resolve: (value: T) -> Unit, reject: (reason: Throwable) -> Unit) -> Unit): Promise<T> {
	return newPromise(executor)
}

/**
 * As in JavaScript, [executor] runs synchronously, only the first call to `resolve` or `reject` has an effect
 * and an error thrown by [executor] rejects the promise.
 */
fun <T> newPromise(
	executor: (resolve: (value: T) -> Unit, reject: (reason: Throwable) -> Unit) -> Unit,
	tag: KtString? = null,
): Promise<T> {
	val deferred = CompletableDeferred<T>()
	try {
		executor({ deferred.complete(it) }, { deferred.completeExceptionally(unwrapForeignError(it)) })
	} catch (e: Throwable) {
		deferred.completeExceptionally(e)
	}
	return Promise(deferred)
}

/**
 * Handlers are declared with [KtError], but Kotlin and Java code can throw any [Throwable].
 * This wraps the ones that are not a [KtError], use [unwrapForeignError] to get the original back.
 */
private class ForeignError(val original: Throwable) : KtError(KtString(original.message ?: original.toString()), original)

private fun asKtError(error: Throwable): KtError {
	return error as? KtError ?: ForeignError(error)
}

private fun unwrapForeignError(error: Throwable): Throwable {
	return if (error is ForeignError) error.original else error
}
