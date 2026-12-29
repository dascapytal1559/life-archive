// A night he stayed up past 06:00 for, imported as the server imports it (the eight-sleep-export connector, a process
// of its own): its sleep closes the day before (the captain, 24 December 2026: "it's a tentative 6 a.m. until a sleep
// tells us otherwise"), so the night is filed on its evening, the next day holds only its own, and the morning he was
// still up is the evening's. Made-up nights only.

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addDays, calendarDayOf, wallClock } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { madeUpSession, MADE_UP_EIGHT_SLEEP, writeMadeUpExport } from "../fixtures/nights.ts";
import sleep from "../module.ts";
import { nights } from "./sleeps.ts";

let root: string;
let life: TestingLifeArchive;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-sleep-stayed-up-"));
  life = await testingLifeArchive(root, sleep);
  await mkdir(join(root, "connectors"), { recursive: true });
  await writeFile(join(root, "connectors", "eight-sleep-export.json"), JSON.stringify({ enabled: true }));
}, 60_000);
afterAll(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("files a night he fell asleep in after 06:00 on its evening, and the next day holds one night", async () => {
  // Saturday 14 November 2026's night, which he stayed up through: in bed after 07:00 on the Sunday, asleep after it.
  const evening = "2026-11-14";
  const sunday = addDays(evening, 1);
  const stayedUp = madeUpSession(evening, 3, true);
  const sessions = [madeUpSession(addDays(evening, -1), 2), stayedUp, madeUpSession(sunday, 4)];
  await writeMadeUpExport(root, sessions);
  const first = await life.archive.importHistory("eight-sleep-export", join(root, MADE_UP_EIGHT_SLEEP));
  expect(first.counts.events).toEqual({ sleep_night: { added: 3, updated: 0, unchanged: 0 } });

  const kept = nights(life.module.db!);
  const night = kept.find((n) => n.at === stayedUp.ts! * 1000)!;
  expect(night.asleepAt!).toBeGreaterThan(wallClock(sunday, "07:00"));
  expect(night.day).toBe(evening);
  expect(kept.filter((n) => n.day === sunday)).toHaveLength(1);
  // The morning he was still up is the evening's; once he was asleep, it is Sunday.
  expect(calendarDayOf(wallClock(sunday, "06:30"))).toBe(evening);
  expect(calendarDayOf(night.asleepAt! + 60_000)).toBe(sunday);
  // The Sleep table's Night of says the same, as the night's row in the calendar was built again for the close.
  const facts = life.archive.calendarDb.prepare("SELECT facts FROM event WHERE module = 'sleep' AND native_id = ?").get(String(stayedUp.ts)) as { facts: string };
  expect(JSON.parse(facts.facts).night).toBe(evening);

  // The same export again changes nothing: the night is kept as it was, whatever settled since.
  const again = await life.archive.importHistory("eight-sleep-export", join(root, MADE_UP_EIGHT_SLEEP));
  expect(again.counts.events).toEqual({ sleep_night: { added: 0, updated: 0, unchanged: 3 } });
});
