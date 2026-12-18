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
