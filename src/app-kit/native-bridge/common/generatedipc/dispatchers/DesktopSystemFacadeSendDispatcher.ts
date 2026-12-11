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
	async getEmlWindowFile(...args: Parameters<DesktopSystemFacade["getEmlWindowFile"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "getEmlWindowFile", ...args])
	}
	async openMailInNewWindow(...args: Parameters<DesktopSystemFacade["openMailInNewWindow"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "openMailInNewWindow", ...args])
	}
	async getPopoutMailId(...args: Parameters<DesktopSystemFacade["getPopoutMailId"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "getPopoutMailId", ...args])
	}
	async importEmlFromWindow(...args: Parameters<DesktopSystemFacade["importEmlFromWindow"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "importEmlFromWindow", ...args])
	}
	async closeEmlWindows(...args: Parameters<DesktopSystemFacade["closeEmlWindows"]>) {
		return this.transport.invokeNative("ipc", ["DesktopSystemFacade", "closeEmlWindows", ...args])
	}
}
