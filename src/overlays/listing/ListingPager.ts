/**
 * Data side of the beatmap listing: what a query is, which filters each
 * mirror can honour, and a pager that streams result pages for one query
 * (dedupes, applies the client-side status filter, aborts on dispose).
 */

import { type Labelled, labelledValues } from "@/core/labelled";
import { Signal } from "@/core/Signal";
import { type Strings, strings } from "@/localisation";
import { InvalidMirrorJsonError, isAbortError, type ListOptions, type ListResult } from "@/online/BeatmapApi";
import {
    isStandardSet,
    type ListKind,
    minoGenreIds,
    minoLangIds,
    type OnlineSet,
    type ProviderId,
    statusFilter,
} from "@/online/providers";
import { RankStatus } from "@/online/rankStatus";

export const LISTING_TABS = ["latest", "popular", "random", "favourites", "search"] as const;
export type ListingTab = (typeof LISTING_TABS)[number];
export const STATUS_CHOICES = ["any", "ranked", "loved", "qualified", "pending", "graveyard"] as const;
export type StatusChoice = (typeof STATUS_CHOICES)[number];

export interface ListingQuery {
    tab: ListingTab;
    keyword: string;
    /** SayoBot-style genre mask (1 = any). */
    genre: number;
    /** SayoBot-style language mask (1 = any). */
    lang: number;
    status: StatusChoice;
}

/** The category tabs, captioned in the active language. */
export function listingTabs(): Labelled<ListingTab>[] {
    return labelledValues(LISTING_TABS, strings().listing.tabs);
}

/** The status filter's choices, captioned in the active language. */
export function statusChoices(): Labelled<StatusChoice>[] {
    return labelledValues(STATUS_CHOICES, strings().listing.statuses);
}

/** `approved` codes per status choice (ranked includes approved, pending includes WIP). */
const STATUS_CODES: Record<StatusChoice, number[]> = {
    any: [],
    ranked: [RankStatus.Ranked, RankStatus.Approved],
    loved: [RankStatus.Loved],
    qualified: [RankStatus.Qualified],
    pending: [RankStatus.Pending, RankStatus.Wip],
    graveyard: [RankStatus.Graveyard],
};

type GenreName = keyof Strings["listing"]["genres"];
type LanguageName = keyof Strings["listing"]["languages"];

/** A filter mask with the dictionary key that names it. */
interface FilterMask<Name> {
    readonly value: number;
    readonly name: Name;
}

// Masks from the old genres page (SayoBot's bit values).
const GENRES: readonly FilterMask<GenreName>[] = [
    { value: 1, name: "any" },
    { value: 4, name: "videoGame" },
    { value: 8, name: "anime" },
    { value: 16, name: "rock" },
    { value: 32, name: "pop" },
    { value: 128, name: "novelty" },
    { value: 1024, name: "electronic" },
    { value: 2 | 64 | 256, name: "other" },
];

const LANGUAGES: readonly FilterMask<LanguageName>[] = [
    { value: 1, name: "any" },
    { value: 4, name: "english" },
    { value: 8, name: "japanese" },
    { value: 16, name: "chinese" },
    { value: 64, name: "korean" },
    { value: 128, name: "french" },
    { value: 256, name: "german" },
    { value: 32, name: "instrumental" },
    { value: 2 | 1024, name: "other" },
];

/** `masks` captioned from `labels` (read when the filter row is built). */
function labelledMasks<Name extends string>(
    masks: readonly FilterMask<Name>[],
    labels: Readonly<Record<Name, string>>
): Labelled<number>[] {
    return masks.map((mask) => ({ value: mask.value, label: labels[mask.name] }));
}

/**
 * Genre choices the browse mirror can filter by. SayoBot filters
 * server-side; Mino only maps some genres to osu! ids (filtered per page).
 */
export function genreChoices(provider: ProviderId): Labelled<number>[] {
    const genres = GENRES.filter(
        (genre) => provider === "sayobot" || genre.value === 1 || minoGenreIds(genre.value) !== null
    );
    return labelledMasks(genres, strings().listing.genres);
}

export function languageChoices(provider: ProviderId): Labelled<number>[] {
    const languages = LANGUAGES.filter(
        (language) => provider === "sayobot" || language.value === 1 || minoLangIds(language.value) !== null
    );
    return labelledMasks(languages, strings().listing.languages);
}

/** Genre/language rows apply to the browsing tabs only. */
export function supportsGenreFilter(tab: ListingTab): boolean {
    return tab === "latest" || tab === "popular" || tab === "random";
}

export function statusPredicate(choice: StatusChoice): ((s: OnlineSet) => boolean) | null {
    const preds = STATUS_CODES[choice].map((c) => statusFilter(c)).filter((p) => p !== null);
    if (!preds.length) return null;
    return (s) => preds.some((p) => p(s));
}

export function sameQuery(a: ListingQuery, b: ListingQuery): boolean {
    return (
        a.tab === b.tab && a.keyword === b.keyword && a.genre === b.genre && a.lang === b.lang && a.status === b.status
    );
}

export interface PagerSource {
    list(kind: ListKind, opts: ListOptions): Promise<ListResult>;
    setInfo(sid: number, signal?: AbortSignal): Promise<OnlineSet | null>;
    /** Favourite set ids, newest first. */
    favourites(): number[];
    /** Minimal metadata for a favourite the mirror no longer knows. */
    fallback(sid: number): OnlineSet;
}

export type PagerState = "idle" | "loading" | "error" | "end";

const PAGE_SIZE = 30;
const FAVOURITES_PAGE = 12;
/** Pages in a row that added nothing (filters too narrow) before giving up. */
const MAX_EMPTY_PAGES = 6;

/** What the footer shows for a failed page: kosu's own errors in the active language, the browser's as they are. */
function mirrorErrorMessage(error: unknown): string {
    if (error instanceof InvalidMirrorJsonError) return strings().listing.errors.invalidJson;
    return error instanceof Error ? error.message : String(error);
}

/** Streams pages for one query; create a new pager when the query changes. */
export class ListingPager {
    readonly sets: OnlineSet[] = [];
    readonly changed = new Signal<[]>();
    state: PagerState = "idle";
    error = "";
    private readonly seen = new Set<number>();
    private readonly controller = new AbortController();
    private readonly accept: ((s: OnlineSet) => boolean) | null;
    private readonly favouriteIds: number[] | null;
    private offset = 0;
    private emptyPages = 0;

    constructor(
        private readonly source: PagerSource,
        readonly query: ListingQuery
    ) {
        this.accept = statusPredicate(query.status);
        this.favouriteIds = query.tab === "favourites" ? source.favourites() : null;
        if (query.tab === "search" && !query.keyword.trim()) this.state = "end";
    }

    get disposed(): boolean {
        return this.controller.signal.aborted;
    }

    dispose(): void {
        this.controller.abort();
        this.changed.clear();
    }

    async loadMore(): Promise<void> {
        if (this.state === "loading" || this.state === "end" || this.disposed) return;
        this.setState("loading");
        try {
            const page = await this.fetchPage();
            if (this.disposed) return;
            let added = 0;
            for (const s of page.sets) {
                if (this.seen.has(s.sid) || (this.accept && !this.accept(s))) continue;
                this.seen.add(s.sid);
                this.sets.push(s);
                added++;
            }
            this.emptyPages = added ? 0 : this.emptyPages + 1;
            this.setState(page.end || this.emptyPages >= MAX_EMPTY_PAGES ? "end" : "idle");
        } catch (e) {
            if (this.disposed || isAbortError(e)) return;
            this.error = mirrorErrorMessage(e);
            this.setState("error");
        }
    }

    retry(): void {
        if (this.state !== "error") return;
        this.state = "idle";
        void this.loadMore();
    }

    private setState(s: PagerState): void {
        this.state = s;
        this.changed.emit();
    }

    private async fetchPage(): Promise<{ sets: OnlineSet[]; end: boolean }> {
        const q = this.query;
        const signal = this.controller.signal;
        if (q.tab === "favourites") return this.favouritesPage(signal);
        if (q.tab === "search") {
            const keyword = q.keyword.trim();
            const lead: OnlineSet[] = [];
            // A bare number is most likely a set id: show that set first.
            if (this.offset === 0 && /^\d{1,9}$/.test(keyword)) {
                const hit = await this.source.setInfo(Number(keyword), signal).catch((e) => {
                    if (isAbortError(e)) throw e;
                    return null;
                });
                if (hit && isStandardSet(hit)) lead.push(hit);
            }
            const r = await this.source.list("search", {
                offset: this.offset,
                limit: PAGE_SIZE,
                keyword,
                signal,
                standardOnly: true,
            });
            this.offset = r.nextOffset;
            return { sets: lead.concat(r.sets), end: r.end };
        }
        const filtered = supportsGenreFilter(q.tab) && (q.genre !== 1 || q.lang !== 1);
        const kind: ListKind = filtered ? "genre" : q.tab;
        const random = kind === "random";
        const r = await this.source.list(kind, {
            // Random pages pick their own offset every time.
            offset: random ? undefined : this.offset,
            limit: PAGE_SIZE,
            genre: q.genre,
            lang: q.lang,
            signal,
            standardOnly: true,
        });
        this.offset = r.nextOffset;
        return { sets: r.sets, end: random ? false : r.end };
    }

    private async favouritesPage(signal: AbortSignal): Promise<{ sets: OnlineSet[]; end: boolean }> {
        const ids = this.favouriteIds ?? [];
        const slice = ids.slice(this.offset, this.offset + FAVOURITES_PAGE);
        const sets = await Promise.all(
            slice.map(async (sid) => {
                try {
                    return (await this.source.setInfo(sid, signal)) ?? this.source.fallback(sid);
                } catch (e) {
                    if (isAbortError(e)) throw e;
                    return this.source.fallback(sid);
                }
            })
        );
        this.offset += slice.length;
        return { sets, end: this.offset >= ids.length };
    }
}
