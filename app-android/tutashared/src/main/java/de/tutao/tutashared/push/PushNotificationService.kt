package de.tutao.tutashared.push;

import android.app.job.JobParameters
import android.content.Intent
import android.util.Log
import androidx.lifecycle.lifecycleScope
import de.tutao.tutashared.LifecycleJobService
import de.tutao.tutashared.data.SseInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

abstract class PushNotificationService : LifecycleJobService() {
	@Volatile
	private var jobParameters: JobParameters? = null

	abstract fun  getTAG(): String

	fun afterOnCreate(sseClient: SseClient, sseStorage: SseStorage, localNotificationsFacade: LocalNotificationsFacade) {
		lifecycleScope.launch {
			sseStorage.observeUsers().collect { userInfos ->
				Log.d(getTAG(), "sse storage updated " + userInfos.size)
				// Closing the connection sends RST packets over network and it triggers StrictMode
				// violations so we dispatch it to another thread.
				withContext(Dispatchers.IO) {
					val userIds = userInfos.mapTo(HashSet()) { it.userId }

					if (userIds.isEmpty()) {
						sseClient.stopConnection()
						finishJobIfNeeded()
					} else {
						sseClient.restartConnectionIfNeeded(
							SseInfo(
								sseStorage.getPushIdentifier()!!,
								userIds,
								sseStorage.getSseOrigin()!!
							)
						)
					}
				}
			}
		}
		localNotificationsFacade.createNotificationChannels()
	}


	final override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
		super.onStartCommand(intent, flags, startId)
		val maybeSender = intent?.getStringExtra("sender")
		Log.d(getTAG(), "onStartCommand, sender: $maybeSender")

		return START_STICKY
	}

	final override fun onStartJob(params: JobParameters): Boolean {
		Log.d(getTAG(), "onStartJob")
		jobParameters = params
		return true
	}

	final override fun onStopJob(params: JobParameters): Boolean {
		Log.d(getTAG(), "The job is finished")
		return true
	}

	fun finishJobIfNeeded() {
		Log.d(getTAG(), "finishJobNeeded")
		if (jobParameters != null) {
			// We pass `true` for `wantsReschedule` here because we want to be rescheduled again if system doesn't
			// mind so we can run a bit more.
			jobFinished(jobParameters, true)
			jobParameters = null
		}
	}
}
