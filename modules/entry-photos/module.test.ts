// The attached photos' own test: the module loads as the server loads it, writes its made-up photos (drawn here,
// nobody's photograph) into its folder and its database, pushes nothing into the calendar, and names everything another
// module could meet by its id; and the tool that answers a picture is a read of facts, every key's, as the privacy
// policy's personal line for the pictures says (agents.test.ts holds what it answers). And an erased entry's photos go
// with it.

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addDays, dayKey, type CalendarRow } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpPhoto } from "./fixtures/photos.ts";
import entryPhotosModule from "./module.ts";
import { pictureKind } from "./server/picture.ts";
import { photoStore } from "./server/store.ts";
import { ENTRY_PHOTOS } from "./wire.ts";

const NOW = Date.parse("2026-12-05T01:00:00Z");

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  root = await mkdtemp(join(tmpdir(), `${ENTRY_PHOTOS}-`));
  life = await testingLifeArchive(root, entryPhotosModule);
  await entryPhotosModule.fixtures!.write(root, { folder: root, db: life.module.db! });
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  vi.useRealTimers();
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("keeps its made-up photos in its own folder, a folder a day, and pushes nothing into the calendar", async () => {
  const day = addDays(dayKey(NOW), -1);
  const files = await readdir(join(root, "modules", ENTRY_PHOTOS, "photos", day));
  expect(files).toHaveLength(2);
  expect(files.every((file) => /^[0-9a-f]{64}\.jpg$/.test(file))).toBe(true);
  expect(life.archive.calendar.sink.rowsOf(ENTRY_PHOTOS)).toEqual([]);
});

it("names everything another module could meet by its own id", async () => {
  expect(entryPhotosModule.database?.file).toBe(`${ENTRY_PHOTOS}.sqlite`);
  const tools = life.module.answers.agents!.tools.map((tool) => tool.name);
  expect(tools).toEqual(["entry_photos_attach", "entry_photos_caption", "entry_photos_caption_remove", "entry_photos_list", "entry_photos_read", "entry_photos_remove"]);
  expect(entryPhotosModule.tabs ?? []).toEqual([]);
  expect(entryPhotosModule.calendar ?? []).toEqual([]);
});

it("reads the pictures as facts, every key's, and the privacy policy keeps them personal, not sensitive", () => {
  const tools = life.module.answers.agents!.tools;
  expect(tools.filter((tool) => tool.access === "content")).toEqual([]);
  expect(tools.map((tool) => [tool.name, tool.access])).toEqual([["entry_photos_attach", "write"], ["entry_photos_caption", "write"], ["entry_photos_caption_remove", "write"], ["entry_photos_list", "facts"], ["entry_photos_read", "facts"], ["entry_photos_remove", "write"]]);
  expect(entryPhotosModule.privacy?.sensitive ?? []).toEqual([]);
  expect(entryPhotosModule.privacy?.personal?.join(" ")).toContain("the photos his agents attach to his days and to the entries of his calendar");
});

// The follow-up to the erased entry's place (places' module.test.ts): media gives an erased film's number to the next
// film logged, which showed the erased one's photos. The captain's answer of 22 December 2026: an erased entry's
// photos are deleted with it ("deleting is fine"), as its place is, by the rule that an erased entry leaves only a trace.
it("deletes an erased entry's photos with it, records and files, but a file another photo holds", async () => {
  const { calendar } = life.module.context;
  const day = addDays(dayKey(NOW), -1);
  const film: CalendarRow = {
    module: ENTRY_PHOTOS, origin: "made-up-films", nativeId: "watch/7", shape: "moment", kind: "film", subkind: null, at: Date.parse("2026-12-04T09:00:00Z"), atEnd: null, day,
    self: true, direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
  };
  const entry = { module: film.module, origin: film.origin, nativeId: film.nativeId };
  const store = photoStore(life.module.db!, root, calendar);
  const folder = join(root, "modules", ENTRY_PHOTOS, "photos", day);
  const ticketBytes = await madeUpPhoto({ table: "#31506b", plate: "#f4f1ea", food: "#7a3b2e", width: 200, height: 150 });
  const posterBytes = await madeUpPhoto({ table: "#2e4a2b", plate: "#e8e2d0", food: "#a0522d", width: 150, height: 200 });
  const ticket = { bytes: ticketBytes, name: "IMG_0210.jpg", caption: "my ticket", ...pictureKind(ticketBytes)!, takenAt: null };
  const poster = { bytes: posterBytes, name: "IMG_0211.jpg", caption: "the poster", ...pictureKind(posterBytes)!, takenAt: null };
  calendar.push([film]);
  await store.attach({ entry }, day, [ticket, poster], "made-up-agent", 1);
  const [onDay] = await store.attach({ day }, day, [{ ...ticket, caption: "ticket stub" }], "made-up-agent", 2);
  const daysBefore = store.of({ day }).map((photo) => photo.id);
  const filesBefore = await readdir(folder);

  calendar.forget([entry]);
  calendar.push([{ ...film, at: film.at + 3_600_000 }]);
  expect(store.of({ entry })).toEqual([]);
  expect(store.ofDay(day).filter((photo) => "entry" in photo.to)).toEqual([]);
  expect(store.of({ day }).map((photo) => photo.id)).toEqual(daysBefore);
  expect(life.module.db!.prepare("SELECT count(*) AS n FROM photo WHERE caption IN ('my ticket', 'the poster')").get()).toEqual({ n: 0 });
  expect(life.module.db!.prepare("SELECT count(*) AS n FROM photo_sender WHERE photo NOT IN (SELECT id FROM photo)").get()).toEqual({ n: 0 });
  // The ticket's file stays, the day's photo holding it; the poster's, held by no other, is gone.
  const filesAfter = await readdir(folder);
  expect(filesBefore.filter((file) => !filesAfter.includes(file))).toHaveLength(1);
  expect(filesAfter).toContain(store.original(onDay!.photo.id)!.path.split("/").at(-1));
});
