/**
 * kosu's tab icon (favicon) as SVG text, and the beat pulse it plays while
 * music is on (the favicon plan's B1 + M1, round 5).
 *
 * B1: the menu logo's look in miniature. A KangaColors.card disc, a
 * strokeFrom → strokeTo diagonal gradient ring (brandGradient("diagonal")),
 * and Unbounded 900's "k" as a path: a favicon can't load web fonts.
 * public/favicon.svg, favicon-32.png and apple-touch-icon.png are rendered
 * from this module by tools/favicon.ts, so the colours stay in theme.ts.
 *
 * M1: once every four beats of the song, the disc dips and recovers.
 */
import type { BeatState } from "@/app/MusicController";
import { cssHex } from "@/core/color";
import { KangaColors } from "@/ui/theme";

/** The icon's coordinate space: a 100 × 100 viewBox. */
const VIEW_SIZE = 100;
const CENTRE = VIEW_SIZE / 2;
/** Gap between the ring and the edge of the favicon (viewBox units): keeps antialiasing off the edge. */
const FAVICON_INSET = 1;
/** Gap around the disc on the home-screen tile (viewBox units): ~12 % padding, as touch icons expect. */
const TILE_INSET = 12;
/** Ring width as a fraction of the icon: the logo's 5.5 % is under a pixel at 16 px (plan round 1). */
const RING_SCALE = 0.14;
/** The "k"'s em size as a fraction of the favicon (plan round 1 default), scaled down for a padded tile. */
const GLYPH_SIZE = 0.62;
/** Unbounded's letters are wide: the plan's round 2 nudge that sits its "k" inside the disc. */
const UNBOUNDED_OPTICAL_SCALE = 0.86;
/** The icon's accessible name; Biome's a11y rule wants every SVG titled. */
const ICON_TITLE = "kosu";
/** Decimal places kept in coordinates (plenty at 180 px) and in the glyph's scale (its path is in 1000s): short, stable strings. */
const COORDINATE_DECIMALS = 2;
const SCALE_DECIMALS = 4;

/**
 * Unbounded (SIL Open Font License, google/fonts ofl/unbounded) "k" at weight
 * 900, outlined once with fontTools' SVGPathPen: font units, y up.
 */
const GLYPH_PATH = "M302 197 234 219 521 575H779L272 0H48V770H302ZM357 278 553 403 793 0H511Z";
const GLYPH_UNITS_PER_EM = 1000;
/** The glyph's bounding box in font units (fontTools BoundsPen). */
const GLYPH_MIN_X = 48;
const GLYPH_MAX_X = 793;
const GLYPH_MIN_Y = 0;
const GLYPH_MAX_Y = 770;

/** Beats between two pulses: a semibreve in 4/4, so each pulse lands on a bar's downbeat. */
export const BEATS_PER_PULSE = 4;
/** How long one dip lasts (ms), slower than the menu logo's beat pulse (plan round 4). */
export const PULSE_MS = 350;
/** How far the disc shrinks at the bottom of a dip: 1 → 0.92 → 1. */
export const PULSE_DEPTH = 0.08;

const fixed = (value: number, decimals = COORDINATE_DECIMALS): number => Number(value.toFixed(decimals));

export interface TabIconOptions {
    /** A home-screen tile: a full KangaColors.background square with padding (apple-touch-icon). */
    tile: boolean;
}

/** The icon at `scale` (1 at rest; a pulse shrinks the disc, ring and "k" together). */
export function tabIconSvg(scale: number, { tile }: TabIconOptions = { tile: false }): string {
    const inset = tile ? TILE_INSET : FAVICON_INSET;
    const radius = (CENTRE - inset) * scale;
    const ringWidth = VIEW_SIZE * RING_SCALE * scale;
    const ringRadius = radius - ringWidth / 2;
    const glyphEm = VIEW_SIZE * GLYPH_SIZE * UNBOUNDED_OPTICAL_SCALE * (radius / (CENTRE - FAVICON_INSET));
    const glyphScale = glyphEm / GLYPH_UNITS_PER_EM;
    const glyphX = CENTRE - (glyphScale * (GLYPH_MIN_X + GLYPH_MAX_X)) / 2;
    const glyphY = CENTRE + (glyphScale * (GLYPH_MIN_Y + GLYPH_MAX_Y)) / 2;
    const background = tile
        ? `<rect fill="${cssHex(KangaColors.background)}" height="${VIEW_SIZE}" width="${VIEW_SIZE}"/>`
        : "";
    return (
        `<svg viewBox="0 0 ${VIEW_SIZE} ${VIEW_SIZE}" xmlns="http://www.w3.org/2000/svg">` +
        `<title>${ICON_TITLE}</title>` +
        `<defs><linearGradient id="ring" x1="0" x2="1" y1="0" y2="1">` +
        `<stop offset="0" stop-color="${cssHex(KangaColors.strokeFrom)}"/>` +
        `<stop offset="1" stop-color="${cssHex(KangaColors.strokeTo)}"/></linearGradient></defs>` +
        background +
        `<circle cx="${CENTRE}" cy="${CENTRE}" fill="${cssHex(KangaColors.card)}" r="${fixed(ringRadius)}"/>` +
        `<path d="${GLYPH_PATH}" fill="${cssHex(KangaColors.foreground)}" ` +
        `transform="translate(${fixed(glyphX)} ${fixed(glyphY)}) scale(${fixed(glyphScale, SCALE_DECIMALS)} ${-fixed(glyphScale, SCALE_DECIMALS)})"/>` +
        `<circle cx="${CENTRE}" cy="${CENTRE}" fill="none" r="${fixed(ringRadius)}" stroke="url(#ring)" stroke-width="${fixed(ringWidth)}"/>` +
        `</svg>`
    );
}

/** The icon at `scale` as a URL a `<link rel="icon">` can take. */
export function tabIconHref(scale: number): string {
    return `data:image/svg+xml,${encodeURIComponent(tabIconSvg(scale))}`;
}

/** `index` counted round the pulse group, also before the first timing point (negative beat indices). */
const beatInGroup = (index: number): number => ((index % BEATS_PER_PULSE) + BEATS_PER_PULSE) % BEATS_PER_PULSE;

/**
 * The disc's scale for the song's beat right now, worked out from scratch on
 * every call (no state), so a late or skipped timer tick can't miss or repeat
 * a pulse. 1 while the beat is unknown (online previews have no timing points).
 */
export function pulseScale(beat: Pick<BeatState, "beatLength" | "phase" | "beatIndex">): number {
    if (beat.beatLength <= 0) return 1;
    const sinceGroupStart = (beatInGroup(beat.beatIndex) + beat.phase) * beat.beatLength;
    if (sinceGroupStart >= PULSE_MS) return 1;
    return 1 - PULSE_DEPTH * Math.sin((sinceGroupStart / PULSE_MS) * Math.PI);
}

/** What decides whether the tab icon may move at all. */
export interface TabIconGate {
    /** Settings → Graphics → "Animated tab icon". */
    animated: boolean;
    reducedMotion: boolean;
    /** Master × music volume: a muted song has no beat to show. */
    musicVolume: number;
}

/** Whether the icon may pulse (and so whether its timer runs at all). */
export function tabIconMayPulse(gate: TabIconGate): boolean {
    return gate.animated && !gate.reducedMotion && gate.musicVolume > 0;
}
