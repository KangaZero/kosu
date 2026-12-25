import { BitmapText, Container, Graphics, Rectangle, Sprite } from "pixi.js";
import { formatAccuracy } from "@/core/format";
import { clamp01 } from "@/core/math";
import { REFERENCE_HEIGHT, REFERENCE_WIDTH } from "@/core/referenceScreen";
import { elementAt } from "@/core/typeHelpers";
import { LegacyFont, LegacySpriteText } from "@/gameplay/hud/SpriteText";
import { extendedModInfo, sanitizeMods, sortedMods } from "@/gameplay/mods";
import type { ScoreResult } from "@/gameplay/ScoreResult";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import { ModIcon } from "@/overlays/mods/ModIcon";
import {
    DEFAULT_DIGIT_WIDTH,
    HIT_COUNT_IMAGES,
    healthGraphPoints,
    type LegacyRankingLayout,
    legacyRankingLayout,
    legacyRankingScale,
    rankingButtonImage,
    rankingGradeElements,
} from "@/screens/results/rankingLayout";
import { easeOutQuint } from "@/screens/results/resultsMath";
import type { SkinTexture } from "@/skin/LegacySkin";
import { modIconElement } from "@/skin/modIcons";
import { opaqueBounds } from "@/skin/opaqueBounds";
import type { SkinChain } from "@/skin/SkinChain";
import { DEFAULT_PLAYER_NAME } from "@/storage/profile";
import { fitText, label } from "@/ui/text";
import { Colors, Fonts, gradeColor, gradeLabel, ResultsColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/** Centre height of the pp under the grade (McOsu: 400 of its 480 units). */
const PP_Y = 640;

/** Timeline (ms from entry): the screen fades in, the buttons slide in, then the grade lands. */
const T_FADE = 300;
const T_BUTTONS = 150;
export const LEGACY_T_GRADE = 500;
/** ms the timeline runs on after the grade lands. */
const POST_GRADE_DURATION = 700;
export const LEGACY_T_END = LEGACY_T_GRADE + POST_GRADE_DURATION;

/** The grade's reveal (ms): it fades in, shrinking from 1 + GRADE_START_SCALE_EXTRA to 1; the pp fades in after it. */
const GRADE_FADE_DURATION = 200;
const GRADE_SCALE_DURATION = 500;
const GRADE_START_SCALE_EXTRA = 0.4;
const PP_FADE_DELAY = 300;
const PP_FADE_DURATION = 300;
/** The buttons' slide in (ms): each starts this long after the previous one and takes BUTTON_SLIDE_IN_DURATION. */
const BUTTON_STAGGER = 80;
const BUTTON_SLIDE_IN_DURATION = 500;
/** px past its own width that a button starts off the right edge. */
const BUTTON_OFFSCREEN_MARGIN = 20;
/**
 * Stable units a hovered ranking button slides left; its hit area reaches
 * this far left too, so the slid-out image stays clickable.
 */
const BUTTON_SLIDE_DISTANCE = 12;
/** A hover slide closer than this (0–1) to its target snaps there. */
const SLIDE_SNAP_EPSILON = 0.01;

/** The total score is zero-padded to this many digits. */
const SCORE_DIGITS = 8;
/** Hit counts per column of the grid (300 / 100 / 50, then geki / katu / miss). */
const COUNTS_PER_COLUMN = 3;
/** Fallback mod icon size (px) when the skin has no image for a mod. */
const MOD_ICON_SIZE = 40;
/** HP graph line colours: at or above half health, and below. */
const HEALTH_HIGH_COLOR = ResultsColors.healthHigh;
const HEALTH_LOW_COLOR = ResultsColors.healthLow;

/** Song info in the header bar: the title's widest size, and the text's left edge (stable units). */
const SONG_TITLE_MAX_WIDTH = 640;
const SONG_INFO_LEFT = 6;
/** Stable units between the song info and ranking-title. */
const TITLE_GAP = 16;
/** A header taller than this (stable units) is the Version 2+ layout's. */
const TALL_HEADER_MIN = 80;
/** Tops of the song-info lines (stable units), in the Version 2+ header and in the Version 1 one. */
const SONG_INFO_TOPS = {
    tallHeader: { title: 8, mapper: 40, player: 62 },
    shortHeader: { title: 4, mapper: 30, player: 48 },
};

/** A sprite sized and placed in stable units (the @2x convention applied). */
function skinSprite(t: SkinTexture, scale = 1): Sprite {
    const s = new Sprite(t.texture);
    s.scale.set(t.scale * scale);
    return s;
}

/** ranking-retry / ranking-replay: a right-origin image at the screen's right edge that slides out on hover. */
class RankingButton extends UIComponent {
    private readonly sprite: Sprite;
    private slide = 0;

    constructor(t: SkinTexture) {
        super();
        this.sprite = skinSprite(t);
        this.addChild(this.sprite);
        this.resize(this.sprite.width, this.sprite.height);
        this.makeInteractive();
        this.cursor = "pointer";
        this.onFrame((dt) => {
            const target = this.hovered ? 1 : 0;
            if (this.slide === target) return;
            this.slide += (target - this.slide) * Math.min(1, dt / 60);
            if (Math.abs(target - this.slide) < SLIDE_SNAP_EPSILON) this.slide = target;
            this.sprite.x = -BUTTON_SLIDE_DISTANCE * this.slide;
        });
    }

    protected override onResize(): void {
        // Clickable where the image is drawn (full-frame images exist), with a
        // little slack on the left so the slid-out image stays clickable.
        const b = opaqueBounds(this.sprite.texture);
        const k = this.sprite.scale.x;
        this.hitArea = new Rectangle(
            b.x * k - BUTTON_SLIDE_DISTANCE,
            b.y * k,
            b.width * k + BUTTON_SLIDE_DISTANCE,
            b.height * k
        );
    }
}

export interface LegacyRankingOptions {
    /** skin.ini Version of the skin that provides the ranking panel. */
    version: number;
    allowRetry: boolean;
    hasReplay: boolean;
    onRetry: () => void;
    onReplay: () => void;
}

/**
 * osu!stable's ranking screen for skins with a ranking-panel: the panel
 * with the score in the skin's score font, judgement images and counts
 * (gekis and katus too), max combo and accuracy, the HP graph, "perfect"
 * for a full combo, the grade, mod icons, ranking-title and the
 * ranking-retry / ranking-replay buttons, at stable's Version 1 or 2+
 * positions in its 1024×768 space (right-anchored items stay at the
 * right edge on widescreen).
 */
export class LegacyRanking extends UIComponent {
    private readonly layout: LegacyRankingLayout;
    private readonly content = new Container();
    private readonly header = new Graphics();
    private readonly title: Sprite | null;
    private readonly info: Container;
    private readonly grade: Container | null;
    /** The play's pp under the grade (McOsu shows it there; stable has no pp on this screen). */
    private readonly pp: Container | null;
    private readonly mods = new Container();
    private readonly buttons: { button: RankingButton; y: number }[] = [];
    private gradeShown = false;
    private wide = REFERENCE_WIDTH;
    /** Fired once when the grade lands (the screen plays the applause). */
    onGradeShown: (() => void) | null = null;

    constructor(
        private readonly chain: SkinChain,
        private readonly result: ScoreResult,
        opts: LegacyRankingOptions
    ) {
        super();
        const r = result;
        const L = legacyRankingLayout(opts.version);
        this.layout = L;
        const first = (name: string): SkinTexture | null => chain.frames(name)[0] ?? null;

        const panelTex = first("ranking-panel");
        if (panelTex) {
            const panel = skinSprite(panelTex);
            panel.position.set(L.panel.x, L.panel.y);
            this.content.addChild(panel);
        }

        // --- score and counts (the skin's score font) -------------------------
        const font = new LegacyFont(chain, "score");
        // Stable draws the numbers at the font's own size times a fixed factor;
        // the layout's sizes are those factors applied to the classic default
        // digit (33 units wide), so other fonts keep their proportions
        // (odometer-style skins line their digits up with slots in the panel).
        const number = (text: string, x: number, y: number, size: number): void => {
            const t = new LegacySpriteText(font);
            t.text = text;
            t.scale.set(size / DEFAULT_DIGIT_WIDTH);
            t.position.set(x, y);
            this.content.addChild(t);
        };
        number(
            String(Math.max(0, Math.round(r.score))).padStart(SCORE_DIGITS, "0"),
            L.score.x,
            L.score.y,
            L.scoreHeight
        );
        const counts = [r.count300, r.count100, r.count50, r.countGeki, r.countKatu, r.countMiss];
        counts.forEach((n, i) => {
            const col = Math.floor(i / COUNTS_PER_COLUMN),
                row = i % COUNTS_PER_COLUMN;
            const texture =
                elementAt(HIT_COUNT_IMAGES, i)
                    .map((name) => first(name))
                    .find((candidate) => !!candidate) ?? null;
            if (texture) {
                const s = skinSprite(texture, L.hitImageScale);
                s.anchor.set(ANCHOR_CENTRE);
                s.position.set(L.hitImage.x + col * L.column, L.hitImage.y + row * L.row);
                this.content.addChild(s);
            }
            number(`${Math.max(0, n)}x`, L.hitCount.x + col * L.column, L.hitCount.y + row * L.row, L.numberHeight);
        });

        // --- max combo and accuracy -------------------------------------------
        for (const [name, at] of [
            ["ranking-maxcombo", L.maxComboLabel],
            ["ranking-accuracy", L.accuracyLabel],
        ] as const) {
            const tex = first(name);
            if (!tex) continue;
            const s = skinSprite(tex);
            s.position.set(at.x, at.y);
            this.content.addChild(s);
        }
        number(`${Math.max(0, r.maxCombo)}x`, L.maxCombo.x, L.maxCombo.y, L.numberHeight);
        number(formatAccuracy(r.accuracy), L.accuracy.x, L.accuracy.y, L.numberHeight);

        // --- HP graph ---------------------------------------------------------------
        const graphTex = first("ranking-graph");
        if (graphTex) {
            const s = skinSprite(graphTex);
            s.position.set(L.graph.x, L.graph.y);
            this.content.addChild(s);
        }
        this.content.addChild(this.healthGraph());

        if (r.perfect) {
            const tex = first("ranking-perfect");
            if (tex) {
                const s = skinSprite(tex);
                s.anchor.set(ANCHOR_CENTRE);
                s.position.set(L.perfect.x, L.perfect.y);
                this.content.addChild(s);
            }
        }

        // --- header: song info on a dark bar, ranking-title on the right (added last) ---
        this.info = this.songInfo();
        const titleTex = first("ranking-title");
        this.title = titleTex ? skinSprite(titleTex) : null;
        if (this.title) this.title.anchor.set(1, 0);

        // --- mods and grade --------------------------------------------------
        this.buildMods();
        this.content.addChild(this.mods);
        this.grade = this.buildGrade(r.passed ? r.grade : "F");
        if (this.grade) {
            this.grade.alpha = 0;
            this.content.addChild(this.grade);
        }
        this.pp = r.pp != null ? this.ppLabel(r.pp) : null;
        if (this.pp) {
            this.pp.alpha = 0;
            this.content.addChild(this.pp);
        }

        // --- buttons ---------------------------------------------------------------
        const retryTex = opts.allowRetry ? rankingButtonImage("retry", first) : null;
        if (retryTex) {
            const b = new RankingButton(retryTex);
            b.onActivate = opts.onRetry;
            this.buttons.push({ button: b, y: L.retryY });
        }
        const replayTex = opts.hasReplay ? rankingButtonImage("replay", first) : null;
        if (replayTex) {
            const b = new RankingButton(replayTex);
            b.onActivate = opts.onReplay;
            this.buttons.push({ button: b, y: retryTex ? L.replayY : L.replayAloneY });
        }
        for (const { button } of this.buttons) this.content.addChild(button);
        // The top bar goes over everything (skins' big grade images often reach up into it).
        this.content.addChild(this.header, this.info);
        if (this.title) this.content.addChild(this.title);
        this.skinnedRetry = !!retryTex;
        this.skinnedReplay = !!replayTex;

        this.addChild(this.content);
        this.eventMode = "passive";
    }

    /** The skin brought ranking-retry (or pause-retry) / ranking-replay; the screen adds its own buttons for the rest. */
    readonly skinnedRetry: boolean;
    readonly skinnedReplay: boolean;

    private songInfo(): Container {
        const r = this.result;
        const c = new Container();
        const title = label("", { size: 22, weight: "600", shadow: true });
        fitText(title, SONG_TITLE_MAX_WIDTH, `${r.artist} - ${r.title} [${r.version}]`);
        const text = strings().results;
        const mapper = label(text.legacy.beatmapBy(r.creator || text.unknownMapper), {
            size: 15,
            weight: "500",
            color: Colors.grayD,
            shadow: true,
        });
        const player = label(text.legacy.playedBy(r.player || DEFAULT_PLAYER_NAME, text.dateTime(r.date)), {
            size: 15,
            weight: "500",
            color: Colors.grayD,
            shadow: true,
        });
        const tops =
            this.layout.headerHeight > TALL_HEADER_MIN ? SONG_INFO_TOPS.tallHeader : SONG_INFO_TOPS.shortHeader;
        title.position.set(SONG_INFO_LEFT, tops.title);
        mapper.position.set(SONG_INFO_LEFT, tops.mapper);
        player.position.set(SONG_INFO_LEFT, tops.player);
        c.addChild(title, mapper, player);
        return c;
    }

    private healthGraph(): Graphics {
        const g = new Graphics();
        const { points, high } = healthGraphPoints(this.result.healthGraph, this.layout.graphBox);
        points.forEach((end, index) => {
            const start = points[index - 1];
            if (!start) return;
            g.moveTo(start.x, start.y)
                .lineTo(end.x, end.y)
                .stroke({ width: 2.5, color: high[index - 1] ? HEALTH_HIGH_COLOR : HEALTH_LOW_COLOR, cap: "round" });
        });
        return g;
    }

    private buildMods(): void {
        const r = this.result;
        const mods = sortedMods(sanitizeMods(r.mods, r.modSettings));
        // First mod rightmost; each next one overlaps it from the left, drawn on top (stable).
        let x = 0;
        for (const m of mods) {
            const name = modIconElement(m);
            const tex = name ? this.chain.texture(name) : null;
            let icon: Container;
            let w: number;
            if (tex) {
                const s = skinSprite(tex);
                w = s.width;
                icon = s;
            } else {
                const own = new ModIcon(m, MOD_ICON_SIZE, extendedModInfo(m, r.modSettings));
                w = own.iconWidth;
                icon = own;
            }
            icon.position.set(x - w, 0);
            this.mods.addChild(icon);
            x -= this.layout.modStep;
        }
    }

    private buildGrade(grade: ScoreResult["grade"]): Container | null {
        const c = new Container();
        const tex =
            rankingGradeElements(grade)
                .map((n) => this.chain.texture(n))
                .find((t) => !!t) ?? null;
        if (tex) {
            const s = skinSprite(tex);
            s.anchor.set(ANCHOR_CENTRE);
            c.addChild(s);
            return c;
        }
        const letter = new BitmapText({ text: gradeLabel(grade), style: { fontFamily: Fonts.venera, fontSize: 160 } });
        letter.anchor.set(ANCHOR_CENTRE);
        letter.tint = gradeColor(grade);
        c.addChild(letter);
        return c;
    }

    /** "123pp", centred, in kosu's font with a shadow so it reads on any skin. */
    private ppLabel(pp: number): Container {
        const c = new Container();
        const t = label(`${Math.round(pp).toLocaleString()}pp`, {
            size: 44,
            weight: "800",
            color: Colors.white,
            shadow: true,
        });
        t.anchor.set(ANCHOR_CENTRE);
        c.addChild(t);
        return c;
    }

    protected override onResize(w: number, h: number): void {
        const L = this.layout;
        const s = legacyRankingScale(w, h);
        this.content.scale.set(s);
        const wide = w / s;
        this.wide = wide;
        // Narrower than 4:3: centre the 768-high space vertically.
        this.content.position.set(0, Math.max(0, (h - REFERENCE_HEIGHT * s) / 2));
        this.header.clear().rect(0, 0, wide, L.headerHeight).fill({ color: Colors.black, alpha: 0.8 });
        if (this.title) {
            this.title.position.set(wide - L.title.right, L.title.y);
            // Long song titles stop short of ranking-title.
            const room = wide - L.title.right - this.title.width - TITLE_GAP;
            this.info.scale.set(Math.min(1, room / Math.max(1, this.info.width)));
        }
        this.mods.position.set(wide - L.mods.right, L.mods.y);
        this.grade?.position.set(wide - L.grade.right, L.grade.y);
        this.pp?.position.set(wide - L.grade.right, PP_Y);
        for (const { button, y } of this.buttons) button.position.set(wide - button.w, y - button.h / 2);
    }

    /** Drive the reveals from the screen's clock (ms). */
    applyTime(t: number): void {
        this.content.alpha = clamp01(t / T_FADE);
        this.buttons.forEach(({ button }, i) => {
            const k = easeOutQuint((t - T_BUTTONS - i * BUTTON_STAGGER) / BUTTON_SLIDE_IN_DURATION);
            button.x = this.wide - button.w + (1 - k) * (button.w + BUTTON_OFFSCREEN_MARGIN);
        });
        if (this.grade) {
            const k = clamp01((t - LEGACY_T_GRADE) / GRADE_FADE_DURATION);
            this.grade.alpha = k;
            this.grade.scale.set(
                1 + GRADE_START_SCALE_EXTRA * (1 - easeOutQuint((t - LEGACY_T_GRADE) / GRADE_SCALE_DURATION))
            );
        }
        if (this.pp) this.pp.alpha = clamp01((t - LEGACY_T_GRADE - PP_FADE_DELAY) / PP_FADE_DURATION);
        if (t >= LEGACY_T_GRADE && !this.gradeShown) {
            this.gradeShown = true;
            this.onGradeShown?.();
        }
    }
}
