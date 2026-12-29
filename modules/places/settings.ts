// The places module's own settings, settings.json's `places` (docs/settings.md's "A module's own settings"; the README
// lists them):
//
//   regions  the regions whose places the open places list kept on this Mac holds (server/overture.ts), by id:
//            { "name", "bbox": [west, south, east, north] } in degrees, as the exercise module's maps' regions are
//            written. None by default: `npm run module -- places overture` downloads nothing until one is named.

import { moduleSettings, Schema, type Settings } from "life-archive/sdk/server.ts";
import type { Box } from "./server/overture.ts";
import { PLACES } from "./wire.ts";

const Region = Schema.Struct({
  name: Schema.String,
  bbox: Schema.Tuple([Schema.Number, Schema.Number, Schema.Number, Schema.Number]),
});

/** settings.json's `places`: every key optional, each at its default when left out. */
export const PlacesSettingsSchema = Schema.Struct({
  regions: Schema.optionalKey(Schema.Record(Schema.String, Region)),
});

/** The places module's section of the settings `from` (this process's, unless given). */
export const placesSettings = (from?: Settings): typeof PlacesSettingsSchema.Type => moduleSettings(PLACES, PlacesSettingsSchema, from);

/** Each region named in the settings `from`, by id, with its box; a box that is not one (west past east, south past north, off the globe) is refused. */
export function regionsOf(from?: Settings): Array<{ id: string; name: string; box: Box }> {
  return Object.entries(placesSettings(from).regions ?? {}).map(([id, region]) => {
    const [west, south, east, north] = region.bbox;
    if (!(west >= -180 && east <= 180 && south >= -90 && north <= 90 && west < east && south < north)) throw new Error(`places.regions.${id}'s bbox is [west, south, east, north] in degrees, west before east and south before north`);
    return { id, name: region.name, box: region.bbox };
  });
}
