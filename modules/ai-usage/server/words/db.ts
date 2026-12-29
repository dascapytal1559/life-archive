// The word index's database, words.sqlite in modules/ai-usage/ of the archive's folder, beside ai-usage.sqlite and
// apart from it, so that file stays "never a word of a message": what was said in each turn of the event index (a
// prompt's text and a reply's, never a tool's call or output, credentials stripped: secrets.ts), one row a turn, keyed
// to the turn's row in ai-usage.sqlite (llm_turn.id), with what a search filters and answers by beside it, and SQLite's
// full-text index over the words (FTS5, its words stemmed: "cots" finds "cot"). It is worked out from the
// conversations' copies and the calls' words (calls.sqlite) by sync.ts and can be thrown away and made
// again from them at any time (`npm run module -- ai-usage words --again`), so the NAS backup leaves it out (module.ts's `backup`).
//
//   said         one row a turn: its event, the session it is in and where, the project it ran in, when, its order in
//                its session (sync.ts's IndexTurn says by what), the prompt a reply answers (`pair`), and its words, or why they
//                are not there (`unread`: a turn whose copy is not as it was indexed, a subagent's, or one that may
//                quote the owner's messages with other people, sensitive (chatReads.ts), the last two left out for good);
//                `native`, `size`, `at`, `file` and `position` are the turn as it was read, which sync.ts compares with
//                the event index to know what to read again. A stretch of one side's words on a call with Infinitary's
//                first mate has a row too, though the event index has no such turn (calls.ts says how it is numbered)
//   call         the calls those stretches are of, by the number they have as sessions, and each as it was read
//   said_words   the full-text index over said.text (external content: it keeps the words' index, said keeps the words)
//   meta         `rules`, what its rows were stripped and left out by (RULES), and `whole`, whether every session was read
//                since: an index of other rules is emptied, its file rewritten, as it is opened, so no row of theirs is
//                ever answered, and the next full sync reads every turn again. Words taken out are overwritten in the
//                file (secure_delete, the full-text index's own too), never left in it.

import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { getMeta, moduleFolder, openModuleDatabase, setMeta, transaction, type ModuleDatabase } from "life-archive/sdk/server.ts";
import { AI_USAGE } from "../folders.ts";

/** The word index's file, in modules/ai-usage/ of the archive's folder. */
export const WORDS_DB = "words.sqlite";

/** The rules the rows are kept by: raised with every change to what is stripped (secrets.ts) or left out (chatReads.ts, sync.ts). */
export const RULES = 5;

const REMOVED = `
  CREATE TRIGGER said_removed AFTER DELETE ON said WHEN old.text IS NOT NULL BEGIN
    INSERT INTO said_words (said_words, rowid, text) VALUES ('delete', old.turn, old.text);
  END;
`;

/** Each moves the schema one version forward. The index is made again from the copies at will, so a step may empty it. */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE said (
      turn INTEGER PRIMARY KEY,                  -- llm_turn.id in ai-usage.sqlite
      event INTEGER NOT NULL UNIQUE,             -- its event there
      native TEXT NOT NULL,                      -- its event's native_id, as read
      size INTEGER,                              -- its event's size (characters), as read
      session INTEGER NOT NULL,                  -- llm_session.id
      session_event INTEGER NOT NULL,            -- the session's event
      origin TEXT NOT NULL,                      -- claude-code, grok-bot, codex, grok-cli, pi
      project TEXT NOT NULL,                     -- the folder the session ran in
      file TEXT NOT NULL,                        -- the session's file as the index named it when it was read
      role TEXT NOT NULL CHECK (role IN ('prompt', 'reply')),
      pair INTEGER,                              -- a reply: the event of the prompt it answers
      at INTEGER NOT NULL,                       -- when, ms since the epoch
      position INTEGER NOT NULL,                 -- its order in its session
      text TEXT,                                 -- what was said, its credentials stripped; NULL when it was not read
      unread TEXT,                               -- why not
      CHECK ((text IS NULL) <> (unread IS NULL))
    );
  CREATE INDEX said_session ON said(session, position);
  CREATE INDEX said_project ON said(project, at);
  CREATE INDEX said_pair ON said(pair) WHERE pair IS NOT NULL;
  CREATE VIRTUAL TABLE said_words USING fts5(text, content = 'said', content_rowid = 'turn', tokenize = 'porter unicode61 remove_diacritics 2');
  CREATE TRIGGER said_added AFTER INSERT ON said WHEN new.text IS NOT NULL BEGIN
    INSERT INTO said_words (rowid, text) VALUES (new.turn, new.text);
  END;
  ${REMOVED}`,
  // What is taken out of the full-text index is overwritten in it, not only marked gone.
  `
  INSERT INTO said_words (said_words, rank) VALUES ('secure-delete', 1);
  `,
  `
  CREATE TABLE call (
      session INTEGER PRIMARY KEY,               -- said.session
      call_id TEXT NOT NULL,                     -- Infinitary's
      started_at INTEGER NOT NULL,
      gone_at INTEGER,                           -- when it was found deleted in Infinitary
      revision INTEGER NOT NULL                  -- calls.sqlite's, as read
    );
  `,
];

/** The word index as a database the module opens itself (not the one the core opens for it: db.ts's). */
export const WORDS_DATABASE: ModuleDatabase = { file: WORDS_DB, migrations: MIGRATIONS };

/** Where the word index is in the archive's folder `folder`. */
export const wordsFile = (folder: string): string => join(moduleFolder(folder, AI_USAGE), WORDS_DB);

/** Opens the word index at `file`, made if need be and its schema brought up to date (WAL, as the module's database is); one kept by other rules than these is emptied. */
export function openWords(file: string): DatabaseSync {
  const { db } = openModuleDatabase(file, WORDS_DATABASE);
  try {
    db.exec("PRAGMA secure_delete = ON");
    if (getMeta(db, "rules") !== String(RULES)) {
      transaction(db, () => {
        db.exec(`DROP TRIGGER said_removed; INSERT INTO said_words (said_words) VALUES ('delete-all'); DELETE FROM said; DELETE FROM call; ${REMOVED} DELETE FROM meta WHERE key = 'whole'`);
      });
      // What rows taken out before left in the file goes too.
      db.exec("VACUUM; PRAGMA wal_checkpoint(TRUNCATE)");
      setMeta(db, "rules", String(RULES));
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Whether every session's words have been read since the rules last changed. */
export const isWhole = (words: DatabaseSync): boolean => getMeta(words, "whole") === "1";

/** Keeps that every session's words have been read. */
export const setWhole = (words: DatabaseSync): void => setMeta(words, "whole", "1");

/** Runs `use` on the word index of the archive's folder `folder`, opened for it and closed after. */
export function withWords<T>(folder: string, use: (words: DatabaseSync) => T): T {
  const words = openWords(wordsFile(folder));
  try {
    return use(words);
  } finally {
    words.close();
  }
}
