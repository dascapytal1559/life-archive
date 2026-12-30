// The AI usage module's route (sdk/server.ts's `routes`), answering at the two addresses the Events pages ask, which
// were the core's before the module and are its mounts (module.ts):
//
//   GET USAGE_API?days=                                 -> UsageAnswer: the LLM usage over the last days, T3's records
//                                                         and the warehouse's own count where T3 has none, and each
//                                                         account's weekly limits (usage.ts)
//   GET SESSIONS_API/:event/session?offset=             -> SessionPage: the LLM session an event is in, opened from a
//                                                         row's drawer only when the captain asks for it ("Show the
//                                                         conversation"), a page at a time: from its start for a
//                                                         session, around the turn for a prompt or reply, then any page
//                                                         by its offset
//
// Both addresses and both answers' shapes are the module's wire (../wire.ts), which its page half reads them by too
// (viewer/UsageView.tsx, viewer/Session.tsx). The usage is structure alone, read on the module's database. A session's
// pages are content, read only through the content path (content.ts's readLlmContent), and each page is kept in the
// trail of content reads (the core's, sdk/server.ts's ModuleLive.contentLog) before it is answered, with the surface
// viewer: a read of the session (event-content) from the event it was opened at, every page one more read on that row
// (pages within a few minutes of each other fold into it), so the trail says what was opened and how far it was read.
// One whose copy has left for the NAS is brought back first, which takes some seconds (content.ts's openLlmContent).
// The chat a message is in is friend map's, at CONTENT_API/messages/, the same in every way.
//
// Who may ask is who may ask the viewer's other routes that answer content (Health, Rituals): a Host the door admits,
// the page itself (fromOwnPage), and on the tailnet only the devices its ACL admits.

import type { ServerResponse } from "node:http";
import type { DatabaseSync } from "node:sqlite";
import { Effect } from "effect";
import {
  answering, CONVERSATION_PAGE, ForbiddenError, fromOwnPage, InvalidInputError, type ModuleLive, type ModuleStore, NotFoundError, type Route, sendJson,
  moduleSettings, openNasRestic, UnavailableError,
} from "life-archive/sdk/server.ts";
import { AiUsageSettingsSchema } from "../connectors/llm-sessions/read.ts";
import { SESSIONS_API, USAGE_API, type SessionPage } from "../wire.ts";
import { LLM_APPS } from "./calendar.ts";
import type { FromNas } from "./awayFiles.ts";
import { ContentAwayError, ContentMovedError, openLlmContent } from "./content.ts";
import { sessionPageAt } from "./sessionPage.ts";
import { readUsageAsk, usageAnswer } from "./usage.ts";

type RouteErrors = NotFoundError | InvalidInputError | ForbiddenError | UnavailableError;

/** The paths outside the module's own address its route answers (sdk/server.ts's `mounts`): the usage, and the sessions' pages. */
export const AI_USAGE_MOUNTS = [USAGE_API, SESSIONS_API] as const;

/** The module's route over its context: its database, the archive's folder and the trail of content reads; `nas`, where a conversation that left this Mac comes back from. */
export function aiUsageRoute({ db, folder, contentLog }: ModuleStore & ModuleLive, nas: FromNas = { restic: openNasRestic }): Route<RouteErrors, never> {
  return (req, res) =>
    Effect.gen(function* () {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === USAGE_API) {
        if (req.method !== "GET" && req.method !== "HEAD") return sendJson(res, 405, { error: "the viewer only reads" });
        yield* fromOwnPage(req);
        return sendJson(res, 200, usageAnswer(db, { ...readUsageAsk(url.searchParams), infinitaryWork: moduleSettings("ai-usage", AiUsageSettingsSchema).infinitaryWork }));
      }
      const match = /^\/(\d+)\/session$/.exec(url.pathname.slice(SESSIONS_API.length));
      if (url.pathname.startsWith(`${SESSIONS_API}/`) || url.pathname === SESSIONS_API) {
        if (req.method !== "GET") return sendJson(res, 405, { error: "a conversation is only read" });
        yield* fromOwnPage(req);
        if (match) return yield* session(db, folder, contentLog, nas, Number(match[1]), url, res);
      }
      return yield* new NotFoundError(`no route ${req.method} ${url.pathname}`);
    }).pipe(answering(NotFoundError, InvalidInputError, ForbiddenError, UnavailableError));
}

const session = Effect.fnUntraced(function* (db: DatabaseSync, folder: string, trail: ModuleLive["contentLog"], nas: FromNas, id: number, url: URL, res: ServerResponse) {
  const { sessionEvent, offset, origin, focus } = sessionPageAt(db, id, url);
  const read = (yield* openLlmContent(db, folder, sessionEvent, { nas, page: { offset, limit: CONVERSATION_PAGE, parts: true } }).pipe(
    Effect.mapError((error) => (error instanceof ContentMovedError || error instanceof ContentAwayError ? new UnavailableError(error.message) : new InvalidInputError(error.message))),
  ))!;
  // Kept in the trail before it is answered; while the archive (and its trail with it) is not open, it is not answered.
  try {
    trail.record({ surface: "viewer", reader: null, what: "event-content", scope: { event: sessionEvent, kind: "llm_session", from: id === sessionEvent ? undefined : id } });
  } catch (error) {
    return sendJson(res, 503, { error: (error as Error).message });
  }
  sendJson(res, 200, {
    session: { event: sessionEvent, project: read.session.project, app: LLM_APPS[origin] ?? origin },
    total: read.total,
    offset: read.offset,
    turns: read.turns.map(({ event, role, at, model, images, parts }) => ({ event, role, at, model, images, parts: parts! })),
    focus,
  } satisfies SessionPage);
});
