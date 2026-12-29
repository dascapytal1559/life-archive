// The words of the friend map module's command (cli.ts), each with the file it hands on to, and the handing on. Each
// file is a command of its own: the scheduled jobs' and the Mac WhatsApp calls' are run by their launchd agents by
// path (jobs/macImports/live.ts, each export job's own plist, connectors/whatsapp-db/macCalls.ts's SCRIPT), never
// through this, so the word runs the file as its agent does: Node on the file itself, in a process of its own, with the
// rest of the arguments, this process's input and output, SIGTERM and SIGINT passed on, and its exit. A file that acts
// only when it is the file run (connectors/wechat-ios/extract.ts, connectors/whatsapp-db/macCalls.ts) still is, and
// one that reads its arguments as it loads (the jobs) reads its own. A plain native helper (docs/effect.md, "Which side of
// the rule").

import { spawn } from "node:child_process";
import { constants } from "node:os";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** Each word, with its file (from this folder) and what it takes, as the usage says it. */
export const WORDS = {
  "extract-wechat": { file: "connectors/wechat-ios/extract.ts", takes: "[<iPhone backup folder, or host:folder>] [--date YYYY-MM-DD]" },
  "extract-calls": { file: "connectors/call-history/extract.ts", takes: "[<iPhone backup folder, or host:folder>] [--date YYYY-MM-DD]" },
  "take-from-backup": { file: "connectors/takeFromBackup.ts", takes: "<domain> <path pattern> <into folder> [--backup <iPhone backup folder, or host:folder>]" },
  "iphone-backup-password": { file: "connectors/backupPasswordCommand.ts", takes: "save | check [<iPhone backup folder>] | forget" },
  "iphone-backup-volume-password": { file: "jobs/iphoneTopup/volumeCommand.ts", takes: "save | forget" },
  "whatsapp-mac-calls": { file: "connectors/whatsapp-db/macCalls.ts", takes: "[--dry-run] [--from <the app's folder>] | install [--dry-run]" },
  "site-host-exports": { file: "jobs/site-host-exports.ts", takes: "[--dry-run] | status | setup [--at HH:MM] [--model <m>] [--[no-]rehearse] [--[no-]enable] | nudge | install [--dry-run]" },
  "mac-exports": { file: "jobs/mac-exports.ts", takes: "[--dry-run] | status | setup [--at HH:MM] [--model <m>] [--[no-]rehearse] [--[no-]enable] | nudge | browser | install [--dry-run]" },
  "mac-imports": { file: "jobs/mac-imports.ts", takes: "[--dry-run] | install [--dry-run]" },
  "iphone-topup": { file: "jobs/iphone-topup.ts", takes: "[--wait <seconds>] [--dry-run] [--backups <folder>] | status [--json]" },
} as const satisfies Record<string, { file: string; takes: string }>;

export type Word = keyof typeof WORDS;

export const isWord = (word: string | undefined): word is Word => word !== undefined && Object.hasOwn(WORDS, word);

export const USAGE = [
  "Usage: npm run module -- friend-map <word> [its arguments]",
  ...Object.entries(WORDS).map(([word, { takes }]) => `  ${word} ${takes}`),
  "Each word's file says at its top what it takes. Friend map's people, imports and the rest are the archive's commands: npm run archive.",
].join("\n");

/**
 * What `args` (the command's own) ask for: the word, the first argument that is no option wherever `--data <dir>`
 * (sdk/command.ts's) stands, and the rest as it is, for the word's file; `given` alone when it is no word of these, and
 * nothing when there is none.
 */
export function asked(args: readonly string[]): { word: Word; rest: string[] } | { given: string } | undefined {
  const { tokens } = parseArgs({ args: [...args], options: { data: { type: "string" } }, strict: false, allowPositionals: true, tokens: true });
  const first = tokens.find((token) => token.kind === "positional");
  if (!first) return undefined;
  return isWord(first.value) ? { word: first.value, rest: args.toSpliced(first.index, 1) } : { given: first.value };
}

/** The file a word runs, by its full path. */
export const fileOf = (word: Word): string => fileURLToPath(new URL(`./${WORDS[word].file}`, import.meta.url));

/** Runs the command at `file` with `args` in this process's place: its input and output, its signals, and its exit. */
export function handOn(file: string, args: readonly string[]): void {
  const child = spawn(process.execPath, ["--no-warnings", file, ...args], { stdio: "inherit" });
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => child.kill(signal));
  child.on("close", (code, signal) => {
    process.exit(code ?? 128 + constants.signals[signal!]);
  });
}
