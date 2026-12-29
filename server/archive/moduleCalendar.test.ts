// A module's calendar (index.ts's moduleCalendar): its forget takes the rows out of the calendar first and blanks their
// record of the tables' edits last, within one write of the calendar, so neither is left done without the other.
// Its peopleNamed asks the module that owns the people for their names. Its places (setWhere) are its provider's,
// read only while it is on, and go with a row forgotten for good and with the provider's purge.

import { describe, expect, it, vi } from "vitest";
import { openCalendar } from "../calendar/db.ts";
import { keyOf, type CalendarRow } from "../calendar/rows.ts";
import { EventSink } from "../calendar/sink.ts";
import { WhereCopy } from "../calendar/where.ts";
import { moduleCalendar } from "./index.ts";

const row = (nativeId: string): CalendarRow => ({
  module: "pond", origin: "made-up", nativeId, shape: "moment", kind: "thing", subkind: null, at: Date.UTC(2026, 9, 15, 9), atEnd: null, day: "2026-10-15", self: true,
  direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
});
const key = { origin: "made-up", nativeId: "p1" };

describe("a module's calendar forget", () => {
  it("forgets the rows, then blanks their record: a delete that fails leaves the record untouched, a record that cannot be blanked keeps the rows", () => {
    const calendar = openCalendar(":memory:");
    const sink = new EventSink(calendar);
    sink.push("pond", [row("p1")]);

    const erase = vi.fn((_module: string, _keys: readonly unknown[]) => 0);
    const failing = Object.assign(Object.create(EventSink.prototype) as EventSink, { forget: () => { throw new Error("disk full"); } });
    expect(() => moduleCalendar(failing, calendar, "pond", { erase }).forget([key])).toThrow("disk full");
    expect(erase).not.toHaveBeenCalled();

    const held = moduleCalendar(sink, calendar, "pond", { erase: () => { throw new Error("core.sqlite held"); } });
    expect(() => held.forget([key])).toThrow("core.sqlite held");
    expect(sink.modules()).toEqual(["pond"]);

    moduleCalendar(sink, calendar, "pond", { erase }).forget([key]);
    expect(sink.modules()).toEqual([]);
    expect(erase).toHaveBeenCalledWith("pond", [key]);
    calendar.close();
  });
});

describe("a module's calendar's names of people", () => {
  it("names another module's people by that module's ids, asking it nothing for none", () => {
    const calendar = openCalendar(":memory:");
    const named = vi.fn((_module: string, ids: readonly number[]) => Object.fromEntries(ids.map((id) => [id, `Made-up ${id}`])));
    const pond = moduleCalendar(new EventSink(calendar), calendar, "pond", { erase: () => 0 }, named);
    expect(pond.peopleNamed("meadow", [4, 5])).toEqual({ 4: "Made-up 4", 5: "Made-up 5" });
    expect(named).toHaveBeenCalledWith("meadow", [4, 5]);
    expect(pond.peopleNamed("meadow", [])).toEqual({});
    expect(named).toHaveBeenCalledTimes(1);
    calendar.close();
  });
});

describe("a module's calendar's places (Where)", () => {
  const meadow = { module: "meadow", origin: "made-up", nativeId: "m1" };
  const where = (name: string) => ({ name, area: "Sampletown", pin: [50.5, 10.5] as const, maps: `https://www.google.com/maps/search/?api=1&query=${name}` });

  it("keeps a place by the entry's key as its provider's, read only while that provider is on, and gone with the entry forgotten for good or the provider's purge", () => {
    const calendar = openCalendar(":memory:");
    const sink = new EventSink(calendar);
    sink.push("pond", [row("p1")]);
    const copy = new WhereCopy(calendar);
    const places = moduleCalendar(sink, calendar, "gazetteer", { erase: () => 0 });
    places.setWhere([{ key: { module: "pond", ...key }, where: where("Sample Street") }, { key: meadow, where: where("Example Park") }]);
    expect(copy.at([{ module: "pond", ...key }], new Set(["gazetteer"])).get(keyOf({ module: "pond", ...key }))?.name).toBe("Sample Street");
    // Switched off, its places are read by nothing.
    expect(copy.at([{ module: "pond", ...key }], new Set()).size).toBe(0);
    // Another module's clear takes off only its own.
    moduleCalendar(sink, calendar, "rival", { erase: () => 0 }).setWhere([{ key: meadow, where: null }]);
    expect(copy.count("gazetteer")).toBe(2);

    // The pond's row forgotten for good takes its place with it; the meadow's stays.
    moduleCalendar(sink, calendar, "pond", { erase: () => 0 }).forget([key]);
    expect(copy.count()).toBe(1);
    // The whole copy made again holds what it was given.
    places.replaceWhere([{ key: meadow, where: where("Market hall") }]);
    expect(copy.at([meadow], new Set(["gazetteer"])).get(keyOf(meadow))?.name).toBe("Market hall");
    calendar.close();
  });
});
