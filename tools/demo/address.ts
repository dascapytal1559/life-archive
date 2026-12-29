// Where the demo serves what the archive's server serves (docs/demo.md): at its site's root, never under /life-archive.
// The build runs beside the server, whose addresses are ARCHIVE_BASE's (viewer/wire.ts), and keeps each it records,
// builds or writes a rule for at the demo's instead; the pages it builds work theirs out themselves, told their base.

import { ARCHIVE_BASE, DEMO_BASE } from "../../viewer/wire.ts";

/**
 * An address of the archive's server (under ARCHIVE_BASE: a route, a module's page, a place in the console) as the demo
 * serves it, under its site's root instead (DEMO_BASE): /life-archive/pages/friend-map is /pages/friend-map, and
 * /life-archive itself the root, /. Anything else is not the archive's, and is as it was. The build works out every
 * address the demo serves with this, as it runs beside the server, whose own are ARCHIVE_BASE's.
 */
export function demoAddress(path: string): string {
  if (path === ARCHIVE_BASE) return `${DEMO_BASE}/`;
  return path.startsWith(`${ARCHIVE_BASE}/`) ? `${DEMO_BASE}${path.slice(ARCHIVE_BASE.length)}` : path;
}
