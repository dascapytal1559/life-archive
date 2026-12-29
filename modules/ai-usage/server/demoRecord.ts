// The AI usage module's part of the static demo's build (sdk/server.ts's `demo`; docs/demo.md): every page of every
// session the made-up database holds, from its start, as the archive's server answers them, so the demo's page
// (demo.ts) answers a session's pages from anywhere in it from these. Its tables are answered live in the page, and
// need nothing recorded.

import { DatabaseSync } from "node:sqlite";
import { CONVERSATION_PAGE, type DemoRecorder } from "life-archive/sdk/server.ts";
import { SESSIONS_API, type SessionPage } from "../wire.ts";
import { aiUsageFile } from "./db.ts";

/** Records every page of every session (see the top). */
export async function recordAgents(recorder: DemoRecorder): Promise<void> {
  const db = new DatabaseSync(aiUsageFile(recorder.folder), { readOnly: true });
  try {
    // Metadata alone: which sessions there are, to ask for each.
    const sessions = db.prepare("SELECT id FROM event WHERE detail = 'llm_session' ORDER BY id").all() as Array<{ id: number }>;
    await Promise.all(sessions.map(async ({ id }) => {
      const first = await recorder.json<SessionPage>(`${SESSIONS_API}/${id}/session?offset=0`);
      for (let offset = CONVERSATION_PAGE; offset < first.total; offset += CONVERSATION_PAGE) await recorder.json(`${SESSIONS_API}/${id}/session?offset=${offset}`);
    }));
  } finally {
    db.close();
  }
}
