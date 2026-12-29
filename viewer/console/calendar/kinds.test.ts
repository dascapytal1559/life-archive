// The calendar's kinds as a list (kinds.ts, and the page's, kindViews.ts): the core declares none, so they are the
// loaded modules' alone; each placed by its `order`, one with none after every kind that has one, ties as they were
// declared; a kind declared twice kept the first time and said once; each kind handed its own module's day rows alone,
// so another module's rows of the same kind add nothing to it; and the calendar itself naming no kind, nor friend
// map, its people's pages or its chats, so a kind is its module's declaration and styles alone (as the kinds that were
// the core's moved: friend map's Messages, Calls and Hangouts, the AI usage module's Agents, exercise's Workouts,
// rituals' Rituals, the logbook's Logbook and media's Films and Books).

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { ViewerDefinition } from "../../../sdk/viewer.ts";
import { moduleViewers } from "../../modules.ts";
import type { DayRow } from "../../wire.ts";
import type { CalendarKind } from "./kind.ts";
import * as kindsFile from "./kinds.ts";
import type { DeclaredKinds } from "./kinds.ts";
import * as kindViewsFile from "./kindViews.ts";
import type { CalendarKindView } from "./kindView.ts";

const { calendarKinds } = kindsFile;
const { calendarKindViews, cardPersonLink } = kindViewsFile;

vi.mock("../../modules.ts", async (original) => ({ ...(await original<typeof import("../../modules.ts")>()), moduleViewers: vi.fn(() => []) }));

const kite = (kind: string, extra: Partial<CalendarKind> = {}): CalendarKind => ({ kind, label: "Kites", one: "kite", many: "kites", icon: "workout", ...extra });

/** A made-up module's kinds as the page and the door hand them on: with its id. */
const of = <K extends CalendarKind>(module: string, kinds: readonly K[]): DeclaredKinds<K> => ({ module, kinds });

describe("the calendar's kinds", () => {
  it("are none of the core's: with no module, none at all, and the lists' files hold no kind of their own", () => {
    expect(calendarKinds([])).toEqual([]);
    expect(calendarKindViews()).toEqual([]);
    expect(Object.keys(kindsFile)).toEqual(["calendarKinds"]);
    expect(Object.keys(kindViewsFile).sort()).toEqual(["calendarKindViews", "cardPersonLink", "personLinkOf"]);
  });

  it("on the page are each loaded module's halves, in their order, each as its module declared it", () => {
    const tides: CalendarKindView = { ...kite("tides"), weekRow: { label: "Tides", title: "The tides", height: 28, cell: () => null } };
    const first = kite("first", { order: 1 });
    vi.mocked(moduleViewers).mockReturnValueOnce([
      { id: "made-up-sea", viewer: { aspects: [], views: [], calendar: [tides] } as unknown as ViewerDefinition },
      { id: "made-up-sky", viewer: { aspects: [], views: [], calendar: [first] } as unknown as ViewerDefinition },
      { id: "made-up-land", failed: "it threw as it loaded" },
    ]);
    const views = calendarKindViews();
    expect(views.map((kind) => kind.kind)).toEqual(["first", "tides"]);
    // A kind that reads no day rows is its module's own; one that does, its own but for what it reads them with (below).
    expect(views[0]).toBe(first);
    expect(views[1]).toEqual({ ...tides, weekRow: { ...tides.weekRow, cell: expect.any(Function) } });
  });

  it("hand each kind its own module's day rows alone, on the page and to the door: another module's rows of the same kind add nothing to its chip, week row, day panel or words", () => {
    // What each of the tides' readers was handed, by reader.
    const handed: Record<string, string[]> = {};
    const saw = (reader: string, rows: readonly DayRow[]) => (handed[reader] = rows.map((row) => `${row.module}:${row.kind}`));
    const high = (rows: readonly DayRow[]) => rows.filter((row) => row.kind === "tide_day").reduce((sum, row) => sum + Number(row.summary.high), 0);
    const tides: CalendarKindView = {
      ...kite("tides"),
      total: { label: "High tides", one: "high tide", many: "high tides", of: (rows) => (saw("of", rows), high(rows)), note: (days) => (saw("note", days.flat()), `${days.length} days`) },
      say: (rows) => (saw("say", rows), { tides: high(rows) }),
      weekRow: { label: "Tides", title: "The tides", height: 28, cell: (at) => (saw("cell", at.rows), String(high(at.rows))) },
      dayPanel: { label: "The tides", content: (at) => (saw("panel", at.rows), String(high(at.rows))) },
    };
    const rows: DayRow[] = [
      { module: "made-up-copy", kind: "tide_day", people: [], summary: { high: 50 } },
      { module: "made-up-sea", kind: "tide_day", people: [], summary: { high: 2 } },
      { module: "made-up-sky", kind: "kite_day", people: [], summary: { kites: 3 } },
    ];
    vi.mocked(moduleViewers).mockReturnValueOnce([
      { id: "made-up-sea", viewer: { aspects: [], views: [], calendar: [tides] } as unknown as ViewerDefinition },
      { id: "made-up-copy", viewer: { aspects: [], views: [], calendar: [] } as unknown as ViewerDefinition },
    ]);
    const [view] = calendarKindViews();
    const [door] = calendarKinds([of("made-up-copy", []), of("made-up-sea", [tides])]);
    const at = { day: "2026-11-11", loading: false, rows, names: {}, hidden: {}, showHidden: false, personLink: () => undefined };
    expect(view.total!.of(rows)).toBe(2);
    expect(view.total!.note!([rows, rows])).toBe("2 days");
    expect(view.weekRow!.cell({ ...at, cards: [], openDay: () => {} })).toBe("2");
    expect(view.dayPanel!.content({ ...at, isFuture: false, cards: [], people: {}, onShowHidden: () => {} })).toBe("2");
    expect(door.say!(rows, {})).toEqual({ tides: 2 });
    expect(door.total!.of(rows)).toBe(2);
    expect(handed).toEqual({ of: ["made-up-sea:tide_day"], note: ["made-up-sea:tide_day", "made-up-sea:tide_day"], cell: ["made-up-sea:tide_day"], panel: ["made-up-sea:tide_day"], say: ["made-up-sea:tide_day"] });
    // As declared, with every module's rows, the copy's high tides would be counted as the sea's.
    expect(tides.total!.of(rows)).toBe(52);
  });

  it("place a module's kind by its order among the others, one with none after every kind that has one, ties as they were declared", () => {
    const listed = calendarKinds([of("made-up-sea", [kite("tides"), kite("fourth", { order: 4 })]), of("made-up-sky", [kite("first", { order: 1 }), kite("last", { order: 100 }), kite("fifth", { order: 5 })])], () => {});
    expect(listed.map((kind) => kind.kind)).toEqual(["first", "fourth", "fifth", "last", "tides"]);
    // With no order anywhere, the order they were declared in.
    expect(calendarKinds([of("made-up-sea", [kite("b"), kite("a")]), of("made-up-sky", [kite("c")])]).map((kind) => kind.kind)).toEqual(["b", "a", "c"]);
  });

  it("are each module's in their order; one declared twice is kept the first time and said once", () => {
    const log = vi.fn<(line: string) => void>();
    const first = kite("tides");
    const twice = [kite("kites-twice"), kite("kites-twice", { label: "Second" })];
    const listed = () => calendarKinds([of("made-up-sea", [first]), of("made-up-sky", twice), of("made-up-land", [kite("tides", { label: "Other tides" })])], log);
    expect(listed().map((kind) => kind.kind)).toEqual(["tides", "kites-twice"]);
    expect(listed().find((kind) => kind.kind === "kites-twice")!.label).toBe("Kites");
    expect(listed().find((kind) => kind.kind === "tides")).toBe(first);
    expect(log.mock.calls).toEqual([["[calendar] the kind kites-twice is declared twice: the first is kept"], ["[calendar] the kind tides is declared twice: the first is kept"]]);
  });

  it("leave out a kind with a menu whose ticks the address would keep under a word of its own", () => {
    const log = vi.fn<(line: string) => void>();
    const menu = { label: "Which views", ticks: [{ key: "some", label: "Some" }] };
    expect(calendarKinds([of("made-up-sea", [kite("view", { options: menu }), kite("open")])], log).map((kind) => kind.kind)).toEqual(["open"]);
    expect(log).toHaveBeenCalledTimes(1);
  });

  it("lead a card's people where the module that declared its kind first says, and nowhere for a kind no module declares", () => {
    const toShore = { open: () => {}, title: (name: string) => `${name} on the shore` };
    const viewers = [
      { id: "made-up-sea", viewer: { aspects: [], views: [], calendar: [kite("tides")], person: toShore } as unknown as ViewerDefinition },
      { id: "made-up-sky", viewer: { aspects: [], views: [], calendar: [kite("tides"), kite("kites")] } as unknown as ViewerDefinition },
    ];
    vi.mocked(moduleViewers).mockReturnValue(viewers);
    expect(cardPersonLink("tides")).toBe(toShore);
    expect(cardPersonLink("kites")).toBeUndefined();
    expect(cardPersonLink("waves")).toBeUndefined();
    vi.mocked(moduleViewers).mockReturnValue([]);
  });
});

/**
 * The calendar's own files: they name no kind, and nothing of friend map's (its module, its people's pages, its chats).
 * Allowed, and so not looked at: comments (which say what the captain asked for in his words), a kind's key inside a
 * longer string ("cal-card--" + a kind), and the words in a string but friend map's name and a chat. JSX text is read
 * as code (it holds no apostrophe, which would read as a quote). Every file of the calendar's folder is looked at but
 * the tests and their helper (testing.ts, whose made-up kinds stand in for the modules'), so a file added is looked at.
 */
const CALENDAR_FILES = [
  "calendar.ts", "dates.ts", "state.ts", "day.ts", "year.ts", "load.ts", "kind.ts", "kindView.ts", "kinds.ts", "kindViews.ts",
  "CalendarView.tsx", "DayView.tsx", "DayList.tsx", "WeekList.tsx", "WeekSum.tsx", "PhoneWeek.tsx", "MonthGrid.tsx", "YearGrid.tsx", "Kinds.tsx", "narrow.ts",
];

/** The calendar's files that are not looked at: the tests' helper. */
const NOT_LOOKED_AT = ["testing.ts"];

/**
 * The keys of the kinds that were the core's and are their modules' now: friend map's, the AI usage module's,
 * exercise's, rituals', the logbook's and media's.
 */
const MOVED_KEYS = ["messages", "calls", "hangouts", "llm", "workouts", "habits", "logbook", "films", "books"];

/** The string literals in `code` (each quoted string, and a template's text outside its `${}`) and its code with no string or comment left. */
function scan(code: string): { strings: string[]; bare: string } {
  const strings: string[] = [];
  let bare = "";
  let i = 0;
  /** Inside a template's `${}`, how deep its braces are, a level a template. */
  const depths: number[] = [];
  const quoted = (quote: string) => {
    let text = "";
    for (i++; i < code.length && code[i] !== quote; i++) text += code[i] === "\\" ? code[++i] : code[i];
    i++;
    strings.push(text);
    bare += " ";
  };
  const template = () => {
    let text = "";
    for (i++; i < code.length; i++) {
      if (code[i] === "\\") text += code[++i];
      else if (code[i] === "`") break;
      else if (code[i] === "$" && code[i + 1] === "{") {
        strings.push(text);
        depths.push(0);
        i += 2;
        bare += " ";
        return;
      } else text += code[i];
    }
    i++;
    strings.push(text);
    bare += " ";
  };
  while (i < code.length) {
    const c = code[i];
    if (c === "/" && code[i + 1] === "/") while (i < code.length && code[i] !== "\n") i++;
    else if (c === "/" && code[i + 1] === "*") i = code.indexOf("*/", i + 2) + 2;
    else if (c === '"' || c === "'") quoted(c);
    else if (c === "`") template();
    else if (c === "{" && depths.length > 0) (depths[depths.length - 1]++, (bare += c), i++);
    else if (c === "}" && depths.length > 0 && depths[depths.length - 1] === 0) {
      // The end of a template's `${}`: its text goes on after the brace.
      depths.pop();
      template();
    } else if (c === "}" && depths.length > 0) (depths[depths.length - 1]--, (bare += c), i++);
    else (bare += c, i++);
  }
  return { strings, bare };
}

describe("the calendar names no kind", () => {
  const read = (file: string) => readFileSync(fileURLToPath(new URL(`./${file}`, import.meta.url)), "utf8");

  it("looks at every file of its folder but the tests and their helper", () => {
    const folder = fileURLToPath(new URL("./", import.meta.url));
    const files = readdirSync(folder).filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file));
    expect(files.filter((file) => !CALENDAR_FILES.includes(file) && !NOT_LOOKED_AT.includes(file))).toEqual([]);
    // Friend map's day panel, its link to a person's page and its faces left with it; the core's own kinds' folder with theirs.
    for (const gone of ["DayPeople.tsx", "friendMap.ts", "faces.tsx", "kinds"]) expect(readdirSync(folder)).not.toContain(gone);
  });

  it("reads a file's strings and code apart, comments and all", () => {
    const { strings, bare } = scan('const a = "calls"; // "llm"\n/* "habits" */ const b = `cal-card--${kind.kind}`; const agentRow = `x${f({ y: "books" })}z`;');
    expect(strings).toEqual(["calls", "cal-card--", "", "x", "books", "z"]);
    expect(bare).toContain("agentRow");
    expect(bare).not.toContain("cal-card");
    expect(bare).not.toContain("llm");
  });

  it("holds no kind's key as a string literal, and no word of one in an identifier", () => {
    const found: string[] = [];
    for (const file of CALENDAR_FILES) {
      const { strings, bare } = scan(read(file));
      for (const text of strings) if (MOVED_KEYS.includes(text) || /friend.?map|chat|messaged/i.test(text)) found.push(`${file}: "${text}"`);
      for (const [word] of bare.matchAll(/[A-Za-z_$][\w$]*/g)) if (/agent|ritual|habit|workout|logbook|messaged|friend.?map|chat/i.test(word)) found.push(`${file}: ${word}`);
    }
    expect(found).toEqual([]);
  });
});
