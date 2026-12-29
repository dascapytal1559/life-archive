// The registry judging the modules' page halves in the order the server granted their claims (PageSettings'
// claimOrder; server/modules/claims.ts's claimOrder), not the ids' order: a made-up module kept beside the checkout,
// whose id comes first, claims the page a module of the checkout holds, and loses it here as it does on the
// server. Its modules are made up, so it names no module.

import { describe, expect, it, vi } from "vitest";
import { pageHalfOutcomes, type ModuleViewer } from "../modules.ts";
import { ASPECTS, VIEWS } from "./registry.ts";

/**
 * The made-up page halves, as the page loaded them, in the ids' order: the allotment's, kept beside the checkout,
 * claiming the page "plot"; and the orchard's, part of the checkout, whose page "plot" is. The server granted the
 * orchard's claims first.
 */
const store = vi.hoisted(() => {
  const aspect = (key: string, label: string) => ({ key, label, blurb: "", icon: "events" as const });
  const view = (key: string, aspects: string[], section = key) => ({ key, label: key, aspects, section, blurb: "", component: () => null });
  const loaded = [
    { id: "allotment", viewer: { aspects: [aspect("plot", "Allotment")], views: [view("allotment-rows", ["plot"], "rows")] } },
    { id: "orchard", viewer: { aspects: [aspect("plot", "Orchard")], views: [view("orchard-pears", ["plot"], "pears")] } },
  ];
  return { loaded, kept: null as unknown };
});
await vi.hoisted(async () => {
  const { pageSettings, setPageSettings } = await import("../pageSettings.ts");
  setPageSettings({
    ...pageSettings(),
    modules: { allotment: true, orchard: true },
    menuPages: { allotment: [{ key: "plot" }], orchard: [{ key: "plot" }] },
    moduleNames: { allotment: "Allotment", orchard: "Orchard" },
    claimOrder: ["orchard", "allotment"],
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
vi.mock("../modules.ts", async (original) => ({
  ...(await original<typeof import("../modules.ts")>()),
  loadedModuleViewers: () => store.loaded,
  moduleViewers: () => store.kept ?? store.loaded,
  keepModuleViewers: (judged: unknown) => void (store.kept = judged),
}));

describe("the registry, judging the page halves in the order the server granted the modules' claims", () => {
  it("keeps the page with the module that held it first, whatever the ids' order: the one kept beside is left out, saying who holds it", () => {
    expect(ASPECTS.filter((a) => a.key === "plot").map((a) => a.label)).toEqual(["Orchard"]);
    expect(VIEWS.filter((v) => v.aspects.includes("plot")).map((v) => v.key)).toEqual(["orchard-pears"]);
    expect(pageHalfOutcomes(store.kept as readonly ModuleViewer[])).toEqual({
      allotment: { state: "refused", sentence: "Allotment's page is not shown: it claims the page plot, which Orchard holds.", refusal: "module" },
      orchard: { state: "loaded" },
    });
  });
});
