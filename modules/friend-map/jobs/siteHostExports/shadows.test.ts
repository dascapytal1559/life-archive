// The site host's shadow exports' prune (shadows.ts), on made-up folders and records: a shadow goes 14 days after its
// import (its dry run) succeeded, by its newest record; one whose newest import failed, one with no record and one not
// yet 14 days on stay; a dry run removes nothing; and the folder goes whole, nothing else with it.

import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ImportRecord } from "../cuaExports/round.ts";
import { planShadows, pruneShadows, SITE_HOST_SHADOWS } from "./shadows.ts";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-20T12:00:00+11:00");
const at = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();
const folder = (platform: string, day: string) => join(SITE_HOST_SHADOWS, platform, day);
const record = (path: string, daysAgo: number, ok: boolean): ImportRecord => ({ event: `event-${path}-${daysAgo}`, platform: "instagram", folder: path, at: at(daysAgo), ok, detail: ok ? "shadow, not imported; a dry run of its import: Messages: 3 new" : "shadow: made-up failure" });

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "friend-map-shadows-"));
});
afterEach(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

const make = async (path: string) => {
  await mkdir(join(dataDir, path), { recursive: true });
  await writeFile(join(dataDir, path, "made-up-export.zip"), "made-up bytes");
};

describe("the site host's shadow exports", () => {
  const OLD = folder("instagram", "2026-12-01");
  const RECENT = folder("instagram", "2026-12-15");
  const FAILED = folder("messenger", "2026-11-30");
  const RETRIED = folder("messenger", "2026-12-02");
  const UNKNOWN = folder("discord", "2026-11-20");
  const records = [record(OLD, 15, true), record(RECENT, 5, true), record(FAILED, 20, false), record(RETRIED, 18, true), record(RETRIED, 16, false)];

  it("go 14 days after their import succeeded, by each one's newest record; any other stays, saying why", async () => {
    for (const path of [OLD, RECENT, FAILED, RETRIED, UNKNOWN]) await make(path);
    expect(await planShadows(dataDir, records, NOW)).toEqual([
      { folder: UNKNOWN, stays: "no import of it is on record" },
      { folder: OLD, stays: null },
      { folder: RECENT, stays: "its import ran 5 days ago, of the 14" },
      { folder: FAILED, stays: "its import did not succeed" },
      { folder: RETRIED, stays: "its import did not succeed" },
    ]);
  });

  it("are removed whole only when applied, and only those that go", async () => {
    for (const path of [OLD, RECENT, FAILED, UNKNOWN]) await make(path);
    const lines: string[] = [];
    const dry = await pruneShadows(dataDir, records, { now: NOW, apply: false, log: (line) => lines.push(line) });
    expect(dry.removed).toEqual([]);
    expect(lines).toEqual([`${OLD}: would go (its import succeeded 14 days ago or more)`]);
    expect(existsSync(join(dataDir, OLD))).toBe(true);

    const applied = await pruneShadows(dataDir, records, { now: NOW, apply: true, log: () => {} });
    expect(applied.removed).toEqual([OLD]);
    expect(existsSync(join(dataDir, OLD))).toBe(false);
    expect((await readdir(join(dataDir, SITE_HOST_SHADOWS, "instagram"))).sort()).toEqual(["2026-12-15"]);
    for (const path of [RECENT, FAILED, UNKNOWN]) expect(existsSync(join(dataDir, path, "made-up-export.zip"))).toBe(true);
  });

  it("are none when there is no shadow folder", async () => {
    expect(await planShadows(dataDir, records, NOW)).toEqual([]);
  });
});
