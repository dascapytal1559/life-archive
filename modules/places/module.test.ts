// The places' own test: the module loads as the server loads it, writes its made-up places, and names everything another
// module could meet by its id; its tools and privacy lines are what it says. Then the rule the captain set (12 December
// 2026, "Default to empty. Only places with explicit locations only"): his words find a place only when exactly one is
// named so, his own book first; several of one name are told back and never picked between, and words after a comma
// tell them apart. And setting an entry's Where copies it into the calendar, clearing it takes it out, and the whole
// copy is made again from the book. And what the open list names a walk's stop (his location plan, approved 13 December
// 2026): the one venue there, or the market about it, else nothing. And what it calls by a plan's words near where he
// was (his plan for a shared calendar, approved 21 December 2026, "a venue is looked up first in the open places list
// kept on the Mac"): the place so named, never whatever a street or a kind of place would name anywhere.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, matchesGlob } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Effect, type CalendarRow } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import placesModule from "./module.ts";
import { placesAround } from "./server/around.ts";
import { calledNear } from "./server/byName.ts";
import { findPlaces } from "./server/find.ts";
import { OvertureCopy, overtureFile, writeOverture, type OvertureRow } from "./server/overture.ts";
import { PlaceBook } from "./server/store.ts";
import { Refused, Where } from "./server/where.ts";
import { PLACES, saidPlace, type Candidate } from "./wire.ts";

let root: string;
let life: TestingLifeArchive;
let where: Where;

/** A made-up entry of another module's, on the calendar. */
const lunch: CalendarRow = {
  module: "made-up-log", origin: "made-up-log", nativeId: "entry/1", shape: "moment", kind: "meal", subkind: null, at: Date.UTC(2026, 11, 10, 2), atEnd: null, day: "2026-12-10",
  self: true, direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
};
const lunchKey = { module: lunch.module, origin: lunch.origin, nativeId: lunch.nativeId };

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${PLACES}-`));
  life = await testingLifeArchive(root, placesModule);
  await placesModule.fixtures!.write(root, { folder: root, db: life.module.db! });
  life.archive.calendar.sink.push(lunch.module, [lunch]);
  where = new Where(new PlaceBook(life.module.db!), new OvertureCopy(overtureFile(root)), life.module.context.calendar);
});

afterEach(async () => {
  where.overture.close();
  life.close();
  await rm(root, { recursive: true, force: true });
});

const names = (candidates: readonly Candidate[]) => candidates.map((c) => (c.from === "book" ? `book:${c.place.name}` : `overture:${c.overture.name}, ${c.overture.locality}`));

// README.md's "The open places list": the world's list, not his, so the NAS backup leaves it out, and only it: the place
// book is his. Its name is README.md's and the privacy policy's.
it("leaves the open places list out of the NAS backup with its journals, never the place book", () => {
  const leftOut = (name: string) => placesModule.backup!.exclude!.some((pattern) => matchesGlob(name, pattern));
  expect(["overture.sqlite", "overture.sqlite-wal", "places.sqlite", "places.sqlite-wal"].filter(leftOut)).toEqual(["overture.sqlite", "overture.sqlite-wal"]);
});

it("names everything another module could meet by its own id, its tools by what they do, and keeps a street address personal and his words held back", () => {
  expect(placesModule.database?.file).toBe(`${PLACES}.sqlite`);
  expect(life.module.answers.agents!.tools.map((tool) => [tool.name, tool.access])).toEqual([
    ["places_find", "facts"], ["places_set", "write"], ["places_remove", "write"], ["places_list", "facts"], ["places_book", "facts"],
  ]);
  expect(placesModule.privacy?.sensitive ?? []).toEqual([]);
  expect(placesModule.privacy?.personal?.join(" ")).toContain("`place.address`");
  expect(placesModule.privacy?.heldBack?.join(" ")).toContain("`entry_place.words`");
});

describe("his words for a place", () => {
  it.each([
    // Exactly one of the open list named so, however it is written.
    ["market HALL!", "one", ["overture:Market hall, Sampletown"]],
    // Two of one name: told back, never picked between.
    ["Riverside Bakery", "several", ["overture:Riverside Bakery, Sampletown", "overture:Riverside Bakery, Otherville"]],
    // Where it is, after a comma, tells them apart; one named so but elsewhere is no place of his words.
    ["Riverside Bakery, Otherville", "one", ["overture:Riverside Bakery, Otherville"]],
    ["Riverside Bakery, Nowhere Road", "none", []],
    // His own book's place first: the Corner Cafe he went to, though the list has another of that name.
    ["Corner Cafe", "one", ["book:Corner Cafe"]],
    // Nothing named so: none, whatever holds his words.
    ["Corner", "none", []],
  ] as const)("%j finds %s", (words, outcome, named) => {
    const found = findPlaces(where.book, where.overture, words);
    expect(found.outcome).toBe(outcome);
    expect(names(found.named)).toEqual(named);
  });

  it("lists the places whose names hold his words, his own first, to ask him about", () => {
    expect(names(findPlaces(where.book, where.overture, "Corner").like)).toEqual(["book:Corner Cafe", "overture:Corner Cafe, Otherville"]);
  });
});

describe("an entry's Where", () => {
  it("at a new place kept from his words is found by the same words again", () => {
    const words = "Night Market, Otherville";
    expect(findPlaces(where.book, where.overture, words).outcome).toBe("none");
    const set = where.set(lunchKey, { pick: saidPlace(words), saidBy: "him" }, "page", 1);
    if (set instanceof Refused) throw new Error(set.message);
    expect(set.place).toMatchObject({ name: "Night Market", area: "Otherville" });
    expect(findPlaces(where.book, where.overture, words)).toMatchObject({ outcome: "one", named: [{ place: { id: set.place.id } }] });
    expect(where.set(lunchKey, { pick: { name: words }, saidBy: "him" }, "made-up-agent", 2)).toBeInstanceOf(Refused);
  });

  it("is set only on an entry the calendar holds, copied into the calendar, cleared out of it, and copied whole again from the book", () => {
    expect(where.set({ ...lunchKey, nativeId: "entry/404" }, { pick: { overture: "made-up-0004" }, saidBy: "him" }, "made-up-agent", 1)).toBeInstanceOf(Refused);

    const set = where.set(lunchKey, { pick: { overture: "made-up-0004" }, saidBy: "him", words: "lunch at the market hall", google: "https://www.google.com/maps/search/?api=1&query=Market+hall&query_place_id=ChIJmadeUpMarketHall00" }, "made-up-agent", 2);
    if (set instanceof Refused) throw new Error(set.message);
    // The open list's place is in his book now, with Google's id from the address he gave, which opens it exactly.
    expect(set.place).toMatchObject({ name: "Market hall", area: "Sampletown", googlePlaceId: "ChIJmadeUpMarketHall00", overtureId: "made-up-0004" });
    expect(set.place.maps).toContain("query_place_id=ChIJmadeUpMarketHall00");
    const copy = () => life.archive.calendarDb.prepare("SELECT name, by FROM event_where WHERE module = ? AND native_id = ?").all(lunch.module, lunch.nativeId);
    expect(copy()).toEqual([{ name: "Market hall", by: PLACES }]);

    expect(where.clear(lunchKey)?.place.name).toBe("Market hall");
    expect(copy()).toEqual([]);
    // Made whole again from the book: the made-up entries' two places, and nothing of what was cleared.
    expect(where.copyAll()).toBe(2);
    expect(copy()).toEqual([]);
  });

  // The captain's rule of 18 November 2026: an erased entry leaves only a trace that it was. A film erased, then a new
  // one logged under the number it freed, must not show where the erased one was watched.
  it("goes with its entry when the entry is erased, so a later entry given its key has none", () => {
    const calendar = life.module.context.calendar;
    const film: CalendarRow = { ...lunch, module: PLACES, origin: "made-up-films", nativeId: "watch/7", kind: "film" };
    const filmKey = { module: PLACES, origin: film.origin, nativeId: film.nativeId };
    calendar.push([film]);
    const set = where.set(filmKey, { pick: { overture: "made-up-0004" }, saidBy: "him", words: "at the market hall's screening" }, "made-up-agent", 1);
    if (set instanceof Refused) throw new Error(set.message);

    calendar.forget([{ origin: film.origin, nativeId: film.nativeId }]);
    calendar.push([{ ...film, day: "2026-12-11", at: Date.UTC(2026, 11, 11, 9) }]);
    expect(where.book.whereOf(filmKey)).toBeNull();
    expect(life.module.db!.prepare("SELECT count(*) AS n FROM entry_place WHERE words = ?").get("at the market hall's screening")).toEqual({ n: 0 });
    // The place stays in his book, and the made-up entries' own places are as they were.
    expect(where.book.place(set.place.id)?.name).toBe("Market hall");
    expect(where.copyAll()).toBe(2);
  });
});

describe("the name the open list gives a stop", () => {
  const STOP = [50.51, 10.48] as const;
  /** A made-up place `north` metres from the stop. */
  const near = (north: number, name: string, category: string | null, address: string | null = null, closed = false): OvertureRow => ({
    id: `stop-${name}`, name, category, locality: "Sampletown", address, postcode: null, pin: [STOP[0] + north / 111_195, STOP[1]], closed,
  });
  const STALLS = [
    near(-5, "Corner Cafe", "cafe", "Stall 3/320 Example Lane"),
    near(8, "Riverside Bakery", "food_and_beverage_store", "320-326 Example Ln"),
    near(15, "Mill Street Books", "books_music_and_video_store", "Market hall, Example Lane"),
    near(60, "Old Mill Bar", "bar", "Market hall, Stall 9"),
    near(70, "Hilltop Kiosk", "cafe", "Market hall, Stall 12"),
  ];

  it.each<[why: string, name: string | null, places: OvertureRow[]]>([
    ["the one venue, beside a path, a park whose pin is wrong and a cafe that has closed", "Old Mill Bar", [near(12, "Old Mill Bar", "bar"), near(9, "Sample Hill Trail", "recreational_trail_or_path"), near(2, "Sampletown Park", "national_park"), near(3, "Corner Cafe", "cafe", null, true)]],
    ["nothing where there are two", null, [near(12, "Old Mill Bar", "bar"), near(-20, "Corner Cafe", "cafe")]],
    ["nothing where he may have been at the dentist beside the cafe", null, [near(12, "Corner Cafe", "cafe"), near(17, "Mill Street Dental", "dental_clinic")]],
    ["nothing for a venue 30 m off", null, [near(30, "Old Mill Bar", "bar")]],
    ["nothing for a dentist alone beside a park: neither is a venue", null, [near(5, "Sampletown Park", "park"), near(12, "Mill Street Dental", "dental_clinic")]],
    ["the market its stalls are in, by its name or its street number in their addresses, its own pin 62 m off", "Market hall", [...STALLS, near(62, "Market hall", "farmers_market", "320-326 Example Lane")]],
    ["nothing among shops, one of which the list calls a mall", null, [...STALLS, near(4, "Lantern Noodle Bar", "shopping_mall", "320-326 Example Lane")]],
  ])("is %s", async (_, name, places) => {
    await writeOverture(overtureFile(root), { release: "made-up", boxes: [], at: 0 }, [places]);
    expect(await Effect.runPromise(placesAround(where.overture).named(...STOP))).toBe(name);
  });
});

describe("the place a plan's words name near where he was", () => {
  const SPOT = { lat: 50.51, lng: 10.48 };
  const at = (north: number, name: string, category: string, east = 0): OvertureRow => ({ id: name, name, category, locality: "Sampletown", address: null, postcode: null, pin: [SPOT.lat + north / 111_320, SPOT.lng + east / (111_320 * Math.cos((SPOT.lat * Math.PI) / 180))], closed: false });
  // The books 340 m away, though within 250 m of him each way.
  const STREET = [
    at(240, "Riley's Mill Bar", "bar"), at(240, "Mill Street Books", "bookstore", 240), at(40, "Mill Street Dental", "dentist"), at(60, "Dentist of Sampletown", "dentist"),
    at(80, "The Old Lampworks", "museum"), at(120, "Lampworks Studio", "art_gallery"), at(20, "Sampletown", "gift_shop"),
  ];

  it.each([
    ["Rileys Mill Bar", ["Riley's Mill Bar"]],
    ["mill bar", ["Riley's Mill Bar"]],
    ["Lampworks", ["Lampworks Studio"]],
    ["Mill Street Books", []],
    ["Mill Street", []],
    ["dentist", []],
    ["Sampletown", []],
  ])("by %j is %j", async (words, named) => {
    await writeOverture(overtureFile(root), { release: "made-up", boxes: [], at: 0 }, [STREET]);
    expect(calledNear(where.overture, words, SPOT, 250).map((place) => place.name)).toEqual(named);
  });
});
