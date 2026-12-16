export abstract class TsBrand {
	protected abstract readonly __brand: Nullable<never>
	protected constructor() {}
}
export type BrandedType<T, B extends TsBrand> = { __brand: B } & T

export type Nullable<T> = T | null

/**
 * Integer constraint from 0 to n (using tail-recursion elimination)
 */
export type Enumerate<N extends number, Acc extends number[] = []> = Acc["length"] extends N ? Acc[number] : Enumerate<N, [...Acc, Acc["length"]]>

/** specifies a set of keys to be required, even if they're originally optional on a type.
 * requires nullable fields to be non-null, this may not be desired for all use cases.
 * Use "RequireNullable<K, T>" for cases where null is a meaningful value.
 *
 * `Require<"uid", Partial<CalendarEvent>>` */
export type Require<K extends keyof T, T> = T & { [P in K]-?: NonNullable<T[P]> }
