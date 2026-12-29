// The life archive's server: the only process that opens the archive. It answers the archive's routes (/api/archive/...,
// server/archive/http.ts) on this Mac alone, runs the live connectors, Codex for the Query bar's Generate, and prunes
// the backups at start. It also serves the archive's own viewer
// at /life-archive/ (the page in viewer/, through Vite; its read API in server/viewer/, and the Medical record page's results
// at /life-archive/api/m/health, modules/health/server/http.ts), which Tailscale Serve mounts on the tailnet, as it never
// mounts /api/archive/.
//
//   npm start  ->  http://127.0.0.1:4650/api/archive/... and http://127.0.0.1:4650/life-archive/
//                  (launchd's local.life-archive keeps it running)
//
// LIFE_ARCHIVE_URL (the environment or .env.local; dataHome.ts) says where it answers: its port is the one taken, on
// this Mac's loopback alone. The archive's folder is LIFE_ARCHIVE_DATA (dataHome.ts); with none named it refuses before
// it starts (onArchiveFolder.ts). It admits localhost and the names in LIFE_ARCHIVE_ALLOWED_HOSTS, so its pages opened
// on the tailnet through Tailscale Serve reach it, and a DNS-rebinding page does not.
//
// What it opens and runs is one Layer (serverLayer.ts), built into one ManagedRuntime: the archive's folder and
// settings (the sections that moved written back, unless it was asked to start without modules, when it
// loads no module and writes nothing of its own as it starts but an older settings.json's `pages` key, written once by
// whatever reads the settings first, pagesUpgrade.ts: manager/coreOnly.ts), the modules, the backups' prune, the
// open archive, the AI service, the viewer's connections, the HTTP server with Vite, then the live connectors. SIGINT and SIGTERM dispose the runtime, which closes them in the reverse order: the live
// connectors stopped and their lock let go, the server closed, Codex stopped, and the archive closed last.

import "./onPinnedNode.ts";
import "./onArchiveFolder.ts";
import "./onSettings.ts";
import { ManagedRuntime } from "effect";
import { CouldNotListen, serverLayer } from "./serverLayer.ts";
import { SettingsProblem } from "./settings.ts";

const server = ManagedRuntime.make(serverLayer);

let stopping: Promise<void> | null = null;
/** Closes everything the server opened, in the reverse order, then exits with `code`. */
const stop = (code: number) => (stopping ??= server.dispose().finally(() => process.exit(code)));
// Kept for the whole run, not once: Vite loads signal-exit, which sends a signal again to a process that has no other
// listener for it, and so would end this one while it stops. A second signal while it stops ends it at once.
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => (stopping ? process.exit(1) : void stop(0)));

try {
  await server.context();
} catch (error) {
  // Not listening (the port taken, say) is said where it happens; a wrong setting in its own words; anything else is a bug, said here.
  if (error instanceof SettingsProblem) console.error(error.message);
  else if (!(error instanceof CouldNotListen)) console.error("The archive's server could not start:", error);
  await stop(1);
}
