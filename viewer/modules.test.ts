// What viewer/modules.ts keeps of the modules' page halves: as they were loaded until the registry judges them, then
// the registry's judgement, which must be of the same modules; and what became of each page half, for the Modules page.
// It loads no module's page half (none is said to be on), so it names no module; Vite's own loading of them is
// server/vite.test.ts's.

import { describe, expect, it } from "vitest";
import { keepModuleViewers, loadedModuleViewers, loadModuleViewers, moduleViewers, pageHalfOutcomes, type ModuleViewer } from "./modules.ts";

describe("the modules' page halves, kept", () => {
  it("are as loaded until the registry keeps its judgement, which must be of the modules loaded, and are loaded afresh with none kept", async () => {
    await loadModuleViewers({});
    expect(moduleViewers()).toEqual([]);
    expect(() => keepModuleViewers([{ id: "garden", refused: "made-up sentence", refusal: "module" }])).toThrow("the registry judged the modules garden, and the page loaded ");
    const judged: ModuleViewer[] = [];
    keepModuleViewers(judged);
    expect(moduleViewers()).toBe(judged);
    expect(loadedModuleViewers()).not.toBe(judged);
    await loadModuleViewers({});
    expect(moduleViewers()).toBe(loadedModuleViewers());
  });

  it("say what became of each: loaded, failed to load with the error's message, or left out with the sentence", () => {
    const modules: ModuleViewer[] = [
      { id: "garden", viewer: { aspects: [], views: [] } },
      { id: "meadow", failed: "made-up failure" },
      { id: "pond", refused: "Pond's page is not shown: it claims the page garden, which Garden holds.", refusal: "module" },
    ];
    expect(pageHalfOutcomes(modules)).toEqual({
      garden: { state: "loaded" },
      meadow: { state: "failed", message: "made-up failure" },
      pond: { state: "refused", sentence: "Pond's page is not shown: it claims the page garden, which Garden holds.", refusal: "module" },
    });
  });
});
