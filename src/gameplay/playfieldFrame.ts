import { PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from "@/beatmap/processing";

/** osu!'s 640×480 virtual screen, which the playfield sits in. */
const VIRTUAL_SCREEN_WIDTH = 640;
const VIRTUAL_SCREEN_HEIGHT = 480;
/** Stable nudges the playfield this many virtual-screen units below centre. */
const PLAYFIELD_DROP = 8;

export interface PlayfieldFrame {
    /** Screen pixels per osu! pixel. */
    scale: number;
    /** The playfield's top-left corner on screen. */
    x: number;
    y: number;
}

/** Where osu!'s 512×384 playfield sits on a screen: the 640×480 virtual screen fitted, the field centred in it, nudged down. */
export function playfieldFrame(screenWidth: number, screenHeight: number): PlayfieldFrame {
    const scale = Math.min(screenWidth / VIRTUAL_SCREEN_WIDTH, screenHeight / VIRTUAL_SCREEN_HEIGHT);
    return {
        scale,
        x: (screenWidth - PLAYFIELD_WIDTH * scale) / 2,
        y: (screenHeight - PLAYFIELD_HEIGHT * scale) / 2 + PLAYFIELD_DROP * scale,
    };
}
