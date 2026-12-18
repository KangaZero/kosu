import type { HitWindows } from "@/beatmap/difficultyFormulas";
import { resultForError } from "@/gameplay/scoring/ScoreProcessor";
import { Colors } from "@/ui/theme";

/** The colour of the judgement a hit `error` ms off earns; meh past every window, where the meters clamp. */
export function hitErrorColour(error: number, windows: HitWindows): number {
    return Colors[resultForError(error, windows) ?? "meh"];
}
