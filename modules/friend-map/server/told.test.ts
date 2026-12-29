// How a call or hangout with no time is told when it is made the other (told.ts): given none or a midnight (as the
// form fills it), it stays one with none, told when it was, whether it stays on its day or is moved to another; a time
// of its own is the owner's stated one, told now. One with a time read from his recorded data made the other at that
// time keeps how it was known and where.

import { describe, expect, it } from "vitest";
import { wallClock } from "life-archive/sdk/server.ts";
import type { CatchUpInput } from "../contract.ts";
import { callOfHangout, hangoutOfCall } from "./told.ts";

const TOLD = wallClock("2026-03-02", "21:40");
const untimedCall = { at: wallClock("2026-03-02", "00:00"), time_basis: null, time_source: null, untimed: 1, day: "2026-03-02", created_at: TOLD };
const hangout = (day: string, time: string | null): CatchUpInput => ({ day, time, trip: null, hours: 0.07, note: "", others: 0, personIds: [1] });
const untimedHangout = { day: "2026-03-02", time: null, time_basis: null, time_source: null, created_at: TOLD };

describe("a call or hangout with no time made the other", () => {
  it("stays one with none, told when it was, at a midnight on its day or on another", () => {
    for (const day of ["2026-03-02", "2026-03-03"]) {
      expect(hangoutOfCall(untimedCall, hangout(day, "00:00")), day).toEqual([hangout(day, null), { basis: null, at: TOLD }]);
      expect(callOfHangout(untimedHangout, { day, time: "00:00" }), day).toEqual({ basis: null, at: TOLD, untimed: true });
    }
  });

  it("given a time of its own on another day, is the owner's stated one, told now", () => {
    const [kept, told] = hangoutOfCall(untimedCall, hangout("2026-03-03", "18:00"));
    expect([kept.time, told.basis, told.at > TOLD]).toEqual(["18:00", "user_stated", true]);
    const call = callOfHangout(untimedHangout, { day: "2026-03-03", time: "18:00" });
    expect([call.basis, call.untimed, call.at > TOLD]).toEqual(["user_stated", undefined, true]);
  });

  it("keeps a time read from his recorded data, and where, at that time; another time is his stated one", () => {
    const source = "location history: reached the park 18:40";
    const recordedCall = { at: wallClock("2026-03-02", "18:40"), time_basis: "data_recorded" as const, time_source: source, untimed: 0, day: null, created_at: TOLD };
    expect(hangoutOfCall(recordedCall, hangout("2026-03-02", "18:40"))[1]).toEqual({ basis: "data_recorded", source, at: TOLD });
    expect(hangoutOfCall(recordedCall, hangout("2026-03-02", "18:45"))[1]).toMatchObject({ basis: "user_stated" });
    const recordedHangout = { day: "2026-03-02", time: "18:40", time_basis: "data_recorded" as const, time_source: source, created_at: TOLD };
    expect(callOfHangout(recordedHangout, { day: "2026-03-02", time: "18:40" })).toEqual({ basis: "data_recorded", source, at: TOLD });
  });
});
