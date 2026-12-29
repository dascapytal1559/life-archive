// What the loaded modules answer as they start (docs/modules.md's "How the core finds and loads a module"): each
// module's hooks (sdk/server.ts's `events`, `services`, `routes`, `agents`, `edits`, `viewerSettings`, `work`, `rowsErased`, `nightsSlept` and `refileDay`), each
// called once, here and nowhere else, under one catch per module, and what they answer kept on the module, where every
// reader of a hook reads it from (the archive's calendar and host, the viewer's owners, the tables' edits, the agents'
// door, the routes, the page's settings, the work, the calendar's erase, the days' closes, their re-file). A module runs whole or is broken whole: a hook that throws, or
// answers what the core cannot take (an editor for a table not its own, or one its table's declaration does not fit; a
// tool whose name is not snake_case, does not begin with its id or does not say its kind, ../mcp/tool.ts's
// toolKindProblem; an answer of the wrong shape), breaks the module at
// "hooks", naming the hook, and nothing of it is kept, so nothing of it is registered. What only a hook's answer says a
// module claims, its tools' names, is granted here through the claims the modules' declarations were judged by
// (claims.ts), in the order claims are granted (claimOrder): a tool another module or the life archive holds refuses the
// module whole, at "claims". The services a module's Layer builds, which can fail only as they are built, and the keys
// they offer, which are claims too, are judged where they are built (running.ts).
//
// Before a module is composed it is made ready (readyModules): given what every hook is given, the archive's folder,
// its database when it has one, and the running archive's calendar and live connectors (ModuleLive), which a module
// reaches only while the archive is open: before it, or when it could not be opened, each throws the archive's error, so
// a module's reads still answer and its writes say why not.
//
// Plain code: calling a hook and judging its answer cannot wait, and the callers (archive/index.ts as the archive opens,
// and the server's Layer when the archive could not open) say what broke in their own place.

import { Effect, Layer } from "effect";
import type { ModuleCalendar, ModuleContext, ModuleEvents, ModuleLive, ModuleStore as ModuleStoreContext } from "../../sdk/server.ts";
import type { CalendarRow, RowKey } from "../calendar/rows.ts";
import type { EventOwner } from "../calendar/owners.ts";
import type { DayRefile, NightSlept } from "../../src/dayCloses.ts";
import type { TableEditor } from "../edits/editor.ts";
import type { RouteError } from "../errors.ts";
import { handler, type Route } from "../jsonApi.ts";
import { TOOL_NAME, toolKindProblem, type Access, type AgentTool } from "../mcp/tool.ts";
import type { Tab } from "../viewer/tab.ts";
import { Claims, claimOrder, refusalPlain, refusalSentence, type Claim, type Refusal } from "./claims.ts";
import type { BrokenModule } from "./installed.ts";
import { modulePaths, type ModuleStore, type ModuleStores } from "./store.ts";

/** A module with its store and what it is given: its context, the same object for every hook. */
export interface ReadyModule extends ModuleStore {
  readonly context: ModuleContext & ModuleLive & { readonly db?: unknown };
}

/** What the running archive lends the modules (ModuleLive), by module id; or the archive's error, while it is not open. */
export type Lending = ((id: string) => ModuleLive) | Error;

/**
 * Each loaded module with its context: the archive's folder, its database when it has one, and the archive's calendar
 * and live connectors from `lending`, which throw the archive's error while it is not open.
 */
export function readyModules(stores: Pick<ModuleStores, "on">, folder: string, lending: Lending): ReadyModule[] {
  return stores.on.map((store) => ({ ...store, context: moduleContext(store, folder, lending) }));
}

function moduleContext(store: ModuleStore, folder: string, lending: Lending): ReadyModule["context"] {
  const live: ModuleLive = lending instanceof Error ? notOpen(lending) : lending(store.id);
  const base: ModuleContext & ModuleLive = { folder, ...live };
  return store.db ? ({ ...base, db: store.db } satisfies ModuleStoreContext & ModuleLive) : base;
}

/** The archive's calendar and live connectors while the archive is not open: each use throws its error. */
function notOpen(error: Error): ModuleLive {
  const fail = (): never => {
    throw new Error(`the archive is not available: ${error.message}`);
  };
  const calendar: ModuleCalendar = { push: fail, replace: fail, forget: fail, rowsAt: fail, rowsBetween: fail, peopleNamed: fail, setWhere: fail, replaceWhere: fail };
  return { calendar, pausingLive: fail, host: { statuses: fail, manifests: fail, sendingPlatforms: fail, sender: fail }, contentLog: { record: fail } };
}

/** What a module answered as it started, each hook called once; a hook it does not declare answers nothing. */
export interface ModuleAnswers {
  /** Its answers for its calendar rows (`events`). */
  readonly events?: ModuleEvents;
  /** The services it offers, as a Layer not yet built (`services`): built, and judged, by the server alone (running.ts). */
  readonly services?: Layer.Layer<never>;
  /** Its one route, at MODULES_API/<id> and its `mounts` (`routes`); its own services' types widened to the core's here, once. */
  readonly routes?: Route<RouteError, never>;
  /** What it offers agents at the MCP door (`agents`), each tool's name already held to the rule. */
  readonly agents?: { readonly about: string; readonly tools: readonly AgentTool[] };
  /** Its editors for its own tables (`edits`), each fitting its table's declaration; none when it declares none. */
  readonly editors: readonly TableEditor[];
  /** What its page half is told (`viewerSettings`), when it tells it anything: plain JSON. */
  readonly viewerSettings?: { readonly told: unknown };
  /** Its work while the server runs (`work`), not yet run: the server runs it in a fiber of its own (running.ts). */
  readonly work?: Effect.Effect<void>;
  /** What it does when rows of the calendar are erased for good (`rowsErased`): the archive's forget calls it (archive/index.ts). */
  readonly rowsErased?: (keys: readonly RowKey[]) => void;
  /** Its nights as they are now (`nightsSlept`): what the days' closes are worked out from (server/calendar/dayCloses.ts). */
  readonly nightsSlept?: () => readonly NightSlept[];
  /** Its re-file of a day whose close moved (`refileDay`): what the server's re-file asks of it (server/calendar/refile.ts), and `npm run archive -- refile`. */
  readonly refileDay?: (refile: DayRefile, apply: boolean) => Effect.Effect<readonly string[], Error>;
}

/** A module composed: ready, with what its hooks answered. */
export interface ComposedModule extends ReadyModule {
  readonly answers: ModuleAnswers;
}

/** The modules composed: those that answered whole, in the order given, and those that broke, at "hooks". */
export interface Composed {
  readonly on: readonly ComposedModule[];
  readonly broken: readonly BrokenModule[];
}

/** A module's hooks, in the order they are called; the first that fails stops the rest. */
export const HOOKS = ["events", "services", "routes", "agents", "edits", "viewerSettings", "work", "rowsErased", "nightsSlept", "refileDay"] as const;
export type Hook = (typeof HOOKS)[number];

/** A hook that threw, or answered what the core cannot take: why, in words that name the hook. */
class HookFailed extends Error {}

/**
 * `hook`'s answer, or HookFailed naming it, with what it threw. A hook answers at once: one that answers a promise (an
 * async hook) is refused, and what that promise fails with later is caught, so it stops nothing.
 */
function asked<T>(hook: Hook, ask: () => T): T {
  let answer: T;
  try {
    answer = ask();
  } catch (error) {
    throw new HookFailed(`its ${hook} failed as it started: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (isThenable(answer)) {
    Promise.resolve(answer).catch(() => {});
    throw refused(hook, "a promise (an async hook): a hook answers at once");
  }
  return answer;
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  (typeof value === "object" || typeof value === "function") && value !== null && typeof (value as { then?: unknown }).then === "function";

/** HookFailed for an answer of `hook` the core cannot take. */
const refused = (hook: Hook, why: string): HookFailed => new HookFailed(`its ${hook} answered what the core cannot take: ${why}`);

const isFunction = (value: unknown): value is (...args: never[]) => unknown => typeof value === "function";

/**
 * What is wrong with `editor`, given for the table `tab` (one of its module's own, or none there is), in words; or
 * null. A table edited declares fields to edit, and one that takes rows of the captain's own (its `own`) is given an
 * editor that adds, deletes and undoes them, while one that does not is given none that adds. Compose holds each
 * module's editors to it, so a module's mistake breaks that module; the tables' edits (edits/edits.ts) hold it too.
 */
export function editorProblem(editor: Pick<TableEditor, "table" | "add" | "remove" | "undoRow">, tab: Tab | undefined): string | null {
  if (!tab?.spec.edits?.length) return `an editor was given for the ${editor.table} table, which ${tab ? "declares no fields to edit" : "there is not"}`;
  const adds = Boolean(editor.add && editor.remove && editor.undoRow);
  if (Boolean(tab.spec.own) === adds) return null;
  return tab.spec.own
    ? `the ${editor.table} table takes rows of the captain's own, but its editor cannot add, delete and undo them`
    : `the ${editor.table} table's editor adds rows, but the table declares none of the captain's own (own)`;
}

/** Calls `module`'s hooks (those of `hooks`: every one, unless given), each once, and judges what they answer: the module composed, or broken at "hooks". */
export function composeModule(module: ReadyModule, hooks: readonly Hook[] = HOOKS): ComposedModule | BrokenModule {
  try {
    return { ...module, answers: answersOf(module, hooks) };
  } catch (error) {
    if (!(error instanceof HookFailed)) throw error;
    return { id: module.id, folder: module.folder, stage: "hooks", problem: error.message, paths: modulePaths(module.definition) };
  }
}

/**
 * How the modules' claims are judged as they are composed: `claims`, those granted so far (the modules' declared claims,
 * settled before their databases opened: claims.ts's settleClaims; the life archive's own alone when not given).
 */
export interface Claiming {
  readonly claims?: Claims;
}

/**
 * How the modules are composed: how their claims are judged (Claiming), and which of their hooks are asked (`hooks`:
 * every one, unless given). The server asks them all, as it runs all a module offers. A command asks only those it reads
 * (`npm run archive`: a module's answers for its calendar rows, and its editors for `edits`), `rowsErased`, since a command
 * may erase a row (an entry kept aside, a repair), `nightsSlept`, since a command may import nights, and `refileDay` for
 * `refile`'s dry run, so the rest stay uncalled there: a hook is a module's own code, which
 * may open or write what it likes, and a command that reads a day should not build every module's routes, services and
 * tools to do it. A hook not asked answers nothing, as one not declared.
 */
export interface Composing extends Claiming {
  readonly hooks?: readonly Hook[];
}

/**
 * Each of `modules` composed (composeModule) and its tools granted, in the order claims are granted (claimOrder): those
 * that answered whole, and those broken at "hooks" or refused at "claims", each list in the modules' own order. A module
 * that breaks lets go of every claim it held, so it holds nothing (claims.ts's release).
 */
export function composeModules(modules: readonly ReadyModule[], { claims = new Claims(), hooks = HOOKS }: Composing = {}): Composed {
  const nameOf = namesOf(modules);
  const on = new Set<string>();
  const done = new Map<string, ComposedModule | BrokenModule>();
  for (const module of claimOrder(modules)) {
    let composed = composeModule(module, hooks);
    if ("answers" in composed) {
      const tools = (composed.answers.agents?.tools ?? []).map((tool): Claim => ({ kind: "tool", name: tool.name }));
      const refusal = claims.grant(module.id, tools);
      if (refusal) composed = refusedAt(module, refusal, nameOf);
      else on.add(module.id);
    }
    if (!on.has(module.id)) claims.release(module.id);
    done.set(module.id, composed);
  }
  const all = modules.map((module) => done.get(module.id)!);
  return { on: all.filter((m): m is ComposedModule => "answers" in m), broken: all.filter((m): m is BrokenModule => !("answers" in m)) };
}

/** Each of `modules`' names as a refusal says it, by id: its name when its package.json states one, else its id. */
export const namesOf = (modules: ReadonlyArray<{ readonly id: string; readonly name?: string }>) => {
  const names = new Map(modules.map((m) => [m.id, m.name ?? m.id]));
  return (id: string): string => names.get(id) ?? id;
};

/**
 * `module` refused for a claim only its hooks or its services made (a tool's name, a service's key), at "claims": the
 * sentence settleClaims says of a declared claim (claims.ts's refusalWords, after the module's name). It answers
 * nothing at its own addresses, as one refused for a declared claim does: no 503 there.
 */
export function refusedAt(module: { readonly id: string; readonly folder: string }, refusal: Refusal, nameOf: (id: string) => string): BrokenModule {
  return { id: module.id, folder: module.folder, stage: "claims", problem: refusalSentence(module.id, refusal, nameOf), says: refusalPlain(refusal, nameOf) };
}

/** What `module`'s hooks answer, each of `hooks` asked once in HOOKS' order; HookFailed for the first that fails. */
function answersOf({ id, definition: given, context }: ReadyModule, hooks: readonly Hook[]): ModuleAnswers {
  // A hook not asked is as one not declared: it is never called, and answers nothing.
  const d = hooks.length === HOOKS.length ? given : { ...given, ...Object.fromEntries(HOOKS.filter((hook) => !hooks.includes(hook)).map((hook) => [hook, undefined])) } as typeof given;
  const events = d.events && asked("events", () => d.events!(context as never));
  if (events !== undefined && !(isFunction(events?.labelPeople) && isFunction(events?.detail) && isFunction(events?.rows))) {
    throw refused("events", "its answers for its calendar rows lack labelPeople, detail or rows");
  }
  const services = d.services && asked("services", () => d.services!(context as never));
  if (services !== undefined && !Layer.isLayer(services)) throw refused("services", "what it offers is not a Layer");
  const routes = d.routes && asked("routes", () => d.routes!(context as never));
  if (routes !== undefined && !isFunction(routes)) throw refused("routes", "its route is not a function of a request");
  const agents = d.agents && asked("agents", () => d.agents!(context as never));
  if (agents !== undefined) toolsProblem(id, agents);
  const editors = d.edits ? asked("edits", () => d.edits!(context as never)) : [];
  if (!Array.isArray(editors)) throw refused("edits", "its editors are not a list");
  const own = given.tabs ?? [];
  for (const editor of editors as readonly TableEditor[]) {
    const tab = own.find((t) => t.spec.kind === editor?.table);
    if (!tab) throw refused("edits", `an editor for the ${String(editor?.table)} table, which is not its own`);
    const problem = editorProblem(editor, tab);
    if (problem) throw refused("edits", problem);
  }
  const viewerSettings = d.viewerSettings && { told: asked("viewerSettings", (): unknown => d.viewerSettings!()) };
  // Plain JSON, as the page is told it: what JSON cannot write fails here, not as the page asks.
  if (viewerSettings) asked("viewerSettings", () => JSON.stringify(viewerSettings.told));
  const work = d.work && asked("work", () => d.work!(context as never));
  if (work !== undefined && !Effect.isEffect(work)) throw refused("work", "its work is not an Effect");
  const erased = d.rowsErased && asked("rowsErased", () => d.rowsErased!(context as never));
  if (erased !== undefined && !isFunction(erased)) throw refused("rowsErased", "what it does with erased rows is not a function of their keys");
  const nights = d.nightsSlept && asked("nightsSlept", () => d.nightsSlept!(context as never));
  if (nights !== undefined && !isFunction(nights)) throw refused("nightsSlept", "its nights are not a function that reads them");
  const refile = d.refileDay && asked("refileDay", () => d.refileDay!(context as never));
  if (refile !== undefined && !isFunction(refile)) throw refused("refileDay", "its re-file is not a function of a day's move");
  return {
    ...(events ? { events: events as ModuleEvents } : {}),
    ...(services ? { services: services as Layer.Layer<never> } : {}),
    ...(routes ? { routes: routes as Route<RouteError, never> } : {}),
    ...(agents ? { agents: agents as unknown as ModuleAnswers["agents"] } : {}),
    editors: editors as readonly TableEditor[],
    ...(viewerSettings ? { viewerSettings } : {}),
    ...(work ? { work: work as Effect.Effect<void> } : {}),
    ...(erased ? { rowsErased: erased as (keys: readonly RowKey[]) => void } : {}),
    ...(nights ? { nightsSlept: nights as () => readonly NightSlept[] } : {}),
    ...(refile ? { refileDay: refile as (refile: DayRefile, apply: boolean) => Effect.Effect<readonly string[], Error> } : {}),
  };
}

/** HookFailed for the first of `agents`' tools whose name the door cannot take: snake_case, the module's id first, its kind said (toolKindProblem). */
function toolsProblem(id: string, agents: unknown): void {
  const { about, tools } = (agents ?? {}) as { about?: unknown; tools?: unknown };
  if (typeof about !== "string" || !Array.isArray(tools)) throw refused("agents", "what it offers agents is not { about, tools }");
  const prefix = toolPrefix(id);
  for (const tool of tools as ReadonlyArray<{ name?: unknown; access?: unknown; destructive?: unknown }>) {
    const name = typeof tool?.name === "string" ? tool.name : null;
    if (name === null) throw refused("agents", "a tool with no name");
    if (!TOOL_NAME.test(name)) throw refused("agents", `the tool ${name}, whose name is not snake_case`);
    if (!name.startsWith(prefix)) throw refused("agents", `the tool ${name}, whose name does not begin with ${prefix}`);
    const kind = toolKindProblem({ name, access: tool.access as Access, destructive: tool.destructive as true | undefined });
    if (kind !== null) throw refused("agents", kind);
  }
}

/** What every tool of the module `id` begins with: its id, snake_case, and an underscore (rituals_). */
export const toolPrefix = (id: string): string => `${id.replace(/-/g, "_")}_`;

/** The calendar's owners among the composed modules, for the viewer's reads (server/calendar/owners.ts), by module id. */
export function moduleOwners(modules: readonly ComposedModule[]): Map<string, EventOwner> {
  return new Map(modules.flatMap(({ id, answers: { events } }) => (events ? [[id, {
    labelPeople: (ids: readonly number[]) => events.labelPeople(ids),
    detail: (kind: string, origin: string, nativeId: string) => events.detail(kind, origin, nativeId),
    hiddenPeople: (ids: readonly number[]) => events.hiddenPeople?.(ids) ?? [],
  } satisfies EventOwner] as const] : [])));
}

/** What each composed module would push into the calendar now, by module id, for the rebuild and the drift check (server/calendar/push.ts). */
export function moduleRows(modules: readonly ComposedModule[]): Map<string, () => CalendarRow[]> {
  return new Map(modules.flatMap(({ id, answers: { events } }) => (events ? [[id, () => events.rows()] as const] : [])));
}

/** What each composed module tells its page (viewer/wire.ts's PageSettings' moduleSettings), by its id: those that tell it anything. */
export function moduleViewerSettings(modules: readonly ComposedModule[]): Record<string, unknown> {
  return Object.fromEntries(modules.flatMap(({ id, answers }) => (answers.viewerSettings ? [[id, answers.viewerSettings.told] as const] : [])));
}

/** Each composed module's editors for its tables, in the modules' order. */
export const moduleEditors = (modules: readonly ComposedModule[]): TableEditor[] => modules.flatMap((m) => m.answers.editors);

/** The paths outside MODULES_API each composed module's route answers too (sdk/server.ts's `mounts`), by the path. */
export function moduleMounts(modules: readonly ComposedModule[]): Array<{ path: string; id: string }> {
  return modules.flatMap((m) => (m.answers.routes ? (m.definition.mounts ?? []).map((path) => ({ path, id: m.id })) : []));
}

/**
 * A composed module's route as node:http's handler, run with the services of the Effect that makes it (the server's
 * Layer, which provides every module's own services beside the core's); null for one with no route.
 */
export const moduleHandler = (module: ComposedModule) => (module.answers.routes ? handler(module.answers.routes) : Effect.succeed(null));
