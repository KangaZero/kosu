import { hslColor, lerpColor } from "@/core/color";
import { elementAt } from "@/core/typeHelpers";
import type { ModCategory } from "@/gameplay/mods";
import { RankStatus } from "@/online/rankStatus";
import type { Grade } from "@/storage/ScoreStore";

/** lazer's global shear (OsuGame.SHEAR): a top edge leans right by 0.2 × the height. */
export const SHEAR = 0.2;

/**
 * Visual language, modelled on osu!lazer's OsuColour + OverlayColourProvider.
 * Every component pulls colours/sizes from here so the look can be tuned
 * in one place.
 */

export const Colors = {
    white: 0xffffff,
    black: 0x000000,

    pinkLighter: 0xffddee,
    pinkLight: 0xff99cc,
    pink: 0xff66aa,
    pinkDark: 0xcc5288,
    pinkDarker: 0xbb1177,

    purpleLighter: 0xeeeeff,
    purpleLight: 0xaa88ff,
    purple: 0x8866ee,
    purpleDark: 0x6644cc,
    purpleDarker: 0x441188,

    blueLighter: 0xddffff,
    blueLight: 0x99eeff,
    blue: 0x66ccff,
    blueDark: 0x44aadd,
    blueDarker: 0x2299bb,

    yellowLighter: 0xffffdd,
    yellowLight: 0xffff99,
    yellow: 0xffcc22,
    yellowDark: 0xeeaa00,
    yellowDarker: 0xcc6600,

    greenLighter: 0xeeffcc,
    greenLight: 0xb3d944,
    green: 0x88b300,
    greenDark: 0x668800,
    greenDarker: 0x445500,

    redLighter: 0xffeeee,
    redLight: 0xff7777,
    red: 0xed1121,
    redDark: 0xba0011,
    redDarker: 0x870000,

    orange: 0xffa200,
    lime: 0x88ff00,

    gray0: 0x000000,
    gray1: 0x111111,
    gray2: 0x222222,
    gray3: 0x333333,
    gray4: 0x444444,
    gray5: 0x555555,
    gray6: 0x666666,
    gray7: 0x777777,
    gray8: 0x888888,
    gray9: 0x999999,
    grayA: 0xaaaaaa,
    grayB: 0xbbbbbb,
    grayC: 0xcccccc,
    grayD: 0xdddddd,
    grayE: 0xeeeeee,

    // Judgement colours (match the gameplay judgement text).
    great: 0x66ccff,
    ok: 0x88b300,
    meh: 0xffcc22,
    miss: 0xed1121,
} as const;

/** KangaFlow brand gradient's two ends, shared by the menu logo's ring and the menu buttons' accents. */
const KANGA_STROKE_FROM = 0x1db8c3;
const KANGA_STROKE_TO = 0xf570ae;
/** Halfway along the gradient. */
const GRADIENT_MIDPOINT = 0.5;

/**
 * kosu's own brand (KangaFlow's terminal theme): the dark surfaces and the
 * cyan → pink gradient used by the built-in menu logo and buttons. Skins
 * don't override these.
 */
export const KangaColors = {
    strokeFrom: KANGA_STROKE_FROM,
    strokeTo: KANGA_STROKE_TO,
    /** The gradient's midpoint, for a third accent between the two ends. */
    strokeMid: lerpColor(KANGA_STROKE_FROM, KANGA_STROKE_TO, GRADIENT_MIDPOINT),
    background: 0x1e1e2e,
    card: 0x313244,
    border: 0x45475a,
    foreground: 0xcdd6f4,
    /** Secondary text on those surfaces (timestamps, captions, headings): Catppuccin Mocha's subtext0, next to the four above (its base, surface0, surface1 and text). */
    muted: 0xa6adc8,
} as const;

/**
 * Status colours for kosu's own UI (notifications, toasts, context menus):
 * the Catppuccin Mocha hues that sit with KangaColors, instead of lazer's
 * OsuColour ones.
 */
export const KangaStatusColors = {
    success: 0xa6e3a1,
    warning: 0xf9e2af,
    danger: 0xf38ba8,
    info: 0x89b4fa,
    /** A plain message with no status (Mocha mauve). */
    plain: 0xcba6f7,
    /** A cancelled task (Mocha overlay0). */
    neutral: 0x6c7086,
} as const;

/** Sizes shared by kosu's branded surfaces (buttons, dialog, settings, pause menu). */
export const KangaMetrics = {
    /** Height of the accent or gradient strip along a surface's top edge, px. */
    accentEdgeHeight: 4,
    /** Opacity of drifting outline hexagons over a card. */
    driftAlpha: 0.7,
    /** How far a hovered surface's colour mixes toward the accent, 0–1. */
    hoverAccent: 0.3,
} as const;

/*
 * Colours by role. Every colour the app draws lives in this file (the skin
 * code's osu!-format defaults excepted), so the look is tuned in one place;
 * the colours-in-theme lint rule (biome-plugins/) keeps it that way.
 */

/** lazer's OsuColour.ForModType: one accent per mod category (mod icons, results pills). */
export const ModTypeColors: Readonly<Record<ModCategory, number>> = {
    reduction: 0xb2ff66,
    increase: 0xff6666,
    conversion: 0x8c66ff,
    automation: 0x66ccff,
};

/** Shared widgets and overlays. */
export const UiColors = {
    /** A destructive action's accent (delete buttons). */
    danger: 0xc23a5a,
    /** Sheared button body when no colour is given. */
    shearedButton: 0x2b3a2e,
    /** Mod select: column tint behind the customisation panel (lazer's Gray(0.5)), additive header hover wash, extended-text tab, acronym text, and a skin's mod image while the mod is off. */
    modsDimmedColumn: 0x808080,
    modsHeaderHoverWash: 0x323232,
    modIconExtendedTab: 0x1f1f24,
    modIconAcronym: 0x1f1f1f,
    modSkinIconIdle: 0x9a9a9a,
    /** Beatmap listing card cover tint, at rest and hovered (dimmed so the text stays legible). */
    listingCoverIdle: 0x707070,
    listingCoverHovered: 0xa0a0a0,
    /** Now playing: panel fill under the cover art. */
    nowPlayingPanel: 0x26222c,
    /** Canvas key-overlay fallback (when the skin has no key images): key face gradient bottom, face outline, and the well behind the keys. */
    keyOverlayFaceBottom: 0xd9d9e0,
    keyOverlayOutline: 0x28283c,
    keyOverlayWell: 0x141420,
} as const;

/** Song select. */
export const SelectColors = {
    /** Star-rating change arrows in the info wedge: harder (red) and easier (blue). */
    harder: 0xff6666,
    easier: 0x66ccff,
    /** Fills until beatmap art loads (or when there is none): info wedge, set panel, details dialog cover. */
    wedgePlaceholder: 0x2c2c38,
    setPanelPlaceholder: 0x3a3a4a,
    detailsCoverPlaceholder: 0x2a2a36,
    /** Beatmap details dialog card. */
    detailsCard: 0x1e1c24,
    /** Unselected difficulty panel background. */
    difficultyIdle: 0x30303e,
    /** Grade letters: on coloured leaderboard pills, and on silver rank badges. */
    gradeTextOnPill: 0x2a1a00,
    silverGradeText: 0x34343f,
    /** Footer "Import .osz files" action. */
    importAction: 0xd98a00,
    /** Manage collections dialog (lazer's OsuColour.GreySeaFoam*), and the delete button while hovered. */
    collectionsSeafoamDark: 0x2c3532,
    collectionsSeafoamDarker: 0x1e2422,
    collectionDeleteHover: 0xff4455,
} as const;

/** Gameplay, its HUD and the pause/loading screens. */
export const PlayColors = {
    /** Thumbnail backing on the loading screen until the beatmap art loads. */
    loaderThumbPlaceholder: 0x2a2a35,
    /** Fail animation flash. */
    failFlash: 0xff0000,
    /** play-warningarrow: tinted by skin.ini Version 2, and the blue it takes standing in for arrow-pause. */
    stableWarningArrow: 0xff0000,
    pauseWarningArrow: 0x3399ff,
    /** LegacySliderBall's sliderb-nd underlay (near black), and a missed slider tick. */
    sliderBallUnderlay: 0x050505,
    sliderTickMiss: 0xff3333,
    /** Song progress bar fill. */
    songProgressFill: 0xbbf4ff,
    /** Legacy (circular) song progress during the intro (lime). */
    legacySongProgressIntro: 0xc7ff2f,
    /** Health bar fill as HP empties. */
    healthEmpty: 0xff0000,
    /** Key counter: keys and mouse buttons, then lazer's LegacyKeyCounterDisplay active gradient. */
    keyCounterKey: 0xffde59,
    keyCounterMouse: 0xd287ff,
    legacyKeyActiveTop: 0xffde00,
    legacyKeyActiveBottom: 0xf8009e,
    /** In-game leaderboard (OsuColour Lime2 first place, Orange2 the player, Blue4 everyone else) and its empty avatar tile. */
    leaderboardFirst: 0x99eb47,
    leaderboardPlayer: 0xebc247,
    leaderboardOther: 0x2e576b,
    leaderboardAvatarPlaceholder: 0x1a1a1a,
} as const;

/** Results screen. */
export const ResultsColors = {
    /** Score and statistics panel fill, and the score panel's header. */
    panel: 0x1b1b22,
    panelHeader: 0x262630,
    /** Dark text on light badges and pills (grade badges, mod pills). */
    badgeText: 0x16161c,
    /** Accuracy circle: the gauge's track, and its fill gradients for a pass and a fail. */
    accuracyTrack: 0x2f2f2f,
    accuracyPassFrom: 0x7cf6ff,
    accuracyPassTo: 0xbaffa9,
    accuracyFailFrom: 0xff8a8a,
    accuracyFailTo: 0xff5a5a,
    /** osu!stable ranking HP graph: at or above half health, and below. */
    healthHigh: 0x99ff33,
    healthLow: 0xff3333,
} as const;

/** Overlay palettes keyed by hue, like lazer's OverlayColourScheme. */
export type ColorScheme = "red" | "pink" | "orange" | "lime" | "green" | "purple" | "blue" | "plum" | "aquamarine";

const SCHEME_HUE: Record<ColorScheme, number> = {
    red: 0,
    pink: 333,
    orange: 45,
    lime: 90,
    green: 125,
    aquamarine: 160,
    purple: 255,
    blue: 200,
    plum: 320,
};

/** One overlay tone: HSL saturation and lightness, each 0–1, applied to the scheme's hue. */
interface ToneLevels {
    readonly saturation: number;
    readonly lightness: number;
}

/** Saturation and lightness of each overlay tone, like lazer's OverlayColourProvider. */
const OVERLAY_TONES = {
    highlight1: { saturation: 1, lightness: 0.7 },
    content1: { saturation: 0.4, lightness: 1 },
    content2: { saturation: 0.4, lightness: 0.9 },
    light1: { saturation: 0.4, lightness: 0.8 },
    light2: { saturation: 0.4, lightness: 0.75 },
    light3: { saturation: 0.4, lightness: 0.7 },
    light4: { saturation: 0.4, lightness: 0.5 },
    dark1: { saturation: 0.2, lightness: 0.35 },
    dark2: { saturation: 0.2, lightness: 0.3 },
    dark3: { saturation: 0.2, lightness: 0.25 },
    dark4: { saturation: 0.2, lightness: 0.2 },
    dark5: { saturation: 0.2, lightness: 0.15 },
    dark6: { saturation: 0.2, lightness: 0.1 },
    foreground1: { saturation: 0.1, lightness: 0.6 },
    background1: { saturation: 0.1, lightness: 0.4 },
    background2: { saturation: 0.1, lightness: 0.3 },
    background3: { saturation: 0.1, lightness: 0.25 },
    background4: { saturation: 0.1, lightness: 0.2 },
    background5: { saturation: 0.1, lightness: 0.15 },
    background6: { saturation: 0.1, lightness: 0.1 },
} satisfies Record<string, ToneLevels>;

export class ColorProvider {
    readonly hue: number;
    constructor(scheme: ColorScheme) {
        this.hue = SCHEME_HUE[scheme];
    }
    private toneColor({ saturation, lightness }: ToneLevels): number {
        return hslColor(this.hue, saturation, lightness);
    }
    get highlight1() {
        return this.toneColor(OVERLAY_TONES.highlight1);
    }
    get content1() {
        return this.toneColor(OVERLAY_TONES.content1);
    }
    get content2() {
        return this.toneColor(OVERLAY_TONES.content2);
    }
    get light1() {
        return this.toneColor(OVERLAY_TONES.light1);
    }
    get light2() {
        return this.toneColor(OVERLAY_TONES.light2);
    }
    get light3() {
        return this.toneColor(OVERLAY_TONES.light3);
    }
    get light4() {
        return this.toneColor(OVERLAY_TONES.light4);
    }
    get dark1() {
        return this.toneColor(OVERLAY_TONES.dark1);
    }
    get dark2() {
        return this.toneColor(OVERLAY_TONES.dark2);
    }
    get dark3() {
        return this.toneColor(OVERLAY_TONES.dark3);
    }
    get dark4() {
        return this.toneColor(OVERLAY_TONES.dark4);
    }
    get dark5() {
        return this.toneColor(OVERLAY_TONES.dark5);
    }
    get dark6() {
        return this.toneColor(OVERLAY_TONES.dark6);
    }
    get foreground1() {
        return this.toneColor(OVERLAY_TONES.foreground1);
    }
    get background1() {
        return this.toneColor(OVERLAY_TONES.background1);
    }
    get background2() {
        return this.toneColor(OVERLAY_TONES.background2);
    }
    get background3() {
        return this.toneColor(OVERLAY_TONES.background3);
    }
    get background4() {
        return this.toneColor(OVERLAY_TONES.background4);
    }
    get background5() {
        return this.toneColor(OVERLAY_TONES.background5);
    }
    get background6() {
        return this.toneColor(OVERLAY_TONES.background6);
    }
}

export const Fonts = {
    /** UI font (variable weight 100–900). */
    ui: "Exo 2",
    /** Font Awesome 6 Free solid, subset to the Icons table (tools/iconFont.ts). */
    iconSolid: "FA6 Solid",
    /** Bitmap font names installed at boot (see fonts.ts). */
    numeric: "Exo2Numeric",
    venera: "Venera",
} as const;

export const Metrics = {
    toolbarHeight: 40,
    cornerRadius: 5,
    buttonHeight: 40,
    settingsWidth: 400,
    settingsSidebarWidth: 60,
    footerHeight: 50,
} as const;

// biome-ignore-start lint/style/noMagicNumbers: a data table, not tunable values.
/** Star rating → difficulty colour (lazer's spectrum, simplified stops). */
const STAR_STOPS: readonly (readonly [stars: number, colour: number])[] = [
    [0.1, 0xaaaaaa],
    [0.1, 0x4290fb],
    [1.25, 0x4fc0ff],
    [2.0, 0x4fffd5],
    [2.5, 0x7cff4f],
    [3.3, 0xf6f05c],
    [4.2, 0xff8068],
    [4.9, 0xff4e6f],
    [5.8, 0xc645b8],
    [6.7, 0x6563de],
    [7.7, 0x18158e],
    [9.0, 0x000000],
];
// biome-ignore-end lint/style/noMagicNumbers: end of the star spectrum table.

/** Star colour for a missing or non-finite rating. */
const UNKNOWN_STARS_COLOR = 0x999999;

export function starColor(stars: number | null): number {
    if (stars === null || !Number.isFinite(stars)) return UNKNOWN_STARS_COLOR;
    const [lowestStars, lowestColor] = elementAt(STAR_STOPS, 0);
    if (stars < lowestStars) return lowestColor;
    for (let index = 1; index < STAR_STOPS.length; index++) {
        const [fromStars, fromColor] = elementAt(STAR_STOPS, index - 1);
        const [toStars, toColor] = elementAt(STAR_STOPS, index);
        if (stars <= toStars) {
            const progress = toStars === fromStars ? 1 : (stars - fromStars) / (toStars - fromStars);
            return lerpColor(fromColor, toColor, progress);
        }
    }
    const [, highestColor] = elementAt(STAR_STOPS, STAR_STOPS.length - 1);
    return highestColor;
}

/** Star rating from which the star-colour background is dark enough to need light (yellow) text. */
const LIGHT_TEXT_MIN_STARS = 6.5;

/** Text colour that stays readable on a star-colour background. */
export function starTextColor(stars: number | null): number {
    if (stars !== null && stars >= LIGHT_TEXT_MIN_STARS) return Colors.yellow;
    return Colors.black;
}

/** Ranked-status pill colours (osu! web). */
export function statusInfo(approved: number): { label: string; color: number; text: number } {
    switch (approved) {
        case RankStatus.Loved:
            return { label: "LOVED", color: 0xff66ab, text: 0x000000 };
        case RankStatus.Qualified:
            return { label: "QUALIFIED", color: 0x66ccff, text: 0x000000 };
        case RankStatus.Approved:
            return { label: "APPROVED", color: 0xb3ff66, text: 0x000000 };
        case RankStatus.Ranked:
            return { label: "RANKED", color: 0xb3ff66, text: 0x000000 };
        case RankStatus.Pending:
            return { label: "PENDING", color: 0xffd966, text: 0x000000 };
        case RankStatus.Wip:
            return { label: "WIP", color: 0xff9966, text: 0x000000 };
        case RankStatus.Graveyard:
            return { label: "GRAVEYARD", color: 0x000000, text: 0x888888 };
        default:
            return { label: "UNKNOWN", color: 0x444444, text: 0xcccccc };
    }
}

/** Grade colours (lazer): XH/SH silver, X/S gold, then A, B, C, D and failed (F). */
const SILVER_GRADE_COLOR = 0xe0e0e0;
const GOLD_GRADE_COLOR = 0xffcc22;
const GRADE_A_COLOR = 0x88da20;
const GRADE_B_COLOR = 0x66ccff;
const GRADE_C_COLOR = 0xff8e5d;
const GRADE_D_COLOR = 0xff5a5a;
const FAILED_GRADE_COLOR = 0xed1121;

/** Grade colours (lazer). */
export function gradeColor(grade: Grade): number {
    switch (grade) {
        case "XH":
        case "SH":
            return SILVER_GRADE_COLOR;
        case "X":
        case "S":
            return GOLD_GRADE_COLOR;
        case "A":
            return GRADE_A_COLOR;
        case "B":
            return GRADE_B_COLOR;
        case "C":
            return GRADE_C_COLOR;
        case "D":
            return GRADE_D_COLOR;
        default:
            return FAILED_GRADE_COLOR;
    }
}

export function gradeLabel(grade: Grade): string {
    switch (grade) {
        case "XH":
        case "X":
            return "SS";
        case "SH":
            return "S";
        default:
            return grade;
    }
}
