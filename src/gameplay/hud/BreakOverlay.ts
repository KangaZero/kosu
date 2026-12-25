import { BitmapText, Container, Graphics, type Text } from "pixi.js";
import type { BreakPeriod } from "@/beatmap/types";
import { Easing } from "@/core/easing";
import { formatAccuracy } from "@/core/format";
import { snapToStep } from "@/core/math";
import { MILLISECONDS_PER_SECOND } from "@/core/units";
import { MIN_BREAK } from "@/gameplay/legacyPlayEvents";
import { ANCHOR_CENTRE } from "@/graphics/anchor";
import { strings } from "@/localisation";
import type { Grade } from "@/storage/ScoreStore";
import { label } from "@/ui/text";
import { Fonts, gradeColor, gradeLabel, KangaColors } from "@/ui/theme";

const FADE = 300;
/** Horizontal distance of the accuracy (left) and rank (right) columns from the centre. */
const STAT_COLUMN_OFFSET = 90;
/** Top of the stat captions and of their values, below the bar. */
const CAPTION_Y = 56;
const VALUE_Y = 74;
/** Below this alpha (0–1) the overlay is hidden. */
const MIN_VISIBLE_ALPHA = 0.001;
/** Half the bar's width at the break's start, as a fraction of the screen width. */
const BAR_HALF_WIDTH_FRACTION = 0.35;
/** The bar's height; its ends are fully rounded. */
const BAR_HEIGHT = 6;
const BAR_CORNER_RADIUS = BAR_HEIGHT / 2;
/** The bar's opacity (0–1). */
const BAR_ALPHA = 0.85;
/** The bar's half-width snaps to this many steps per pixel, so it redraws only on a visible change. */
const BAR_STEPS_PER_PIXEL = 4;
/** The countdown's centre, above the bar. */
const COUNTER_Y = -42;

/**
 * lazer's break overlay: a countdown in the middle, a bar that shrinks
 * toward the centre as the break runs out, and the accuracy / grade so far.
 */
export class BreakOverlay extends Container {
    private readonly bar = new Graphics();
    private readonly counter: BitmapText;
    private readonly accText: Text;
    private readonly gradeText: Text;
    private readonly accCaption: Text;
    private readonly gradeCaption: Text;
    private w = 800;
    private drawnBarHalfWidth = Number.NaN;
    private shownSecond = -1;
    private shownGrade = "";
    /** "Break overlay" setting; break detection keeps working without it. */
    enabled = true;

    constructor(private readonly breaks: readonly BreakPeriod[]) {
        super();
        this.eventMode = "none";
        this.counter = new BitmapText({ text: "", style: { fontFamily: Fonts.venera, fontSize: 48 } });
        this.counter.anchor.set(ANCHOR_CENTRE);
        const captions = strings().player.breakInfo;
        this.accCaption = label(captions.accuracy, { size: 14, weight: "600", color: KangaColors.muted });
        this.gradeCaption = label(captions.rank, { size: 14, weight: "600", color: KangaColors.muted });
        this.accText = label("", { size: 22, weight: "700", color: KangaColors.foreground });
        this.gradeText = label("", { size: 22, weight: "800" });
        for (const t of [this.accCaption, this.gradeCaption, this.accText, this.gradeText])
            t.anchor.set(ANCHOR_CENTRE, 0);
        this.addChild(this.bar, this.counter, this.accCaption, this.gradeCaption, this.accText, this.gradeText);
        this.visible = false;
    }

    /** Break containing `time` (long enough to show), or null. */
    breakAt(time: number): BreakPeriod | null {
        for (const b of this.breaks) {
            if (b.endTime - b.startTime < MIN_BREAK) continue;
            if (time >= b.startTime && time <= b.endTime) return b;
        }
        return null;
    }

    layout(width: number): void {
        this.w = width;
        this.accCaption.position.set(-STAT_COLUMN_OFFSET, CAPTION_Y);
        this.gradeCaption.position.set(STAT_COLUMN_OFFSET, CAPTION_Y);
        this.accText.position.set(-STAT_COLUMN_OFFSET, VALUE_Y);
        this.gradeText.position.set(STAT_COLUMN_OFFSET, VALUE_Y);
    }

    update(time: number, accuracy: number, grade: Grade): void {
        const b = this.enabled ? this.breakAt(time) : null;
        if (!b) {
            this.visible = false;
            return;
        }
        const fadeIn = Math.min(1, (time - b.startTime) / FADE);
        const fadeOut = Math.min(1, (b.endTime - time) / FADE);
        this.alpha = Math.max(0, Math.min(fadeIn, fadeOut));
        this.visible = this.alpha > MIN_VISIBLE_ALPHA;
        const remaining = b.endTime - time;
        const frac = Math.max(0, remaining / (b.endTime - b.startTime));
        // Rebuilding the geometry allocates (triangulation, buffer upload): only when the width visibly changes.
        const half = snapToStep(this.w * BAR_HALF_WIDTH_FRACTION * Easing.OutQuad(frac), BAR_STEPS_PER_PIXEL);
        if (half !== this.drawnBarHalfWidth) {
            this.drawnBarHalfWidth = half;
            this.bar
                .clear()
                .roundRect(-half, -BAR_HEIGHT / 2, half * 2, BAR_HEIGHT, BAR_CORNER_RADIUS)
                .fill({ color: KangaColors.foreground, alpha: BAR_ALPHA });
        }
        const second = Math.ceil(remaining / MILLISECONDS_PER_SECOND);
        if (second !== this.shownSecond) {
            this.shownSecond = second;
            this.counter.text = String(Math.max(0, second));
        }
        this.counter.y = COUNTER_Y;
        this.accText.text = formatAccuracy(accuracy);
        if (grade !== this.shownGrade) {
            this.shownGrade = grade;
            this.gradeText.text = gradeLabel(grade);
            this.gradeText.tint = gradeColor(grade);
        }
    }
}
