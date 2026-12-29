// How long a logged call lasted, given its length or its end (callLogging.ts's callMinutes), as `call add` and the
// agents' friend_map_call_add read it.

import { describe, expect, it } from "vitest";
import { callMinutes, callPlatform } from "./callLogging.ts";

describe("callMinutes", () => {
  it("reads a length or an end, the end on the next day when it is not after the start", () => {
    expect(callMinutes("2026-11-11", "21:52", { end: "01:08" })).toBe(196);
    expect(callMinutes("2026-11-11", "21:52", { end: "2026-11-12 01:08" })).toBe(196);
    expect(callMinutes("2026-11-11", "21:52", { end: "23:00" })).toBe(68);
    expect(callMinutes("2026-11-11", "21:52", { minutes: "3:16" })).toBe(196);
    expect(callMinutes("2026-11-11", "21:52", { minutes: 45 })).toBe(45);
    expect(() => callMinutes("2026-11-11", "21:52", { end: "2026-11-11 20:00" })).toThrow(/ends after it starts/);
    expect(() => callMinutes("2026-11-11", "21:52", { end: "25:00" })).toThrow(/a call's end is a time/);
    expect(() => callMinutes("2026-11-11", "21:52", { minutes: 0 })).toThrow(/whole minutes/);
    expect(() => callMinutes("2026-11-11", "21:52", {})).toThrow(/one of the two/);
  });
});

describe("callPlatform", () => {
  it("reads a platform by its key or its name, and nothing else", () => {
    expect(callPlatform("discord")).toBe("discord");
    expect(callPlatform(" Discord ")).toBe("discord");
    expect(callPlatform("FaceTime")).toBe("facetime");
    expect(callPlatform("other")).toBe("other");
    expect(callPlatform("another app")).toBeNull();
    expect(callPlatform("myspace")).toBeNull();
  });
});
