// Which plans were the same outing as a hangout he logged (outings.ts), on made-up plans and hangouts: the lanterns plan
// with no address, placed near where he was, folded into the hangout he logged at the same park that evening; a plan
// whose title names someone at the hangout; and what is never folded: a plan he missed, one his phone was elsewhere
// through, one at another time or with no one in common, one that is not most of the hangout's time or the hangout most
// of its (a day's work and the lunch in it, an afternoon and the dinner after), one he was at the place of only around
// the hangout, a trip's days, a hangout with no time, and a call.

import { describe, expect, it } from "vitest";
import { wallClock } from "life-archive/sdk/server.ts";
import { setClock } from "life-archive/sdk/testing.ts";
import { planOf, spanRow } from "../testing/standIns.ts";
import { nameSaid, outingsOf, sameOuting } from "./outings.ts";

setClock({ timeZone: "Australia/Melbourne", locale: "en-AU" });

const DAY = "2026-11-28";
const at = (time: string) => wallClock(DAY, time);

/** The made-up lanterns, with no address on his calendar: looked up near where he was, his phone there from 6:21 pm. */
const lanterns = planOf(1, DAY, "17:00", "21:00", "likely", {
  title: "Lampworks Winter Lanterns",
  place: { label: "Sampletown Lampworks", lat: -37.8, lng: 144.9, radiusM: 250, from: "looked-up", how: "looked up \"Lampworks\" on OpenStreetMap" },
  evidence: [{ source: "recorder", from: at("18:21"), to: at("21:30"), count: null, words: "phone: Sampletown Lampworks 6:21 pm–9:30 pm" }],
  word: { went: "yes", start: null, end: null, words: "We went to the made-up lanterns.", source: "journal", journalDay: DAY, keptBy: "reconcile", saidAt: at("23:00") },
});

/** The hangout he logged at the park that evening, with a made-up partner. */
const evening = spanRow("hangout", "friend-map", "58", at("18:21"), at("21:44"), [4]);
const NAMES: Record<number, string> = { 4: "Cleo", 5: "Ada Sample", 6: "Bruno Example" };
const named = (row: { people: readonly number[] }) => Object.fromEntries(row.people.flatMap((id) => (NAMES[id] ? [[id, NAMES[id]] as const] : [])));

describe("a plan the same outing as a hangout he logged", () => {
  it("folds the lanterns into the hangout at the same park: his phone was at the plan's place through the hangout", () => {
    const [part] = outingsOf([lanterns], [evening], named);
    expect(part).toEqual({
      planId: 1,
      event: { module: "friend-map", origin: "friend-map", nativeId: "58" },
      what: "the hangout with Cleo at 6:21 pm",
      why: "at Sampletown Lampworks through the hangout (6:21 pm–9:44 pm): phone: Sampletown Lampworks 6:21 pm–9:30 pm",
    });
  });

  it("folds a plan its photographs alone place there, a photo of it taken during the hangout", () => {
    const photographed = { ...lanterns, evidence: [{ source: "photos" as const, from: at("19:05"), to: at("19:05"), count: 1, words: "photos: 1 taken there 7:05 pm" }] };
    expect(sameOuting(photographed, at("18:21"), at("21:44"), [])).toMatch(/^at Sampletown Lampworks through the hangout/);
  });

  it("folds a plan whose title names someone at the hangout, most of each the other's time", () => {
    const picnic = planOf(2, DAY, "14:00", "17:00", "plan", { title: "Picnic with Ada" });
    const afternoon = spanRow("hangout", "friend-map", "59", at("15:20"), at("17:30"), [5, 6]);
    expect(outingsOf([picnic], [afternoon], named)).toEqual([{
      planId: 2, event: { module: "friend-map", origin: "friend-map", nativeId: "59" },
      what: "the hangout with Ada Sample, Bruno Example at 3:20 pm", why: "its title names Ada Sample, who was at the hangout (3:20 pm–5:30 pm)",
    }]);
    // A name in its location counts too, and one said in a possessive ("Bruno's").
    expect(sameOuting({ ...picnic, title: "Birthday drinks", location: "Bruno's place" }, at("15:20"), at("17:30"), ["Ada Sample", "Bruno Example"])).toBe("its location names Bruno Example, who was at the hangout (3:20 pm–5:30 pm)");
  });

  it("folds a plan known only by its start, a moment, into the hangout that moment falls within", () => {
    const dinner = { ...planOf(3, DAY, "19:00", "19:00", "plan", { title: "Dinner with Ada" }), timesFrom: { start: "plan" as const, end: "start" as const } };
    const withAda = spanRow("hangout", "friend-map", "62", at("18:45"), at("21:00"), [5]);
    expect(outingsOf([dinner], [withAda], named)).toEqual([{
      planId: 3, event: { module: "friend-map", origin: "friend-map", nativeId: "62" },
      what: "the hangout with Ada Sample at 6:45 pm", why: "its title names Ada Sample, who was at the hangout (6:45 pm–9:00 pm)",
    }]);
    // A moment outside the hangout, or at its very end, is another time.
    expect(sameOuting(dinner, at("19:30"), at("21:00"), ["Ada Sample"])).toBeNull();
    expect(sameOuting(dinner, at("17:00"), at("19:00"), ["Ada Sample"])).toBeNull();
    expect(sameOuting(dinner, at("19:00"), at("21:00"), ["Ada Sample"])).not.toBeNull();
  });

  it("folds a plan into the hangout it overlaps the most", () => {
    const picnic = planOf(2, DAY, "14:00", "17:00", "plan", { title: "Picnic with Ada and Bruno" });
    const brief = spanRow("hangout", "friend-map", "60", at("14:00"), at("15:40"), [5]);
    const long = spanRow("hangout", "friend-map", "61", at("14:30"), at("17:30"), [6]);
    expect(outingsOf([picnic], [brief, long], named).map((part) => part.event.nativeId)).toEqual(["61"]);
  });

  it("folds a moment within two hangouts into the shorter, whichever started first", () => {
    const dinner = { ...planOf(3, DAY, "19:00", "19:00", "plan", { title: "Dinner with Ada" }), timesFrom: { start: "plan" as const, end: "start" as const } };
    const outingAll = spanRow("hangout", "friend-map", "63", at("14:00"), at("22:00"), [5, 6]);
    const withAda = spanRow("hangout", "friend-map", "64", at("18:45"), at("21:00"), [5]);
    expect(outingsOf([dinner], [outingAll, withAda], named).map((part) => part.event.nativeId)).toEqual(["64"]);
    expect(outingsOf([dinner], [withAda, outingAll], named).map((part) => part.event.nativeId)).toEqual(["64"]);
  });
});

describe("what is never folded", () => {
  it("leaves a plan he said he missed, and one his phone was elsewhere through with no word of his", () => {
    const missed = { ...lanterns, word: { ...lanterns.word!, went: "no" as const } };
    const elsewhere = planOf(3, DAY, "17:00", "21:00", "elsewhere", { title: "Lanterns with Cleo" });
    expect(outingsOf([missed, elsewhere], [evening], named)).toEqual([]);
  });

  it("leaves a plan at another time, or with no place or person in common", () => {
    const morning = planOf(4, DAY, "08:00", "09:00", "plan", { title: "Coffee with Cleo" });
    const nobody = planOf(5, DAY, "18:00", "20:00", "plan", { title: "Dinner" });
    expect(outingsOf([morning, nobody], [evening], named)).toEqual([]);
    // Placed, but his phone at the place before the hangout began.
    const before = { ...lanterns, evidence: [{ ...lanterns.evidence[0]!, from: at("16:30"), to: at("17:40") }] };
    expect(sameOuting(before, at("18:21"), at("21:44"), [])).toBeNull();
  });

  it("leaves a day's work at his office out of a lunch 2 km away inside it, his phone at the office before and after", () => {
    const office = { label: "Made-up Office", lat: -37.8, lng: 144.9, radiusM: 150, from: "taught" as const, how: "taught" };
    const work = planOf(6, DAY, "09:00", "17:00", "likely", {
      title: "Work",
      place: office,
      evidence: [
        { source: "recorder", from: at("08:50"), to: at("10:00"), count: null, words: "phone: Made-up Office 8:50 am–10:00 am" },
        { source: "recorder", from: at("15:30"), to: at("17:00"), count: null, words: "phone: Made-up Office 3:30 pm–5:00 pm" },
      ],
    });
    const lunch = spanRow("hangout", "friend-map", "65", at("12:00"), at("13:30"), [4]);
    expect(outingsOf([work], [lunch], named)).toEqual([]);
    // Most of each the other's, but his phone was at the office only around the lunch, not through it.
    const coffee = { ...work, start: at("12:00"), end: at("13:30"), evidence: [
      { source: "recorder" as const, from: at("11:30"), to: at("12:05"), count: null, words: "phone: Made-up Office 11:30 am–12:05 pm" },
      { source: "recorder" as const, from: at("13:20"), to: at("14:00"), count: null, words: "phone: Made-up Office 1:20 pm–2:00 pm" },
    ] };
    expect(sameOuting(coffee, at("12:00"), at("13:30"), [])).toBeNull();
  });

  it("leaves a dinner with someone out of the afternoon with them that ran into it", () => {
    const dinner = planOf(7, DAY, "19:00", "21:00", "plan", { title: "Dinner with Cleo" });
    const afternoon = spanRow("hangout", "friend-map", "66", at("14:00"), at("19:15"), [4]);
    expect(outingsOf([dinner], [afternoon], named)).toEqual([]);
  });

  it("leaves a trip's days, a hangout with no time and a call", () => {
    const trip = spanRow("hangout", "friend-map", "62", at("06:00"), at("23:00"), [4]);
    const untimed = spanRow("hangout", "friend-map", "63", at("00:00"), null, [4]);
    const call = spanRow("call", "friend-map", "64", at("18:30"), at("19:00"), [4]);
    expect(outingsOf([lanterns], [trip, untimed, call], named)).toEqual([]);
  });

  it("counts a name by a whole word of three letters or more", () => {
    expect(nameSaid("Lunch with Al", ["Al Sample"])).toBeNull();
    expect(nameSaid("Coffee at the Cleopatra", ["Cleo"])).toBeNull();
    expect(nameSaid("Cleo's birthday", ["Cleo"])).toBe("Cleo");
    expect(nameSaid("Dinner w Ada", ["Bruno Example", "Ada Sample"])).toBe("Ada Sample");
  });
});
