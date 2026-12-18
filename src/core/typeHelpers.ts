/**
 * A tuple that must list every member of `T`. Identity at runtime; at compile
 * time a missing member is an error naming it. For lists that cannot be the
 * union's source of truth (e.g. a file format's fixed order) but must stay
 * complete:
 *
 *     const ORDER = allOf<GameplayButton>()(["K1", "K2", "M1", "M2"]);
 */
export const allOf =
    <T>() =>
    <const A extends readonly T[]>(
        values: A & ([Exclude<T, A[number]>] extends [never] ? unknown : { missing: Exclude<T, A[number]> })
    ): A =>
        values;

/** A plain JSON object: not null, not an array. */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `values.includes(value)` that narrows `value` to the tuple's members (no cast at the call site). */
export function isOneOf<const Member>(values: readonly Member[], value: unknown): value is Member {
    const members: readonly unknown[] = values;
    return members.includes(value);
}

/** Keys of `T` whose values are string-literal unions (not plain `string`). */
export type LiteralKeys<T> = {
    [K in keyof T]-?: T[K] extends string ? (string extends T[K] ? never : K) : never;
}[keyof T];

/**
 * `Object.keys` that keeps the key type. Only for records whose keys are the
 * literal keys their type names (like tween props written inline); a value
 * with extra runtime keys would list those too.
 */
export function typedKeys<Key extends string>(record: Readonly<Record<Key, unknown>>): Key[] {
    return Object.keys(record) as Key[];
}

/**
 * `array[index]` for an index the caller knows is in range, typed without
 * `| undefined`. Like LINQ's `ElementAt`, an index out of range throws: that
 * is a broken invariant, never a data condition (check data with `.at()`).
 * Not for arrays that hold `undefined` as a value. Typed arrays work too.
 */
export function elementAt<Element>(array: ArrayLike<Element>, index: number): Element {
    const element = array[index];
    if (element === undefined) throw new RangeError(`Index ${index} is out of range (length ${array.length}).`);
    return element;
}
