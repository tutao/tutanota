/* generated file, don't edit. */

import { DataFile } from "../types/DataFile"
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
	 * Reads the .eml file that the sending window was opened for. Fails if the sending window is not a standalone .eml window.
	 */
	getEmlWindowFile(): Promise<DataFile>

	/**
	 * Opens a standalone window that shows the mail with the id, in the same mailbox as the sending window. The window logs in as the user of the sending window.
	 */
	openMailInNewWindow(mailId: string): Promise<void>

	/**
	 * The id of the mail that the sending window was opened for with openMailInNewWindow. Null if the sending window was not opened that way.
	 */
	getPopoutMailId(): Promise<string | null>

	/**
	 * Asks the main app window to import the .eml file of the sending .eml window. The user has to log in there if they are not logged in already.
	 */
	importEmlFromWindow(): Promise<void>

	/**
	 * Closes the standalone .eml windows that were opened for the file. Called by the app window after the file was imported.
	 */
	closeEmlWindows(fileUrl: string): Promise<void>
}
