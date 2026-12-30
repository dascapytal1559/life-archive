// Where a path an agent gives the server to copy a file in from (a photo to attach, a document to file) really leads,
// and whether it is a place of the sensitive tier (server/privacy/policy.ts) on this computer, which no agent copies from: the
// archive's own folder (with the rest of its volume, when it is on a locked one), a Photos library (his camera roll: a
// photo of it reaches an agent only through the photos module's content tool, by the photo ids he approved), the Mac's own
// messages (~/Library/Messages), the iPhone backup Finder keeps (~/Library/Application Support/MobileSync/Backup, or the
// disk it links to) and the bridge rig's data (~/.local/share/friend-map-bridge-lab).
// A place is judged by where the path really leads, links followed (a missing file by its nearest folder there is), and
// without case, as macOS's disks compare names; one refusal says it, the same whether a file is there or not.

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { expandHome } from "../connectors/lines.ts";
import { archiveVolume } from "../dataHome.ts";

/** Where `path` really leads: its own real path, else its nearest folder's that there is with the rest of it after. */
function realOrNearest(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(realOrNearest(parent), basename(path));
  }
}

/** The sensitive tier's folders on this computer, as their real paths, the archive's folder `dataDir` among them. */
function privateFolders(dataDir: string): string[] {
  const home = homedir();
  const volume = archiveVolume();
  return [
    resolve(dataDir),
    // Its logs, temporary files and sign-ins, beside the folder on a locked volume.
    ...(volume ? [volume.root] : []),
    join(home, "Library", "Messages"),
    join(home, "Library", "Application Support", "MobileSync", "Backup"),
    join(home, ".local", "share", "friend-map-bridge-lab"),
  ].map(realOrNearest);
}

const within = (path: string, folder: string): boolean => {
  const [p, f] = [path.toLowerCase(), folder.toLowerCase()];
  return p === f || p.startsWith(f.endsWith(sep) ? f : `${f}${sep}`);
};

/**
 * Where the path an agent gave (`given`, "~/" read as the home folder) really leads, to copy a file in from: `real`, its
 * real path (a file may be there or not), or `refused`, said to the agent as it is, when it is no full path or leads
 * into a place of the sensitive tier (the archive's folder `dataDir`, a Photos library, his camera roll, the Mac's messages, the iPhone backup or
 * the bridge rig's data), with the same words whether a file is there or not.
 */
export function agentGivenPath(given: string, dataDir: string): { readonly real: string } | { readonly refused: string } {
  const full = expandHome(given);
  if (!isAbsolute(full)) return { refused: `give its full path on this computer, not ${given}` };
  const real = realOrNearest(resolve(full));
  if (/\.photoslibrary(\/|\\|$)/i.test(real) || privateFolders(dataDir).some((folder) => within(real, folder))) {
    return { refused: `${given} is in a private place (the archive's own folder, a Photos library, his camera roll, the Mac's messages, an iPhone backup or the bridge rig's data), which no agent copies from; ask the owner for the file itself, or, for a photo of his library he approved, see it by its id (photos_pictures_content)` };
  }
  return { real };
}
