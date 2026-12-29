// What the archive holds that each of friend map's connectors first brought, for the Events page's Sources tab
// (sdk/server.ts's ModuleConnectors' `brought`): its messages and its calls, by the connector whose run first brought
// each, the messages first; and the words the tab says them with (`broughtNouns`).

import type { Db } from "./db.ts";

/** The words for one and many of what friend map's connectors bring. */
export const BROUGHT_NOUNS = {
  message: { one: "message", many: "messages" },
  call: { one: "call", many: "calls" },
} as const;

export function broughtChats(db: Db): Array<{ connector: string; kind: string; count: number }> {
  return [
    ...(db.prepare(`SELECT s.connector, 'message' AS kind, count(*) AS count FROM message m JOIN source s ON s.id = m.first_source_id
      WHERE NOT EXISTS (SELECT 1 FROM call c WHERE c.message_id = m.id AND c.first_source_id = s.id) GROUP BY s.connector`).all() as Array<{ connector: string; kind: string; count: number }>),
    ...(db.prepare(`SELECT connector, 'call' AS kind, count(*) AS count FROM (
      SELECT DISTINCT s.connector, c.platform, c.platform_call_id FROM call c JOIN source s ON s.id = c.first_source_id
      UNION ALL SELECT s.connector, v.platform, v.platform_session_id FROM voice_session v JOIN source s ON s.id = v.first_source_id
    ) GROUP BY connector`).all() as Array<{ connector: string; kind: string; count: number }>),
  ];
}
