import { afterEach, describe, expect, it, vi } from "vitest";
import { isRecord } from "@/core/typeHelpers";
import { SafeStorage } from "@/storage/safeStorage";
import { memoryStorage } from "./memoryStorage";

function quotaExceeded(): never {
    throw new DOMException("quota exceeded", "QuotaExceededError");
}

/** Firefox with storage disabled and blocked third-party frames throw on the property access itself. */
function securityError(): never {
    throw new DOMException("access denied", "SecurityError");
}

const isNumberList = (raw: unknown): number[] | null =>
    Array.isArray(raw) && raw.every((entry) => typeof entry === "number") ? raw : null;

afterEach(() => {
    vi.restoreAllMocks();
});

describe("SafeStorage with a working native store", () => {
    it("round-trips strings and removes them", () => {
        const native = memoryStorage();
        const storage = new SafeStorage(() => native);
        storage.setItem("kosu.key", "value");
        expect(storage.getItem("kosu.key")).toBe("value");
        expect(native.getItem("kosu.key")).toBe("value");
        storage.removeItem("kosu.key");
        expect(storage.getItem("kosu.key")).toBeNull();
        expect(storage.isPersistent()).toBe(true);
    });

    it("leaves no probe key behind and lists every other key", () => {
        const native = memoryStorage();
        native.setItem("old", "1");
        const storage = new SafeStorage(() => native);
        storage.setItem("new", "2");
        expect(storage.keys().toSorted()).toEqual(["new", "old"]);
        expect(native.length).toBe(2);
    });

    it("parses JSON through the validator, falling back when missing, corrupt or rejected", () => {
        const native = memoryStorage();
        const storage = new SafeStorage(() => native);
        expect(storage.getJson("list", [0], isNumberList)).toEqual([0]);
        storage.setJson("list", [1, 2]);
        expect(storage.getJson("list", [0], isNumberList)).toEqual([1, 2]);
        storage.setItem("list", "{not json");
        expect(storage.getJson("list", [0], isNumberList)).toEqual([0]);
        storage.setJson("list", ["one"]);
        expect(storage.getJson("list", [0], isNumberList)).toEqual([0]);
    });

    it("warns instead of throwing when a value can't be serialised", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const native = memoryStorage();
        const storage = new SafeStorage(() => native);
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        storage.setJson("cyclic", cyclic);
        expect(storage.getItem("cyclic")).toBeNull();
        expect(warn).toHaveBeenCalledOnce();
    });
});

describe("SafeStorage without a usable native store", () => {
    it("keeps values in memory when the property access throws", () => {
        const storage = new SafeStorage(securityError);
        storage.setJson("settings", { dim: 70 });
        expect(storage.getJson("settings", null, (raw) => (isRecord(raw) ? raw : null))).toEqual({ dim: 70 });
        expect(storage.keys()).toEqual(["settings"]);
        expect(storage.isPersistent()).toBe(false);
    });

    it("treats a store whose writes don't stick as missing", () => {
        const native = memoryStorage({}, { setItem: () => undefined });
        const storage = new SafeStorage(() => native);
        storage.setItem("key", "value");
        expect(storage.getItem("key")).toBe("value");
        expect(storage.isPersistent()).toBe(false);
    });

    it("probes once, not on every access", () => {
        const source = vi.fn(securityError);
        const storage = new SafeStorage(source);
        storage.getItem("a");
        storage.setItem("b", "1");
        storage.keys();
        expect(source).toHaveBeenCalledOnce();
    });
});

describe("SafeStorage when a write is refused mid-session", () => {
    it("overlays the refused value, warns once and fires degraded once", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        let refuseWrites = false;
        const native = memoryStorage();
        const nativeSetItem = native.setItem.bind(native);
        native.setItem = (key, value) => (refuseWrites ? quotaExceeded() : nativeSetItem(key, value));
        const storage = new SafeStorage(() => native);
        const degraded = vi.fn();
        storage.degraded.add(degraded);

        storage.setItem("score", "1");
        refuseWrites = true;
        storage.setItem("score", "2");
        storage.setItem("other", "3");

        // the overlay wins over the stale native value
        expect(storage.getItem("score")).toBe("2");
        expect(native.getItem("score")).toBe("1");
        expect(storage.getItem("other")).toBe("3");
        expect(storage.isPersistent()).toBe(false);
        expect(degraded).toHaveBeenCalledOnce();
        expect(warn).toHaveBeenCalledOnce();

        // a later accepted write clears the overlay for that key
        refuseWrites = false;
        storage.setItem("score", "4");
        expect(native.getItem("score")).toBe("4");
        expect(storage.getItem("score")).toBe("4");
    });
});
