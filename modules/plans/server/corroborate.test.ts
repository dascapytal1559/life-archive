// The rule that says whether a plan happened (corroborate.ts) and how a plan's place is found by its words (places.ts),
// on made-up plans and made-up answers of the other sources: never the archive.

import { describe, expect, it } from "vitest";
import { setClock } from "life-archive/sdk/testing.ts";
import type { NearAnswer } from "../services.ts";
import { check, LEAST_NEAR_MS, MIN_NEAR_MS, SLACK_MS } from "./corroborate.ts";
import { firstPart, names, taughtIn, taughtPlaceOf, type FoundPlace, type TaughtPlace } from "./places.ts";
import type { Plan } from "./plans.ts";
import { locationSpan } from "./times.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

const at = (time: string) => Date.parse(`2026-12-03T${time}:00+11:00`);
const NOW = at("23:00");
const PARK: FoundPlace = { label: "Sampletown Park", lat: 50.5321, lng: 10.4712, radiusM: 300, from: "taught-location", how: "taught as \"Sampletown Park\" by made up, named in its location" };

const plan = (more: Partial<Plan> = {}): Plan => ({
  id: 1, account: "riley.self@example.com", calendar: "riley.self@example.com", calendarName: "Riley Self", googleId: "e1", status: "confirmed",
  title: "Picnic", location: "Sampletown Park", start: at("15:30"), end: at("17:30"), allDay: null, answer: "own", others: 0, recurring: false, fromGmail: false, free: false,
  ...more,
});

/** What the location history says: its stretches near the place, what it covers (9 am to 10 pm, unless said), and how close it came. */
const near = (stretches: NearAnswer["stretches"], covered: NearAnswer["covered"] = [{ first: at("09:00"), last: at("22:00") }], closestM: number | null = 20): NearAnswer => ({ covered, stretches, closestM });
const stretch = (first: string, last: string, source: "recorder" | "google" = "recorder") => ({ source, first: at(first), last: at(last), before: null, after: null });

describe("a plan checked against where he was", () => {
  it("is likely when his phone was at its place for long enough, the evidence named in one line", () => {
    const checked = check(plan(), PARK, { near: near([stretch("15:40", "17:25")]), photos: null }, NOW);
    expect(checked.verdict).toBe("likely");
    expect(checked.evidence).toEqual([{ source: "recorder", from: at("15:40"), to: at("17:25"), count: null, words: "phone: Sampletown Park 3:40 pm–5:25 pm" }]);
    expect(checked.line).toBe("calendar: Picnic in Sampletown Park 3:30 pm–5:30 pm; phone: Sampletown Park 3:40 pm–5:25 pm");
  });

  it("keeps each stretch near the place as its own evidence, and times his first arrival and last leaving in the window whatever he stepped away for between", () => {
    const afternoon = plan({ start: at("14:00"), end: at("18:00") });
    const checked = check(afternoon, PARK, { near: near([stretch("14:05", "14:50"), stretch("15:05", "17:55")]), photos: null }, NOW);
    // Each stretch its own: the quarter hour he stepped away is not counted as being there.
    expect(checked.evidence).toEqual([
      { source: "recorder", from: at("14:05"), to: at("14:50"), count: null, words: "phone: Sampletown Park 2:05 pm–2:50 pm" },
      { source: "recorder", from: at("15:05"), to: at("17:55"), count: null, words: "phone: Sampletown Park 3:05 pm–5:55 pm" },
    ]);
    expect(locationSpan(checked.evidence)).toEqual({ from: at("14:05"), to: at("17:55") });
  });

  it("counts time near the place only within the plan's window, half an hour either side", () => {
    // Near from noon to 3:10 pm: within the window (3:00 pm on) only ten minutes of it.
    const early = check(plan(), PARK, { near: near([stretch("12:00", "15:10")]), photos: null }, NOW);
    expect(early.verdict).toBe("plan");
    expect(early.why).toMatch(/less than 20 minutes/);
    // Near from 2:50 pm to 3:20 pm: twenty minutes of it within the window, enough.
    expect(check(plan(), PARK, { near: near([stretch("14:50", "15:20")]), photos: null }, NOW).evidence[0]).toMatchObject({ from: at("15:00"), to: at("15:20") });
    expect(SLACK_MS).toBe(30 * 60_000);
    expect(MIN_NEAR_MS).toBe(20 * 60_000);
  });

  it("asks half a short plan's length, not twenty minutes", () => {
    const short = plan({ start: at("15:30"), end: at("15:50") });
    expect(check(short, PARK, { near: near([stretch("15:35", "15:46")]), photos: null }, NOW).verdict).toBe("likely");
  });

  it("asks five minutes near however short the plan, so one moment passing by is not taken for a plan of no length", () => {
    const pickup = plan({ title: "Parcel pickup", start: at("15:00"), end: at("15:00") });
    expect(check(pickup, PARK, { near: near([stretch("15:20", "15:20")]), photos: null }, NOW)).toMatchObject({ verdict: "plan", why: "near Sampletown Park for less than 5 minutes" });
    expect(check(pickup, PARK, { near: near([stretch("14:58", "15:06")]), photos: null }, NOW).verdict).toBe("likely");
    expect(LEAST_NEAR_MS).toBe(5 * 60_000);
  });

  it("is likely when one of his photographs was taken there in the window, whatever the phone says", () => {
    const photos = [
      { taken: at("15:40"), lat: 50.5322, lng: 10.4713, place: null },
      { taken: at("16:10"), lat: 50.5321, lng: 10.4711, place: null },
      { taken: at("16:20"), lat: 50.6, lng: 10.6, place: null },
    ];
    const checked = check(plan(), PARK, { near: null, photos }, NOW);
    expect(checked.verdict).toBe("likely");
    expect(checked.evidence).toEqual([{ source: "photos", from: at("15:40"), to: at("16:10"), count: 2, words: "photos: 2 taken there 3:40 pm–4:10 pm" }]);
  });

  it("names both sources when both agree", () => {
    const checked = check(plan(), PARK, { near: near([stretch("15:35", "17:00"), stretch("15:20", "17:40", "google")]), photos: [{ taken: at("16:00"), lat: PARK.lat, lng: PARK.lng, place: null }] }, NOW);
    expect(checked.evidence.map((one) => one.source)).toEqual(["recorder", "google", "photos"]);
    expect(checked.evidence[1].words).toBe("Google Timeline: Sampletown Park 3:20 pm–5:40 pm");
  });

  it("is elsewhere when his location history has him all through its window, and never near its place", () => {
    const checked = check(plan(), PARK, { near: near([], undefined, 2400), photos: [] }, NOW);
    expect(checked.verdict).toBe("elsewhere");
    expect(checked.why).toBe("his location history has him elsewhere, 2.4 km from Sampletown Park at the closest");
    // Near the park only in the morning, long before the window: still elsewhere through it.
    expect(check(plan(), PARK, { near: near([stretch("09:00", "10:00")], undefined, 2400), photos: [] }, NOW).verdict).toBe("elsewhere");
  });

  it("stays a plan when the location history has him somewhere for only part of it", () => {
    // A visit at home from 10 am that ended at 3:10 pm, and nothing after: no record over most of the picnic.
    const checked = check(plan(), PARK, { near: near([], [{ first: at("10:00"), last: at("15:10") }], 2100), photos: [] }, NOW);
    expect(checked).toMatchObject({ verdict: "plan", why: "his location history covers only part of it, and no photograph of his was taken there" });
    // Recorded before it and after it, nothing for sixteen minutes of it between (agreed 9 December 2026): not known.
    const hole = (until: string) => check(plan(), PARK, { near: near([], [{ first: at("10:00"), last: at("16:00") }, { first: at(until), last: at("22:00") }], 2100), photos: [] }, NOW).verdict;
    expect([hole("16:15"), hole("16:16")]).toEqual(["elsewhere", "plan"]);
  });

  it("stays a plan when nothing was recorded over it, or the location history is off", () => {
    expect(check(plan(), PARK, { near: near([], [], null), photos: [] }, NOW)).toMatchObject({ verdict: "plan", why: "no location record over it, and no photograph of his was taken there" });
    expect(check(plan(), PARK, { near: null, photos: null }, NOW)).toMatchObject({ verdict: "plan", why: "the location history is off, and no photograph of his was taken there" });
  });

  it("is not checked before it ends, when he declined, or with no place found", () => {
    const agreeing = { near: near([stretch("15:40", "17:25")]), photos: null };
    expect(check(plan(), PARK, agreeing, at("17:00")).why).toBe("it has not ended yet");
    expect(check(plan({ answer: "declined" }), PARK, agreeing, NOW).why).toBe("he declined it");
    expect(check(plan(), null, agreeing, NOW)).toMatchObject({ verdict: "plan", why: 'no place is known by its location\'s words ("Sampletown Park"): teach one of them with its coordinates', line: "calendar: Picnic at Sampletown Park 3:30 pm–5:30 pm" });
    expect(check(plan({ location: "" }), null, agreeing, NOW).why).toBe("it names no place");
  });
});

// The captain's approved plan (21 December 2026): a trip is backed by one photograph, or 20 minutes of his phone, inside
// the place it names on any of its days.
describe("a plan that lasts days", () => {
  const COAST: FoundPlace = { label: "Samplecoast", lat: 50.9, lng: 10.9, radiusM: 5000, box: { south: 50.8, north: 51, west: 10.8, east: 11 }, from: "looked-up", how: "made up" };
  const on = (day: string, time: string) => Date.parse(`${day}T${time}:00+11:00`);
  const trip = plan({ title: "Samplecoast with Ada", location: "", start: on("2026-11-27", "00:00"), end: on("2026-11-30", "00:00"), allDay: { startDay: "2026-11-27", endDay: "2026-11-30" } });
  const there = (from: number, minutes: number) => near([{ source: "recorder", first: from, last: from + minutes * 60_000, before: null, after: null }]);
  const photo = (taken: number, lat: number) => [{ taken, lat, lng: 10.85, place: null }];

  it.each([
    { name: "one photograph taken in it on its second day", sources: { near: null, photos: photo(on("2026-11-28", "11:00"), 50.81) }, verdict: "likely", why: null },
    { name: "20 minutes of his phone in it on its last night", sources: { near: there(on("2026-11-30", "01:00"), 20), photos: null }, verdict: "likely", why: null },
    { name: "19 minutes of his phone in it, and a photograph just outside it", sources: { near: there(on("2026-11-28", "11:00"), 19), photos: photo(on("2026-11-28", "11:00"), 50.79) }, verdict: "plan", why: "no photograph of his and no 20 minutes of his phone in Samplecoast on its days" },
    { name: "a photograph in it the day after", sources: { near: null, photos: photo(on("2026-11-30", "11:00"), 50.9) }, verdict: "plan", why: "no photograph of his and no 20 minutes of his phone in Samplecoast on its days" },
    // Elsewhere all through, the phone never says he missed a plan of days: he may have gone for an hour of them.
    { name: "his phone elsewhere all its days", sources: { near: near([], [{ first: on("2026-11-26", "00:00"), last: NOW }], 90_000), photos: [] }, verdict: "plan", why: "no photograph of his and no 20 minutes of his phone in Samplecoast on its days" },
  ])("is $verdict with $name", ({ sources, verdict, why }) => {
    expect(check(trip, COAST, sources, NOW)).toMatchObject({ verdict, why });
  });
});

describe("a plan's place, found by its words", () => {
  const taught = (label: string): TaughtPlace => ({ label, lat: 1, lng: 2, radiusM: 1000, taughtAt: 0, taughtBy: "made up" });
  const places = [taught("Sampletown"), taught("Sample Street Dental"), taught("Park")];

  it("is a taught place its location names as whole words, in any case, the longest when several do", () => {
    expect(taughtIn(places, "Sample Street Dental, 12 Sample Street, Sampletown")?.label).toBe("Sample Street Dental");
    expect(taughtIn(places, "somewhere in SAMPLETOWN")?.label).toBe("Sampletown");
    // A name inside another word is not named: "Park" is not in "Parkville".
    expect(taughtIn(places, "Parkville")).toBeNull();
    expect(names("Café Park, Sampletown", "Park")).toBe(true);
  });

  it("is found by its title when its location names none of them", () => {
    expect(taughtPlaceOf(places, { title: "Coffee in Sampletown", location: "" })).toMatchObject({ label: "Sampletown", from: "taught-title" });
    expect(taughtPlaceOf(places, { title: "Coffee", location: "Online" })).toBeNull();
  });

  it("asks the location history by its location's first part", () => {
    expect(firstPart("Market hall, Sample Street, Sampletown")).toBe("Market hall");
  });
});
