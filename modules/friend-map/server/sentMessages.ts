// When the captain sent a message, for another module (services.ts's SentMessages): the times of his own messages over
// some spans, from any account of his, whichever person it stands under. It reads no message's row, only the index on
// time (db.ts's message_time, which holds the sender and the type), so it opens no word of a chat and stays quick over
// years of them.

import { Effect, Layer } from "life-archive/sdk/server.ts";
import { SentMessages } from "../services.ts";
import type { Db } from "./db.ts";

/** The message types that are not him writing or sending something: a call's line in a chat, and the app's own notices. */
const NOT_SENT = ["call", "system"];

/** When (ms) he sent each message within `spans`, oldest first. */
export function sentWithin(db: Db, spans: ReadonlyArray<{ readonly from: number; readonly to: number }>): number[] {
  const rows = db
    .prepare(
      `SELECT m.sent_at AS at FROM json_each(?) AS span CROSS JOIN message m
       WHERE m.sent_at >= span.value ->> 0 AND m.sent_at < span.value ->> 1 AND m.type NOT IN (SELECT value FROM json_each(?))
         AND m.sender_account_id IN (SELECT ip.id FROM import_person ip LEFT JOIN person p ON p.id = ip.person_id WHERE ip.is_self = 1 OR p.is_self = 1)
       ORDER BY m.sent_at`,
    )
    .all(JSON.stringify(spans.map(({ from, to }) => [from, to])), JSON.stringify(NOT_SENT)) as Array<{ at: number }>;
  return rows.map((row) => row.at);
}

/** The service over the archive `db`. */
export const sentMessagesLayer = (db: Db): Layer.Layer<SentMessages> => Layer.succeed(SentMessages, { within: (spans) => Effect.sync(() => sentWithin(db, spans)) });
