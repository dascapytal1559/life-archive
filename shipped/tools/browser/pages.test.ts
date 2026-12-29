// The Safari lane's lists as a checkout runs them (pages.ts's laneWithout): whole where every first-party module is
// here, and without the pages and flows of one that is not, each passed over by name. And that every page of a
// first-party module's own says whose it is, by the modules' own manifests, so none is opened where its module is not.
// No browser: check.ts runs the real lane at night.

import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO } from "../../../server/dataHome.ts";
import { firstPartyModules, moduleAt, MODULES_DIR } from "../../../server/modules/installed.ts";
import { CONTRASTED, FLOWS, laneWithout, NOTHING_PASSED_OVER, PHONE, WALKED } from "./pages.ts";
import { passedOverLine } from "./rules.ts";

const FIRST_PARTY = firstPartyModules();

const names = (list: ReadonlyArray<{ readonly name: string }>): string[] => list.map(({ name }) => name);

describe("the lane as a checkout runs it", () => {
  test("is the whole lane where no first-party module is absent", () => {
    expect(laneWithout([])).toEqual({ walked: WALKED, contrasted: CONTRASTED, phone: PHONE, flows: FLOWS, passedOver: NOTHING_PASSED_OVER });
    expect(passedOverLine(NOTHING_PASSED_OVER)).toBeNull();
  });

  test("passes over, by name, each page of a module that is not here, in every list, and keeps every other in its order", () => {
    // The Inventory page is in none of the lane's lists: absent, it takes nothing from the lane and is not named.
    const lane = laneWithout(["inventory", "inspirations"]);
    expect(lane.passedOver).toEqual({ modules: ["inspirations"], pages: ["inspirations"], flows: [] });
    for (const [whole, run] of [[WALKED, lane.walked], [CONTRASTED, lane.contrasted], [PHONE, lane.phone]] as const) {
      expect(names(whole)).toContain("inspirations");
      expect(names(run)).toEqual(names(whole).filter((name) => name !== "inspirations"));
    }
    expect(lane.flows).toEqual(FLOWS);
    expect(passedOverLine(lane.passedOver)).toBe(
      "Passed over 1 page (inspirations): inspirations is a first-party module (.gitignore) not in this checkout's modules/. The lane's verdict is on the rest, and browser-checks.json keeps what it holds for what was passed over.",
    );
  });

  test("passes over a module's flows with its pages, and the tables a module brings to the core's page", () => {
    const habits = laneWithout(["rituals"]);
    expect(habits.passedOver).toEqual({ modules: ["rituals"], pages: ["habits"], flows: ["habits: Edit habits, Escape"] });
    expect(names(habits.flows)).not.toContain("habits: Edit habits, Escape");
    const social = laneWithout(["inspirations", "friend-map"]);
    expect(social.passedOver.modules).toEqual(["inspirations", "friend-map"]);
    expect(social.passedOver.pages).toEqual(["calls table", "messages table", "inspirations", "friend map page"]);
    expect(social.passedOver.flows).toEqual(names(FLOWS).filter((name) => /^(?:calls|friend map): /.test(name)));
    // The core's own pages are always run.
    expect(names(social.walked)).toEqual(["calendar week", "sources", "habits", "medical record"]);
    expect(passedOverLine(habits.passedOver)).toMatch(/^Passed over 1 page \(habits\) and 1 flow \(habits: Edit habits, Escape\): rituals is a first-party module /);
  });
});

describe("whose each page of the lane is", () => {
  const every = [...WALKED, ...CONTRASTED, ...PHONE, ...FLOWS];

  test("is a first-party module, by its id, wherever one is named", () => {
    const firstParty = firstPartyModules();
    expect([...new Set(every.flatMap(({ module }) => (module === undefined ? [] : [module])))].filter((id) => !firstParty.includes(id))).toEqual([]);
  });

  test("is said of every page of a module's own: a page the console serves under a module's key names that module", () => {
    for (const id of FIRST_PARTY) {
      const module = moduleAt(join(REPO, MODULES_DIR), id);
      const keys = module !== null && "pages" in module ? (module.pages ?? []).map(({ key }) => key) : [];
      for (const key of keys) {
        const theirs = every.filter(({ path }) => new RegExp(`^/life-archive/${key}(?:[/?]|$)`).test(path));
        expect(theirs.filter(({ module: named }) => named !== id).map(({ name }) => name), `the lane's pages under ${key}, which is ${id}'s`).toEqual([]);
      }
    }
  });
});
