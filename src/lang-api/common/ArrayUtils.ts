export function addAll<T>(array: Array<T>, elements: ReadonlyArray<T>): void {
	array.push(...elements)
}
