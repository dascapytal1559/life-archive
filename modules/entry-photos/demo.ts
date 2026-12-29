// The attached photos' half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): the photos of a day or of an
// entry that has none, answered in the page, as the server answers them (none). The build recorded the photos of each day
// and entry that has any, and their smaller versions (module.ts's `demo`, server/demoRecord.ts), so a question with a
// recorded answer is left to it.

import { defineDemo } from "life-archive/sdk/demo.ts";
import { ENTRY_PHOTOS_API, type PhotosAnswer } from "./wire.ts";

const LISTS = new Set([`${ENTRY_PHOTOS_API}/day`, `${ENTRY_PHOTOS_API}/entry`]);

export default defineDemo({
  routes: [
    {
      matches: (url) => LISTS.has(url.pathname),
      answer: async (url, context): Promise<PhotosAnswer | undefined> => ((await context.recorded(`${url.pathname}${url.search}`)) ? undefined : { photos: [] }),
    },
  ],
});
