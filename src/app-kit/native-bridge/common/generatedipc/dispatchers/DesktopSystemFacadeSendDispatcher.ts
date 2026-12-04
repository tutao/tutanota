/* generated file, don't edit. */

import { DesktopSystemFacade } from "@tutao/native-bridge/generatedIpc/types"

interface NativeInterface {
	invokeNative(requestType: string, args: unknown[]): Promise<any>
}
export class DesktopSystemFacadeSendDispatcher implements DesktopSystemFacade {
	constructor(private readonly transport: NativeInterface) {}
	async openNewWindow(...args: Parameters<DesktopSystemFacade["openNewWindow"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "openNewWindow", ...args])
	}
	async focusApplicationWindow(...args: Parameters<DesktopSystemFacade["focusApplicationWindow"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "focusApplicationWindow", ...args])
	}
	async sendSocketMessage(...args: Parameters<DesktopSystemFacade["sendSocketMessage"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "sendSocketMessage", ...args])
	}
	async requestVideoPermission(...args: Parameters<DesktopSystemFacade["requestVideoPermission"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "requestVideoPermission", ...args])
	}
	async pathToFileUrl(...args: Parameters<DesktopSystemFacade["pathToFileUrl"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "pathToFileUrl", ...args])
	}
	async forceQuit(...args: Parameters<DesktopSystemFacade["forceQuit"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "forceQuit", ...args])
	}
}
