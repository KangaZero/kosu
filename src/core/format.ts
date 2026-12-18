/** Display text for numbers shown in more than one place, so every screen agrees. */
import { clamp01 } from "@/core/math";

const PERCENT_PER_UNIT = 100;
const ACCURACY_DECIMALS = 2;
const STEPS_PER_PERCENT = 10 ** ACCURACY_DECIMALS;
/** Absorbs float error: 0.29 × 10 000 is 2899.9999…, which must still floor to 2900. */
const FLOAT_TOLERANCE = 1e-6;

/**
 * lazer's FormatAccuracy: a 0–1 accuracy as a percentage floored (never
 * rounded up) to 0.01%, so 99.996% reads 99.99%, never 100.00%.
 */
export function formatAccuracy(accuracy: number): string {
    const fraction = Number.isFinite(accuracy) ? clamp01(accuracy) : 0;
    const steps = Math.floor(fraction * PERCENT_PER_UNIT * STEPS_PER_PERCENT + FLOAT_TOLERANCE);
    return `${(steps / STEPS_PER_PERCENT).toFixed(ACCURACY_DECIMALS)}%`;
}
