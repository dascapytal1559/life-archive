// A flag that asks for a trial (--dry-run, say) and never reaches what would try: given to a command's word that takes
// none, or kept by npm. A command's options are parsed together, whatever its word, so one that never reads the flag
// would do its work for real where only a trial was asked for. This imports nothing, as a command on a locked archive's
// folder (keep-running.ts) runs it too.

/** Every flag that asks for a trial, of the commands refuseKeptByNpm stops and of the modules' own. */
const TRIAL_FLAGS = ["dry-run", "core", "rehearse"];

/** The `flags` npm kept to itself, as they were typed: one written before npm's own `--` is handed on in the environment alone (`npm run archive import --dry-run` is npm_config_dry_run). */
const keptOf = (flags: readonly string[], env: NodeJS.ProcessEnv): string[] => flags.filter((flag) => env[`npm_config_${flag.replaceAll("-", "_")}`]).map((flag) => `--${flag}`);

/**
 * Why a run of `npm run <command>`, which takes flags alone, is asked wrongly when npm kept any of `flags` to itself, or
 * null: passed over, it would deploy where only a rehearsal was asked for. The line names every flag kept, so that
 * writing one of them its way never drops another.
 */
export function keptByNpm(flags: readonly string[], env: NodeJS.ProcessEnv, command: string): string | null {
  const kept = keptOf(flags, env);
  return kept.length === 0 ? null : `npm kept ${kept.join(" and ")} to itself: write npm run -s ${command} -- ${kept.join(" ")}`;
}

/**
 * Stops `npm run <command>`, saying how to type it, when npm kept a trial flag to itself. Called before the command
 * opens or writes anything. The words typed are not said back: npm leaves a flag's value among them and drops any other
 * flag it kept, so a line made of them could ask for something else.
 */
export function refuseKeptByNpm(command: string): void {
  const kept = keptOf(TRIAL_FLAGS, process.env);
  if (kept.length === 0) return;
  console.error(`npm kept ${kept.join(" and ")} to itself, so nothing was done: type it again with -- straight after ${command}, before every word and flag, as in npm run ${command} -- ... ${kept.join(" ")}`);
  process.exit(1);
}

/**
 * Stops the command, saying so, when `flag` was `given` to a `word` that is not among its `takers`; `instead` says how
 * to try that word. Called before the command opens or writes anything. A command given no word says its usage itself.
 */
export function onlyFor(takers: readonly string[], flag: string, given: boolean | undefined, word: string | undefined, instead?: string): void {
  if (!given || word === undefined || takers.includes(word)) return;
  console.error(`${word} takes no ${flag}, so nothing was done: only ${takers.join(", ")} ${takers.length === 1 ? "does" : "do"}${instead === undefined ? "" : `. ${instead}`}`);
  process.exit(1);
}
