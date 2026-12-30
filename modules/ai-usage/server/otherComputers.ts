// The sessions of LLM tools on other computers, taken into the archive by hand (`npm run module -- ai-usage import
// --from <folder> --tool <tool> --computer <name>`; docs/events.md's "The LLM warehouse"): a copy of a tool's home from a
// computer that is retired, or that this one only reads over a network, say. Infinitary's, on a computer the settings
// name, are also taken each night over ssh (nightlyComputers.ts). The folder's sessions are kept in
// transcripts/<tool>@<computer>/ exactly as this computer's own are (transcripts.ts), and the warehouse reads them from
// there on every pass (warehouse/sources.ts), so the folder they came from may go once they are taken. The name is the
// only record of whose they are.

import { existsSync, globSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COMPUTER_NAME, transcriptsFolder } from "./folders.ts";
import { INFINITARY_ELSEWHERE_TAKE } from "./infinitary.ts";
import { claudeProfilesSource, type SourceIndex, type TranscriptSource, TRANSCRIPT_SOURCES } from "./transcripts.ts";

/**
 * The tools whose sessions can come from another computer, by their transcripts source's name: those whose sessions the
 * warehouse can read from the archive's copy alone. claude-profiles is that computer's folder of Claude Code profiles;
 * claude-infinitary its home folder, which holds each Infinitary Claude account's; infinitary its Infinitary data folder.
 */
export const OTHER_TOOLS = ["claude-code", "claude-profiles", "claude-infinitary", "codex", "grok", "pi", "infinitary"] as const;
export type OtherTool = (typeof OTHER_TOOLS)[number];
export const isOtherTool = (tool: string): tool is OtherTool => (OTHER_TOOLS as readonly string[]).includes(tool);

export const isComputerName = (name: string): boolean => COMPUTER_NAME.test(name);

/** What was taken of a tool's sessions on another computer. */
export interface OtherComputer {
  tool: OtherTool;
  computer: string;
  /** Its transcripts source: what the tool's own takes, from `root`, the folder it was first taken from. */
  source: TranscriptSource;
}

/** Whether `source`'s root holds anything it takes. */
export const holdsSessions = ({ root, take }: TranscriptSource): boolean => globSync(take, { cwd: root }).length > 0;

export function otherComputer(tool: OtherTool, computer: string, root: string): OtherComputer {
  const own = tool === "claude-profiles" ? claudeProfilesSource(root) : TRANSCRIPT_SOURCES.find((source) => source.name === tool)!;
  const take = tool === "infinitary" ? INFINITARY_ELSEWHERE_TAKE : own.take;
  return { tool, computer, source: { name: `${tool}@${computer}`, about: `${own.about} on ${computer}`, root, take, ...(own.leaves ? { leaves: own.leaves } : {}), ...(own.compresses ? { compresses: true } : {}) } };
}

/** Every other computer's sessions the archive in `dataDir` keeps, by its transcripts' indexes. */
export function otherComputers(dataDir: string): OtherComputer[] {
  const folder = transcriptsFolder(dataDir);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).sort().flatMap((file) => {
    // Not the record of what left for the NAS, beside an index (transcripts.ts's awayFile).
    const [, tool, computer] = file.endsWith(".away.json") ? [] : (/^([^@]+)@(.+)\.json$/.exec(file) ?? []);
    if (!tool || !computer || !isOtherTool(tool) || !isComputerName(computer)) return [];
    return [otherComputer(tool, computer, (JSON.parse(readFileSync(join(folder, file), "utf8")) as SourceIndex).root)];
  });
}
