// T3's spread of shared kinds of work (work.ts), as its usageMerge.ts spreads them: over the groups neither shared nor
// Other, by their own usage that day, else over the range, else left as Other; tokens and cost each by their own. And a
// group opened into its members as its usageMemberBands opens it, the same way.

import { describe, expect, it } from "vitest";
import type { UsageAmount } from "../wire.ts";
import { memberBands, spreadSharedWork } from "./work.ts";

const days = (spec: Record<string, Record<string, [number, number]>>) =>
  new Map(Object.entries(spec).map(([day, groups]) => [day, new Map<string, UsageAmount>(Object.entries(groups).map(([g, [tokens, costUsd]]) => [g, { tokens, costUsd }]))]));
const plain = (spread: Map<string, Map<string, UsageAmount>>) =>
  Object.fromEntries([...spread].map(([day, groups]) => [day, Object.fromEntries([...groups].map(([g, a]) => [g, [a.tokens, a.costUsd]]))]));

describe("spreading shared kinds of work", () => {
  it("gives a shared group's usage to the others by their own that day, tokens and cost each by its own measure", () => {
    const spread = spreadSharedWork(days({ d1: { Tooling: [30, 1], Writing: [10, 3], Upkeep: [20, 2], "": [5, 0] } }), new Set(["Upkeep"]));
    expect(plain(spread)).toEqual({ d1: { Tooling: [45, 1.5], Writing: [15, 4.5], "": [5, 0] } });
  });

  it("spreads Other too when it is shared, and on a day the others have none, by their usage over the range", () => {
    const spread = spreadSharedWork(days({ d1: { Tooling: [30, 3], Writing: [10, 1] }, d2: { "": [8, 4] } }), new Set([""]));
    expect(plain(spread)).toEqual({ d1: { Tooling: [30, 3], Writing: [10, 1] }, d2: { Tooling: [6, 3], Writing: [2, 1] } });
  });

  it("leaves shared usage as Other when no group has any in the range, and changes nothing with none shared", () => {
    expect(plain(spreadSharedWork(days({ d1: { Upkeep: [4, 1], "": [1, 0] } }), new Set(["Upkeep"])))).toEqual({ d1: { "": [5, 1] } });
    const none = days({ d1: { Tooling: [1, 1] } });
    expect(plain(spreadSharedWork(none, new Set()))).toEqual(plain(none));
  });
});

describe("opening a kind of work into its members", () => {
  const group = (spec: Record<string, [number, number]>) => new Map(Object.entries(spec).map(([day, [tokens, costUsd]]) => [day, { tokens, costUsd }]));

  it("gives the group's day, shared usage in it, to its members by their own that day, tokens and cost each by its own", () => {
    const rows = memberBands(group({ d1: [60, 6] }), days({ d1: { lantern: [20, 1], harbor: [10, 2] } }));
    expect(plain(rows)).toEqual({ d1: { lantern: [40, 2], harbor: [20, 4] } });
  });

  it("on a day the members have none (shared usage, or calls in no member), by theirs over the range; with none at all, opens nothing", () => {
    const rows = memberBands(group({ d1: [30, 3], d2: [8, 4] }), days({ d1: { lantern: [3, 1], harbor: [1, 3] } }));
    expect(plain(rows)).toEqual({ d1: { lantern: [22.5, 0.75], harbor: [7.5, 2.25] }, d2: { lantern: [6, 1], harbor: [2, 3] } });
    expect(plain(memberBands(group({ d1: [5, 1] }), new Map()))).toEqual({ d1: {} });
  });
});
