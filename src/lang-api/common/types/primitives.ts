export type NonPromise<T> = T extends Promise<any> ? never : T

export type Tuple<A, B> = [A, B]
export type Triple<A, B, C> = [A, B, C]

export class TsString {
	public static fromUint8Array(charCodes: Uint8Array<ArrayBuffer>): string {
		return String.fromCharCode(...charCodes)
	}

	public static fromUtf16(num: number): string {
		return String.fromCharCode(num)
	}
}
