// For the demo's tests of a snapshot (snapshot.test.ts, and shipped/tools/demo/'s of a shipped module's): what a SQLite
// file holds, by its tables' row counts alone, so a test can say a copy is whole without reading a row.

import { DatabaseSync } from "node:sqlite";

/** Each table of the SQLite file `file` with its rows, counted. */
export function tableCounts(file: string): Record<string, number> {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all() as Array<{ name: string }>;
    return Object.fromEntries(tables.map(({ name }) => [name, (db.prepare(`SELECT count(*) AS n FROM "${name}"`).get() as { n: number }).n]));
  } finally {
    db.close();
  }
}
