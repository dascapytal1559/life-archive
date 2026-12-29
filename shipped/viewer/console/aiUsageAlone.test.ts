// The console's registry with AI usage's page half alone beside the core's, as its own demo has it, and a published AI
// usage would: no other module's page. Until 19 November 2026 its one view, Usage, was a tab on the core's Events page;
// since then it has a page of its own (the captain: "AI usage should be its own module as well. Meaning it gets its own
// page"), which leans on no other module's: the console takes it whole, its page is in the rail, Events keeps the
// core's own tabs alone. With every module on it is
// registry.test.ts's; Rituals' page alone is ritualsAlone.test.ts's (the registry is read once as a file loads, so each
// module alone is a file of its own).

import { describe, expect, it, vi } from "vitest";
import { CONSOLE_PATH } from "../../../viewer/console/address.ts";
import { ASPECTS, declaredPages, pathOf, placeOf, registryProblems, VIEWS, viewsOf } from "../../../viewer/console/registry.ts";
import { moduleViewers, pageHalfOutcomes } from "../../../viewer/modules.ts";

// The registry reads the modules' page halves as it loads, as the page loads them first (viewer/main.tsx): here
// AI usage's alone, on, with every installed module's pages as the server tells the page them (their manifests').
await vi.hoisted(async () => {
  const { loadModuleViewers } = await import("../../../viewer/modules.ts");
  const { installedModules, pagesByModule } = await import("../../../server/modules/installed.ts");
  const { pageSettings, setPageSettings } = await import("../../../viewer/pageSettings.ts");
  setPageSettings({ ...pageSettings(), modules: { "ai-usage": true }, menuPages: pagesByModule(installedModules()) });
  await loadModuleViewers({ "ai-usage": true });
});

describe("AI usage's page half with no other module's beside it", () => {
  it("is taken whole: loaded, nothing left out, no notice standing in for it", () => {
    expect(moduleViewers().map(({ id }) => id)).toEqual(["ai-usage"]);
    expect(pageHalfOutcomes()).toEqual({ "ai-usage": { state: "loaded" } });
    expect(registryProblems(ASPECTS, VIEWS, declaredPages())).toEqual([]);
  });

  it("has its page in the rail between Events and the core's Modules, on Usage, with Events' own tabs alone on Events", () => {
    expect(ASPECTS.map((a) => a.key)).toEqual(["events", "ai-usage", "modules"]);
    expect(viewsOf("ai-usage").map((v) => v.label)).toEqual(["Usage"]);
    expect(viewsOf("events").map((v) => v.label)).toEqual(["Calendar", "Tables", "Sources"]);
    const home = placeOf(`${CONSOLE_PATH}/ai-usage`)!;
    expect(home.view.key).toBe("ai-usage-usage");
    expect(pathOf(home)).toBe(`${CONSOLE_PATH}/ai-usage`);
  });

  it("opens Usage at its own section, and Events' first tab at the place it had on Events", () => {
    const opens = (path: string) => placeOf(`${CONSOLE_PATH}/${path}`)?.view.key;
    expect(opens("ai-usage/usage")).toBe("ai-usage-usage");
    expect(opens("events/usage")).toBe("events-calendar");
    // Events' own places are still its own.
    expect(opens("events")).toBe("events-calendar");
    expect(opens("events/tables")).toBe("events-table");
  });
});
