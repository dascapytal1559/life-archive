// The plans module's rule (modules/plans/server/corroborate.ts) over the location history's own service
// (modules/location-history/server/near.ts), each module on its own made-up data: the made-up plans over the made-up
// town's days (modules/plans/fixtures/plans.ts), and the made-up exports and recorder batches the plans were laid over
// (modules/location-history/fixtures/). It is the shipped set's, since it holds the two modules side by side.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays, calendarDayOf, calendarDayStart, Effect, wallClock } from "../../../sdk/server.ts";
import { setClock, testingLifeArchive, type TestingLifeArchive } from "../../../sdk/testing.ts";
import { writeMadeUpTimeline } from "../../../modules/location-history/fixtures/write.ts";
import locationModule from "../../../modules/location-history/module.ts";
import { locationNearLayer } from "../../../modules/location-history/server/near.ts";
import { firstMadeUpDay, writeMadeUpPlans } from "../../../modules/plans/fixtures/plans.ts";
import plansModule from "../../../modules/plans/module.ts";
import { checkedBetween } from "../../../modules/plans/server/checks.ts";

let roots: string[] = [];
let location: TestingLifeArchive;
let plans: TestingLifeArchive;
let now: number;
let first: string;

beforeAll(async () => {
  setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });
  roots = [await mkdtemp(join(tmpdir(), "plans-location-")), await mkdtemp(join(tmpdir(), "plans-plans-"))];
  location = await testingLifeArchive(roots[0], locationModule);
  plans = await testingLifeArchive(roots[1], plansModule);
  // Fixed in the small hours before 06:00 (when dayKey and calendarDayOf differ), so the fixtures and check must agree there too.
  now = wallClock("2026-12-05", "00:38");
  first = firstMadeUpDay(calendarDayOf(now));
  await writeMadeUpTimeline(roots[0], location.module.db!, now);
  writeMadeUpPlans(plans.module.db!, roots[1], now);
});

afterAll(async () => {
  location?.close();
  plans?.close();
  for (const root of roots) await rm(root, { recursive: true, force: true });
});

it("proposes the plans the made-up location history agrees with, and says the one it has him elsewhere for", async () => {
  const checked = await Effect.runPromise(
    checkedBetween(plans.module.db!, calendarDayStart(addDays(first, 8)), calendarDayStart(addDays(first, 10)), now).pipe(Effect.provide(locationNearLayer(location.module.db!))),
  );
  const by = Object.fromEntries(checked.map((one) => [one.plan.title, one]));
  // The recorder at the park 18:22 to 19:28, a taught place.
  expect(by["Picnic with Ada Sample"]).toMatchObject({ verdict: "likely", place: { label: "Sampletown Park", from: "taught-location" } });
  expect(by["Picnic with Ada Sample"].evidence.map((one) => one.source)).toContain("recorder");
  // It ran when his location had him there, not when the calendar planned it (6:15–7:30 pm): from the earliest either
  // source had him at the park (Google's visit, 6:19 pm) to the latest (Google's, 7:30 pm; the recorder's 7:28 pm).
  expect(by["Picnic with Ada Sample"].ran).toEqual({ start: wallClock(addDays(first, 8), "18:19"), end: wallClock(addDays(first, 8), "19:30"), startFrom: "location", endFrom: "location" });
  // At the market 09:22 to 10:38, a place Google named a visit.
  expect(by["Groceries"]).toMatchObject({ verdict: "likely", place: { label: "Market hall", from: "google-place" } });
  // Planned 9:15–10:45 am: the recorder has him there from 9:15 am, Google's visit until 10:40 am.
  expect(by["Groceries"].ran).toMatchObject({ start: wallClock(addDays(first, 9), "09:15"), end: wallClock(addDays(first, 9), "10:40"), startFrom: "location", endFrom: "location" });
  // At home through the dentist's hour, never near it.
  expect(by["Dentist"]).toMatchObject({ verdict: "elsewhere" });
  // The call names no place to check, but he said he had it (the made-up word): his word wins.
  expect(by["Call with Bruno Example"]).toMatchObject({ verdict: "went", word: { went: "yes" } });
});
