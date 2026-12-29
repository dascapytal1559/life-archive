// Where a page of a session starts, for the route that answers it (http.ts) and for the static demo, which runs this in
// its page (../demo.ts): so nothing imported here may read the machine as it loads, as the content path's files do
// (transcripts.ts's folders come from the settings), or no page of the demo opens.

import type { DatabaseSync } from "node:sqlite";
import { InvalidInputError, NotFoundError } from "life-archive/sdk/server.ts";
import { turnsInOrder } from "./sessionFiles.ts";

/** How many turns of a session come before the one it is opened at, so a reply is seen after its prompt. */
const TURNS_BEFORE = 2;

/**
 * Where a page of the session event `id` is in starts, as `url` asks (http.ts's top): the session's own event, the turn
 * the page starts at, its app (as its origin names it), and the turn to show first (a prompt or reply asked for with
 * no offset). Throws a route error for an event that is none, or an offset that is not one.
 */
export function sessionPageAt(core: DatabaseSync, id: number, url: URL): { sessionEvent: number; offset: number; origin: string; focus: number | null } {
  const event = core
    .prepare(
      `SELECT e.id, e.origin, e.detail, e.detail_id, t.session_id FROM event e LEFT JOIN llm_turn t ON e.detail = 'llm_turn' AND t.id = e.detail_id
       WHERE e.id = ?`,
    )
    .get(id) as { id: number; origin: string; detail: string; detail_id: number; session_id: number | null } | undefined;
  if (!event) throw new NotFoundError(`there is no event ${id}`);
  if (event.detail !== "llm_session" && event.detail !== "llm_turn") throw new InvalidInputError(`event ${id} is not an LLM's session, prompt or reply`);
  const sessionEvent = event.detail === "llm_session"
    ? id
    : (core.prepare("SELECT id FROM event WHERE detail = 'llm_session' AND detail_id = ?").get(event.session_id) as { id: number }).id;
  const asked = url.searchParams.get("offset");
  if (asked !== null && !/^\d+$/.test(asked)) throw new InvalidInputError(`offset is a whole number, not ${JSON.stringify(asked)}`);
  const at = event.detail === "llm_session" || asked !== null ? 0 : turnsInOrder(core, event.session_id!).indexOf(event.detail_id);
  const offset = asked !== null ? Number(asked) : Math.max(0, at - TURNS_BEFORE);
  return { sessionEvent, offset, origin: event.origin, focus: asked === null && event.detail === "llm_turn" ? id : null };
}
