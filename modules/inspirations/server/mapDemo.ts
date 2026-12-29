// What the static demo keeps of the Map tab (module.ts's demo; docs/demo.md): the map of each set, as the server makes
// it over the made-up data, and every picture that map can ask for (viewer/mapPictures.ts): each of its atlas pages,
// and each pictured item's close-up. The demo keeps a file at its path alone, without its query, so one picture stands
// at each address: an item's close-up, which the canvas asks for, answers its tile size too, which only the search's
// hits ask for. The made-up set has no pictures, so it asks for none.

import type { DemoRecorder } from "life-archive/sdk/server.ts";
import { atlasUrl, MAP_API, MAP_SETS, type MapAnswer, type MapSet, thumbUrl } from "../mapWire.ts";

/** Keeps `path`, a picture the map names; throws when the server has none there (the map would ask, and the demo could not answer). */
async function keep(recorder: Pick<DemoRecorder, "file">, path: string): Promise<void> {
  if (!(await recorder.file(path))) throw new Error(`the map names ${path}, which the server did not answer`);
}

/** Records the map of `set` and every picture it names. */
async function recordSet(recorder: Pick<DemoRecorder, "json" | "file">, set: MapSet): Promise<void> {
  const answer = await recorder.json<MapAnswer>(`${MAP_API}?set=${set}`);
  await Promise.all([
    ...(answer.atlas?.pages ?? []).map((key, page) => keep(recorder, atlasUrl(set, page, key))),
    ...answer.points.flatMap((point) => (point.thumb === null ? [] : [keep(recorder, thumbUrl(set, point.item, point.thumb))])),
  ]);
}

/** Records the Map tab's maps and pictures for the demo (see the top). */
export async function recordMap(recorder: Pick<DemoRecorder, "json" | "file">): Promise<void> {
  await Promise.all(MAP_SETS.map((set) => recordSet(recorder, set)));
}
