// @vitest-environment jsdom
// The Location page (LocationPage.tsx), its route stood in for and its map too (no WebGL here): it opens on the latest
// day with a trip and path points, the day in the address; selecting a visit or a trip from the list keeps the list
// where it was scrolled, frames the map on it, and says what it is (an uncertain mode said so, a trip with no path
// point said so); Day view brings the day back; the arrows step the days, the list back at its top; the iPhone
// recorder's layer is listed and counted apart, a day it alone holds among the days, and the map draws either layer
// alone; the trips between its visits are listed among them by their inferred mode, their details saying what it was
// inferred from; its rough fixes are hidden from the map until the legend's switch shows them; the legend is a line a source,
// its name before its own keys; and axe finds nothing wrong.

import "life-archive/sdk/testingDom.ts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { DayAnswer, RecorderTrip, RecorderVisit, TimelineAnswer, TimelineDay, TripEntry, VisitEntry } from "../wire.ts";
import type { Layers, Selection } from "./model.ts";
import { LocationPage } from "./LocationPage.tsx";

/** What the stand-in map was last given. */
const drawn: { selection: Selection; frame: number; region: unknown; layers: Layers; rough: boolean }[] = [];
vi.mock("./DayMap.tsx", () => ({
  DayMap: (props: { selection: Selection; frame: number; region: unknown; layers: Layers; rough: boolean }) => {
    drawn.push({ selection: props.selection, frame: props.frame, region: props.region, layers: props.layers, rough: props.rough });
    return <div data-testid="map" />;
  },
}));

const H = 60 * 60 * 1000;
const START = Date.parse("2026-03-04T19:00:00Z"); // 06:00 on 5 March in Melbourne

const NONE = { points: 0, visits: 0 };
const dayOf = (n: number, points: number, trips: number, recorder = NONE): TimelineDay => ({ day: `2026-03-0${5 + n}`, start: START + n * 24 * H, end: START + (n + 1) * 24 * H, visits: 2, trips, points, snapshot: 1, recorder });
const NO_RECORDER: TimelineAnswer["recorder"] = { points: 0, rough: 0, visits: 0, firstAt: null, lastAt: null, installations: 0 };
const TIMELINE: TimelineAnswer = {
  days: [dayOf(0, 4, 1), dayOf(1, 3, 2), dayOf(2, 0, 0)],
  gaps: [{ from: START + 30 * H, to: START + 70 * H }],
  totals: { days: 3, visits: 6, trips: 3, points: 7 },
  snapshots: [{ id: 1, importedAt: START + 80 * H, firstAt: START, lastAt: START + 72 * H, visits: 6, trips: 3, points: 7, days: 3 }],
  maps: null,
  recorder: NO_RECORDER,
};

const visit = (id: string, at: number, label: string): VisitEntry => ({
  kind: "visit", id, start: at, end: at + 2 * H, label, semantic: label === "Home" ? "Home" : "Unknown", labelled: label === "Home", placeId: "made-up-place", address: null,
  level: 0, probability: 0.9, placeProbability: 0.6, place: [50.5, 10.5], points: 0,
});
const trip = (id: string, at: number, mode: string, modeProbability: number, path: TripEntry["path"]): TripEntry => ({
  kind: "trip", id, start: at, end: at + H, mode, label: mode.replace(/^in /, "").replace(/^./, (c) => c.toUpperCase()), modeUncertain: modeProbability < 0.5, long: false,
  meters: 4200, probability: 0.95, modeProbability, from: [50.5, 10.5], to: [50.52, 10.55], path,
});

/** The made-up home, where the trips start: named by its label, never by its coordinates. */
const HOME: DayAnswer["named"] = [{ label: "Home", place: [50.5, 10.5] }];

const DAYS: Record<string, DayAnswer> = {
  "2026-03-05": { day: "2026-03-05", start: START, end: START + 24 * H, snapshot: 1, entries: [visit("visit-1", START + H, "Home"), trip("trip-1", START + 3 * H, "walking", 0.9, [[START + 3 * H, 50.5, 10.5]])], points: [[START + 3 * H, 50.5, 10.5]], named: HOME, recorder: { points: [], rough: [], visits: [], trips: [] } },
  "2026-03-06": {
    day: "2026-03-06", start: START + 24 * H, end: START + 48 * H, snapshot: 1,
    entries: [
      visit("visit-2", START + 25 * H, "Home"),
      trip("trip-2", START + 27 * H, "cycling", 0.34, [[START + 27 * H, 50.5, 10.5], [START + 27 * H + 60_000, 50.51, 10.52]]),
      trip("trip-3", START + 29 * H, "in tram", 0.7, []),
      ...Array.from({ length: 12 }, (_, n) => visit(`visit-x${n}`, START + 30 * H + n * H, "Unknown place")),
    ],
    points: [[START + 27 * H, 50.5, 10.5]],
    named: HOME,
    recorder: { points: [], rough: [], visits: [], trips: [] },
  },
  "2026-03-07": { day: "2026-03-07", start: START + 48 * H, end: START + 72 * H, snapshot: 1, entries: [], points: [], named: HOME, recorder: { points: [], rough: [], visits: [], trips: [] } },
};

/** The recorder's visits, made up: one at home (named so) whose departure the phone knows, one elsewhere still open. */
const recorderVisit = (id: string, at: number, place: [number, number], departed: number | null): RecorderVisit => ({ id, capturedAt: departed ?? at, arrivedAt: at, departedAt: departed, place, accuracyM: 35, from: at, to: departed ?? at + H, ends: departed === null ? "now" : "departure" });

/** The same days with the recorder's events on the last two and a day after them it alone holds. */
function withRecorder(): void {
  TIMELINE.days = [dayOf(0, 4, 1), dayOf(1, 3, 2, { points: 2, visits: 1 }), dayOf(2, 0, 0, { points: 1, visits: 0 }), { ...dayOf(3, 0, 0, { points: 3, visits: 2 }), snapshot: null, visits: 0 }];
  TIMELINE.recorder = { points: 6, rough: 1, visits: 3, firstAt: START + 26 * H, lastAt: START + 80 * H, installations: 1 };
  DAYS["2026-03-06"] = { ...DAYS["2026-03-06"], recorder: { points: [{ id: "r1", at: START + 27 * H, place: [50.505, 10.505], accuracyM: 65 }, { id: "r2", at: START + 28 * H, place: [50.51, 10.51], accuracyM: 65 }], rough: [], visits: [recorderVisit("rv1", START + 26 * H, [50.5001, 10.5001], START + 26.5 * H)], trips: [] } };
  DAYS["2026-03-08"] = {
    day: "2026-03-08", start: START + 72 * H, end: START + 96 * H, snapshot: null, entries: [], points: [], named: HOME,
    recorder: {
      points: [{ id: "r3", at: START + 74 * H, place: [50.51, 10.52], accuracyM: 65 }, { id: "r4", at: START + 75 * H, place: [50.515, 10.53], accuracyM: 65 }, { id: "r5", at: START + 76 * H, place: [50.52, 10.54], accuracyM: 65 }],
      // A rough fix (a phone tower's), far off where the phone was: a faded circle alone, in no count.
      rough: [{ id: "r6", at: START + 74.1 * H, place: [50.56, 10.6], accuracyM: 1414 }],
      visits: [recorderVisit("rv2", START + 72.5 * H, [50.5, 10.5], START + 73.5 * H), recorderVisit("rv3", START + 77 * H, [50.52, 10.55], null)],
      trips: [],
    },
  };
}

const ok = (body: unknown) => ({ ok: true, status: 200, statusText: "OK", json: async () => body }) as Response;

const PLAIN = { days: TIMELINE.days, gaps: TIMELINE.gaps, recorder: TIMELINE.recorder, sixth: DAYS["2026-03-06"] };

beforeEach(() => {
  drawn.length = 0;
  Object.assign(TIMELINE, { days: PLAIN.days, gaps: PLAIN.gaps, recorder: PLAIN.recorder });
  DAYS["2026-03-06"] = PLAIN.sixth;
  delete DAYS["2026-03-08"];
  history.replaceState(null, "", "/life-archive/location");
  globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
    const path = String(url);
    if (path.endsWith("/timeline")) return ok(TIMELINE);
    const day = /timeline\/(\d{4}-\d{2}-\d{2})$/.exec(path)?.[1];
    return day ? ok(DAYS[day]) : ({ ok: false, status: 400, statusText: "Bad Request", json: async () => ({ error: "a day is YYYY-MM-DD" }) } as Response);
  }) as typeof fetch;
});
afterEach(cleanup);

const settle = () => act(() => new Promise((done) => setTimeout(done, 0)));
const list = () => screen.getByRole("list", { name: "The day's visits and trips" });
/** What scrolls the day's lists, Google's and the recorder's. */
const scroller = () => list().closest(".loc-lists") as HTMLElement;

test("opens on the latest day with a trip and path points, the day in the address", async () => {
  render(<LocationPage />);
  await settle();
  expect(screen.getByRole("heading", { level: 2 }).textContent).toMatch(/6 March 2026/);
  expect(location.search).toBe("?day=2026-03-06");
  expect(screen.getByRole("button", { name: "Next day" }).getAttribute("aria-disabled") ?? String((screen.getByRole("button", { name: "Next day" }) as HTMLButtonElement).disabled)).not.toBe("true");
});

test("an address with no such day opens on the latest day with a trip and path points", async () => {
  history.replaceState(null, "", "/life-archive/location?day=2026-3-5");
  render(<LocationPage />);
  await settle();
  expect(screen.queryByText(/unavailable/)).toBeNull();
  expect(screen.getByRole("heading", { level: 2 }).textContent).toMatch(/6 March 2026/);
  expect(location.search).toBe("?day=2026-03-06");
});

test("an address with a day the exports hold opens on it", async () => {
  history.replaceState(null, "", "/life-archive/location?day=2026-03-05");
  render(<LocationPage />);
  await settle();
  expect(screen.getByRole("heading", { level: 2 }).textContent).toMatch(/5 March 2026/);
});

test("selecting a trip keeps the list where it was, frames the map on it and says its mode is uncertain; Day view brings the day back", async () => {
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  const lists = scroller();
  lists.scrollTop = 140;
  const framesBefore = drawn.at(-1)!.frame;
  await user.click(screen.getByRole("button", { name: /Cycling/ }));
  expect(lists.scrollTop).toBe(140);
  expect(scroller()).toBe(lists);
  expect(screen.getByRole("button", { name: /Cycling/ }).getAttribute("aria-pressed")).toBe("true");
  expect(drawn.at(-1)!.selection).toMatchObject({ kind: "entry", entry: { id: "trip-2" } });
  expect(drawn.at(-1)!.frame).toBe(framesBefore + 1);
  expect(screen.getByText(/Google is unsure of this mode \(34%\)/)).toBeTruthy();
  expect(screen.getByText(/Selected trip · Cycling · 2 path points/)).toBeTruthy();
  // It starts at home, named so and never by its coordinates; it ends elsewhere, by its coordinates.
  expect(screen.queryByText("50.500000, 10.500000")).toBeNull();
  expect(screen.getByText("50.520000, 10.550000")).toBeTruthy();

  await user.click(screen.getByRole("button", { name: /Tram/ }));
  expect(lists.scrollTop).toBe(140);
  expect(screen.getByText(/it kept no path point for this trip, so no line is drawn/)).toBeTruthy();

  await user.click(screen.getByRole("button", { name: "Day view" }));
  expect(drawn.at(-1)!.selection).toBeNull();
  expect(screen.getByText("This day · Google: 2 visits · 2 trips · 3 path points")).toBeTruthy();
});

test("the arrows step the days, the list back at its top and the selection gone", async () => {
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  await user.click(screen.getByRole("button", { name: /Cycling/ }));
  scroller().scrollTop = 90;
  await user.click(screen.getByRole("button", { name: "Previous day" }));
  await settle();
  expect(location.search).toBe("?day=2026-03-05");
  expect(scroller().scrollTop).toBe(0);
  expect(drawn.at(-1)!.selection).toBeNull();
  await user.click(screen.getByRole("button", { name: "Next day" }));
  await user.click(screen.getByRole("button", { name: "Next day" }));
  await settle();
  expect(screen.getByText("No visits or trips Google inferred on this day.")).toBeTruthy();
});

test("a gap picked opens the day in its middle with the gap selected", async () => {
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  await user.click(screen.getByRole("button", { name: /Gaps in Google's path points over a day/ }));
  await user.click(screen.getByRole("button", { name: / – .* · 1 d 16 h$/ }));
  await settle();
  expect(drawn.at(-1)!.selection).toMatchObject({ kind: "gap" });
  expect(screen.getByText("Gap between path points")).toBeTruthy();
});

test("a gap picked while the recorder's layer is drawn alone brings both back, on the open day and on another", async () => {
  withRecorder();
  // One more gap, whose middle is on the open day (8 March).
  TIMELINE.gaps = [...PLAIN.gaps, { from: START + 66 * H, to: START + 96 * H }];
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  await user.click(screen.getByRole("radio", { name: "Recorder" }));
  expect(drawn.at(-1)!.layers).toBe("recorder");
  await user.click(screen.getByRole("button", { name: /Gaps in Google's path points over a day/ }));
  await user.click(screen.getByRole("button", { name: / – .* · 1 d 6 h$/ }));
  await settle();
  expect(location.search).toBe("?day=2026-03-08");
  expect(drawn.at(-1)).toMatchObject({ layers: "both", selection: { kind: "gap" } });

  await user.click(screen.getByRole("radio", { name: "Recorder" }));
  expect(drawn.at(-1)).toMatchObject({ layers: "recorder", selection: null });
  await user.click(screen.getByRole("button", { name: / – .* · 1 d 16 h$/ }));
  await settle();
  expect(location.search).toBe("?day=2026-03-07");
  expect(drawn.at(-1)).toMatchObject({ layers: "both", selection: { kind: "gap" } });
});

test("opens on the latest day the recorder alone holds, listing and counting its layer apart, home named so", async () => {
  withRecorder();
  render(<LocationPage />);
  await settle();
  expect(location.search).toBe("?day=2026-03-08");
  expect(screen.getByText("This day · Recorder: 2 visits · 3 points")).toBeTruthy();
  expect(screen.getByText("No visits or trips Google inferred on this day.")).toBeTruthy();
  const visits = screen.getByRole("list", { name: "The recorder's visits and trips" });
  expect([...visits.querySelectorAll("strong")].map((s) => s.textContent)).toEqual(["Home", "50.520000, 10.550000"]);
  expect(visits.textContent).toMatch(/departure not yet known/);
  expect(screen.getByText(/The iPhone recorder: 6 points and 3 visits, .* from 1 installation; kept apart from Google's exports\. Its 1 rough fix, less precise than 100 m, is kept but left out of its points and bars\./)).toBeTruthy();
  expect(screen.getByRole("button", { name: /8 March 2026: 0 path points of Google's, 5 recorder events/ })).toBeTruthy();
  // Its rough fix is said apart from its points, in no count, and the legend's key for it says what its circle means.
  expect(screen.getByRole("heading", { name: /iPhone recorder/ }).textContent).toBe("iPhone recorder · 3 points · 1 rough fix, left out");
  expect(screen.getByLabelText("Map legend").contains(screen.getByRole("button", { name: "Rough fix · hidden", description: /a fix less precise than 100 m, somewhere in its circle$/ }))).toBe(true);
});

test("the legend is one line, each source's name before its own keys; the layers' switch is in the map's head; and a list's head words are one part beside its mark", async () => {
  withRecorder();
  render(<LocationPage />);
  await settle();
  const legend = screen.getByLabelText("Map legend");
  // One row in the seam's strip, which scrolls it where it does not fit: it never wraps, so "Recorder" is never the
  // last word of Google's line, as it once was.
  const line = legend.querySelector('[data-part="loc-legend-strip"] .loc-legend__line')!;
  const sources = [...line.children].map((source) => ({
    name: source.querySelector(".loc-legend__group")?.textContent,
    first: source.firstElementChild?.className,
    keys: [...source.querySelectorAll(".loc-legend__keys > .loc-key")].map((key) => key.textContent?.replace(/ · .*/, "")),
  }));
  expect(sources).toEqual([
    { name: "Google", first: "loc-legend__group", keys: ["Visit", "Trip end", "Path point", "No path point near"] },
    { name: "Recorder", first: "loc-legend__group", keys: ["Visit", "Point", "Rough fix"] },
  ]);
  // The layers' switch is a control of the map's card, in its head, not a part of the legend.
  const layers = screen.getByRole("radiogroup", { name: "Layers on the map" });
  expect(legend.contains(layers)).toBe(false);
  expect(document.querySelector(".loc__map-card .card__head")?.contains(layers)).toBe(true);
  // A list's head is a mark and one part of words, the two columns its rows have, so its mark and its name share theirs.
  for (const head of document.querySelectorAll(".loc-lists__head")) {
    expect([...head.children].map((part) => part.tagName)).toEqual(["SPAN", "SPAN"]);
    expect(head.firstElementChild?.classList.contains("loc-symbol")).toBe(true);
  }
});

test("the recorder's rough fixes are hidden from the map by default, and the legend's switch shows and hides them", async () => {
  withRecorder();
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  expect(location.search).toBe("?day=2026-03-08");
  // Hidden: the map is told not to draw them, the switch is not pressed, and the list says where they went.
  expect(drawn.at(-1)!.rough).toBe(false);
  const roughSwitch = screen.getByRole("button", { name: "Rough fix · hidden" });
  expect(roughSwitch.getAttribute("aria-pressed")).toBe("false");
  // Hidden, the key is its first words, and its tooltip says the whole of it.
  expect(roughSwitch.textContent).toBe("Rough fix · hidden");
  // Shown: drawn and framed anew, the switch pressed; still out of every count.
  const framesBefore = drawn.at(-1)!.frame;
  await user.click(roughSwitch);
  expect(drawn.at(-1)).toMatchObject({ rough: true, frame: framesBefore + 1 });
  expect(roughSwitch.getAttribute("aria-pressed")).toBe("true");
  // Shown, the key says what the circles now on the map mean.
  expect(roughSwitch.textContent).toBe("Rough fix, less precise than 100 m: somewhere in its circle · shown");
  expect(screen.getByRole("heading", { name: /iPhone recorder/ }).textContent).toBe("iPhone recorder · 3 points · 1 rough fix, left out");
  expect(screen.getByText("This day · Recorder: 2 visits · 3 points")).toBeTruthy();
  // And hidden again.
  await user.click(roughSwitch);
  expect(drawn.at(-1)!.rough).toBe(false);
});

test("a day the recorder sent only points and a rough fix on says where each is, the rough one hidden or shown", async () => {
  withRecorder();
  DAYS["2026-03-08"] = { ...DAYS["2026-03-08"], recorder: { ...DAYS["2026-03-08"].recorder, visits: [] } };
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  expect(screen.getByText("No visit the recorder sent on this day; its points are on the map; its 1 rough fix (less precise than 100 m) is hidden from the map.")).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Rough fix · hidden" }));
  expect(screen.getByText("No visit the recorder sent on this day; its points are on the map; its 1 rough fix (less precise than 100 m) is the faded circle.")).toBeTruthy();
});

test("a recorder visit chosen frames the map on it and says its departure is not yet known; the layer switch draws either layer alone", async () => {
  withRecorder();
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  const framesBefore = drawn.at(-1)!.frame;
  await user.click(screen.getByRole("button", { name: /50\.520000, 10\.550000/ }));
  expect(drawn.at(-1)!.selection).toMatchObject({ kind: "recorder-visit", visit: { id: "rv3" } });
  expect(drawn.at(-1)!.frame).toBe(framesBefore + 1);
  expect(screen.getByText("Selected recorder visit · 50.520000, 10.550000")).toBeTruthy();
  expect(screen.getByText("Not yet known")).toBeTruthy();
  expect(screen.getByText("Within 35 m")).toBeTruthy();

  // Google's layer alone hides the recorder's, and with it the recorder's choice.
  await user.click(screen.getByRole("radio", { name: "Google" }));
  expect(drawn.at(-1)).toMatchObject({ layers: "google", selection: null });
  // A recorder visit chosen while it is hidden brings both back.
  await user.click(screen.getByRole("button", { name: /^Home/ }));
  expect(drawn.at(-1)).toMatchObject({ layers: "both", selection: { kind: "recorder-visit", visit: { id: "rv2" } } });
  await user.click(screen.getByRole("radio", { name: "Recorder" }));
  expect(drawn.at(-1)!.layers).toBe("recorder");
});

test("a day both hold shows Google's and the recorder's side by side, each with its own counts and strip", async () => {
  withRecorder();
  history.replaceState(null, "", "/life-archive/location?day=2026-03-06");
  render(<LocationPage />);
  await settle();
  expect(screen.getByText("This day · Google: 2 visits · 2 trips · 3 path points · Recorder: 1 visit · 2 points")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Cycling/ })).toBeTruthy();
  expect(screen.getByRole("list", { name: "The recorder's visits and trips" }).textContent).toMatch(/Home.*Recorder visit · until/);
  expect(screen.getByRole("img", { name: /^2 recorder points in this time/ })).toBeTruthy();
});

/** Opens the recorder's day with the visit `visit` alone, and gives its details once it is chosen. */
async function detailsOf(visit: RecorderVisit, day: Partial<DayAnswer["recorder"]> = {}): Promise<string> {
  DAYS["2026-03-08"] = { ...DAYS["2026-03-08"], recorder: { ...DAYS["2026-03-08"].recorder, ...day, visits: [visit] } };
  history.replaceState(null, "", "/life-archive/location?day=2026-03-08");
  render(<LocationPage />);
  await settle();
  await userEvent.setup().click(screen.getByRole("list", { name: "The recorder's visits and trips" }).querySelector("button")!);
  return screen.getByRole("heading", { name: "Recorder visit" }).closest(".loc-body")!.textContent!;
}

test("an open recorder visit's details say what it is drawn to from the answer, however long the page has been open", async () => {
  withRecorder();
  // The visit ended at the archive's clock as the day was read, and the page's clock is long past it.
  const open = { ...recorderVisit("rv4", START + 77 * H, [50.52, 10.55], null), to: START + 78 * H };
  const still = await detailsOf({ ...open, ends: "now" });
  expect(still).toMatch(/Nothing was recorded after it when this day was read, so it is taken to last to 8 Mar 2026 · 12:00 pm\./);
  expect(still).not.toMatch(/next recorded something/);
  cleanup();
  // The phone moved on within the last minute.
  const now = Date.now();
  const moved = await detailsOf({ ...open, to: now - 10_000, ends: "next-event" });
  expect(moved).toMatch(/when the phone next recorded something away from it\./);
  expect(moved).not.toMatch(/Nothing was recorded/);
});

test("a recorder visit over two days counts and draws the opened day's points alone, and says so", async () => {
  withRecorder();
  // From 20:00 the evening before to 09:30 on the day, which holds points at 08:00, 09:00 and 10:00.
  const stay = recorderVisit("rv5", START + 62 * H, [50.52, 10.55], START + 75.5 * H);
  const words = await detailsOf(stay);
  expect(words).toMatch(/2 recorder points in it on this day/);
  expect(words).toMatch(/It runs beyond this day: its strip and its points on the map are this day's alone\./);
  // The strip runs from the day's 06:00 to the departure, 3.5 hours: its points are 2 and 3 hours in.
  const ticks = [...screen.getByRole("img", { name: /^2 recorder points in it on this day/ }).querySelectorAll<HTMLElement>(".loc-strip__tick")].map((tick) => Math.round(Number.parseFloat(tick.style.left)));
  expect(ticks).toEqual([57, 86]);
  cleanup();
  const within = await detailsOf(recorderVisit("rv6", START + 72.5 * H, [50.52, 10.55], START + 74.5 * H));
  expect(within).toMatch(/1 recorder point in it on this day/);
  expect(within).not.toMatch(/runs beyond this day/);
});

test("a recorder visit that departs after the day says the next day only for the next archive day, else the departure's date", async () => {
  withRecorder();
  const day = DAYS["2026-03-06"];
  const until = async (departed: number) => {
    DAYS["2026-03-06"] = { ...day, recorder: { ...day.recorder, visits: [recorderVisit("rv1", START + 26 * H, [50.5001, 10.5001], departed)] } };
    history.replaceState(null, "", "/life-archive/location?day=2026-03-06");
    render(<LocationPage />);
    await settle();
    const words = /until (.*) · within/.exec(screen.getByRole("list", { name: "The recorder's visits and trips" }).textContent ?? "")?.[1];
    cleanup();
    return words;
  };
  // The archive's 6 March runs to 06:00 on the 7th, and its next day to 06:00 on the 8th.
  expect(await until(START + 47.5 * H)).toBe("5:30 am");
  expect(await until(START + 48 * H)).toBe("the next day");
  expect(await until(START + 71.5 * H)).toBe("the next day");
  expect(await until(START + 72 * H)).toMatch(/^8 Mar 2026$/);
  expect(await until(START + 98 * H)).toMatch(/^9 Mar 2026$/);
});

test("has nothing axe finds wrong", async () => {
  const { container } = render(<LocationPage />);
  await settle();
  const found = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(found.violations.map((v) => v.id)).toEqual([]);
});

test("has nothing axe finds wrong with the recorder's layer beside Google's", async () => {
  withRecorder();
  history.replaceState(null, "", "/life-archive/location?day=2026-03-06");
  const { container } = render(<LocationPage />);
  await settle();
  const found = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(found.violations.map((v) => v.id)).toEqual([]);
});

test("a trip between the recorder's visits is listed by its mode among them, and its details say what that was read or inferred from, and the workout over it", async () => {
  withRecorder();
  const ride: RecorderTrip = {
    id: "trip-from-rv2", fromVisit: "rv2", toVisit: "rv3", start: START + 73.5 * H, end: START + 77 * H, begins: "departure", ends: "arrival", from: [50.5, 10.5], to: [50.52, 10.55],
    meters: 4321, points: 3, lastPointAt: START + 76 * H, mode: "cycling", modeFrom: { by: "workout" }, phone: null,
    workout: { module: "exercise", origin: "rituals", nativeId: "rituals-2026-03-08-1", family: "ride", start: START + 73.4 * H, end: START + 77.1 * H },
  };
  const recorderOf = (trips: RecorderTrip[]) => (DAYS["2026-03-08"] = { ...DAYS["2026-03-08"], recorder: { ...DAYS["2026-03-08"].recorder, trips } });
  recorderOf([ride]);
  const user = userEvent.setup();
  render(<LocationPage />);
  await settle();
  // Between the visit it leaves and the one it reaches, by when each begins.
  expect(screen.getByRole("list", { name: "The recorder's visits and trips" }).textContent).toMatch(/Home.*Recorder visit.*Cycling.*Recorder trip · mode inferred · 4\.3 km along its fixes.*Recorder visit/);
  expect(screen.getByRole("heading", { name: /iPhone recorder/ }).textContent).toBe("iPhone recorder · 3 points · 1 trip between its visits · 1 rough fix, left out");
  await user.click(screen.getByRole("button", { name: /^Cycling/ }));
  expect(drawn.at(-1)!.selection).toMatchObject({ kind: "recorder-trip", trip: { id: "trip-from-rv2" } });
  expect(screen.getByText("Selected recorder trip · Cycling")).toBeTruthy();
  const details = () => screen.getByRole("heading", { name: "Recorder trip" }).closest(".loc-body")!.textContent!;
  expect(details()).toMatch(/How the mode is knownA ride \(rituals\), .+? to .+? covers it.*Workout over itA ride \(rituals\)/);
  expect(details()).toMatch(/the way between two of its visits/);
  expect(screen.getByRole("img", { name: /^3 recorder points in it on this day/ })).toBeTruthy();
  cleanup();

  // Still open: no visit after it yet, its mode not known, and said so.
  recorderOf([{ ...ride, toVisit: null, to: null, end: START + 78 * H, ends: "now", mode: "unknown", modeFrom: { by: "none", why: "it is still open, its speed saying nothing until it ends, and neither the phone's motion activity nor a ride, run, walk or swim of his covers it" } }]);
  render(<LocationPage />);
  await settle();
  expect(screen.getByRole("list", { name: "The recorder's visits and trips" }).textContent).toMatch(/Travel.*Recorder trip · mode not known · not arrived yet/);
  await user.click(screen.getByRole("button", { name: /^Travel/ }));
  expect(details()).toMatch(/ArrivedNot yet: no visit after it/);
  expect(details()).toMatch(/Not known: it is still open/);
  cleanup();

  // Too fast for a walk: in a vehicle, with what the phone called it beside.
  recorderOf([{ ...ride, mode: "in a vehicle", modeFrom: { by: "speed", kmh: 17.4 }, phone: { activity: "walking", seconds: { walking: 11_400, stationary: 600 } }, workout: null }]);
  render(<LocationPage />);
  await settle();
  await user.click(screen.getByRole("button", { name: /^In a vehicle/ }));
  expect(details()).toMatch(/17\.4 km\/h: too fast to be a walk/);
  expect(details()).toMatch(/walking 3 h 10 min, stationary 10 min/);
});
