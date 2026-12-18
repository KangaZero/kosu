import type { AutoPress } from "@/gameplay/input/AutoPlayer";
import type { GameplayButton } from "@/gameplay/input/GameplayInput";

/** The least time Autoplay holds a key, so a circle's press shows on the key overlay. */
const MIN_HOLD_MS = 60;

type AutoplayKey = Extract<GameplayButton, "K1" | "K2">;

/**
 * Autoplay's keys for the key overlay and the cursor: presses alternate
 * K1 and K2 like a streaming player, and each holds until its object
 * ends. Presses go to the rules in time order as the clock passes them.
 */
export class AutoplayKeys {
    readonly down: Record<GameplayButton, boolean> = { K1: false, K2: false, M1: false, M2: false };
    readonly counts: Record<GameplayButton, number> = { K1: 0, K2: 0, M1: 0, M2: 0 };
    private nextPress = 0;
    private key: AutoplayKey = "K1";
    private releaseAt = 0;

    constructor(private readonly presses: readonly AutoPress[]) {}

    /** Press everything due by song time `time`, then let go once the last press's object is over. */
    advance(time: number, press: (autoPress: AutoPress) => void): void {
        let autoPress = this.presses[this.nextPress];
        while (autoPress && autoPress.time <= time) {
            this.nextPress++;
            press(autoPress);
            this.key = this.key === "K1" ? "K2" : "K1";
            this.down.K1 = this.down.K2 = false;
            this.down[this.key] = true;
            this.counts[this.key]++;
            this.releaseAt = Math.max(autoPress.endTime, autoPress.time + MIN_HOLD_MS);
            autoPress = this.presses[this.nextPress];
        }
        if (time > this.releaseAt) this.down.K1 = this.down.K2 = false;
    }
}
