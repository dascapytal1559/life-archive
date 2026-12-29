// A made-up module, written by its id into a checkout's modules/ for a test of a private module
// (privateModule.test.ts): a made-up pond whose fish are fed, with all a demo shows of a module, each name in it made
// from its id (its database, its table and calendar kind, its row kind, its tab), so two written side by side are two
// modules that share nothing: a database with one table, its rows in the calendar, a table on the Events page's
// Tables, a kind on the Events calendar in both halves, a tab on Events, made-up data and its part of the demo.
// Written as text rather than kept as files, as it lives under no modules/ until a test puts it there.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Each file of the made-up module `id`, by its path in the module's folder; `says` is what its tab says. */
function filesOf(id: string, says: string): Record<string, string> {
  const label = `${id[0]!.toUpperCase()}${id.slice(1)}`;
  const rowKind = `${id.replaceAll("-", "_")}_feeding`;
  return {
    "package.json": `${JSON.stringify({ name: `life-archive-${id}`, private: true, version: "0.0.0", type: "module", lifeArchive: { sdk: ">=5.7.0", mark: "unfinished", name: label, tracks: `Each time the ${id}'s fish were fed.`, pages: [] } }, null, 2)}\n`,
    "module.ts": `// The made-up ${id}'s server half: its database, its calendar rows, its table, its calendar kind and its made-up data.
import { defineModule } from "../../sdk/server.ts";
import { FEEDINGS } from "./calendarKind.ts";
import { DATABASE, TAB, events, feed } from "./server/store.ts";
import { addDays, dayKey } from "../../sdk/server.ts";

export default defineModule({
  id: ${JSON.stringify(id)},
  database: DATABASE,
  events: ({ db }) => events(db),
  tabs: [TAB],
  calendar: [FEEDINGS],
  fixtures: {
    what: "a few made-up feedings of a made-up ${id}",
    write: async (_dataDir, { db }) => {
      const today = dayKey(Date.now());
      feed(db, addDays(today, -1), "08:00", 5);
      feed(db, addDays(today, -2), "18:30", 4);
    },
  },
  privacy: { open: ["the made-up ${id}'s feedings: each day, time and how many grams"] },
});
`,
    "server/store.ts": `// The made-up ${id}'s store: each feeding of its fish, a moment of the calendar and a row of its table.
import type { DatabaseSync } from "node:sqlite";
import { dayKey, sourceTab, wallClock, type CalendarRow, type ModuleDatabase, type ModuleEvents, type SourceRow } from "../../../sdk/server.ts";

export const DATABASE: ModuleDatabase = {
  file: ${JSON.stringify(`${id}.sqlite`)},
  migrations: ["CREATE TABLE feeding (id INTEGER PRIMARY KEY, day TEXT NOT NULL, time TEXT NOT NULL, grams REAL)"],
};

export function feed(db: DatabaseSync, day: string, time: string, grams: number): void {
  db.prepare("INSERT INTO feeding (day, time, grams) VALUES (?, ?, ?)").run(day, time, grams);
}

function row(feeding: { id: number; day: string; time: string; grams: number }): CalendarRow {
  const at = wallClock(feeding.day, feeding.time);
  return {
    module: ${JSON.stringify(id)}, origin: ${JSON.stringify(id)}, nativeId: \`feeding/\${feeding.id}\`, shape: "moment", kind: ${JSON.stringify(rowKind)}, subkind: null, at, atEnd: null, day: dayKey(at),
    self: true, direction: null, size: null, hasContent: false, people: [], facts: { grams: feeding.grams }, summary: null,
  };
}

export function events(db: DatabaseSync): ModuleEvents {
  return {
    labelPeople: () => ({}),
    detail: () => null,
    rows: () => (db.prepare("SELECT id, day, time, grams FROM feeding ORDER BY id").all() as unknown as Array<{ id: number; day: string; time: string; grams: number }>).map(row),
  };
}

export const TAB = sourceTab({
  kind: ${JSON.stringify(id)},
  label: ${JSON.stringify(label)},
  noun: ["feeding", "feedings"],
  module: ${JSON.stringify(id)},
  columns: [
    { key: "when", label: "When", kind: "time", width: 175, sortable: true },
    { key: "grams", label: "Grams", kind: "text", width: 90, numeric: true },
  ],
  sort: "when",
  splits: [],
  sorts: { when: "at" },
  source: "SELECT e.id, e.origin, e.native_id, e.kind, e.at, e.day, e.facts ->> '$.grams' AS grams FROM event e WHERE e.kind = '${rowKind}'",
  filters: [],
  measures: [{ key: "feedings", label: "Feedings", unit: "count", expr: "count(r.id)" }],
  row: (raw: SourceRow) => ({ id: String(raw.id), cells: { when: raw.at, grams: raw.grams === null ? null : String(raw.grams) } }),
});
`,
    "calendarKind.ts": `// The made-up ${id}'s kind on the Events calendar, which both its halves declare.
import { cardOf, textCell, type CalendarKind } from "../../sdk/calendar.ts";

export const FEEDINGS: CalendarKind = {
  kind: ${JSON.stringify(id)},
  label: ${JSON.stringify(label)},
  one: "feeding",
  many: "feedings",
  icon: "file",
  cards: {
    of: (rows) => rows.map((row) => cardOf(${JSON.stringify(id)}, row, Number(row.cells.when), 0, null, "Fed the fish", textCell(row.cells.grams))),
    dated: true,
    year: { measure: "feedings" },
  },
};
`,
    "viewer.tsx": `// The made-up ${id}'s page half: a tab on the Events page, and its calendar kind.
import { Card, defineViewer } from "../../sdk/viewer.ts";
import { FEEDINGS } from "./calendarKind.ts";

export default defineViewer({
  aspects: [],
  views: [{ key: ${JSON.stringify(id)}, label: ${JSON.stringify(label)}, aspects: ["events"], section: ${JSON.stringify(id)}, blurb: "The made-up feedings.", component: () => <Card title=${JSON.stringify(label)}>{${JSON.stringify(says)}}</Card> }],
  calendar: [FEEDINGS],
});
`,
    "demo.ts": `// The made-up ${id}'s part of the demo: its table, and its answers for its calendar rows.
import { defineDemo } from "../../sdk/demo.ts";
import { DATABASE, TAB, events } from "./server/store.ts";

export default defineDemo({
  tabs: [TAB],
  owner: async (context) => events((await context.database(\`modules/${id}/\${DATABASE.file}\`)).sync),
});
`,
  };
}

/** Writes the made-up module `id` into `modules` (a checkout's modules/ folder), as a folder of its own, its tab saying `says`. */
export function writeMadeUpModule(modules: string, id: string, says = "Each feeding is on the calendar."): void {
  for (const [path, text] of Object.entries(filesOf(id, says))) {
    const file = join(modules, id, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}
