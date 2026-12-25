/** Japanese grammar the dictionary's sentences share: counters, numbers, lists and spacing. */

/** The full-width space Japanese puts after a ？ or ！ that ends a sentence mid-text (U+3000). */
export const IDEOGRAPHIC_SPACE = "\u3000";

export const japaneseNumbers = new Intl.NumberFormat("ja");
/** "A、B、C": Japanese joins a list with the ideographic comma (CLDR `conjunction`). */
export const japaneseList = new Intl.ListFormat("ja", { type: "conjunction" });

/** Japanese has no plural forms: a count takes a counter word instead ("3 件"). */
export function counted(count: number, counter: string): string {
    return `${japaneseNumbers.format(count)} ${counter}`;
}
