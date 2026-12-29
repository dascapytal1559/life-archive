// A night that moves a day's close off 06:00 moves the day summaries another module built over the days' spans (as
// friend-map's chats, ai-usage's tokens and location-history's day are), not only the nights' own rows, so a day's
// summary covers the hours the calendar now says it holds: the captain, 24 December 2026, "it's not a static 6 a.m. but
// it's a tentative 6 a.m. until a sleep tells us otherwise". Made-up modules and a made-up night.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { TestClock } from "effect/testing";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { AnyModuleDefinition } from "../../sdk/server.ts";
import { calendarDayOf, calendarDayStart } from "../../src/calendarDay.ts";
import type { DayRefile, NightSlept } from "../../src/dayCloses.ts";
import { addDays, wallClock } from "../../src/time.ts";
import { Archive } from "../archive/index.ts";
import type { ModuleStores } from "../modules/store.ts";
import { keptCloses, queuedRefiles, refileDone, settleDayCloses, SETTLED_MARK } from "./dayCloses.ts";
import { REFILE_LOOK_MS, refileWork } from "./refile.ts";
import type { CalendarRow } from "./rows.ts";

const EVENING = "2026-11-14";
const MORNING = addDays(EVENING, 1);

/** The nights a made-up tracker holds now: none until a test keeps one. */
let nights: NightSlept[] = [];

const tracker = { id: "made-up-tracker", nightsSlept: () => () => nights } as unknown as AnyModuleDefinition;

/** A made-up chat module's summary of a day, built over the day's span as it is when the module's rows are read. */
const summary = (day: string): CalendarRow => ({
  module: "made-up-chats", origin: "made-up-chats", nativeId: day, shape: "day", kind: "made_up_messages", subkind: null,
  at: calendarDayStart(day), atEnd: calendarDayStart(addDays(day, 1)), day, self: true, direction: null, size: null,
  hasContent: true, people: [], facts: {}, summary: { messages: 3 },
});
const chats = { id: "made-up-chats", events: () => ({ rows: () => [summary(EVENING), summary(MORNING)], labelPeople: () => ({}), detail: () => null }) } as unknown as AnyModuleDefinition;

let dataDir: string;

const stores = (): ModuleStores => ({
  on: [tracker, chats].map((definition) => ({ id: definition.id, folder: join(dataDir, "checkout", definition.id), mark: null, lines: {}, definition, db: null })),
  off: [],
  broken: [],
});

beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "life-archive-day-closes-"));
  nights = [];
});

afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

it("builds again another module's day summaries over the days' new spans when a night moves a close", async () => {
  const first = await Archive.open(dataDir, { stores: stores() });
  first.close();
  // Up through Saturday night, asleep at 07:28 on the Sunday, awake at 13:23.
  const asleep = wallClock(MORNING, "07:28");
  nights = [{ origin: "made-up-tracker", nativeId: "night/2026-11-14", asleepAt: asleep, wokeAt: wallClock(MORNING, "13:23"), sleptSeconds: 5 * 3600 + 55 * 60 }];
  const archive = await Archive.open(dataDir, { stores: stores() });
  try {
    const spans = archive.calendarDb.prepare("SELECT day, at, at_end AS atEnd FROM event WHERE module = 'made-up-chats' ORDER BY day").all();
    expect(spans).toEqual([
      { day: EVENING, at: wallClock(EVENING, "06:00"), atEnd: asleep + 1 },
      { day: MORNING, at: asleep + 1, atEnd: wallClock(addDays(MORNING, 1), "06:00") },
    ]);
    expect(archive.calendar.drift()).toEqual([]);
  } finally {
    archive.close();
  }
});

// The re-file of a moved day (refile.ts) starts from this queue: a close a night moves after the archive first settled
// its closes is queued from where it was to where it is, and an archive's first closes queue nothing, so the mornings
// filed before the days followed sleep are left for a re-file asked by hand (the plan of 24 December 2026).
it("queues a day whose close a night moved for its re-file, but none of an archive's first closes", async () => {
  const asleep = wallClock(MORNING, "07:28");
  const night: NightSlept = { origin: "made-up-tracker", nativeId: "night/2026-11-14", asleepAt: asleep, wokeAt: wallClock(MORNING, "13:23"), sleptSeconds: 5 * 3600 + 55 * 60 };
  nights = [night];
  const first = await Archive.open(dataDir, { stores: stores() });
  expect(queuedRefiles(first.calendarDb)).toEqual([]);
  first.close();
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir);

  nights = [];
  (await Archive.open(dataDir, { stores: stores() })).close();
  nights = [night];
  const archive = await Archive.open(dataDir, { stores: stores() });
  try {
    expect(queuedRefiles(archive.calendarDb)).toEqual([{ day: EVENING, from: wallClock(MORNING, "06:00"), to: asleep + 1 }]);
  } finally {
    archive.close();
  }
});

// A first settle that could not read the nights settled nothing, so the one that does is still the archive's first.
it("queues nothing when the first nights are read after an open that failed to read them", async () => {
  const unreadable = { id: "made-up-tracker", nightsSlept: () => () => { throw new Error("made up: unreadable"); } } as unknown as AnyModuleDefinition;
  const broken: ModuleStores = { ...stores(), on: stores().on.map((module) => (module.id === "made-up-tracker" ? { ...module, definition: unreadable } : module)) };
  nights = [{ origin: "made-up-tracker", nativeId: "night/2026-11-14", asleepAt: wallClock(MORNING, "07:28"), wokeAt: wallClock(MORNING, "13:23"), sleptSeconds: 5 * 3600 + 55 * 60 }];
  (await Archive.open(dataDir, { stores: broken })).close();
  const archive = await Archive.open(dataDir, { stores: stores() });
  try {
    expect(queuedRefiles(archive.calendarDb)).toEqual([]);
  } finally {
    archive.close();
  }
});

// npm run testing-data builds a folder through an open that asks the modules for no nights (only their rows and
// services): it must keep the closes as they are, so the folder's first start settles them as an archive's first
// closes and queues none of its made-up mornings for a re-file.
it("keeps the closes through an open that asks for no nights, so the next open's are still the archive's first", async () => {
  const asleep = wallClock(MORNING, "07:28");
  nights = [{ origin: "made-up-tracker", nativeId: "night/2026-11-14", asleepAt: asleep, wokeAt: wallClock(MORNING, "13:23"), sleptSeconds: 5 * 3600 + 55 * 60 }];
  (await Archive.open(dataDir, { stores: stores(), hooks: ["events", "services"] })).close();
  const archive = await Archive.open(dataDir, { stores: stores() });
  try {
    expect(keptCloses(archive.calendarDb).map((close) => [close.day, close.at])).toEqual([[EVENING, asleep + 1]]);
    expect(queuedRefiles(archive.calendarDb)).toEqual([]);
  } finally {
    archive.close();
  }
});

// A checkout without the sleep module that still reaches the archive (a worktree lacking the first-party modules), or a
// sleep module broken as it starts, must not make the days it settled tentative again and queue every late morning
// for a re-file back to 06:00: only a sleep moves a close. A module switched off on purpose takes its closes with it,
// and once it is on again they come back, queued as the moves they are, even in an archive whose closes were settled
// before the calendar kept that it had settled them (SETTLED_MARK).
it("keeps the closes a missing module settled, lets them go once it is switched off, and queues their return", async () => {
  const asleep = wallClock(MORNING, "07:28");
  nights = [{ origin: "made-up-tracker", nativeId: "night/2026-11-14", asleepAt: asleep, wokeAt: wallClock(MORNING, "13:23"), sleptSeconds: 5 * 3600 + 55 * 60 }];
  (await Archive.open(dataDir, { stores: stores() })).close();
  const without = (off: ModuleStores["off"]): ModuleStores => ({ ...stores(), on: stores().on.filter((module) => module.id !== "made-up-tracker"), off });

  const missing = await Archive.open(dataDir, { stores: without([]) });
  try {
    expect(keptCloses(missing.calendarDb).map((close) => [close.day, close.at])).toEqual([[EVENING, asleep + 1]]);
    expect(queuedRefiles(missing.calendarDb)).toEqual([]);
    missing.calendarDb.prepare("DELETE FROM meta WHERE key = ?").run(SETTLED_MARK);
  } finally {
    missing.close();
  }

  const tracking = stores().on.find((module) => module.id === "made-up-tracker")!;
  const switchedOff = await Archive.open(dataDir, { stores: without([{ id: tracking.id, folder: tracking.folder, mark: null, lines: {}, definition: tracking.definition }] as unknown as ModuleStores["off"]) });
  try {
    expect(keptCloses(switchedOff.calendarDb)).toEqual([]);
    expect(queuedRefiles(switchedOff.calendarDb)).toEqual([{ day: EVENING, from: asleep + 1, to: wallClock(MORNING, "06:00") }]);
    refileDone(switchedOff.calendarDb, queuedRefiles(switchedOff.calendarDb)[0]!);
  } finally {
    switchedOff.close();
  }

  const back = await Archive.open(dataDir, { stores: stores() });
  try {
    expect(queuedRefiles(back.calendarDb)).toEqual([{ day: EVENING, from: wallClock(MORNING, "06:00"), to: asleep + 1 }]);
  } finally {
    back.close();
  }
});

// A tracker that says the night again (a night still syncing, or taken back) can close the day again while the server
// re-files it by the close before: what that re-file moved is then on the wrong day itself, so the day is asked again
// from every close it had, not only from the one its first re-file started at.
it.each([
  { again: "back at its tentative 06:00", asleep: null },
  { again: "between its two closes", asleep: "07:00" },
])("files everything by a day's last close when it closes again, $again, while its re-file runs", async ({ asleep }) => {
  const night = (clock: string): NightSlept => ({ origin: "made-up-tracker", nativeId: "night/2026-11-14", asleepAt: wallClock(MORNING, clock), wokeAt: wallClock(MORNING, "13:23"), sleptSeconds: 5 * 3600 });
  (await Archive.open(dataDir, { stores: stores() })).close();
  nights = [night("07:28")];
  const archive = await Archive.open(dataDir, { stores: stores() });
  try {
    // A made-up module's three notes, filed on the Sunday by the tentative 06:00.
    const filed = new Map(["06:30", "07:10", "08:00"].map((clock) => [wallClock(MORNING, clock), MORNING]));
    const asked: DayRefile[] = [];
    const refileDay = (refile: DayRefile) =>
      Effect.sync(() => {
        const [low, high] = [Math.min(refile.from, refile.to), Math.max(refile.from, refile.to)];
        for (const at of filed.keys()) if (at >= low && at < high) filed.set(at, calendarDayOf(at));
        if (asked.push(refile) > 1) return [];
        nights = asleep === null ? [] : [night(asleep)];
        settleDayCloses(archive.calendarDb, [{ id: "made-up-tracker", nightsSlept: () => nights }]);
        return [];
      });
    await Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.forkChild(refileWork(archive.calendarDb, [{ id: "made-up-notes", refileDay }], () => {}));
        for (let look = 0; look < 3; look++) yield* TestClock.adjust(REFILE_LOOK_MS);
      }).pipe(Effect.provide(TestClock.layer())),
    );
    expect(asked[0]).toEqual({ day: EVENING, from: wallClock(MORNING, "06:00"), to: wallClock(MORNING, "07:28") + 1 });
    expect([...filed.values()]).toEqual(asleep === null ? [MORNING, MORNING, MORNING] : [EVENING, MORNING, MORNING]);
    expect(queuedRefiles(archive.calendarDb)).toEqual([]);
  } finally {
    archive.close();
  }
});
