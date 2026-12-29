// The day the demo's calendar opens on (openingDay.ts): the captain's report of 28 December 2026, that a demo built on a
// Monday opened on a nearly empty week. Whatever weekday it is built on, it opens on a week that had wholly ended.

import { expect, it } from "vitest";
import { wallClock } from "../../src/time.ts";
import { openingDay } from "./openingDay.ts";

it("is the Sunday of the last week that had ended, whatever weekday the demo is built on", () => {
  // Monday 28 December 2026, in the small hours the nightly build runs in, to the Sunday after it.
  for (const day of ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]) {
    expect(openingDay(wallClock(day, "03:00")), day).toBe("2026-12-27");
    expect(openingDay(wallClock(day, "23:30")), day).toBe("2026-12-27");
  }
  expect(openingDay(wallClock("2027-01-04", "03:00"))).toBe("2027-01-03");
});
