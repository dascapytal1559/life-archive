// @vitest-environment jsdom
// The calendar's bar, its day and its week on the seam (CalendarView.tsx with its loaders stood in for, its drawer a
// stand-in), on made-up modules' kinds as a module declares them (testing.ts's street's waves, knocks and picnics,
// standing where friend map's Messages, Calls and Hangouts stand, and its home's chores, with their row over the week,
// and trips; the core declares none): the views a radio group, Today a Tab stop that cannot act on
// today, the kind chips a toolbar of toggle buttons named by the words they show, the Knocks chip's caret a menu of tick
// items among them; a view opened from inside the calendar taking the focus; the day's moments one Tab stop stepped
// from anywhere; the week one Tab stop, a kind's row's buttons among its stops; the panel a kind brings beside the day
// (on a phone's week a chip among the kinds' opening it), and the day with none; where a person a card or a day row names leads, as their module says, or nowhere; an event drawn
// as several cards (over a day's end, or a kind's several of one row) marked and lit as one; a card drawn inside
// another counted as its own kind on the chips and the month; axe on each.

import "../../ui/testing/setup.ts";
import "../../ui/testing/strict.ts";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { addDays } from "../../../src/time.ts";
import type { ViewerDefinition } from "../../../sdk/viewer.ts";
import { kindsOnce } from "../../api.ts";
import { moduleViewers, type ModuleViewer } from "../../modules.ts";
import { Stop } from "../../ui/stops.tsx";
import type { PersonLink } from "../../VirtualTable.tsx";
import type { KindSpec } from "../../wire.ts";
import type { CalendarEvent } from "./calendar.ts";
import { CalendarView } from "./CalendarView.tsx";
import { calendarDayOf, calendarDayStart, longDateText } from "./dates.ts";
import type { CalendarKindView, KindDayPanel } from "./kindView.ts";
import { loadSpan, loadYear, type Span } from "./load.ts";
import { chipNamed, choreDayRow, HOME, HOME_VIEWS, KNOCKS, PICNICS, STREET, waveRow, wavedRow, WAVES } from "./testing.ts";

vi.mock("../../api.ts", async (original) => ({ ...(await original<typeof import("../../api.ts")>()), kindsOnce: vi.fn() }));
vi.mock("./load.ts", async (original) => ({ ...(await original<typeof import("./load.ts")>()), loadSpan: vi.fn(), loadYear: vi.fn() }));
// None as the console's other parts load; the made-up street's once the calendar asks.
vi.mock("../../modules.ts", async (original) => ({ ...(await original<typeof import("../../modules.ts")>()), moduleViewers: vi.fn(() => []) }));
// The archive's console, not the demo, unless a test says a demo's opening day.
const build = vi.hoisted(() => ({ opensOn: null as string | null }));
vi.mock("../../workspace.ts", async (original) => ({
  ...(await original<typeof import("../../workspace.ts")>()),
  get DEMO_OPENS_ON() {
    return build.opensOn;
  },
}));
// The drawer is the row drawer's own business (RowDrawer.test.tsx): here a stand-in that says which card it holds, and
// where a person it names leads (its `person`: a link's words, or "plain words" for null).
vi.mock("../../RowDrawer.tsx", () => ({
  RowDrawer: ({ id, onClose, person }: { id: string; onClose: () => void; person?: PersonLink | null }) => (
    <div role="dialog" aria-label={`Card ${id}`} data-person={person === null ? "plain words" : person === undefined ? "narrows" : person.title("Ada Sample")}>
      <button type="button" onClick={onClose}>
        Close the card
      </button>
    </div>
  ),
}));

/** A Tuesday, long past: its week runs from Monday the 9th. */
const DAY = "2026-03-10";
const NEXT = addDays(DAY, 1);
const PEOPLE: Record<number, string> = { 1: "Ada Sample", 2: "Bruno Placeholder", 3: "Cleo Example", 4: "Dev Testington", 5: "Esme Fictional", 6: "Felix Demo", 7: "Gia Madeup" };
const PEOPLE_IN_ORDER = Object.values(PEOPLE);

/** A knock on `day`, `hour` hours after its 06:00 start, by person `id`. */
const call = (day: string, hour: number, id: number, row: string, kind = "knocks"): CalendarEvent => {
  const at = calendarDayStart(day) + hour * 3_600_000;
  return { key: `${kind}:${row}`, kind, at, until: at + 600_000, length: 600, allDay: false, title: PEOPLE[id], detail: "Signal", people: [id], others: 0, row: { kind, id: row } };
};
const EVENTS: CalendarEvent[] = [call(DAY, 3, 1, "1"), call(DAY, 7, 2, "2"), call(DAY, 12, 3, "3", "picnics"), call(NEXT, 4, 4, "4")];
/** The day's rows: its 120 waves, whom he waved to (Ada most), and its chores, two of three done. */
const ROWS = [waveRow(120), ...[1, 2, 3, 4, 5, 6, 7].map((id) => wavedRow(id, 20 - id)), choreDayRow(2, 3)];

/** Where the made-up street's people lead, as its page half says (its `person`). */
const opened: number[] = [];
const TO_DOORSTEP: PersonLink = { open: (id) => opened.push(id), title: (name) => `${name} on the doorstep` };

/** The street's waves, with a row over the week: a button for each neighbour he waved to, leading where the calendar says the row's module's people lead. */
const WAVES_VIEW: CalendarKindView = {
  ...WAVES,
  weekRow: {
    label: "Waved",
    title: "Whom you waved to each day",
    height: 36,
    cell: ({ day, loading, rows, names, personLink }) =>
      loading || !rows.some((row) => row.kind === "waved") ? null : (
        <span role="group" aria-label="Whom you waved to">
          {rows.filter((row) => row.kind === "waved").map((row) => {
            const id = row.people[0]!;
            const link = personLink(row.module);
            return (
              <Stop key={id} stop={`${day}:wave:${id}`} title={link?.title(names[row.module]?.[id] ?? "") ?? ""} onClick={() => link?.open(id)}>
                {names[row.module]?.[id]}
              </Stop>
            );
          })}
        </span>
      ),
  },
};

/** The street's panel beside the day: how many cards it was given and whom it may show, and a switch for the hidden; its chip on a phone counts whom he waved to. */
const PANEL: KindDayPanel = {
  label: "The street on the day",
  chip: { name: "Neighbours", icon: "group", count: ({ rows }) => rows.filter((row) => row.kind === "waved").length },
  content: ({ cards, rows, loading, showHidden, onShowHidden, personLink }) => (
    <div>
      <p>{loading ? "…" : `${cards.length} cards, ${rows.length} rows`}</p>
      <p>{personLink(STREET)?.title("Ada Sample") ?? "plain words"}</p>
      <button type="button" aria-pressed={showHidden} onClick={() => onShowHidden(!showHidden)}>
        The hidden
      </button>
    </div>
  ),
};

/**
 * What the made-up street's page half declares: its kinds (waves with a panel unless `panel` is false, its chip unless
 * `chip` is false), and its `person` unless `person` is false.
 */
function street({ panel = true, chip = true, person = true } = {}): ModuleViewer {
  const waves: CalendarKindView = panel ? { ...WAVES_VIEW, dayPanel: chip ? PANEL : { label: PANEL.label, content: PANEL.content } } : WAVES_VIEW;
  return { id: STREET, viewer: { aspects: [], views: [], calendar: [waves, KNOCKS, PICNICS], ...(person ? { person: TO_DOORSTEP } : {}) } as ViewerDefinition };
}

/** What the made-up home's page half declares: its chores, with their row over the week, and its trips; nothing of its people. */
const home = (): ModuleViewer => ({ id: HOME, viewer: { aspects: [], views: [], calendar: HOME_VIEWS } as ViewerDefinition });

beforeEach(() => {
  opened.length = 0;
  vi.mocked(moduleViewers).mockReturnValue([home(), street()]);
  vi.mocked(kindsOnce).mockResolvedValue((["knocks", "picnics", "chores"] as const).map((kind) => ({ kind }) as KindSpec));
  vi.mocked(loadYear).mockResolvedValue({});
  vi.mocked(loadSpan).mockImplementation(async (mode, days, from, to, ticked) => {
    const span: Span = {
      mode,
      from,
      to,
      ticked,
      events: EVENTS.filter((event) => event.at >= from && event.at < to),
      rows: Object.fromEntries(days.map((day) => [day, day === DAY ? ROWS : []])),
      people: PEOPLE,
      names: { [STREET]: PEOPLE },
      hidden: {},
      cut: [],
    };
    return span;
  });
});
afterEach(() => {
  build.opensOn = null;
  vi.clearAllMocks();
});

/** The calendar opened at `query`, its first read done. */
async function open(query: string) {
  history.replaceState(null, "", `/calendar${query}`);
  const view = render(<CalendarView />);
  await screen.findByRole("toolbar", { name: "What is shown" });
  await waitFor(() => expect(screen.getAllByRole("button", { name: /Ada Sample/ }).length).toBeGreaterThan(0));
  return { user: userEvent.setup(), container: view.container };
}

const focused = () => document.activeElement as HTMLElement;
const params = () => new URLSearchParams(location.search);
const mode = (name: string) => screen.getByRole("radio", { name });
const chip = (name: string) => screen.getByRole("button", { name: chipNamed(name) });
const moment = (name: RegExp) => within(screen.getByRole("list", { name: "The day's events" })).getByRole("button", { name });
const weekRegion = () => screen.getByRole("region", { name: "The week's calendar" });
const head = (day: string) => weekRegion().querySelector<HTMLElement>(`[data-day="${day}"] .cal-day`)!;
/** Waits two frames: what a popup schedules as it opens. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
const axeCheck = async (container: Element) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

test("the views are a radio group: one Tab stop on the view shown, each its key in its tooltip and as its shortcut", async () => {
  await open(`?view=week&day=${DAY}`);
  const group = screen.getByRole("radiogroup", { name: "Day, week, month or year" });
  expect(group.getAttribute("data-part")).toBe("cal-modes");
  expect(within(group).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Day", "Week", "Month", "Year"]);
  expect(mode("Week").getAttribute("aria-checked")).toBe("true");
  expect(mode("Week").hasAttribute("data-checked")).toBe(true);
  expect(mode("Day").getAttribute("title")).toBe("The day (D)");
  expect(mode("Year").getAttribute("aria-keyshortcuts")).toBe("Y");
  expect(within(group).getAllByRole("radio").filter((radio) => radio.tabIndex === 0)).toEqual([mode("Week")]);
});

test("an arrow on the views chooses the next and keeps the focus there, and does not also step the period", async () => {
  const { user } = await open(`?view=week&day=${DAY}`);
  mode("Week").focus();
  await user.keyboard("{ArrowLeft}");
  expect(params().get("view")).toBe("day");
  expect(params().get("day")).toBe(DAY);
  expect(focused()).toBe(mode("Day"));
  expect(mode("Day").getAttribute("aria-checked")).toBe("true");
  await user.keyboard("{ArrowRight}");
  expect(params().get("view")).toBeNull();
  expect(params().get("day")).toBe(DAY);
  expect(focused()).toBe(mode("Week"));
});

test("Today, on today, stays a Tab stop and does nothing; on another day it goes to today", async () => {
  history.replaceState(null, "", "/calendar?view=day");
  render(<CalendarView />);
  const user = userEvent.setup();
  const today = await screen.findByRole("button", { name: "Today" });
  expect(today.getAttribute("aria-disabled")).toBe("true");
  expect(today.hasAttribute("disabled")).toBe(false);
  mode("Day").focus();
  await user.tab();
  expect(focused()).toBe(today);
  await user.keyboard("{Enter}");
  await user.click(today);
  expect(focused()).toBe(today);
  expect(params().get("day")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Previous day" }));
  expect(params().get("day")).not.toBeNull();
  expect(today.hasAttribute("aria-disabled")).toBe(false);
  today.focus();
  await user.keyboard("{Enter}");
  expect(params().get("day")).toBeNull();
  // On today again, the focus is still on it.
  expect(focused()).toBe(today);
  expect(today.getAttribute("aria-disabled")).toBe("true");
});

test("the kind chips are one toolbar of toggle buttons named by the words they show, their kind and its count, in the seam's strip; a press hides and shows", async () => {
  history.replaceState(null, "", `/calendar?view=day&day=${DAY}`);
  render(<CalendarView />);
  const bar = await screen.findByRole("toolbar", { name: "What is shown" });
  // A row too long for its box scrolls in the strip, never the page; the strip's buttons are no stops of the toolbar.
  expect(bar.closest('[data-slot="strip"]')?.getAttribute("data-part")).toBe("cal-kinds-strip");
  // Named by the words each shows (WCAG 2.5.3, label in name): its kind, then its count once read.
  await waitFor(() => expect(chip("Knocks").textContent).toContain("2"));
  expect(within(bar).getAllByRole("button").map((button) => button.getAttribute("aria-label"))).toEqual(["Waves 120", "Knocks 2", "Which knocks", "Picnics 1", "Chores 0"]);
  expect(chip("Waves").getAttribute("aria-pressed")).toBe("true");
  expect(chip("Waves").getAttribute("data-part")).toBe("cal-kind");
  expect(chip("Knocks").getAttribute("data-part")).toBe("cal-kind-main");
  // What a press does and the count: its tooltip, which a screen reader says as its description.
  expect(chip("Knocks").getAttribute("title")).toMatch(/^Hide knocks · Knocks: 2/);
  expect(bar.querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  const user = userEvent.setup();
  await user.click(chip("Waves"));
  expect(chip("Waves").getAttribute("aria-pressed")).toBe("false");
  expect(chip("Waves").getAttribute("title")).toBe("Show waves");
  // Hidden, it shows no count, so its name is its kind's alone.
  expect(chip("Waves").getAttribute("aria-label")).toBe("Waves");
  expect(params().getAll("show")).not.toContain("waves");
  await user.click(chip("Waves"));
  expect(chip("Waves").getAttribute("aria-pressed")).toBe("true");
});

test("the Knocks caret is a stop of the toolbar opening a menu of two tick items that stays open while they are ticked; Escape closes it alone", async () => {
  const { user } = await open(`?view=day&day=${DAY}`);
  chip("Knocks").focus();
  await user.keyboard("{ArrowRight}");
  const caret = chip("Which knocks");
  expect(focused()).toBe(caret);
  expect(caret.getAttribute("aria-haspopup")).toBe("menu");
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe(chip("Picnics"));
  await user.keyboard("{ArrowLeft}{Enter}");
  const menu = screen.getByRole("menu", { name: "Which knocks" });
  const items = within(menu).getAllByRole("menuitemcheckbox");
  expect(items.map((item) => item.textContent)).toEqual(["Unknown knocks", "Missed knocks"]);
  expect(focused()).toBe(items[0]);
  await user.keyboard(" ");
  expect(params().getAll("knocks")).toEqual(["unknown"]);
  expect(screen.getByRole("menuitemcheckbox", { name: "Unknown knocks" }).getAttribute("aria-checked")).toBe("true");
  await user.keyboard("{ArrowDown} ");
  expect(params().getAll("knocks")).toEqual(["unknown", "missed"]);
  expect(screen.queryByRole("menu")).not.toBeNull();
  // Neither a letter nor an arrow in the menu is the calendar's: no view changes, no day steps.
  await user.keyboard("w{ArrowLeft}");
  expect(params().get("view")).toBe("day");
  expect(params().get("day")).toBe(DAY);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(focused()).toBe(caret);
  expect(params().getAll("knocks")).toEqual(["unknown", "missed"]);
});

test("Escape in the Knocks menu closes the menu, not the card open beside it", async () => {
  const { user } = await open(`?view=day&day=${DAY}&open=knocks:1`);
  expect(screen.getByRole("dialog", { name: "Card 1" })).toBeTruthy();
  await user.click(chip("Which knocks"));
  await frames();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.getByRole("dialog", { name: "Card 1" })).toBeTruthy();
  expect(params().get("open")).toBe("knocks:1");
  // With the menu closed, Escape is the calendar's: the card closes.
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("the day's moments are one Tab stop, stepped by ↓ ↑ and J K from anywhere, Home and End inside; Enter opens the card", async () => {
  const { user } = await open(`?view=day&day=${DAY}`);
  const list = screen.getByRole("list", { name: "The day's events" });
  const all = () => within(list).getAllByRole("button");
  expect(all().map((one) => one.getAttribute("aria-label"))).toEqual(["9:00 am · Ada Sample · Signal", "1:00 pm · Bruno Placeholder · Signal", "6:00 pm · Cleo Example · Signal"]);
  expect(all().filter((one) => one.tabIndex === 0)).toHaveLength(1);
  // From a chip (the toolbar leaves ↑ ↓ alone), ↓ steps to the first moment.
  chip("Waves").focus();
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe(all()[0]);
  expect(all()[0].className).toContain("is-on");
  await user.keyboard("j");
  expect(focused()).toBe(all()[1]);
  await user.keyboard("{End}");
  expect(focused()).toBe(all()[2]);
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe(all()[2]);
  await user.keyboard("k{Home}");
  expect(focused()).toBe(all()[0]);
  await user.keyboard("{ArrowDown}");
  // Tab lands on the moment the day is on.
  screen.getByRole("button", { name: "The moment after" }).focus();
  await user.tab();
  expect(focused()).toBe(all()[1]);
  // The step buttons say where they are.
  expect(screen.getByText(/2 of 3/)).toBeTruthy();
  await user.keyboard("{Enter}");
  expect(params().get("open")).toBe("knocks:2");
  expect(screen.getByRole("dialog", { name: "Card 2" })).toBeTruthy();
  expect(all()[1].className).toContain("is-lit");
});

test("stepping the day (→) from a moment puts the focus on the next day's first moment, or on the day itself when it has none", async () => {
  const { user } = await open(`?view=day&day=${DAY}`);
  moment(/Bruno Placeholder/).focus();
  await user.keyboard("{ArrowRight}");
  expect(params().get("day")).toBe(NEXT);
  await waitFor(() => expect(focused()).toBe(moment(/Dev Testington/)));
  await user.keyboard("{ArrowRight}");
  expect(params().get("day")).toBe(addDays(NEXT, 1));
  await waitFor(() => expect(focused()).toBe(screen.getByRole("region", { name: "The day, event by event" })));
  // From the bar the focus stays on the bar.
  screen.getByRole("button", { name: "Previous day" }).focus();
  await user.keyboard("{ArrowLeft}");
  await waitFor(() => expect(moment(/Dev Testington/)).toBeTruthy());
  expect(focused()).toBe(screen.getByRole("button", { name: "Previous day" }));
});

test("the day's line over its moments counts those at a time and those with none, the keys said on the buttons that step; on a touch screen it is the count alone; an empty day says so once", async () => {
  const { user } = await open(`?view=day&day=${DAY}`);
  const where = () => document.querySelector(".cal-dayv__where")!.textContent;
  expect(where()).toBe("3 at a time");
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(where()).toBe("");
  expect(screen.getByText("Nothing on this day.")).toBeTruthy();
  await user.click(chip("Knocks"));
  expect(screen.getByText("Nothing shown on this day.")).toBeTruthy();
});

test("on a touch screen the day's line is its count of moments, with no key to hint at", async () => {
  const was = globalThis.matchMedia;
  globalThis.matchMedia = ((query: string) => ({ matches: query === "(pointer: coarse)", media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
  try {
    await open(`?view=day&day=${DAY}`);
    expect(document.querySelector(".cal-dayv__where")!.textContent).toBe("3 moments");
  } finally {
    globalThis.matchMedia = was;
  }
});

test("a view opened by its key from inside the view shown takes the focus: d from the week's head, w from a moment", async () => {
  const { user } = await open(`?view=week&day=${DAY}`);
  head(DAY).focus();
  await user.keyboard("d");
  expect(params().get("view")).toBe("day");
  await waitFor(() => expect(focused()).toBe(moment(/Ada Sample/)));
  await user.keyboard("w");
  await waitFor(() => expect(focused()).toBe(head(DAY)));
  // From the bar, a key leaves the focus where it is.
  mode("Week").focus();
  await user.keyboard("d");
  await waitFor(() => expect(moment(/Ada Sample/)).toBeTruthy());
  expect(focused()).toBe(mode("Week"));
  expect(mode("Day").getAttribute("aria-checked")).toBe("true");
});

test("the month and the year take the focus as they are opened from inside the calendar (MonthGrid's and YearGrid's takeFocus)", async () => {
  const { user } = await open(`?view=week&day=${DAY}`);
  head(DAY).focus();
  await user.keyboard("m");
  expect(params().get("view")).toBe("month");
  await waitFor(() => expect(focused().closest(".cal-month")).not.toBeNull());
  expect(focused().getAttribute("data-day")).toBe(DAY);
  await user.keyboard("y");
  expect(params().get("view")).toBe("year");
  await waitFor(() => expect(focused().closest(".cal-year, .cal-year-col, [aria-label*='year' i]")).not.toBeNull());
  expect(focused()).toBe(screen.getByRole("button", { name: /^March 2026/ }));
});

test("→ with the focus on nothing steps the week every time: the step does not take the focus into the week's own arrows", async () => {
  const { user } = await open(`?view=week&day=${DAY}`);
  (document.activeElement as HTMLElement | null)?.blur();
  expect(document.activeElement === null || document.activeElement === document.body).toBe(true);
  await user.keyboard("{ArrowRight}");
  expect(params().get("day")).toBe(addDays(DAY, 7));
  await user.keyboard("{ArrowRight}");
  expect(params().get("day")).toBe(addDays(DAY, 14));
  expect(weekRegion().contains(document.activeElement)).toBe(false);
});

test("T from inside the week or the month, today in another one, puts the focus on today", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse("2026-12-05T01:00:00Z"));
  try {
    const today = calendarDayOf(Date.now());
    const { user } = await open(`?view=week&day=${DAY}`);
    head(DAY).focus();
    await user.keyboard("t");
    await waitFor(() => expect(focused()).toBe(head(today)));
    await user.keyboard("m");
    await waitFor(() => expect(focused().getAttribute("data-day")).toBe(today));
    history.replaceState(null, "", `/calendar?view=month&day=${DAY}`);
    dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() => expect(document.querySelector(`.cal-month [data-day="${DAY}"]`)).not.toBeNull());
    document.querySelector<HTMLElement>(`.cal-month [data-day="${DAY}"]`)!.focus();
    await user.keyboard("t");
    await waitFor(() => expect(focused().getAttribute("data-day")).toBe(today));
  } finally {
    vi.useRealTimers();
  }
});

test("the week is one Tab stop, landing on the picked day's head; a day's head opens the day with the focus on its first moment", async () => {
  const { user, container } = await open(`?view=week&day=${DAY}`);
  expect(weekRegion().querySelectorAll('[tabindex="0"]')).toHaveLength(1);
  chip("Waves").focus();
  await user.tab();
  expect(focused()).toBe(head(DAY));
  expect(focused().getAttribute("aria-label")).toMatch(/: open the day$/);
  await user.tab();
  expect(weekRegion().contains(focused())).toBe(false);
  await user.tab({ shift: true });
  expect(focused()).toBe(head(DAY));
  // Home and End: the first and last stops of the week.
  await user.keyboard("{Home}");
  expect(focused()).toBe(head("2026-03-09"));
  await user.keyboard("{End}");
  const stops = [...weekRegion().querySelectorAll<HTMLElement>("[tabindex]")];
  expect(focused()).toBe(stops.at(-1));
  expect(await axeCheck(container)).toEqual([]);
  head(DAY).focus();
  await user.keyboard("{Enter}");
  expect(params().get("view")).toBe("day");
  await waitFor(() => expect(focused()).toBe(moment(/Ada Sample/)));
});

test("a kind's row over the week draws stops of the week, its people leading where their module says", async () => {
  const { user } = await open(`?view=week&day=${DAY}`);
  const waved = within(weekRegion()).getByRole("group", { name: "Whom you waved to" });
  const buttons = within(waved).getAllByRole("button");
  expect(buttons.map((button) => button.textContent)).toEqual(PEOPLE_IN_ORDER);
  // All of them stops of the week: none a Tab stop of its own.
  expect(buttons.every((button) => button.tabIndex === -1)).toBe(true);
  expect(buttons[0].getAttribute("title")).toBe("Ada Sample on the doorstep");
  // A kind's summary a day (the Chores row's: done over asked) is a stop of the week too.
  const chores = within(weekRegion()).getByRole("button", { name: /: 2\/3, 2 of 3 chores done\. Open the day\.$/ });
  expect(chores.textContent).toBe("2/3");
  expect(chores.tabIndex).toBe(-1);
  await user.click(buttons[1]);
  expect(opened).toEqual([2]);
});

test("a module that says nothing of its people leaves them leading nowhere: its row hears none, a card's drawer says plain words", async () => {
  vi.mocked(moduleViewers).mockReturnValue([street({ person: false })]);
  const { user } = await open(`?view=week&day=${DAY}&open=knocks:1`);
  expect(screen.getByRole("dialog", { name: "Card 1" }).getAttribute("data-person")).toBe("plain words");
  const buttons = within(within(weekRegion()).getByRole("group", { name: "Whom you waved to" })).getAllByRole("button");
  expect(buttons[0].getAttribute("title")).toBe("");
  await user.click(buttons[0]);
  expect(opened).toEqual([]);
});

test("a card's drawer leads its people where the card's kind's module says; a card of another module's kind, which says nothing of its people, leads nowhere", async () => {
  vi.mocked(kindsOnce).mockResolvedValue((["knocks", "picnics", "chores", "trips"] as const).map((kind) => ({ kind }) as KindSpec));
  await open(`?view=day&day=${DAY}&open=picnics:3`);
  expect(screen.getByRole("dialog", { name: "Card 3" }).getAttribute("data-person")).toBe("Ada Sample on the doorstep");
  history.replaceState(null, "", `/calendar?view=day&day=${DAY}&open=trips:9`);
  render(<CalendarView />);
  expect((await screen.findByRole("dialog", { name: "Card 9" })).getAttribute("data-person")).toBe("plain words");
});

/** A picnic over the night, begun on the Tuesday at 11 pm and over at 7 am: one event, drawn on both days. */
const NIGHT_PICNIC: CalendarEvent = {
  key: "picnics:night", kind: "picnics", at: calendarDayStart(DAY) + 17 * 3_600_000, until: calendarDayStart(NEXT) + 3_600_000, length: 8 * 3600, allDay: false,
  title: "Night picnic", detail: null, people: [], others: 0, row: { kind: "picnics", id: "night" },
};
/** A knock its kind draws as two cards of its one row, at 3 pm and 4 pm. */
const TWO_CARDS: CalendarEvent[] = [{ ...call(DAY, 9, 5, "5"), key: "knocks:5/a" }, { ...call(DAY, 10, 5, "5"), key: "knocks:5/b" }];
/** An echo of that knock, at 5 pm: a card of the same row, but an event of its own (its `eventPart`). */
const ECHO: CalendarEvent = { ...call(DAY, 11, 5, "5"), key: "knocks:5/echo", eventPart: "echo" };

/** The made-up loads with `extra` among their cards. */
function alsoLoading(extra: readonly CalendarEvent[]) {
  const before = vi.mocked(loadSpan).getMockImplementation()!;
  vi.mocked(loadSpan).mockImplementation(async (...args) => {
    const span = await before(...args);
    return { ...span, events: [...span.events, ...extra.filter((event) => event.at >= span.from && event.at < span.to)] };
  });
}

/** The cards of the event `of` (calendar.ts's eventOf) in the view shown, and which of them are marked as pointed at and lit. */
const cardsOf = (of: string) => [...document.querySelectorAll<HTMLElement>(".cal-wev, .cal-moment")].filter((card) => ["picnics:night", "knocks:5/a", "knocks:5/b", "knocks:5/echo"].includes(card.dataset.key!) && card.dataset.key!.startsWith(of));
const marks = (cards: readonly HTMLElement[]) => cards.map((card) => [card.classList.contains("is-hover"), card.classList.contains("is-lit")]);

test("a card drawn inside another (a plan that was a hangout) still counts as its kind: on its chip and on the month's day", async () => {
  // A knock that was part of a picnic at 8 pm: drawn inside the picnic's card, and counted a knock still.
  alsoLoading([call(DAY, 14, 6, "6", "picnics"), { ...call(DAY, 14, 7, "7"), foldedInto: "6" }]);
  const { user } = await open(`?view=day&day=${DAY}`);
  await waitFor(() => expect(chip("Knocks").getAttribute("title")).toMatch(/Knocks: 3/));
  expect(chip("Picnics").getAttribute("title")).toMatch(/Picnics: 2/);
  expect(document.querySelector('[data-key="knocks:7"]')).toBeNull();
  await user.click(mode("Month"));
  const cell = await waitFor(() => document.querySelector<HTMLElement>(`.cal-mday[data-day="${DAY}"]`)!);
  await waitFor(() => expect(cell.getAttribute("aria-label")).toMatch(/3 knocks · 2 picnics/));
});

test("an event over the day's end is drawn on both days of the week: pointing at one of its cards marks both, and opening one lights both", async () => {
  alsoLoading([NIGHT_PICNIC]);
  const { user } = await open(`?view=week&day=${DAY}`);
  const pieces = cardsOf("picnics:night");
  expect(pieces.map((card) => card.closest("[data-day]")!.getAttribute("data-day"))).toEqual([DAY, NEXT]);
  expect(marks(pieces)).toEqual([[false, false], [false, false]]);
  await user.hover(pieces[1]);
  expect(marks(pieces)).toEqual([[true, false], [true, false]]);
  // No other card is marked.
  expect(document.querySelectorAll(".is-hover")).toHaveLength(2);
  await user.unhover(pieces[1]);
  expect(marks(pieces)).toEqual([[false, false], [false, false]]);
  await user.click(pieces[1]);
  expect(params().get("open")).toBe("picnics:night");
  expect(marks(cardsOf("picnics:night")).map(([, lit]) => lit)).toEqual([true, true]);
});

test("the cards a kind draws of one row are one event on the day: pointing at one marks both, opening one lights both", async () => {
  alsoLoading(TWO_CARDS);
  const { user } = await open(`?view=day&day=${DAY}`);
  const cards = cardsOf("knocks:5");
  expect(cards).toHaveLength(2);
  await user.hover(cards[0]);
  expect(marks(cards)).toEqual([[true, false], [true, false]]);
  expect(document.querySelectorAll(".is-hover")).toHaveLength(2);
  await user.unhover(cards[0]);
  await user.click(cards[1]);
  expect(params().get("open")).toBe("knocks:5");
  expect(marks(cardsOf("knocks:5")).map(([, lit]) => lit)).toEqual([true, true]);
});

test("a card that is its own event of its row is marked and lit alone, and opens the row's drawer", async () => {
  alsoLoading([...TWO_CARDS, ECHO]);
  const { user } = await open(`?view=day&day=${DAY}`);
  const [a, b] = cardsOf("knocks:5/");
  const [echo] = cardsOf("knocks:5/echo");
  await user.hover(echo);
  expect(marks([a, b, echo])).toEqual([[false, false], [false, false], [true, false]]);
  await user.unhover(echo);
  await user.hover(a);
  expect(marks([a, b, echo])).toEqual([[true, false], [true, false], [false, false]]);
  await user.unhover(a);
  await user.click(echo);
  // The row's drawer, named by the row alone; the echo alone lit.
  expect(params().get("open")).toBe("knocks:5");
  expect(marks(cardsOf("knocks:5")).map(([, lit]) => lit)).toEqual([false, false, true]);
});

test("one begun the day before with words of its own for a later day says them there, at when it ended", async () => {
  alsoLoading([{ ...NIGHT_PICNIC, endTitle: "Home again" }]);
  await open(`?view=week&day=${DAY}`);
  const [evening, morning] = cardsOf("picnics:night");
  expect(evening.textContent).toContain("Night picnic");
  expect(morning.textContent).toBe("7:00 am Home again");
  expect(morning.getAttribute("aria-label")).toBe("7:00 am · Home again");
});

test("the calendar is in the console's column whatever its view, so its edges are every other tab's (frame.css)", async () => {
  const { user, container } = await open(`?view=week&day=${DAY}`);
  expect(container.querySelector(".cal")!.className).toBe("cal console__column cal--week");
  await user.click(mode("Month"));
  await waitFor(() => expect(container.querySelector(".cal")!.className).toBe("cal console__column cal--month"));
});

test("the day has the panel its kind brings beside its list, given the day as read, its switch for the hidden kept in the address", async () => {
  const { user, container } = await open(`?view=day&day=${DAY}`);
  const panel = screen.getByRole("complementary", { name: "The street on the day" });
  expect(panel.className).toBe("cal-dayv__side cal-dayv__side--waves");
  expect(container.querySelector(".cal-dayv__body")!.className).toBe("cal-dayv__body");
  // Every card read for the day, the next day's left out by the read; its module's rows (the street's 8, not the home's chores); where its module's people lead.
  expect(panel.textContent).toContain("3 cards, 8 rows");
  expect(panel.textContent).toContain("Ada Sample on the doorstep");
  await user.click(within(panel).getByRole("button", { name: "The hidden" }));
  expect(params().get("hidden")).toBe("show");
  expect(within(panel).getByRole("button", { name: "The hidden" }).getAttribute("aria-pressed")).toBe("true");
  // On or off, the kind's panel stays: it is the day's, not the chip's.
  await user.click(chip("Waves"));
  expect(screen.getByRole("complementary", { name: "The street on the day" })).toBeTruthy();
});

test("with no kind bringing a panel, the day has none and its list takes the room", async () => {
  vi.mocked(moduleViewers).mockReturnValue([street({ panel: false })]);
  const { container } = await open(`?view=day&day=${DAY}`);
  expect(screen.queryByRole("complementary")).toBeNull();
  expect(container.querySelector(".cal-dayv__body")!.className).toBe("cal-dayv__body is-alone");
  expect(container.querySelector(".cal-dayv__side")).toBeNull();
});

test("axe finds nothing wrong with the day, its Knocks menu closed and open", async () => {
  const { user, container } = await open(`?view=day&day=${DAY}`);
  expect(await axeCheck(container)).toEqual([]);
  await user.click(chip("Which knocks"));
  await frames();
  expect(await axeCheck(container)).toEqual([]);
});

test("with a module off (its page half not loaded, its tabs gone) the calendar has none of its kinds: no chip, no row over the week, though the day's rows still hold its totals", async () => {
  vi.mocked(moduleViewers).mockReturnValue([home()]);
  vi.mocked(kindsOnce).mockResolvedValue((["chores"] as const).map((kind) => ({ kind }) as KindSpec));
  history.replaceState(null, "", `/calendar?view=week&day=${DAY}`);
  render(<CalendarView />);
  const toolbar = await screen.findByRole("toolbar", { name: "What is shown" });
  await waitFor(() => expect(within(toolbar).getByRole("button", { name: /^Chores/ })).toBeTruthy());
  expect(within(toolbar).queryByRole("button", { name: /^Waves/ })).toBeNull();
  expect(within(toolbar).queryByRole("button", { name: /^Knocks/ })).toBeNull();
  expect(within(weekRegion()).queryByRole("group", { name: "Whom you waved to" })).toBeNull();
  // The module on keeps its row over the week.
  await waitFor(() => expect(within(weekRegion()).getByRole("button", { name: /: 2\/3, 2 of 3 chores done\. Open the day\.$/ })).toBeTruthy());
});

test("with no module on, the calendar has no kind at all: no chip, no row over the week", async () => {
  vi.mocked(moduleViewers).mockReturnValue([]);
  vi.mocked(kindsOnce).mockResolvedValue([]);
  history.replaceState(null, "", `/calendar?view=week&day=${DAY}`);
  render(<CalendarView />);
  const toolbar = await screen.findByRole("toolbar", { name: "What is shown" });
  await waitFor(() => expect(within(weekRegion()).queryAllByRole("button").length).toBeGreaterThan(0));
  expect(within(toolbar).queryAllByRole("button")).toEqual([]);
  expect(weekRegion().querySelector("[class*='cal-wrow-label--']")).toBeNull();
});

/** Runs `run` on a phone's screen (the console's break: narrow.ts), the screen as it was after. */
async function onPhone(run: () => Promise<void>) {
  const was = globalThis.matchMedia;
  globalThis.matchMedia = ((query: string) => ({ matches: query === "(max-width: 899px)", media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof matchMedia;
  try {
    await run();
  } finally {
    globalThis.matchMedia = was;
  }
}

/** A day's box in the phone's week, by its date. */
const dayBox = (day: string) => within(screen.getByRole("radiogroup", { name: "The week's days" })).getByRole("radio", { name: new RegExp(`^${longDateText(day)}:`) });
/** The day picked under the phone's week, by its date. */
const pickedDay = (day: string) => screen.getByRole("region", { name: longDateText(day) });
/** The events of the day picked under the phone's week (its timeline: the week's day column). */
const pickedEvents = (day: string) => within(pickedDay(day).querySelector<HTMLElement>("ol.cal-wcol")!);

test("on a phone the views are Week, Month and Year: an address naming the day opens its week with that day picked, its events under the week's days", async () => {
  await onPhone(async () => {
    await open(`?view=day&day=${DAY}`);
    const views = screen.getByRole("radiogroup", { name: "Week, month or year" });
    expect(within(views).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Week", "Month", "Year"]);
    expect(mode("Week").getAttribute("aria-checked")).toBe("true");
    // The address says the week (left out, the default), the day kept; the title says the day picked.
    expect(params().get("view")).toBeNull();
    expect(params().get("day")).toBe(DAY);
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(longDateText(DAY));
    // Seven boxes, Monday first, the day picked chosen, each saying what its day holds.
    const boxes = within(screen.getByRole("radiogroup", { name: "The week's days" })).getAllByRole("radio");
    expect(boxes).toHaveLength(7);
    expect(boxes[0]).toBe(dayBox("2026-03-09"));
    expect(dayBox(DAY).getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(dayBox(DAY).getAttribute("aria-label")).toMatch(/2 knocks · 1 picnic/));
    expect(dayBox(DAY).querySelectorAll(".cal-mdot")).toHaveLength(2);
    expect(dayBox(addDays(DAY, 5)).getAttribute("aria-label")).toBe(`${longDateText(addDays(DAY, 5))}: Nothing`);
    // The day's events, the next day's not; the chips count the day.
    expect(pickedEvents(DAY).getByRole("button", { name: /Ada Sample/ })).toBeTruthy();
    expect(pickedEvents(DAY).queryByRole("button", { name: /Dev Testington/ })).toBeNull();
    expect(chip("Knocks").getAttribute("title")).toMatch(/Knocks: 2/);
    expect(screen.queryByRole("region", { name: "The week's calendar" })).toBeNull();
  });
});

test("on a phone a box picks its day at once, the week read no more; the arrows step a week, Today picks today", async () => {
  await onPhone(async () => {
    const { user } = await open(`?day=${DAY}`);
    const reads = vi.mocked(loadSpan).mock.calls.length;
    await user.click(dayBox(NEXT));
    expect(params().get("day")).toBe(NEXT);
    expect(dayBox(NEXT).getAttribute("aria-checked")).toBe("true");
    expect(pickedEvents(NEXT).getByRole("button", { name: /Dev Testington/ })).toBeTruthy();
    expect(pickedEvents(NEXT).queryByRole("button", { name: /Ada Sample/ })).toBeNull();
    expect(chip("Knocks").getAttribute("title")).toMatch(/Knocks: 1/);
    expect(vi.mocked(loadSpan).mock.calls.length).toBe(reads);
    // An arrow on the boxes picks the day beside, as the views' do.
    await user.keyboard("{ArrowLeft}");
    expect(params().get("day")).toBe(DAY);
    expect(focused()).toBe(dayBox(DAY));
    await user.click(screen.getByRole("button", { name: "Previous week" }));
    expect(params().get("day")).toBe(addDays(DAY, -7));
    await waitFor(() => expect(dayBox(addDays(DAY, -7)).getAttribute("aria-checked")).toBe("true"));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2026-12-05T01:00:00Z"));
    try {
      await user.click(screen.getByRole("button", { name: "Today" }));
      expect(params().get("day")).toBeNull();
      expect(dayBox(calendarDayOf(Date.now())).getAttribute("aria-checked")).toBe("true");
    } finally {
      vi.useRealTimers();
    }
  });
});

test("on a phone a day of the month opens its week with that day picked, the focus on its box", async () => {
  await onPhone(async () => {
    const { user } = await open(`?day=${DAY}`);
    await user.keyboard("m");
    await waitFor(() => expect(document.querySelector(`.cal-month [data-day="${NEXT}"]`)).not.toBeNull());
    await user.click(document.querySelector<HTMLElement>(`.cal-month [data-day="${NEXT}"]`)!);
    expect(params().get("view")).toBeNull();
    expect(params().get("day")).toBe(NEXT);
    await waitFor(() => expect(focused()).toBe(dayBox(NEXT)));
    // D, the day's key on a desk, is the week here.
    await user.keyboard("m");
    expect(params().get("view")).toBe("month");
    await user.keyboard("d");
    expect(params().get("view")).toBeNull();
  });
});

/** The chips' names, in their order. */
const chipNames = () => within(screen.getByRole("toolbar", { name: "What is shown" })).getAllByRole("button").map((button) => button.getAttribute("aria-label"));
/** The panel opened from its chip on a phone. */
const panelPopup = () => screen.queryByRole("dialog", { name: "The street on the day" });

test("on a phone the panel its kind brings is no section under the day but a chip after its kind's, counting the day picked, opening it under the chips", async () => {
  await onPhone(async () => {
    const { user, container } = await open(`?day=${DAY}`);
    expect(screen.queryByRole("complementary", { name: "The street on the day" })).toBeNull();
    const names = chipNames();
    expect(names.findIndex((name) => chipNamed("Neighbours").test(name!))).toBe(names.findIndex((name) => chipNamed("Waves").test(name!)) + 1);
    const neighbours = chip("Neighbours");
    // Drawn as a kind's chip is, on, its icon and its count; a popup's button, not a toggle.
    expect(neighbours.getAttribute("data-part")).toBe("cal-kind");
    expect(neighbours.hasAttribute("aria-pressed")).toBe(false);
    expect(neighbours.getAttribute("aria-haspopup")).toBe("dialog");
    expect(neighbours.querySelector(".cal-kind__face.cal-card--waves svg")).not.toBeNull();
    expect(neighbours.querySelector(".cal-kind__count")!.textContent!.trim()).toBe("7");
    expect(neighbours.getAttribute("title")).toBe("The street on the day · Neighbours: 7");
    expect(panelPopup()).toBeNull();
    await user.click(neighbours);
    await frames();
    // The day picked's cards (the next day's knock left out) and rows, as the day had them, in the kind's own box.
    expect(panelPopup()!.textContent).toContain("3 cards, 8 rows");
    expect(panelPopup()!.className).toContain("cal-panel-pop cal-dayv__side--waves");
    expect(neighbours.getAttribute("aria-expanded")).toBe("true");
    // Its switch for the hidden is kept in the address, as the day's is.
    await user.click(within(panelPopup()!).getByRole("button", { name: "The hidden" }));
    expect(params().get("hidden")).toBe("show");
    expect(await axeCheck(container)).toEqual([]);
    await user.keyboard("{Escape}");
    expect(panelPopup()).toBeNull();
    expect(focused()).toBe(neighbours);
    // Another day picked, it counts that day.
    await user.click(dayBox(NEXT));
    expect(chip("Neighbours").querySelector(".cal-kind__count")!.textContent!.trim()).toBe("0");
  });
});

test("on a phone the summary of the panel's own kind that opens the day opens its panel, and another kind's opens the day as it does elsewhere", async () => {
  // The street's waves with a button over the day's row that opens the day, as friend map's faces' "+3" does.
  const all: CalendarKindView = {
    ...WAVES_VIEW,
    dayPanel: PANEL,
    weekRow: {
      ...WAVES_VIEW.weekRow!,
      cell: (at) => (
        <>
          {WAVES_VIEW.weekRow!.cell(at)}
          <Stop stop={`${at.day}:wave:all`} aria-label="Everyone waved to: open the day" onClick={at.openDay}>
            All
          </Stop>
        </>
      ),
    },
  };
  vi.mocked(moduleViewers).mockReturnValue([home(), { id: STREET, viewer: { aspects: [], views: [], calendar: [all, KNOCKS, PICNICS], person: TO_DOORSTEP } as ViewerDefinition }]);
  await onPhone(async () => {
    const { user } = await open(`?day=${DAY}`);
    await user.click(within(pickedDay(DAY)).getByRole("button", { name: /: 2\/3, 2 of 3 chores done\. Open the day\.$/ }));
    await frames();
    expect(panelPopup()).toBeNull();
    expect([params().get("view"), params().get("day")]).toEqual([null, DAY]);
    await user.click(within(pickedDay(DAY)).getByRole("button", { name: "Everyone waved to: open the day" }));
    await frames();
    expect(panelPopup()!.textContent).toContain("3 cards, 8 rows");
    expect(params().get("view")).toBeNull();
  });
});

test("on a phone the panel left open is closed as the week is left, by the address going back, and not open again on coming back", async () => {
  await onPhone(async () => {
    const { user } = await open(`?day=${DAY}`);
    await user.click(chip("Neighbours"));
    await frames();
    expect(panelPopup()).not.toBeNull();
    const to = async (query: string) => {
      await act(async () => {
        history.replaceState(null, "", `/calendar${query}`);
        dispatchEvent(new PopStateEvent("popstate"));
      });
      await frames();
    };
    await to(`?view=month&day=${DAY}`);
    expect(panelPopup()).toBeNull();
    await to(`?day=${DAY}`);
    await waitFor(() => expect(chip("Neighbours")).toBeTruthy());
    expect(panelPopup()).toBeNull();
    expect(chip("Neighbours").getAttribute("aria-expanded")).not.toBe("true");
  });
});

test("on a phone a panel with no chip of its own is named by its label and drawn with its kind's icon, counting nothing", async () => {
  vi.mocked(moduleViewers).mockReturnValue([home(), street({ chip: false })]);
  await onPhone(async () => {
    const { user } = await open(`?day=${DAY}`);
    const named = chip("The street on the day");
    expect(named.querySelector(".cal-kind__count")).toBeNull();
    expect(named.getAttribute("title")).toBe("The street on the day");
    await user.click(named);
    await frames();
    expect(panelPopup()!.textContent).toContain("3 cards, 8 rows");
  });
});

test("on a desk the day's panel has no chip", async () => {
  await open(`?view=day&day=${DAY}`);
  expect(screen.queryByRole("button", { name: "Neighbours" })).toBeNull();
});

// The public demo's calendar, seen nearly empty on Monday 28 December 2026: its made-up days stop when it is built.
test("in the demo an address that names no day opens the week of the demo's own opening day, and one that names a day opens that", async () => {
  build.opensOn = DAY;
  await open("");
  expect(vi.mocked(loadSpan).mock.lastCall!.slice(0, 2)).toEqual(["week", ["2026-03-09", "2026-03-10", "2026-03-11", "2026-03-12", "2026-03-13", "2026-03-14", "2026-03-15"]]);
  cleanup();
  history.replaceState(null, "", "/calendar?day=2026-03-17");
  render(<CalendarView />);
  await waitFor(() => expect(vi.mocked(loadSpan).mock.lastCall![1][0]).toBe("2026-03-16"));
});
