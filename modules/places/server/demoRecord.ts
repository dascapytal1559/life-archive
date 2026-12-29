// The places' part of the static demo's build (docs/demo.md; sdk/server.ts's DemoRecorder), over the made-up places alone
// (fixtures/places.ts): where each made-up entry that has a Where happened, as the server answers it. Every other entry
// has none, which the module's half in the page (../demo.ts) answers itself; the demo sets nothing, so it asks no lookup.

import { DatabaseSync } from "node:sqlite";
import { moduleDatabaseFile, type DemoRecorder } from "life-archive/sdk/server.ts";
import { entryUrl, PLACES } from "../wire.ts";
import { PLACES_DATABASE } from "./store.ts";

export async function recordPlaces(recorder: DemoRecorder): Promise<void> {
  const db = new DatabaseSync(moduleDatabaseFile(recorder.folder, PLACES, PLACES_DATABASE), { readOnly: true });
  let entries: Array<{ module: string; origin: string; nativeId: string }>;
  try {
    entries = db.prepare("SELECT entry_module AS module, entry_origin AS origin, entry_native_id AS nativeId FROM entry_place ORDER BY set_at").all() as typeof entries;
  } finally {
    db.close();
  }
  await Promise.all(entries.map((entry) => recorder.json(entryUrl(entry))));
}
