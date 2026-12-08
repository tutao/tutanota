/* generated file, don't edit. */

import { NativeFileMailSourceFacade } from "@tutao/native-bridge/generatedIpc/types"

interface NativeInterface {
	invokeNative(requestType: string, args: unknown[]): Promise<any>
}
export class NativeFileMailSourceFacadeSendDispatcher implements NativeFileMailSourceFacade {
	constructor(private readonly transport: NativeInterface) {}
	async openMailSource(...args: Parameters<NativeFileMailSourceFacade["openMailSource"]>) {
		return this.transport.invokeNative("ipc", ["NativeFileMailSourceFacade", "openMailSource", ...args])
	}
	async readMails(...args: Parameters<NativeFileMailSourceFacade["readMails"]>) {
		return this.transport.invokeNative("ipc", ["NativeFileMailSourceFacade", "readMails", ...args])
	}
	async closeMailSource(...args: Parameters<NativeFileMailSourceFacade["closeMailSource"]>) {
		return this.transport.invokeNative("ipc", ["NativeFileMailSourceFacade", "closeMailSource", ...args])
	}
}
