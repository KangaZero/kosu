/** Small shared visuals for listing cards and the details panel. */
import { Container, Graphics, type Text } from "pixi.js";
import { formatStars } from "@/core/format";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import type { OnlineDifficulty } from "@/online/providers";
import { rankStatusName } from "@/online/rankStatus";
import { Icons, icon } from "@/ui/icons";
import { drawRulesetIcon } from "@/ui/RulesetIcon";
import { label } from "@/ui/text";
import { Colors, KangaColors, starColor, starTextColor, statusInfo } from "@/ui/theme";

/** Font size of the star glyph inside a star rating pill, px. */
const STAR_ICON_SIZE = 10;

/** Ruleset glyph at the start of a difficulty spectrum: size (px), alpha (0–1), and gap (px) before the first dot. */
const RULESET_ICON_SIZE = 12;
const RULESET_ICON_ALPHA = 0.9;
const RULESET_ICON_GAP = 4;

/** Gap between a statistic's icon and its value, px. */
const STATISTIC_ICON_GAP = 4;

/** Ranked-status pill (lazer's BeatmapSetOnlineStatusPill). */
export class StatusPill extends Container {
    private readonly bg = new Graphics();
    private readonly text: Text;
    private status = NaN;
    pillWidth = 0;

    constructor(
        private readonly pillHeight: number,
        size: number
    ) {
        super();
        this.text = label("", { size, weight: "800", letterSpacing: 0.6 });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.addChild(this.bg, this.text);
    }

    setStatus(approved: number): void {
        if (approved === this.status) return;
        this.status = approved;
        const info = statusInfo(approved);
        this.text.text = strings().listing.statusPill[rankStatusName(approved)];
        this.text.tint = info.text;
        const h = this.pillHeight;
        this.pillWidth = Math.ceil(this.text.width) + h;
        this.bg
            .clear()
            .roundRect(0, 0, this.pillWidth, h, h / 2)
            .fill(info.color);
        this.text.position.set(this.pillWidth / 2, h / 2);
    }
}

/** Star rating pill (lazer's StarRatingDisplay): star glyph + value on the star colour. */
export class StarPill extends Container {
    private readonly bg = new Graphics();
    private readonly star: Text;
    private readonly value: Text;
    pillWidth = 0;

    constructor(private readonly pillHeight: number) {
        super();
        this.star = icon("star", STAR_ICON_SIZE, Colors.white);
        this.value = label("", { size: 12, weight: "700" });
        this.value.anchor.set(0, ANCHOR_CENTRE);
        this.addChild(this.bg, this.star, this.value);
    }

    setStars(stars: number): void {
        const h = this.pillHeight;
        const color = starColor(stars);
        const text = starTextColor(stars);
        this.value.text = formatStars(stars);
        this.star.tint = this.value.tint = text;
        this.star.position.set(h / 2 + 2, h / 2);
        this.value.position.set(h / 2 + 10, h / 2);
        this.pillWidth = Math.ceil(h / 2 + 10 + this.value.width + h / 2 - 2);
        this.bg
            .clear()
            .roundRect(0, 0, this.pillWidth, h, h / 2)
            .fill(color);
    }
}

const DOT_W = 5;
const DOT_H = 11;
const DOT_GAP = 2;
const MAX_DOTS = 14;

/**
 * lazer's DifficultySpectrumDisplay: the ruleset glyph followed by one
 * star-coloured pill per difficulty (a count instead when there are many).
 * Returns the drawn width.
 */
export function drawDifficultySpectrum(
    g: Graphics,
    countText: Text,
    x: number,
    cy: number,
    diffs: readonly OnlineDifficulty[] | null
): number {
    drawRulesetIcon(g, x + RULESET_ICON_SIZE / 2, cy, RULESET_ICON_SIZE, KangaColors.foreground, RULESET_ICON_ALPHA);
    let cx = x + (RULESET_ICON_SIZE + RULESET_ICON_GAP);
    countText.visible = false;
    if (!diffs?.length) return cx - x;
    if (diffs.length > MAX_DOTS) {
        countText.visible = true;
        countText.text = String(diffs.length);
        countText.position.set(cx, cy - countText.height / 2);
        return cx + countText.width - x;
    }
    for (const d of diffs) {
        g.roundRect(cx, cy - DOT_H / 2, DOT_W, DOT_H, DOT_W / 2).fill(starColor(d.stars));
        cx += DOT_W + DOT_GAP;
    }
    return cx - DOT_GAP - x;
}

/** Icon + compact count statistic (favourites, plays). */
export class Statistic extends Container {
    private readonly glyph: Text;
    private readonly value: Text;

    constructor(iconName: "heart" | "play" | "clock" | "music", size = 12) {
        super();
        this.glyph = icon(iconName, size - 2, Colors.white);
        this.glyph.anchor.set(0, ANCHOR_CENTRE);
        this.value = label("", { size, weight: "600", color: KangaColors.foreground });
        this.value.anchor.set(0, ANCHOR_CENTRE);
        this.addChild(this.glyph, this.value);
    }

    set(value: string, glyph?: keyof typeof Icons, tint: number = KangaColors.foreground): void {
        if (glyph) this.glyph.text = Icons[glyph];
        this.glyph.tint = tint;
        this.value.text = value;
        this.value.position.set(this.glyph.width + STATISTIC_ICON_GAP, 0);
    }

    get statWidth(): number {
        return this.glyph.width + STATISTIC_ICON_GAP + this.value.width;
    }
}
