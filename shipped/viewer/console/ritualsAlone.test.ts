// The console's registry with Rituals' page half alone beside the core's, as a published Rituals and its own demo have
// it: no Fitness, no other module's page. Until 19 November 2026 its two tabs sat on Events and on the exercise
// module's Fitness, and a view under a page that is not there is refused, a page half taken whole, so the console left
// all of Rituals out here, Daily rituals with it, and showed a notice in its place. With a page of its own it leans on
// no other module's page: the console takes it whole, and its page is in the rail. With every module on it is registry.test.ts's.

import { describe, expect, it, vi } from "vitest";
import { CONSOLE_PATH } from "../../../viewer/console/address.ts";
import { ASPECTS, aspectOf, declaredPages, pathOf, placeOf, registryProblems, VIEWS, viewsOf } from "../../../viewer/console/registry.ts";
import { moduleViewers, pageHalfOutcomes } from "../../../viewer/modules.ts";

// The registry reads the modules' page halves as it loads, as the page loads them first (viewer/main.tsx): here
// Rituals' alone, on, with every installed module's pages as the server tells the page them (their manifests').
await vi.hoisted(async () => {
  const { loadModuleViewers } = await import("../../../viewer/modules.ts");
  const { installedModules, pagesByModule } = await import("../../../server/modules/installed.ts");
  const { pageSettings, setPageSettings } = await import("../../../viewer/pageSettings.ts");
  setPageSettings({ ...pageSettings(), modules: { rituals: true }, menuPages: pagesByModule(installedModules()) });
  await loadModuleViewers({ rituals: true });
});

describe("Rituals' page half with no other module's beside it", () => {
  it("is taken whole: loaded, nothing left out, no notice standing in for it", () => {
    expect(moduleViewers().map(({ id }) => id)).toEqual(["rituals"]);
    expect(pageHalfOutcomes()).toEqual({ rituals: { state: "loaded" } });
    expect(registryProblems(ASPECTS, VIEWS, declaredPages())).toEqual([]);
  });

  it("has its page in the rail between Events and the core's Modules, on its Daily, then Weekly", () => {
    expect(ASPECTS.map((a) => a.key)).toEqual(["events", "rituals", "modules"]);
    expect(viewsOf("rituals").map((v) => v.label)).toEqual(["Daily", "Weekly"]);
    expect(viewsOf("events").map((v) => v.label)).toEqual(["Calendar", "Tables", "Sources"]);
    expect(placeOf(`${CONSOLE_PATH}/rituals`)?.view.key).toBe("rituals-daily");
    expect(pathOf(placeOf(`${CONSOLE_PATH}/rituals/weekly`)!)).toBe(`${CONSOLE_PATH}/rituals/weekly`);
  });

  it("opens its tabs at their own addresses alone: where they sat before opens nothing of theirs, Fitness not here", () => {
    expect(aspectOf("fitness")).toBeUndefined();
    const opens = (path: string) => placeOf(`${CONSOLE_PATH}/${path}`)?.view.key;
    expect(opens("rituals/daily")).toBe("rituals-daily");
    expect(opens("rituals/weekly")).toBe("rituals-habits");
    expect(opens("events/daily")).toBe("events-calendar");
    expect(opens("fitness/habits")).toBeUndefined();
  });
});
