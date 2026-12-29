// What an agent's tool is (docs/agents.md): the core's own (coreTools.ts) and each module's, which a module declares
// beside its routes, pages and tabs (sdk/server.ts's `agents`), so a new module brings its tools with no change here.
//
// A tool has a name, the words an agent reads (its title and description, which start_here lists too), its input as
// Effect Schema fields (the SDK checks a call against them, and lists them as JSON Schema), what it needs (`access`)
// and an Effect program that answers. Access is one of three, after the privacy policy's tiers (server/privacy/policy.ts):
//
//   facts     a read of the personal and open-to-public tiers, open to every key directly (no approval, no reason
//             asked): everything but the sensitive tier, the owner's words, notes, journals and inspirations among it as
//             much as names, places, times, counts, statuses and the calendar's titles
//   content   a read of the sensitive tier, the owner's messages with other people and the pictures of his camera roll: only
//             for a key granted it, and every call kept in the trail of content reads with the captain's words for it (the
//             core adds a `why` to the input): today friend map's friend_map_messages_content, the messages he approved by
//             number, and the photos module's photos_pictures_content, the photos he approved by id
//   write     a change to a store (a habit logged): only for a key granted it
//
// A grant is the access alone (`content`, every module's) or the access for one module (`write:rituals`); facts need
// none. What a key is granted is keys.ts's to keep.
//
// A tool's name says the two kinds a guard in front of an agent asks about (docs/agents.md's "Telling tools apart"), so
// one that sees only the name an agent calls knows them, a tool added later among them: a content tool's name ends in
// `_content`, and no other's does (CONTENT_TOOL); a tool that takes something out of the archive (a record, the owner's
// words, a file) ends in `_remove`, is a write, and none other does, nor takes a removal among other requests; and no
// tool ends in another word for erasing (`_delete`, `_forget`, ...: OTHER_ERASING). A tool may take back what that same
// tool made (`location_history_counts` taking back his word that a trip was a ride takes out the workout that word
// wrote): that is its own undo, not a removal. toolKindProblem says a tool that breaks it, and the door refuses
// a module whose tool does as it starts (server/modules/compose.ts); shipped/server/mcp/toolKinds.test.ts holds every
// tool of the core and of the modules this repository ships to it, and names each write tool as one that removes or
// not, so a new one is placed by its author.
//
// A write whose effect outside the archive cannot be taken back (purchases_cancel cancels a purchase at Link) says so
// by `destructive`, which only a write may: MCP's destructiveHint is true for it, as for every `_remove` tool, and for
// no other tool. Its name stays its own: it takes nothing out of the archive.

import { Data, Schema, type Effect } from "effect";
import type { ReadScope } from "../archive/contentLog.ts";
import type { RouteError } from "../errors.ts";

export const ACCESS = ["facts", "content", "write"] as const;
export type Access = (typeof ACCESS)[number];

/** The module the core's own tools are filed under: the archive itself. */
export const CORE_TOOLS = "core";

/** Who is calling: the agent its key is for, and what that key was granted beyond facts. */
export interface ToolCall {
  readonly agent: string;
  readonly grants: readonly string[];
}

/**
 * A tool's answer with pictures beside it: the agent reads `value` as the JSON any tool answers, then sees each image
 * (an MCP image part, base64), in order. For a tool whose answer is a thing to be looked at (an inspiration's frames).
 */
export class WithImages {
  readonly value: unknown;
  readonly images: ReadonlyArray<{ readonly data: string; readonly mimeType: string }>;
  constructor(value: unknown, images: ReadonlyArray<{ readonly data: string; readonly mimeType: string }>) {
    this.value = value;
    this.images = images;
  }
}

/** A tool's expected refusal, said to the agent as it is ("no rituals store in this archive", "to is before from"). */
export class ToolRefused extends Data.TaggedError("ToolRefused")<{ readonly message: string }> {}

/** One tool, as the core holds it whatever its input: what defineTool makes. */
export interface AgentTool<R = never> {
  /** Unique across the archive, snake_case, the module's id first (rituals_status); the core's own have none. */
  readonly name: string;
  readonly title: string;
  /** What it does and answers, for the agent: a sentence or a few. */
  readonly description: string;
  readonly access: Access;
  /** Its input, as Effect Schema fields: a Struct's, so the core can add `why` to a content tool's. */
  readonly input: Schema.Struct.Fields;
  /** A write whose effect outside the archive cannot be taken back (see the top): MCP's destructiveHint says so. */
  readonly destructive?: true;
  readonly run: (input: never, call: ToolCall) => Effect.Effect<unknown, ToolRefused | RouteError, R>;
  /**
   * For a content or write tool, or a read whose arguments the call log should not hold: what a call is about, in facts
   * alone (`{"op": "ritual_checklist", "date": "2026-11-07"}`), kept in the call log in place of its arguments (which are otherwise kept with every text as its length), and for
   * content in the trail of content reads. A call whose arguments the input refuses is kept as the names of the fields
   * it gave alone. `at` is the instant the call began, as the run's Clock gave it.
   */
  readonly scope?: (input: never, at: number) => ReadScope;
}

/** A tool, its `run` and `scope` given its input as its fields decode it. */
export function defineTool<const F extends Schema.Struct.Fields, R = never>(tool: {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly access: Access;
  readonly input: F;
  readonly destructive?: true;
  readonly run: (input: Schema.Struct.Type<F>, call: ToolCall) => Effect.Effect<unknown, ToolRefused | RouteError, R>;
  readonly scope?: (input: Schema.Struct.Type<F>, at: number) => ReadScope;
}): AgentTool<R> {
  return tool as unknown as AgentTool<R>;
}

/** What a module offers agents (sdk/server.ts's `agents`): what it holds, in a sentence or two for start_here, and its tools. */
export interface ModuleAgents<R = never> {
  readonly about: string;
  readonly tools: readonly AgentTool<R>[];
}

/** A tool's name: lower-case words joined by underscores. */
export const TOOL_NAME = /^[a-z][a-z0-9]*(_[a-z0-9]+)*$/;

/** The end of a content tool's name, and of none other's: `friend_map_messages_content`. */
export const CONTENT_TOOL = /_content$/;

/** The end of the name of a tool that takes something out of the archive, a write, and of none other's: `logbook_remove`. */
export const ERASING_TOOL = /_remove$/;

/** Other words for erasing, which no tool's name ends in: one that erases ends in `_remove` (ERASING_TOOL). */
export const OTHER_ERASING = /_(delete|deletes|erase|erases|forget|forgets|drop|purge|clear|wipe|destroy|discard|unlink|withdraw|revoke|retract|detach|reset)$/;

/** Whether MCP's destructiveHint is true for `tool`: one that takes something out of the archive, or a destructive write (see the top). */
export const isDestructive = (tool: Pick<AgentTool, "name" | "destructive">): boolean => ERASING_TOOL.test(tool.name) || tool.destructive === true;

/** Why a tool's name does not say its kind as the rule above says (a content tool's ends in `_content`, an erasing one's in `_remove`), or one not a write says it is destructive; or null. */
export function toolKindProblem({ name, access, destructive }: Pick<AgentTool, "name" | "access" | "destructive">): string | null {
  if (destructive !== undefined && (destructive !== true || access !== "write")) return `${name} says it is destructive, which only a write may say, as true: it needs ${access}`;
  if (access === "content" && !CONTENT_TOOL.test(name)) return `${name} reads content, so its name ends in _content`;
  if (access !== "content" && CONTENT_TOOL.test(name)) return `${name} ends in _content, which only a content tool's name does: it needs ${access}`;
  if (ERASING_TOOL.test(name) && access !== "write") return `${name} ends in _remove, which only a write that takes something out does: it needs ${access}`;
  const erasing = OTHER_ERASING.exec(name);
  if (erasing) return `${name} ends in ${erasing[0]}: a tool that takes something out of the archive ends in _remove, and none other does`;
  return null;
}

/** A grant as written (`content`, `write:rituals`); null when it is not one. */
export function readGrant(text: string): { access: Exclude<Access, "facts">; module: string | null } | null {
  const match = /^(content|write)(?::([a-z0-9][a-z0-9-]*))?$/.exec(text.trim());
  return match ? { access: match[1] as Exclude<Access, "facts">, module: match[2] ?? null } : null;
}

/** Whether `grants` let a key call a tool of `module` that needs `access`: facts always, else the access or the access for that module. */
export function allows(grants: readonly string[], access: Access, module: string): boolean {
  return access === "facts" || grants.includes(access) || grants.includes(`${access}:${module}`);
}

/** The grant a key needs for a tool of `module` that needs `access`, as start_here names it; null for facts. */
export const neededGrant = (access: Access, module: string): string | null => (access === "facts" ? null : `${access}:${module}`);

/**
 * The tool's input as the SDK takes it: a Struct of its fields as a standard schema, which checks a call (`validate`)
 * and lists it as JSON Schema (`jsonSchema`): the second wrapping the first, since each adds its own part alone.
 */
export const inputSchema = (fields: Schema.Struct.Fields) =>
  // A tool's fields need no services to decode (they are plain values), which a Struct of any fields cannot say.
  Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(Schema.Struct(fields) as unknown as Schema.Struct<{}>));
