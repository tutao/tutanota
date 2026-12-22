package de.tutao.tutashared.push

import android.util.Log
import de.tutao.tutashared.AndroidNativeCryptoFacade
import de.tutao.tutashared.base64ToBase64Url
import de.tutao.tutashared.data.SseInfo
import de.tutao.tutashared.toBase64
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.io.BufferedReader
import java.io.IOException
import java.io.InputStreamReader
import java.io.UnsupportedEncodingException
import java.net.URL
import java.net.URLEncoder
import java.util.Random
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

/** Establishes and manages the SSE connection with the server.
 *
 * @param crypto the AndroidNativeCryptoFacade which is used to create an identifier sent in the URL (why?) of the initial
 * request establishing the SSE connection.
 *
 * @param sseStorage stores info about push identifiers and messages received over SSE
 */
class SseClient(
	private val crypto: AndroidNativeCryptoFacade,
	private val sseStorage: SseStorage,
	private val notificationsHandler: NotificationsHandler,
	private val defaultClient: OkHttpClient,
	private val pushNotificationService: PushNotificationService
	) {
	@Volatile
	private var connectedSseInfo: SseInfo? = null

	@Volatile
	private var timeoutInSeconds: Long = 90

	private val networkObserver = NetworkObserver(pushNotificationService, pushNotificationService, this)

	private var failedConnectionAttempts = 0
	private val response = AtomicReference<Response?>(null)

	private val scheduler: ScheduledExecutorService = Executors.newSingleThreadScheduledExecutor()
	private var connectFuture: ScheduledFuture<*>? = null

	private fun rescheduleConnect(delayInSeconds: Int) {
		val oldConnectFuture = this.connectFuture
		if (response.get() != null) {
			Log.d(TAG, "SSE connection already established: no need to reconnect.")
			return
		} else if (oldConnectFuture == null || oldConnectFuture.isDone) {
			Log.d(TAG, "No call to connect scheduled: scheduling call.")
		} else if (delayInSeconds > oldConnectFuture.getDelay(TimeUnit.SECONDS)) {
			Log.d(TAG, "Connect call already scheduled: doing nothing.")
			return
		} else {
			Log.d(TAG, "Connect call already schedule but later: cancelling scheduled and rescheduling.")
			if (!oldConnectFuture.cancel(false)) {
				Log.d(TAG, "Scheduled call already in progress: could not cancel.")
				return
			}
		}
		this.connectFuture = scheduler.schedule(::connect, delayInSeconds.toLong(), TimeUnit.SECONDS)
	}

	fun restartConnectionIfNeeded(sseInfo: SseInfo) {
		val oldConnectedInfo = connectedSseInfo
		connectedSseInfo = sseInfo
		val response = response.get()
		if (response == null) {
			rescheduleConnect(0)
		} else if (
			oldConnectedInfo == null ||
			oldConnectedInfo.pushIdentifier != sseInfo.pushIdentifier ||
			oldConnectedInfo.sseOrigin != sseInfo.sseOrigin
		) {
			// If pushIdentifier or SSE origin have changed for some reason, restart the connection.
			// If user IDs have changed, do not restart, if current user is invalid we have either oldConnectedInfo
			Log.d(TAG, "restart requested, sseInfo has changed, closing connection")

			// This throws an IOException in the BufferedReader in the connect() function, which initiates a restart of the SSE connection
			response.close()
		} else {
			Log.d(TAG, "restart requested but response exists and sseInfo didn't change: do nothing")
		}
	}

	private fun connect() {
		if (response.get() != null) {
			return
		}

		Log.d(TAG, "Starting SSE connection")
		val random = Random()
		val connectedSseInfo = this.connectedSseInfo
		if (connectedSseInfo == null) {
			Log.d(TAG, "sse info not available skip reconnect")
			return
		}
		if (!notificationsHandler.onConnect()) {
			return
		}
		timeoutInSeconds = sseStorage.getConnectTimeoutInSeconds()
		if (timeoutInSeconds == 0L) {
			timeoutInSeconds = 90
		}
		val connectionData = prepareSSEConnection(connectedSseInfo)
		Log.d(TAG, "connectiondata: ${connectionData.url} ${connectionData.userId}")
		var exception: Exception? = null
		try {
			var shouldNotifyAboutEstablishedConnection = true
			val plainResponse = openSseConnection(connectionData)
			if (plainResponse == null) {
				// we raced, and we lost (some other reschedule opened a connection faster)
				return
			}

			Log.d(TAG, "connected, listening for events, ${plainResponse.code} ${plainResponse.isSuccessful}")
			if (!plainResponse.isSuccessful) {
				handleFailedConnection(random, connectionData.userId, null, plainResponse.code)
				return
			}

			BufferedReader(InputStreamReader(plainResponse.body.byteStream())).forEachLine {
				handleLine(it)
				if (shouldNotifyAboutEstablishedConnection) {
					// We expect to get at least one event right away so we don't consider the connection "established"
					// until it happens.
					pushNotificationService.finishJobIfNeeded()
					shouldNotifyAboutEstablishedConnection = false
				}
			}
		} catch (e: Exception) {
			exception = e
		} finally {
			val responseCode = response.get()?.code
			response.set(null)
			handleFailedConnection(random, connectionData.userId, exception, responseCode)
		}
	}

	private fun handleFailedConnection(random: Random, userId: String, exception: Exception?, responseCode: Int?) {
		Log.d(TAG, "connection failed: userId=$userId exception=\"$exception\" response code=$responseCode")

		// we get not authorized for the stored identifier and user ids, so remove them
		if (responseCode == 401) {
			// unless there is another user id added there is no reason to try to reconnect
			Log.e(TAG, "not authorized to connect, disable reconnect")
			notificationsHandler.onNotAuthorized(userId)
			return
		}

		failedConnectionAttempts++
		val hasRemainingConnectionAttempts = failedConnectionAttempts <= MAX_RECONNECTION_ATTEMPTS
		val hasNetworkConnection = networkObserver.hasNetworkConnection()
		if (hasRemainingConnectionAttempts && hasNetworkConnection) {
			val delayBoundary = (timeoutInSeconds * 1.5).toInt()
			val delay = (random.nextInt(abs(timeoutInSeconds).toInt()) + delayBoundary) / 2
			Log.e(
				TAG,
				"error opening sse, rescheduling after $delay, failedConnectionAttempts: $failedConnectionAttempts",
				exception
			)
			// FIXME Revert delay to calculated delay
			rescheduleConnect(60)
		} else {
			val stopPushNotificationServiceDelay = 20

			if (!hasRemainingConnectionAttempts) {
				Log.e(TAG,
					"Too many failed connection attempts: scheduling PushNotificationService to be stopped in ${stopPushNotificationServiceDelay}s. " +
					"System will restart service and retry SSE connection."
				)
			} else if (!hasNetworkConnection) {
				Log.e(TAG,
					"Device not connected to network: scheduling PushNotificationService to be stopped in ${stopPushNotificationServiceDelay}s. " +
					"System will restart service and retry SSE connection."
				)
			}

			scheduler.schedule({
				Log.d(TAG, "Stopping PushNotificationService after delay of ${stopPushNotificationServiceDelay}s.")
				pushNotificationService.finishJobIfNeeded()
			}, stopPushNotificationServiceDelay.toLong(), TimeUnit.SECONDS)
		}
	}

	private fun handleLine(line: String) {
		failedConnectionAttempts = 0
		if (!line.startsWith("data: ")) {
			Log.d(TAG, "heartbeat")
			return
		}
		val data = line.substring(6)
		if (data.matches(Regex("^[0-9]+$"))) return
		if (data.startsWith("heartbeatTimeout:")) {
			timeoutInSeconds = data.split(":".toRegex()).toTypedArray()[1].toInt().toLong()
			sseStorage.setConnectTimeoutInSeconds(timeoutInSeconds)
			return
		}
		if (data == "notification") {
			notificationsHandler.onNewNotificationAvailable(connectedSseInfo)
		}
		Log.d(TAG, "onMessage")
	}

	private fun requestJson(pushIdentifier: String, userId: String?): String {
		val jsonObject = JSONObject()
		return try {
			jsonObject.put("1353", "0") // SseConnectData._format
			jsonObject.put("1354", pushIdentifier) // SseConnectData.identifier
			val jsonArray = JSONArray()
			val userIdObject = JSONObject()
			userIdObject.put("1350", generateId()) // GeneratedIdWrapper._id
			userIdObject.put("1351", userId) // GeneratedIdWrapper.value
			jsonArray.put(userIdObject)
			jsonObject.put("1355", jsonArray) // SseConnectData.userIds
			URLEncoder.encode(jsonObject.toString(), "UTF-8")
		} catch (e: JSONException) {
			throw RuntimeException(e)
		} catch (e: UnsupportedEncodingException) {
			throw RuntimeException(e)
		}
	}

	private fun generateId(): String {
		val bytes = ByteArray(4)
		crypto.randomizer.nextBytes(bytes)
		return bytes.toBase64().base64ToBase64Url()
	}

	private fun prepareSSEConnection(connectedSseInfo: SseInfo): ConnectionData {
		check(!connectedSseInfo.userIds.isEmpty()) { "Push identifier but no user IDs" }
		val userId = connectedSseInfo.userIds.first()
		val json = requestJson(connectedSseInfo.pushIdentifier, userId)
		val url = URL(connectedSseInfo.sseOrigin + "/sse?_body=" + json)
		return ConnectionData(userId, url)
	}

	@Throws(IOException::class)
	private fun openSseConnection(connectionData: ConnectionData): Response? {
		if (this.response.get() != null) return null

		val request = Request.Builder()
			.url(connectionData.url)
			.method("GET", null)
			.header("Connection", "Keep-Alive")
			.header("Accept", "text/event-stream")
			.addSysVersionHeaders()
			.build()

		val response = defaultClient
			.newBuilder()
			.connectTimeout(5, TimeUnit.SECONDS)
			.writeTimeout(5, TimeUnit.SECONDS)
			.readTimeout((timeoutInSeconds * 1.2).toLong(), TimeUnit.SECONDS)
			.build()
			.newCall(request)
			.execute()

		// we *really* want to prevent two connections racing
		if (this.response.get() != null) {
			Log.d(TAG, "Closing duplicate SSE connection, created due to race condition")
			response.close()
			return null
		}

		this.response.set(response)
		return response
	}

	fun stopConnection() {
		val response = response.get()
		Log.d(TAG, "Disconnect sse client")
		if (response != null) {
			response.close()
			// check in connect() prevents rescheduling new connection attempts
			connectedSseInfo = null
		}
	}

	fun rescheduleIfNeeded(hasNetworkConnection: Boolean) {
		val responseMissing = response.get() == null
		Log.d(
			TAG,
			"Connection state changed. Has network connection? $hasNetworkConnection. SSE response is null? $responseMissing."
		)
		if (hasNetworkConnection && responseMissing) {
			rescheduleConnect(0)
		}
	}

	private class ConnectionData(val userId: String, val url: URL)
	companion object {
		private const val TAG = "SSE"
		const val MAX_RECONNECTION_ATTEMPTS = 3
	}
}