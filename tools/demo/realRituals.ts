// npm run snapshot:rituals: package.json's script for today's snapshot of a module's real data (snapshot.ts; docs/demo.md's
// "Real data, for this Mac only"), kept at this path as the script names it. The module is the one the script's own
// name names (snapshot:<id>: npm says it in npm_lifecycle_event), so this file names none; modules named after it
// (node tools/demo/realRituals.ts <id> ...) are taken instead, as by snapshot.ts itself.

import { snapshotCommand } from "./snapshot.ts";

/** The modules a run names: `args`, else the one its npm script's name `script` names (snapshot:<id>), else none. */
export function namedModules(args: readonly string[], script: string | undefined): string[] {
  if (args.length > 0) return [...args];
  const id = /^snapshot:([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(script ?? "")?.[1];
  return id ? [id] : [];
}

if (import.meta.main) {
  try {
    await snapshotCommand(namedModules(process.argv.slice(2), process.env.npm_lifecycle_event));
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
