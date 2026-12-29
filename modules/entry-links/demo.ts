// The attached links' half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): the links of a day or of an
// entry that has none, answered in the page, as the server answers them (none). The build recorded the links of each day
// and entry that has any (module.ts's `demo`, server/demoRecord.ts), so a question with a recorded answer is left to it.

import { defineDemo } from "life-archive/sdk/demo.ts";
import { ENTRY_LINKS_API, type LinksAnswer } from "./wire.ts";

const LISTS = new Set([`${ENTRY_LINKS_API}/day`, `${ENTRY_LINKS_API}/entry`]);

export default defineDemo({
  routes: [
    {
      matches: (url) => LISTS.has(url.pathname),
      answer: async (url, context): Promise<LinksAnswer | undefined> => ((await context.recorded(`${url.pathname}${url.search}`)) ? undefined : { links: [] }),
    },
  ],
});
