// friend map's change log: the core's (sdk/server.ts's Changes) over the archive's tables a changeset logs
// (changeTables.ts), said in friend map's words (changeWords.ts), an undo settling the people it touched through the
// people rules (People.settle). friendMap.ts makes the archive's one; a test makes its own.

import { Changes } from "life-archive/sdk/server.ts";
import { FRIEND_MAP_LOG_TABLES } from "./changeTables.ts";
import { friendMapDescriber } from "./changeWords.ts";
import type { Db } from "./db.ts";
import type { People } from "./people.ts";

/** The change log over the archive `db`, its undos settled by `people`; `afterChange` hears what each changeset changed, once committed. */
export const changeLog = (db: Db, people: People, { afterChange }: { afterChange?: (tables: string[]) => void } = {}): Changes =>
  new Changes(db, { tables: FRIEND_MAP_LOG_TABLES, describe: friendMapDescriber(db, people), afterChange });
