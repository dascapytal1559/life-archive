// @vitest-environment jsdom
// A kind a module declares (its viewer.tsx's `calendar`), as the calendar takes it through its list (kindViews.ts),
// on made-up kinds read through the calendar's own loaders (load.ts), its server stood in for: a kind of card's chip
// with its count, toggled and kept in the address, its cards on the day and in the week's lanes; a kind of day total
// with a row over the week, stacked after those with an order, counted in the month and the year; a kind with an
// `order`, placed among the others where it says though declared after them (its chip, its row, its place in show=),
// its cards never drawn never asked for while its drawer still opens from the address; and none of them, when no module
// declares them. Beside them a made-up street's waves (testing.ts's WAVES, 1st by its order, with a row over the week),
// as friend map's Messages stands, and a made-up home's chores (5th, with their row over the week).

import "../../ui/testing/setup.ts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { addDays, dayStart } from "../../../src/time.ts";
import { fetchCalendarDays, fetchRows, fetchVolume, kindsOnce } from "../../api.ts";
import { moduleViewers, type ModuleViewer } from "../../modules.ts";
import type { ViewerDefinition } from "../../../sdk/viewer.ts";
import type { DayRow, KindSpec, Row } from "../../wire.ts";
import { CalendarView } from "./CalendarView.tsx";
import { calendarDayStart } from "./dates.ts";
import { cardOf, rowsOfKind, secondsCell, summaryNumber, textCell } from "./kind.ts";
import type { CalendarKindView } from "./kindView.ts";
import { chipNamed, choreDayRow, HOME, HOME_VIEWS, letterRow, POST, POST_MODULE, STREET, waveRow, WAVES } from "./testing.ts";

vi.mock("../../api.ts", async (original) => ({
  ...(await original<typeof import("../../api.ts")>()),
  kindsOnce: vi.fn(),
  fetchRows: vi.fn(),
  fetchCalendarDays: vi.fn(),
  fetchVolume: vi.fn(),
}));
// None as the console's other parts load (they read the list as they load); the made-up module's once the calendar asks.
vi.mock("../../modules.ts", async (original) => ({ ...(await original<typeof import("../../modules.ts")>()), moduleViewers: vi.fn(() => []) }));
// The drawer is the row drawer's own business (RowDrawer.test.tsx): here a stand-in that says which row it holds.
vi.mock("../../RowDrawer.tsx", () => ({ RowDrawer: ({ spec, id }: { spec: KindSpec; id: string }) => <div role="dialog" aria-label={`Row ${spec.kind}:${id}`} /> }));

/** A Tuesday, long past: its week runs from Monday the 9th. */
const DAY = "2026-03-10";

/** Kites flown: a made-up kind of card, its table "kites", each a card at its time, charted by flights for the year. */
const KITES: CalendarKindView = {
  kind: "kites",
  label: "Kites",
  one: "kite",
  many: "kites",
  icon: "workout",
  cards: {
    of: (rows) => rows.map((row) => cardOf("kites", row, Number(row.cells.when), secondsCell(row.cells.length), null, textCell(row.cells.what) ?? "Kite", "Flown")),
    year: { measure: "flights" },
  },
};

/** A wave over a line: the tides' own mark, a drawing a module brings (a stroked path) in place of a name. */
const TIDE_MARK = { path: "M3 15c3-4 6-4 9 0s6 4 9 0M3 20h18" };

/** High tides: a made-up kind of day total, of its module's day rows `tide_day`, with a row over the week. */
const TIDES: CalendarKindView = {
  kind: "tides",
  label: "Tides",
  one: "tide",
  many: "tides",
  icon: TIDE_MARK,
  total: { label: "High tides", one: "high tide", many: "high tides", of: (rows) => rowsOfKind(rows, "tide_day").reduce((sum, row) => sum + summaryNumber(row, "high"), 0) },
  weekRow: {
    label: "Tides",
    title: "The high tides each day",
    height: 28,
    cell: ({ rows, loading }) => {
      const high = TIDES.total!.of(rows);
      return loading || high === 0 ? null : <span className="tides-sum">{high} high</span>;
    },
  },
};

const tideRow = (high: number): DayRow => ({ module: "made-up-sea", kind: "tide_day", people: [], summary: { high } });
/** A kite flown at 10:00 on `DAY`, for half an hour. */
const KITE_ROW: Row = { id: "k1", at: calendarDayStart(DAY) + 4 * 3_600_000, cells: { when: calendarDayStart(DAY) + 4 * 3_600_000, what: "Red kite", length: 1800 } };

/** The made-up street's waves (testing.ts), with a row over the week as tall as friend map's Messaged row. */
const WAVES_VIEW: CalendarKindView = {
  ...WAVES,
  weekRow: { label: "Waved", title: "Whom you waved to each day", height: 36, cell: ({ rows, loading }) => (loading ? null : <span>{WAVES.total!.of(rows)} waves</span>) },
};

let declared: readonly CalendarKindView[] = [];
/** The made-up home's kinds, when it is on: declared before the others. */
let home: readonly CalendarKindView[] = [];
/** The made-up post's kinds, when it is on: declared after the others (its day rows are its own, testing.ts's letterRow). */
let post: readonly CalendarKindView[] = [];

beforeEach(() => {
  declared = [KITES, TIDES];
  home = [];
  post = [];
  vi.mocked(moduleViewers).mockImplementation((): readonly ModuleViewer[] => [
    ...(home.length > 0 ? [{ id: HOME, viewer: { aspects: [], views: [], calendar: home } as unknown as ViewerDefinition }] : []),
    { id: STREET, viewer: { aspects: [], views: [], calendar: [WAVES_VIEW] } as unknown as ViewerDefinition },
    { id: "made-up-sea", viewer: { aspects: [], views: [], calendar: declared } as unknown as ViewerDefinition },
    ...(post.length > 0 ? [{ id: POST_MODULE, viewer: { aspects: [], views: [], calendar: post } as unknown as ViewerDefinition }] : []),
  ]);
  vi.mocked(kindsOnce).mockResolvedValue([{ kind: "kites" } as KindSpec]);
  vi.mocked(fetchRows).mockImplementation(async (kind) => ({ total: kind === "kites" ? 1 : 0, offset: 0, rows: kind === "kites" ? [KITE_ROW] : [], people: {}, next: null }));
  vi.mocked(fetchCalendarDays).mockImplementation(async (from, to) => {
    const days = [];
    for (let day = from; day < to; day = addDays(day, 1)) if (day === DAY) days.push({ day, rows: [waveRow(5), tideRow(3)] });
    return { days, people: {}, hidden: {} };
  });
  vi.mocked(fetchVolume).mockResolvedValue({ grain: "day", measure: "flights", split: null, series: [], buckets: [{ day: DAY, at: dayStart(DAY), value: 1 }], end: 0, total: 1 } as unknown as Awaited<ReturnType<typeof fetchVolume>>);
});
afterEach(() => vi.clearAllMocks());

/** The calendar opened at `query`, its chips drawn. */
async function open(query: string) {
  history.replaceState(null, "", `/calendar${query}`);
  const view = render(<CalendarView />);
  const bar = await screen.findByRole("toolbar", { name: "What is shown" });
  // The bar is drawn empty until the kinds the archive serves are read (kindsOnce): wait for its chips.
  await waitFor(() => expect(within(bar).queryAllByRole("button").length).toBeGreaterThan(0));
  return { user: userEvent.setup(), bar, container: view.container };
}

const params = () => new URLSearchParams(location.search);
const chip = (name: string) => screen.getByRole("button", { name: chipNamed(name) });
/** The kinds the chips are, in their order: each chip's name without the count that comes after it once read. */
const names = (bar: HTMLElement) => within(bar).getAllByRole("button").map((button) => button.querySelector(".cal-kind__name")?.textContent ?? button.getAttribute("aria-label"));

test("a module's kind of card with no order has its chip after those with one, with its count; it toggles, and is kept in the address", async () => {
  const { user, bar } = await open(`?view=day&day=${DAY}`);
  expect(names(bar)).toEqual(["Waves", "Kites", "Tides"]);
  await waitFor(() => expect(chip("Kites").textContent).toContain("1"));
  expect(chip("Kites").getAttribute("title")).toBe("Hide kites · Kites: 1, 30 min in all");
  expect(chip("Kites").querySelector(".cal-kind__face")!.className).toBe("cal-kind__face cal-card--kites");
  await user.click(chip("Kites"));
  expect(chip("Kites").getAttribute("aria-pressed")).toBe("false");
  // Every kind but it, in the kinds' order, those with no order after the rest.
  expect(params().getAll("show")).toEqual(["waves", "tides"]);
  await user.click(chip("Kites"));
  expect(params().getAll("show")).toEqual([]);
});

test("its cards are on the day's list and in the week's lanes", async () => {
  await open(`?view=day&day=${DAY}`);
  const list = screen.getByRole("list", { name: "The day's events" });
  const kite = await within(list).findByRole("button", { name: /Red kite/ });
  expect(kite.className).toContain("cal-moment cal-card--kites");
  // Its icon is the day's line's dot, in its kind's colour, beside its card, and the card draws none of its own; as tall as its words, never as long as it ran.
  const dot = kite.closest("li")!.querySelector(".cal-tl__dot")!;
  expect(dot.className).toBe("cal-tl__dot cal-tldot cal-card--kites");
  expect(dot.querySelector("svg")).not.toBeNull();
  expect(kite.querySelector("svg")).toBeNull();
  expect(kite.style.height).toBe("");
  expect(fetchRows).toHaveBeenCalledWith("kites", expect.objectContaining({ choices: {} }), expect.anything(), expect.anything());
  history.replaceState(null, "", `/calendar?view=week&day=${DAY}`);
  render(<CalendarView />);
  const week = await screen.findByRole("region", { name: "The week's calendar" });
  const card = await within(week).findByRole("button", { name: /Red kite/ });
  expect(card.className).toContain("cal-wev cal-card--kites");
});

test("a module's kind of day total draws its row over the week after those with an order, and is counted in the month and the year", async () => {
  await open(`?view=week&day=${DAY}`);
  const week = screen.getByRole("region", { name: "The week's calendar" });
  await waitFor(() => expect(week.querySelector(`[data-day="${DAY}"] .cal-wrow--tides`)!.textContent).toBe("3 high"));
  const label = week.querySelector<HTMLElement>(".cal-wrow-label--tides")!;
  expect([label.textContent, label.title]).toEqual(["Tides", "The high tides each day"]);
  // Stacked under the Waved row (36 px), and the rows' height together where the week's cards are scrolled clear of them.
  expect(label.style.getPropertyValue("--cal-row-top")).toBe("36px");
  expect(label.style.getPropertyValue("--cal-row-h")).toBe("28px");
  expect(week.querySelector<HTMLElement>(".cal-wlist")!.style.getPropertyValue("--cal-rows")).toBe("64px");
  expect(week.querySelector(`[data-day="${addDays(DAY, 1)}"] .cal-wrow--tides`)!.childElementCount).toBe(0);
  await waitFor(() => expect(chip("Tides").textContent).toContain("3"));
  expect(chip("Tides").getAttribute("title")).toBe("Hide tides · High tides: 3");
  // Its chip draws its own mark as the console draws a named icon: the same box, one stroked path.
  const mark = chip("Tides").querySelector("svg.icon")!;
  expect([mark.getAttribute("viewBox"), mark.querySelector("path")!.getAttribute("d")]).toEqual(["0 0 24 24", TIDE_MARK.path]);

  history.replaceState(null, "", `/calendar?view=month&day=${DAY}`);
  render(<CalendarView />);
  const day = await screen.findByRole("button", { name: /^Tuesday 10 March 2026: 5 waves · 1 kite · 3 high tides\. Open the day\.$/ });
  expect([...day.querySelectorAll(".cal-mchip")].map((count) => [count.className, count.textContent])).toEqual([
    ["cal-mchip cal-card--waves", "5"],
    ["cal-mchip cal-card--kites", "1"],
    ["cal-mchip cal-card--tides", "3"],
  ]);
  // Its dot is a kind of card's alone.
  expect([...day.querySelectorAll(".cal-mdot")].map((dot) => dot.className)).toEqual(["cal-mdot cal-mdot--kites"]);
});

test("the year counts a module's kinds: one by its chart, one by its day rows", async () => {
  await open(`?view=year&day=${DAY}`);
  expect(await screen.findByRole("button", { name: "March 2026, 5 waves, 1 kite, 3 high tides: open the month" })).toBeTruthy();
  expect(fetchVolume).toHaveBeenCalledWith("kites", expect.objectContaining({ choices: {} }), "day", "flights", null, expect.anything(), "06:00");
  await waitFor(() => expect(chip("Tides").getAttribute("title")).toBe("Hide tides · High tides: 3, on 1 day"));
});

test("with neither declared, nothing of them shows and nothing of them is asked for", async () => {
  declared = [];
  // The home on beside the street, so the waves alone are not every kind there is (an address's default, said by no show=).
  home = HOME_VIEWS;
  const { bar } = await open(`?view=week&day=${DAY}&show=kites&show=waves`);
  expect(names(bar)).toEqual(["Waves"]);
  await waitFor(() => expect(fetchCalendarDays).toHaveBeenCalled());
  expect(fetchRows).not.toHaveBeenCalled();
  const week = screen.getByRole("region", { name: "The week's calendar" });
  expect(week.querySelector(".cal-wrow--tides, .cal-wrow-label--tides")).toBeNull();
  expect(week.querySelector<HTMLElement>(".cal-wlist")!.style.getPropertyValue("--cal-rows")).toBe("36px");
  // An address naming a kind no one declares leaves it out.
  expect(params().getAll("show")).toEqual(["waves"]);
});

/** The made-up post (testing.ts's POST: 4th by its order, its cards never drawn) as a module's page declares it, with its row over the week. */
const POST_VIEW: CalendarKindView = {
  ...POST,
  weekRow: {
    label: "Post",
    title: "The letters each day",
    height: 24,
    cell: ({ rows, loading }) => {
      const letters = POST.total!.of(rows);
      return loading || letters === 0 ? null : <span>{letters} letters</span>;
    },
  },
};

test("a kind with an order sits among the others where it says: its chip, its row over the week and its place in the address; its cards, never drawn, are never asked for, and its drawer opens from the address", async () => {
  declared = [];
  post = [POST_VIEW];
  home = HOME_VIEWS;
  vi.mocked(kindsOnce).mockResolvedValue([{ kind: "messages" }, { kind: "post" }, { kind: "chores" }] as KindSpec[]);
  vi.mocked(fetchCalendarDays).mockImplementation(async (from, to) => {
    const days = [];
    for (let day = from; day < to; day = addDays(day, 1)) if (day === DAY) days.push({ day, rows: [waveRow(5), letterRow(2, 1), choreDayRow(1, 1)] });
    return { days, people: {}, hidden: {} };
  });
  const { user, bar } = await open(`?view=week&day=${DAY}&open=post:7`);
  // Fourth by its order: after the street's Waves (1), before the home's Chores (5), though the home's kinds are declared first.
  expect(names(bar)).toEqual(["Waves", "Post", "Chores"]);
  const week = screen.getByRole("region", { name: "The week's calendar" });
  await waitFor(() => expect(week.querySelector(`[data-day="${DAY}"] .cal-wrow--post`)!.textContent).toBe("3 letters"));
  const labels = [...week.querySelectorAll<HTMLElement>("[class*='cal-wrow-label--']")];
  expect(labels.map((label) => [label.className, label.style.getPropertyValue("--cal-row-top")])).toEqual([
    ["cal-wrow-label cal-wrow-label--waves", "0px"],
    ["cal-wrow-label cal-wrow-label--post", "36px"],
    ["cal-wrow-label cal-wrow-label--chores", "60px"],
  ]);
  await waitFor(() => expect(chip("Post").textContent).toContain("3"));
  // Its table is never asked for its rows (nor named among those cut), the home's Chores' is.
  expect(vi.mocked(fetchRows).mock.calls.map(([kind]) => kind)).toContain("chores");
  expect(vi.mocked(fetchRows).mock.calls.map(([kind]) => kind)).not.toContain("post");
  expect(screen.queryByRole("status")).toBeNull();
  // Its card's drawer, which reads its own row, opens from the address all the same.
  expect(screen.getByRole("dialog", { name: "Row post:7" })).toBeTruthy();
  // In the address, in the kinds' order: the post 4th, after the street's Waves and before the home's Chores and Trips.
  await user.click(chip("Waves"));
  expect(params().getAll("show")).toEqual(["post", "chores", "trips"]);
});
