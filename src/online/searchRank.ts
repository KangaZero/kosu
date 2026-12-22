import {
    looseWords,
    type MatchTier,
    matchWord,
    normalizeText,
    type Searchable,
    searchable,
    searchWords,
} from "@/core/textMatch";
import type { OnlineSet } from "@/online/providers";
import { RankStatus } from "@/online/rankStatus";

/**
 * Re-ranks beatmap search results. The mirrors return matches in their
 * own order (SayoBot's put a 42-million-play map 7th behind a 715-play
 * one), so a batch is sorted here by how well the query matches the
 * title and artist first, then by how popular the set is, the way the
 * osu! website's relevance order feels. Words match through
 * `@/core/textMatch`, the matcher song select and settings use.
 */

/** How many times the title and artist count next to the other fields. */
const MAIN_FIELDS_WEIGHT = 2;
/** Credit for lazer's mid-word match ("zenith" inside "bluezenith"): a real match, but not a word start. */
const SUBSTRING_CREDIT = 0.5;
/**
 * Credit for a fuzzy match, a quarter of a word start: a set it lifts passes the sets the word misses unless they
 * are far more popular (in the mapper field alone it is worth about 5.6× the plays).
 */
const FUZZY_CREDIT = 0.25;
/** Coverage credit per match tier; a word start counts fully, as it always has. */
const TIER_CREDIT: Readonly<Record<MatchTier, number>> = {
    exact: 1,
    prefix: 1,
    substring: SUBSTRING_CREDIT,
    joined: FUZZY_CREDIT,
    initials: FUZZY_CREDIT,
    typo: FUZZY_CREDIT,
    subsequence: FUZZY_CREDIT,
};

/** A set's text as the ranking reads it, prepared once per batch. */
interface RankedText {
    /** Title and artist, in both scripts: what a search is mostly for. */
    readonly main: Searchable;
    /** The main fields plus mapper, source and tags. */
    readonly all: Searchable;
}

function rankedText(set: OnlineSet): RankedText {
    const mainFields = [set.title, set.titleUnicode, set.artist, set.artistUnicode];
    return { main: searchable(mainFields), all: searchable([...mainFields, set.creator, set.source, set.tags]) };
}

/** The query as one batch reads it. */
interface RankQuery {
    /** The whole query, normalised. */
    readonly phrase: string;
    readonly words: readonly string[];
    /** The words no set in the batch has as typed: only these may match loosely (`looseWords`). */
    readonly loose: ReadonlySet<string>;
}

/** How much of the query a field set covers: each word's credit for its best match (`TIER_CREDIT`), averaged. */
function coverage(query: RankQuery, item: Searchable): number {
    if (query.words.length === 0) return 0;
    let credit = 0;
    for (const word of query.words) {
        const tier = matchWord(word, item, query.loose.has(word));
        if (tier !== null) credit += TIER_CREDIT[tier];
    }
    return credit / query.words.length;
}

/** Score bonuses for an exact title / artist match and an exact mapper match. */
const EXACT_MATCH_BONUS = 0.5;
const EXACT_MAPPER_BONUS = 1.5;
/** How much favourites count next to plays (both on a log scale). */
const FAVOURITE_WEIGHT = 0.5;
/** How many times popularity text relevance weighs in the ranking score. */
const RELEVANCE_WEIGHT = 3;

const RANKED_LIKE = new Set<number>([RankStatus.Ranked, RankStatus.Approved, RankStatus.Qualified, RankStatus.Loved]);

/** Text relevance: title and artist matter most, then mapper, source and tags; whole-phrase titles on top. */
function textRelevance(set: OnlineSet, text: RankedText, query: RankQuery): number {
    if (query.words.length === 0) return 0;
    const { phrase } = query;
    let score = MAIN_FIELDS_WEIGHT * coverage(query, text.main) + coverage(query, text.all);
    // The whole query as a phrase in the title or artist ("blue zenith" in "Blue Zenith (Cut Ver.)",
    // "camellia" as the artist): artist searches rank like title searches.
    const title = normalizeText(`${set.title} ${set.titleUnicode ?? ""}`);
    const artist = normalizeText(`${set.artist} ${set.artistUnicode ?? ""}`);
    if (` ${title} `.includes(` ${phrase} `) || ` ${artist} `.includes(` ${phrase} `)) score += 1;
    // …and the title or artist being exactly it, ignoring a trailing "(Cut Ver.)"-style note.
    const withoutNote = (field: string) => normalizeText(field.replace(/\s*[([].*[)\]]\s*$/, ""));
    if (
        withoutNote(set.title) === phrase ||
        withoutNote(set.artist) === phrase ||
        normalizeText(set.artistUnicode) === phrase
    ) {
        score += EXACT_MATCH_BONUS;
    }
    // Mapper searches ("sotarks") should surface that mapper's sets.
    if (normalizeText(set.creator) === phrase) score += EXACT_MAPPER_BONUS;
    return score;
}

/** Popularity on a log scale: plays (≈0–8), favourites a little, ranked/loved sets a step up. */
export function popularity(set: OnlineSet): number {
    const plays = Math.log10(Math.max(0, set.playCount) + 1);
    const favs = Math.log10(Math.max(0, set.favouriteCount ?? 0) + 1);
    return plays + FAVOURITE_WEIGHT * favs + (RANKED_LIKE.has(set.approved) ? 1 : 0);
}

/**
 * The ranking score: relevance weighs 3× popularity, so a set that
 * matches the query clearly beats a more popular set that only mentions
 * it in its tags, while among equally good matches the popular one wins.
 */
function searchScore(set: OnlineSet, text: RankedText, query: RankQuery): number {
    return RELEVANCE_WEIGHT * textRelevance(set, text, query) + popularity(set);
}

/** Sort a batch of results best first (stable for ties, keeping the mirror's order). */
export function rankSearchResults<Result extends OnlineSet>(sets: readonly Result[], query: string): Result[] {
    const entries = sets.map((set, index) => ({ set, index, text: rankedText(set) }));
    const words = searchWords(query);
    const rankQuery: RankQuery = {
        phrase: normalizeText(query),
        words,
        loose: looseWords(
            words,
            entries.map((entry) => entry.text.all)
        ),
    };
    return entries
        .map((entry) => ({ ...entry, score: searchScore(entry.set, entry.text, rankQuery) }))
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .map((entry) => entry.set);
}
