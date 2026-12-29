// The registry as it loads, holding made-up page halves that claim what others hold (registry.ts with claims.ts): the
// core's page is the core's, each page key is once in the rail, a module left out is gone from every reader of the
// modules' page halves (its row content, its calendar kinds), the core's Modules page is the core's
// too, a stand-in says why where it may, the
// sentence is said on the browser's console, and what became of each page half is kept for the Modules page
// (viewer/modules.ts's pageHalfOutcomes). Its modules are made up, so it names no module.

import { describe, expect, it, vi } from "vitest";
import { pageHalfOutcomes, type ModuleViewer } from "../modules.ts";
import { calendarKindViews } from "./calendar/kindViews.ts";
import { ASPECTS, placeOf, registryProblems, VIEWS } from "./registry.ts";
import { rowContentOf } from "../rowContent.ts";

/**
 * The made-up page halves, as the page loaded them, in the ids' order: the garden's page; the meadow's, which did not
 * load; the orchard's, claiming the garden's page, with row content and a calendar kind of its own; the pond's, claiming the core's Events; and the kiln's, claiming the core's Modules. The store keeps what the registry judged, as
 * viewer/modules.ts does.
 */
const store = vi.hoisted(() => {
  const aspect = (key: string, label: string) => ({ key, label, blurb: "", icon: "events" as const });
  const view = (key: string, aspects: string[], section = key) => ({ key, label: key, aspects, section, blurb: "", component: () => null });
  const loaded = [
    { id: "garden", viewer: { aspects: [aspect("garden", "Garden")], views: [view("garden-beds", ["garden"], "beds")] } },
    { id: "meadow", failed: "made-up failure" },
    {
      id: "orchard",
      viewer: {
        aspects: [aspect("garden", "Orchard")], views: [view("orchard-pears", ["garden"], "pears")],
        content: [{ kind: "crates", label: "Show the crate", open: () => null }], calendar: [{ kind: "harvests", label: "Harvests", icon: "events" }],
      },
    },
    { id: "pond", viewer: { aspects: [aspect("events", "Pond")], views: [view("pond-fish", ["events"], "fish")] } },
    { id: "kiln", viewer: { aspects: [aspect("modules", "Kiln")], views: [view("kiln-pots", ["modules"], "pots")] } },
  ];
  return { loaded, kept: null as unknown, errors: [] as unknown[] };
});
await vi.hoisted(async () => {
  const { pageSettings, setPageSettings } = await import("../pageSettings.ts");
  setPageSettings({
    ...pageSettings(),
    modules: { garden: true, meadow: true, orchard: true, pond: true, kiln: true },
    menuPages: { garden: [{ key: "garden" }], meadow: [{ key: "meadow" }], orchard: [{ key: "garden" }], pond: [{ key: "events" }], kiln: [{ key: "modules" }] },
    moduleNames: { garden: "Garden" },
  });
  vi.spyOn(console, "error").mockImplementation((line: unknown) => void store.errors.push(line));
});
vi.mock("../modules.ts", async (original) => ({
  ...(await original<typeof import("../modules.ts")>()),
  loadedModuleViewers: () => store.loaded,
  moduleViewers: () => store.kept ?? store.loaded,
  keepModuleViewers: (judged: unknown) => void (store.kept = judged),
}));

const ORCHARD = "Orchard's page is not shown: it claims the page garden, which Garden holds.";
const POND = "Pond's page is not shown: it claims the page events, which the life archive holds.";
const KILN = "Kiln's page is not shown: it claims the page modules, which the life archive holds.";

describe("the registry, holding the modules' page halves to one owner per claim as it loads", () => {
  it("keeps the core's page and each page key once in the rail: the garden's, and the meadow's stand-in; the orchard and the pond have no entry, their pages held", () => {
    expect(ASPECTS.map((a) => [a.key, a.label, a.icon])).toEqual([["events", "Events", "events"], ["garden", "Garden", "events"], ["meadow", "Meadow", "close"], ["modules", "Modules", "module"]]);
    expect(VIEWS.filter((v) => v.aspects.includes("events")).map((v) => v.key)).toEqual(["events-calendar", "events-table", "events-sources"]);
    expect(VIEWS.some((v) => v.key === "orchard-pears" || v.key === "pond-fish" || v.key === "kiln-pots")).toBe(false);
    // The core's Modules page, held before any module's: the kiln claiming it is left out, its tab with it.
    expect(placeOf("/life-archive/modules")?.view.key).toBe("modules");
    expect(placeOf("/life-archive/modules/pots")?.view.key).toBe("modules");
    expect(registryProblems(ASPECTS, VIEWS)).toEqual([]);
  });

  it("keeps its judgement for every reader of the page halves: the modules left out draw no row content and add no calendar kind", () => {
    const kept = store.kept as readonly ModuleViewer[];
    expect(kept).toEqual([store.loaded[0], store.loaded[1], { id: "orchard", refused: ORCHARD, refusal: "module" }, { id: "pond", refused: POND, refusal: "core" }, { id: "kiln", refused: KILN, refusal: "core" }]);
    expect(placeOf("/life-archive/orchard")).toBeUndefined();
    expect(rowContentOf("crates")).toBeUndefined();
    expect(calendarKindViews().map((kind) => kind.kind)).toEqual([]);
  });

  it("says why each was left out on the browser's console, and keeps what became of each page half for the Modules page", () => {
    expect(store.errors).toEqual([ORCHARD, POND, KILN]);
    expect(pageHalfOutcomes(store.kept as readonly ModuleViewer[])).toEqual({
      garden: { state: "loaded" },
      meadow: { state: "failed", message: "made-up failure" },
      orchard: { state: "refused", sentence: ORCHARD, refusal: "module" },
      pond: { state: "refused", sentence: POND, refusal: "core" },
      kiln: { state: "refused", sentence: KILN, refusal: "core" },
    });
  });
});
