package de.tutao.tutashared

import android.Manifest
import android.os.Build
import android.util.Log

/**
 * Request local network permission on debug builds
 *
 * This is required for Android 17+ to use local HTTP servers (needed for debugging on a local network)
 */
suspend fun requestLocalNetworkPermissionOnDebugBuilds(activityUtils: ActivityUtils) {
	if (BuildConfig.DEBUG && Build.VERSION.SDK_INT >= Build.VERSION_CODES.CINNAMON_BUN) {
		try {
			activityUtils.getPermission(Manifest.permission.ACCESS_LOCAL_NETWORK)
		} catch (e: Exception) {
			Log.w(TAG, "Unable to get local network permission! (this is required for Android 17+ to connect to a local network)", e)
		}
	}
}