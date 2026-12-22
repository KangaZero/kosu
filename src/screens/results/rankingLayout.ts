import { clamp01 } from "@/core/math";
import { scaleToReferenceScreen } from "@/core/referenceScreen";
import { elementAt } from "@/core/typeHelpers";
import { goldGrade, isSilverGrade } from "@/gameplay/scoring/grades";
import type { Grade } from "@/storage/ScoreStore";

/**
 * Pure helpers for osu!stable's ranking screen (an imported skin's
 * ranking-panel and friends) and for skinned grade letters elsewhere.
 * Positions are in stable's 1024×768 interface space; items anchored to
 * the right edge give their distance from it (`right`).
 */

/**
 * The elements each ranking button tries, in order, each through the whole
 * skin chain (lazer's LegacyRankingRetryButton / LegacyRankingWatchReplayButton):
 * the ranking screen's own image, else the pause menu's.
 */
export const RANKING_BUTTON_ELEMENTS = {
    retry: ["ranking-retry", "pause-retry"],
    replay: ["ranking-replay", "pause-replay"],
} as const;

/** A ranking button's image: the first of its elements `lookup` finds, or null. */
export function rankingButtonImage<Image>(
    button: keyof typeof RANKING_BUTTON_ELEMENTS,
    lookup: (element: string) => Image | null
): Image | null {
    for (const element of RANKING_BUTTON_ELEMENTS[button]) {
        const image = lookup(element);
        if (image) return image;
    }
    return null;
}

/**
 * The skin element of a grade's letter: ranking-XH … ranking-D, or the
 * -small variant (song select, leaderboards). A failed play (F) has no
 * stable image (stable doesn't rank failed plays): null.
 */
export function rankingGradeElement(grade: Grade, small = false): string | null {
    if (grade === "F") return null;
    return small ? `ranking-${grade}-small` : `ranking-${grade}`;
}

/**
 * Elements to try for a grade, best first: a skin without the silver
 * letters (XH / SH) uses its gold ones.
 */
export function rankingGradeElements(grade: Grade, small = false): string[] {
    const own = rankingGradeElement(grade, small);
    if (!own) return [];
    const gold = isSilverGrade(grade) ? goldGrade(grade) : null;
    return gold ? [own, rankingGradeElement(gold, small) as string] : [own];
}

/** Display units: the largest visible grade image still treated as a letter (see isGradeLetterSized). */
const GRADE_LETTER_MAX_WIDTH = 760;
const GRADE_LETTER_MAX_HEIGHT = 860;

/**
 * Whether a skin's grade image (its visible part, in display units) is a
 * letter that fits kosu's accuracy circle: stable's letters are about
 * 370×420, while some skins paint a whole ranking-screen composition
 * into them (meant for stable's position), which would be lost in the
 * circle.
 */
export function isGradeLetterSized(width: number, height: number): boolean {
    return width > 0 && height > 0 && width <= GRADE_LETTER_MAX_WIDTH && height <= GRADE_LETTER_MAX_HEIGHT;
}

/** Stable's "new layout" (skin.ini Version 2.0 and up) vs Version 1 positions. */
export function usesNewRankingLayout(version: number | undefined): boolean {
    return (version ?? 1) >= 2;
}

/** Width of the classic default skin's score digits (score-0@2x is 66×92), in stable units. */
export const DEFAULT_DIGIT_WIDTH = 33;

export interface Point {
    x: number;
    y: number;
}

/** A point measured from the right edge (x = distance from it). */
export interface RightPoint {
    right: number;
    y: number;
}

export interface LegacyRankingLayout {
    /** ranking-panel, top-left origin. */
    panel: Point;
    /** Total score, top-left of the text; `scoreHeight` is the default font's digit width at stable's scale (see DEFAULT_DIGIT_WIDTH). */
    score: Point;
    scoreHeight: number;
    /** The same for the hit counts, combo and accuracy digits. */
    numberHeight: number;
    /** Centre of the first judgement image (hit300); columns and rows step by these. */
    hitImage: Point;
    /** Judgement images are drawn at this fraction of their size. */
    hitImageScale: number;
    /** Top-left of the first count ("123x" beside hit300). */
    hitCount: Point;
    column: number;
    row: number;
    /** ranking-maxcombo / ranking-accuracy, top-left origin. */
    maxComboLabel: Point;
    accuracyLabel: Point;
    /** Top-left of the max combo and accuracy values. */
    maxCombo: Point;
    accuracy: Point;
    /** ranking-graph, top-left origin, and the plotting box inside it. */
    graph: Point;
    graphBox: { x: number; y: number; w: number; h: number };
    /** ranking-perfect, centre origin. */
    perfect: Point;
    /** The big grade letter, centre origin. */
    grade: RightPoint;
    /** ranking-title, top-right origin. */
    title: RightPoint;
    /** The dark bar behind the title and the song info. */
    headerHeight: number;
    /** ranking-retry / ranking-replay, right origin at the screen's right edge (centre y). */
    retryY: number;
    replayY: number;
    /** Where ranking-replay goes when there's no retry button. */
    replayAloneY: number;
    /** Mod icons: the first one's right edge and top; each next one `modStep` to the left. */
    mods: RightPoint;
    modStep: number;
}

/** The positions that differ between stable's Version 2+ and Version 1 ranking layouts. */
interface VersionPositions {
    /** ranking-panel's top. */
    panelY: number;
    /** McOsu's score font scale (before its 640×480 → 1024×768 factor). */
    fontScale: number;
    /** Top of ranking-maxcombo / ranking-accuracy. */
    labelY: number;
    /** ranking-graph's top. */
    graphY: number;
    /** The first hit count's top, below the panel's top. */
    hitCountOffsetY: number;
    /** How much lower the graph's plotting box sits (v1's graph is 8px lower). */
    graphBoxDrop: number;
    /** ranking-perfect's centre x. */
    perfectX: number;
    /** The big grade letter's centre y. */
    gradeY: number;
    /** The dark bar behind the title and the song info. */
    headerHeight: number;
}

/** Stable units: the Version 2+ ("new layout") positions, then the Version 1 ones (see legacyRankingLayout). */
const NEW_LAYOUT_POSITIONS: VersionPositions = {
    panelY: 102,
    fontScale: 1.3,
    labelY: 480,
    graphY: 608,
    hitCountOffsetY: 133,
    graphBoxDrop: 0,
    perfectX: 416,
    gradeY: 320,
    headerHeight: 96,
};
const OLD_LAYOUT_POSITIONS: VersionPositions = {
    panelY: 74,
    fontScale: 1.05,
    labelY: 500,
    graphY: 576,
    hitCountOffsetY: 118,
    graphBoxDrop: 8,
    perfectX: 320,
    gradeY: 272,
    headerHeight: 70,
};

/** McOsu's 640×480 units to stable's 1024×768 ones. */
const MCOSU_TO_STABLE_SCALE = 1.6;
/** McOsu: the score digit is 20 of its units, the count digits 17. */
const SCORE_DIGIT_UNITS = 20;
const COUNT_DIGIT_UNITS = 17;
/** Stable units below the panel's top: the score, the first judgement image, and the combo / accuracy values. */
const SCORE_OFFSET_Y = 16;
const HIT_IMAGE_OFFSET_Y = 158;
const VALUE_OFFSET_Y = 430;
/** Stable units: the graph's plotting box sits this far in from ranking-graph's corner. */
const GRAPH_BOX_INSET = 7;
/** Smallest scale for the 1024×768 space, so a tiny window never collapses it. */
const MIN_LEGACY_RANKING_SCALE = 0.1;

/**
 * osu!stable's ranking screen positions for a skin.ini Version, from the
 * osu! wiki (Skinning/Interface: ranking-panel at (0,102) in Version 2+
 * and (0,74) in Version 1, the grade 192px from the right at a height of
 * 320 / 272, ranking-graph at (256,608) / (256,576) with its 301×141 box
 * 7px in and v1's graph 8px lower, ranking-maxcombo (8,480) / (8,500),
 * ranking-accuracy (291,480) / (291,500), ranking-perfect (416,688) /
 * (320,688), ranking-retry at 576 and ranking-replay at 672 or 576). The
 * score and the hit count grid inside the panel follow McOsu's measured
 * reproduction of stable (scaled from its 640×480 units).
 */
export function legacyRankingLayout(version: number | undefined): LegacyRankingLayout {
    const v2 = usesNewRankingLayout(version);
    const positions = v2 ? NEW_LAYOUT_POSITIONS : OLD_LAYOUT_POSITIONS;
    const panel = { x: 0, y: positions.panelY };
    // McOsu: the score font at 1.3× (v2) / 1.05× (v1) of a 20 (score) or 17 (counts) unit digit.
    const fontScale = positions.fontScale * MCOSU_TO_STABLE_SCALE;
    const labelY = positions.labelY;
    // McOsu: combo and accuracy values 269 of its units (×1.6) below the panel's top in both layouts.
    const valueY = panel.y + VALUE_OFFSET_Y;
    const graph = { x: 256, y: positions.graphY };
    return {
        panel,
        score: { x: 178, y: panel.y + SCORE_OFFSET_Y },
        scoreHeight: SCORE_DIGIT_UNITS * fontScale,
        numberHeight: COUNT_DIGIT_UNITS * fontScale,
        hitImage: { x: 64, y: panel.y + HIT_IMAGE_OFFSET_Y },
        hitImageScale: 0.5,
        // Counts sit beside their image, a little higher on v1 panels.
        hitCount: { x: 128, y: panel.y + positions.hitCountOffsetY },
        column: 320,
        row: 96,
        maxComboLabel: { x: 8, y: labelY },
        accuracyLabel: { x: 291, y: labelY },
        maxCombo: { x: 24, y: valueY },
        accuracy: { x: 312, y: valueY },
        graph,
        graphBox: {
            x: graph.x + GRAPH_BOX_INSET,
            y: graph.y + GRAPH_BOX_INSET + positions.graphBoxDrop,
            w: 301,
            h: 141,
        },
        perfect: { x: positions.perfectX, y: 688 },
        grade: { right: 192, y: positions.gradeY },
        title: { right: 32, y: 0 },
        headerHeight: positions.headerHeight,
        retryY: 576,
        replayY: 672,
        replayAloneY: 576,
        mods: { right: 32, y: 416 },
        modStep: 32,
    };
}

/**
 * Scale that fits stable's 1024×768 space into a screen: the height
 * decides (stable widens the space on widescreen, keeping right-anchored
 * items at the right edge); a screen narrower than 4:3 scales by width.
 */
export function legacyRankingScale(w: number, h: number): number {
    return Math.max(MIN_LEGACY_RANKING_SCALE, scaleToReferenceScreen(w, h));
}

/** Segments at or above this average health are drawn green. */
export const HALF_HEALTH = 0.5;

/**
 * The HP graph's polyline in its box: points (x, y) with y down, and
 * whether each segment is at or above half health (stable draws those
 * green, the rest red). Times map linearly over the samples' span, in
 * time order.
 */
export function healthGraphPoints(
    unsorted: readonly (readonly [number, number])[],
    box: { x: number; y: number; w: number; h: number }
): { points: Point[]; high: boolean[] } {
    // Samples can arrive out of order (the end-of-map sample after a seek past it).
    const samples = unsorted.filter((s) => Number.isFinite(s[0])).sort((a, b) => a[0] - b[0]);
    const firstSample = samples[0];
    const lastSample = samples.at(-1);
    if (!firstSample || !lastSample) return { points: [], high: [] };
    const startTime = firstSample[0];
    const span = Math.max(1, lastSample[0] - startTime);
    const healths = samples.map(([, health]) => (Number.isFinite(health) ? clamp01(health) : 0));
    const points = samples.map(([time], index) => ({
        x: box.x + ((time - startTime) / span) * box.w,
        y: box.y + (1 - elementAt(healths, index)) * box.h,
    }));
    // A segment is green when its average health is at least half.
    const high = healths.slice(1).map((health, index) => (elementAt(healths, index) + health) / 2 >= HALF_HEALTH);
    return { points, high };
}

/**
 * The judgement image beside each hit count, in panel order (300, 100,
 * 50 in the left column; geki, katu, miss in the right), with stable's
 * fallbacks for skins that lack the combo-end images.
 */
export const HIT_COUNT_IMAGES: readonly (readonly string[])[] = [
    ["hit300"],
    ["hit100"],
    ["hit50"],
    ["hit300g", "hit300"],
    ["hit100k", "hit100"],
    ["hit0"],
];

/** What legacyRankingSource needs of a skin chain layer. */
export interface RankingLayer<S> {
    skin: S | null;
    textures?: boolean;
}

/**
 * The skin whose stable ranking screen to show: the first layer (beatmap
 * skin, then the selected skin) that provides ranking-panel, never
 * kosu's own default skin (which keeps the lazer-style results). null =
 * show kosu's results.
 */
export function legacyRankingSource<S extends { texture(name: string): unknown }>(
    layers: readonly RankingLayer<S>[],
    defaultSkin: S | null
): S | null {
    for (const l of layers) {
        if (!l.skin || l.skin === defaultSkin || l.textures === false) continue;
        if (l.skin.texture("ranking-panel")) return l.skin;
    }
    return null;
}

/**
 * The first of `names` an imported skin layer provides (not kosu's
 * default skin), e.g. a grade letter only an imported skin would have.
 */
export function importedSkinElement<T>(
    layers: readonly RankingLayer<{ texture(name: string): T | null }>[],
    defaultSkin: unknown,
    names: readonly string[]
): T | null {
    for (const name of names) {
        for (const l of layers) {
            if (!l.skin || l.skin === defaultSkin || l.textures === false) continue;
            const t = l.skin.texture(name);
            if (t) return t;
        }
    }
    return null;
}
