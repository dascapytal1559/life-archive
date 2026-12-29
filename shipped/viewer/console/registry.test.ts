// The console's registry with the modules this repository ships, every one loaded and on, each with its pages as its
// manifest states them: the captain's rail as he sees it (Events, Journal, Friend Map, Medical record, Sleep,
// Fitness, Inspirations, Location, Rituals, AI usage, Gift Cards, Inventory, Photos), each shipped page's tabs and addresses (and the old ones, which open nothing of
// theirs any more), a shipped module's stand-in when its page does not load, and a fresh install's pages. No shipped module adds a
// tab to another's page now (Rituals' and AI usage's each have a page of their own since 19 November 2026). Rituals'
// page and AI usage's, each with no other module's page half beside it, are ritualsAlone.test.ts's and
// aiUsageAlone.test.ts's. How the registry places pages and tabs, reads and writes addresses and stands in for a
// module is the core's viewer/console/registry.test.ts's, on made-up modules.

import { describe, expect, it, vi } from "vitest";
import { firstPartyModules, installedModules } from "../../../server/modules/installed.ts";
import { moduleViewers, pageHalfOutcomes } from "../../../viewer/modules.ts";
import { CONSOLE_PATH } from "../../../viewer/console/address.ts";
import { CALENDAR_VIEW, SOURCES_VIEW, TABLE_VIEW } from "../../../viewer/console/EventsSection.tsx";
import { ASPECTS, aspectOf, aspectsOn, declaredPages, moduleStandIn, pathOf, placeOf, registryProblems, VIEWS, viewsOf, viewsOn, type View } from "../../../viewer/console/registry.ts";
import { pageSettings } from "../../../viewer/pageSettings.ts";
import { moduleFailed } from "../../../viewer/console/ViewFailed.tsx";

// The registry reads the modules' page halves as it loads, as the page loads them first (viewer/main.tsx): here every
// installed one, on, before any import below, with each one's pages as the server tells the page them (its manifest's).
await vi.hoisted(async () => {
  const { installedViewers, loadModuleViewers } = await import("../../../viewer/modules.ts");
  const { installedModules, pagesByModule } = await import("../../../server/modules/installed.ts");
  const { pageSettings, setPageSettings } = await import("../../../viewer/pageSettings.ts");
  setPageSettings({ ...pageSettings(), menuPages: pagesByModule(installedModules()) });
  await loadModuleViewers(Object.fromEntries(installedViewers().map((id) => [id, true])));
});
const MODULE_VIEWERS = moduleViewers().map(({ id, viewer }) => ({ id, viewer: viewer! }));

/** Every module on, as the server tells the page of a module it loaded. */
const EVERY_MODULE = Object.fromEntries(MODULE_VIEWERS.map(({ id }) => [id, true]));
/** The first-party modules (.gitignore's list): a private module cloned in may add a page, or a tab to any page, and fails no test of them. */
const TRACKED_MODULES = firstPartyModules();
/** The views this repository holds. */
const OURS = VIEWS.filter((v) => !MODULE_VIEWERS.some(({ id, viewer }) => !TRACKED_MODULES.includes(id) && viewer.views.includes(v)));
/** The aspects this repository holds: the core's and its modules' pages, in the rail's order. */
const OUR_ASPECTS = ASPECTS.filter((a) => !MODULE_VIEWERS.some(({ id, viewer }) => !TRACKED_MODULES.includes(id) && viewer.aspects.includes(a)));

describe("the console's registry", () => {
  it("is sound: every view under an aspect it has, keys and sections unique, every aspect with a view, every module's pages as its manifest names them", () => {
    // Every module whose manifest states its pages is held to them; one that says nothing of them (a private
    // module's `"lifeArchive": true`) is found from its viewer.tsx alone, as it always was.
    const stated = pageSettings().menuPages ?? {};
    expect(declaredPages().map((module) => module.id)).toEqual(MODULE_VIEWERS.map((module) => module.id).filter((id) => stated[id] !== undefined));
    // Each module this repository ships that is here states its pages (none are here when the core's tests run alone).
    for (const { id } of MODULE_VIEWERS.filter((module) => TRACKED_MODULES.includes(module.id))) expect(stated[id], id).toBeDefined();
    expect(registryProblems(ASPECTS, VIEWS, declaredPages())).toEqual([]);
    for (const aspect of ASPECTS) expect(viewsOf(aspect.key).length, aspect.key).toBeGreaterThan(0);
  });

  it("leaves none of them out as it loads: no page half claims what the core or another holds, and each loaded", () => {
    expect(Object.entries(pageHalfOutcomes()).filter(([, outcome]) => outcome.state !== "loaded")).toEqual([]);
    expect(Object.keys(pageHalfOutcomes())).toEqual(MODULE_VIEWERS.map(({ id }) => id));
  });

  it("has the captain's rail, each module's page placed by its manifest: Events, Journal, Friend Map, Medical record, Sleep, Fitness, Inspirations, Location, Rituals, AI usage, Gift Cards, Inventory, Photos, Rankings, then the core's Modules at its foot, and no People or Don't Die", () => {
    expect(OUR_ASPECTS.map((a) => a.label)).toEqual(["Events", "Journal", "Friend Map", "Medical record", "Sleep", "Fitness", "Inspirations", "Location", "Habits", "AI usage", "Gift Cards", "Inventory", "Photos", "Rankings", "Modules"]);
    expect(OUR_ASPECTS.map((a) => a.key)).toEqual(["events", "journal", "friend-map", "medical-record", "sleep", "fitness", "inspirations", "location", "rituals", "ai-usage", "gift-cards", "inventory", "photos", "rankings", "modules"]);
    expect(ASPECTS.map((a) => a.key)).not.toContain("dont-die");
    expect(VIEWS.filter((v) => /people/i.test(`${v.key} ${v.label}`))).toEqual([]);
  });

  it("opens Fitness, the exercise module's page, on its activities, then Bryan Johnson's pillars", () => {
    const fitness = aspectOf("fitness")!;
    expect(viewsOf("fitness", OURS).map((v) => [v.label, v.section])).toEqual([["Activities", "activities"], ["Bryan Johnson", "bryan-johnson"]]);
    expect(placeOf("/life-archive/fitness")?.view?.key).toBe("exercise-activities");
    expect(pathOf({ aspect: fitness, view: viewsOf("fitness", OURS)[1]! })).toBe("/life-archive/fitness/bryan-johnson");
  });

  it("opens nothing of a page at the addresses it had before a rename or a move: each opens the console's home, or the page there's first tab", () => {
    const events = { aspect: aspectOf("events"), view: CALENDAR_VIEW };
    const fitness = { aspect: aspectOf("fitness"), view: viewsOf("fitness", OURS)[0] };
    for (const path of ["exercise", "dont-die", "dont-die/pillars"]) expect(placeOf(`${CONSOLE_PATH}/${path}`), path).toBeUndefined();
    for (const path of ["events/usage", "events/daily", "events/table", "events/all", "events/messages", "events/calls"]) expect(placeOf(`${CONSOLE_PATH}/${path}`), path).toEqual(events);
    for (const path of ["fitness/habits", "fitness/weekly", "fitness/previous"]) expect(placeOf(`${CONSOLE_PATH}/${path}`), path).toEqual(fitness);
    expect(placeOf(`${CONSOLE_PATH}/friend-map/messages`)?.view.key).toBe("friend-map");
    for (const path of ["rituals/habits", "rituals/previous"]) expect(placeOf(`${CONSOLE_PATH}/${path}`)?.view.key, path).toBe("rituals-daily");
    // Sleep was a tab of the Medical record page before it had its own.
    expect(placeOf(`${CONSOLE_PATH}/medical-record/sleep`)?.view.key).toBe("health-all");
  });

  it("opens Habits, the rituals module's own page again, on its Daily, then Weekly, with Fitness on and off", () => {
    const rituals = aspectOf("rituals")!;
    const [daily, habits] = viewsOf("rituals", OURS);
    expect(rituals.label).toBe("Habits");
    expect(viewsOf("rituals", OURS).map((v) => [v.key, v.label, v.section])).toEqual([["rituals-daily", "Daily", "daily"], ["rituals-habits", "Weekly", "weekly"]]);
    expect(pathOf({ aspect: rituals, view: daily! })).toBe("/life-archive/rituals");
    expect(pathOf({ aspect: rituals, view: habits! })).toBe("/life-archive/rituals/weekly");
    // Neither is a tab on another page now.
    expect(VIEWS.filter((v) => v.key.startsWith("rituals-")).flatMap((v) => v.aspects)).toEqual(["rituals", "rituals"]);
    const off = { ...pageSettings(), modules: { ...EVERY_MODULE, exercise: false } };
    expect(aspectsOn(off).map((a) => a.key)).not.toContain("fitness");
    for (const [aspects, views, fitness] of [[ASPECTS, VIEWS, "on"], [aspectsOn(off), viewsOn(off), "off"]] as const) {
      const opens = (path: string) => placeOf(`${CONSOLE_PATH}/${path}`, aspects, views);
      for (const path of ["rituals", "rituals/daily"]) expect(opens(path), `${path}, Fitness ${fitness}`).toEqual({ aspect: rituals, view: daily });
      expect(opens("rituals/weekly"), `rituals/weekly, Fitness ${fitness}`).toEqual({ aspect: rituals, view: habits });
    }
  });

  it("opens Journal, the journal module's page, second in the rail, on its Days", () => {
    const journal = MODULE_VIEWERS.find((m) => m.id === "journal")!.viewer;
    expect(journal.aspects.map((a) => a.key)).toEqual(["journal"]);
    expect(OUR_ASPECTS[1]).toBe(journal.aspects[0]);
    expect(viewsOf("journal", OURS).map((v) => [v.label, v.section])).toEqual([["Days", "days"]]);
    expect(placeOf("/life-archive/journal")?.view?.key).toBe("journal-days");
  });

  it("holds Medical record as the health module's aspect, fourth in the rail by its manifest, its views the module's own tabs, All first", () => {
    expect(MODULE_VIEWERS.map((m) => m.id)).toContain("health");
    const health = MODULE_VIEWERS.find((m) => m.id === "health")!.viewer;
    expect(health.aspects.map((a) => a.key)).toEqual(["medical-record"]);
    expect(OUR_ASPECTS[3]).toBe(health.aspects[0]);
    expect(viewsOf("medical-record", OURS)).toEqual(health.views);
    expect(viewsOf("medical-record", OURS).map((v) => [v.label, v.section])).toEqual([["All", "all"], ["Physical", "physical"], ["Cholesterol", "cholesterol"], ["Allergies", "allergies"], ["Records", "records"], ["Sources", "sources"]]);
    expect(placeOf("/life-archive/medical-record")?.view?.label).toBe("All");
  });

  it("holds Sleep as the sleep module's aspect, its own page right after Medical record in the rail, Nights at its address and Trends beside it", () => {
    const sleep = MODULE_VIEWERS.find((m) => m.id === "sleep")!.viewer;
    expect(sleep.aspects.map((a) => a.key)).toEqual(["sleep"]);
    expect(OUR_ASPECTS[4]).toBe(sleep.aspects[0]);
    expect(viewsOf("sleep", OURS).map((v) => [v.label, v.section])).toEqual([["Nights", "nights"], ["Trends", "trends"]]);
    expect(placeOf("/life-archive/sleep")?.view?.label).toBe("Nights");
    expect(placeOf("/life-archive/sleep/trends")?.view?.label).toBe("Trends");
  });

  it("lets a module add a tab to another page: its view under a core aspect is that page's last tab, at its own address", () => {
    const extra: View = { key: "sample-events-tab", label: "Sample", aspects: ["events"], section: "sample", blurb: "A module's tab on the Events page.", component: () => null };
    const views = [...OURS, extra];
    expect(registryProblems(OUR_ASPECTS, views)).toEqual([]);
    expect(viewsOf("events", views).map((v) => v.label)).toEqual(["Calendar", "Tables", "Sources", "Reconcile", "Sample"]);
    expect(placeOf("/life-archive/events/sample", ASPECTS, views)).toEqual({ aspect: aspectOf("events"), view: extra });
    expect(pathOf({ aspect: aspectOf("events")!, view: extra }, views)).toBe("/life-archive/events/sample");
    // The Events page's own address still opens its Calendar.
    expect(placeOf("/life-archive/events", ASPECTS, views)).toEqual({ aspect: aspectOf("events"), view: CALENDAR_VIEW });
  });

  it("holds friend-map, embedded and filling the area, as Friend Map's one view (the friend map module's), so the page has no tabs", () => {
    const friendMap = viewsOf("friend-map", OURS);
    expect(friendMap.map((v) => v.label)).toEqual(["friend-map"]);
    expect(friendMap[0].fill).toBe(true);
    expect(aspectOf("friend-map")?.label).toBe("Friend Map");
    expect(pathOf({ aspect: aspectOf("friend-map")!, view: friendMap[0] })).toBe("/life-archive/friend-map");
    // No view of the console is a module's own table: tables are the Events page's Tables' alone.
    expect(OURS.filter((v) => /messages/i.test(`${v.key} ${v.label} ${v.section}`))).toEqual([]);
  });

  it("orders Events' tabs Calendar, Tables, Sources (the captain's), then the day reconcile's Reconcile (the design he took up on 5 December 2026): Daily rituals gone to Rituals' own page and Usage to AI usage's", () => {
    expect(viewsOf("events", OURS).map((v) => v.label)).toEqual(["Calendar", "Tables", "Sources", "Reconcile"]);
    expect(viewsOf("events", OURS).map((v) => v.order)).toEqual([1, 3, 4, 5]);
    // A fresh install reads Calendar, Tables, Sources.
    expect(viewsOf("events", [CALENDAR_VIEW, TABLE_VIEW, SOURCES_VIEW]).map((v) => v.label)).toEqual(["Calendar", "Tables", "Sources"]);
  });

  it("opens AI usage, the AI usage module's own page, on Usage, its one view, so no tabs", () => {
    const aiUsage = aspectOf("ai-usage")!;
    expect(aiUsage.label).toBe("AI usage");
    const [usage] = viewsOf("ai-usage", OURS);
    expect(viewsOf("ai-usage", OURS).map((v) => [v.key, v.label, v.section])).toEqual([["ai-usage-usage", "Usage", "usage"]]);
    expect(usage!.aspects).toEqual(["ai-usage"]);
    expect(pathOf({ aspect: aiUsage, view: usage! })).toBe("/life-archive/ai-usage");
    for (const path of ["ai-usage", "ai-usage/usage"]) expect(placeOf(`${CONSOLE_PATH}/${path}`), path).toEqual({ aspect: aiUsage, view: usage });
    // Switched off, its page is nowhere.
    const off = { ...pageSettings(), modules: { ...EVERY_MODULE, "ai-usage": false } };
    expect(aspectsOn(off).map((a) => a.key)).not.toContain("ai-usage");
    expect(viewsOn(off).some((v) => v.key === "ai-usage-usage")).toBe(false);
  });

  it("shows Inspirations' own tabs, the inspirations module's, as views under it, in their order, the first the aspect's address", () => {
    const inspirations = MODULE_VIEWERS.find((m) => m.id === "inspirations")!.viewer;
    expect(viewsOf("inspirations", OURS)).toEqual(inspirations.views);
    expect(viewsOf("inspirations").map((v) => v.label)).toEqual(["Platforms", "Recent", "By tag", "Search", "Map", "Untagged", "Tags", "Changes"]);
    // Platforms is the aspect's address; Recent, its address until Platforms came, its own step below it.
    expect(placeOf("/life-archive/inspirations")?.view?.label).toBe("Platforms");
    expect(placeOf("/life-archive/inspirations/recent")?.view?.label).toBe("Recent");
    expect(pathOf({ aspect: aspectOf("inspirations")!, view: viewsOf("inspirations")[1]! })).toBe("/life-archive/inspirations/recent");
    // The Map fills the area edge to edge, as Friend Map does; every other tab keeps the console's column.
    expect(viewsOf("inspirations").filter((v) => v.fill).map((v) => v.label)).toEqual(["Map"]);
  });
});

describe("the console's addresses", () => {
  it("name no place (the home) for an aspect they do not know, and an aspect's first view for a section it has not", () => {
    expect(placeOf(`${CONSOLE_PATH}/medical-record/gone`)).toEqual({ aspect: aspectOf("medical-record"), view: viewsOf("medical-record")[0] });
    expect(placeOf(`${CONSOLE_PATH}/medical-record/records/deeper`)).toEqual({ aspect: aspectOf("medical-record"), view: viewsOf("medical-record").find((v) => v.section === "records") });
    // The first slice's names, since renamed.
    expect(placeOf(`${CONSOLE_PATH}/health/records`)).toBeUndefined();
  });
});

describe("a module whose page did not load (viewer/modules.ts)", () => {
  it("is a page of its own at its id, its one view saying why, and the registry stays sound around it", () => {
    const failed = moduleFailed("sample-module", "made-up failure");
    const aspects = [...ASPECTS, ...failed.aspects];
    const views = [...VIEWS, ...failed.views];
    // The rest of the console is as it was.
    expect(placeOf("/life-archive/medical-record", aspects, views)?.view?.label).toBe("All");
  });

  /** The registry with the module `id`'s page half as it is when it did not load: its stand-in where its views were. */
  const without = (id: string) => {
    const own = MODULE_VIEWERS.find((module) => module.id === id)!.viewer;
    const failed = moduleStandIn(id, "made-up failure");
    const aspects = [...ASPECTS.filter((a) => !own.aspects.includes(a)), ...failed.aspects];
    const views = VIEWS.flatMap((v) => (v === own.views[0] ? failed.views : own.views.includes(v) ? [] : [v]));
    return { failed, aspects, views };
  };

  it("knows the pages of each module this repository holds from its manifest, as its viewer.tsx declares them, in the same order", () => {
    const manifests = new Map(installedModules().map((m) => [m.id, "pages" in m && m.pages ? m.pages.map((page) => page.key) : null]));
    for (const { id, viewer } of MODULE_VIEWERS.filter(({ id }) => TRACKED_MODULES.includes(id))) {
      expect(manifests.get(id), id).toEqual(viewer.aspects.map((a) => a.key));
    }
  });

  it("says so at its own page's address: Fitness for exercise", () => {
    const { failed, aspects, views } = without("exercise");
    expect(registryProblems(aspects, views)).toEqual([]);
    expect(placeOf("/life-archive/fitness", aspects, views)?.view).toBe(failed.views[0]);
  });

  it("says so at AI usage's own page for the AI usage module", () => {
    const { failed, aspects, views } = without("ai-usage");
    expect(registryProblems(aspects, views)).toEqual([]);
    expect(failed.aspects.map((a) => a.key)).toEqual(["ai-usage"]);
    expect(placeOf("/life-archive/ai-usage", aspects, views)?.view).toBe(failed.views[0]);
  });

  it("says so at Rituals' own page for rituals", () => {
    const { failed, aspects, views } = without("rituals");
    expect(registryProblems(aspects, views)).toEqual([]);
    expect(failed.aspects.map((a) => a.key)).toEqual(["rituals"]);
    expect(placeOf("/life-archive/rituals", aspects, views)?.view).toBe(failed.views[0]);
    expect(placeOf("/life-archive/rituals/weekly", aspects, views)?.view).toBe(failed.views[0]);
  });
});

describe("the aspects this archive shows", () => {
  it("leaves out a module switched off or broken (Inspirations, a core page once, among them), its views with it", () => {
    const all = { ...pageSettings(), modules: EVERY_MODULE };
    expect(aspectsOn(all)).toEqual(ASPECTS);
    expect(viewsOn(all)).toEqual(VIEWS);
    const noInspirations = { ...all, modules: { ...EVERY_MODULE, inspirations: false } };
    expect(aspectsOn(noInspirations).map((a) => a.key)).toEqual(ASPECTS.map((a) => a.key).filter((key) => key !== "inspirations"));
    // A module the server said is off (switched off, or broken) is not in the rail, and none of its views is a tab anywhere.
    const noHealth = { ...all, modules: { ...EVERY_MODULE, health: false } };
    expect(aspectsOn(noHealth).map((a) => a.key)).toEqual(ASPECTS.map((a) => a.key).filter((key) => key !== "medical-record"));
    expect(viewsOn(noHealth).length).toBe(VIEWS.length - viewsOf("medical-record").length);
    expect(viewsOn(noHealth).some((v) => v.aspects.includes("medical-record"))).toBe(false);
    expect(placeOf("/life-archive/medical-record", aspectsOn(noHealth), viewsOn(noHealth))).toBeUndefined();
    // A module the server did not name is off: it found no such module, whatever the page found.
    const { health: _named, ...unnamed } = EVERY_MODULE;
    expect(aspectsOn({ ...all, modules: unnamed }).map((a) => a.key)).toEqual(ASPECTS.map((a) => a.key).filter((key) => key !== "medical-record"));
    expect(viewsOn({ ...all, modules: unnamed }).some((v) => v.aspects.includes("medical-record"))).toBe(false);
  });

  it("shows a fresh install's pages alone, as its server tells them (src/pages.ts): Events, Friend Map and the core's Modules, a module's tabs going with it", () => {
    const fresh = {
      ...pageSettings(),
      modules: Object.fromEntries(Object.keys(EVERY_MODULE).map((id) => [id, id === "friend-map"])),
    };
    expect(aspectsOn(fresh).map((a) => a.key)).toEqual(["events", "friend-map", "modules"]);
    const some = fresh;
    const shown = viewsOn(some);
    // The core's tabs of Events stay; friend map's own pages' tabs too; another module's tab on Events goes with its pages.
    expect(shown.filter((v) => v.aspects.includes("events")).map((v) => v.key)).toEqual(["events-calendar", "events-table", "events-sources"]);
    expect(shown.some((v) => v.key === "friend-map")).toBe(true);
    expect(shown.some((v) => v.aspects.includes("events") && /daily/.test(v.section))).toBe(false);
    expect(placeOf("/life-archive/fitness", aspectsOn(some), shown)).toBeUndefined();
  });
});
