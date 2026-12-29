// What the module reads of a workout logged in rituals, on made-up words only: the minutes they state (one duration,
// or an hour and minutes said together, never guessed between two), the share of it they put in zone 2 (a split into
// zones, or zone 2 named alone), the whole split they state, the sport's family by its category, and the made-up store's workouts as the Fitness
// page is given them.

import { beforeAll, describe, expect, it } from "vitest";
import { madeUpRitualsView } from "../fixtures/rituals.ts";
import type { RitualsView } from "../wire.ts";
import { familyOf, loggedWorkouts, statedMinutes, workoutDays, zone2Share, zoneSplit } from "./workouts.ts";

describe("what the archive reads of a workout logged in rituals", () => {
  it("is the minutes it states, one duration or an hour and minutes said together, never guessed between two", () => {
    expect(["44 minutes, zone 2", "Bike 40 min to the beach", "1h 30m easy", "1 hour and 15 minutes, zone 2", "2 hours", "45min"].map(statedMinutes)).toEqual([44, 40, 90, 75, 120, 45]);
    expect(["Bench press: 20 kg x 8; 40 kg x 10", "20 min warm-up, 40 min ride", "5 km easy", ""].map(statedMinutes)).toEqual([null, null, null, null]);
  });

  it("is all zone 2 when its words name zone 2 and no other zone, and says nothing of zones it does not split", () => {
    expect(["44 minutes, zone 2", "Z2 spin", "zone two the whole way", "Zone 2 mostly.", "zone 2, felt in the zone"].map(zone2Share)).toEqual([1, 1, 1, 1, 1]);
    expect(["zone 2-3", "zone 2, then zone 4 intervals", "zone 3", "an easy ride", "zones 2 and 3"].map(zone2Share)).toEqual([null, null, null, null, null]);
  });

  it("is the zone 2 share of a split into zones, however it is said", () => {
    expect(
      ["Zones: 10% zone 1, 80% zone 2, 10% zone 3.", "50% zone 2, 50% zone 3", "30% Z2 / 70% Z3", "zone 2: 60%, zone 3: 40%", "Z1 25%, Z2 75%", "80% in zone two and 20% in zone three", "50% zone 3, 50% zone 4"].map(
        zone2Share,
      ),
    ).toEqual([0.8, 0.5, 0.3, 0.6, 0.75, 0.8, 0]);
    // One share alone, the rest unsaid: that share.
    expect(zone2Share("about 90% zone 2")).toBe(0.9);
  });

  it("takes the split that adds up when the words hold an earlier estimate too, and never guesses between two", () => {
    // He first said about 90%, then gave the split: the split, which adds up to 100%.
    expect(zone2Share("20 minutes. Zones: 10% zone 1, 80% zone 2, 10% zone 3 (he first said about 90% zone 2, then gave this split).")).toBe(0.8);
    // A correction said as numbers alone names no zone, so it reads only the split.
    expect(zone2Share("15 minutes. Zones: 50% zone 2, 50% zone 3 (corrected from 40/60).")).toBe(0.5);
    // Two whole splits that disagree, a split past 100%, a zone named twice: nothing.
    expect(zone2Share("first 40% zone 2, 60% zone 3; then made it 50% zone 2, 50% zone 3")).toBeNull();
    expect(zone2Share("60% zone 2, 60% zone 3")).toBeNull();
    expect(zone2Share("40% zone 2, 40% zone 2")).toBeNull();
    // A share of a range of zones is no zone's, so none of it counts as zone 2 (understated, never guessed).
    expect(zone2Share("50% zone 2-3, 50% zone 4")).toBe(0);
    // Two partial splits, none whole: nothing.
    expect(zone2Share("about 90% zone 2 ... later 70% zone 2")).toBeNull();
  });

  it("reads a split both ways and takes the reading that adds up, so a zone said before the next share is not that share's", () => {
    expect(zone2Share("Z1 10% Z2 80% Z3 10%")).toBe(0.8);
    expect(zone2Share("Z1 25% Z2 75%")).toBe(0.75);
    expect(zone2Share("zone 1: 10%, zone 2: 80%, zone 3: 10% (first said about 90% zone 2)")).toBe(0.8);
    expect(zone2Share("zone 2 (80%), zone 3 (20%)")).toBe(0.8);
    expect(zoneSplit("zone 2 (80%), zone 3 (20%)")).toEqual([{ zone: 2, percent: 80 }, { zone: 3, percent: 20 }]);
  });

  it("never takes a share of a heart rate, a threshold or a pace for the zone's share", () => {
    expect(["Zone 2 at 70% of max HR", "Zone 2 (65% HRmax)", "zone 2 at 90% FTP", "z2 at 80% pace"].map(zone2Share)).toEqual([1, 1, 1, 1]);
    expect(zoneSplit("Zone 2 at 70% of max HR")).toEqual([{ zone: 2, percent: 100 }]);
    expect(zone2Share("80% of it in zone 2, 20% of it in zone 3")).toBe(0.8);
  });

  it("gives two rides logged with zone splits their minutes and zone 2 shares, the title's minutes when the details say two", () => {
    // A day as rituals' view shows it, the two rides logged as an agent wrote them (made-up words of the same shape).
    const row = {
      date: "2026-11-11",
      workouts: {
        items: [
          { type: "bike", details: "20 minutes; started 15:30. Zones: 10% zone 1, 80% zone 2, 10% zone 3 (first said about 90% zone 2, then gave this split)." },
          { type: "bike", details: "15 minutes; ended about 18:24 (2 minutes before the message), start inferred 18:09. Zones: 50% zone 2, 50% zone 3 (corrected from 40/60)." },
        ],
        labels: ["Bike 20 min", "Bike 15 min"],
      },
    };
    const logs = loggedWorkouts({ daily: { rows: [row] } } as unknown as RitualsView).map((w) => [w.log.minutes, w.log.zone2Share, w.log.zoneSplit]);
    expect(logs).toEqual([
      [20, 0.8, [{ zone: 1, percent: 10 }, { zone: 2, percent: 80 }, { zone: 3, percent: 10 }]],
      [15, 0.5, [{ zone: 2, percent: 50 }, { zone: 3, percent: 50 }]],
    ]);
  });

  it("is the whole split it states, by the rules its zone 2 share is read by, in zone order", () => {
    expect(zoneSplit("Zones: 10% zone 1, 80% zone 2, 10% zone 3.")).toEqual([{ zone: 1, percent: 10 }, { zone: 2, percent: 80 }, { zone: 3, percent: 10 }]);
    expect(zoneSplit("zone 3: 40%, zone 2: 60%")).toEqual([{ zone: 2, percent: 60 }, { zone: 3, percent: 40 }]);
    expect(zoneSplit("50% zone 3, 50% zone 4")).toEqual([{ zone: 3, percent: 50 }, { zone: 4, percent: 50 }]);
    // Half a percent spare, for rounding: thirds said as 33.3% each.
    expect(zoneSplit("33.3% zone 1, 33.3% zone 2, 33.3% zone 3")).toHaveLength(3);
    // "zone 2" alone is all of it, as rituals asks a whole workout in zone 2 written.
    expect(zoneSplit("44 minutes, zone 2")).toEqual([{ zone: 2, percent: 100 }]);
    // The split that adds up, over an earlier estimate; a correction said as numbers alone.
    expect(zoneSplit("Zones: 10% zone 1, 80% zone 2, 10% zone 3 (first said about 90% zone 2).")).toEqual([{ zone: 1, percent: 10 }, { zone: 2, percent: 80 }, { zone: 3, percent: 10 }]);
    expect(zoneSplit("Zones: 50% zone 2, 50% zone 3 (corrected from 40/60).")).toEqual([{ zone: 2, percent: 50 }, { zone: 3, percent: 50 }]);
  });

  it("states no split when none is said whole: no split, under 100%, vague, over 100%, or two that disagree", () => {
    const none = [
      "an easy ride",
      "Bench press: 20 kg x 8",
      "about 90% zone 2",
      "30% zone 2, 50% zone 3",
      "zone 2-3",
      "zones 2 and 3",
      "zone 3",
      "zone 2, then zone 4 intervals",
      "50% zone 2-3, 50% zone 4",
      "60% zone 2, 60% zone 3",
      "40% zone 2, 40% zone 2",
      "first 40% zone 2, 60% zone 3; then made it 50% zone 2, 50% zone 3",
    ];
    expect(none.map(zoneSplit)).toEqual(none.map(() => null));
  });

  it("keeps zone 2's share and the whole split one reading: a whole split's zone 2 is its share", () => {
    const said = ["Zones: 10% zone 1, 80% zone 2, 10% zone 3", "50% zone 3, 50% zone 4", "44 minutes, zone 2", "zone 2: 60%, zone 3: 40%", "Z1 25%, Z2 75%"];
    for (const details of said) expect((zoneSplit(details)!.find((z) => z.zone === 2)?.percent ?? 0) / 100).toBe(zone2Share(details));
  });

  it("is its sport's family by its category, gym none of the families", () => {
    expect(["bike", "cycling", "run", "trail run", "walk", "hike", "swim", "gym push", "yoga"].map(familyOf)).toEqual(["ride", "ride", "run", "run", "walk", "walk", "swim", "other", "other"]);
  });
});

describe("the made-up store's workouts, as the Fitness page is given them", () => {
  /** A Wednesday afternoon in Melbourne. */
  const NOW = Date.parse("2026-11-04T03:00:00Z");
  let view: RitualsView;

  beforeAll(async () => {
    view = await madeUpRitualsView(NOW);
  }, 60_000);

  it("are each day's, oldest first, in rituals' order, with rituals' title (else the category) and his words", () => {
    const days = workoutDays(view);
    expect(days.map((day) => day.day)).toEqual([...days.map((day) => day.day)].sort());
    expect(days.some((day) => day.workouts.length === 2)).toBe(true);
    expect(days.some((day) => day.workouts.some((w) => w.title !== w.type))).toBe(true);
    const logged = loggedWorkouts(view);
    expect(logged.map((w) => w.id)).toEqual(days.flatMap((day) => day.workouts.map((_, i) => `rituals-${day.day}-${i + 1}`)));
    // Two days before: the ride of 48 minutes, zone 2, which the Fitness page lays on the made-up Polar ride.
    expect(logged.find((w) => w.day === "2026-11-02")).toMatchObject({ family: "ride", log: { type: "bike", title: "Bike 48 min", minutes: 48, zone2Share: 1 } });
    // The day before: a gym session, no family, no minutes, his words whole.
    const gym = logged.find((w) => w.day === "2026-11-03")!;
    expect(gym).toMatchObject({ family: "other", log: { type: "gym push", minutes: null, zone2Share: null } });
    expect(gym.log.title.toLowerCase()).toBe("gym push");
    expect(gym.log.details).toContain("Bench press: 20 kg x 8");
  });
});
