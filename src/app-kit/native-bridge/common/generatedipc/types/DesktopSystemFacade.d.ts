/* generated file, don't edit. */

import { DataFile } from "../types/DataFile"
import { PopoutMail } from "../types/PopoutMail"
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
	 * Opens a standalone window that shows the mail, which is already loaded in the sending window. The window does not need a login.
	 */
	openMailInNewWindow(mail: PopoutMail): Promise<void>

	/**
	 * The mail that the sending window was opened for with openMailInNewWindow. Null if the sending window was not opened that way.
	 */
	getPopoutMail(): Promise<PopoutMail | null>

	/**
	 * Opens an attachment of the mail of the sending pop-out window. This is done by the window that the mail was popped out of.
	 */
	openPopoutAttachment(attachmentId: string): Promise<void>

	/**
	 * Saves an attachment of the mail of the sending pop-out window. This is done by the window that the mail was popped out of.
	 */
	savePopoutAttachment(attachmentId: string): Promise<void>

	/**
	 * Asks the main app window to import the .eml file of the sending .eml window. The user has to log in there if they are not logged in already.
	 */
	importEmlFromWindow(): Promise<void>
}
