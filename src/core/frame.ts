import type { Container } from "pixi.js";
import { Signal } from "@/core/Signal";

/**
 * Global per-frame tick for components (dt in ms, clamped), emitted by the
 * App after its root update (`App.frame`) and before rendering. Components
 * subscribe through UIComponent.onFrame so the subscription dies with the
 * component.
 */
export const frame = new Signal<[dt: number]>();

/** Monotonic frame counter, handy for once-per-frame caches. */
export const frameStats = { count: 0, time: 0 };

/** The Pixi stage, registered by the App, used for on-screen checks. */
export const scene: { stage: Container | null } = { stage: null };
