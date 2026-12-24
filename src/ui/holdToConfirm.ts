import { Easing } from "@/core/easing";

/**
 * How long a dangerous action must be held, ms: osu!lazer's
 * `HoldToConfirmContainer.DANGEROUS_HOLD_ACTIVATION_DELAY`.
 */
export const DANGEROUS_HOLD_ACTIVATION_DELAY_MS = 500;
/**
 * After an early release the fill stays put this long, then drains over
 * DRAIN_DURATION_MS: lazer's `AbortConfirm` (`.Delay(200)`, then `fadeout_delay`
 * 200 ms with Easing.InSine).
 */
const DRAIN_PAUSE_MS = 200;
const DRAIN_DURATION_MS = 200;

/** Where a hold is: filling while held, draining after an early release, or idle. */
type HoldPhase =
    | { readonly kind: "idle" }
    | { readonly kind: "filling"; readonly from: number; readonly duration: number; elapsed: number }
    | { readonly kind: "draining"; readonly from: number; elapsed: number }
    | { readonly kind: "confirmed" };

/**
 * The progress of a hold-to-confirm button, stepped by frame time so it is
 * deterministic and testable (after lazer's `HoldToConfirmContainer`).
 *
 * Holding fills 0 → 1 with Easing.Out over the activation delay; a hold that
 * resumes part-way takes only the remaining share of it. Letting go early
 * keeps the fill for a moment, then drains it. Reaching 1 confirms once.
 */
export class HoldToConfirm {
    private phase: HoldPhase = { kind: "idle" };
    private value = 0;

    /** `onConfirm` runs once, when the fill reaches 1. */
    constructor(private readonly onConfirm: () => void) {}

    /** Fill fraction, 0–1. */
    get progress(): number {
        return this.value;
    }

    get holding(): boolean {
        return this.phase.kind === "filling";
    }

    get confirmed(): boolean {
        return this.phase.kind === "confirmed";
    }

    /** Start (or resume) holding. */
    begin(): void {
        if (this.phase.kind === "filling" || this.phase.kind === "confirmed") return;
        const from = this.value;
        this.phase = { kind: "filling", from, duration: DANGEROUS_HOLD_ACTIVATION_DELAY_MS * (1 - from), elapsed: 0 };
    }

    /** Let go before the fill is full. */
    abort(): void {
        if (this.phase.kind !== "filling") return;
        this.phase = { kind: "draining", from: this.value, elapsed: 0 };
    }

    /** Advance by `elapsedMs` of frame time; returns the new progress. */
    update(elapsedMs: number): number {
        const phase = this.phase;
        if (phase.kind === "filling") {
            phase.elapsed += elapsedMs;
            const fraction = phase.duration > 0 ? Math.min(1, phase.elapsed / phase.duration) : 1;
            this.value = phase.from + (1 - phase.from) * Easing.Out(fraction);
            if (fraction >= 1) {
                this.value = 1;
                this.phase = { kind: "confirmed" };
                this.onConfirm();
            }
        } else if (phase.kind === "draining") {
            phase.elapsed += elapsedMs;
            const drained = Math.min(1, Math.max(0, phase.elapsed - DRAIN_PAUSE_MS) / DRAIN_DURATION_MS);
            this.value = phase.from * (1 - Easing.InSine(drained));
            if (drained >= 1) {
                // cos(π/2) is not exactly 0 in floating point.
                this.value = 0;
                this.phase = { kind: "idle" };
            }
        }
        return this.value;
    }
}
