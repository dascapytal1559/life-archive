// @vitest-environment jsdom
// The Events page's Reconcile (ReconcileView.tsx) over made-up answers: a photo taken out shows its day as the server
// answers it, an answer that comes once he has gone on to another day leaves that day shown, each event says how sure
// the reconcile is of it with its sources, a conflict is answered as he chooses and the day then counts none to settle,
// a day with a conflict but no run of its own (its plans alone run) is offered, the nightly job's switch is said when
// off, and an event's drawer shows its sources.

import "life-archive/sdk/testingDom.ts";
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dayPath, daysPath, entryPath, NO_COUNTS, removeSourcePath, settleConflictPath, type ConflictShown, type DayRunShown, type EntrySources, type ReconcileDay, type ReconcileDays } from "../wire.ts";
import { EntrySourcesShown, ReconcileView } from "./ReconcileView.tsx";

const run = (day: string): DayRunShown => ({ ...NO_COUNTS, day, at: 1, seconds: 1, photos: 1, meals: 1, joined: 1, alone: 1, conflicts: 1, journals: "day", pictures: true, unlooked: null, calls: 2, error: null, done: true });
const CONFLICT: ConflictShown = {
  id: 7, kind: "meal", said: 'Lunch: made-up soup (his journal: "A made-up sentence of his.")', data: "1 photo of a meal from 12:40 that does not look like it",
  answers: [{ answer: "one", label: "One meal: these photos are Lunch: made-up soup" }, { answer: "two", label: "Two meals: these photos are a lunch of their own" }],
  photos: [{ id: "MADE-UP-DAY-01", taken: 2, thumb: null }], event: null,
};
const DINNER = { module: "logbook", origin: "logbook", nativeId: "entry/1" };
const day = (on: string, label: string, link: number): ReconcileDay => ({
  day: on, run: run(on),
  events: [{
    entry: { ...DINNER, nativeId: `entry/${link}` }, kind: "meal", label, at: null, there: true, confidence: "photos-only",
    sources: [
      { id: link, source: "photo", role: "attached", how: "alone", photo: { id: `MADE-UP-${link}`, taken: 1, thumb: `/made-up/thumb/${link}` }, words: "" },
      { id: 100 + link, source: "photo", role: "time", how: "photos", photo: { id: `MADE-UP-${link}`, taken: 1, thumb: null }, words: "the first of 1 photo, 19:05" },
    ],
  }],
  conflicts: link === 1 ? [CONFLICT] : [],
});
const FIRST = day("2026-12-02", "Dinner", 1);
// Its run found a conflict he has settled since: none waits.
const SECOND = day("2026-12-01", "Lunch", 2);
// A day its plans alone were run over (`reconcile plans`): a conflict, and no run.
const PLANS_ONLY: ReconcileDay = { day: "2026-06-01", run: null, events: [], conflicts: [{ ...CONFLICT, id: 8, kind: "plan", said: 'Went to A made-up concert (his journal: "A made-up sentence.")', data: "his phone was elsewhere" }] };

let takenOut: (answer: ReconcileDay) => void;
let answered: unknown = null;
let nightly = true;
beforeEach(() => {
  answered = null;
  nightly = true;
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
    const path = new URL(url, "http://localhost").pathname + new URL(url, "http://localhost").search;
    if (path === daysPath()) {
      const days: ReconcileDays = { nightly, days: [FIRST, SECOND, PLANS_ONLY].map((one) => ({ day: one.day, run: one.run, open: one.conflicts.length })) };
      return Promise.resolve(Response.json(days));
    }
    if (path === dayPath(PLANS_ONLY.day)) return Promise.resolve(Response.json(PLANS_ONLY));
    if (path === dayPath(FIRST.day)) return Promise.resolve(Response.json(FIRST));
    if (path === dayPath(SECOND.day)) return Promise.resolve(Response.json(SECOND));
    if (path === removeSourcePath(1)) return new Promise<Response>((resolve) => (takenOut = (answer) => resolve(Response.json(answer))));
    if (path === settleConflictPath(7)) {
      answered = JSON.parse(String(init?.body));
      return Promise.resolve(Response.json({ ...FIRST, conflicts: [], events: [...FIRST.events, { ...FIRST.events[0]!, entry: { ...DINNER, nativeId: "entry/9" }, label: "Lunch: made-up soup", confidence: "agree" }] }));
    }
    if (path === entryPath(DINNER)) return Promise.resolve(Response.json({ sources: FIRST.events[0]!.sources } satisfies EntrySources));
    throw new Error(`nothing made up at ${path}`);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const settle = () => act(() => new Promise((done) => setTimeout(done, 0)));
const takeOut = () => userEvent.click(screen.getByRole("button", { name: /out of Dinner$/ }));

test("a photo taken out shows its day as the server answers it", async () => {
  render(<ReconcileView />);
  await settle();
  await takeOut();
  takenOut({ ...FIRST, events: [] });
  await settle();
  expect(screen.getByText("Nothing was filed or joined this day.")).toBeDefined();
});

test("an answer for a day he has left leaves the day he chose shown", async () => {
  render(<ReconcileView />);
  await settle();
  await takeOut();
  await userEvent.click(screen.getByRole("button", { name: /1 December/ }));
  await settle();
  takenOut({ ...FIRST, events: [] });
  await settle();
  expect(screen.getByRole("region", { name: "Lunch" })).toBeDefined();
});

test("each event says how sure the reconcile is of it and its sources, and a conflict answered one meal is made so", async () => {
  render(<ReconcileView />);
  await settle();
  const dinner = screen.getByRole("region", { name: "Dinner" });
  expect(dinner.textContent).toContain("from photos alone");
  expect(dinner.textContent).toContain("Time from photo: the first of 1 photo, 19:05");
  const conflict = screen.getByRole("region", { name: `To settle: ${CONFLICT.said}` });
  expect(conflict.textContent).toContain("does not look like it");
  await userEvent.click(screen.getByRole("button", { name: "One meal: these photos are Lunch: made-up soup" }));
  await settle();
  expect(answered).toEqual({ answer: "one" });
  expect(screen.queryByRole("region", { name: /^To settle/ })).toBeNull();
  expect(screen.getByRole("region", { name: "Lunch: made-up soup" }).textContent).toContain("matches your words");
  // The day's summary and its button count what waits now, not what its run found.
  expect(screen.queryByText(/to settle/)).toBeNull();
  expect(screen.getByRole("button", { name: /^Wednesday 2 December: / }).getAttribute("aria-label")).not.toMatch(/to settle/);
});

test("a day counts only the conflicts still open, and a day with one but no run of its own is offered", async () => {
  render(<ReconcileView />);
  await settle();
  expect(screen.getByRole("button", { name: /^Tuesday 1 December: / }).getAttribute("aria-label")).not.toMatch(/to settle/);
  await userEvent.click(screen.getByRole("button", { name: /^Monday 1 June: no run of its own yet · 1 to settle$/ }));
  await settle();
  expect(screen.getByRole("region", { name: `To settle: ${PLANS_ONLY.conflicts[0]!.said}` })).toBeDefined();
});

test("says the nightly job is off and how to switch it on", async () => {
  nightly = false;
  render(<ReconcileView />);
  await settle();
  expect(screen.getByText(/npm run module -- reconcile nightly on/)).toBeDefined();
});

test("an event's drawer shows its sources and its photos", async () => {
  render(<EntrySourcesShown entry={DINNER} />);
  await settle();
  const drawer = screen.getByRole("region", { name: "Sources" });
  expect(drawer.textContent).toContain("Time from photo");
  expect(drawer.querySelectorAll("img")).toHaveLength(1);
});
