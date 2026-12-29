// @vitest-environment jsdom
// How the calendar's events are laid out, as this device kept it: the least room between two events, a whole number
// on its scale, 4 px unless kept.

import "../ui/testing/setup.ts";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { EVENT_GAP, EVENT_GAP_KEY, readEventGap, useEventLook } from "./eventLook.ts";

afterEach(() => localStorage.clear());

describe("the events' look, as kept", () => {
  it("is 4 px between events unless a number on the scale was kept, held to its ends and its steps", () => {
    expect(EVENT_GAP).toMatchObject({ min: 0, max: 16, start: 4 });
    expect(readEventGap(null)).toBe(4);
    expect(readEventGap("")).toBe(4);
    expect(readEventGap("wide")).toBe(4);
    expect(readEventGap("0")).toBe(0);
    expect(readEventGap("12")).toBe(12);
    expect(readEventGap("7.6")).toBe(8);
    expect(readEventGap("40")).toBe(16);
    expect(readEventGap("-3")).toBe(0);
  });

  it("reads the spacing this device kept, and keeps each change", () => {
    localStorage.setItem(EVENT_GAP_KEY, "7");
    const { result } = renderHook(() => useEventLook());
    expect(result.current.gap).toBe(7);
    act(() => result.current.setGap(9));
    expect([result.current.gap, localStorage.getItem(EVENT_GAP_KEY)]).toEqual([9, "9"]);
  });
});
