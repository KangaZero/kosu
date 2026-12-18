/** A value with the text that names it in a dropdown or a tab strip. */
export interface Labelled<Value> {
    readonly value: Value;
    readonly label: string;
}

/**
 * One entry per member of `values`, in the tuple's order. `labels` has to
 * name every member, so a value added to the tuple can't be left out of the
 * controls that offer it.
 */
export function labelledValues<const Member extends string>(
    values: readonly Member[],
    labels: Readonly<Record<Member, string>>
): Labelled<Member>[] {
    return values.map((value) => ({ value, label: labels[value] }));
}
