// What a module claims, and who holds it (docs/modules.md's "Claims"): everything a module asks for in a namespace it
// shares with the core and the other modules is a claim (its pages, its kinds of calendar event, its tables, its
// addresses, its commands and their options, its connectors, its tools, its services, its launchd agents and the
// documents it writes), and each has one holder. The life archive itself holds its own (RESERVED, read from where the
// core declares each: its routes and the addresses it answers from server/archive/server.ts, its commands and options
// from server/archive/commandOptions.ts, its tools from the agents' door, its page from the console's, and so on); the
// modules are granted theirs one by one, in claimOrder: those in the checkout's modules/ first, then those kept beside
// it, so a folder named later never takes from what the checkout holds.
// A claim that meets one the life archive or an earlier module holds refuses the module whole, broken at "claims" with
// one sentence naming the claim, its kind and its holder (refusalWords), and it holds none of its claims after.
//
// Pure: nothing here reads a file or calls a module's hook. What a module declares as data is read here
// (declaredClaims); what it makes by calling a hook (its tools, its services) is granted by the server's composing of
// the modules, through the same Claims, in the same order. Claims are judged where the modules run together (the
// server, `npm run archive`, `npm run check-data`, a test), never where their declarations alone
// are read (the NAS backup, the written documents, the privacy check, the testing data), which must still read what a refused
// module keeps.

import { join, relative } from "node:path";
import { CORE_ROUTES, CORE_TREES } from "../archive/server.ts";
import { CORE_COMMANDS, CORE_OPTIONS, described, type CommandOption } from "../archive/commandOptions.ts";
import { CORE_LAUNCHD_LABELS } from "../jobs.ts";
import { CALL_TOOL_NAME, startHereTool } from "../mcp/http.ts";
import { calendarDayTool } from "../mcp/calendarDay.ts";
import { consolePath } from "../../viewer/console/address.ts";
import { CORE_PAGES } from "../../viewer/console/corePages.ts";
import { API_BASE } from "../../viewer/wire.ts";
import { REPO } from "../dataHome.ts";
import { MODULES_DIR, type BrokenModule } from "./installed.ts";
import type { LoadedModule, Modules } from "./loader.ts";

/** What a claim is of: each its own namespace, but for addresses, tables and pages, which meet (claimsMeet). */
export type ClaimKind = "page" | "calendar kind" | "table" | "address" | "command" | "command option"
  | "connector" | "tool" | "service" | "launchd agent" | "document";

/**
 * One claim: its kind and its name (a page's key, an address, a command's name, an option's name without its dashes, a
 * document's file from the repository's root). A command option carries its `shape` too (commandOptions.ts's
 * `described`: "a string, several"), as two declarations of one option the same way are one option, shared; or
 * IMPORT_SETTING, for an option of `import` that is a setting of a module's connectors' imports, which is that module's
 * alone, as its value goes to its connectors.
 */
export interface Claim {
  readonly kind: ClaimKind;
  readonly name: string;
  readonly shape?: string;
}

/** The shape of an option of `import` that is a setting of a module's connectors' imports (sdk/server.ts's `importOptions`): its own, never shared. */
export const IMPORT_SETTING = "a setting of its connectors' imports";

/** Why a claim was refused: what was asked, what is held that it meets, and who holds it (null: the life archive itself). */
export interface Refusal {
  readonly claim: Claim;
  readonly held: Claim;
  readonly holder: string | null;
}

/** An address without the slashes at its end, so `/x/` is `/x` and `/` the root, "". */
const trimmed = (address: string): string => address.replace(/\/+$/, "");

/** Whether `address` is `at` or under it, both trimmed: the root, "", has every address under it. */
const atOrUnder = (address: string, at: string): boolean => address === at || address.startsWith(`${at}/`);

/** Where the viewer's read API answers the table `kind`'s rows (server/viewer/http.ts): API_BASE/<kind>/rows and the rest. */
const tableAddress = (kind: string): string => `${API_BASE}/${kind}`;

/** How the address `address` stands to `other`: the same, under it, over it (it holds `other` under it), or apart. */
function standing(address: string, other: string): "same" | "under" | "over" | null {
  const [a, b] = [trimmed(address), trimmed(other)];
  return a === b ? "same" : atOrUnder(a, b) ? "under" : atOrUnder(b, a) ? "over" : null;
}

/**
 * Whether `claim` meets `held`: of one kind and one name (a command option only when declared another way, or when
 * either is a setting of a module's imports: one declared alike is one option, shared); two addresses when one is the
 * other or under it (no module mounts inside another's tree, or over the core's); a table and an address at or
 * under where the viewer answers that table; and a page and an address at, over or under the page's address in the
 * console (a step under /life-archive: viewer/console/address.ts's consolePath), so no mount or module page sits on a
 * page of the console's, and no page of the console's on the core's addresses (/life-archive/api, /life-archive/mcp,
 * Vite's trees) or a module's.
 */
export function claimsMeet(claim: Claim, held: Claim): boolean {
  if (claim.kind === "address" && held.kind === "address") return standing(claim.name, held.name) !== null;
  if (claim.kind === "page" && held.kind === "address") return standing(consolePath(claim.name), held.name) !== null;
  if (claim.kind === "address" && held.kind === "page") return standing(claim.name, consolePath(held.name)) !== null;
  if (claim.kind === "table" && held.kind === "address") return standing(tableAddress(claim.name), held.name) !== null;
  if (claim.kind === "address" && held.kind === "table") return standing(claim.name, tableAddress(held.name)) !== null;
  if (claim.kind !== held.kind || claim.name !== held.name) return false;
  return claim.kind !== "command option" || claim.shape !== held.shape || claim.shape === IMPORT_SETTING;
}

/** A held claim and its holder: a module's id, or null for the life archive itself. */
interface Holding {
  readonly claim: Claim;
  readonly holder: string | null;
}

/** The claims granted so far. Starts with the life archive's own (RESERVED unless given). */
export class Claims {
  readonly #held: Holding[];

  constructor(reserved: readonly Claim[] = RESERVED) {
    this.#held = reserved.map((claim) => ({ claim, holder: null }));
  }

  /**
   * Grants every one of `claims` to the module `owner`, or none: the first that meets a claim another holds, in the
   * order given, refuses them all. A module never meets its own, granted before or among these.
   */
  grant(owner: string, claims: readonly Claim[]): Refusal | null {
    for (const claim of claims) {
      const met = this.#held.find((holding) => holding.holder !== owner && claimsMeet(claim, holding.claim));
      if (met) return { claim, held: met.claim, holder: met.holder };
    }
    for (const claim of claims) this.#held.push({ claim, holder: owner });
    return null;
  }

  /**
   * Holds `claims` for the life archive itself, beside RESERVED: what is the core's own only where it runs (the services
   * the server's own Layer provides, which claims.ts cannot read without importing the server), so no module is granted one.
   */
  reserve(claims: readonly Claim[]): void {
    for (const claim of claims) this.#held.push({ claim, holder: null });
  }

  /**
   * Lets go of every claim the module `owner` holds, for one that breaks after its claims were granted (a hook that
   * throws, a tool refused), so it holds nothing and a module after it may have them.
   */
  release(owner: string): void {
    for (let at = this.#held.length - 1; at >= 0; at--) if (this.#held[at]!.holder === owner) this.#held.splice(at, 1);
  }
}

const address = (name: string): Claim => ({ kind: "address", name });
const launchd = (name: string): Claim => ({ kind: "launchd agent", name });
const option = (name: string, declared: CommandOption): Claim => ({ kind: "command option", name, shape: described(declared) });

/** The tools the core offers at the agents' door, as it builds them (server/mcp/door.ts's buildDoor): their names alone are read. */
const CORE_TOOL_NAMES: readonly string[] = [startHereTool(() => { throw new Error("the core's tools are only named here"); }).name, calendarDayTool([], []).name, CALL_TOOL_NAME];

/**
 * The core's own tables, by kind: Edits, in Tables beside the modules' tables (`?table=edits`; viewer/console/
 * EditsTable.tsx's EDITS_TABLE, a file of the page's the server cannot import: claims.test.ts holds the two the same).
 */
export const CORE_TABLE_KINDS: readonly string[] = ["edits"];

/**
 * The documents `npm run docs` writes from the core's own code (tools/docs/docs.ts's writtenDocs: the privacy policy and
 * the registry of modules), each by its file from the repository's root: shipped/server/modules/claims.test.ts holds
 * these to what it writes.
 */
export const CORE_DOCUMENTS: readonly string[] = ["docs/privacy.md", "MODULES.md"];

/**
 * The file `npm run docs` writes a module's document at (its `documents`, each named by its file from the repository's
 * root, as the core's own are: CORE_DOCUMENTS), from the repository's root `root`: the file it names, but for one
 * under the module's own place, `modules/<its id>/…`, which is that file of the module's folder wherever the folder
 * is kept. For a module in the checkout's modules/ that is the very file it names; for one kept beside the checkout,
 * the file in its own folder (from the root, a path that climbs out of it).
 */
export function documentFile(module: { readonly id: string; readonly folder: string }, file: string, root = REPO): string {
  const own = `${MODULES_DIR}/${module.id}/`;
  return file.startsWith(own) ? relative(root, join(module.folder, file.slice(own.length))) : file;
}

/** The life archive's own claims, which no module may make: read from where the core declares each. */
export const RESERVED: readonly Claim[] = [
  ...CORE_ROUTES.map((route) => address(route.path)),
  ...CORE_TREES.map(address),
  ...CORE_COMMANDS.map((name): Claim => ({ kind: "command", name })),
  ...Object.entries(CORE_OPTIONS).map(([name, declared]) => option(name, declared)),
  ...CORE_TOOL_NAMES.map((name): Claim => ({ kind: "tool", name })),
  ...CORE_PAGES.map((name): Claim => ({ kind: "page", name })),
  ...CORE_TABLE_KINDS.map((name): Claim => ({ kind: "table", name })),
  ...CORE_LAUNCHD_LABELS.map(launchd),
  ...CORE_DOCUMENTS.map((name): Claim => ({ kind: "document", name })),
];

/**
 * What a loaded module claims by what it declares alone (its definition and its manifest); no hook is called: its
 * pages (its manifest's), its kinds of calendar event, its tables, its addresses (its mounts, which it answers only with
 * routes, and its page's path), its commands and their options (an option of `import` that is a setting of its
 * connectors' imports among them, its alone: IMPORT_SETTING), its connectors, its launchd agents (those it
 * installs outside the server, and those its jobs and export rounds run as, which the Sources tab reads), and the
 * documents it writes. A platform's word is shared on purpose, and claims nothing.
 */
export function declaredClaims(module: LoadedModule): Claim[] {
  const { definition } = module;
  return [
    ...(module.pages ?? []).map((page): Claim => ({ kind: "page", name: page.key })),
    ...(definition.calendar ?? []).map((kind): Claim => ({ kind: "calendar kind", name: kind.kind })),
    ...(definition.tabs ?? []).map((tab): Claim => ({ kind: "table", name: tab.spec.kind })),
    ...(definition.routes ? (definition.mounts ?? []) : []).map(address),
    ...(definition.page ? [address(definition.page.path)] : []),
    ...(definition.commands?.names ?? []).map((name): Claim => ({ kind: "command", name })),
    ...Object.entries(definition.commands?.options ?? {}).map(([name, declared]) => option(name, declared)),
    ...Object.keys(definition.connectors?.importOptions ?? {}).map((name): Claim => ({ kind: "command option", name, shape: IMPORT_SETTING })),
    ...(definition.connectors?.connectors ?? []).map(({ manifest }): Claim => ({ kind: "connector", name: manifest.id })),
    ...(definition.outside ?? []).flatMap((thing) => (thing.kind === "launchd" ? [launchd(thing.label)] : [])),
    ...(definition.sources?.jobs ?? []).map((job) => launchd(job.label)),
    ...(definition.sources?.exports ?? []).map((feed) => launchd(feed.label)),
    ...(definition.documents ?? []).map((document): Claim => ({ kind: "document", name: document.file })),
  ];
}

/** Two ids in the order the modules are listed in (installed.ts's installedModules: by code unit). */
const byId = (a: { readonly id: string }, b: { readonly id: string }): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `modules` in the order claims are granted: those in the checkout's modules/ first, then those kept beside it, each by id. */
export function claimOrder<T extends { readonly id: string; readonly beside?: true }>(modules: readonly T[]): T[] {
  return [...modules].sort((a, b) => Number(a.beside === true) - Number(b.beside === true) || byId(a, b));
}

/**
 * Judges the declared claims of the modules on, in claimOrder: each refused one moves from `on` to `broken` (stage
 * "claims", its problem the refusal's sentence after its name); `off` is left as it is, and `on` and `broken` stay in
 * the ids' order. The Claims answered hold what was granted, for the hooks' claims to be granted after.
 */
export function settleClaims(modules: Modules): { modules: Modules; claims: Claims } {
  const claims = new Claims();
  const names = new Map(modules.on.map((module) => [module.id, module.name ?? module.id]));
  const nameOf = (id: string) => names.get(id) ?? id;
  const refused: BrokenModule[] = [];
  for (const module of claimOrder(modules.on)) {
    const refusal = claims.grant(module.id, declaredClaims(module));
    if (refusal) refused.push({ id: module.id, folder: module.folder, stage: "claims", problem: refusalSentence(module.id, refusal, nameOf), says: refusalPlain(refusal, nameOf) });
  }
  if (refused.length === 0) return { modules, claims };
  const out = new Set(refused.map((module) => module.id));
  return {
    modules: { on: modules.on.filter((module) => !out.has(module.id)), off: modules.off, broken: [...modules.broken, ...refused].sort(byId) },
    claims,
  };
}

const capitalised = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

/**
 * The whole sentence for the module `id` refused: its name ("Garden (garden)", or "The module garden" with none of its
 * own) and refusalWords. The one sentence wherever a module is broken at "claims": for what it declares (settleClaims)
 * and for what only its hooks or its services say it claims (compose.ts, running.ts).
 */
export const refusalSentence = (id: string, refusal: Refusal, nameOf: (id: string) => string = (id) => id): string =>
  `${capitalised(moduleWords(id, nameOf))} ${refusalWords(refusal, nameOf)}`;

/** A module as a sentence names it: "Garden (garden)" when it has a name of its own, else "the module <id>". */
const moduleWords = (id: string, nameOf: (id: string) => string): string => {
  const name = nameOf(id);
  return name === id ? `the module ${id}` : `${name} (${id})`;
};

/** Each kind of claim as a person reads it, with its article. */
const KIND_WORDS: Record<ClaimKind, string> = {
  page: "the page",
  "calendar kind": "the kind of calendar event",
  table: "the table",
  address: "the address",
  command: "the command",
  "command option": "the command option",
  connector: "the connector",
  tool: "the tool",
  service: "the service",
  "launchd agent": "the launchd agent",
  document: "the written document",
};

/** A claim in words: its kind and its name ("the command option --day"). */
const claimWords = (claim: Claim): string => `${KIND_WORDS[claim.kind]} ${claim.kind === "command option" ? `--${claim.name}` : claim.name}`;

/** How the address `address` stands to `other` (said as `said`), in words to follow it: ", which is under ...", ", which takes in ..."; "" for the same. */
const standingWords = (address: string, other: string, said: string): string => {
  const stands = standing(address, other);
  return stands === "under" ? `, which is under ${said}` : stands === "over" ? `, which takes in ${said}` : "";
};

/** How a refusal is worded: for the log, the commands and the door (the module claims, its holder holds, named with its id), or for a person on the Modules page (it asks for, its holder already has, by name alone). */
interface RefusalStyle {
  readonly claims: string;
  readonly holds: string;
  readonly by: (holder: string | null) => string;
}

/** A refusal's words in `style`, to follow whatever names the module. When what is held is not what was claimed (an address under another, a table where an address answers, an option declared another way), it says both. */
function refusalIn({ claim, held, holder }: Refusal, { claims, holds, by: named }: RefusalStyle): string {
  const by = named(holder);
  if (claim.kind === "command option" && held.kind === "command option") {
    return `${claims} ${claimWords(claim)} as ${claim.shape ?? "an option"}, which ${by} ${holds} as ${held.shape ?? "an option"}`;
  }
  if (claim.kind === "table" && held.kind === "address") {
    const at = tableAddress(claim.name);
    const rows = `${claims} ${claimWords(claim)}, whose rows the viewer answers at ${at}`;
    return standing(at, held.name) === "same" ? `${rows}, an address ${by} ${holds}` : `${rows}${standingWords(at, held.name, claimWords(held))} that ${by} ${holds}`;
  }
  if (claim.kind === "address" && held.kind === "table") {
    const at = tableAddress(held.name);
    return `${claims} ${claimWords(claim)}${standingWords(claim.name, at, at)}, where the viewer answers the rows of ${claimWords(held)} that ${by} ${holds}`;
  }
  if (claim.kind === "page" && held.kind === "address") {
    const at = consolePath(claim.name);
    const page = `${claims} ${claimWords(claim)}, at ${at} in the console`;
    return standing(at, held.name) === "same" ? `${page}, an address ${by} ${holds}` : `${page}${standingWords(at, held.name, claimWords(held))} that ${by} ${holds}`;
  }
  if (claim.kind === "address" && held.kind === "page") {
    const at = consolePath(held.name);
    return `${claims} ${claimWords(claim)}${standingWords(claim.name, at, at)}, the address of ${claimWords(held)} in the console, which ${by} ${holds}`;
  }
  if (claim.kind === "address" && standing(claim.name, held.name) !== "same") {
    return `${claims} ${claimWords(claim)}${standingWords(claim.name, held.name, claimWords(held))} that ${by} ${holds}`;
  }
  return `${claims} ${claimWords(claim)}, which ${by} ${holds}`;
}

/**
 * The one sentence for a refusal, to follow the module's name: "claims the address /life-archive/api/garden,
 * which Garden (garden) holds", its holder named by `nameOf` (a module's name by its id; its id when left out) and its id, or as
 * "the life archive itself". When what is held is not what was claimed (an address under another, a table where an
 * address answers, an option declared another way), it says both.
 */
export function refusalWords(refusal: Refusal, nameOf: (id: string) => string = (id) => id): string {
  return refusalIn(refusal, { claims: "claims", holds: "holds", by: (holder) => (holder === null ? "the life archive itself" : moduleWords(holder, nameOf)) });
}

/**
 * The same refusal as a person reads it on the Modules page, in a row that already names the module: "It asks for the
 * address /api/archive, which Friend Map already has." Its holder by name alone, as the page names modules.
 */
export function refusalPlain(refusal: Refusal, nameOf: (id: string) => string = (id) => id): string {
  return `It ${refusalIn(refusal, { claims: "asks for", holds: "already has", by: (holder) => (holder === null ? "the life archive itself" : nameOf(holder)) })}.`;
}
