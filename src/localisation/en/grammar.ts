/** English grammar the dictionary's sentences share: plurals, numbers and lists, by CLDR rules. */

/** English plural categories: "one" for 1, "other" for everything else (CLDR). */
export const englishPlurals = new Intl.PluralRules("en");
export const englishNumbers = new Intl.NumberFormat("en");
/** "A, B, and C": English joins a list with commas and a final ", and" (CLDR `conjunction`). */
export const englishList = new Intl.ListFormat("en", { type: "conjunction" });

/** `count` with the noun in the form English uses for it: "1 beatmap set", "2 beatmap sets". */
export function counted(count: number, one: string, other: string): string {
    return `${englishNumbers.format(count)} ${englishPlurals.select(count) === "one" ? one : other}`;
}
