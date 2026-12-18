import { describe, expect, it } from "vitest";
import { NotificationManager } from "@/overlays/notifications/Notifications";
import { ToastTray } from "@/overlays/notifications/ToastTray";

describe("ToastTray", () => {
    it("stops listening to the notification manager when destroyed", () => {
        const manager = new NotificationManager();
        const tray = new ToastTray(manager);
        expect(manager.posted.count).toBe(1);
        expect(manager.panelOpen.changed.count).toBe(1);

        tray.destroy();
        expect(manager.posted.count).toBe(0);
        expect(manager.panelOpen.changed.count).toBe(0);
    });
});
