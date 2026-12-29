// @vitest-environment jsdom
// The calendar while another view is read (CalendarView.tsx's held view; ../../ui/slow.ts, ../../ui/atWork.ts): the view
// drawn and the chips stay as they were, the chips keeping their counts (so their widths) with their toggles doing
// nothing and the view not to be pressed; the bar is the view asked for at once; only past an instant is the calendar
// slow (the view and the chips faint, counts and all, the control pressed at work: an arrow, a key's arrow, the view
// chosen, a kind's menu), and a read answered within it shows none of that; the new view comes in one step; the first
// read shows no count at all, never "…"; a read that fails stops the control's work and says so. On made-up modules' kinds
// (testing.ts's street and home), its loaders stood in for.

import "../../ui/testing/setup.ts";
import "../../ui/testing/strict.ts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { addDays } from "../../../src/time.ts";
import type { ViewerDefinition } from "../../../sdk/viewer.ts";
import { kindsOnce } from "../../api.ts";
import { INSTANT_MS } from "../../ui/slow.ts";
import { moduleViewers } from "../../modules.ts";
import type { KindSpec } from "../../wire.ts";
import type { CalendarEvent } from "./calendar.ts";
import { CalendarView } from "./CalendarView.tsx";
import { calendarDayStart, shownDays } from "./dates.ts";
import { loadSpan, loadYear, type Span } from "./load.ts";
import { chipNamed, HOME, HOME_VIEWS, KNOCKS, PICNICS, STREET, WAVES } from "./testing.ts";

vi.mock("../../api.ts", async (original) => ({ ...(await original<typeof import("../../api.ts")>()), kindsOnce: vi.fn() }));
vi.mock("./load.ts", async (original) => ({ ...(await original<typeof import("./load.ts")>()), loadSpan: vi.fn(), loadYear: vi.fn() }));
vi.mock("../../modules.ts", async (original) => ({ ...(await original<typeof import("../../modules.ts")>()), moduleViewers: vi.fn(() => []) }));

/** A Tuesday, long past: its week runs from Monday the 9th; the week before from Monday the 2nd. */
const DAY = "2026-03-10";
const BEFORE = addDays(DAY, -7);

/** A knock on `day`, `hour` hours after its 06:00 start. */
const knock = (day: string, hour: number, row: string): CalendarEvent => {
  const at = calendarDayStart(day) + hour * 3_600_000;
  return { key: `knocks:${row}`, kind: "knocks", at, until: at + 600_000, length: 600, allDay: false, title: "Ada Sample", detail: "Signal", people: [1], others: 0, row: { kind: "knocks", id: row } };
};
/** Two knocks in DAY's week, eleven in the week before: counts of other widths. */
const EVENTS: CalendarEvent[] = [knock(DAY, 3, "1"), knock(DAY, 5, "2"), ...Array.from({ length: 11 }, (_, i) => knock(shownDays(BEFORE)[i % 7], 2 + i, `b${i}`))];

/** What holds the next reads back until the test lets them go (none: they answer at once), and what they then do. */
let gate: Promise<"answer" | "fail"> | null = null;

beforeEach(() => {
  gate = null;
  vi.mocked(moduleViewers).mockReturnValue([
    { id: HOME, viewer: { aspects: [], views: [], calendar: HOME_VIEWS } as ViewerDefinition },
    { id: STREET, viewer: { aspects: [], views: [], calendar: [WAVES, KNOCKS, PICNICS] } as ViewerDefinition },
  ]);
  vi.mocked(kindsOnce).mockResolvedValue((["knocks", "picnics", "chores"] as const).map((kind) => ({ kind }) as KindSpec));
  vi.mocked(loadYear).mockResolvedValue({});
  vi.mocked(loadSpan).mockImplementation(async (mode, days, from, to, ticked) => {
    const held = gate;
    if (held && (await held) === "fail") throw new Error("the archive did not answer");
    const span: Span = { mode, from, to, ticked, events: EVENTS.filter((event) => event.at >= from && event.at < to), rows: Object.fromEntries(days.map((day) => [day, []])), people: { 1: "Ada Sample" }, names: {}, hidden: {}, cut: [] };
    return span;
  });
});
afterEach(() => vi.clearAllMocks());

/** Holds the reads from now on back until the returned function lets them go, answered or failed. */
function holdReads(): (outcome?: "answer" | "fail") => Promise<void> {
  let release!: (outcome: "answer" | "fail") => void;
  gate = new Promise((done) => (release = done));
  return async (outcome = "answer") => {
    gate = null;
    await act(async () => release(outcome));
  };
}

/** The calendar opened at `query`, its first read done unless it is held. */
async function open(query: string, { first = true } = {}) {
  history.replaceState(null, "", `/calendar${query}`);
  const view = render(<CalendarView />);
  await screen.findByRole("toolbar", { name: "What is shown" });
  if (first) await waitFor(() => expect(count("Knocks")).not.toBeNull());
  return { user: userEvent.setup(), root: view.container.querySelector<HTMLElement>(".cal")!, body: view.container.querySelector<HTMLElement>(".cal__body")! };
}

/**
 * Puts the instant (../../ui/slow.ts) on a test clock from now on, one that moves only as the test moves it, and gives
 * a user who presses on that clock: on the real clock a loaded machine let the instant pass before the test looked within it. Only the
 * timeouts are faked; the reads and React's work run as ever. The testing library waits on a zero timeout after each
 * step, and moves a fake clock past it only when it finds jest's, so it is handed one to move.
 */
function onTestClock() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("jest", { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) });
  onTestFinished(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  return userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
}

const params = () => new URLSearchParams(location.search);
const chip = (name: string) => within(screen.getByRole("toolbar", { name: "What is shown" })).getByRole("button", { name: chipNamed(name) });
/** A chip's count as it stands in the chip (held, hidden or shown), or null with none. */
const count = (name: string) => chip(name).querySelector(".cal-kind__count")?.textContent?.trim() ?? null;
const button = (name: string) => screen.getByRole("button", { name });
/** The days whose heads the week drawn has. */
const heads = (body: HTMLElement) => [...body.querySelectorAll<HTMLElement>("[data-day]")].map((day) => day.dataset.day);
/** The controls at work. */
const atWork = () => [...document.querySelectorAll("[data-at-work]")].map((control) => control.getAttribute("aria-label") ?? control.textContent);

test("while the week before is read, the week drawn and its chips stay as they were, held and not to be pressed; past an instant they are faint, the arrow at work; then the new week comes in one step", async () => {
  const { root, body } = await open(`?view=week&day=${DAY}`);
  expect(count("Knocks")).toBe("2");
  const user = onTestClock();
  const answer = holdReads();
  await user.click(button("Previous week"));

  // At once: the bar is the week asked for; the week drawn is held, its chips keeping their counts (so their widths),
  // their toggles doing nothing, the view not to be pressed.
  expect(params().get("day")).toBe(BEFORE);
  expect(heads(body)).toEqual(shownDays(DAY));
  expect(body.hasAttribute("inert")).toBe(true);
  expect(body.getAttribute("aria-busy")).toBe("true");
  expect(count("Knocks")).toBe("2");
  expect(chip("Knocks").getAttribute("aria-disabled")).toBe("true");
  // Its tooltip no longer says a count that is out of date.
  expect(chip("Knocks").getAttribute("title")).toBe("Hide knocks");
  await user.click(chip("Waves"));
  expect(chip("Waves").getAttribute("aria-pressed")).toBe("true");
  // Within the instant nothing shows that it waits.
  act(() => vi.advanceTimersByTime(INSTANT_MS - 1));
  expect(root.classList.contains("cal--slow")).toBe(false);
  expect(atWork()).toEqual([]);

  // Past it: faint, the counts still shown (calendar.css), the arrow pressed at work and no other control.
  act(() => vi.advanceTimersByTime(1));
  expect(root.classList.contains("cal--slow")).toBe(true);
  expect(atWork()).toEqual(["Previous week"]);
  expect(button("Previous week").getAttribute("aria-busy")).toBe("true");
  expect(count("Knocks")).toBe("2");

  await answer();
  await waitFor(() => expect(heads(body)).toEqual(shownDays(BEFORE)));
  expect(count("Knocks")).toBe("11");
  expect(body.hasAttribute("inert")).toBe(false);
  expect(body.hasAttribute("aria-busy")).toBe(false);
  expect(root.classList.contains("cal--slow")).toBe(false);
  expect(atWork()).toEqual([]);
  expect(chip("Knocks").hasAttribute("aria-disabled")).toBe(false);
  expect(chip("Knocks").getAttribute("title")).toMatch(/^Hide knocks · Knocks: 11/);
});

test("a read answered within an instant shows nothing of waiting: no faint view, no control at work", async () => {
  const { root, body } = await open(`?view=week&day=${DAY}`);
  const seen = new Set<string>();
  const watch = new MutationObserver(() => {
    if (root.classList.contains("cal--slow")) seen.add("slow");
    if (root.querySelector("[data-at-work]")) seen.add("at work");
  });
  watch.observe(root, { attributes: true, subtree: true });
  const user = onTestClock();
  const answer = holdReads();
  await user.click(button("Next week"));
  await act(() => vi.advanceTimersByTimeAsync(INSTANT_MS - 1));
  await answer();
  // Long past the instant, nothing has shown since.
  await act(() => vi.advanceTimersByTimeAsync(INSTANT_MS * 3));
  expect(heads(body)).toEqual(shownDays(addDays(DAY, 7)));
  watch.disconnect();
  expect([...seen]).toEqual([]);
});

test("the control at work is the one that asked: a key's arrow, the view chosen, a kind's menu of ticks; the view and the chips held meanwhile", async () => {
  const { user, root, body } = await open(`?view=week&day=${DAY}`);
  let answer = holdReads();
  // → is the next arrow's.
  await user.keyboard("{ArrowRight}");
  await waitFor(() => expect(atWork()).toEqual(["Next week"]));
  await answer();
  await waitFor(() => expect(root.classList.contains("cal--slow")).toBe(false));

  // A view chosen: the view asked for is chosen at once and at work; the week stays drawn until the month comes.
  answer = holdReads();
  await user.click(screen.getByRole("radio", { name: "Month" }));
  expect(screen.getByRole("radio", { name: "Month" }).getAttribute("aria-checked")).toBe("true");
  expect(body.querySelector('[aria-label="The week\'s calendar"]')).not.toBeNull();
  await waitFor(() => expect(atWork()).toEqual(["Month"]));
  await answer();
  await waitFor(() => expect(screen.getByRole("region", { name: "The month's calendar" })).toBeTruthy());
  expect(atWork()).toEqual([]);

  // A tick of a kind's menu: its caret at work, its toggle doing nothing, its menu still open to tick again.
  answer = holdReads();
  await user.click(chip("Which knocks"));
  await user.click(screen.getByRole("menuitemcheckbox", { name: "Unknown knocks" }));
  expect(params().getAll("knocks")).toEqual(["unknown"]);
  expect(chip("Knocks").getAttribute("aria-disabled")).toBe("true");
  await waitFor(() => expect(atWork()).toEqual(["Which knocks"]));
  expect(chip("Which knocks").hasAttribute("aria-disabled")).toBe(false);
  await user.click(screen.getByRole("menuitemcheckbox", { name: "Missed knocks" }));
  expect(params().getAll("knocks")).toEqual(["unknown", "missed"]);
  await answer();
  await waitFor(() => expect(atWork()).toEqual([]));
});

test("the first read has no count to keep: the chips show none, never a placeholder, and grow once as their counts come", async () => {
  const answer = holdReads();
  const { body } = await open(`?view=week&day=${DAY}`, { first: false });
  await waitFor(() => expect(vi.mocked(loadSpan)).toHaveBeenCalled());
  expect(count("Knocks")).toBeNull();
  expect(screen.getByRole("toolbar", { name: "What is shown" }).textContent).not.toContain("…");
  // Nothing is held: the view is drawn empty, busy, and can be pressed.
  expect(body.hasAttribute("inert")).toBe(false);
  expect(screen.getByRole("region", { name: "The week's calendar" }).getAttribute("aria-busy")).toBe("true");
  await answer();
  await waitFor(() => expect(count("Knocks")).toBe("2"));
});

test("a read that fails stops the control's work and says so, the view still held as it was", async () => {
  const { user, root, body } = await open(`?view=week&day=${DAY}`);
  const fail = holdReads();
  await user.click(button("Previous week"));
  await waitFor(() => expect(atWork()).toEqual(["Previous week"]));
  await fail("fail");
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(atWork()).toEqual([]);
  expect(heads(body)).toEqual(shownDays(DAY));
  expect(body.hasAttribute("inert")).toBe(true);
  expect(root.classList.contains("cal--slow")).toBe(true);
  // Asked again, it reads again.
  await user.click(button("Previous week"));
  await waitFor(() => expect(heads(body)).toEqual(shownDays(addDays(BEFORE, -7))));
  expect(screen.queryByRole("alert")).toBeNull();
});

test("a second → while the view is held, the focus pushed out of it, still brings the focus into the day that comes", async () => {
  const { user, body } = await open(`?view=day&day=${DAY}`);
  within(screen.getByRole("list", { name: "The day's events" })).getAllByRole("button")[0]!.focus();
  expect(body.contains(document.activeElement)).toBe(true);
  const answer = holdReads();
  await user.keyboard("{ArrowRight}");
  expect(params().get("day")).toBe(addDays(DAY, 1));
  expect(body.hasAttribute("inert")).toBe(true);
  // A browser pushes the focus out of an inert view (jsdom does not): onto nothing.
  (document.activeElement as HTMLElement).blur();
  await user.keyboard("{ArrowRight}");
  expect(params().get("day")).toBe(addDays(DAY, 2));
  await answer();
  await waitFor(() => expect(body.hasAttribute("inert")).toBe(false));
  await waitFor(() => expect(body.contains(document.activeElement)).toBe(true));
});
