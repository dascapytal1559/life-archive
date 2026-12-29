// The places' half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): where an entry with no Where happened,
// answered in the page, as the server answers it (none). The build recorded the made-up entries that have one (module.ts's
// `demo`, server/demoRecord.ts), so a question with a recorded answer is left to it. The demo sets nothing: its page
// draws no editor (viewer/Where.tsx reads IN_DEMO).

import { defineDemo } from "life-archive/sdk/demo.ts";
import { PLACES_API, type WhereAnswer } from "./wire.ts";

export default defineDemo({
  routes: [
    {
      matches: (url) => url.pathname === `${PLACES_API}/entry`,
      answer: async (url, context): Promise<WhereAnswer | undefined> => ((await context.recorded(`${url.pathname}${url.search}`)) ? undefined : { where: null }),
    },
  ],
});
