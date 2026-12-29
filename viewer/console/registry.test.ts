// The console's registry (registry.ts): how the modules' pages are placed in the rail and their tabs on pages, theirs
// and others', how an address is read and written, a module's stand-in
// when its page does not load, and what a module switched off takes with it; and the console's look. Its modules are
// made up (madeUpModules.ts), loaded in place of what viewer/modules.ts finds, so it names no module and holds the
// same with none installed (npm run core-alone); the registry as this repository ships it is
// shipped/viewer/console/registry.test.ts's.

import { describe, expect, it, vi } from "vitest";
import { moduleViewers } from "../modules.ts";
import { CONSOLE_PATH, consolePath, isSlug, stepsOf } from "./address.ts";
import { CALENDAR_PATH } from "./calendar/calendar.ts";
import { CALENDAR_VIEW, EVENTS_PATH, eventsViews, SOURCES_VIEW, TABLE_VIEW } from "./EventsSection.tsx";
import { GARDEN_VIEWS, SHED_TOOLS } from "./madeUpModules.ts";
import { ASPECTS, aspectsOn, declaredPages, HOME, homeOf, aspectOf, moduleStandIn, pathOf, placeOf, railGroups, railOrder, registryProblems, VIEWS, viewsOf, viewsOn, type Aspect, type View } from "./registry.ts";
import { MODULES_ASPECT, MODULES_PATH } from "./modulesPaths.ts";
import { MODULES_VIEW } from "../modulesPage/ModulesSection.tsx";
import { pageSettings } from "../pageSettings.ts";
import { moduleFailed } from "./ViewFailed.tsx";
import { readThemeChoice, resolveTheme, THEME_CHOICES } from "./theme.ts";

// The registry reads the modules' page halves as it loads, as the page loads them first (viewer/main.tsx): here the
// made-up ones, on, in place of those viewer/modules.ts finds, with each one's pages as its manifest states them (as
// the server tells the page them), told before any import below.
await vi.hoisted(async () => {
  const { MADE_UP_PAGES } = await import("./madeUpModules.ts");
  const { pageSettings, setPageSettings } = await import("../pageSettings.ts");
  setPageSettings({ ...pageSettings(), menuPages: MADE_UP_PAGES });
});
vi.mock("../modules.ts", async () => {
  const { MADE_UP_MODULES } = await import("./madeUpModules.ts");
  return {
    moduleViewers: () => MADE_UP_MODULES,
    loadedModuleViewers: () => MADE_UP_MODULES,
    keepModuleViewers: () => {},
    installedViewers: () => MADE_UP_MODULES.map(({ id }) => id),
    loadModuleViewers: async () => MADE_UP_MODULES,
  };
});
const MODULE_VIEWERS = moduleViewers().map(({ id, viewer }) => ({ id, viewer: viewer! }));

/** A made-up registry: a view under two aspects, and an aspect with two views. */
const aspect = (key: string): Aspect => ({ key, label: key, blurb: "", icon: "events" });
const view = (key: string, aspects: string[], section = key): View => ({ key, label: key, aspects, section, blurb: "", component: () => null });
const TWO: Aspect[] = [aspect("pond"), aspect("events")];
const SHARED: View[] = [view("results", ["pond"]), view("workouts", ["pond", "events"]), view("messages", ["events"])];

/** Every module on, as the server tells the page of a module it loaded. */
const EVERY_MODULE = Object.fromEntries(MODULE_VIEWERS.map(({ id }) => [id, true]));

describe("the console's registry", () => {
  it("is sound: every view under an aspect it has, keys and sections unique, every aspect with a view, every module's pages as its manifest names them", () => {
    // Every module whose manifest states its pages is held to them; one that says nothing of them (a private
    // module's `"lifeArchive": true`, the meadow's) is found from its viewer.tsx alone, as it always was.
    const stated = pageSettings().menuPages ?? {};
    expect(declaredPages().map((module) => module.id)).toEqual(MODULE_VIEWERS.map((module) => module.id).filter((id) => stated[id] !== undefined));
    expect(declaredPages().map((module) => module.id)).toEqual(["beehive", "garden", "orchard", "shed"]);
    expect(registryProblems(ASPECTS, VIEWS, declaredPages())).toEqual([]);
    for (const aspect of ASPECTS) expect(viewsOf(aspect.key).length, aspect.key).toBeGreaterThan(0);
  });

  it("places each module's page in the rail by its manifest, after Events: the orchard's, the garden's, then the meadow's, whose manifest gives it no place; the shed and the beehive have none; the core's Modules after them all", () => {
    expect(ASPECTS.map((a) => a.label)).toEqual(["Events", "Orchard", "Garden", "Meadow", "Modules"]);
    expect(ASPECTS.map((a) => a.key)).toEqual(["events", "orchard", "garden", "meadow", "modules"]);
    expect(ASPECTS[2]).toBe(MODULE_VIEWERS.find((m) => m.id === "garden")!.viewer.aspects[0]);
  });

  it("holds the core's Modules page at /life-archive/modules, its one view P's, alone in the rail's second group, after his pages", () => {
    const modules = aspectOf(MODULES_ASPECT)!;
    expect([modules.key, modules.label, modules.icon]).toEqual(["modules", "Modules", "module"]);
    expect(viewsOf(MODULES_ASPECT)).toEqual([MODULES_VIEW]);
    expect(placeOf(MODULES_PATH)).toEqual({ aspect: modules, view: MODULES_VIEW });
    expect(pathOf({ aspect: modules, view: MODULES_VIEW })).toBe("/life-archive/modules");
    const { life, archive } = railGroups(ASPECTS);
    expect(archive).toEqual([modules]);
    expect(life.map((a) => a.key)).toEqual(["events", "orchard", "garden", "meadow"]);
    // A module's page is never in the second group, whatever its key's place in the list.
    expect(railGroups([modules, aspect("pond")]).life.map((a) => a.key)).toEqual(["pond"]);
  });

  it("starts without modules with Events and Modules alone in the rail: every module's switch false", () => {
    const coreOnly = { ...pageSettings(), modules: Object.fromEntries(Object.keys(EVERY_MODULE).map((id) => [id, false])) };
    expect(aspectsOn(coreOnly).map((a) => a.key)).toEqual(["events", "modules"]);
    expect(railGroups(aspectsOn(coreOnly)).life.map((a) => a.key)).toEqual(["events"]);
    expect(viewsOn(coreOnly).map((v) => v.key)).toEqual(["events-calendar", "events-table", "events-sources", "modules"]);
  });

  it("makes Events the home, at its Calendar, wherever an order of his own puts it", () => {
    expect(HOME).toBe("events");
    expect(homeOf()).toEqual({ aspect: aspectOf("events"), view: CALENDAR_VIEW });
    expect(homeOf([...ASPECTS].reverse())).toEqual({ aspect: aspectOf("events"), view: CALENDAR_VIEW });
  });

  it("names no place at an old Architecture address, as at any aspect it no longer has, so the console opens its home", () => {
    for (const path of ["/life-archive/architecture", "/life-archive/architecture/platforms", "/life-archive/architecture/privacy"]) {
      expect(placeOf(path), path).toBeUndefined();
    }
  });

  it("opens the garden's page on its Beds, then its Paths, then the shed's Pots", () => {
    const garden = aspectOf("garden")!;
    expect(viewsOf("garden").map((v) => [v.label, v.section])).toEqual([["Beds", "beds"], ["Paths", "paths"], ["Pots", "pots"]]);
    expect(placeOf("/life-archive/garden")?.view?.key).toBe("garden-beds");
    expect(pathOf({ aspect: garden, view: viewsOf("garden")[2] })).toBe("/life-archive/garden/pots");
    expect(placeOf("/life-archive/garden/pots")?.view?.key).toBe("shed-pots");
    expect(placeOf("/life-archive/garden/paths")).toEqual({ aspect: garden, view: GARDEN_VIEWS[1] });
  });

  it("places the core's Events first and each module's page by the order its manifest gives it, one with none after every ordered one, ties in the modules' order", () => {
    const made = ["garden", "orchard", "events", "pond", "shed", "compost"].map(aspect);
    const pages = { garden: [{ key: "garden" }], orchard: [{ key: "orchard", order: 3 }, { key: "pond", order: 1 }], shed: [{ key: "shed", order: 3 }], tools: [{ key: "compost", order: -1 }] };
    // Events is the home: first whatever a module says, as a page with an order below every other's would be second.
    expect(railOrder(made, pages).map((a) => a.key)).toEqual(["events", "compost", "pond", "orchard", "shed", "garden"]);
    // From a server older than the page, which told no pages: the modules' order, Events still first.
    expect(railOrder(made, {}).map((a) => a.key)).toEqual(["events", "garden", "orchard", "pond", "shed", "compost"]);
  });

  it("lets a module add a tab to another page: its view under a core aspect is that page's last tab, at its own address", () => {
    const extra: View = { key: "sample-events-tab", label: "Sample", aspects: ["events"], section: "sample", blurb: "A module's tab on the Events page.", component: () => null };
    const views = [...VIEWS, extra];
    expect(registryProblems(ASPECTS, views)).toEqual([]);
    expect(viewsOf("events", views).map((v) => v.label)).toEqual(["Calendar", "Tools", "Tables", "Sources", "Honey", "Sample"]);
    expect(placeOf("/life-archive/events/sample", ASPECTS, views)).toEqual({ aspect: aspectOf("events"), view: extra });
    expect(pathOf({ aspect: aspectOf("events")!, view: extra }, views)).toBe("/life-archive/events/sample");
    // The Events page's own address still opens its Calendar.
    expect(placeOf("/life-archive/events", ASPECTS, views)).toEqual({ aspect: aspectOf("events"), view: CALENDAR_VIEW });
  });

  it("holds the orchard's one view, filling the area, as its page's only view, so the page has no tabs", () => {
    const orchard = viewsOf("orchard");
    expect(orchard.map((v) => v.label)).toEqual(["orchard"]);
    expect(orchard[0].fill).toBe(true);
    expect(aspectOf("orchard")?.label).toBe("Orchard");
    expect(pathOf({ aspect: aspectOf("orchard")!, view: orchard[0] })).toBe("/life-archive/orchard");
  });

  it("opens nothing at an address whose page it does not have, and a page's first tab at a section it does not have", () => {
    const garden: Aspect = { ...aspect("garden"), links: () => [{ label: "Plot", blurb: "", href: () => "https://garden.example/plot/" }] };
    const aspects = [aspect("events"), garden];
    const views = [view("events-home", ["events"], "home"), view("beds", ["garden"]), view("threads", ["garden"])];
    expect(registryProblems(aspects, views)).toEqual([]);
    // A page renamed is gone from its old key: the console opens its home there.
    expect(placeOf("/life-archive/garden-project", aspects, views)).toBeUndefined();
    expect(placeOf("/life-archive/garden/threads", aspects, views)).toEqual({ aspect: garden, view: views[2] });
    // A section the aspect does not have (a tab since retired or renamed) opens its first.
    expect(placeOf("/life-archive/garden/timeline", aspects, views)).toEqual({ aspect: garden, view: views[1] });
    expect(pathOf({ aspect: garden, view: views[2]! }, views)).toBe("/life-archive/garden/threads");
    expect(garden.links!().map((l) => l.href())).toEqual(["https://garden.example/plot/"]);
  });

  it("shows Events' own three views, the Calendar first at the aspect's address, Tables and the Calendar filling the area, then Sources", () => {
    const events = viewsOf("events").filter((v) => eventsViews().includes(v));
    expect(events).toEqual([CALENDAR_VIEW, TABLE_VIEW, SOURCES_VIEW]);
    // None of the core's own is a module's tab (a module's tab on Events is its viewer.tsx's).
    expect(eventsViews().map((v) => v.section)).toEqual(["calendar", "tables", "sources"]);
    expect(eventsViews()).toEqual(expect.arrayContaining(events));
    expect([TABLE_VIEW, CALENDAR_VIEW].every((v) => v.fill)).toBe(true);
    expect(pathOf({ aspect: aspectOf("events")!, view: SOURCES_VIEW })).toBe("/life-archive/events/sources");
    expect(pathOf({ aspect: aspectOf("events")!, view: CALENDAR_VIEW })).toBe(CALENDAR_PATH);
    expect(CALENDAR_PATH).toBe("/life-archive/events");
    for (const path of [CALENDAR_PATH, `${CALENDAR_PATH}/calendar`, `${CALENDAR_PATH}/nothing`]) {
      expect(placeOf(path), path).toEqual({ aspect: aspectOf("events"), view: CALENDAR_VIEW });
    }
  });

  it("orders Events' tabs by View.order: the core's Calendar, Tables and Sources, the shed's Tools between the first two and the beehive's Honey after them", () => {
    expect(SHED_TOOLS.aspects).toEqual(["events"]);
    expect(viewsOf("events").map((v) => v.label)).toEqual(["Calendar", "Tools", "Tables", "Sources", "Honey"]);
    expect(viewsOf("events")[1]).toBe(SHED_TOOLS);
    // With no module's tab on it, Events reads Calendar, Tables, Sources.
    expect(viewsOf("events", [CALENDAR_VIEW, TABLE_VIEW, SOURCES_VIEW]).map((v) => v.label)).toEqual(["Calendar", "Tables", "Sources"]);
    expect(placeOf("/life-archive/events/tools")).toEqual({ aspect: aspectOf("events"), view: SHED_TOOLS });
    expect(pathOf({ aspect: aspectOf("events")!, view: SHED_TOOLS })).toBe("/life-archive/events/tools");
  });

  it("holds Honey, the beehive's tab on Events, after Sources at …/events/honey, and none of it with the module off", () => {
    const honey = MODULE_VIEWERS.find(({ id }) => id === "beehive")!.viewer.views.find((v) => v.section === "honey")!;
    expect(honey).toMatchObject({ key: "events-honey", label: "Honey", aspects: ["events"], order: 5 });
    expect(viewsOf("events").at(-1)).toBe(honey);
    expect(placeOf("/life-archive/events/honey")).toEqual({ aspect: aspectOf("events"), view: honey });
    expect(pathOf({ aspect: aspectOf("events")!, view: honey })).toBe("/life-archive/events/honey");
    // Switched off, its tab is nowhere, and its address opens Events' first tab, the Calendar.
    const off = { ...pageSettings(), modules: { ...EVERY_MODULE, beehive: false } };
    expect(viewsOn(off).some((v) => v.key === "events-honey")).toBe(false);
    expect(placeOf("/life-archive/events/honey", aspectsOn(off), viewsOn(off))).toEqual({ aspect: aspectOf("events"), view: CALENDAR_VIEW });
  });

  it("orders a page's tabs by View.order, a view with none after every ordered one in the registry's order, and leaves a page nobody orders as it was", () => {
    const ordered = (key: string, order?: number): View => ({ ...view(key, ["events"]), order });
    const views = [view("a", ["events"]), ordered("b", 2), view("c", ["events"]), ordered("d", 1), ordered("e", 2)];
    expect(viewsOf("events", views).map((v) => v.key)).toEqual(["d", "b", "e", "a", "c"]);
    expect(viewsOf("events", [view("a", ["events"]), view("b", ["events"])]).map((v) => v.key)).toEqual(["a", "b"]);
    // The aspect's address opens its first tab by order.
    expect(homeOf([aspect("events")], views).view.key).toBe("d");
  });

  it("calls Events' list of tables Tables, at …/events/tables; its old addresses (…/events/table, …/events/all, each kind's own view) open the Calendar", () => {
    expect(TABLE_VIEW).toMatchObject({ key: "events-table", label: "Tables", section: "tables" });
    expect(pathOf({ aspect: aspectOf("events")!, view: TABLE_VIEW })).toBe(EVENTS_PATH);
    expect(EVENTS_PATH).toBe("/life-archive/events/tables");
    const old = ["table", "all", "messages", "calls", "hangouts", "llm", "workouts"].map((section) => `/life-archive/events/${section}`);
    expect(placeOf(EVENTS_PATH)).toEqual({ aspect: aspectOf("events"), view: TABLE_VIEW });
    for (const path of old) expect(placeOf(path), path).toEqual({ aspect: aspectOf("events"), view: CALENDAR_VIEW });
  });

  it("gives the shed no page of its own: its two views are tabs on Events and the garden's page", () => {
    const shed = MODULE_VIEWERS.find(({ id }) => id === "shed")!.viewer;
    expect(shed.aspects).toEqual([]);
    expect(shed.views.map((v) => [v.label, v.aspects, v.section])).toEqual([
      ["Tools", ["events"], "tools"],
      ["Pots", ["garden"], "pots"],
    ]);
  });

  it("shows the meadow's own tabs as views under its page, in their order, the first the page's address", () => {
    const meadow = MODULE_VIEWERS.find((m) => m.id === "meadow")!.viewer;
    expect(viewsOf("meadow")).toEqual(meadow.views);
    expect(viewsOf("meadow").map((v) => v.label)).toEqual(["Flowers", "Grass"]);
    expect(placeOf("/life-archive/meadow")?.view?.label).toBe("Flowers");
    expect(placeOf("/life-archive/meadow/grass")?.view?.label).toBe("Grass");
    expect(pathOf({ aspect: aspectOf("meadow")!, view: viewsOf("meadow")[1]! })).toBe("/life-archive/meadow/grass");
    // The Grass fills the area edge to edge; the other tab keeps the console's column.
    expect(viewsOf("meadow").filter((v) => v.fill).map((v) => v.label)).toEqual(["Grass"]);
  });

  it("lets a view sit under several aspects, and an aspect hold several views", () => {
    expect(registryProblems(TWO, SHARED)).toEqual([]);
    expect(viewsOf("pond", SHARED).map((v) => v.key)).toEqual(["results", "workouts"]);
    expect(viewsOf("events", SHARED).map((v) => v.key)).toEqual(["workouts", "messages"]);
    expect(placeOf(`${CONSOLE_PATH}/events/workouts`, TWO, SHARED)).toEqual({ aspect: TWO[1], view: SHARED[1] });
    expect(placeOf(`${CONSOLE_PATH}/pond/workouts`, TWO, SHARED)).toEqual({ aspect: TWO[0], view: SHARED[1] });
  });

  it("says where a module's two declarations of its pages disagree: its viewer.tsx's aspects and its manifest's pages", () => {
    const aspects = [aspect("events"), aspect("garden"), aspect("orchard")];
    const views = [view("home", ["events"]), view("beds", ["garden"]), view("trees", ["orchard"])];
    expect(registryProblems(aspects, views, [{ id: "garden", viewer: ["garden", "orchard"], manifest: ["orchard", "garden"] }, { id: "shed", viewer: [], manifest: [] }])).toEqual([]);
    expect(registryProblems(aspects, views, [{ id: "garden", viewer: ["garden", "orchard"], manifest: ["garden", "pond"] }])).toEqual([
      "module garden: its viewer.tsx has the page orchard, which its package.json's lifeArchive.pages does not name",
      "module garden: its package.json's lifeArchive.pages names the page pond, which its viewer.tsx does not have",
    ]);
    // From a server that told the page no module's pages, there is nothing to hold them to.
    expect(declaredPages({ ...pageSettings(), menuPages: undefined })).toEqual([]);
  });

  it("says what is wrong with a registry", () => {
    const problems = registryProblems(
      [aspect("pond"), aspect("pond"), aspect("not a slug"), aspect("empty")],
      [view("a", ["pond"], "x"), view("a", ["pond"], "x"), view("b", []), view("c", ["gone"]), view("d", ["pond"], "bad slug")],
    );
    expect(problems).toEqual([
      "aspect pond: two aspects have this key",
      'aspect "not a slug": its key is not a slug (lowercase words joined by dashes)',
      "aspect not a slug: no view sits under it",
      "aspect empty: no view sits under it",
      "view a: two views have this key",
      "view a: another view is already at pond/x",
      "view b: under no aspect",
      "view c: no aspect gone",
      'view d: its section "bad slug" is not a slug',
    ]);
  });
});

describe("the console's addresses", () => {
  it("are the console, an aspect a step below and a view a step below that", () => {
    expect(CONSOLE_PATH).toBe("/life-archive");
    expect(consolePath()).toBe("/life-archive");
    expect(consolePath("pond")).toBe("/life-archive/pond");
    expect(consolePath("pond", "records")).toBe("/life-archive/pond/records");
    expect(stepsOf("/life-archive")).toEqual(["", ""]);
    expect(stepsOf("/life-archive/")).toEqual(["", ""]);
    expect(stepsOf("/life-archive/pond")).toEqual(["pond", ""]);
    expect(stepsOf("/life-archive/pond/records/")).toEqual(["pond", "records"]);
    for (const slug of ["pond", "kitchen-garden", "all", "a1"]) expect(isSlug(slug), slug).toBe(true);
    for (const slug of ["", "Pond", "kitchen garden", "-a", "a-", "a--b", "a/b"]) expect(isSlug(slug), slug).toBe(false);
  });

  it("read every place back as they write it, an aspect's first view as the aspect itself", () => {
    expect(placeOf(consolePath())).toBeUndefined();
    for (const aspect of ASPECTS) {
      const [first, ...rest] = viewsOf(aspect.key);
      expect(pathOf({ aspect, view: first })).toBe(consolePath(aspect.key));
      expect(placeOf(consolePath(aspect.key))).toEqual({ aspect, view: first });
      expect(placeOf(consolePath(aspect.key, first.section))).toEqual({ aspect, view: first });
      for (const view of rest) {
        const path = pathOf({ aspect, view });
        expect(path).toBe(consolePath(aspect.key, view.section));
        expect(placeOf(path)).toEqual({ aspect, view });
      }
    }
  });

  it("name no place (the home) for an aspect they do not know, and an aspect's first view for a section it has not", () => {
    expect(placeOf(`${CONSOLE_PATH}/nothing`)).toBeUndefined();
    expect(placeOf(`${CONSOLE_PATH}/nothing/at-all`)).toBeUndefined();
    expect(placeOf(`${CONSOLE_PATH}/garden/gone`)).toEqual({ aspect: aspectOf("garden"), view: viewsOf("garden")[0] });
    expect(placeOf(`${CONSOLE_PATH}/garden/paths/deeper`)).toEqual({ aspect: aspectOf("garden"), view: viewsOf("garden").find((v) => v.section === "paths") });
    // The first slice's names, since renamed.
    expect(placeOf(`${CONSOLE_PATH}/social`)).toBeUndefined();
  });
});

describe("the console's look", () => {
  it("follows the device unless chosen here, and the address's ?theme= wins", () => {
    expect(readThemeChoice(null, "")).toBe("auto");
    expect(readThemeChoice("dark", "")).toBe("dark");
    expect(readThemeChoice("odd", "")).toBe("auto");
    expect(readThemeChoice("dark", "?theme=light")).toBe("light");
    expect(readThemeChoice(null, "?theme=odd")).toBe("auto");
    expect(resolveTheme("auto", true)).toBe("dark");
    expect(resolveTheme("auto", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("offers Automatic, Light and Dark in the settings, in that order", () => {
    expect(THEME_CHOICES.map((choice) => [choice.key, choice.label])).toEqual([
      ["auto", "Automatic"],
      ["light", "Light"],
      ["dark", "Dark"],
    ]);
  });
});

describe("a module whose page did not load (viewer/modules.ts)", () => {
  it("is a page of its own at its id, its one view saying why, and the registry stays sound around it", () => {
    const failed = moduleFailed("sample-module", "made-up failure");
    const aspects = [...ASPECTS, ...failed.aspects];
    const views = [...VIEWS, ...failed.views];
    expect(registryProblems(aspects, views)).toEqual([]);
    expect(failed.aspects.map((a) => [a.key, a.label])).toEqual([["sample-module", "Sample module"]]);
    expect(placeOf("/life-archive/sample-module", aspects, views)?.view).toBe(failed.views[0]);
    // The rest of the console is as it was.
    expect(placeOf("/life-archive/events", aspects, views)?.view).toBe(CALENDAR_VIEW);
    expect(placeOf("/life-archive/garden", aspects, views)?.view?.label).toBe("Beds");
  });

  /** The registry with the module `id`'s page half as it is when it did not load: its stand-in where its views were. */
  const without = (id: string) => {
    const own = MODULE_VIEWERS.find((module) => module.id === id)!.viewer;
    const failed = moduleStandIn(id, "made-up failure");
    const aspects = [...ASPECTS.filter((a) => !own.aspects.includes(a)), ...failed.aspects];
    const views = VIEWS.flatMap((v) => (v === own.views[0] ? failed.views : own.views.includes(v) ? [] : [v]));
    return { failed, aspects, views };
  };

  it("says so at the pages the module's manifest names, as the server told them, as a tab on Events for a module that says it has none, and at its own id for one that said nothing of its pages", () => {
    const told = { garden: [{ key: "garden-beds", order: 2 }, { key: "garden-shed" }], shed: [] };
    const atPages = moduleStandIn("garden", "made-up failure", told);
    expect(atPages.aspects.map((a) => a.key)).toEqual(["garden-beds", "garden-shed"]);
    expect(atPages.views.map((v) => [v.section, v.aspects])).toEqual([["garden-failed", ["garden-beds", "garden-shed"]]]);
    const onEvents = moduleStandIn("shed", "made-up failure", told);
    expect(onEvents.aspects).toEqual([]);
    expect(onEvents.views.map((v) => [v.section, v.aspects])).toEqual([["shed-failed", ["events"]]]);
    // A private module's manifest may say nothing of its pages (or the server told none): a page at its own id, as before.
    for (const pages of [told, {}]) {
      const atId = moduleStandIn("nursery", "made-up failure", pages);
      expect(atId.aspects.map((a) => a.key)).toEqual(["nursery"]);
      expect(atId.views.map((v) => v.aspects)).toEqual([["nursery"]]);
    }
  });

  it("says so at its own page's address: the garden's, the shed's tab there as before", () => {
    const { failed, aspects, views } = without("garden");
    expect(registryProblems(aspects, views)).toEqual([]);
    expect(placeOf("/life-archive/garden", aspects, views)?.view).toBe(failed.views[0]);
    expect(placeOf("/life-archive/garden/pots", aspects, views)?.view?.label).toBe("Pots");
  });

  it("says so as a tab on Events for the shed, which has no page", () => {
    const { failed, aspects, views } = without("shed");
    expect(registryProblems(aspects, views)).toEqual([]);
    expect(failed.aspects).toEqual([]);
    expect(placeOf("/life-archive/events/shed-failed", aspects, views)?.view).toBe(failed.views[0]);
    expect(placeOf("/life-archive/garden/pots", aspects, views)?.view.key).toBe("garden-beds");
  });
});

describe("the aspects this archive shows", () => {
  it("leaves out a module switched off or broken, its views with it", () => {
    const all = { ...pageSettings(), modules: EVERY_MODULE };
    expect(aspectsOn(all)).toEqual(ASPECTS);
    expect(viewsOn(all)).toEqual(VIEWS);
    const noOrchard = { ...all, modules: { ...EVERY_MODULE, orchard: false } };
    expect(aspectsOn(noOrchard).map((a) => a.key)).toEqual(ASPECTS.map((a) => a.key).filter((key) => key !== "orchard"));
    // A module the server said is off (switched off, or broken) is not in the rail, and none of its views is a tab anywhere.
    const noMeadow = { ...all, modules: { ...EVERY_MODULE, meadow: false } };
    expect(aspectsOn(noMeadow).map((a) => a.key)).toEqual(ASPECTS.map((a) => a.key).filter((key) => key !== "meadow"));
    expect(viewsOn(noMeadow).length).toBe(VIEWS.length - viewsOf("meadow").length);
    expect(viewsOn(noMeadow).some((v) => v.aspects.includes("meadow"))).toBe(false);
    expect(placeOf("/life-archive/meadow", aspectsOn(noMeadow), viewsOn(noMeadow))).toBeUndefined();
    // A module the server did not name is off: it found no such module, whatever the page found.
    const { meadow: _named, ...unnamed } = EVERY_MODULE;
    expect(aspectsOn({ ...all, modules: unnamed }).map((a) => a.key)).toEqual(ASPECTS.map((a) => a.key).filter((key) => key !== "meadow"));
    expect(viewsOn({ ...all, modules: unnamed }).some((v) => v.aspects.includes("meadow"))).toBe(false);
  });

  it("shows the pages of the modules on alone, as the server tells them: Events, the orchard's and the core's Modules, a module's tabs going with it", () => {
    const some = {
      ...pageSettings(),
      modules: Object.fromEntries(Object.keys(EVERY_MODULE).map((id) => [id, id === "orchard"])),
    };
    expect(aspectsOn(some).map((a) => a.key)).toEqual(["events", "orchard", "modules"]);
    const shown = viewsOn(some);
    // The core's tabs of Events stay; the orchard's own page's view too; another module's tab on Events goes with its module.
    expect(shown.filter((v) => v.aspects.includes("events")).map((v) => v.key)).toEqual(["events-calendar", "events-table", "events-sources"]);
    expect(shown.some((v) => v.key === "orchard")).toBe(true);
    expect(shown.some((v) => v.aspects.includes("events") && /tools|honey/.test(v.section))).toBe(false);
    expect(placeOf("/life-archive/garden", aspectsOn(some), shown)).toBeUndefined();
  });
});
