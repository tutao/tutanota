import { newPromise, Nullable, uint8ArrayToArrayBuffer } from "../../platform-kit/utils"
import { isNotNull, isNull, TimeoutId, TypeChecks } from "../common"
import {
	HttpClient,
	HttpMethod,
	HttpResponse,
	HttpUtils,
	MediaType,
	ProgressListener,
	RestBinaryBody,
	RestBody,
	RestTextBody,
	XhrError,
} from "@tutao/http-client"
import { CancelledError, EnvProvider } from "@tutao/app-env"
import { ConnectionError } from "@tutao/http-client/error"

const TAG = "[HttpClient]"

/** Make a version of {@param fn} that will be called at most once. */
function once(fn: (...args: any[]) => void): (...args: any[]) => void {
	let called = false
	return (...args) => {
		if (!called) {
			called = true
			fn(...args)
		}
	}
}

/**
 * Uses XmlHttpRequest as there is still no support for tracking
 * upload progress with fetch (see https://stackoverflow.com/a/69400632)
 */
export class HttpClientJavascript implements HttpClient {
	private lastRequestId: number
	private readonly usingTimeoutAbort: boolean
	private readonly verbose: boolean
	private readonly isIosApp: boolean
	public constructor(envProvider: EnvProvider) {
		this.lastRequestId = 0
		// @ts-ignore
		const debug: boolean = TypeChecks.hasProperty("self") && self.debug
		// We only need to track timeout directly here on some platforms. Other platforms do it inside their network driver.
		this.usingTimeoutAbort = envProvider.isWebClient() || envProvider.isAndroidApp()
		this.verbose = EnvProvider.isWorker() && debug
		this.isIosApp = envProvider.isIOSApp()
	}

	async request(
		url: string,
		method: HttpMethod,
		body: Nullable<RestBody>,
		headers: Record<string, string>,
		responseType: Nullable<MediaType>,
		timeout: number,
		abortSignal: Nullable<AbortSignal>,
		noCORS: Nullable<boolean>,
		uploadProgressListener: Nullable<ProgressListener>,
		downloadProgressListener: Nullable<ProgressListener>,
	): Promise<HttpResponse> {
		url = HttpUtils.rewriteSchemeForIos(url, this.isIosApp)

		return newPromise((resolve, _reject) => {
			// Make sure to call reject() only once (e.g. if both xhr.onabort and xhr.upload.onabort fire) because
			// it is illegal to call resolve/reject more than once
			const reject = once(_reject)
			const id = ++this.lastRequestId

			const xhr = new XMLHttpRequest()
			xhr.open(method, url.toString())

			for (const i in headers) {
				xhr.setRequestHeader(i, headers[i])
			}

			xhr.responseType = responseType === MediaType.Json || responseType === MediaType.Text ? "text" : "arraybuffer"

			// We time out reqeuests if there is no progress for some time
			let requestTimeoutTimeoutID: Nullable<TimeoutId> = null
			const abortOnTimeout = (): void => {
				console.log(TAG, `${id}: ${String(new Date())} aborting ${requestTimeoutTimeoutID}`)
				xhr.abort()
			}
			const restartTimeoutTimer = (): void => {
				if (!this.usingTimeoutAbort) {
					return
				}

				if (requestTimeoutTimeoutID != null) {
					clearTimeout(requestTimeoutTimeoutID)
				}

				requestTimeoutTimeoutID = setTimeout(abortOnTimeout, timeout)
			}
			const cancelTimeoutTimer = (): void => {
				if (requestTimeoutTimeoutID != null) clearTimeout(requestTimeoutTimeoutID)
			}

			restartTimeoutTimer()

			if (isNotNull(abortSignal)) {
				abortSignal.addEventListener(
					"abort",
					() => {
						xhr.abort()
					},
					{ once: true },
				)
			}

			if (this.verbose) {
				console.log(TAG, `${id}: set initial timeout ${String(requestTimeoutTimeoutID)} of ${timeout}`)
			}

			xhr.onload = async (): Promise<void> => {
				try {
					// XMLHttpRequestProgressEvent, but not needed
					if (this.verbose) {
						console.log(TAG, `${id}: ${String(new Date())} finished request. Clearing Timeout ${String(requestTimeoutTimeoutID)}.`)
					}

					cancelTimeoutTimer()

					let responseBody: Nullable<RestBody> = null
					let responseHeaders = parseResponseHeaders(xhr)
					if (xhr.status === 200 || (method === HttpMethod.POST && xhr.status === 201)) {
						if (responseType === MediaType.Json || responseType === MediaType.Text) {
							responseBody = new RestTextBody(xhr.response)
						} else if (responseType === MediaType.Binary) {
							responseBody = new RestBinaryBody(new Uint8Array(xhr.response))
						}
					}
					resolve(new HttpResponse(xhr.status, xhr.statusText, responseBody, responseHeaders))
				} catch (e) {
					const msg = "unexpected error in RestClient::onload handler: "
					console.error(msg, e)
					reject(msg + e.stack)
				}
			}

			xhr.onerror = (): void => {
				try {
					cancelTimeoutTimer()
					reject(new XhrError(method, url.toString(), new HttpResponse(xhr.status, xhr.statusText, null, parseResponseHeaders(xhr))))
				} catch (e) {
					const msg = "unexpected error in RestClient::onerror handler: "
					console.error(msg, e)
					reject(msg + e.stack)
				}
			}

			// don't add an EventListener for non-CORS requests, otherwise it would not meet the 'CORS-Preflight simple request' requirements
			if (isNull(noCORS) || !noCORS) {
				xhr.upload.onprogress = (pe: ProgressEvent): void => {
					if (this.verbose) {
						console.log(TAG, `${id}: ${String(new Date())} upload progress. Clearing Timeout ${String(requestTimeoutTimeoutID)}`, pe)
					}

					restartTimeoutTimer()

					if (this.verbose) {
						console.log(TAG, `${id}: set new timeout ${String(requestTimeoutTimeoutID)} of ${timeout}`)
					}

					if (uploadProgressListener != null && pe.lengthComputable) {
						// see https://developer.mozilla.org/en-US/docs/Web/API/ProgressEvent
						uploadProgressListener.update((1 / pe.total) * pe.loaded, pe.loaded)
					}
				}

				xhr.upload.ontimeout = (e): void => {
					if (this.verbose) {
						console.log(TAG, `${id}: ${String(new Date())} upload timeout. calling error handler.`, e)
					}
					xhr.onerror?.(e)
				}

				xhr.upload.onerror = (e): void => {
					if (this.verbose) {
						console.log(TAG, `${id}: ${String(new Date())} upload error. calling error handler.`, e)
					}
					xhr.onerror?.(e)
				}

				xhr.upload.onabort = (e): void => {
					cancelTimeoutTimer()
					if (abortSignal?.aborted ?? false) {
						reject(new CancelledError(`upload has been aborted ${method} ${url}`))
					} else {
						if (this.verbose) {
							console.log(TAG, `${id}: ${String(new Date())} upload aborted. calling error handler.`, e)
						}
						reject(new ConnectionError(`Reached timeout of ${timeout}ms ${xhr.statusText} | ${method} ${url}`))
					}
				}
			}

			xhr.onprogress = (pe: ProgressEvent): void => {
				if (this.verbose) {
					console.log(TAG, `${id}: ${String(new Date())} download progress. Clearing Timeout ${String(requestTimeoutTimeoutID)}`, pe)
				}

				restartTimeoutTimer()

				if (this.verbose) {
					console.log(TAG, `${id}: set new timeout ${String(requestTimeoutTimeoutID)} of ${timeout}`)
				}

				if (downloadProgressListener != null && pe.lengthComputable) {
					// see https://developer.mozilla.org/en-US/docs/Web/API/ProgressEvent
					downloadProgressListener.update((1 / pe.total) * pe.loaded, pe.loaded)
				}
			}

			xhr.onabort = (): void => {
				cancelTimeoutTimer()
				if (abortSignal?.aborted ?? false) {
					reject(new CancelledError(`Request canceled | ${method} ${url}`))
				} else {
					reject(new ConnectionError(`Reached timeout of ${timeout}ms ${xhr.statusText} | ${method} ${url}`))
				}
			}

			if (body instanceof RestBinaryBody) {
				xhr.send(uint8ArrayToArrayBuffer(body.payload))
			} else if (body instanceof RestTextBody) {
				xhr.send(body.payload)
			} else {
				xhr.send()
			}
		})
	}
}

function parseResponseHeaders(xhr: XMLHttpRequest): Map<string, string> {
	const headers = new Map<string, string>()
	const rawHeaders = xhr.getAllResponseHeaders().trim()

	for (const line of rawHeaders.split(/[\r\n]+/)) {
		const index = line.indexOf(":")

		if (index === -1) {
			continue
		}

		const key = line.slice(0, index).trim().toLowerCase()
		const value = line.slice(index + 1).trim()
		headers.set(key, value)
	}

	return headers
}
