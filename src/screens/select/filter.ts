import { collectionItemKey } from "@/beatmap/collections";
import { arForPreempt, hitWindowsForOd, odForGreatWindow, preemptForAr } from "@/beatmap/difficultyFormulas";
import type { LibrarySet } from "@/beatmap/Library";
import type { DifficultySummary } from "@/beatmap/types";
import { floorToDecimals, STAR_DECIMALS } from "@/core/format";
import { looseWords, matchesQuery, type Searchable, searchable, searchWords } from "@/core/textMatch";
import { elementAt } from "@/core/typeHelpers";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import type { SongSort } from "@/settings/Settings";

/**
 * Song select search (osu!lazer's FilterQueryParser, trimmed down).
 *
 * Plain words must all appear in the set's text (title, artist, creator,
 * source, tags, difficulty names), matched by `@/core/textMatch`: lazer's
 * substring match, and kosu's fuzzy fallback for a word no set has as typed.
 * `key<op>value` terms filter
 * difficulties numerically: stars/sr, ar, cs, od, hp, bpm, length
 * (seconds, "2:30", "90s", "3m"), objects. A set is shown when at least
 * one difficulty matches; non-matching difficulties are hidden.
 */
export type NumericKey = "stars" | "ar" | "cs" | "od" | "hp" | "bpm" | "length" | "objects";
export type Op = "=" | "!=" | "<" | ">" | "<=" | ">=";

export interface NumericFilter {
    key: NumericKey;
    op: Op;
    value: number;
}

export interface FilterCriteria {
    /** The plain words, normalised (`searchWords`): "Kry.exe" is "kry" and "exe". */
    terms: string[];
    numeric: NumericFilter[];
    /**
     * lazer's collection filter: only difficulties whose
     * `collectionItemKey` is in this set (absent = all beatmaps).
     */
    collection?: ReadonlySet<string> | null;
}

export interface FilterEntry {
    set: LibrarySet;
    /** Difficulties passing the numeric filters (never empty). */
    diffs: DifficultySummary[];
}

/** Written key → filter key. A Map, so a word like `constructor` finds nothing on a prototype. */
const KEY_ALIASES: ReadonlyMap<string, NumericKey> = new Map([
    ["stars", "stars"],
    ["star", "stars"],
    ["sr", "stars"],
    ["ar", "ar"],
    ["cs", "cs"],
    ["od", "od"],
    ["hp", "hp"],
    ["dr", "hp"],
    ["bpm", "bpm"],
    ["length", "length"],
    ["len", "length"],
    ["objects", "objects"],
]);

/** `key<op>value`, e.g. `ar>9`, `length<2:30`. */
const TERM = /^(?<key>[a-z]+)(?<operator><=|>=|!=|==|=|:|<|>)(?<value>.+)$/;

/** Written operator → comparison; `==` and `:` are lazer's other spellings of `=`. */
const OPERATORS: ReadonlyMap<string, Op> = new Map([
    ["=", "="],
    ["==", "="],
    [":", "="],
    ["!=", "!="],
    ["<", "<"],
    [">", ">"],
    ["<=", "<="],
    [">=", ">="],
]);

/**
 * `=`, `!=`, `<=` and `>=` tolerance: half a unit for keys shown as whole
 * numbers (length, objects, BPM), half a tenth for the rest. Stars have
 * none (see `compareStars`).
 */
const WHOLE_NUMBER_TOLERANCE = 0.5;
const DECIMAL_TOLERANCE = 0.05;

export function parseQuery(query: string): FilterCriteria {
    const terms: string[] = [];
    const numeric: NumericFilter[] = [];
    for (const word of query.trim().toLowerCase().split(/\s+/)) {
        if (!word) continue;
        const filter = parseNumericFilter(word);
        if (filter) numeric.push(filter);
        else terms.push(...searchWords(word));
    }
    return { terms, numeric };
}

/** `key<op>value` as a numeric filter, or null when the word is not one (unknown key, unreadable value). */
function parseNumericFilter(word: string): NumericFilter | null {
    const parts = TERM.exec(word)?.groups;
    if (!parts) return null;
    const { key: keyText = "", operator: operatorText = "", value: valueText = "" } = parts;
    const key = KEY_ALIASES.get(keyText);
    const op = OPERATORS.get(operatorText);
    if (key === undefined || op === undefined) return null;
    const value = key === "length" ? parseLength(valueText) : Number.parseFloat(valueText);
    return Number.isFinite(value) ? { key, op, value } : null;
}

/** Length in seconds from "150", "150s", "2:30", "3m", "1m30s". */
export function parseLength(s: string): number {
    const colon = /^(\d+):(\d{1,2})$/.exec(s);
    if (colon) return +elementAt(colon, 1) * 60 + +elementAt(colon, 2);
    const parts = /^(?:(\d+(?:\.\d+)?)m)?(?:(\d+(?:\.\d+)?)s?)?$/.exec(s);
    if (parts && (parts[1] || parts[2])) return (parts[1] ? +parts[1] * 60 : 0) + (parts[2] ? +parts[2] : 0);
    return NaN;
}

function numericValue(d: DifficultySummary, key: NumericKey): number | null {
    switch (key) {
        case "stars":
            return d.stars;
        case "ar":
            return d.ar;
        case "cs":
            return d.cs;
        case "od":
            return d.od;
        case "hp":
            return d.hp;
        case "bpm":
            return d.bpm;
        case "length":
            return d.length / MILLISECONDS_PER_SECOND;
        case "objects":
            return d.circles + d.sliders + d.spinners;
    }
}

function compare(value: number, op: Op, target: number, key: NumericKey): boolean {
    if (key === "stars") return compareStars(value, op, target);
    // Half the displayed step either side, like lazer: ar=9 matches 8.95–9.05
    // (both ends excluded), bpm=180 matches 179.5–180.5.
    const tolerance =
        key === "length" || key === "objects" || key === "bpm" ? WHOLE_NUMBER_TOLERANCE : DECIMAL_TOLERANCE;
    switch (op) {
        case "=":
            return Math.abs(value - target) < tolerance;
        case "!=":
            return Math.abs(value - target) >= tolerance;
        case "<":
            return value < target;
        case ">":
            return value > target;
        case "<=":
            return value <= target + tolerance;
        case ">=":
            return value >= target - tolerance;
    }
}

/**
 * lazer compares stars exactly, ends included, against the rating floored
 * the way it is shown (`formatStars`): stars=4 matches what reads 4.00,
 * and stars>=4 leaves out what reads 3.99.
 */
function compareStars(stars: number, op: Op, target: number): boolean {
    const shown = floorToDecimals(stars, STAR_DECIMALS);
    switch (op) {
        case "=":
            return shown === target;
        case "!=":
            return shown !== target;
        case "<":
            return shown < target;
        case ">":
            return shown > target;
        case "<=":
            return shown <= target;
        case ">=":
            return shown >= target;
    }
}

const searchables = new WeakMap<LibrarySet, Searchable>();

/** The set's text as searchable fields, prepared once per set. */
function searchableOf(set: LibrarySet): Searchable {
    let prepared = searchables.get(set);
    if (prepared === undefined) {
        prepared = searchable([
            set.title,
            set.titleUnicode,
            set.artist,
            set.artistUnicode,
            set.creator,
            set.source,
            set.tags,
            ...set.difficulties.map((difficulty) => difficulty.version),
            set.onlineSetId ? String(set.onlineSetId) : undefined,
        ]);
        searchables.set(set, prepared);
    }
    return prepared;
}

/** The set's difficulties that pass the numeric and collection filters. */
function matchingDifficulties(set: LibrarySet, criteria: FilterCriteria): DifficultySummary[] {
    let difficulties = set.difficulties;
    if (criteria.numeric.length) {
        difficulties = difficulties.filter((difficulty) =>
            criteria.numeric.every((filter) => {
                const value = numericValue(difficulty, filter.key);
                return value !== null && compare(value, filter.op, filter.value, filter.key);
            })
        );
    }
    const members = criteria.collection;
    if (members) difficulties = difficulties.filter((difficulty) => members.has(collectionItemKey(set, difficulty)));
    return difficulties;
}

export function filterSets(sets: readonly LibrarySet[], criteria: FilterCriteria): FilterEntry[] {
    const candidates: FilterEntry[] = [];
    for (const set of sets) {
        const difficulties = matchingDifficulties(set, criteria);
        if (difficulties.length) candidates.push({ set, diffs: difficulties });
    }
    if (!criteria.terms.length) return candidates;
    // A word goes fuzzy only when no set the other filters left has it as typed.
    const loose = looseWords(
        criteria.terms,
        candidates.map((entry) => searchableOf(entry.set))
    );
    return candidates.filter((entry) => matchesQuery(criteria.terms, searchableOf(entry.set), loose));
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });

function maxOf(e: FilterEntry, f: (d: DifficultySummary) => number): number {
    let m = -Infinity;
    for (const d of e.diffs) m = Math.max(m, f(d));
    return m;
}

export function sortEntries(entries: FilterEntry[], sort: SongSort): FilterEntry[] {
    const by =
        (f: (e: FilterEntry) => number, desc = false) =>
        (a: FilterEntry, b: FilterEntry) =>
            (desc ? f(b) - f(a) : f(a) - f(b)) || collator.compare(a.set.title, b.set.title);
    const sorted = entries.slice();
    switch (sort) {
        case "artist":
            sorted.sort(
                (a, b) => collator.compare(a.set.artist, b.set.artist) || collator.compare(a.set.title, b.set.title)
            );
            break;
        case "creator":
            sorted.sort(
                (a, b) => collator.compare(a.set.creator, b.set.creator) || collator.compare(a.set.title, b.set.title)
            );
            break;
        case "difficulty":
            sorted.sort(by((e) => maxOf(e, (d) => d.stars ?? d.od)));
            break;
        case "length":
            sorted.sort(by((e) => maxOf(e, (d) => d.length)));
            break;
        case "bpm":
            sorted.sort(by((e) => maxOf(e, (d) => d.bpm)));
            break;
        case "dateAdded":
            sorted.sort(by((e) => e.set.addedAt, true));
            break;
        case "lastPlayed":
            sorted.sort(by((e) => e.set.lastPlayedAt ?? 0, true));
            break;
        default:
            sorted.sort(
                (a, b) => collator.compare(a.set.title, b.set.title) || collator.compare(a.set.artist, b.set.artist)
            );
    }
    return sorted;
}

/** Mod-adjusted difficulty for display (EZ/HR scaling, then rate on AR/OD). */
export function effectiveAr(ar: number, rate: number): number {
    return arForPreempt(preemptForAr(ar) / rate);
}

export function effectiveOd(od: number, rate: number): number {
    return odForGreatWindow(hitWindowsForOd(od).great / rate);
}
