// One owner per claim on the console's page (claims.ts): each kind of claim a module's page half can make, refused
// against the life archive's own and against an earlier module's, in its sentence; a module left out registers nothing
// at all, the modules after it are judged without it, and the menu holds each page once; a module whose page half did
// not load keeps today's stand-in; and the order claims are granted in may be told. Its modules and its core are made
// up, so it names no module.

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ViewerDefinition } from "../../sdk/viewer.ts";
import type { ModuleViewer } from "../modules.ts";
import type { MenuPage } from "../wire.ts";
import { registryFindings, registryProblems, settleViewers, type Settled, type SettleOptions } from "./claims.ts";
import { moduleStandIn, type Aspect, type View } from "./registry.ts";
import { idAsName } from "./ViewFailed.tsx";

const aspect = (key: string, extra: Partial<Aspect> = {}): Aspect => ({ key, label: idAsName(key), blurb: "", icon: "events", ...extra });
const view = (key: string, aspects: string[], section = key, extra: Partial<View> = {}): View => ({ key, label: key, aspects, section, blurb: "", component: () => null, ...extra });

/** A made-up core: its page, Events, with a Calendar at its address and Tables. */
const CORE = { aspects: [aspect("events")], views: [view("events-calendar", ["events"], "calendar"), view("events-table", ["events"], "tables")] };

/** A made-up module's page half, loaded: a page at its id with one view, unless it says otherwise. */
const loaded = (id: string, viewer: Partial<Record<keyof ViewerDefinition, unknown>> = {}): ModuleViewer => ({
  id,
  viewer: { aspects: [aspect(id)], views: [view(id, [id])], ...viewer } as ViewerDefinition,
});

/** Holds `modules` to one owner per claim over the made-up core, with each one's pages as `pages` says its manifest names them. */
const settle = (modules: readonly ModuleViewer[], options: Partial<SettleOptions> & { pages?: Record<string, readonly MenuPage[]> } = {}): Settled =>
  settleViewers(CORE, modules, { nameOf: idAsName, standIn: (id, why, how) => moduleStandIn(id, why, options.pages ?? {}, how), ...options });

/** Why the module `id` was left out; undefined for one that was not. */
const refusal = (settled: Settled, id: string) => settled.judged.find((module) => module.id === id)?.refused;
const refusalKind = (settled: Settled, id: string) => settled.judged.find((module) => module.id === id)?.refusal;

describe("a module's page half claiming what the life archive holds", () => {
  it("is left out for the page, a view and an address, each said in a sentence", () => {
    const cases: [ModuleViewer, string][] = [
      [loaded("pond", { aspects: [aspect("events")], views: [view("pond", ["events"])] }), "it claims the page events, which the life archive holds."],
      [loaded("pond", { views: [view("events-calendar", ["pond"], "pond")] }), "it claims the view events-calendar, which the life archive holds."],
      [loaded("pond", { views: [view("pond", ["pond"]), view("pond-tables", ["events"], "tables")] }), "it claims the address /life-archive/events/tables, which the life archive holds."],
      [loaded("pond", { views: [view("pond", ["pond"]), view("pond-calendar", ["events"], "calendar")] }), "it claims the address /life-archive/events/calendar, which the life archive holds."],
    ];
    for (const [module, why] of cases) {
      const settled = settle([module]);
      expect(refusal(settled, "pond"), why).toBe(`Pond's page is not shown: ${why}`);
      expect(refusalKind(settled, "pond"), why).toBe("core");
    }
  });

  it("is left out for a calendar kind with a menu under a word the calendar's address uses itself", () => {
    const kind = { kind: "view", label: "View", icon: "events", options: { label: "Which", choices: [] } };
    expect(refusal(settle([loaded("pond", { calendar: [kind] })]), "pond")).toBe("Pond's page is not shown: it claims view= in the calendar's address, which the life archive holds.");
  });
});

describe("a module's page half claiming what an earlier module holds", () => {
  it("is left out for its page, a view, an address, a table's row content or a calendar kind, the earlier one named", () => {
    const garden = loaded("garden", {
      aspects: [aspect("garden")],
      views: [view("garden-beds", ["garden"], "beds"), view("garden-tools", ["events"], "tools")],
      content: [{ kind: "tastings", label: "Show the tasting", open: () => null }],
      calendar: [{ kind: "rain", label: "Rain", icon: "events" }],
    });
    const cases: [Partial<Record<keyof ViewerDefinition, unknown>>, string][] = [
      [{ aspects: [aspect("garden")], views: [view("pond", ["garden"])] }, "it claims the page garden, which Garden holds."],
      [{ views: [view("garden-beds", ["pond"])] }, "it claims the view garden-beds, which Garden holds."],
      [{ views: [view("pond", ["pond"]), view("pond-tools", ["events"], "tools")] }, "it claims the address /life-archive/events/tools, which Garden holds."],
      [{ content: [{ kind: "tastings", label: "Show it", open: () => null }] }, "it claims what draws the tastings table's rows, which Garden holds."],
      [{ calendar: [{ kind: "rain", label: "Showers", icon: "events" }] }, "it claims the calendar kind rain, which Garden holds."],
    ];
    for (const [pond, why] of cases) {
      const settled = settle([garden, loaded("pond", pond)]);
      expect(refusal(settled, "pond"), why).toBe(`Pond's page is not shown: ${why}`);
      expect(settled.judged[0], why).toBe(garden);
    }
  });

  it("registers nothing at all of the module left out: its pages, views, row content, calendar kinds, people and icons stay out, and only its stand-in shows", () => {
    const pond = loaded("pond", {
      aspects: [aspect("garden"), aspect("pond")],
      views: [view("pond", ["pond"]), view("pond-garden", ["garden"], "pond")],
      content: [{ kind: "ripples", label: "Show the ripples", open: () => null }],
      calendar: [{ kind: "frogs", label: "Frogs", icon: "events" }],
      person: { open: () => {}, title: "Open them" },
      tableIcons: { ripples: "film" },
      saved: () => {},
    });
    const settled = settle([loaded("garden"), pond], { pages: { garden: [{ key: "garden" }], pond: [{ key: "garden" }, { key: "pond" }] } });
    expect(settled.judged[1]).toEqual({ id: "pond", refused: "Pond's page is not shown: it claims the page garden, which Garden holds.", refusal: "module" });
    // The stand-in at the one page of its manifest nobody else holds, with the ✕ icon, saying why; nothing else of it.
    const shown = settled.shown.find(({ id }) => id === "pond")!.viewer;
    expect(shown.aspects.map((a) => [a.key, a.icon, a.blurb])).toEqual([["pond", "close", `The ${idAsName("pond")} module's page is not shown.`]]);
    expect(shown.views.map((v) => [v.key, v.aspects, v.section])).toEqual([["pond-failed", ["pond"], "pond-failed"]]);
    expect(Object.keys(shown)).toEqual(["aspects", "views"]);
    const page = renderToStaticMarkup(<>{shown.views[0]!.component({ aspect: shown.aspects[0]! })}</>);
    expect(page).toContain(`The ${idAsName("pond")} module&#x27;s page is not shown`);
    expect(page).toContain("Pond&#x27;s page is not shown: it claims the page garden, which Garden holds.");
  });

  it("judges the modules after it without it: a third module claiming what only the one left out had is kept", () => {
    const orchard = loaded("orchard", { aspects: [aspect("garden")], views: [view("orchard-pears", ["garden"], "pears")] });
    const pond = loaded("pond", { views: [view("pond", ["pond"]), view("orchard-pears", ["pond"], "pears")] });
    const settled = settle([loaded("garden"), orchard, pond]);
    expect(refusal(settled, "orchard")).toBe("Orchard's page is not shown: it claims the page garden, which Garden holds.");
    expect(settled.judged[2]).toBe(pond);
  });

  it("holds each page in the menu once: a module left out whose every page another holds has no entry, its sentence kept", () => {
    const orchard = loaded("orchard", { aspects: [aspect("garden")], views: [view("orchard", ["garden"])] });
    const settled = settle([loaded("garden"), orchard], { pages: { garden: [{ key: "garden" }], orchard: [{ key: "garden" }] } });
    expect(settled.shown.map(({ id }) => id)).toEqual(["garden"]);
    const keys = settled.shown.flatMap(({ viewer }) => viewer.aspects.map((a) => a.key));
    expect(keys).toEqual([...new Set(keys)]);
    expect(refusal(settled, "orchard")).toBe("Orchard's page is not shown: it claims the page garden, which Garden holds.");
  });

  it("is left out for what the console cannot take, never stopping it: a tab under no page, its pages not its manifest's, a declaration of the wrong shape", () => {
    const lost = settle([loaded("pond", { views: [view("pond", ["pond"]), view("pond-lost", ["nowhere"])] })]);
    expect(refusal(lost, "pond")).toBe("Pond's page is not shown: the console cannot take what its viewer.tsx declares (view pond-lost: no aspect nowhere).");
    expect(refusalKind(lost, "pond")).toBe("declares");
    expect(refusal(settle([loaded("pond")], { pages: { pond: [{ key: "lake" }] } }), "pond")).toBe(
      "Pond's page is not shown: the console cannot take what its viewer.tsx declares (module pond: its viewer.tsx has the page pond, which its package.json's lifeArchive.pages does not name).",
    );
    const shapeless = settle([loaded("pond", { aspects: [{ key: "pond" }] }), loaded("garden", { content: "tastings" })]);
    expect(refusal(shapeless, "pond")).toBe(`Pond's page is not shown: the console cannot take what its viewer.tsx declares (an aspect is not of an aspect's shape (a key, a label, an icon): "pond").`);
    expect(refusal(shapeless, "garden")).toBe("Garden's page is not shown: the console cannot take what its viewer.tsx declares (its content is not a list, each with a kind).");
  });

  it("is left out, never stopping the console, for an icon it leaves out or brings malformed: a page's, a calendar kind's, a table's", () => {
    const kind = (icon: unknown) => ({ kind: "pond", label: "Pond", one: "dip", many: "dips", icon });
    const iconless = settle([
      loaded("pond", { aspects: [{ key: "pond", label: "Pond", blurb: "" }] }),
      loaded("garden", { calendar: [kind({ colour: "green" })] }),
      loaded("orchard", { tableIcons: { trees: null } }),
      loaded("shed", { aspects: [aspect("shed", { icon: { path: "M4 4h16v16H4z" } })], calendar: [kind("film"), { ...kind({ viewBox: "0 0 32 32", body: null }), kind: "shed" }], tableIcons: { tools: "book" } }),
    ]);
    expect(refusal(iconless, "pond")).toBe(`Pond's page is not shown: the console cannot take what its viewer.tsx declares (an aspect is not of an aspect's shape (a key, a label, an icon): "pond").`);
    expect(refusal(iconless, "garden")).toBe("Garden's page is not shown: the console cannot take what its viewer.tsx declares (its calendar kind pond has no icon (a name or a drawing)).");
    expect(refusal(iconless, "orchard")).toBe("Orchard's page is not shown: the console cannot take what its viewer.tsx declares (its table icons are not icons (a name or a drawing) by tables).");
    expect(refusal(iconless, "shed")).toBeUndefined();
  });

  it("names the holder as its manifest names it, and says a name ending in s as English does", () => {
    const names: Record<string, string> = { garden: "Kitchen garden", pond: "Ponds" };
    const settled = settle([loaded("garden"), loaded("pond", { aspects: [aspect("garden")], views: [view("pond", ["garden"])] })], { nameOf: (id) => names[id] ?? idAsName(id) });
    expect(refusal(settled, "pond")).toBe("Ponds' page is not shown: it claims the page garden, which Kitchen garden holds.");
  });
});

describe("a module whose page half did not load", () => {
  it("keeps today's stand-in, at the pages its manifest names, saying why it did not load", () => {
    const settled = settle([{ id: "shed", failed: "made-up failure" }], { pages: { shed: [{ key: "shed" }] } });
    expect(settled.judged).toEqual([{ id: "shed", failed: "made-up failure" }]);
    const shown = settled.shown[0]!.viewer;
    expect(shown.aspects.map((a) => [a.key, a.icon, a.blurb])).toEqual([["shed", "close", `The ${idAsName("shed")} module's page did not load.`]]);
    expect(renderToStaticMarkup(<>{shown.views[0]!.component({ aspect: shown.aspects[0]! })}</>)).toContain("made-up failure");
  });

  it("holds the pages its manifest names in its place, as the module would: a later one claiming one is left out", () => {
    const settled = settle([{ id: "shed", failed: "made-up failure" }, loaded("lattice", { aspects: [aspect("shed")], views: [view("lattice", ["shed"])] })], { pages: { shed: [{ key: "shed" }] } });
    expect(refusal(settled, "lattice")).toBe("Lattice's page is not shown: it claims the page shed, which Shed holds.");
    // The lattice's own stand-in is at its id, its manifest saying nothing of its pages.
    expect(settled.shown.map(({ id, viewer }) => [id, viewer.aspects.map((a) => a.key)])).toEqual([["shed", ["shed"]], ["lattice", ["lattice"]]]);
  });

  it("yields a page an earlier module holds: its stand-in has no entry there", () => {
    const settled = settle([loaded("garden"), { id: "shed", failed: "made-up failure" }], { pages: { garden: [{ key: "garden" }], shed: [{ key: "garden" }] } });
    expect(settled.judged.map((module) => module.refused)).toEqual([undefined, undefined]);
    expect(settled.shown.map(({ id }) => id)).toEqual(["garden"]);
  });
});

describe("the order claims are granted in", () => {
  it("is the modules' as given, unless told: told another, the earlier there holds what both claim, and what is shown keeps the modules' order", () => {
    const modules = [loaded("garden"), loaded("orchard", { aspects: [aspect("garden")], views: [view("orchard", ["garden"])] })];
    expect(refusal(settle(modules), "orchard")).toBe("Orchard's page is not shown: it claims the page garden, which Garden holds.");
    const told = settle(modules, { order: ["orchard", "garden"] });
    expect(refusal(told, "garden")).toBe("Garden's page is not shown: it claims the page garden, which Orchard holds.");
    expect(told.judged.map(({ id }) => id)).toEqual(["garden", "orchard"]);
  });
});

describe("what is wrong with a registry", () => {
  it("is found on the later of two parts meeting on one claim, the earlier the holder; within one part, it is that part's own", () => {
    const parts = [
      { owner: null, ...CORE },
      { owner: "garden", aspects: [aspect("garden")], views: [view("garden", ["garden"])] },
      { owner: "pond", aspects: [aspect("garden")], views: [view("pond", ["garden"])] },
    ];
    expect(registryFindings(parts)).toEqual([{ part: 2, line: "aspect garden: two aspects have this key", claim: { kind: "page", name: "garden" }, holder: 1 }]);
    expect(registryFindings([{ owner: "pond", aspects: [aspect("pond"), aspect("pond")], views: [view("pond", ["pond"])] }])).toEqual([{ part: 0, line: "aspect pond: two aspects have this key" }]);
  });
});
