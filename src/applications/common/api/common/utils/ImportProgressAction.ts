// keep in sync with the napi binding
// This module has no dependencies on purpose: it is used by the main thread and the worker, a shared module with more imports would pull the code of one
// into the other when the app is bundled.
export const enum ImportProgressAction {
	Continue = 0,
	Pause = 1,
	Stop = 2,
}
