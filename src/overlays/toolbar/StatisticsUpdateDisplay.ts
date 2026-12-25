import type { BitmapText, Text } from "pixi.js";
import type { Game } from "@/app/Game";
import { formatPerformance } from "@/core/format";
import { lerp } from "@/core/math";
import { delay, type Tween, tween } from "@/core/Tweener";
import { strings } from "@/localisation";
import {
    formatPerformanceDelta,
    type PerformanceUpdate,
    performanceUpdateOf,
} from "@/overlays/toolbar/statisticsUpdate";
import { reducedMotion } from "@/ui/motion";
import { counterText, label } from "@/ui/text";
import { KangaColors, KangaStatusColors } from "@/ui/theme";
import { UIComponent } from "@/ui/UIComponent";

/**
 * lazer's TransientUserStatisticsUpdateDisplay timings (ms): the number rolls
 * for 1500, the title fades after 1200, and the display fades out (500, OutQuint)
 * after 5000.
 */
const ROLL_MS = 1500;
const TITLE_FADE_AFTER_MS = 1200;
const HOLD_MS = 5000;
const FADE_MS = 500;

/** The display's scene label (the e2e finds it by this). */
export const STATISTICS_UPDATE_LABEL = "statistics update";
/** The display's width while shown (px); it is 0 wide while hidden, so the toolbar closes the gap. */
const DISPLAY_WIDTH = 132;
/** Inset of the text from the display's left edge (px). */
const TEXT_INSET = 10;
/** Font sizes (px): the small title above, the value and its change below. */
const TITLE_SIZE = 11;
const VALUE_SIZE = 16;
/** Text tops (px): the title, then the value line. */
const TITLE_TOP = 3;
const VALUE_TOP = 17;
/** Gap between the value and its change (px). */
const DELTA_GAP = 6;

/**
 * The toolbar's post-play toast (lazer's TransientUserStatisticsUpdateDisplay):
 * after a play saves a score that changes the player's local pp, it shows
 * "Performance" with the pp rolling from the old value to the new one and the
 * change beside it. Offline kosu has no global rank, so only pp shows. With
 * reduce motion on, the new value shows straight away.
 */
export class StatisticsUpdateDisplay extends UIComponent {
    private readonly title: Text;
    private readonly value: BitmapText;
    private readonly delta: BitmapText;
    /** A score was saved: the next statistics change is a play's result. */
    private awaitingPlay = false;
    /** Bumped by each show, so a superseded toast's delayed steps do nothing. */
    private showCount = 0;
    private roll: Tween | null = null;

    constructor(game: Game, height: number) {
        super();
        this.title = label(strings().profile.statisticsUpdate.title, {
            size: TITLE_SIZE,
            weight: "600",
            color: KangaColors.muted,
        });
        this.value = counterText("", { size: VALUE_SIZE, color: KangaColors.foreground });
        this.delta = counterText("", { size: VALUE_SIZE });
        this.title.position.set(TEXT_INSET, TITLE_TOP);
        this.value.position.set(TEXT_INSET, VALUE_TOP);
        this.delta.y = VALUE_TOP;
        this.addChild(this.title, this.value, this.delta);
        this.label = STATISTICS_UPDATE_LABEL;
        this.eventMode = "none";
        this.visible = false;
        this.resize(0, height);
        this.disposer.add(game.scores.changed.add(() => (this.awaitingPlay = true)));
        this.disposer.add(
            game.statistics.current.changed.add((after, before) => {
                if (!this.awaitingPlay) return;
                this.awaitingPlay = false;
                const update = performanceUpdateOf(after, before);
                if (update) this.show(update);
            })
        );
    }

    /** Show one pp change (a newer one replaces any toast still showing). */
    show(update: PerformanceUpdate): void {
        const shown = ++this.showCount;
        this.roll?.cancel();
        this.visible = true;
        this.resize(DISPLAY_WIDTH, this.h);
        tween(this, { alpha: 1 }, { duration: FADE_MS, ease: "OutQuint" });
        this.title.alpha = 1;
        this.delta.text = formatPerformanceDelta(update);
        this.delta.tint = update.after > update.before ? KangaStatusColors.success : KangaStatusColors.danger;
        this.setValue(reducedMotion.value ? update.after : update.before);
        if (!reducedMotion.value) {
            const progress = { amount: 0 };
            this.roll = tween(
                progress,
                { amount: 1 },
                {
                    duration: ROLL_MS,
                    ease: "OutQuint",
                    owner: this,
                    onUpdate: () => this.setValue(Math.round(lerp(update.before, update.after, progress.amount))),
                }
            );
        }
        delay(
            TITLE_FADE_AFTER_MS,
            () => {
                if (shown === this.showCount) tween(this.title, { alpha: 0 }, { duration: FADE_MS, ease: "OutQuint" });
            },
            this
        );
        delay(HOLD_MS, () => shown === this.showCount && this.fadeAway(shown), this);
    }

    private setValue(performance: number): void {
        this.value.text = formatPerformance(performance);
        this.delta.x = this.value.x + this.value.width + DELTA_GAP;
    }

    private fadeAway(shown: number): void {
        tween(
            this,
            { alpha: 0 },
            {
                duration: FADE_MS,
                ease: "OutQuint",
                onComplete: () => {
                    if (shown !== this.showCount) return;
                    this.visible = false;
                    this.resize(0, this.h);
                },
            }
        );
    }
}
