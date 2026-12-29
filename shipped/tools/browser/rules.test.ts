// The Safari lane's rules, judged over made-up runs (no browser: check.ts runs the real one at night), a run that
// passed over the page of a module that is not in the checkout, and the recorded file in the repository, which names
// only flows and pages the lane has.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { REPO } from "../../../server/dataHome.ts";
import { CONTRASTED, FLOWS, PHONE } from "./pages.ts";
import type { FlowSeen, TapSeen } from "./probe.ts";
import { keyboardNavigationOf, laneProblems, lowered, missingFrom, RECORD_FILE, settingProblem, tapKinds, type BrowserRecord, type LaneSeen } from "./rules.ts";

const back = (opener: string): FlowSeen => ({ steps: [{ focus: "input \"When\"", ring: false, layers: 1 }, { focus: opener, ring: true, layers: 0 }], onOpener: true });
const lost: FlowSeen = { steps: [{ focus: "input \"When\"", ring: false, layers: 1 }, { focus: null, ring: false, layers: 0 }], onOpener: false };

/** Faint text of `count` kinds, each in many pieces (as many rows as the made-up week holds). */
const faint = (count: number) => ({ pieces: count * 7, kinds: Array.from({ length: count }, (_, kind) => `span.c${kind} #a3a3a3 on #ffffff 7.5pt (10px) normal`) });

/** A control as the lane measured it: its tier's size asked each way, and the area found. */
const tap = (what: string, tier: TapSeen["tier"], wide: number, tall: number): TapSeen => ({
  what,
  tier,
  asksWide: tier === "common" || tier === "common, close up and down" ? 44 : 28,
  asksTall: tier === "common" ? 44 : 28,
  wide,
  tall,
});

/** A phone's page with nothing wrong on its screen, and these tap areas. */
const read = (page: string, taps: TapSeen[] = []) => ({ page, seen: { overflow: 0, outside: [] }, menu: { opened: true, seen: { overflow: 0, outside: [] } }, taps, errors: [] });

const FACE = "button.cal-face (rare): under 28 px wide and under 28 px tall";
const TAB = "a[link] (common): under 44 px wide";

const record: BrowserRecord = { keyboardNavigation: "off", knownDifferences: {}, faintText: { calls: faint(2).kinds }, tapAreas: { calls: [] } };

const seen = (over: Partial<LaneSeen> = {}): LaneSeen => ({
  walks: [{ page: "calls", chromeTab: ['button "+ Add call"', 'button "When"'], safariTab: ['input "Find"'], safariOptionTab: ['button "When"', 'button "+ Add call"'] }],
  flows: [{ name: "add", closes: true, chromium: back('button "+ Add call"'), webkit: back('button "+ Add call"') }],
  faintText: { calls: faint(2) },
  phone: [read("calls")],
  errors: {},
  ...over,
});

describe("the rules", () => {
  test("a run that keeps them all has no problem", () => {
    expect(laneProblems(seen(), record)).toEqual([]);
  });

  test("rule 1 and 2: the focus lost in Safari's engine after a layer closes is a problem, and its different end another", () => {
    const problems = laneProblems(seen({ flows: [{ name: "add", closes: true, chromium: back('button "+ Add call"'), webkit: lost }] }), record);
    expect(problems).toEqual([
      `"add": after the layer closed, the focus in Safari's engine is on nothing (the page itself), not on what opened it.`,
      `"add" ends on button "+ Add call" in Chrome's engine and on nothing (the page itself) in Safari's.`,
    ]);
  });

  test("a known difference excuses Safari's engine alone, and must go once it no longer differs", () => {
    const known = { ...record, knownDifferences: { add: "a plain button" } };
    expect(laneProblems(seen({ flows: [{ name: "add", closes: true, chromium: back('button "+ Add call"'), webkit: lost }] }), known)).toEqual([]);
    // Chrome's engine losing it too is Chrome's problem: Safari's fault is still there, still listed.
    expect(laneProblems(seen({ flows: [{ name: "add", closes: true, chromium: lost, webkit: lost }] }), known)).toEqual([
      `"add": after the layer closed, the focus in Chrome's engine is on nothing (the page itself), not on what opened it.`,
    ]);
    expect(laneProblems(seen(), known)).toEqual([`"add" no longer differs between the engines: remove it from ${RECORD_FILE}'s knownDifferences (npm run check-browsers -- --record).`]);
    expect(laneProblems(seen(), { ...record, knownDifferences: { gone: "?" } })).toEqual([`${RECORD_FILE}'s knownDifferences names "gone", which is no flow of the lane's: remove it.`]);
  });

  test("rule 1: a flow that closes a layer must open one with its first step and leave none open after its last, in each engine", () => {
    const opener = 'button "+ Add call"';
    const neverOpened: FlowSeen = { steps: [{ focus: opener, ring: false, layers: 0 }, { focus: opener, ring: true, layers: 0 }], onOpener: true };
    expect(laneProblems(seen({ flows: [{ name: "add", closes: true, chromium: neverOpened, webkit: neverOpened }] }), record)).toEqual([
      `"add": its first step opened no layer in Chrome's engine.`,
      `"add": its first step opened no layer in Safari's engine.`,
    ]);
    const leftOpen: FlowSeen = { steps: [{ focus: opener, ring: false, layers: 1 }, { focus: opener, ring: true, layers: 1 }], onOpener: true };
    expect(laneProblems(seen({ flows: [{ name: "add", closes: true, chromium: back(opener), webkit: leftOpen }] }), record)).toEqual([
      `"add": its last step left a layer open in Safari's engine.`,
    ]);
  });

  test("a flow that opens no layer is only compared", () => {
    const pressed: FlowSeen = { steps: [{ focus: 'button "Next week"', ring: false, layers: 0 }], onOpener: true };
    const unfocused: FlowSeen = { steps: [{ focus: null, ring: false, layers: 0 }], onOpener: false };
    expect(laneProblems(seen({ flows: [{ name: "next", closes: false, chromium: pressed, webkit: pressed }] }), record)).toEqual([]);
    expect(laneProblems(seen({ flows: [{ name: "next", closes: false, chromium: pressed, webkit: unfocused }] }), record)).toEqual([
      `"next" ends on button "Next week" in Chrome's engine and on nothing (the page itself) in Safari's.`,
    ]);
  });

  test("a flow whose controls are not found says so, and is judged no further", () => {
    const failed: FlowSeen = { steps: [], onOpener: false, failed: "Timeout 5000ms exceeded" };
    expect(laneProblems(seen({ flows: [{ name: "add", closes: true, chromium: failed, webkit: back("x") }] }), record)).toEqual([
      `"add" could not be played in Chrome's engine: Timeout 5000ms exceeded. Its steps (shipped/tools/browser/pages.ts) no longer find the page's controls.`,
    ]);
  });

  test("rule 3: Option-Tab in Safari's engine reaches every control Chrome's Tab does, as many times; Safari's plain Tab is not held", () => {
    expect(missingFrom(["a", "b", "b"], ["b", "a"])).toEqual(["b"]);
    const short = seen({ walks: [{ page: "calls", chromeTab: ['button "+ Add call"', 'button "When"'], safariTab: [], safariOptionTab: ['button "When"'] }] });
    expect(laneProblems(short, record)).toEqual([`Option-Tab in Safari's engine does not reach 1 of the 2 controls Chrome's Tab reaches on calls: button "+ Add call".`]);
    expect(laneProblems(seen({ walks: [{ page: "calls", chromeTab: [] }] }), record)).toEqual(["Tab stopped nowhere on calls in Chrome's engine: did the page load?"]);
  });

  test("rule 4: the Keyboard navigation setting must be the recorded one", () => {
    expect(keyboardNavigationOf(null)).toBe("off");
    expect(keyboardNavigationOf(0)).toBe("off");
    expect(keyboardNavigationOf(2)).toBe("on");
    expect(keyboardNavigationOf(3)).toBe("on");
    expect(settingProblem("off", "off")).toBeNull();
    expect(settingProblem("off", "on")).toContain("Keyboard navigation is on, and browser-checks.json was recorded with it off");
  });

  test("the contrast hold: the kinds of faint text are those held and no other, a fixed one and a new one both seen; the pieces are not held", () => {
    const [c0, c1, c2] = faint(3).kinds;
    expect(laneProblems(seen({ faintText: { calls: { pieces: 90, kinds: faint(2).kinds } } }), record)).toEqual([]);
    expect(laneProblems(seen({ faintText: { calls: faint(3) } }), record)).toEqual([
      `calls has text below the standard contrast of a kind browser-checks.json does not hold: give it the contrast it needs: ${c2}.`,
    ]);
    expect(laneProblems(seen({ faintText: { calls: faint(1) } }), record)).toEqual([
      `calls no longer has text below the standard contrast of a kind browser-checks.json holds: drop it (npm run check-browsers -- --record): ${c1}.`,
    ]);
    // As many kinds as held, but one of them fixed and a new one come: both are said.
    expect(laneProblems(seen({ faintText: { calls: { pieces: 14, kinds: [c0!, c2!] } } }), record)).toEqual([
      `calls has text below the standard contrast of a kind browser-checks.json does not hold: give it the contrast it needs: ${c2}.`,
      `calls no longer has text below the standard contrast of a kind browser-checks.json holds: drop it (npm run check-browsers -- --record): ${c1}.`,
    ]);
    expect(laneProblems(seen({ faintText: { calls: faint(2), journal: faint(5) } }), record)).toEqual([
      "browser-checks.json holds no kinds of faint text for journal (5 today): record them (npm run check-browsers -- --record).",
    ]);
    expect(laneProblems(seen({ faintText: {} }), record)).toEqual(["browser-checks.json holds kinds of faint text for calls, which the lane no longer counts: remove it."]);
  });

  test("the phone: no sideways scroll, nothing past the edge, the page list opens, no error; and a desk's page errors too", () => {
    const phone = seen({
      phone: [{ page: "calls", seen: { overflow: 12, outside: ["div.chart"] }, menu: { opened: false, seen: { overflow: 0, outside: [] } }, taps: [], errors: ["uncaught: boom"] }],
      errors: { "calls, webkit": ["console: failed"] },
    });
    expect(laneProblems(phone, record)).toEqual([
      "On a phone, calls is 12 px wider than the screen: it scrolls sideways.",
      "On a phone, calls draws past the screen's edge, where nothing scrolls: div.chart.",
      "On a phone, a tap on the page button on calls opened no list.",
      "On a phone, calls reported an error: uncaught: boom",
      "calls, webkit reported an error: console: failed",
    ]);
  });
});

describe("a tap area", () => {
  test("is short when it is more than a pixel under what its tier asks, each way by itself", () => {
    const taps = [
      // A common action: a finger each way; the pixel an engine's edge may fall short by is let be.
      tap("button.cal__today", "common", 63, 44),
      tap("a[link]", "common", 43, 46),
      tap("a[link]", "common", 37, 46),
      // A common one where room up and down is scarce: a finger wide, the small size tall.
      tap("button.cal-wev", "common, close up and down", 96, 29),
      tap("button.cal-moment", "common, close up and down", 46, 26),
      // A rare one: the small size each way, and no more is asked of it.
      tap("button.cal-kind", "rare", 44, 28),
      tap("button.cal-face", "rare", 16, 22),
      // One that says no tier is held to the small size, the floor.
      tap("button.pick", "unmarked", 84, 30),
      tap("a.credit", "unmarked", 120, 17),
    ];
    expect(tapKinds(taps)).toEqual([
      "a.credit (unmarked): under 28 px tall",
      TAB,
      FACE,
      "button.cal-moment (common, close up and down): under 28 px tall",
    ]);
  });

  test("is a kind by what it is and its tier, never its size: forty rows of one kind are one", () => {
    expect(tapKinds(Array.from({ length: 40 }, (_, row) => tap("button.cal-face", "rare", 14 + (row % 5), 22)))).toEqual([FACE]);
    expect(tapKinds([])).toEqual([]);
  });

  test("short of its tier is a problem unless the record holds its kind for the page, and one held that is gone must leave", () => {
    const short = seen({ phone: [read("calls", [tap("button.cal-face", "rare", 16, 22), tap("a[link]", "common", 37, 46)])] });
    expect(laneProblems(short, record)).toEqual([
      `On a phone, calls has a control whose tap area is short of its tier, of a kind browser-checks.json does not hold: give it its tier's area (docs/skins.md's "Touch"): ${TAB}; ${FACE}.`,
    ]);
    expect(laneProblems(short, { ...record, tapAreas: { calls: [TAB, FACE] } })).toEqual([]);
    expect(laneProblems(short, { ...record, tapAreas: { calls: [FACE] } })).toEqual([
      `On a phone, calls has a control whose tap area is short of its tier, of a kind browser-checks.json does not hold: give it its tier's area (docs/skins.md's "Touch"): ${TAB}.`,
    ]);
    expect(laneProblems(seen(), { ...record, tapAreas: { calls: [FACE] } })).toEqual([
      `On a phone, calls no longer has a control short of its tier of a kind browser-checks.json holds: drop it (npm run check-browsers -- --record): ${FACE}.`,
    ]);
  });

  test("of a page the record has no list for is to be recorded, and a list for a page no longer read is to go", () => {
    expect(laneProblems(seen({ phone: [read("calls"), read("journal", [tap("button.cal-face", "rare", 16, 22)])] }), record)).toEqual([
      "browser-checks.json holds no kinds of short tap area for journal (1 today): record them (npm run check-browsers -- --record).",
    ]);
    expect(laneProblems(seen(), { ...record, tapAreas: { calls: [], gone: [FACE] } })).toEqual(["browser-checks.json holds kinds of short tap area for gone, which the lane no longer reads on a phone: remove it."]);
  });

  test("is judged where the phone's pages were read: a run without Safari's engine says nothing of the record's", () => {
    const { phone: _, ...desk } = seen();
    expect(laneProblems(desk, { ...record, tapAreas: { calls: [FACE], journal: [TAB] } })).toEqual([]);
    expect(lowered({ ...record, tapAreas: { calls: [FACE], journal: [TAB] } }, desk).tapAreas).toEqual({ calls: [FACE], journal: [TAB] });
  });
});

describe("--record", () => {
  test("drops a kind no longer seen, fills in what is missing, drops a difference no longer seen, and never adds", () => {
    const known: BrowserRecord = { keyboardNavigation: "off", knownDifferences: { add: "why", other: "why" }, faintText: { calls: faint(2).kinds, journal: faint(9).kinds }, tapAreas: { calls: [TAB, FACE], journal: [FACE] } };
    const run = seen({
      flows: [
        { name: "add", closes: true, chromium: back("x"), webkit: back("x") },
        { name: "other", closes: true, chromium: back("x"), webkit: lost },
      ],
      faintText: { calls: faint(5), journal: faint(4), fitness: faint(7) },
      // On calls the tab is fixed and a new kind is short (never added); the journal's is as it was; fitness is new to the record.
      phone: [read("calls", [tap("button.cal-face", "rare", 16, 22), tap("a.credit", "unmarked", 120, 17)]), read("journal", [tap("button.cal-face", "rare", 16, 22)]), read("fitness", [tap("a[link]", "common", 37, 46)])],
    });
    expect(lowered(known, run)).toEqual({
      keyboardNavigation: "off",
      knownDifferences: { other: "why" },
      faintText: { calls: faint(2).kinds, journal: faint(4).kinds, fitness: faint(7).kinds },
      tapAreas: { calls: [FACE], journal: [FACE], fitness: [TAB] },
    });
  });
});

describe("a run that passed over the page and the flow of a module that is not here", () => {
  // A made-up arrangement: the record holds the pond's page and its flow, between two others, and the run saw neither.
  const held: BrowserRecord = {
    keyboardNavigation: "off",
    knownDifferences: { "pond: open, Escape": "why the pond differs", add: "why" },
    faintText: { calls: faint(3).kinds, pond: faint(4).kinds, journal: faint(2).kinds },
    tapAreas: { calls: [FACE], pond: [TAB], journal: [] },
  };
  const passedOver = { modules: ["pond"], pages: ["pond"], flows: ["pond: open, Escape"] };
  const faces = [tap("button.cal-face", "rare", 16, 22)];
  const run = seen({ flows: [{ name: "add", closes: true, chromium: back("x"), webkit: lost }], faintText: { calls: faint(3), journal: faint(2) }, phone: [read("calls", faces), read("journal")] });

  test("has no problem for what the record holds of them; a run that was meant to see them has", () => {
    expect(laneProblems(run, held, passedOver)).toEqual([]);
    expect(laneProblems(run, held)).toEqual([
      `${RECORD_FILE}'s knownDifferences names "pond: open, Escape", which is no flow of the lane's: remove it.`,
      `${RECORD_FILE} holds kinds of faint text for pond, which the lane no longer counts: remove it.`,
      `${RECORD_FILE} holds kinds of short tap area for pond, which the lane no longer reads on a phone: remove it.`,
    ]);
  });

  test("--record lowers the rest and leaves what the record holds for them exactly as it is, in its place", () => {
    const lower = seen({ flows: [{ name: "add", closes: true, chromium: back("x"), webkit: back("x") }], faintText: { calls: faint(1), journal: faint(2), fitness: faint(1) }, phone: [read("calls"), read("journal")] });
    const written = lowered(held, lower, passedOver);
    expect(written).toEqual({
      keyboardNavigation: "off",
      knownDifferences: { "pond: open, Escape": "why the pond differs" },
      faintText: { calls: faint(1).kinds, pond: faint(4).kinds, journal: faint(2).kinds, fitness: faint(1).kinds },
      tapAreas: { calls: [], pond: [TAB], journal: [] },
    });
    expect(Object.keys(written.faintText)).toEqual(["calls", "pond", "journal", "fitness"]);
    expect(Object.keys(written.tapAreas)).toEqual(["calls", "pond", "journal"]);
    // Without the word that they were passed over, the same run would drop both: the fault this is for.
    expect(lowered(held, lower)).toEqual({ keyboardNavigation: "off", knownDifferences: {}, faintText: { calls: faint(1).kinds, journal: faint(2).kinds, fitness: faint(1).kinds }, tapAreas: { calls: [], journal: [] } });
    // And a run with nothing to lower writes the record back as it was, byte for byte.
    expect(JSON.stringify(lowered(held, run, passedOver))).toBe(JSON.stringify(held));
  });
});

describe(RECORD_FILE, () => {
  const file = JSON.parse(readFileSync(join(REPO, RECORD_FILE), "utf8")) as BrowserRecord;
  test("names only the lane's flows, counted pages and phone pages, with why for each difference", () => {
    for (const [name, why] of Object.entries(file.knownDifferences)) {
      expect(FLOWS.map((flow) => flow.name)).toContain(name);
      expect(why.trim()).not.toBe("");
    }
    expect(Object.keys(file.faintText).sort()).toEqual(CONTRASTED.map((page) => page.name).sort());
    for (const kinds of Object.values(file.faintText)) expect(kinds).toEqual([...new Set(kinds)].sort());
    expect(Object.keys(file.tapAreas).sort()).toEqual(PHONE.map((page) => page.name).sort());
    for (const kinds of Object.values(file.tapAreas)) expect(kinds).toEqual([...new Set(kinds)].sort());
    expect(["on", "off"]).toContain(file.keyboardNavigation);
  });
});
