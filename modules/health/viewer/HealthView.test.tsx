// @vitest-environment jsdom
// The Medical record page's controls (HealthView.tsx, RangeInfo.tsx), on a made-up medical record alone (below) with the
// module's route stood in for: Group by (one radio group, one Tab
// stop, the arrows choosing, the address following, its visible name said once), a result's grade opening how it is
// judged (the seam's dialog: named, the focus on its ✕, kept inside, back on the grade by Escape, the ✕ or a press on
// the dimmed page), the folds by category, a source's stars on Sources (a note the focus shows), and axe.

// What jsdom lacks for the seam's controls, and React's StrictMode, as the page is drawn: the SDK's start of a test.
import "life-archive/sdk/testingDom.ts";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { HealthAnswer, HealthSource, HealthTest, Limits, PhysicalAnswer, Rung, Stars, Status } from "../wire.ts";
import { HealthView } from "./HealthView.tsx";
import { HEALTH_TABS } from "./tabs.ts";

// A made-up record, shaped as the server answers (../server/judge.ts's healthAnswer, which this jsdom test cannot load):
// two results in two categories, one out and one in range, judged by one guideline with stars, beside a lab's interval.
const limits = (low: number | null, high: number | null): Limits => ({ low, high, lowOpen: false, highOpen: false });
const source = (key: string, name: string, stars: Stars, starsWhy: string): HealthSource => ({
  key,
  name,
  citation: "a made-up citation",
  url: null,
  kind: "reference-interval",
  publishes: "an interval for adults",
  taken: "as published",
  uncovered: "nothing",
  wordingFrom: "its own words",
  stars,
  starsWhy,
  links: [],
});
const RUNGS: Rung[] = [
  { ...limits(135, 145), grade: "in", side: "in", source: "guide", label: null },
  { ...limits(145, 150), grade: "mild", side: "above", source: "guide", label: null },
  { ...limits(150, null), grade: "out", side: "above", source: "guide", label: null },
  { ...limits(null, 135), grade: "out", side: "below", source: "guide", label: null },
];
const result = (key: string, name: string, system: string, status: Status, value: number): HealthTest => ({
  key,
  name,
  unit: "mmol/L",
  system,
  kind: "number",
  status,
  margin: status === "in" ? 0.4 : -0.2,
  points: [
    {
      date: "2025-03-01",
      age: 39,
      value,
      qualifier: null,
      text: null,
      unit: "mmol/L",
      printed: name,
      status,
      limits: limits(135, 145),
      by: "guide",
      labRange: "135-145",
      lab: "a sample lab",
      sources: ["a made-up report p1"],
      alsoAs: [],
      note: null,
      uncertain: null,
      immunotherapy: null,
      filed: null,
    },
  ],
  bands: [{ ...limits(135, 145), from: "2025-01-01", to: "2026-10-16", rungs: RUNGS }],
  rungs: RUNGS,
  scale: [130, 155],
  authority: {
    source: "guide",
    note: null,
    specifics: null,
    bands: [{ ...limits(135, 145), sex: null, ages: null }],
    lines: [
      { side: "above", source: "guide" },
      { side: "below", source: "guide" },
    ],
    gradings: [
      { side: "above", source: "guide", note: null },
      { side: "below", source: null, note: null },
    ],
  },
  noAuthority: null,
  screen: null,
  treatment: null,
});
const ANSWER: HealthAnswer = {
  born: "1986-01-01",
  sex: "male",
  today: "2026-10-16",
  span: { from: "2025-01-01", to: "2026-10-16" },
  tests: [result("sodium", "Sodium", "Kidneys", "out", 152), result("ferritin", "Ferritin", "Iron", "in", 140)],
  systems: [
    { key: "kidney", name: "Kidneys" },
    { key: "iron", name: "Iron" },
  ],
  sources: [source("guide", "a guideline", 3, "A national body's guideline, reviewed by its peers."), source("lab", "a lab's interval", 1, "One lab's interval, chosen once.")],
  stars: { 0: "No authority.", 1: "One lab's word.", 2: "A body's word.", 3: "A guideline." },
  rangesVersion: "1",
  physical: [],
  peak: null,
  exercise: false,
  records: { immunisations: [], protection: [], medicines: [], services: [], pbs: [], treatments: [], transcriptions: [] },
  unread: [],
  importedAt: null,
};
const ALL = HEALTH_TABS.find((tab) => tab.key === "")!;
const SOURCES = HEALTH_TABS.find((tab) => tab.sources)!;
const PATH = "/console/medical-record";

beforeEach(() => {
  history.replaceState(null, "", PATH);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(ANSWER), { status: 200, headers: { "content-type": "application/json" } })));
});
afterEach(() => (cleanup(), vi.unstubAllGlobals(), localStorage.clear()));

async function page(tab = ALL) {
  // Inside a main, as the console draws a view.
  render(
    <main>
      <HealthView tab={tab} tabPath={(t) => `${PATH}${t.key ? `/${t.key}` : ""}`} exercisePath="/console/fitness" above={() => null} />
    </main>,
  );
  await screen.findByText(/Judged for a/);
  return userEvent.setup();
}

/** Two frames: a dialog takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const focused = () => document.activeElement;
const groupBy = () => screen.getByRole("radiogroup", { name: "Group by" });
const radio = (name: string) => within(groupBy()).getByRole("radio", { name });
const dialog = () => screen.queryByRole("dialog");
const firstGrade = () => screen.getAllByRole("button", { name: /: how this is judged$/ })[0];

async function noViolations(context: Element = document.body) {
  const result = await axe.run(context, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("the made-up record has results to show", () => {
  expect(ANSWER.tests.length).toBeGreaterThan(1);
});

test("Group by is one radio group named once, Status chosen, its look the page's own part", async () => {
  await page();
  expect(groupBy().getAttribute("data-part")).toBe("health-group-by");
  expect(within(groupBy()).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Status", "Category"]);
  expect(radio("Status").getAttribute("aria-checked")).toBe("true");
  expect(radio("Category").getAttribute("aria-checked")).toBe("false");
  expect(radio("Status").hasAttribute("data-checked")).toBe(true);
  // Its visible name is said by the group's label, not again as text beside it.
  expect(screen.getByText("Group by").getAttribute("aria-hidden")).toBe("true");
  expect(groupBy().parentElement!.className).toBe("health__group-by");
});

test("Group by is one Tab stop, on the one chosen; the arrows choose, the address and the page follow", async () => {
  const user = await page();
  radio("Status").focus();
  expect(radio("Status").tabIndex).toBe(0);
  expect(radio("Category").tabIndex).toBe(-1);
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(radio("Category"));
  expect(radio("Category").getAttribute("aria-checked")).toBe("true");
  expect(new URLSearchParams(location.search).get("group")).toBe("category");
  // By category, each heading folds its section.
  expect(screen.getAllByRole("button", { expanded: true }).some((b) => b.classList.contains("health__fold"))).toBe(true);
  // Tab leaves the group: the other radio is no stop.
  await user.tab();
  expect(focused()).not.toBe(radio("Status"));
  expect(groupBy().contains(focused())).toBe(false);
  await user.tab({ shift: true });
  expect(focused()).toBe(radio("Category"));
  // The arrows wrap; a press chooses too.
  await user.keyboard("{ArrowRight}");
  expect(radio("Status").getAttribute("aria-checked")).toBe("true");
  expect(new URLSearchParams(location.search).get("group")).toBeNull();
  await user.click(radio("Category"));
  expect(radio("Category").getAttribute("aria-checked")).toBe("true");
});

test("back and forward restore the grouping the address held", async () => {
  await page();
  act(() => {
    history.pushState(null, "", `${PATH}?group=category`);
    dispatchEvent(new PopStateEvent("popstate"));
  });
  expect(radio("Category").getAttribute("aria-checked")).toBe("true");
});

test("a category's fold says whether it is open, and folds and unfolds its results", async () => {
  const user = await page();
  await user.click(radio("Category"));
  const fold = document.querySelector<HTMLButtonElement>(".health__fold")!;
  const section = fold.closest("section")!;
  const cards = () => section.querySelectorAll("article").length;
  expect(fold.getAttribute("aria-expanded")).toBe("true");
  expect(cards()).toBeGreaterThan(0);
  await user.click(fold);
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  expect(cards()).toBe(0);
  await user.keyboard("{Enter}");
  expect(fold.getAttribute("aria-expanded")).toBe("true");
});

test("a result's places open and shut, the panel out of reach while shut", async () => {
  const user = await page();
  const toggle = document.querySelector<HTMLButtonElement>(".collapse__toggle")!;
  const panel = document.getElementById(toggle.getAttribute("aria-controls")!)!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(panel.hasAttribute("inert")).toBe(true);
  await user.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(panel.hasAttribute("inert")).toBe(false);
});

test("the latest physical assessment is open and an earlier one folded, and a report that lacks nothing gets no empty sentence", async () => {
  const assessment = (date: string, vo2: number, missing: string[]): PhysicalAnswer => ({
    file: `${date}_Physical_Assessment.pdf`,
    date,
    printed: date,
    groups: [{ from: "everlab-test", numbers: [{ label: "VO₂ max", value: vo2, text: null, unit: "mL/kg/min", everlab: null, status: null, page: 11 }] }],
    zones: [],
    missing,
    unexplained: "The report shows no method.",
  });
  const physical = [assessment("2026-02-20", 41.2, []), assessment("2025-09-12", 38.6, ["Balance"])];
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...ANSWER, physical }), { status: 200, headers: { "content-type": "application/json" } })));
  await page();
  const card = (vo2: string) => screen.getByText(vo2).closest<HTMLElement>(".fitness__card")!;
  const [latest, earlier] = [card("41.2 mL/kg/min"), card("38.6 mL/kg/min")];
  expect(within(latest).queryByRole("button")).toBeNull();
  expect(latest.textContent).not.toMatch(/Not in the printout either/);
  expect(earlier.textContent).toMatch(/Not in the printout either: Balance\./);
  expect(within(earlier).getByRole("button", { expanded: false }).textContent).toMatch(/^Its 1 number$/);
});

test("a grade opens how it is judged: a dialog named by the test, the focus on its ✕ and kept inside, Escape giving it back to the grade", async () => {
  const user = await page();
  const grade = firstGrade();
  expect(grade.getAttribute("aria-haspopup")).toBe("dialog");
  grade.focus();
  await user.keyboard("{Enter}");
  await settled();
  const shown = dialog()!;
  expect(shown).not.toBeNull();
  expect(shown.getAttribute("aria-modal")).toBe("true");
  expect(shown.getAttribute("data-part")).toBe("range-info");
  expect(screen.getByRole("dialog", { name: ANSWER.tests[0].name })).toBe(shown);
  expect(within(shown).getByRole("heading", { level: 2 }).textContent).toBe(ANSWER.tests[0].name);
  const close = within(shown).getByRole("button", { name: "Close" });
  expect(focused()).toBe(close);
  // Shift+Tab from the first control wraps to the last inside it.
  await user.tab({ shift: true });
  expect(shown.contains(focused())).toBe(true);
  await user.keyboard("{Escape}");
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(grade);
});

test("its ✕ closes it, the focus back on the grade", async () => {
  const user = await page();
  const grade = firstGrade();
  await user.click(grade);
  await settled();
  await user.click(within(dialog()!).getByRole("button", { name: "Close" }));
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(grade);
});

test("a press on the dimmed page closes it, the dim its own (the page's part follows the seam's scrim)", async () => {
  const user = await page();
  const grade = firstGrade();
  await user.click(grade);
  await settled();
  const scrim = document.querySelector<HTMLElement>('[data-part="dialog-scrim"]')!;
  expect(scrim.nextElementSibling).toBe(dialog());
  await user.click(scrim);
  expect(dialog()).toBeNull();
  await settled();
  expect(focused()).toBe(grade);
});

test("on Sources, a source's stars carry the why of them as a note a press or the keyboard shows, named in words", async () => {
  const user = await page(SOURCES);
  const [first, second] = ANSWER.sources;
  const stars = screen.getByRole("button", { name: `${first.stars} of 3 stars` });
  expect(stars.textContent).toBe("★★★");
  expect(stars.classList.contains("stars")).toBe(true);
  expect(stars.getAttribute("data-part")).toBe("tip-on");
  expect(stars.hasAttribute("title")).toBe(false);
  const note = document.getElementById(stars.getAttribute("aria-describedby")!)!;
  expect(note.getAttribute("role")).toBe("tooltip");
  expect(note.textContent).toBe(first.starsWhy);
  expect(note.hasAttribute("data-open")).toBe(false);
  // A tap shows it (no pointer rests on a phone).
  await user.click(stars);
  await settled();
  expect(note.hasAttribute("data-open")).toBe(true);
  // The next source's, by the keyboard: Tab to it.
  const next = screen.getByRole("button", { name: `${second.stars} of 3 stars` });
  await user.tab();
  expect(focused()).toBe(next);
  await settled();
  expect(document.getElementById(next.getAttribute("aria-describedby")!)!.hasAttribute("data-open")).toBe(true);
});

test("axe finds nothing wrong: the page, by category, and with how a result is judged open", async () => {
  const user = await page();
  await noViolations();
  await user.click(radio("Category"));
  await noViolations();
  await user.click(firstGrade());
  await settled();
  await noViolations();
});

test("axe finds nothing wrong on Sources", async () => {
  await page(SOURCES);
  await noViolations();
});
