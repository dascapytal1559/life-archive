// A connectors' host over an archive a test built by hand (openArchive): friend map's connectors registered in a
// ledger of the archive's own, their events checked by friend map's own kinds' checks (events.ts) and their imports
// applied by the module's writer (server/write.ts) to `db`, as the core's host runs them for the module, the core's
// database (the live bridges' lock) in memory. Nothing is pushed into a calendar, and no rules run (what must hold
// before an import, beforeImport.ts, is still checked): what a test of the importing alone needs.

import { ConnectorHost, loadRegistry, openCore } from "life-archive/sdk/testing.ts";
import { CONNECTORS } from "../connectors/connectors.ts";
import { FRIEND_MAP_KINDS, type ImportedEvent } from "../events.ts";
import { mediaFolder } from "../mediaStore.ts";
import { keepAttachedFiles } from "../server/mediaIntake.ts";
import type { ChatCounts } from "../server/counts.ts";
import type { Db } from "../server/db.ts";
import { beforeImport } from "../server/beforeImport.ts";
import { applyChats, chatsHeld } from "../server/write.ts";

/**
 * The host over `db`, the archive in `dataDir`: friend map's connectors, or, given `registry` (a test's made-up
 * connectors), those, each in friend map's ledger as a module's are. Its own spool, media and copies folders beside,
 * when given (`options`), as the host takes them.
 */
export async function chatHost(db: Db, dataDir: string, registry?: Awaited<ReturnType<typeof loadRegistry>>, options: Partial<ConstructorParameters<typeof ConnectorHost<ChatCounts>>[0]> = {}): Promise<ConnectorHost<ChatCounts>> {
  const entries = (registry ?? CONNECTORS.map(({ manifest, main }) => ({ id: manifest.id, main, manifest, loadError: null }))).map((entry) => ({ ...entry, ledger: "friend-map" }));
  const ledger = {
    db,
    kinds: FRIEND_MAP_KINDS,
    mediaFolder: () => mediaFolder(dataDir),
    keepFiles: async (events: Iterable<unknown>, source: { platform: string; folder: string }) => void (await keepAttachedFiles(events as Iterable<ImportedEvent>, db, source)),
    alreadyHeld: (source: Parameters<typeof chatsHeld>[1]) => chatsHeld(db, source),
    apply: (events: Parameters<typeof applyChats>[0], source: Parameters<typeof applyChats>[2]) => applyChats(events, db, source, () => {}),
    before: (connector: string) => beforeImport(connector, db),
  };
  return new ConnectorHost<ChatCounts>({ db: openCore(":memory:"), dataDir, registry: entries, ledgers: new Map([["friend-map", ledger]]), ...options });
}
