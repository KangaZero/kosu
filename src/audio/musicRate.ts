/** How fast music plays and the pitch it is heard at (lazer's rate mods: DT/HT/NC/DC, Wind Up/Down). */
export interface MusicRate {
    /** Speed: song time per real time. */
    readonly rate: number;
    /**
     * Frequency ratio heard. 1 keeps the pitch (DT/HT), equal to `rate` lets it follow the speed (NC/DC
     * at their default speed), anything else transposes (a custom-speed NC/DC keeps its default pitch).
     */
    readonly pitch: number;
}

/** Normal speed and pitch. */
export const NORMAL_MUSIC_RATE: MusicRate = { rate: 1, pitch: 1 };

/** Rates and pitch ratios this close to each other (or to 1) count as equal. */
export const RATE_EPSILON = 1e-6;
/** A pitch shift in semitones is this × log2 of its frequency ratio. */
const SEMITONES_PER_OCTAVE = 12;

/** The shift (semitones) that takes audio heard at frequency ratio `fromRatio` to `toRatio`. */
export function semitonesBetween(fromRatio: number, toRatio: number): number {
    return SEMITONES_PER_OCTAVE * Math.log2(toRatio / fromRatio);
}

export function sameMusicRate(first: MusicRate, second: MusicRate): boolean {
    return Math.abs(first.rate - second.rate) < RATE_EPSILON && Math.abs(first.pitch - second.pitch) < RATE_EPSILON;
}

/** The pitch follows the speed (NC/DC at their default speed, or normal play): a plain resample plays it. */
export function pitchFollowsRate(musicRate: MusicRate): boolean {
    return Math.abs(musicRate.pitch - musicRate.rate) < RATE_EPSILON;
}

/** The song keeps its own pitch at any speed (DT/HT without "Adjust pitch"). */
export function keepsPitch(musicRate: MusicRate): boolean {
    return Math.abs(musicRate.pitch - 1) < RATE_EPSILON;
}
