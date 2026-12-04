/* generated file, don't edit. */

export interface DesktopSystemFacade {
	openNewWindow(): Promise<void>

	/**
	 * Focuses sending window on the OS level
	 */
	focusApplicationWindow(): Promise<void>

	/**
	 * Sends message to the admin socket.
	 */
	sendSocketMessage(message: string): Promise<void>

	/**
	 * request permission to stream video from the camera to the browser window
	 */
	requestVideoPermission(): Promise<boolean>

	pathToFileUrl(path: string): Promise<string>

	/**
	 * Quit the app. The promise returned by this function should not be expected to resolve.
	 */
	forceQuit(): Promise<void>
}
