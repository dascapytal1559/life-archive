// The AI usage module's half of the static demo (sdk/demo.ts's defineDemo; docs/demo.md): its four tables, as the Events
// page's Tables opens them (the same list as module.ts's; the LLM table reads the calendar, the warehouse's three the
// module's own database as the build copied it), its answers for its calendar rows, and two routes answered live in
// the page: the AI usage page's, the server's own code (server/usage.ts's usageAnswer) over the made-up database, so every
// range answers as the server does; and a session's pages, where a page starts the server's own code
// (server/sessionPage.ts's sessionPageAt) over the made-up database, and its turns from the session's pages the server
// recorded as the demo was built (server/demoRecord.ts: the session's words are in its files, which the page does not
// read).

import { defineDemo, type DemoContext } from "life-archive/sdk/demo.ts";
import { CONVERSATION_PAGE } from "life-archive/sdk/server.ts";
import { agentsOwner } from "./server/calendar.ts";
import { AI_USAGE_DB } from "./server/db.ts";
import { AI_USAGE } from "./server/folders.ts";
import { sessionPageAt } from "./server/sessionPage.ts";
import { AI_USAGE_TABS } from "./server/tabs/tabs.ts";
import { readUsageAsk, usageAnswer } from "./server/usage.ts";
import { SESSIONS_API, USAGE_API, type SessionPage } from "./wire.ts";

const DATABASE = `modules/${AI_USAGE}/${AI_USAGE_DB}`;

/** A session's recorded page at `offset` (a multiple of CONVERSATION_PAGE), as the server answered it. */
async function recordedPage(context: DemoContext, event: number, offset: number): Promise<SessionPage> {
  const kept = await context.recorded(`${SESSIONS_API}/${event}/session?offset=${offset}`);
  if (kept === null || kept.status !== 200) throw new Error(`the demo has no page of session ${event} at ${offset}`);
  return kept.body as SessionPage;
}

export default defineDemo({
  tabs: AI_USAGE_TABS,
  tablesRead: async (context) => (await context.database(DATABASE)).sync,
  owner: async (context) => agentsOwner((await context.database(DATABASE)).sync),
  routes: [
    {
      matches: (url) => url.pathname === USAGE_API,
      answer: async (url, context) => usageAnswer((await context.database(DATABASE)).sync, readUsageAsk(url.searchParams)),
    },
    {
      matches: (url) => /^\/\d+\/session$/.test(url.pathname.slice(SESSIONS_API.length)) && url.pathname.startsWith(`${SESSIONS_API}/`),
      answer: async (url, context) => {
        const db = (await context.database(DATABASE)).sync;
        const { sessionEvent, offset, focus } = sessionPageAt(db, Number(url.pathname.split("/").at(-2)), url);
        const first = Math.floor(offset / CONVERSATION_PAGE) * CONVERSATION_PAGE;
        const pages = [await recordedPage(context, sessionEvent, first)];
        if (offset > first && first + CONVERSATION_PAGE < pages[0].total) pages.push(await recordedPage(context, sessionEvent, first + CONVERSATION_PAGE));
        const turns = pages.flatMap((page) => page.turns).slice(offset - first, offset - first + CONVERSATION_PAGE);
        return { session: pages[0].session, total: pages[0].total, offset, turns, focus } satisfies SessionPage;
      },
    },
  ],
});
