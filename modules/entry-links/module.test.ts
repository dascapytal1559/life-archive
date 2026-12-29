// The attached links' own test: the module loads as the server loads it, writes its made-up links into its database,
// pushes nothing into the calendar, and names everything another module could meet by its id; its tools are a read of
// facts, every key's, and two writes, and its privacy lines are open but the caption, which is held back from anything public.
// And an erased entry's links go with it.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import type { CalendarRow } from "life-archive/sdk/server.ts";
import { testingLifeArchive, type TestingLifeArchive } from "life-archive/sdk/testing.ts";
import entryLinksModule from "./module.ts";
import { LinkStore } from "./server/store.ts";
import { ENTRY_LINKS } from "./wire.ts";

let root: string;
let life: TestingLifeArchive;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), `${ENTRY_LINKS}-`));
  life = await testingLifeArchive(root, entryLinksModule);
  await entryLinksModule.fixtures!.write(root, { folder: root, db: life.module.db! });
  life.archive.calendar.rebuild();
});

afterEach(async () => {
  life.close();
  await rm(root, { recursive: true, force: true });
});

it("keeps its made-up links in its database and pushes nothing into the calendar", () => {
  expect(new LinkStore(life.module.db!, life.module.context.calendar).count()).toBe(2);
  expect(life.archive.calendar.sink.rowsOf(ENTRY_LINKS)).toEqual([]);
});

it("names everything another module could meet by its own id, and its tools by what they do", () => {
  expect(entryLinksModule.database?.file).toBe(`${ENTRY_LINKS}.sqlite`);
  const tools = life.module.answers.agents!.tools;
  expect(tools.map((tool) => [tool.name, tool.access])).toEqual([["entry_links_attach", "write"], ["entry_links_list", "facts"], ["entry_links_remove", "write"]]);
  expect(entryLinksModule.tabs ?? []).toEqual([]);
  expect(entryLinksModule.calendar ?? []).toEqual([]);
});

it("keeps a link open but its caption, his own words, held back; nothing sensitive or personal", () => {
  expect(entryLinksModule.privacy?.sensitive ?? []).toEqual([]);
  expect(entryLinksModule.privacy?.personal ?? []).toEqual([]);
  expect(entryLinksModule.privacy?.heldBack?.join(" ")).toContain("`link.caption`");
  expect(entryLinksModule.privacy?.open?.join(" ")).toContain("but their captions: each link's number, its web address");
});

// The follow-up to the erased entry's place (places' module.test.ts): media gives an erased film's number to the next
// film logged, which showed the erased one's links. The captain's answer of 22 December 2026: an erased entry's links
// are deleted with it, as its photos and place are.
it("deletes an erased entry's links with it, and keeps the day's own", () => {
  const { calendar } = life.module.context;
  const day = "2026-12-04";
  const film: CalendarRow = {
    module: ENTRY_LINKS, origin: "made-up-films", nativeId: "watch/7", shape: "moment", kind: "film", subkind: null, at: Date.parse("2026-12-04T09:00:00Z"), atEnd: null, day,
    self: true, direction: null, size: null, hasContent: false, people: [], facts: {}, summary: null,
  };
  const entry = { module: film.module, origin: film.origin, nativeId: film.nativeId };
  const store = new LinkStore(life.module.db!, calendar);
  const url = "https://www.example.com/made-up-lighthouse-trailer";
  calendar.push([film]);
  store.attach({ entry }, day, [{ url, caption: "the trailer", title: null }], "made-up-agent", 1);
  const [onDay] = store.attach({ day }, day, [{ url, caption: "watch again", title: null }], "made-up-agent", 2);

  calendar.forget([entry]);
  calendar.push([{ ...film, at: film.at + 3_600_000 }]);
  expect(store.of({ entry })).toEqual([]);
  expect(store.ofDay(day).filter((link) => "entry" in link.to)).toEqual([]);
  expect(store.of({ day }).map((link) => link.id)).toContain(onDay!.link.id);
  expect(life.module.db!.prepare("SELECT count(*) AS n FROM link WHERE caption = 'the trailer'").get()).toEqual({ n: 0 });
});
