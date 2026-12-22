import { BufferImageSource, Texture } from "pixi.js";
import { STABLE_UI_SAMPLE_NAMES } from "@/audio/stableUISounds";
import { archiveFilePaths } from "@/beatmap/archive";
import { decodeTextFile } from "@/core/textFile";
import type { KosuSkinExtras } from "@/skin/kosu/elements";
import type { PackedImage } from "@/skin/kosu/generate";
import { MOD_ICON_IMAGE_NAMES } from "@/skin/modIcons";
import { readSkinIni, type SkinConfig, type SkinIniWarning } from "@/skin/SkinIni";

/**
 * An osu!-format skin (lazer's LegacySkin): images, sounds and a skin.ini
 * from any file source: an imported .osk, a beatmap's folder (a beatmap
 * skin) or the game's own default skin. Only the elements kosu draws are
 * decoded; lookups are by osu! element name without extension
 * ("hitcircle", "score-3", "sliderb0"), preferring @2x images.
 */

/** Texture plus its logical scale (0.5 for @2x images, osu!'s high-res convention). */
export interface SkinTexture {
    texture: Texture;
    scale: number;
}

/** Where a skin's files come from. Paths use forward slashes. */
export interface SkinFiles {
    readonly files: readonly string[];
    readBytes(path: string): Promise<Uint8Array>;
}

export interface LegacySkinOptions {
    /** Read skin.ini (beatmap skins don't: their colours come from the .osu). */
    ini?: boolean;
    textures?: boolean;
    /**
     * Use @2x images (drawn at half size). Off for beatmap skins, which
     * lazer reads at 1x only (LegacyBeatmapSkin.AllowHighResolutionSprites).
     */
    highResolution?: boolean;
    samples?: boolean;
    /** Sample files hit objects name directly (osu!'s per-object filename). */
    customSampleFiles?: Iterable<string>;
    /** Browser can decode Vorbis: prefer .ogg over .wav when a skin has both. */
    preferOgg?: boolean;
}

/**
 * Image elements kosu uses (osu!standard gameplay, HUD and cursor). Each may
 * also come as animation frames (name-0, name-1… or name0, name1…).
 */
const ELEMENTS = [
    // circles
    "hitcircle",
    "hitcircleoverlay",
    "approachcircle",
    "lighting",
    "sliderstartcircle",
    "sliderstartcircleoverlay",
    "sliderendcircle",
    "sliderendcircleoverlay",
    // sliders
    "sliderb",
    "sliderb-nd",
    "sliderb-spec",
    "sliderfollowcircle",
    "sliderscorepoint",
    "reversearrow",
    "followpoint",
    // judgements
    "hit0",
    "hit50",
    "hit100",
    "hit300",
    "hit100k",
    "hit300k",
    "hit300g",
    "particle50",
    "particle100",
    "particle300",
    "slidertickmiss",
    "sliderendmiss",
    "sliderpoint10",
    "sliderpoint30",
    // spinners (new and old style)
    "spinner-glow",
    "spinner-bottom",
    "spinner-top",
    "spinner-middle",
    "spinner-middle2",
    "spinner-background",
    "spinner-circle",
    "spinner-metre",
    "spinner-approachcircle",
    "spinner-clear",
    "spinner-spin",
    "spinner-rpm",
    "spinner-osu",
    // cursor
    "cursor",
    "cursormiddle",
    "cursortrail",
    "cursor-smoke",
    "cursor-ripple",
    "star2",
    // HUD
    "scorebar-bg",
    "scorebar-colour",
    "scorebar-ki",
    "scorebar-kidanger",
    "scorebar-kidanger2",
    "scorebar-marker",
    "inputoverlay-key",
    "inputoverlay-background",
    "play-skip",
    "comboburst",
    // play screen: countdown, breaks, pause / fail menus
    "ready",
    "count3",
    "count2",
    "count1",
    "go",
    "section-pass",
    "section-fail",
    "play-warningarrow",
    "arrow-warning",
    "arrow-pause",
    "pause-overlay",
    "fail-background",
    "pause-continue",
    "pause-retry",
    "pause-back",
    // the results screen's replay button falls back to it (lazer's LegacyRankingWatchReplayButton)
    "pause-replay",
    // Intro (lazer's IntroWelcome)
    "welcome_text",
    // 4:3 storyboards on widescreen
    "masking-border",
    // menus (when skins apply to them): the main menu background and mod icons
    "menu-background",
    ...MOD_ICON_IMAGE_NAMES,
    // ranking screen and grade letters (results, song select, leaderboards)
    "ranking-panel",
    "ranking-title",
    "ranking-graph",
    "ranking-perfect",
    "ranking-maxcombo",
    "ranking-accuracy",
    "ranking-replay",
    "ranking-retry",
    ...["xh", "x", "sh", "s", "a", "b", "c", "d"].flatMap((g) => [`ranking-${g}`, `ranking-${g}-small`]),
];
/** Font glyph suffixes (prefix-0 … prefix-x). */
const GLYPHS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "comma", "dot", "percent", "x"];

/** High-resolution images end in this, and draw at this scale (osu!'s @2x convention). */
/** lazer's GetAnimation default animationSeparator: frames are name-0, name-1… */
const ANIMATION_SEPARATOR = "-";
/** Animations whose frames have no separator: LegacySliderBall asks GetTextures for sliderb0, sliderb1… */
const UNSEPARATED_ANIMATIONS = new Set(["sliderb"]);

/** lazer's GetFontPrefix(LegacyFont.ScoreEntry): the key counter's font, fixed (no skin.ini setting). */
export const SCORE_ENTRY_PREFIX = "scoreentry";

const HIGH_RES_SUFFIX = "@2x";
const HIGH_RES_SCALE = 0.5;
/** Sample file preference, lower wins: preferred .ogg 0, .wav 1, the other .ogg 2, any other format this. */
const OTHER_SAMPLE_RANK = 3;
const IMAGE_RE = /\.(png|jpe?g)$/i;
const AUDIO_RE = /\.(wav|ogg|mp3)$/i;
const HITSOUND_RE =
    /^(normal|soft|drum)-(hitnormal|hitwhistle|hitfinish|hitclap|slidertick|sliderslide|sliderwhistle|spinnerspin|spinnerbonus|spinnerbonus-max)(\d*)$/;
const OTHER_SAMPLES = new Set([
    "combobreak",
    "spinnerspin",
    "spinnerbonus",
    "spinnerbonus-max",
    "failsound",
    "sectionpass",
    "sectionfail",
    "applause",
    "comboburst",
    "readys",
    "count3s",
    "count2s",
    "count1s",
    "count",
    "gos",
    "pause-loop",
    "pause-hover",
    "pause-continue-hover",
    "pause-retry-hover",
    "pause-back-hover",
    "pause-continue-click",
    "pause-retry-click",
    "pause-back-click",
    // interface sounds (menus, song select, typing)
    ...STABLE_UI_SAMPLE_NAMES,
]);
/** comboburst-0, comboburst-1…, the Nightcore mod's beat samples and lazer's per-grade applause. */
const NUMBERED_SAMPLES_RE = /^(comboburst-\d+|nightcore-(kick|clap|hat|finish)|applause-[sabcd])$/;

export class LegacySkin {
    readonly config: SkinConfig;
    /** kosu's generated default skin: how it draws what skin.ini can't say (null for osu! skins). */
    extras: KosuSkinExtras | null = null;
    private readonly textures = new Map<string, SkinTexture>();
    /** Decoded samples by lower-case name; null = deliberately silent (blank file). */
    private readonly samples = new Map<string, AudioBuffer | null>();

    private constructor(config: SkinConfig) {
        this.config = config;
    }

    get textureCount(): number {
        return this.textures.size;
    }

    get sampleCount(): number {
        return this.samples.size;
    }

    static async load(
        source: SkinFiles,
        ctx: BaseAudioContext | null,
        opts: LegacySkinOptions = {}
    ): Promise<LegacySkin> {
        // Paths relative to the skin's root ("hitcircle.png", "fonts/score-0.png").
        const { root, files } = skinRoot(source.files);
        const rel = (f: string) => f.slice(root.length);
        // Elements and sounds sit at the root; only font glyphs may live in subfolders.
        const rootLevel = files.filter((f) => !rel(f).includes("/"));
        const lookup = new Map(rootLevel.map((f) => [rel(f).toLowerCase(), f]));
        let config: SkinConfig = {};
        if (opts.ini ?? true) {
            const ini = lookup.get("skin.ini");
            if (ini) {
                try {
                    const reading = readSkinIni(decodeTextFile(await source.readBytes(ini)));
                    config = reading.config;
                    reportSkinIniWarnings(ini, reading.warnings);
                } catch {
                    config = {};
                }
            }
        }
        const skin = new LegacySkin(config);
        const jobs: Promise<void>[] = [];
        if (opts.textures ?? true) {
            const fonts = [
                config.hitCirclePrefix ?? "default",
                config.scorePrefix ?? "score",
                config.comboPrefix ?? "score",
                SCORE_ENTRY_PREFIX,
            ].map((p) => p.toLowerCase());
            const wanted = (stem: string): boolean => {
                const base = stem.replace(/(-?\d+)$/, "");
                if (!stem.includes("/") && (ELEMENTS.includes(stem) || ELEMENTS.includes(base))) return true;
                return fonts.some((p) => GLYPHS.some((g) => stem === `${p}-${g}`));
            };
            // Group by element: prefer the @2x image over the 1x one.
            const picks = new Map<string, { file: string; hi: boolean }>();
            for (const f of files) {
                if (!IMAGE_RE.test(f)) continue;
                const r = rel(f);
                let stem = (r.includes("/") ? r.slice(0, r.lastIndexOf(".")) : stripExt(r)).toLowerCase();
                const hi = stem.endsWith(HIGH_RES_SUFFIX);
                if (hi && !(opts.highResolution ?? true)) continue;
                if (hi) stem = stem.slice(0, -HIGH_RES_SUFFIX.length);
                if (!wanted(stem)) continue;
                const cur = picks.get(stem);
                if (!cur || (hi && !cur.hi)) picks.set(stem, { file: f, hi });
            }
            for (const [stem, { file, hi }] of picks) {
                jobs.push(
                    decodeImage(source, file).then((tex) => {
                        if (tex) skin.textures.set(stem, { texture: tex, scale: hi ? HIGH_RES_SCALE : 1 });
                    })
                );
            }
        }
        if ((opts.samples ?? true) && ctx) {
            const picks = new Map<string, string>();
            const ogg = opts.preferOgg ?? true;
            const rank = (f: string) => (/\.ogg$/i.test(f) ? (ogg ? 0 : 2) : /\.wav$/i.test(f) ? 1 : OTHER_SAMPLE_RANK);
            const consider = (f: string) => {
                const stem = stripExt(basename(f)).toLowerCase();
                const cur = picks.get(stem);
                if (!cur || rank(f) < rank(cur)) picks.set(stem, f);
            };
            for (const f of rootLevel) {
                if (!AUDIO_RE.test(f)) continue;
                const stem = stripExt(f).toLowerCase();
                if (HITSOUND_RE.test(stem) || OTHER_SAMPLES.has(stem) || NUMBERED_SAMPLES_RE.test(stem)) consider(f);
            }
            for (const f of opts.customSampleFiles ?? []) {
                const hit = lookup.get(basename(f.replace(/\\/g, "/")).toLowerCase());
                if (hit) consider(hit);
            }
            for (const [stem, file] of picks) {
                jobs.push(
                    decodeSample(source, ctx, file).then((buffer) => {
                        if (buffer !== undefined) skin.samples.set(stem, buffer);
                    })
                );
            }
        }
        await Promise.all(jobs);
        return skin;
    }

    /**
     * kosu's generated skin (src/skin/kosu): images drawn in code rather
     * than read from files, already premultiplied, uploaded as they are.
     */
    static fromImages(config: SkinConfig, images: readonly PackedImage[], extras: KosuSkinExtras | null): LegacySkin {
        const skin = new LegacySkin(config);
        skin.extras = extras;
        for (const i of images) {
            const texture = new Texture({
                // RGBA bytes: Pixi's default BGRA format would swap channels on WebGPU.
                source: new BufferImageSource({
                    resource: i.data,
                    width: i.width,
                    height: i.height,
                    alphaMode: "premultiplied-alpha",
                    format: "rgba8unorm",
                }),
            });
            skin.textures.set(i.name.toLowerCase(), { texture, scale: i.scale });
        }
        return skin;
    }

    texture(name: string): SkinTexture | null {
        return this.textures.get(name.toLowerCase()) ?? null;
    }

    /**
     * An animation's frames (lazer's GetTextures: name-0, name-1…, or
     * sliderb0, sliderb1… for the slider ball), else the single image,
     * else []. `animatable: false` only returns the still.
     */
    frames(name: string, animatable = true): SkinTexture[] {
        const key = name.toLowerCase();
        if (animatable) {
            const separator = UNSEPARATED_ANIMATIONS.has(key) ? "" : ANIMATION_SEPARATOR;
            const out: SkinTexture[] = [];
            for (let frame = 0; ; frame++) {
                const texture = this.textures.get(`${key}${separator}${frame}`);
                if (!texture) break;
                out.push(texture);
            }
            if (out.length) return out;
        }
        const single = this.textures.get(key);
        return single ? [single] : [];
    }

    /**
     * A sample, by osu! name ("soft-hitclap"; index 2 → "soft-hitclap2").
     * undefined: this skin doesn't have it; null: it's deliberately silent.
     */
    sample(name: string, index = 1): AudioBuffer | null | undefined {
        const key = name.toLowerCase();
        return this.samples.get(index > 1 ? `${key}${index}` : key);
    }

    /** A sample a hit object names directly (custom filename). */
    file(filename: string): AudioBuffer | null | undefined {
        return this.samples.get(stripExt(basename(filename.replace(/\\/g, "/"))).toLowerCase());
    }

    destroy(): void {
        for (const t of this.textures.values()) t.texture.destroy(true);
        this.textures.clear();
        this.samples.clear();
    }
}

/**
 * Files at the skin's root, with paths relative to it. Exported skins are
 * sometimes zipped inside one folder: then that folder is the root.
 */
function skinRoot(all: readonly string[]): { root: string; files: string[] } {
    const paths = archiveFilePaths(all);
    const topLevel = paths.filter((path) => !path.includes("/"));
    const looksLikeSkin = (candidates: string[]) =>
        candidates.some((path) => /^skin\.ini$/i.test(path) || IMAGE_RE.test(path) || AUDIO_RE.test(path));
    if (!looksLikeSkin(topLevel)) {
        const folders = new Set(paths.filter((path) => path.includes("/")).map((path) => path.split("/")[0]));
        if (folders.size === 1) {
            const [folder] = folders;
            return { root: `${folder}/`, files: paths.filter((path) => path.startsWith(`${folder}/`)) };
        }
    }
    return { root: "", files: paths };
}

function basename(p: string): string {
    const i = p.lastIndexOf("/");
    return i >= 0 ? p.slice(i + 1) : p;
}

function stripExt(f: string): string {
    const name = basename(f);
    const dot = name.lastIndexOf(".");
    return dot > 0 ? name.slice(0, dot) : name;
}

async function decodeImage(source: SkinFiles, file: string): Promise<Texture | null> {
    try {
        const bytes = await source.readBytes(file);
        const bitmap = await createImageBitmap(new Blob([bytes as Uint8Array<ArrayBuffer>]));
        const tex = Texture.from(bitmap);
        tex.source.autoGenerateMipmaps = false;
        return tex;
    } catch {
        return null;
    }
}

/** Logs what skin.ini lines were skipped, as lazer's LegacyDecoder logs "Failed to process line". */
function reportSkinIniWarnings(path: string, warnings: readonly SkinIniWarning[]): void {
    if (!warnings.length) return;
    const lines = warnings.map(({ line, message }) => `  line ${line}: ${message}`).join("\n");
    console.warn(`[skin] ${path}: ${warnings.length} line(s) skipped or misread\n${lines}`);
}

/** Skins and mappers mute a sound with an empty or tiny file. */
const MUTED_SAMPLE_MAX_BYTES = 100;

/**
 * null: the skin mutes this sound on purpose. undefined: the file can't be
 * read or decoded, so the sound falls through to the next skin layer.
 */
async function decodeSample(
    source: SkinFiles,
    audioContext: BaseAudioContext,
    file: string
): Promise<AudioBuffer | null | undefined> {
    try {
        const bytes = await source.readBytes(file);
        if (bytes.byteLength < MUTED_SAMPLE_MAX_BYTES) return null;
        return await audioContext.decodeAudioData(bytes.slice().buffer);
    } catch (error) {
        console.warn(`[skin] "${file}" can't be decoded: the next skin's sound plays instead`, error);
        return undefined;
    }
}
