import type { HitsoundName, LoopHandle, SampleBank, SampleName, ScheduledSample } from "@/audio/SampleBank";
import { sampleSetName } from "@/audio/SampleBank";
import { PLAYFIELD_WIDTH } from "@/beatmap/processing";
import type { PlayableBeatmap, PlayableHitObject, PlayableSlider, SampleSet, SliderEvent } from "@/beatmap/types";
import { HitSoundFlag } from "@/beatmap/types";
import { PERCENT_PER_UNIT } from "@/core/units";
import type { CancellableSound, TimedSounds } from "@/gameplay/TimedSounds";
import type { LegacySkin } from "@/skin/LegacySkin";

/** Stereo spread by horizontal position (lazer's balance adjust). */
const PAN_AMOUNT = 0.8;
/** The playfield's horizontal centre as a fraction of its width: sounds there play centred. */
const HORIZONTAL_CENTRE = 0.5;
/**
 * spinnerspin frequencies in Hz: the start, the rise per unit of spin
 * progress, the cap, and the sample's nominal rate.
 */
const SPIN_BASE_FREQUENCY = 20_000;
const SPIN_FREQUENCY_PER_PROGRESS = 40_000;
const SPIN_MAX_FREQUENCY = 100_000;
const SPIN_SAMPLE_FREQUENCY = 44_100;
/** Loop volumes relative to the hit object's volume: slider slide/whistle, spinner spin. */
const SLIDER_SLIDE_VOLUME = 0.6;
const SPINNER_SPIN_VOLUME = 0.5;
/** Volume of the combo break sound (0–1). */
const COMBO_BREAK_VOLUME = 0.8;

/** The sound for a spin past the bonus limit (lazer's SpinnerBonusMaxSampleInfo). */
const SPINNER_BONUS_MAX = "spinnerbonus-max";
/** Every sample name a skin may provide for hit objects: kosu's own, plus the max-bonus spin. */
type SkinSampleName = HitsoundName | typeof SPINNER_BONUS_MAX;
/** Sounds skins also ship without a sample set prefix ("spinnerbonus.wav"). */
const UNBANKED_SAMPLES: ReadonlySet<SkinSampleName> = new Set(["spinnerspin", "spinnerbonus", SPINNER_BONUS_MAX]);

/**
 * osu!stable's spinnerspin frequency (AudioEngine, as lazer's
 * DrawableSpinner ports it): 20 kHz plus 40 kHz per spin progress (past 1
 * for bonus spins), at most 100 kHz, over the sample's nominal 44.1 kHz,
 * so the pitch starts low and climbs as the spinner fills up. Without
 * SpinnerFrequencyModulate it plays at its own pitch.
 */
export function spinnerSpinRate(progress: number, modulate: boolean): number {
    if (!modulate) return 1;
    return (
        Math.min(SPIN_MAX_FREQUENCY, SPIN_BASE_FREQUENCY + Math.max(0, progress) * SPIN_FREQUENCY_PER_PROGRESS) /
        SPIN_SAMPLE_FREQUENCY
    );
}

/**
 * When a slider's nested sound belongs: its tick or repeat time, and the
 * slider's true end for the tail (whose judgement comes earlier: stable's
 * legacy last tick and lazer's tail leniency are both 36 ms before it).
 */
export function nestedSoundTime(h: PlayableSlider, ev: SliderEvent): number {
    return ev.kind === "tail" ? h.endTime : ev.time;
}

function group(sounds: (ScheduledSample | null)[]): CancellableSound {
    return {
        cancel: () => {
            for (const s of sounds) s?.cancel();
        },
    };
}

/**
 * Turns judgements into hitsounds with osu!'s sample rules: the normal
 * sample always plays from the normal set, whistle/finish/clap from the
 * addition set; set 0 inherits from the timing point (whose own 0 is the
 * map default), volume 0 inherits the timing point volume. Rate mods do
 * not pitch-shift hitsounds (osu! doesn't either).
 */
export class HitsoundPlayer {
    private readonly slides = new Map<number, LoopHandle[]>();
    private spin: LoopHandle | null = null;
    private spinIndex = -1;
    /**
     * Use the beatmap's own hitsound files (lazer's "Beatmap hitsounds").
     * Sample sets (normal/soft/drum) always follow the map, as in osu!.
     */
    useBeatmapSamples = true;
    /** skin.ini SpinnerFrequencyModulate (on unless the skin turns it off). */
    spinnerFrequencyModulate = true;
    /** Look-ahead scheduled sounds, called off with everything else in stopAll. */
    scheduled: TimedSounds | null = null;

    constructor(
        private readonly samples: SampleBank,
        private readonly beatmap: PlayableBeatmap,
        private readonly custom: LegacySkin | null,
        /** The selected skin's hitsounds, used wherever the map doesn't override (index-less, like osu!). */
        private readonly userSkin: LegacySkin | null
    ) {}

    /** osu!'s sample index: the object's own, else its timing point's (0 = the game's samples). */
    private indexAt(time: number, own: number): number {
        return own || this.beatmap.controlPoints.at(time).sampleIndex;
    }

    /** The beatmap's own sample for a custom index (null = silenced), or undefined when it has none. */
    private beatmapSample(set: number, name: SkinSampleName, index: number): AudioBuffer | null | undefined {
        if (!this.custom || !this.useBeatmapSamples || index === 0) return undefined;
        return this.custom.sample(`${sampleSetName(set)}-${name}`, index);
    }

    /**
     * The map's or skin's sample (null = silenced), or undefined to use
     * ours. Each layer tries every name in turn before the next layer, as
     * lazer's skin chain tries a sample's LookupNames per skin.
     */
    private override(set: number, names: readonly SkinSampleName[], index: number): AudioBuffer | null | undefined {
        for (const name of names) {
            const fromBeatmap = this.beatmapSample(set, name, index);
            if (fromBeatmap !== undefined) return fromBeatmap;
        }
        for (const name of names) {
            const skin = this.userSkin?.sample(`${sampleSetName(set)}-${name}`);
            if (skin !== undefined) return skin;
            // Skins name the spinner sounds without a sample set ("spinnerspin.wav").
            const plain = UNBANKED_SAMPLES.has(name) ? this.userSkin?.sample(name) : undefined;
            if (plain !== undefined) return plain;
        }
        return undefined;
    }

    /** `when`: audio-context time to start at (0: now). */
    private playOne(
        set: number,
        name: HitsoundName,
        index: number,
        volume: number,
        pan: number,
        when = 0
    ): ScheduledSample | null {
        return this.playResolved(this.override(set, [name], index), set, name, volume, pan, when);
    }

    /** A sample `override` resolved (undefined: our own `name`, null: silence), started at `when`. */
    private playResolved(
        own: AudioBuffer | null | undefined,
        set: number,
        name: HitsoundName,
        volume: number,
        pan: number,
        when: number
    ): ScheduledSample | null {
        if (own === undefined)
            return this.samples.play(`${sampleSetName(set)}-${name}` as SampleName, volume, { pan, when });
        return own ? this.samples.playBuffer(own, volume, { pan, when }) : null;
    }

    /** The beatmap's own sample, or nothing: no skin or built-in sample stands in. */
    private playBeatmapOnly(
        set: number,
        name: HitsoundName,
        index: number,
        volume: number,
        pan: number,
        when: number
    ): ScheduledSample | null {
        const fromBeatmap = this.beatmapSample(set, name, index);
        return fromBeatmap ? this.samples.playBuffer(fromBeatmap, volume, { pan, when }) : null;
    }

    private loop(set: number, name: HitsoundName, index: number, volume: number): LoopHandle {
        const o = this.override(set, [name], index);
        if (o === undefined) return this.samples.startLoop(`${sampleSetName(set)}-${name}` as SampleName, volume);
        return this.samples.startLoopBuffer(o, volume);
    }

    /**
     * lazer's layered hitnormal (ConvertHitObjectParser): an object with
     * additions but no Normal flag still gets a hitnormal, flagged as
     * layered. A skin with LayeredHitSounds: 0 silences exactly those
     * (LegacySkinTransformer.GetSample), unless the beatmap brings its own.
     */
    private silencesLayeredHitNormal(bits: number): boolean {
        const layered = bits !== 0 && (bits & HitSoundFlag.Normal) === 0;
        return layered && this.userSkin?.config.layeredHitSounds === false;
    }

    /**
     * osu! hit sound layering: hitnormal always plays (normal set), then
     * whistle/finish/clap from the addition set. A hit object that names
     * its own sample file plays just that file instead.
     */
    private playHit(
        bits: number,
        normal: number,
        addition: number,
        index: number,
        volume: number,
        pan: number,
        filename: string,
        when: number
    ): CancellableSound {
        if (filename && this.custom && this.useBeatmapSamples) {
            const f = this.custom.file(filename);
            if (f !== undefined) return group([f ? this.samples.playBuffer(f, volume, { pan, when }) : null]);
        }
        const out = [
            this.silencesLayeredHitNormal(bits)
                ? this.playBeatmapOnly(normal, "hitnormal", index, volume, pan, when)
                : this.playOne(normal, "hitnormal", index, volume, pan, when),
        ];
        if (bits & HitSoundFlag.Whistle) out.push(this.playOne(addition, "hitwhistle", index, volume, pan, when));
        if (bits & HitSoundFlag.Finish) out.push(this.playOne(addition, "hitfinish", index, volume, pan, when));
        if (bits & HitSoundFlag.Clap) out.push(this.playOne(addition, "hitclap", index, volume, pan, when));
        return group(out);
    }

    private pan(x: number): number {
        return (x / PLAYFIELD_WIDTH - HORIZONTAL_CENTRE) * PAN_AMOUNT;
    }

    private sets(
        time: number,
        normal: SampleSet,
        addition: SampleSet
    ): { normal: number; addition: number; volume: number } {
        const cp = this.beatmap.controlPoints.at(time);
        const n = normal || cp.sampleSet || 1;
        const a = addition || n;
        return { normal: n, addition: a, volume: cp.volume / PERCENT_PER_UNIT };
    }

    private volumeFor(h: PlayableHitObject, cpVolume: number): number {
        return h.hitSample.volume > 0 ? h.hitSample.volume / PERCENT_PER_UNIT : cpVolume;
    }

    /** Circle hit or spinner completion. */
    hit(h: PlayableHitObject, when = 0): CancellableSound {
        const time = h.kind === "spinner" ? h.endTime : h.time;
        const s = this.sets(time, h.hitSample.normalSet, h.hitSample.additionSet);
        return this.playHit(
            h.hitSound,
            s.normal,
            s.addition,
            this.indexAt(time, h.hitSample.index),
            this.volumeFor(h, s.volume),
            this.pan(h.x),
            h.hitSample.filename,
            when
        );
    }

    /** Slider head (edge 0), repeats and tail; `when` as in nested. */
    sliderEdge(h: PlayableSlider, edge: number, x: number, when = 0): CancellableSound {
        const time = h.time + edge * h.spanDuration;
        const sets = h.edgeSets[edge] ?? { normalSet: 0 as SampleSet, additionSet: 0 as SampleSet };
        const s = this.sets(time, sets.normalSet || h.hitSample.normalSet, sets.additionSet || h.hitSample.additionSet);
        const bits = h.edgeSounds[edge] ?? h.hitSound;
        return this.playHit(
            bits,
            s.normal,
            s.addition,
            this.indexAt(time, h.hitSample.index),
            this.volumeFor(h, s.volume),
            this.pan(x),
            "",
            when
        );
    }

    tick(h: PlayableSlider, time: number, x: number, when: number): CancellableSound {
        const s = this.sets(time, h.hitSample.normalSet, h.hitSample.additionSet);
        return group([
            this.playOne(
                s.normal,
                "slidertick",
                this.indexAt(time, h.hitSample.index),
                this.volumeFor(h, s.volume),
                this.pan(x),
                when
            ),
        ]);
    }

    /**
     * A slider tick, repeat or tail sound (the head is the player's hit),
     * started at audio-context time `when` (0: now) so a look-ahead
     * schedule lands on the music (see TimedSounds).
     */
    nested(h: PlayableSlider, ev: SliderEvent, when: number): CancellableSound {
        if (ev.kind === "tick") return this.tick(h, ev.time, ev.x, when);
        if (ev.kind === "repeat") return this.sliderEdge(h, ev.spanIndex + 1, ev.x, when);
        if (ev.kind === "tail") return this.sliderEdge(h, h.slides, ev.x, when);
        return this.sliderEdge(h, 0, h.x, when);
    }

    /** Slider slide loop (and whistle loop when the slider whistles) while tracking. */
    setSliding(h: PlayableSlider, on: boolean): void {
        const active = this.slides.get(h.index);
        if (!on) {
            if (!active) return;
            for (const loop of active) loop.stop();
            this.slides.delete(h.index);
            return;
        }
        if (active) return;
        const s = this.sets(h.time, h.hitSample.normalSet, h.hitSample.additionSet);
        const vol = this.volumeFor(h, s.volume) * SLIDER_SLIDE_VOLUME;
        const index = this.indexAt(h.time, h.hitSample.index);
        const loops = [this.loop(s.normal, "sliderslide", index, vol)];
        if (h.hitSound & HitSoundFlag.Whistle) loops.push(this.loop(s.addition, "sliderwhistle", index, vol));
        this.slides.set(h.index, loops);
    }

    /**
     * Spinner spin loop while the spinner turns. With skin.ini
     * SpinnerFrequencyModulate (the default) its pitch rises with the spin
     * progress like osu!stable's (see spinnerSpinRate); `progress` is spins
     * done over spins required, past 1 for bonus spins.
     */
    setSpinning(h: PlayableHitObject, on: boolean, progress: number): void {
        if (!on) {
            if (this.spinIndex === h.index) this.stopSpin();
            return;
        }
        if (this.spinIndex !== h.index) {
            this.stopSpin();
            const s = this.sets(h.time, h.hitSample.normalSet, h.hitSample.additionSet);
            this.spin = this.loop(
                s.normal,
                "spinnerspin",
                this.indexAt(h.time, h.hitSample.index),
                this.volumeFor(h, s.volume) * SPINNER_SPIN_VOLUME
            );
            this.spinIndex = h.index;
        }
        this.spin?.setRate(spinnerSpinRate(progress, this.spinnerFrequencyModulate));
    }

    /**
     * A bonus spin's sound. Past the bonus limit (`max`) lazer plays
     * spinnerbonus-max, falling back to spinnerbonus in each skin
     * (DrawableSpinner.SpinnerBonusMaxSampleInfo); kosu's own sounds have
     * no max variant.
     */
    spinnerBonus(spinner: PlayableHitObject, max: boolean): void {
        const sets = this.sets(spinner.endTime, spinner.hitSample.normalSet, spinner.hitSample.additionSet);
        const names = max ? ([SPINNER_BONUS_MAX, "spinnerbonus"] as const) : (["spinnerbonus"] as const);
        const index = this.indexAt(spinner.endTime, spinner.hitSample.index);
        const own = this.override(sets.normal, names, index);
        this.playResolved(
            own,
            sets.normal,
            "spinnerbonus",
            this.volumeFor(spinner, sets.volume),
            this.pan(spinner.x),
            0
        );
    }

    comboBreak(): void {
        const map = this.useBeatmapSamples ? this.custom?.sample("combobreak") : undefined;
        const own = map !== undefined ? map : this.userSkin?.sample("combobreak");
        if (own !== undefined) {
            if (own) this.samples.playBuffer(own, COMBO_BREAK_VOLUME);
            return;
        }
        this.samples.play("combobreak", COMBO_BREAK_VOLUME);
    }

    private stopSpin(): void {
        this.spin?.stop();
        this.spin = null;
        this.spinIndex = -1;
    }

    /** Silence every loop and call off scheduled sounds (pause, fail, exit). */
    stopAll(): void {
        this.scheduled?.cancelPending();
        for (const loops of this.slides.values()) for (const l of loops) l.stop();
        this.slides.clear();
        this.stopSpin();
    }
}
