// A photo whose file says nothing of when it was taken, timed by Photos' record of it (libraryTime.ts), over made-up
// library items given by a made-up PhotoLibraryNames (the photos module's service; services.ts) and made-up pictures
// drawn with no EXIF (fixtures/photos.ts): matched only when the match is unambiguous (a name repeats across the years;
// the week before it was attached, or its very size, decides, and what is left must agree on one time), written at the
// photo's own clock and marked as Photos'; never over a time the file gave; looked for as it is attached (the tool's
// answer says the time and where it came from, or why there is none), and again by the module's work each time the
// library's names change, which times the photos attached before.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Clock, Effect, Layer, Stream } from "effect";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, calendarDayOf, isoAt } from "life-archive/sdk/server.ts";
import { madeUpPhoto } from "../fixtures/photos.ts";
import entryPhotosModule from "../module.ts";
import { PhotoLibraryNames, type NamedLibraryItem } from "../services.ts";
import { entryPhotosAgents } from "./agents.ts";
import { CLOCK_SLACK_MS, matchInLibrary, NAME_WINDOW_MS, takenWords, timeFromLibrary } from "./libraryTime.ts";
import { pictureKind } from "./picture.ts";
import { ENTRY_PHOTOS_DATABASE, PhotoStore, type Handed } from "./store.ts";

const HOUR = 60 * 60 * 1000;
const ZONE = 540;

/** When the made-up dinner was attached: the next morning, as a phone's chat sends it on. */
const ATTACHED = Date.parse("2026-03-17T23:40:00Z");
/** The made-up dinner's photo, as the library keeps it: 19:20:05 at +09:00, a HEIC of its own size. */
const DINNER: NamedLibraryItem = { taken: Date.parse("2026-03-17T10:20:05Z"), zone: ZONE, bytes: 2_000_000 };
/** The same name, years before: an iPhone's names come round. */
const YEARS_AGO: NamedLibraryItem[] = [
  { taken: Date.parse("2018-05-02T03:04:05Z"), zone: 330, bytes: 1_000_000 },
  { taken: Date.parse("2021-09-20T14:15:16Z"), zone: -180, bytes: 1_500_000 },
];

describe("matching a photo in the library", () => {
  const photo = { name: "IMG_0412.jpg", bytes: 640_000, attachedAt: ATTACHED };

  it("takes the one of its name taken in the week before it was attached, whatever the years before hold", () => {
    expect(matchInLibrary(photo, [...YEARS_AGO, DINNER])).toBe(DINNER);
    expect(matchInLibrary(photo, [{ ...DINNER, taken: ATTACHED - NAME_WINDOW_MS }])).not.toBeNull();
    expect(matchInLibrary(photo, [{ ...DINNER, taken: ATTACHED + CLOCK_SLACK_MS }])).not.toBeNull();
  });

  it("takes none when none of its name was taken in that week, or one was taken after it was attached", () => {
    expect(matchInLibrary(photo, YEARS_AGO)).toBeNull();
    expect(matchInLibrary(photo, [])).toBeNull();
    expect(matchInLibrary(photo, [{ ...DINNER, taken: ATTACHED - NAME_WINDOW_MS - 1 }])).toBeNull();
    expect(matchInLibrary(photo, [{ ...DINNER, taken: ATTACHED + CLOCK_SLACK_MS + 1 }])).toBeNull();
  });

  it("takes none when two of its name in that week were taken at different times (another device's count), and one when they agree (the same photo kept twice)", () => {
    expect(matchInLibrary(photo, [DINNER, { ...DINNER, taken: DINNER.taken + HOUR }])).toBeNull();
    expect(matchInLibrary(photo, [DINNER, { ...DINNER, zone: 480 }])).toBeNull();
    expect(matchInLibrary(photo, [DINNER, { ...DINNER, bytes: null }])).toEqual(DINNER);
  });

  it("takes the one of its very size first, in any year, and none when two of that size disagree", () => {
    const sent = { name: "IMG_0412.jpg", bytes: YEARS_AGO[0]!.bytes!, attachedAt: ATTACHED };
    expect(matchInLibrary(sent, [...YEARS_AGO, DINNER])).toBe(YEARS_AGO[0]);
    expect(matchInLibrary(sent, [YEARS_AGO[0]!, { ...YEARS_AGO[1]!, bytes: YEARS_AGO[0]!.bytes }, DINNER])).toBeNull();
  });
});

describe("a name an app gives anything", () => {
  it("is matched by its very size alone, never by the week it was attached in", () => {
    for (const name of ["image.jpg", "photo.png", "Photo 1.jpg", "image.2026"]) {
      expect(matchInLibrary({ name, bytes: 640_000, attachedAt: ATTACHED }, [DINNER])).toBeNull();
      expect(matchInLibrary({ name, bytes: DINNER.bytes!, attachedAt: ATTACHED }, [DINNER])).toBe(DINNER);
    }
    for (const name of ["DSC_0042.JPG", "PXL_20260317_102005123.jpg", "img_0412.HEIC", "IMG_0412"]) expect(matchInLibrary({ name, bytes: 640_000, attachedAt: ATTACHED }, [DINNER])).toBe(DINNER);
  });
});

describe("its time as words", () => {
  it("is at the photo's own clock when the library kept one, else at the archive's", () => {
    expect(takenWords(DINNER)).toBe("2026-03-17T19:20:05+09:00");
    expect(takenWords({ taken: Date.parse("2026-07-01T23:30:00Z"), zone: -150, bytes: null })).toBe("2026-07-01T21:00:00-02:30");
    expect(takenWords({ taken: Date.parse("2026-07-01T23:30:00Z"), zone: 0, bytes: null })).toBe("2026-07-01T23:30:00+00:00");
    expect(takenWords({ ...DINNER, zone: null })).toBe(isoAt(DINNER.taken));
  });
});

/** A made-up library: the items of each name, upper case and without its extension; null for none read yet. */
function library(items: Record<string, readonly NamedLibraryItem[]> | null, changes: Stream.Stream<void> = Stream.empty) {
  return Layer.succeed(PhotoLibraryNames, {
    named: (name) => Effect.sync(() => (items === null ? null : items[name.replace(/\.[^.]*$/, "").toUpperCase()] ?? [])),
    changes,
  });
}

const LIBRARY = { IMG_0412: [...YEARS_AGO, DINNER], IMG_0413: YEARS_AGO };

let folder: string;
let plain: Buffer;
let stamped: Buffer;

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "life-archive-entry-photos-library-time-"));
  plain = await madeUpPhoto({ table: "#3b4a5a", plate: "#efe9df", food: "#9b3b2f", width: 200, height: 150 });
  stamped = await madeUpPhoto({ table: "#c9a27a", plate: "#f4f1ea", food: "#e0a33a", width: 200, height: 150, taken: Date.parse("2026-03-17T09:00:00Z") });
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const step of ENTRY_PHOTOS_DATABASE.migrations) db.exec(step);
  return db;
}

const handed = (bytes: Buffer, name: string, takenAt: string | null = null): Handed => ({ bytes, name, caption: null, ...pictureKind(bytes)!, takenAt });

describe("timing the photos with no time", () => {
  it("gives each the library's time, marked as Photos', and never changes a time the file gave", async () => {
    const db = database();
    const store = new PhotoStore(db, folder, { rowsAt: () => [] });
    const [dinner, other, exif] = await store.attach({ day: "2026-03-17" }, "2026-03-17", [handed(plain, "IMG_0412.jpg"), handed(await madeUpPhoto({ table: "#111111", plate: "#eeeeee", food: "#aa3322", width: 120, height: 90 }), "IMG_0413.jpg"), handed(stamped, "IMG_0412.jpg", "2026-03-17T18:00:00+09:00")], "albert", ATTACHED);
    expect(exif!.photo).toMatchObject({ takenAt: "2026-03-17T18:00:00+09:00", takenFrom: "exif" });
    expect(dinner!.photo).toMatchObject({ takenAt: null, takenFrom: null });
    const timed = await Effect.runPromise(timeFromLibrary(store).pipe(Effect.provide(library(LIBRARY))));
    expect(timed).toEqual({ library: "read", looked: 2, timed: 1 });
    const now = store.byIds([dinner!.photo.id, other!.photo.id, exif!.photo.id]);
    expect(now.get(dinner!.photo.id)).toMatchObject({ takenAt: "2026-03-17T19:20:05+09:00", takenFrom: "photos" });
    expect(now.get(other!.photo.id)).toMatchObject({ takenAt: null, takenFrom: null });
    expect(now.get(exif!.photo.id)).toMatchObject({ takenAt: "2026-03-17T18:00:00+09:00", takenFrom: "exif" });
    // Once timed, never again: a library that says otherwise later changes nothing.
    expect(store.timeFromPhotos([{ id: dinner!.photo.id, takenAt: "2026-01-01T00:00:00+09:00" }])).toBe(0);
    expect(store.byIds([dinner!.photo.id]).get(dinner!.photo.id)!.takenAt).toBe("2026-03-17T19:20:05+09:00");
    db.close();
  });

  it("changes nothing with the photos module off, or before its library is read", async () => {
    const db = database();
    const store = new PhotoStore(db, folder, { rowsAt: () => [] });
    await store.attach({ day: "2026-03-17" }, "2026-03-17", [handed(plain, "IMG_0412.jpg")], "albert", ATTACHED);
    expect(await Effect.runPromise(timeFromLibrary(store))).toEqual({ library: "off", looked: 0, timed: 0 });
    expect(await Effect.runPromise(timeFromLibrary(store).pipe(Effect.provide(library(null))))).toEqual({ library: "unloaded", looked: 0, timed: 0 });
    expect(store.untimed()).toHaveLength(1);
    db.close();
  });
});

describe("the migration that says where a time came from", () => {
  it("marks every time before it the file's own, and holds the mark to the two places", () => {
    const db = new DatabaseSync(":memory:");
    const steps = ENTRY_PHOTOS_DATABASE.migrations;
    const before = steps.findIndex((step) => step.includes("ADD COLUMN taken_from"));
    for (const step of steps.slice(0, before)) db.exec(step);
    const insert = db.prepare("INSERT INTO photo (day, file, name, type, bytes, sha256, taken_at, attached_at, attached_by) VALUES ('2026-11-20', 'photos/2026-11-20/x.jpg', 'IMG_0101.jpg', 'image/jpeg', 10, ?, ?, 1, 'albert')");
    insert.run("a".repeat(64), "2026-11-20T08:12:33+11:00");
    insert.run("b".repeat(64), null);
    for (const step of steps.slice(before)) db.exec(step);
    expect(db.prepare("SELECT taken_from FROM photo ORDER BY id").all()).toEqual([{ taken_from: "exif" }, { taken_from: null }]);
    expect(() => db.prepare("UPDATE photo SET taken_from = 'guess'").run()).toThrow(/CHECK/);
    db.close();
  });
});

describe("at the agents' door and in the module's work", () => {
  const NOW = Date.parse("2026-12-05T01:00:00Z");
  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => NOW,
    currentTimeMillis: Effect.succeed(NOW),
    currentTimeNanosUnsafe: () => BigInt(NOW) * 1_000_000n,
    currentTimeNanos: Effect.succeed(BigInt(NOW) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => BigInt(NOW) * 1_000_000n,
    monotonicTimeNanos: Effect.succeed(BigInt(NOW) * 1_000_000n),
    sleep: () => Effect.void,
  };
  const yesterday = addDays(calendarDayOf(NOW), -1);
  /** The made-up library of now: this evening's IMG_0412 taken a few hours ago, and those of the years before. */
  const recent = (): NamedLibraryItem => ({ taken: NOW - 4.5 * HOUR, zone: ZONE, bytes: 2_000_000 });
  const context = (db: DatabaseSync) => ({ db, folder, calendar: { rowsAt: () => [] } }) as never;
  /** The services the module offers, which its work may ask for as the core runs it. */
  const ownServices = (db: DatabaseSync) => entryPhotosModule.services!(context(db));

  /** entry_photos_attach run as the door runs it, with `layer` offering the library or nothing (the photos module off). */
  async function attach(name: string, layer: Layer.Layer<PhotoLibraryNames> | null): Promise<{ attached: Array<Record<string, unknown>>; next: string }> {
    const db = database();
    try {
      const tool = entryPhotosAgents(context(db)).tools.find((one) => one.name === "entry_photos_attach")!;
      const run = tool.run({ day: yesterday, photos: [{ data: plain.toString("base64"), name }] } as never, { agent: "albert", grants: ["write:entry-photos"] }) as Effect.Effect<{ attached: Array<Record<string, unknown>>; next: string }, unknown>;
      return await Effect.runPromise((layer === null ? run : run.pipe(Effect.provide(layer))).pipe(Effect.provideService(Clock.Clock, clock)));
    } finally {
      db.close();
    }
  }

  it("attaching a photo with no time of its own answers the library's time, and that it is Photos'", async () => {
    const item = recent();
    const answer = await attach("IMG_0412.jpg", library({ IMG_0412: [...YEARS_AGO, item] }));
    expect(answer.attached[0]).toMatchObject({ name: "IMG_0412.jpg", taken_at: takenWords(item), taken_from: "photos" });
    expect(answer.next).not.toContain("No time is known");
  });

  it("says why a photo has no time: none of its name that week, the library not read yet, or the photos module off", async () => {
    const none = await attach("IMG_0412.jpg", library({ IMG_0412: YEARS_AGO }));
    expect(none.attached[0]).toMatchObject({ taken_at: null, taken_from: null });
    expect(none.next).toContain("No time is known for IMG_0412.jpg: the file says none, and his Photos library holds no single photo of its name taken in the week before");
    expect((await attach("IMG_0412.jpg", library(null))).next).toContain("his Photos library is not read yet");
    expect((await attach("IMG_0412.jpg", null)).next).toContain("the photos module is off");
  });

  it("the work times the photos attached before, as the library's names change", async () => {
    const db = database();
    const store = new PhotoStore(db, folder, { rowsAt: () => [] });
    const [early] = await store.attach({ day: yesterday }, yesterday, [handed(plain, "IMG_0412.jpg")], "albert", NOW - 4 * HOUR);
    const item = recent();
    // One turn of the library's changes (a load that read its names), then none: the work's stream ends with it.
    await Effect.runPromise(entryPhotosModule.work!(context(db)).pipe(Effect.provide(library({ IMG_0412: [...YEARS_AGO, item] }, Stream.make(undefined))), Effect.provide(ownServices(db))));
    expect(store.byIds([early!.photo.id]).get(early!.photo.id)).toMatchObject({ takenAt: takenWords(item), takenFrom: "photos" });
    db.close();
  });

  it("the work has nothing to do with the photos module off", async () => {
    const db = database();
    await Effect.runPromise(entryPhotosModule.work!(context(db)).pipe(Effect.provide(ownServices(db))));
    db.close();
  });
});
