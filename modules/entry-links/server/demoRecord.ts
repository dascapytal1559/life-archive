// The attached links' part of the static demo's build (docs/demo.md; sdk/server.ts's DemoRecorder), over the made-up
// links alone (fixtures/links.ts): the links of each day and of each entry that has any, as the server answers them,
// an entry's under the day it is on now and the day it was kept with.
// Every other day and entry has none, which the module's half in the page (../demo.ts) answers itself.

import { DatabaseSync } from "node:sqlite";
import { moduleDatabaseFile, type DemoRecorder } from "life-archive/sdk/server.ts";
import { dayUrl, ENTRY_LINKS, entryUrl, type LinksAnswer } from "../wire.ts";
import { ENTRY_LINKS_DATABASE } from "./store.ts";

export async function recordEntryLinks(recorder: DemoRecorder): Promise<void> {
  const db = new DatabaseSync(moduleDatabaseFile(recorder.folder, ENTRY_LINKS, ENTRY_LINKS_DATABASE), { readOnly: true });
  let links: Array<{ day: string; module: string | null; origin: string | null; nativeId: string | null }>;
  try {
    links = db.prepare("SELECT day, entry_module AS module, entry_origin AS origin, entry_native_id AS nativeId FROM link ORDER BY id").all() as typeof links;
  } finally {
    db.close();
  }
  const entries = new Set(links.flatMap(({ module, origin, nativeId }) => (module === null ? [] : [entryUrl({ module, origin: origin!, nativeId: nativeId! })])));
  // An entry's links are its day's as the calendar has the entry now, which its answer says, or, once the entry is gone,
  // the day they were kept with.
  const nowDays = await Promise.all([...entries].map(async (url) => (await recorder.json<LinksAnswer>(url)).links.flatMap(({ to }) => ("entry" in to && to.now ? [to.now.day] : []))));
  const days = new Set([...links.map(({ day }) => day), ...nowDays.flat()]);
  await Promise.all([...days].map((day) => recorder.json(dayUrl(day))));
}
