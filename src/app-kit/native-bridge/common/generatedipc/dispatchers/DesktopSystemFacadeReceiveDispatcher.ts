/* generated file, don't edit. */

import { PopoutMail } from "../types/PopoutMail"
import { DesktopSystemFacade } from "@tutao/native-bridge/generatedIpc/types"

export class DesktopSystemFacadeReceiveDispatcher {
	constructor(private readonly facade: DesktopSystemFacade) {}
	async dispatch(method: string, arg: Array<any>): Promise<any> {
		switch (method) {
			case "openNewWindow": {
				return this.facade.openNewWindow()
			}
			case "focusApplicationWindow": {
				return this.facade.focusApplicationWindow()
			}
			case "sendSocketMessage": {
				const message: string = arg[0]
				return this.facade.sendSocketMessage(message)
			}
			case "requestVideoPermission": {
				return this.facade.requestVideoPermission()
			}
			case "pathToFileUrl": {
				const path: string = arg[0]
				return this.facade.pathToFileUrl(path)
			}
			case "getEmlWindowFile": {
				return this.facade.getEmlWindowFile()
			}
			case "openMailInNewWindow": {
				const mail: PopoutMail = arg[0]
				return this.facade.openMailInNewWindow(mail)
			}
			case "getPopoutMail": {
				return this.facade.getPopoutMail()
			}
			case "openPopoutAttachment": {
				const attachmentId: string = arg[0]
				return this.facade.openPopoutAttachment(attachmentId)
			}
			case "savePopoutAttachment": {
				const attachmentId: string = arg[0]
				return this.facade.savePopoutAttachment(attachmentId)
			}
			case "importEmlFromWindow": {
				return this.facade.importEmlFromWindow()
			}
		}
	}
}
