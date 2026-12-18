import { describe, expect, it } from "vitest";
import { LatestRequest } from "@/core/LatestRequest";

describe("LatestRequest", () => {
    it("aborts the previous request when a new one starts", () => {
        const requests = new LatestRequest();
        const first = requests.start();
        const second = requests.start();
        expect(first.aborted).toBe(true);
        expect(second.aborted).toBe(false);
    });

    it("cancel aborts the current request", () => {
        const requests = new LatestRequest();
        const current = requests.start();
        requests.cancel();
        expect(current.aborted).toBe(true);
    });
});
