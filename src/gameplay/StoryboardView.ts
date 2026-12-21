import { Container, Graphics, Sprite, Texture } from "pixi.js";
import type { AudioEngine } from "@/audio/AudioEngine";
import type { OszArchive } from "@/beatmap/archive";
import {
    animationFramePaths,
    CommandTrack,
    normalizeStoryboardPath,
    STORYBOARD_LAYERS,
    type Storyboard,
    type StoryboardCommand,
    type StoryboardLayer,
    type StoryboardSprite,
} from "@/beatmap/storyboard";
import { packColor } from "@/core/color";
import { firstIndexAtOrAfter } from "@/core/search";
import { elementAt } from "@/core/typeHelpers";
import type { CancellableSound, TimedSounds } from "@/gameplay/TimedSounds";
import { Colors } from "@/ui/theme";

/** osu!'s storyboard space. */
const SB_W = 640;
const SB_H = 480;
/** Images larger than this are downscaled (and drawn scaled back up). */
const MAX_TEXTURE = 4096;
/** The storyboard area's mask fill: any opaque colour, only its shape matters. */
const MASK_FILL = Colors.white;
/** Letterbox borders narrower than this (screen px) stay hidden. */
const MIN_BORDER_WIDTH = 0.5;
/** A storyboard sample reached later than this (ms, a skip or a seek) is dropped instead of played. */
const MAX_SAMPLE_LATENESS_MS = 150;

interface LoadedImage {
    texture: Texture;
    /** Logical size ÷ texture size (1 unless the image was downscaled). */
    scale: number;
}

interface Entry {
    def: StoryboardSprite;
    sprite: Sprite;
    frames: (LoadedImage | null)[];
    alpha: CommandTrack;
    x: CommandTrack;
    y: CommandTrack;
    scale: CommandTrack;
    vector: CommandTrack;
    rotation: CommandTrack;
    colour: CommandTrack;
    params: StoryboardCommand[];
    active: boolean;
}

/**
 * Draws a parsed storyboard in sync with song time. `back` holds the
 * Background, Fail, Pass and Foreground layers (it goes behind the
 * playfield, inside the dimmed background); `front` is the Overlay layer
 * (above the playfield). Only sprites inside their lifetime are evaluated
 * each frame, so long storyboards with thousands of sprites stay cheap.
 */
export class StoryboardView {
    readonly back = new Container();
    readonly front = new Container();
    /** One container per layer; a Record so every layer provably exists. */
    private readonly layers: Readonly<Record<StoryboardLayer, Container>> = {
        Background: new Container(),
        Fail: new Container(),
        Pass: new Container(),
        Foreground: new Container(),
        Overlay: new Container(),
    };
    private readonly entries: Entry[];
    private readonly active: Entry[] = [];
    private next = 0;
    /** Keys for scheduled samples (TimedSounds). */
    private sampleSerial = 0;
    private nextSample = 0;
    private readonly images = new Map<string, LoadedImage | null>();
    private readonly sounds = new Map<string, AudioBuffer | null>();
    private failed = false;
    private disposed = false;
    private lastTime = -Infinity;
    /** `CommandTrack.valueAt`'s output: at most three values (a colour's red, green and blue). */
    private readonly trackValues: [number, number, number] = [0, 0, 0];
    private readonly mask = new Graphics();
    private readonly widescreen: boolean;
    /** The skin's masking-border pillars over the sides of a 4:3 storyboard (left, right). */
    private borders: [Sprite, Sprite] | null = null;
    private size = { w: 0, h: 0 };
    /** The four layers behind the playfield (one container, so one mask crops them). */
    private readonly stage = new Container();

    constructor(
        private readonly storyboard: Storyboard,
        widescreen: boolean
    ) {
        this.widescreen = widescreen;
        this.back.eventMode = this.front.eventMode = "none";
        this.back.addChild(this.stage);
        for (const name of STORYBOARD_LAYERS) {
            const layer = this.layers[name];
            if (name === "Overlay") this.front.addChild(layer);
            else this.stage.addChild(layer);
        }
        this.layers.Fail.visible = false;
        this.entries = storyboard.sprites.map((def) => this.makeEntry(def)).sort((a, b) => a.def.start - b.def.start);
        if (!widescreen) {
            // 4:3 storyboards are cropped to their area, like osu!.
            this.back.addChild(this.mask);
            this.stage.mask = this.mask;
        }
    }

    get hasVisuals(): boolean {
        return this.entries.length > 0;
    }

    /** True when a sprite uses the beatmap's background image (osu! then hides the plain background). */
    usesImage(file: string | null): boolean {
        if (!file) return false;
        const want = normalizeStoryboardPath(file);
        return this.storyboard.sprites.some((s) => normalizeStoryboardPath(s.path) === want);
    }

    /** Decode every image and sample the storyboard uses. Safe to call once. */
    async load(archive: OszArchive, engine: AudioEngine): Promise<void> {
        const paths = new Set<string>();
        for (const s of this.storyboard.sprites) {
            for (const p of s.kind === "animation" ? animationFramePaths(s) : [s.path]) paths.add(p);
        }
        const loadImage = async (path: string): Promise<void> => {
            const name = archive.find(path);
            let img: LoadedImage | null = null;
            if (name) {
                try {
                    img = await decodeImage(await archive.readBlob(name));
                } catch {
                    img = null;
                }
            }
            if (this.disposed) {
                img?.texture.destroy(true);
                return;
            }
            this.images.set(normalizeStoryboardPath(path), img);
        };
        // A few at a time: decoding everything at once stalls the loader.
        const queue = [...paths];
        const workers = Array.from({ length: 6 }, async () => {
            while (!this.disposed) {
                const path = queue.shift();
                if (path === undefined) return;
                await loadImage(path);
            }
        });
        const samplePaths = new Set(this.storyboard.samples.map((s) => s.path));
        const sampleLoads = [...samplePaths].map(async (path) => {
            const name = archive.find(path);
            let buf: AudioBuffer | null = null;
            if (name) {
                try {
                    const bytes = await archive.readBytes(name);
                    buf = await engine.context.decodeAudioData(bytes.slice().buffer);
                } catch {
                    buf = null;
                }
            }
            this.sounds.set(normalizeStoryboardPath(path), buf);
        });
        await Promise.all([...workers, ...sampleLoads]);
        if (this.disposed) return;
        for (const e of this.entries) {
            e.frames = (e.def.kind === "animation" ? animationFramePaths(e.def) : [e.def.path]).map(
                (p) => this.images.get(normalizeStoryboardPath(p)) ?? null
            );
        }
    }

    /**
     * osu!stable's masking-border.png (the selected skin's; not beatmap
     * skinnable): on a 4:3 storyboard, pillars stretched over the screen
     * outside its area, the right one flipped (osu! wiki, Skinning/Interface).
     */
    setMaskingBorder(texture: Texture | null): void {
        if (this.borders) {
            for (const b of this.borders) b.destroy();
            this.borders = null;
        }
        if (!texture || this.widescreen) return;
        const make = () => {
            const s = new Sprite(texture);
            s.eventMode = "none";
            this.back.addChild(s);
            return s;
        };
        this.borders = [make(), make()];
        if (this.size.w) this.layout(this.size.w, this.size.h);
    }

    /** Fit the 640×480 storyboard space to the screen (height-fitted and centred, like osu!). */
    layout(w: number, h: number): void {
        this.size = { w, h };
        const scale = h / SB_H;
        const x = (w - SB_W * scale) / 2;
        for (const layer of Object.values(this.layers)) {
            layer.scale.set(scale);
            layer.position.set(x, 0);
        }
        this.mask
            .clear()
            .rect(x, 0, SB_W * scale, h)
            .fill(MASK_FILL);
        if (this.borders) {
            const [left, right] = this.borders;
            const side = Math.max(0, x);
            // Origin: right edge, against the storyboard area.
            left.anchor.set(1, 0);
            left.position.set(side, 0);
            right.anchor.set(1, 0);
            right.position.set(w - side, 0);
            for (const b of this.borders) {
                b.visible = side > MIN_BORDER_WIDTH;
                b.width = side;
                b.height = h;
            }
            right.scale.x = -Math.abs(right.scale.x);
        }
    }

    /** osu! swaps the Pass layer for the Fail layer once the player fails. */
    setFailed(failed: boolean): void {
        this.failed = failed;
        this.layers.Pass.visible = !failed;
        this.layers.Fail.visible = failed;
    }

    /**
     * Advance to song time `time`. Samples fire only while `playing` and
     * only when their time is crossed (a seek or retry doesn't replay them).
     * `sounds` schedules them ahead, so each starts at the music's exact
     * moment, up to song time `until`.
     */
    update(
        time: number,
        playing: boolean,
        engine: AudioEngine | null,
        sounds: { timed: TimedSounds; until: number }
    ): void {
        if (this.disposed) return;
        if (time < this.lastTime) this.rewind(time);
        this.lastTime = time;
        const entries = this.entries;
        while (this.next < entries.length && elementAt(entries, this.next).def.start <= time) {
            const entry = elementAt(entries, this.next++);
            if (entry.def.end >= time) {
                entry.active = true;
                this.active.push(entry);
            }
        }
        for (let index = this.active.length - 1; index >= 0; index--) {
            const entry = elementAt(this.active, index);
            if (time > entry.def.end) {
                entry.active = false;
                entry.sprite.visible = false;
                this.active.splice(index, 1);
                continue;
            }
            this.apply(entry, time);
        }
        this.playSamples(time, playing, engine, sounds);
    }

    destroy(): void {
        this.disposed = true;
        this.back.destroy({ children: true });
        this.front.destroy({ children: true });
        for (const img of this.images.values()) img?.texture.destroy(true);
        this.images.clear();
        this.sounds.clear();
    }

    // ------------------------------------------------------------------

    private makeEntry(def: StoryboardSprite): Entry {
        const sprite = new Sprite(Texture.EMPTY);
        sprite.anchor.set(def.origin.x, def.origin.y);
        sprite.visible = false;
        sprite.eventMode = "none";
        this.layers[def.layer].addChild(sprite);
        const of = (t: StoryboardCommand["type"]) => def.commands.filter((c) => c.type === t);
        const component = (c: StoryboardCommand, i: number): StoryboardCommand => ({
            ...c,
            from: [elementAt(c.from, i)],
            to: [elementAt(c.to, i)],
        });
        // M moves both axes; MX/MY one each. Merged per axis, the latest command wins.
        const xs = [...of("M").map((c) => component(c, 0)), ...of("MX")].sort((a, b) => a.start - b.start);
        const ys = [...of("M").map((c) => component(c, 1)), ...of("MY")].sort((a, b) => a.start - b.start);
        return {
            def,
            sprite,
            frames: [],
            alpha: new CommandTrack(of("F")),
            x: new CommandTrack(xs),
            y: new CommandTrack(ys),
            scale: new CommandTrack(of("S")),
            vector: new CommandTrack(of("V")),
            rotation: new CommandTrack(of("R")),
            colour: new CommandTrack(of("C")),
            params: of("P"),
            active: false,
        };
    }

    private apply(e: Entry, time: number): void {
        const s = e.sprite,
            d = e.def,
            values = this.trackValues;
        const img = this.frameAt(e, time);
        if (!img) {
            s.visible = false;
            return;
        }
        let alpha = 1;
        if (e.alpha.valueAt(time, values)) alpha = values[0];
        if (alpha <= 0) {
            s.visible = false;
            return;
        }
        let sx = 1,
            sy = 1;
        if (e.scale.valueAt(time, values)) sx = sy = values[0];
        if (e.vector.valueAt(time, values)) {
            sx *= values[0];
            sy *= values[1];
        }
        if (sx === 0 || sy === 0) {
            s.visible = false;
            return;
        }
        let flipH = false,
            flipV = false,
            additive = false;
        for (const p of e.params) {
            // A parameter with no duration lasts the sprite's whole life.
            if (p.start === p.end ? true : time >= p.start && time < p.end) {
                if (p.from[0] === 0) flipH = true;
                else if (p.from[0] === 1) flipV = true;
                else additive = true;
            }
        }
        if (s.texture !== img.texture) s.texture = img.texture;
        s.visible = true;
        s.alpha = Math.min(1, alpha);
        s.position.set(e.x.valueAt(time, values) ? values[0] : d.x, e.y.valueAt(time, values) ? values[0] : d.y);
        s.scale.set(sx * img.scale * (flipH ? -1 : 1), sy * img.scale * (flipV ? -1 : 1));
        s.rotation = e.rotation.valueAt(time, values) ? values[0] : 0;
        if (e.colour.valueAt(time, values)) {
            const tint = packColor(values[0], values[1], values[2]);
            if (s.tint !== tint) s.tint = tint;
        }
        const blend = additive ? "add" : "normal";
        if (s.blendMode !== blend) s.blendMode = blend;
    }

    private frameAt(e: Entry, time: number): LoadedImage | null {
        const n = e.frames.length;
        if (n <= 1) return e.frames[0] ?? null;
        const d = e.def;
        let i = d.frameDelay > 0 ? Math.floor((time - d.start) / d.frameDelay) : 0;
        if (i < 0) i = 0;
        i = d.loopForever ? i % n : Math.min(i, n - 1);
        return e.frames[i] ?? null;
    }

    private playSamples(
        time: number,
        playing: boolean,
        engine: AudioEngine | null,
        sounds: { timed: TimedSounds; until: number }
    ): void {
        const samples = this.storyboard.samples;
        const until = playing ? Math.max(time, sounds.until) : time;
        while (this.nextSample < samples.length && elementAt(samples, this.nextSample).time <= until) {
            const sample = elementAt(samples, this.nextSample++);
            // Late by more than a moment (a skip or a seek): don't blast it now.
            if (!playing || !engine || time - sample.time > MAX_SAMPLE_LATENESS_MS) continue;
            if (sample.layer === "Fail" ? !this.failed : sample.layer === "Pass" ? this.failed : false) continue;
            const buffer = this.sounds.get(normalizeStoryboardPath(sample.path));
            if (!buffer || engine.context.state !== "running") continue;
            const start = (when: number): CancellableSound | null => {
                try {
                    const ctx = engine.context;
                    const src = ctx.createBufferSource();
                    src.buffer = buffer;
                    const gain = ctx.createGain();
                    gain.gain.value = sample.volume;
                    src.connect(gain);
                    gain.connect(engine.effectsBus);
                    src.onended = () => {
                        try {
                            gain.disconnect();
                        } catch {
                            /* ignore */
                        }
                    };
                    src.start(when);
                    return {
                        cancel: () => {
                            if (!(ctx.currentTime < when)) return;
                            try {
                                src.stop();
                            } catch {
                                /* ignore */
                            }
                        },
                    };
                } catch {
                    return null; /* a missing sample is decoration */
                }
            };
            sounds.timed.play(`sb:${this.sampleSerial++}`, sample.time, start);
        }
    }

    /** Time went backwards (rare: seeks): rebuild the active set from scratch. */
    private rewind(time: number): void {
        for (const e of this.active) {
            e.active = false;
            e.sprite.visible = false;
        }
        this.active.length = 0;
        this.next = 0;
        this.nextSample = firstIndexAtOrAfter(this.storyboard.samples, time);
    }
}

async function decodeImage(blob: Blob): Promise<LoadedImage | null> {
    let bitmap = await createImageBitmap(blob);
    let scale = 1;
    if (bitmap.width > MAX_TEXTURE || bitmap.height > MAX_TEXTURE) {
        const s = MAX_TEXTURE / Math.max(bitmap.width, bitmap.height);
        const scaled = await createImageBitmap(bitmap, {
            resizeWidth: Math.max(1, Math.round(bitmap.width * s)),
            resizeHeight: Math.max(1, Math.round(bitmap.height * s)),
            resizeQuality: "high",
        });
        bitmap.close();
        bitmap = scaled;
        scale = 1 / s;
    }
    const texture = Texture.from(bitmap);
    texture.source.autoGenerateMipmaps = false;
    return { texture, scale };
}
