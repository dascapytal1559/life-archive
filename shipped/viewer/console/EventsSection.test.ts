// The Events page's list of tables with the modules this repository ships, every one loaded and on: what a shipped
// module's tables are listed under, by its page's name (the exercise module's under Fitness). How a module is named
// there is the core's viewer/console/EventsSection.test.ts's, on made-up modules.

import { describe, expect, it, vi } from "vitest";
import { moduleName } from "../../../viewer/console/EventsSection.tsx";

// moduleName reads the modules' page halves, as the page loads them before the console (viewer/main.tsx): every one, on.
await vi.hoisted(async () => {
  const { installedViewers, loadModuleViewers } = await import("../../../viewer/modules.ts");
  await loadModuleViewers(Object.fromEntries(installedViewers().map((id) => [id, true])));
});

describe("A table's module, on the list of tables", () => {
  it("is named by its page: the exercise module's, Fitness", () => {
    expect(moduleName("exercise")).toBe("Fitness");
  });
});
