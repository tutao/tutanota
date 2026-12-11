/* generated file, don't edit. */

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
				const mailId: string = arg[0]
				return this.facade.openMailInNewWindow(mailId)
			}
			case "getPopoutMailId": {
				return this.facade.getPopoutMailId()
			}
			case "importEmlFromWindow": {
				return this.facade.importEmlFromWindow()
			}
			case "closeEmlWindows": {
				const fileUrl: string = arg[0]
				return this.facade.closeEmlWindows(fileUrl)
			}
		}
	}
}
