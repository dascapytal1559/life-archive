// The attached links' part of the demo's build (demoRecord.ts), over a folder of the test's own with the module's made-up
// links (fixtures/links.ts) and one kept on an entry the calendar no longer holds: every day the server lists a link
// under is recorded, the gone entry's kept day among them, with the answer the server gives for it.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { addDays, dayKey, type DemoRecorder } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import { writeMadeUpLinks } from "../fixtures/links.ts";
import entryLinksModule from "../module.ts";
import { dayUrl, ENTRY_LINKS_API, type LinksAnswer } from "../wire.ts";
import { recordEntryLinks } from "./demoRecord.ts";
import { LinkStore } from "./store.ts";

const NOW = Date.parse("2026-12-05T01:00:00Z");

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "life-archive-entry-links-demo-"));
  life = await testingLifeArchive(root, entryLinksModule);
  writeMadeUpLinks(life.module.db!, NOW);
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("records the day a link on a gone entry was kept with, as the server lists it there", async () => {
  const kept = addDays(dayKey(NOW), -3);
  life.module.db!
    .prepare("INSERT INTO link (day, entry_module, entry_origin, entry_native_id, url, caption, title, attached_at, attached_by) VALUES (?, 'logbook', 'made-up', 'gone-entry', 'https://example.net/made-up-walk', NULL, NULL, 0, 'testing-data')")
    .run(kept);
  const store = new LinkStore(life.module.db!, life.module.context.calendar);
  const answered = new Map<string, LinksAnswer>();
  const recorder: DemoRecorder = {
    folder: root,
    network: false,
    json: async <T,>(path: string) => {
      const url = new URL(path, "http://archive.invalid");
      expect(url.pathname.startsWith(ENTRY_LINKS_API)).toBe(true);
      const q = url.searchParams;
      const answer: LinksAnswer = { links: url.pathname.endsWith("/day") ? store.ofDay(q.get("day")!) : store.of({ entry: { module: q.get("module")!, origin: q.get("origin")!, nativeId: q.get("native_id")! } }) };
      answered.set(path, answer);
      return answer as T;
    },
    file: async () => false,
  };
  await recordEntryLinks(recorder);
  expect(answered.get(dayUrl(kept))?.links.map((link) => link.url)).toEqual(["https://example.net/made-up-walk"]);
});
