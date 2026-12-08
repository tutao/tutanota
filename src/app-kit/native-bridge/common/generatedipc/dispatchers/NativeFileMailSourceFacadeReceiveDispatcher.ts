/* generated file, don't edit. */

import { NativeFileMailSourceFacade } from "@tutao/native-bridge/generatedIpc/types"

export class NativeFileMailSourceFacadeReceiveDispatcher {
	constructor(private readonly facade: NativeFileMailSourceFacade) {}
	async dispatch(method: string, arg: Array<any>): Promise<any> {
		switch (method) {
			case "openMailSource": {
				const fileUris: ReadonlyArray<string> = arg[0]
				return this.facade.openMailSource(fileUris)
			}
			case "readMails": {
				const sourceId: string = arg[0]
				const limit: number = arg[1]
				return this.facade.readMails(sourceId, limit)
			}
			case "closeMailSource": {
				const sourceId: string = arg[0]
				return this.facade.closeMailSource(sourceId)
			}
		}
	}
}
