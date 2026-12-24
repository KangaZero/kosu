/**
 * Bombadil specification: fuzz the whole game in a real browser and check, in
 * every state it reaches, the properties exported here (`just fuzz`).
 *
 * The game draws everything into one <canvas>, so Bombadil's default actions,
 * which click semantic HTML, find nothing to do. The generators below aim the
 * pointer, the wheel and the keyboard at the canvas instead, and press exactly
 * the keys the game binds.
 *
 * Bombadil bundles this module itself, without tsconfig `paths` and without
 * package `exports` conditions: neither `@/` nor most npm packages resolve.
 * So it imports nothing from the game and reads what it needs from the
 * running page instead (`window.game`, dev builds only, see src/main.ts).
 *
 * Manual: https://github.com/antithesishq/bombadil/tree/main/docs
 */
import { always, eventually, now } from "@antithesishq/bombadil";
import {
    type ActionTemplate,
    actions,
    extract,
    getFingerprint,
    type Point,
    registerCustomAction,
    weighted,
} from "@antithesishq/bombadil/browser";

import { reload, waitOnce } from "@antithesishq/bombadil/browser/defaults/actions";

// Bombadil's default properties, by name: `export *` from its defaults would
// also export its default actions, whose reloads would then fire every few
// seconds and keep every run in the first screens.
export {
    noConsoleErrors,
    noHttpErrorCodes,
    noUncaughtExceptions,
    noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

// ---------------------------------------------------------------------------
// Observed state
// ---------------------------------------------------------------------------

/** Where the game's canvas sits in the viewport, or null before it exists. */
const canvas = extract((state) => {
    const element = state.document.querySelector("#app canvas");
    if (!element) return null;
    const { left, top, right, bottom } = element.getBoundingClientRect();
    return { fingerprint: getFingerprint(element), left, top, right, bottom };
}).setStateKeyBehavior("excluded");

/**
 * The current screen's class name, null until the game has booted. In the
 * state key (extractors are, unless excluded): Bombadil counts reaching a
 * screen it hasn't seen yet as new ground. `window.game` exists in dev builds
 * only (src/main.ts), which is what `just fuzz` serves.
 */
const currentScreen = extract((state) => state.window.game?.currentScreen?.constructor.name ?? null);

/** Whether the game has booted and shows a screen. */
const booted = currentScreen.map((name) => name !== null);

/** Whether the game has booted with an empty beatmap library. */
const libraryEmpty = extract((state) => state.window.game?.library.sets.length === 0);

/**
 * Every key binding live right now, like "Ctrl+KeyO": the global actions'
 * (they follow the player's rebinds) and the two gameplay keys, which are
 * settings rather than bindings.
 */
const liveBindings = extract((state) => {
    const game = state.window.game;
    if (game === undefined) return [];
    const { bindings } = game.input;
    const { keyLeft, keyRight } = game.settings;
    return [...new Set([...Object.values(bindings).flat(), keyLeft.value, keyRight.value])];
}).setStateKeyBehavior("excluded");

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

/**
 * Waits for as long as the game is still booting (the dev server serves
 * hundreds of modules). Bombadil's own `waitOnce` waits once only, then stops
 * the run for lack of actions.
 */
export const waitForBoot = actions(() => (booted.current ? [] : ["Wait"]));

/**
 * Longest a load may take to show the first screen, in seconds. Measured
 * 2026-12-24 with three browsers loading at once (the fuzzer's workers): 2.9
 * to 5.3 s on a quiet machine, past 20 s at a load average of 15 to 35, since
 * the dev server serves unbundled modules and SwiftShader renders on the CPU.
 * This only has to catch a game that never boots, so it allows over 10x the
 * quiet worst case.
 */
const BOOT_DEADLINE_SECONDS = 60;

/**
 * The game boots after every load, reloads included: whatever the fuzzing
 * left in storage (settings, bindings, library, skins), it starts again.
 */
export const bootsAfterEveryLoad = always(
    now(() => !booted.current).implies(eventually(() => booted.current).within(BOOT_DEADLINE_SECONDS, "seconds"))
);

// ---------------------------------------------------------------------------
// Gate: a beatmap to play
// ---------------------------------------------------------------------------

/**
 * The test fixture packed as a .osz by `just fuzz` (tests/fuzz/packFixture.ts)
 * and served by the Vite dev server. Zipped in Node: the page can't load
 * fflate here (see above).
 */
const FIXTURE_URL = "/.cache/fuzz/fixture.osz";

/**
 * Import the fixture beatmap. A fresh browser profile has no beatmaps, and
 * the only ways to add one are the file dialog, a drop, or a download from a
 * mirror, none of which a fuzzer can or should do. Without a beatmap, song
 * select, gameplay, pause, results and the skin editor stay unreachable.
 */
const importFixtureBeatmap = registerCustomAction("importFixtureBeatmap", async (_document, window) => {
    const { game } = window;
    if (game === undefined) throw new Error("window.game is missing: fuzz a dev build");
    const response = await window.fetch(FIXTURE_URL);
    if (!response.ok) throw new Error(`${FIXTURE_URL}: HTTP ${response.status}, run \`just fuzz\``);
    await game.importFiles([new File([await response.blob()], "fixture.osz")]);
});

/** Offered only while the library is empty: one import is enough. */
export const importBeatmap = actions(() => (libraryEmpty.current ? [importFixtureBeatmap()] : []));

// ---------------------------------------------------------------------------
// Local users
// ---------------------------------------------------------------------------

/** The current user's id and every local user's, once the users have loaded. */
const localUsers = extract((state) => {
    const profile = state.window.game?.profile;
    if (profile === undefined) return null;
    return { currentId: profile.current.value?.id ?? null, ids: profile.users.value.map((user) => user.id) };
}).setStateKeyBehavior("excluded");

/** Users the fuzzer keeps around, so the toolbar's user menu has someone to switch to. */
const FUZZ_USER_COUNT = 3;

/** Add a local user directly: the menu's Add user prompt is reachable, but typing a fresh name by chance is rare. */
const addLocalUser = registerCustomAction("addLocalUser", async (_document, window) => {
    const { game } = window;
    if (game === undefined) throw new Error("window.game is missing: fuzz a dev build");
    // A name another tab or an earlier run took is refused (name-taken): a fine outcome to fuzz past.
    await game.profile.create(`Fuzz ${game.profile.users.value.length + 1}`);
});

/** Offered while booted with fewer than {@link FUZZ_USER_COUNT} users. */
export const addUser = actions(() =>
    booted.current && (localUsers.current?.ids.length ?? FUZZ_USER_COUNT) < FUZZ_USER_COUNT ? [addLocalUser()] : []
);

/**
 * Once booted, someone is always playing, and it is one of the local users: switching,
 * adding, renaming and removing users (and every reload) never leave the game without one.
 */
export const alwaysPlayingAsALocalUser = always(() => {
    const users = localUsers.current;
    if (!booted.current || users === null) return true;
    return users.currentId !== null && users.ids.includes(users.currentId);
});

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

/** Sub-pixel slack when comparing the card's edges with the view's. */
const FIT_TOLERANCE_PX = 0.5;

/** The open dialog card's resting frame and the view it must fit, or null when no dialog is open. */
const openDialog = extract((state) => {
    const dialog = state.window.game?.dialog;
    if (dialog === undefined || !dialog.isOpen) return null;
    return dialog.restingFrame;
}).setStateKeyBehavior("excluded");

/**
 * An open dialog fits the window: a tall card (the import cards' tables, four
 * buttons) shrinks instead of pushing its hold-to-confirm button off screen.
 */
export const dialogsFitTheWindow = always(() => {
    const frame = openDialog.current;
    if (frame === null) return true;
    return (
        frame.left >= -FIT_TOLERANCE_PX &&
        frame.top >= -FIT_TOLERANCE_PX &&
        frame.right <= frame.viewWidth + FIT_TOLERANCE_PX &&
        frame.bottom <= frame.viewHeight + FIT_TOLERANCE_PX
    );
});

/** The open Local rankings card's resting frame, or null when it is closed or not built yet. */
const openRankings = extract((state) => {
    const rankings = state.window.game?.rankingsOverlay.current;
    if (rankings === null || rankings === undefined || !rankings.isOpen) return null;
    return rankings.restingFrame;
}).setStateKeyBehavior("excluded");

/** Local rankings fits the window: many users scroll inside the card instead of growing it past the bottom. */
export const rankingsFitTheWindow = always(() => {
    const frame = openRankings.current;
    if (frame === null) return true;
    return (
        frame.left >= -FIT_TOLERANCE_PX &&
        frame.top >= -FIT_TOLERANCE_PX &&
        frame.right <= frame.viewWidth + FIT_TOLERANCE_PX &&
        frame.bottom <= frame.viewHeight + FIT_TOLERANCE_PX
    );
});

// ---------------------------------------------------------------------------
// Pointer: anywhere on the canvas
// ---------------------------------------------------------------------------

/** Fractions of the canvas a drag may start from, along each axis. */
const DRAG_START_FRACTIONS = [0.2, 0.5, 0.8];
/** How far a drag travels, as a fraction of the canvas along its axis. */
const DRAG_LENGTH_FRACTION = 0.25;
/** Pointer moves per drag: few is a flick, many is a slow, careful drag. */
const DRAG_STEPS: [number, number] = [2, 30];
/** Pause between a drag's moves, in ms. */
const DRAG_STEP_DELAY_MS: [number, number] = [0, 30];
/** Wheel travel per scroll, in pixels, either direction. */
const WHEEL_DELTA_PX = 600;
/**
 * Relative odds of each pointer action. Clicks press the buttons, which is
 * where most of the game's behaviour hangs; hovers, wheels and drags mostly
 * move things.
 */
const POINTER_WEIGHTS = { click: 8, hover: 2, scroll: 2, drag: 2 };

/** Whole-pixel edges of the canvas, all inside it. */
interface CanvasBounds {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

/** The canvas's rectangle as whole pixels inside it. */
function canvasBounds(): CanvasBounds | null {
    const rect = canvas.current;
    if (rect === null) return null;
    return {
        left: Math.ceil(rect.left),
        top: Math.ceil(rect.top),
        right: Math.floor(rect.right) - 1,
        bottom: Math.floor(rect.bottom) - 1,
    };
}

/**
 * Drags from a 3×3 grid of starting points in each of four directions,
 * stopping at the canvas edge. A drag takes exact points, not ranges, so the
 * grid stands in for them.
 */
function canvasDrags(bounds: CanvasBounds): ActionTemplate[] {
    const width = bounds.right - bounds.left;
    const height = bounds.bottom - bounds.top;
    const directions = [
        { x: DRAG_LENGTH_FRACTION * width, y: 0 },
        { x: -DRAG_LENGTH_FRACTION * width, y: 0 },
        { x: 0, y: DRAG_LENGTH_FRACTION * height },
        { x: 0, y: -DRAG_LENGTH_FRACTION * height },
    ];
    return DRAG_START_FRACTIONS.flatMap((fractionX) =>
        DRAG_START_FRACTIONS.flatMap((fractionY) => {
            const from = { x: bounds.left + fractionX * width, y: bounds.top + fractionY * height };
            return directions.map((direction) => ({
                MouseDrag: {
                    from,
                    to: {
                        x: Math.min(Math.max(from.x + direction.x, bounds.left), bounds.right),
                        y: Math.min(Math.max(from.y + direction.y, bounds.top), bounds.bottom),
                    },
                    steps: DRAG_STEPS,
                    delayMillis: DRAG_STEP_DELAY_MS,
                },
            }));
        })
    );
}

/** Clicks, hovers, wheel scrolls and drags anywhere on the canvas. */
const canvasPointer = actions(() => {
    const rect = canvas.current;
    const bounds = canvasBounds();
    if (rect === null || bounds === null) return [];
    const point: Point<[number, number]> = { x: [bounds.left, bounds.right], y: [bounds.top, bounds.bottom] };
    return weighted([
        [POINTER_WEIGHTS.click, { Click: { fingerprint: rect.fingerprint, point } }],
        [POINTER_WEIGHTS.hover, { Hover: { fingerprint: rect.fingerprint, point } }],
        [POINTER_WEIGHTS.scroll, { Scroll: { origin: point, delta: { x: 0, y: [-WHEEL_DELTA_PX, WHEEL_DELTA_PX] } } }],
        [POINTER_WEIGHTS.drag, actions(() => canvasDrags(bounds))],
    ]).generate();
});

// ---------------------------------------------------------------------------
// Keyboard: the keys the game binds
// ---------------------------------------------------------------------------

/** First legacy `keyCode` of the function keys: F1 is 112. */
const FUNCTION_KEY_CODE_BEFORE_F1 = 111;

/**
 * Legacy `KeyboardEvent.keyCode` of the non-letter, non-F keys the bindings
 * use. Bombadil's PressKey takes key codes, the bindings use
 * `KeyboardEvent.code` names. Values from the UI Events KeyboardEvent code
 * tables (https://developer.mozilla.org/docs/Web/API/KeyboardEvent/keyCode).
 */
const KEY_CODES: Readonly<Record<string, number>> = {
    Backquote: 192,
    Backspace: 8,
    Delete: 46,
    End: 35,
    Enter: 13,
    Equal: 187,
    Escape: 27,
    Home: 36,
    Minus: 189,
    PageDown: 34,
    PageUp: 33,
    Space: 32,
    Tab: 9,
    ArrowLeft: 37,
    ArrowUp: 38,
    ArrowRight: 39,
    ArrowDown: 40,
};

/** The legacy key code of a `KeyboardEvent.code`, or null for one PressKey can't send. */
function keyCodeOf(code: string): number | null {
    const letter = /^Key([A-Z])$/.exec(code)?.[1];
    if (letter !== undefined) return letter.charCodeAt(0);
    const functionKey = /^F(\d{1,2})$/.exec(code)?.[1];
    if (functionKey !== undefined) return FUNCTION_KEY_CODE_BEFORE_F1 + Number(functionKey);
    return KEY_CODES[code] ?? null;
}

/**
 * A binding like "Ctrl+Shift+KeyS" as a PressKey. Mouse buttons, media keys
 * and the numpad have no key code here: those bindings are skipped.
 */
function pressKeyOf(binding: string): ActionTemplate | null {
    const parts = binding.split("+");
    const code = parts.at(-1);
    const keyCode = code === undefined ? null : keyCodeOf(code);
    if (keyCode === null) return null;
    return {
        PressKey: {
            code: keyCode,
            ctrl: parts.includes("Ctrl"),
            shift: parts.includes("Shift"),
            alt: parts.includes("Alt"),
        },
    };
}

/** Presses any key the game binds right now. */
const boundKeys = actions(() => liveBindings.current.flatMap((binding) => pressKeyOf(binding) ?? []));

// ---------------------------------------------------------------------------
// Everything a player does
// ---------------------------------------------------------------------------

/**
 * Relative odds of each kind of input. A reload checks that the game comes
 * back from whatever it stored, but restarts at the intro, so it stays rare.
 */
const INPUT_WEIGHTS = { pointer: 20, keys: 12, wait: 2, reload: 1 };

/** The pointer, the keyboard, a pause, or a reload once the game is up. */
export const playerInput = weighted([
    [INPUT_WEIGHTS.pointer, canvasPointer],
    [INPUT_WEIGHTS.keys, boundKeys],
    [INPUT_WEIGHTS.wait, waitOnce],
    [INPUT_WEIGHTS.reload, reload.when(booted)],
]);
