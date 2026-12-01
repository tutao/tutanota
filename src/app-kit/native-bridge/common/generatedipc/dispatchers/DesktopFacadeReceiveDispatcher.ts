/* generated file, don't edit. */

import { ElectronResult } from "../types/ElectronResult"
import { ErrorInfo } from "../types/ErrorInfo"
import { NativeShortcut } from "../types/NativeShortcut"
import { DesktopFacade } from "@tutao/native-bridge/generatedIpc/types"

export class DesktopFacadeReceiveDispatcher {
	constructor(private readonly facade: DesktopFacade) {}
	async dispatch(method: string, arg: Array<any>): Promise<any> {
		switch (method) {
			case "print": {
				return this.facade.print()
			}
			case "openMailAttachment": {
				const attachmentId: string = arg[0]
				const save: boolean = arg[1]
				return this.facade.openMailAttachment(attachmentId, save)
			}
			case "showSpellcheckDropdown": {
				return this.facade.showSpellcheckDropdown()
			}
			case "openFindInPage": {
				return this.facade.openFindInPage()
			}
			case "applySearchResultToOverlay": {
				const result: ElectronResult | null = arg[0]
				return this.facade.applySearchResultToOverlay(result)
			}
			case "reportError": {
				const errorInfo: ErrorInfo = arg[0]
				return this.facade.reportError(errorInfo)
			}
			case "updateTargetUrl": {
				const url: string = arg[0]
				const appPath: string = arg[1]
				return this.facade.updateTargetUrl(url, appPath)
			}
			case "openCustomer": {
				const mailAddress: string | null = arg[0]
				return this.facade.openCustomer(mailAddress)
			}
			case "addShortcuts": {
				const shortcuts: ReadonlyArray<NativeShortcut> = arg[0]
				return this.facade.addShortcuts(shortcuts)
			}
			case "appUpdateDownloaded": {
				return this.facade.appUpdateDownloaded()
			}
		}
	}
}
