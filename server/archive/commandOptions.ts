// What `npm run archive` (cli.ts) reads from its command line: the core's own commands (CORE_COMMANDS) and options
// (CORE_OPTIONS), as data its dispatch and its list of commands read, and server/modules/claims.ts too, which reserves
// each for the core so no module can name one; and each module's options for its commands (sdk/server.ts's
// `commands.options`), parsed with the core's in one pass, since the command a module answers is known only once its
// name is read. An option two of them name (a module's `--day` and another's, the core's `--json` and a module's) is
// one option, and must be the same option to each: the same type, as many values, the same short letter. A module that
// declares one another way than the core or an earlier module is refused whole before the options are merged
// (claims.ts, by `described`); mergedOptions still refuses an option declared two ways, as a last guard, so one read as
// one declaration and failing the other can never happen, and names who declared it how.

/** One option, as node:util's parseArgs takes it. */
export interface CommandOption {
  readonly type: "string" | "boolean";
  readonly multiple?: boolean;
  readonly short?: string;
}

export type CommandOptions = Readonly<Record<string, CommandOption>>;

/**
 * The core's own commands, each answered by cli.ts and never by a module, whatever it names: `backup` and `migrate`
 * before the archive is opened, the rest with it open.
 */
export const CORE_COMMANDS = ["import", "connectors", "enable", "disable", "calendar", "edits", "migrate", "backup", "mcp", "content-log", "refile"] as const;

/** One of the core's own commands. */
export type CoreCommand = (typeof CORE_COMMANDS)[number];

/** Whether `name` is one of the core's own commands. */
export const isCoreCommand = (name: string): name is CoreCommand => (CORE_COMMANDS as readonly string[]).includes(name);

/**
 * The core's own options, with those a module's command reads that it need not declare (`why`, `json`, `redacted`,
 * `testing`, `limit`, as they always were); a module declares the rest of its own (sdk/server.ts's `commands.options`).
 */
export const CORE_OPTIONS = {
  data: { type: "string" },
  limit: { type: "string" },
  settings: { type: "string" },
  prune: { type: "boolean" },
  "dry-run": { type: "boolean" },
  why: { type: "string" },
  apply: { type: "boolean" },
  into: { type: "string" },
  json: { type: "boolean" },
  redacted: { type: "boolean" },
  testing: { type: "boolean" },
  // Friend map's own options, which no core command reads, taken even with friend map off, as they always were.
  query: { type: "string" },
  note: { type: "string" },
  // edits (server/edits/cli.ts)
  kind: { type: "string" },
  // mcp (server/mcp/cli.ts)
  grant: { type: "string", multiple: true },
  agent: { type: "string" },
  last: { type: "string" },
  help: { type: "boolean", short: "h" },
} as const satisfies CommandOptions;

/** How an option is declared, as words: "a string, several", "a boolean, -h". Two declarations are one option when these are the same. */
export const described = (option: CommandOption): string => [`a ${option.type}`, ...(option.multiple ? ["several"] : []), ...(option.short ? [`-${option.short}`] : [])].join(", ");

/**
 * The core's options and each module's (`modules`, by id, in the modules' order) as one: every option once. Throws for
 * an option declared two ways, naming each declaration.
 */
export function mergedOptions(core: CommandOptions, modules: ReadonlyArray<{ readonly id: string; readonly options?: CommandOptions }>): Record<string, CommandOption> {
  const merged = new Map<string, { option: CommandOption; by: string }>();
  const clashes: string[] = [];
  for (const { by, options } of [{ by: "the core", options: core }, ...modules.map((m) => ({ by: `the ${m.id} module`, options: m.options ?? {} }))]) {
    for (const [name, option] of Object.entries(options)) {
      const before = merged.get(name);
      if (!before) merged.set(name, { option, by });
      else if (described(before.option) !== described(option)) clashes.push(`--${name} is ${described(before.option)} to ${before.by}, and ${described(option)} to ${by}`);
    }
  }
  if (clashes.length > 0) throw new Error(`the archive's commands declare an option two ways, so none can be read: ${clashes.join("; ")}`);
  return Object.fromEntries([...merged].map(([name, { option }]) => [name, option]));
}
