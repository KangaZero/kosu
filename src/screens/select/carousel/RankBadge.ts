import { Container, Graphics, Sprite, type Text } from "pixi.js";
import { lerpColor, scaleColor } from "@/core/color";
import { isSilverGrade, isSsGrade } from "@/gameplay/scoring/grades";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { rankingGradeElements } from "@/screens/results/rankingLayout";
import type { LegacySkin, SkinTexture } from "@/skin/LegacySkin";
import type { Grade } from "@/storage/ScoreStore";
import { label } from "@/ui/text";
import { Colors, gradeColor, gradeLabel, SelectColors } from "@/ui/theme";

export const RANK_BADGE_W = 38;
export const RANK_BADGE_H = 17;
/** An imported skin's grade image is fitted this much taller than the badge, px. */
const SKIN_IMAGE_EXTRA_HEIGHT = 6;
/** Outline colour: the grade colour mixed this far toward white, 0–1. */
const OUTLINE_LIGHTEN = 0.45;
/** Glow pill: how far it extends past the badge on every side (px), and its alpha, 0–1. */
const GLOW_SPREAD = 2;
const GLOW_ALPHA = 0.22;
/** Glossy upper part: inset from the badge's edges (px), height as a fraction of the badge's, and its white alpha on silver and other badges, 0–1. */
const GLOSS_INSET = 1;
const GLOSS_HEIGHT_FRACTION = 0.48;
const SILVER_GLOSS_ALPHA = 0.4;
const GLOSS_ALPHA = 0.22;
/** Silver badges' brushed-metal glints: left edges as fractions of the badge width. */
const FIRST_GLINT_LEFT = 0.62;
const SECOND_GLINT_LEFT = 0.74;
/** Glint width (px), and how far each leans left over the badge height, as a fraction of that height. */
const GLINT_WIDTH = 3;
const GLINT_SLANT = 0.45;
/** Grade letter colour on silver badges; on others, the grade colour scaled to this brightness (0–1). */
const SILVER_TEXT_COLOR = SelectColors.silverGradeText;
const TEXT_SHADE = 0.3;
/** Grade letter offset right and down from the badge centre, px. */
const TEXT_NUDGE = 0.5;

/** An imported skin's small grade image (ranking-A-small…), or null. */
export function smallGradeTexture(skin: LegacySkin | null | undefined, grade: Grade): SkinTexture | null {
    if (!skin) return null;
    for (const name of rankingGradeElements(grade, true)) {
        const t = skin.frames(name)[0];
        if (t) return t;
    }
    return null;
}

/**
 * kosu's take on lazer's TopLocalRank: the best local grade as a small
 * pill in the grade's colour, with a glossy top edge and a soft glow. Silver grades (Hidden / Flashlight)
 * get a brushed-metal sheen; SS ranks a little sparkle. An imported skin's
 * ranking-*-small image replaces it (osu!stable's song select).
 */
export class RankBadge extends Container {
    private readonly g = new Graphics();
    private readonly text: Text;
    private readonly image = new Sprite();
    private grade: Grade | null = null;
    private skin: LegacySkin | null = null;

    constructor() {
        super();
        this.text = label("", { size: 12, weight: "800", italic: true, color: Colors.white });
        this.text.anchor.set(ANCHOR_CENTRE);
        this.image.anchor.set(ANCHOR_CENTRE);
        this.image.visible = false;
        this.addChild(this.g, this.text, this.image);
        this.eventMode = "none";
        this.visible = false;
    }

    /** `skin`: the selected imported skin, whose small grade image is used when it has one. */
    setGrade(grade: Grade | null, skin: LegacySkin | null = null): void {
        if (grade === this.grade && skin === this.skin) return;
        this.grade = grade;
        this.skin = skin;
        this.visible = !!grade;
        if (!grade) return;
        const tex = smallGradeTexture(skin, grade);
        this.image.visible = !!tex;
        this.g.visible = this.text.visible = !tex;
        if (tex) {
            // Fitted to the badge's slot, a little taller (the images are 34×40).
            const k = Math.min(
                (RANK_BADGE_H + SKIN_IMAGE_EXTRA_HEIGHT) / tex.texture.height,
                RANK_BADGE_W / tex.texture.width
            );
            this.image.texture = tex.texture;
            this.image.scale.set(k);
            this.image.position.set(RANK_BADGE_W / 2, RANK_BADGE_H / 2);
        } else {
            this.draw(grade);
        }
    }

    private draw(grade: Grade): void {
        const w = RANK_BADGE_W,
            h = RANK_BADGE_H;
        const silver = isSilverGrade(grade);
        const ss = isSsGrade(grade);
        const color = gradeColor(grade);
        const light = lerpColor(color, Colors.white, OUTLINE_LIGHTEN);
        const g = this.g.clear();
        /** A fully rounded pill from (left, top) to (right, bottom). */
        const pill = (left: number, top: number, right: number, bottom: number): Graphics =>
            g.roundRect(left, top, right - left, bottom - top, (bottom - top) / 2);
        pill(-GLOW_SPREAD, -GLOW_SPREAD, w + GLOW_SPREAD, h + GLOW_SPREAD).fill({ color, alpha: GLOW_ALPHA });
        pill(0, 0, w, h).fill(color);
        // Glossy upper half.
        pill(GLOSS_INSET, GLOSS_INSET, w - GLOSS_INSET, h * GLOSS_HEIGHT_FRACTION).fill({
            color: Colors.white,
            alpha: silver ? SILVER_GLOSS_ALPHA : GLOSS_ALPHA,
        });
        if (silver) {
            // Brushed metal: two thin diagonal glints.
            for (const x of [w * FIRST_GLINT_LEFT, w * SECOND_GLINT_LEFT])
                g.poly([x, 0, x + GLINT_WIDTH, 0, x + GLINT_WIDTH - h * GLINT_SLANT, h, x - h * GLINT_SLANT, h]).fill({
                    color: Colors.white,
                    alpha: 0.35,
                });
        }
        pill(0, 0, w, h).stroke({ width: 1, color: light, alpha: 0.9 });
        if (ss) {
            // Four-point sparkle on the top-right corner.
            const cx = w - 1,
                cy = 0,
                r = 5,
                t = 1.3;
            g.poly([
                cx,
                cy - r,
                cx + t,
                cy - t,
                cx + r,
                cy,
                cx + t,
                cy + t,
                cx,
                cy + r,
                cx - t,
                cy + t,
                cx - r,
                cy,
                cx - t,
                cy - t,
            ]).fill(Colors.white);
        }
        this.text.text = gradeLabel(grade);
        this.text.tint = silver ? SILVER_TEXT_COLOR : scaleColor(color, TEXT_SHADE);
        this.text.position.set(w / 2 + TEXT_NUDGE, h / 2 + TEXT_NUDGE);
    }
}
