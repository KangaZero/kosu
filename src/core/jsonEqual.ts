import { isRecord } from "@/core/typeHelpers";

/**
 * Whether two JSON-shaped values hold the same data: lists in order, records
 * by key whatever their key order, everything else by `Object.is`. Settings
 * use it to tell a real change from the same keybinds written in another
 * order.
 */
export function jsonEqual(left: unknown, right: unknown): boolean {
    if (Object.is(left, right)) return true;
    if (Array.isArray(left) || Array.isArray(right)) {
        if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
        return left.every((entry, index) => jsonEqual(entry, right[index]));
    }
    if (!isRecord(left) || !isRecord(right)) return false;
    const keys = Object.keys(left);
    if (keys.length !== Object.keys(right).length) return false;
    return keys.every((key) => Object.hasOwn(right, key) && jsonEqual(left[key], right[key]));
}
