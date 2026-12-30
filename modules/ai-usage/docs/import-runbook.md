# The AI usage module's import runbook

The steps of each of its connectors, headed by its id, under the way a fresh copy is had.
What every import shares, and the rules for whoever runs one, are in the core's import runbook (`docs/import-runbook.md`).
To take one of its imports back, as that runbook says: the module's database, `data/modules/ai-usage/ai-usage.sqlite`, from `data/backups/<date>T<time>-before-import-<connector>.ai-usage.sqlite`.
Move the word index, `data/modules/ai-usage/words.sqlite`, and its `-wal` and `-shm` files aside with it: it goes by that database's row numbers and is in no backup. Once the server is back, `npm run module -- ai-usage words` makes it again, in about 15 minutes for 18,000 sessions.

## Live: nothing to import

### `llm-sessions`

The captain's conversations with firstmate, for the event index, live: Claude Code's session files (`~/.claude/projects`), each copied into the AI usage module's copies (`data/modules/ai-usage/llm/claude-code/`) and read there, since Claude Code deletes a session file 30 days after it last changed.
The archive's server reads a session within seconds of it changing, and every session again when it starts and each hour (`docs/events.md`, "The event index").
Only the projects in `data/connectors/llm-sessions.json`'s `projects` are read (else `ai-usage.llmSessions.projects` in the settings), and only sessions someone was at: headless runs are left out and counted.
It brings no messages and no people; their text stays in the copies and is read only through `event-content`.

- **Healthy**: `connectors` says `live: connected (watching 1 of 1 folder)`; `events` reaches today.
- **Not connected**: `error` with a reason, or the server's log (`~/Library/Logs/LifeArchive/server.log`, lines `[live] llm-sessions: ...`). `npm run archive -- import llm-sessions` reads every session again by hand, the same way, and is safe while the server runs: one waits for the other.
- **After an upgrade that changes how a prompt or a reply is read or counted** (10 November 2026: agent messages count both ways, a program's own prompts no longer the captain's), run `npm run archive -- import llm-sessions` once. The server's passes read only a session whose copy has grown since it was last read (each copy's bookmark, `docs/events.md`), so a session nobody has touched since keeps its old counts on its past days until the import reads it again; the import does, and the calendar follows. The import takes its own `before-import-llm-sessions` backup first (`data/backups/`, the core's import runbook); check the AI usage row's counts for a past week before and after: `npm run archive -- calendar check` should come back clean.

### `grok-bot`

The captain's conversations with his Grok Bot bots, for the event index, live: the desktop app's cache (`~/Library/Application Support/Grok Bot/sand-client-persistence/`), which keeps only each bot's last 200 entries, so every entry is copied into the AI usage module's copies as it comes (`llm/grok-bot/<bot id>.jsonl`, beside Claude Code's) and read there.
Switch it on once (`npm run archive -- enable grok-bot`), and the archive's server follows it within seconds of a change, as for `llm-sessions`.

- **Healthy**: `connectors` says `live: connected`; `events` has `grok-bot` sessions from today when he has talked to a bot.
- **Not read**: `live: error (... not read: a chat with ...)` means the app changed its cache's format: the archive keeps that chat's entries but reads none of it until its reader learns the change (`modules/ai-usage/connectors/grok-bot/entries.ts`); nothing is guessed. The tallies of `npm run archive -- import grok-bot` say the same.
