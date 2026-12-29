// The attached photos' part of the static demo's build (docs/demo.md; sdk/server.ts's DemoRecorder), over the made-up
// photos alone (drawn plates, nobody's photograph: fixtures/photos.ts): the photos of each day and of each entry that
// has any, as the server answers them, and each photo's smaller version, kept as a file at its own address, which the
// page's pictures load as they would from the server. Every other day and entry has none, which the module's half in the
// page (../demo.ts) answers itself. The originals are not kept: each carries the EXIF its camera wrote (the made-up ones
// too, for their time taken), which the demo's check refuses in a picture, so the page shows a photo at its smaller
// version in the demo (viewer/AttachedPhotos.tsx). Run over the testing data alone; the picture reads it leaves in the
// trail are the made-up folder's.

import { DatabaseSync } from "node:sqlite";
import { moduleDatabaseFile, type DemoRecorder } from "life-archive/sdk/server.ts";
import { dayUrl, ENTRY_PHOTOS, entryUrl, smallUrl, type PhotosAnswer } from "../wire.ts";
import { ENTRY_PHOTOS_DATABASE } from "./store.ts";

export async function recordEntryPhotos(recorder: DemoRecorder): Promise<void> {
  const db = new DatabaseSync(moduleDatabaseFile(recorder.folder, ENTRY_PHOTOS, ENTRY_PHOTOS_DATABASE), { readOnly: true });
  let photos: Array<{ id: number; day: string; module: string | null; origin: string | null; nativeId: string | null }>;
  try {
    // Facts alone: which photos there are, and what each is attached to.
    photos = db.prepare("SELECT id, day, entry_module AS module, entry_origin AS origin, entry_native_id AS nativeId FROM photo ORDER BY id").all() as typeof photos;
  } finally {
    db.close();
  }
  const entries = new Set(photos.flatMap(({ module, origin, nativeId }) => (module === null ? [] : [entryUrl({ module, origin: origin!, nativeId: nativeId! })])));
  // An entry's photos are its day's as the calendar has the entry now, which its answer says.
  const nowDays = await Promise.all([...entries].map(async (url) => (await recorder.json<PhotosAnswer>(url)).photos.flatMap(({ to }) => ("entry" in to && to.now ? [to.now.day] : []))));
  const days = new Set([...photos.filter(({ module }) => module === null).map(({ day }) => day), ...nowDays.flat()]);
  await Promise.all([...[...days].map((day) => recorder.json(dayUrl(day))), ...photos.map(async ({ id }) => {
    if (!(await recorder.file(smallUrl(id)))) throw new Error(`the attached photos' server had no picture of the made-up photo ${id}`);
  })]);
}
