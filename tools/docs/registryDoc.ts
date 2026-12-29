// The registry of modules (server/modules/registry.ts) as text, for MODULES.md at the repository's root: the one file
// every agent can read to know what could be added to a life archive and for what. Written by `npm run docs` (docs.ts)
// from each module's own manifest, and held to them by shipped/tools/docs/docs.test.ts; it is thin on purpose, and anything longer belongs in the module's README.

import type { Registry, RegistryEntry } from "../../server/modules/registry.ts";

/** One module's entry. */
function entry(module: RegistryEntry): string[] {
  return [
    `### ${module.name} (\`${module.id}\`)`,
    "",
    `- **Tracks:** ${module.tracks}`,
    `- **Suggest it when they want to:** ${module.suggestWhen.join("; ")}`,
    `- **Needs:** ${module.needs.length ? module.needs.join("; ") : "nothing more"}`,
    `- **Code:** this repository, [\`${module.repository}\`](${module.repository}) (its README says how to set it up)`,
    "",
  ];
}

/** The registry as Markdown. It refuses a registry with problems: a module is not shipped without its lines. */
export function registryMarkdown(registry: Registry): string {
  if (registry.problems.length > 0) throw new Error(`the registry cannot be written:\n${registry.problems.map((p) => `- ${p}`).join("\n")}`);
  const ready = registry.addable.filter((p) => p.mark === "ready");
  const unfinished = registry.addable.filter((p) => p.mark === "unfinished");
  const lines = [
    "# Modules",
    "",
    "Written from each module's own manifest (its `package.json`'s `lifeArchive`) by `npm run docs`; change the manifest, never this file.",
    "",
    `A life archive is the base alone until its owner adds to it: nothing else is on by default. People clone it to log their life, and when they want to track something particular they ask their agent to add the module for it. This is every module this repository makes: what each tracks, when to suggest it and what it needs.`,
    "",
    `**For agents.** When the person wants to keep something the base does not, find the module whose "suggest it when" fits, offer it, and say what it needs. Modules are trusted code that runs on their machine, so first show the person its README (what it holds, what it needs), and add it only when they agree: \`npm run modules -- on <id>\` in the archive's checkout, which switches it on (it writes its switch into the archive's \`settings.json\`); then restart the archive's server and set it up as its README says. The agents' door (\`start_here\`) suggests modules and never adds one. A module of another repository is kept in a folder of its own and named in \`LIFE_ARCHIVE_MODULES_BESIDE\` (docs/writing-a-module.md). \`npm run modules -- list\` lists which are on in this archive, and \`npm run modules -- check\` says whether each would run on it. An unfinished module works for its maker's own setup but is not ready for anyone: offer it only when asked for that exactly, and say it is unfinished.`,
    "",
    "## The base",
    "",
    "On in every archive:",
    "",
    "- **Events** (the core): the calendar every part writes into, by day, week, month and year, one table for each kind of event, and the status of every source.",
    ...registry.base.map((b) => `- **${b.name}** (\`${b.id}\`): ${b.tracks}`),
    "",
    "## Ready to add",
    "",
    ...(ready.length ? ready.flatMap(entry) : ["None yet.", ""]),
    ...(unfinished.length ? ["## Unfinished", "", "Off, and not ready for anyone yet.", "", ...unfinished.flatMap(entry)] : []),
  ];
  return `${lines.join("\n").trimEnd()}\n`;
}
