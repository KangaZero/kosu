/**
 * Text search, written once. Song select, the settings panel and the beatmap
 * listing's ranking all match words through here, so one query finds the
 * same things in every search box.
 *
 * A query word matches one word of a field in a tier, best first. The strict
 * tiers are osu!lazer's match: a substring, ignoring case
 * (FilterCriteria.OptionalTextFilter in song select, osu-framework's
 * SearchContainer in settings), so kosu finds everything lazer finds. The
 * loose tiers are kosu's own fuzzy find (lazer has none), and a word goes
 * loose only when nothing in the list has it as typed (`looseWords`): spell
 * it right and you get lazer's results, mistype it and the closest show.
 */
import { elementAt } from "@/core/typeHelpers";

/** Latin combining marks (U+0300–U+036F): the accents NFKD splits off letters ("é" → "e" + U+0301). */
const COMBINING_MARKS = /[\u0300-\u036f]/g;
/** Anything that is not a letter or a digit separates words ("FREEDOM DiVE↓" → "freedom dive"). */
const NON_WORD = /[^\p{L}\p{N}]+/gu;
/** Only words with a letter go loose: a mistyped number names another set, not a typo of this one. */
const HAS_LETTER = /\p{L}/u;
const WORD_SEPARATOR = " ";

/** Lowercase, accents stripped, punctuation as spaces; voiced kana stay whole ("ボルト" stays "ボルト"). */
export function normalizeText(text: string | undefined): string {
    return (
        (text ?? "")
            .normalize("NFKD")
            .replace(COMBINING_MARKS, "")
            // NFKD splits voiced kana too ("ボ" → "ホ" + U+3099), and the mark would become a word break.
            .normalize("NFC")
            .toLowerCase()
            .replace(NON_WORD, WORD_SEPARATOR)
            .trim()
    );
}

/** The normalised words of `text` (a query, or one field of something searchable). */
export function searchWords(text: string | undefined): string[] {
    const normal = normalizeText(text);
    return normal ? normal.split(WORD_SEPARATOR) : [];
}

/** One field of something searchable (a title, the tags…) as normalised words. Loose matches stay inside a field. */
export type SearchField = readonly string[];
/** Something searchable: its fields, prepared once by `searchable` and cached by the owner. */
export type Searchable = readonly SearchField[];

export function searchable(fields: readonly (string | undefined)[]): Searchable {
    return fields.map(searchWords).filter((words) => words.length > 0);
}

/**
 * How a query word matched, best first. `exact`, `prefix` and `substring` are
 * lazer's substring match; the rest are kosu's fuzzy tiers:
 * - `joined`: typed without its spaces ("riftwalker" → "rift walker").
 * - `initials`: the first letters of neighbouring words ("fd" → "freedom dive").
 * - `typo`: a few letters wrong, missing, extra or swapped ("sotrks" → "sotarks").
 * - `subsequence`: its letters in order from a word start, fzf-style ("bgdim" → "background dim").
 */
export const MATCH_TIERS = ["exact", "prefix", "substring", "joined", "initials", "typo", "subsequence"] as const;
export type MatchTier = (typeof MATCH_TIERS)[number];

/** Shortest query word tried as initials: one letter would match any word starting with it. */
const MIN_INITIALS_LENGTH = 2;
/** Shortest query word tried as a subsequence: on kosu's bundled sets, three letters ("lcs") matched eight. */
const MIN_SUBSEQUENCE_LENGTH = 4;
/** Neighbouring words a subsequence may run across ("background dim": two). */
const SUBSEQUENCE_WORDS = 2;
/**
 * Typos allowed in a query word: none below 4 letters, one up to 7, two from 8.
 * Stricter than Elasticsearch's AUTO fuzziness (one from 3, two from 6), which on
 * kosu's bundled sets matched "sotrks" to "works" and "lcs" to "lost".
 */
const ONE_TYPO_FROM_LENGTH = 4;
const TWO_TYPOS_FROM_LENGTH = 8;
const ONE_TYPO = 1;
const TWO_TYPOS = 2;

export function allowedTypos(wordLength: number): number {
    if (wordLength < ONE_TYPO_FROM_LENGTH) return 0;
    return wordLength < TWO_TYPOS_FROM_LENGTH ? ONE_TYPO : TWO_TYPOS;
}

/** How far back a swap of two neighbouring letters reaches in the distance table. */
const SWAP_REACH = 2;

/**
 * Optimal string alignment distance: letters inserted, deleted, replaced or two
 * neighbours swapped, each letter edited once. Stops early once every path is
 * past `limit`, returning `limit + 1`. Counts UTF-16 code units, which is one
 * per letter for Latin, kana and kanji.
 */
export function editDistance(left: string, right: string, limit: number): number {
    const tooFar = limit + 1;
    if (Math.abs(left.length - right.length) > limit) return tooFar;
    let twoRowsUp: number[] = [];
    let previous = Array.from({ length: right.length + 1 }, (_, column) => column);
    for (let row = 1; row <= left.length; row++) {
        const current = [row];
        let rowBest = row;
        for (let column = 1; column <= right.length; column++) {
            const replaceCost = left[row - 1] === right[column - 1] ? 0 : 1;
            let distance = Math.min(
                elementAt(previous, column) + 1,
                elementAt(current, column - 1) + 1,
                elementAt(previous, column - 1) + replaceCost
            );
            const swapped =
                row >= SWAP_REACH &&
                column >= SWAP_REACH &&
                left[row - 1] === right[column - SWAP_REACH] &&
                left[row - SWAP_REACH] === right[column - 1];
            if (swapped) distance = Math.min(distance, elementAt(twoRowsUp, column - SWAP_REACH) + 1);
            current.push(distance);
            rowBest = Math.min(rowBest, distance);
        }
        if (rowBest > limit) return tooFar;
        twoRowsUp = previous;
        previous = current;
    }
    return Math.min(elementAt(previous, right.length), tooFar);
}

function isBetter(tier: MatchTier, than: MatchTier | null): boolean {
    return than === null || MATCH_TIERS.indexOf(tier) < MATCH_TIERS.indexOf(than);
}

/** lazer's match within one field: the best of exact word, word prefix and substring. */
function strictTier(word: string, field: SearchField): MatchTier | null {
    let best: MatchTier | null = null;
    for (const candidate of field) {
        if (candidate === word) return "exact";
        if (candidate.startsWith(word)) best = "prefix";
        else if (best === null && candidate.includes(word)) best = "substring";
    }
    return best;
}

function isJoined(word: string, field: SearchField): boolean {
    for (let start = 0; start < field.length; start++) {
        let joined = elementAt(field, start);
        for (let end = start + 1; end < field.length && joined.length < word.length; end++) {
            joined += elementAt(field, end);
            if (joined.startsWith(word)) return true;
        }
    }
    return false;
}

function isInitials(word: string, field: SearchField): boolean {
    if (word.length < MIN_INITIALS_LENGTH) return false;
    return field
        .map((candidate) => candidate.charAt(0))
        .join("")
        .includes(word);
}

/** Within the allowed typos of a whole word, or of a longer word's start (a typo while still typing). */
function isTypo(word: string, field: SearchField): boolean {
    const limit = allowedTypos(word.length);
    if (limit === 0) return false;
    return field.some(
        (candidate) =>
            editDistance(word, candidate, limit) <= limit ||
            (candidate.length > word.length && editDistance(word, candidate.slice(0, word.length), limit) <= limit)
    );
}

function isSubsequence(word: string, field: SearchField): boolean {
    if (word.length < MIN_SUBSEQUENCE_LENGTH) return false;
    const firstLetter = word.codePointAt(0);
    for (let start = 0; start < field.length; start++) {
        const span = field.slice(start, start + SUBSEQUENCE_WORDS).join("");
        if (span.codePointAt(0) !== firstLetter) continue;
        let from = 0;
        let found = true;
        for (const letter of word) {
            const position = span.indexOf(letter, from);
            if (position < 0) {
                found = false;
                break;
            }
            from = position + letter.length;
        }
        if (found) return true;
    }
    return false;
}

/** The loose tiers, tried in this order: a typo reads better than letters scattered across two words. */
const LOOSE_MATCHERS: readonly (readonly [MatchTier, (word: string, field: SearchField) => boolean])[] = [
    ["joined", isJoined],
    ["initials", isInitials],
    ["typo", isTypo],
    ["subsequence", isSubsequence],
];

/** The best tier `word` matches `item` in (loose tiers only when `loose`), or null. */
export function matchWord(word: string, item: Searchable, loose: boolean): MatchTier | null {
    let best: MatchTier | null = null;
    for (const field of item) {
        const tier = strictTier(word, field);
        if (tier === "exact") return tier;
        if (tier !== null && isBetter(tier, best)) best = tier;
    }
    if (best !== null || !loose || !HAS_LETTER.test(word)) return best;
    for (const [tier, matches] of LOOSE_MATCHERS) {
        if (item.some((field) => matches(word, field))) return tier;
    }
    return null;
}

/** The query words no item matches strictly: the only ones allowed to match loosely. */
export function looseWords(words: readonly string[], items: Iterable<Searchable>): ReadonlySet<string> {
    const unmatched = new Set(words);
    for (const item of items) {
        if (unmatched.size === 0) break;
        for (const word of unmatched) if (matchWord(word, item, false) !== null) unmatched.delete(word);
    }
    return unmatched;
}

/** Every word matches `item` (lazer's AND across words); words in `loose` may match loosely. */
export function matchesQuery(words: readonly string[], item: Searchable, loose: ReadonlySet<string>): boolean {
    return words.every((word) => matchWord(word, item, loose.has(word)) !== null);
}
