import { Container, Particle, ParticleContainer, Rectangle, type Texture } from "pixi.js";
import { elementAt } from "@/core/typeHelpers";
import { Colors } from "@/ui/theme";

/** Number of bars to jump each update. */
const INDEX_CHANGE = 5;
/** Max bar length in lazer's logo space (where the visualiser is 0.94 × 512 = 481.28 wide). */
const BAR_LENGTH = 600;
/** lazer's logo sprite is 512 units across; its disc is 0.94 of that (SCALE_ADJUST). */
export const LOGO_SPRITE = 512;
export const LOGO_DISC_SCALE = 0.94;
/** The visualiser's diameter in lazer's logo space: the disc, 481.28 units. */
const LAZER_VISUALISER_SIZE = LOGO_SPRITE * LOGO_DISC_SCALE;
/** Bars in one rotation. */
const BARS = 200;
/** Times the bars are repeated around the circumference, overlapping each other. */
const ROUNDS = 5;
/** Fraction of a full bar lost per ms. */
const DECAY_PER_MS = 0.0024;
const UPDATE_INTERVAL = 50;
const DEAD_ZONE = 1 / BAR_LENGTH;
/** Per-bar alpha (lazer's `transparent_white`); the five rounds add up on top of each other. */
const BAR_ALPHA = 0.2;
/** Amplitude multiplier outside kiai: the refreshed bars are halved. */
const OUTSIDE_KIAI_MULTIPLIER = 0.5;
/** Extra amplitude (fraction of a full bar) added to what decays, so bars near zero still drop quickly. */
const DECAY_AMPLITUDE_BIAS = 0.03;
/** Rim radius (px) until the owner calls setRadius. */
const INITIAL_RADIUS = 100;
/** Degrees in a full turn, and in the half turn that equals π radians. */
const DEGREES_PER_TURN = 360;
const DEGREES_PER_HALF_TURN = 180;

/**
 * BASS's 512-sample FFT (what lazer reads) has 256 linear-magnitude bins of
 * ~86 Hz (a 44100 Hz sample rate over the 512-sample FFT length). The Web
 * Audio analyser gives dB values over finer bins, so each lazer bin takes
 * the loudest of its analyser bins converted back to linear magnitude. Web
 * Audio scales magnitudes by 1/N with a Blackman window, so it reads several
 * times quieter than BASS; GAIN maps it back.
 */
const BASS_SAMPLE_RATE = 44100;
const BASS_FFT_SIZE = 512;
const LAZER_BIN_HZ = BASS_SAMPLE_RATE / BASS_FFT_SIZE;
const GAIN = 5;
/** Smallest music gain (0–1) divided back out, so a near-muted track can't blow the bars up. */
const MIN_INPUT_GAIN = 0.1;
/** Amplitude decibels per factor of ten: linear magnitude = 10 ** (dB / 20). */
const DECIBELS_PER_DECADE = 20;
/** Byte data range (AnalyserNode min/maxDecibels defaults), for the byte fallback. */
const BYTE_MIN_DB = -100;
const BYTE_MAX_DB = -30;
/** The byte spectrum's top value, which stands for BYTE_MAX_DB. */
const BYTE_FULL_SCALE = 255;
/** Analyser sample rate (Hz) assumed until setSampleRate reports the real one. */
export const DEFAULT_SAMPLE_RATE = 44100;

/** A byte-spectrum bin back in dB (−Infinity for a silent bin). */
function byteBinDb(byte: number): number {
    return byte === 0 ? -Infinity : BYTE_MIN_DB + (byte / BYTE_FULL_SCALE) * (BYTE_MAX_DB - BYTE_MIN_DB);
}

export interface VisualiserSource {
    /** Byte spectrum (getByteFrequencyData). */
    fft(out: Uint8Array<ArrayBuffer>): void;
    /** dB spectrum (getFloatFrequencyData); preferred, as bytes clip at −30 dB. */
    fftDb?(out: Float32Array<ArrayBuffer>): void;
    /** Gain applied before the analyser (music volume), divided back out like lazer's pre-volume data. */
    inputGain?(): number;
}

/**
 * Port of osu!lazer's LogoVisualisation. 200 bars start at the logo's rim
 * and point outwards; the set is drawn five times, each copy rotated by
 * 72°, so every angle carries five overlapping bars (additive, 0.2 alpha
 * each) taken from different frequencies. Amplitudes are refreshed from the
 * FFT every 50 ms with a rotating index offset, halved outside kiai, and
 * decay every frame. Bar length is 600 units in a logo space where the
 * visualiser is 481 units wide, i.e. it scales with the logo.
 *
 * Callers set the container alpha (lazer's default is 0.5).
 */
export class LogoVisualiser extends Container {
    private readonly particles: ParticleContainer;
    private readonly bars: Particle[] = [];
    private readonly amplitudes = new Float32Array(BARS);
    private readonly targets = new Float32Array(BARS);
    private readonly fft: Uint8Array<ArrayBuffer>;
    private readonly fftDb: Float32Array<ArrayBuffer>;
    private indexOffset = 0;
    private sinceUpdate = 0;
    /** Bar length in px for a full (1.0) amplitude at the current radius. */
    private barLength = 600;
    private sampleRate = DEFAULT_SAMPLE_RATE;
    kiai = false;

    constructor(
        texture: Texture,
        private readonly source: VisualiserSource,
        bins = 1024
    ) {
        super();
        this.fft = new Uint8Array(bins);
        this.fftDb = new Float32Array(bins);
        this.particles = new ParticleContainer({
            dynamicProperties: { vertex: true, position: false, rotation: false, uvs: false, color: false },
        });
        this.particles.blendMode = "add";
        this.addChild(this.particles);
        for (let r = 0; r < ROUNDS; r++) {
            for (let i = 0; i < BARS; i++) {
                const p = new Particle({ texture, anchorX: 0, anchorY: 0.5, alpha: BAR_ALPHA, tint: Colors.white });
                this.bars.push(p);
                this.particles.addParticle(p);
            }
        }
        this.eventMode = "none";
        this.setRadius(INITIAL_RADIUS);
    }

    /** Analyser sample rate, so frequency → bin mapping matches lazer's. */
    setSampleRate(rate: number): void {
        if (rate > 0) this.sampleRate = rate;
    }

    /** Radius of the rim the bars grow from (lazer: the logo disc). */
    setRadius(radius: number): void {
        this.barLength = BAR_LENGTH * ((radius * 2) / LAZER_VISUALISER_SIZE);
        const texture = elementAt(this.bars, 0).texture;
        // lazer's bar width: the chord spanning one bar step, halved.
        const barWidth = radius * Math.sqrt(2 * (1 - Math.cos((2 * Math.PI) / BARS)));
        for (let r = 0; r < ROUNDS; r++) {
            for (let i = 0; i < BARS; i++) {
                const bar = elementAt(this.bars, r * BARS + i);
                const angle =
                    ((i / BARS) * DEGREES_PER_TURN + (r * DEGREES_PER_TURN) / ROUNDS) *
                    (Math.PI / DEGREES_PER_HALF_TURN);
                bar.rotation = angle;
                bar.x = Math.cos(angle) * radius;
                bar.y = Math.sin(angle) * radius;
                bar.scaleY = barWidth / texture.height;
                bar.scaleX = 0;
            }
        }
        const ext = radius + this.barLength;
        this.particles.boundsArea = new Rectangle(-ext, -ext, ext * 2, ext * 2);
        this.particles.update();
    }

    private sampleTargets(): void {
        const src = this.source;
        const useDb = !!src.fftDb;
        if (src.fftDb) src.fftDb(this.fftDb);
        else src.fft(this.fft);
        const n = this.fft.length;
        const analyserBinHz = this.sampleRate / 2 / n;
        const gain = GAIN / Math.max(MIN_INPUT_GAIN, src.inputGain?.() ?? 1);
        for (let k = 0; k < BARS; k++) {
            const lo = Math.floor((k * LAZER_BIN_HZ) / analyserBinHz);
            const hi = Math.max(lo + 1, Math.floor(((k + 1) * LAZER_BIN_HZ) / analyserBinHz));
            let db = -Infinity;
            for (let b = lo; b < hi && b < n; b++) {
                const binDb = useDb ? elementAt(this.fftDb, b) : byteBinDb(elementAt(this.fft, b));
                if (binDb > db) db = binDb;
            }
            this.targets[k] = db === -Infinity ? 0 : gain * 10 ** (db / DECIBELS_PER_DECADE);
        }
    }

    update(dt: number): void {
        this.sinceUpdate += dt;
        if (this.sinceUpdate >= UPDATE_INTERVAL) {
            this.sinceUpdate %= UPDATE_INTERVAL;
            this.sampleTargets();
            const kiaiMultiplier = this.kiai ? 1 : OUTSIDE_KIAI_MULTIPLIER;
            for (let i = 0; i < BARS; i++) {
                const target = elementAt(this.targets, (i + this.indexOffset) % BARS) * kiaiMultiplier;
                if (target > elementAt(this.amplitudes, i)) this.amplitudes[i] = target;
            }
            this.indexOffset = (this.indexOffset + INDEX_CHANGE) % BARS;
        }
        const decay = dt * DECAY_PER_MS;
        for (let i = 0; i < BARS; i++) {
            // 3% extra so bars near zero still drop quickly.
            const amplitude = elementAt(this.amplitudes, i);
            const decayed = amplitude - decay * (amplitude + DECAY_AMPLITUDE_BIAS);
            this.amplitudes[i] = decayed < 0 ? 0 : decayed;
        }
        const scale = this.barLength / elementAt(this.bars, 0).texture.width;
        for (let r = 0; r < ROUNDS; r++) {
            for (let i = 0; i < BARS; i++) {
                const amplitude = elementAt(this.amplitudes, i);
                elementAt(this.bars, r * BARS + i).scaleX = amplitude < DEAD_ZONE ? 0 : amplitude * scale;
            }
        }
    }
}
