// The module manager (docs/modules.md's "The module manager"):
//
//   npm run modules -- list [--json]    the base, every module in this checkout with whether it is on in this archive
//                                       and its version, the broken with why, and the first-party modules that are
//                                       not here
//   npm run modules -- check [<id> ...] whether each module here (or each named) would run on this life archive: it
//                                       says it runs on this SDK, and it compiles against this core
//   npm run modules -- on <id>          switches a module on in this archive (its switch in the archive's settings),
//   npm run modules -- off <id>         or off; the server reads the switch as it starts
//   npm run modules -- new <id> [--name "<what a person calls it>"]
//                                       makes a module of this id in modules/<id>/ from the template
//                                       (templates/module/), every name in it its own; writes nothing else (new.ts)
//   npm run modules -- core-only [on [--why "<words>"] | off]
//                                       whether the server's next start is without modules; `on` asks for one (a
//                                       marker in the archive's folder), `off` ends it (coreOnly.ts)
//
// The registry itself is MODULES.md at the repository's root; `list` says which of it is here and on. It reads the
// manifests and the settings, nothing of the archive's data. No verb runs a line of a module's code. `check` exits 1
// when a module fails a gate; `on` refuses one the loader would refuse.

import "../onPinnedNode.ts";
import "../onDataFlag.ts";
import "../onSettings.ts";
import { archiveFolder } from "../dataHome.ts";
import { installedModules, saidAbsentOrWhy } from "../modules/installed.ts";
import { checkModule, checkText, passed } from "./check.ts";
import { askCoreOnly, coreOnlyAsked, coreOnlyChangeText, coreOnlyFile, coreOnlyListLine, coreOnlyText, endCoreOnly, readCoreOnly } from "./coreOnly.ts";
import { listModules, listText } from "./list.ts";
import { newModule } from "./new.ts";
import { RESTART, switchPlan, writeSwitch } from "./switch.ts";
import { settings, settingsPath } from "../settings.ts";

const USAGE = "npm run modules -- list [--json] | check [<id> ...] | on <id> | off <id> | new <id> [--name <words>] | core-only [on [--why <words>] | off]";

/** Says what is wrong and how the command is used, and stops. */
function stop(words: string): never {
  console.error(`${words}\n${USAGE}`);
  process.exit(1);
}

const [verb, ...rest] = process.argv.slice(2);
const installed = installedModules();

if (verb === "list") {
  const unknown = rest.filter((arg) => arg !== "--json");
  if (unknown.length) stop(`list takes no ${unknown[0]}.`);
  const folder = archiveFolder();
  const { modules: switches, pages } = settings();
  // A list of first-party modules that does not read is said, and what is installed is listed all the same.
  const { absent, unread } = saidAbsentOrWhy();
  if (unread !== null) console.error(unread);
  const list = listModules(installed, { switches, pages, absent });
  // A start without modules asked for is said first: whatever is on below does not load while it lasts.
  const coreOnly = readCoreOnly(folder);
  const first = coreOnly ? `${coreOnlyListLine(coreOnly, coreOnlyFile(folder))}\n\n` : "";
  process.stdout.write(rest.includes("--json") ? `${JSON.stringify({ coreOnly, ...list }, null, 2)}\n` : `${first}${listText(list, { settingsFile: settingsPath() })}`);
} else if (verb === "check") {
  const have = installed.length === 0 ? "none is installed" : `the modules here are ${installed.map((m) => m.id).join(", ")}`;
  const strangers = rest.filter((id) => !installed.some((m) => m.id === id));
  if (strangers.length) stop(`No module ${strangers.join(", ")} is installed here (${have}).`);
  const checked = installed.filter((m) => rest.length === 0 || rest.includes(m.id)).map((m) => checkModule(m));
  process.stdout.write(checkText(checked));
  if (!checked.every(passed)) process.exit(1);
} else if (verb === "on" || verb === "off") {
  const [id, ...more] = rest;
  if (id === undefined || more.length > 0) stop(`${verb} takes one module's id.`);
  const { modules: switches, pages } = settings();
  const plan = switchPlan(installed, id, verb === "on", { switches, pages });
  if (plan.kind === "refused") {
    console.error(plan.words);
    process.exit(1);
  }
  if (plan.kind === "already") console.log(plan.words);
  else {
    try {
      writeSwitch(archiveFolder(), id, verb === "on");
    } catch (error) {
      console.error((error as Error).message);
      process.exit(1);
    }
    console.log(`${plan.words} (${settingsPath()})\n${RESTART}`);
  }
} else if (verb === "new") {
  const ids: string[] = [];
  let name: string | undefined;
  for (let at = 0; at < rest.length; at++) {
    const arg = rest[at]!;
    if (arg === "--name") {
      const value = rest[++at];
      if (value === undefined || value.startsWith("--")) stop("--name needs the words.");
      name = value;
    } else if (arg.startsWith("--")) stop(`new takes no ${arg}.`);
    else ids.push(arg);
  }
  if (ids.length !== 1) stop("new takes one module's id.");
  const result = newModule(ids[0]!, { archiveFolder: archiveFolder(), name });
  (result.ok ? console.log : console.error)(result.lines.join("\n"));
  if (!result.ok) process.exit(1);
} else if (verb === "core-only") {
  const [state, ...more] = rest;
  if (state !== undefined && state !== "on" && state !== "off") stop(`core-only takes on or off, not ${state}.`);
  let why: string | null = null;
  for (let at = 0; at < more.length; at++) {
    const arg = more[at]!;
    if (state !== "on" || arg !== "--why") stop(`core-only ${state} takes no ${arg}.`);
    const value = more[++at];
    if (value === undefined || value.startsWith("--")) stop("--why needs the words.");
    why = value;
  }
  const folder = archiveFolder();
  const file = coreOnlyFile(folder);
  try {
    if (state === undefined) process.stdout.write(coreOnlyText(coreOnlyAsked(folder), file));
    else {
      process.stdout.write(coreOnlyChangeText(state === "on" ? askCoreOnly(folder, why, new Date().toISOString()) : endCoreOnly(folder), file));
    }
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
} else if (verb !== undefined && installed.some((m) => m.id === verb)) {
  // The other command of nearly this name: a module's own, which this one is often taken for.
  console.error(`${verb} is a module, not something the module manager does: its own command is npm run module -- ${[verb, ...rest].join(" ")} (module, not modules).\n${USAGE}`);
  process.exit(1);
} else {
  stop(verb === undefined ? "Say what to do." : `There is no "${verb}".`);
}
