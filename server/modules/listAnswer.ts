// What the Modules page reads (viewer/modulesWire.ts, GET /life-archive/api/modules): every module as the running
// server has it, joined with what is on disk now, and the difference between the two said per module as a restart
// waiting. Three places, per module:
//
//   the record    what the server did with it as it started (record.ts's StartRecord): on, off, broken at a step for a
//                 reason, or not loaded (a start without modules); and work of its that failed or died since, with when
//   the disk      what the module manager's list says now (server/manager/list.ts's listModules, over the modules found
//                 in the checkout and beside it, and the settings' switches, as they are at this request): its name, what
//                 it tracks, its version, whether it is switched on, where its code is
//   the change    the two compared by content, never by a file's time (the server writes settings.json itself as it
//                 starts): switched on or off since, its version or its code's folder changed, added, gone, or changed
//                 so that it would load now, or would not
//
// Said in plain words (words.ts), the technical reason beside them. Pure: its caller hands it every input, read afresh
// at each request; of the files it reads only what the manager's list does.

import type { PageChoice } from "../../src/pages.ts";
import { SDK_VERSION } from "../../src/sdkVersion.ts";
import type { ModuleNeeds, ModuleRow, ModulesAnswer, ModulesAttention, ModuleState } from "../../viewer/modulesWire.ts";
import { listModules, type ListedModule } from "../manager/list.ts";
import type { BrokenModule, BrokenStage, FoundModule, KeptBeside } from "./installed.ts";
import type { StartEntry, StartRecord } from "./record.ts";
import { brokenWords, changeWords, CORE_ONLY_WORDS, PENDING_WORDS, stoppedWords, type ModuleChange } from "./words.ts";

/**
 * What the answer reads of the record of the start: its entries, when it started, whether it was a start without
 * modules, the manifests of those off and not loaded, and, when the record keeps it, `found` (every installed module
 * as found then, which says the version of one that was on or broken). Without it that change is not said; nothing else
 * is lost.
 */
export type StartRead = Pick<StartRecord, "entries" | "startedAt" | "coreOnly" | "off" | "notLoaded" | "found">;

export interface ModuleListInput {
  readonly record: StartRead;
  /** The modules found in the checkout now (installed.ts's installedModules). */
  readonly installed: ReadonlyArray<(FoundModule | BrokenModule) & KeptBeside>;
  /** The settings' switches and pages now (settings.json's `modules` and `pages`). */
  readonly switches: Readonly<Record<string, boolean>>;
  readonly pages: PageChoice;
  /** This life archive's SDK version; its own unless given. */
  readonly sdk?: string;
  /** What needs the owner that is no one module's, found by the caller (settings that cannot be read now): said first among the answer's problems. */
  readonly problems?: readonly ModuleNeeds[];
}

const isBroken = (module: FoundModule | BrokenModule): module is BrokenModule => "problem" in module;

/** One module, as the three places say it. */
interface Joined {
  readonly id: string;
  /** What the server did with it as it started; none for one here now that was not then. */
  readonly start: StartEntry | undefined;
  /** As found as the server started, when the record keeps it. */
  readonly then: ((FoundModule | BrokenModule) & KeptBeside) | undefined;
  /** As found now, and as the manager's list has it; none for one whose folder is not here. */
  readonly now: ((FoundModule | BrokenModule) & KeptBeside) | undefined;
  readonly listed: ListedModule | undefined;
}

/** Whether `module` would be switched on at a restart, by the loader's rule (a package.json it cannot read is on unless switched off by name). */
const onNow = ({ now, listed }: Joined, switches: Readonly<Record<string, boolean>>): boolean =>
  now !== undefined && listed !== undefined && (isBroken(now) ? switches[now.id] !== false : listed.state !== "off");

/** Why `module`, on now, would not load as it is on disk now (its package.json or its range of the SDK: the manager's list's broken), or null. */
function diskProblem({ now, listed }: Joined): { stage: BrokenStage; problem: string } | null {
  if (!now || listed?.state !== "broken" || listed.problem === undefined) return null;
  return { stage: isBroken(now) ? now.stage : "range", problem: listed.problem };
}

/** What changed in `module` since the server started, by content. */
function changesOf(module: Joined, on: boolean): ModuleChange[] {
  const { start, then, now } = module;
  if (!now) return start ? [{ kind: "gone" }] : [];
  const problem = on ? diskProblem(module) : null;
  if (!start) {
    if (!on) return [];
    return [problem ? { kind: "would-not-load", ...problem } : { kind: "added" }];
  }
  const wasOn = start.state !== "off";
  if (!on) return wasOn ? [{ kind: "switched-off" }] : [];
  if (problem) return start.state === "broken" && start.problem === problem.problem ? [] : [{ kind: "would-not-load", ...problem }];
  const changes: ModuleChange[] = wasOn ? [] : [{ kind: "switched-on" }];
  if (then && !isBroken(then) && !isBroken(now) && then.version !== now.version) changes.push({ kind: "version", from: then.version, to: now.version });
  if (then && then.folder !== now.folder) changes.push({ kind: "moved", from: then.folder, to: now.folder });
  // One that broke at what the disk says (its package.json or its range) and that the disk says would load now.
  if (start.state === "broken" && (start.stage === "manifest" || start.stage === "range") && changes.length === 0) changes.push({ kind: "mended" });
  return changes;
}

/** The state a restart would leave `module` in, in a few words, when it differs from the one the server has. */
function pendingOf(module: Joined, on: boolean, changes: readonly ModuleChange[]): string | null {
  const { start, now } = module;
  if (!now) return start ? PENDING_WORDS.gone : null;
  if (changes.some((change) => change.kind === "would-not-load")) return PENDING_WORDS.broken;
  if (!start) return on ? PENDING_WORDS.on : null;
  if (start.state !== "off" && !on) return PENDING_WORDS.off;
  if (changes.some((change) => change.kind === "switched-on" || change.kind === "mended")) return PENDING_WORDS.on;
  return null;
}

/** What needs the owner about `module`, the most pressing first: it broke as the server started, its work stopped, it changed since. */
function needsOf(module: Joined, changes: readonly ModuleChange[]): ModuleNeeds[] {
  const { start } = module;
  return [
    ...start?.state === "broken" ? [{ kind: "broken" as const, ...brokenWords(start.stage, start.problem, start.says) }] : [],
    ...start?.state === "on" ? start.stopped.flatMap((stopped) => (stopped.how === "ended" ? [] : [{ kind: "stopped" as const, ...stoppedWords(stopped) }])) : [],
    ...changes.map((change) => ({ kind: "changed" as const, ...changeWords(change) })),
  ];
}

/** Where a row stands in the list: those that need the owner first (broken, then stopped, then changed), then on, then off, then not loaded. */
function rank(row: ModuleRow): number {
  const first = row.needs[0]?.kind;
  if (first) return { broken: 0, stopped: 1, changed: 2 }[first];
  return { on: 3, "not-loaded": 3, off: 4, broken: 0 }[row.state];
}

/** Every installed module as the running server has it, joined with what is on disk now and the difference said. */
export function moduleListAnswer({ record, installed, switches, pages, sdk = SDK_VERSION, problems: theirs = [] }: ModuleListInput): ModulesAnswer {
  const problems: ModuleNeeds[] = [...theirs];
  const list = listModules(installed, { switches, pages, sdk });
  const listed = new Map(list.modules.map((m) => [m.id, m]));
  const found = new Map(installed.map((m) => [m.id, m]));
  const started = new Map(record.entries().map((entry) => [entry.id, entry]));
  const foundThen = new Map([...record.off, ...record.notLoaded, ...(record.found ?? [])].map((m) => [m.id, m]));
  const coreOnly = record.coreOnly;
  const ids = [...new Set([...started.keys(), ...found.keys()])];

  const rows = ids.map((id): ModuleRow => {
    const module: Joined = {
      id,
      start: started.get(id),
      then: foundThen.get(id),
      now: found.get(id),
      listed: listed.get(id),
    };
    const { start, then, now, listed: shown } = module;
    const manifest = then && !isBroken(then) ? then : undefined;
    // The folder a running module's code came from is the one it started with, whatever is named now.
    const kept = start?.state === "on" ? (then ?? now) : (now ?? then);
    const on = onNow(module, switches);
    // In a start without modules, one switched on is not loaded; one switched off is off, as on any day.
    const state: ModuleState = coreOnly ? (on ? "not-loaded" : "off") : (start?.state ?? "off");
    // In a start without modules nothing is broken and no change can be taken up: every one on is not loaded, and coreOnly says why.
    const changes = coreOnly ? [] : changesOf(module, on);
    return {
      id,
      name: shown?.name ?? (now ? undefined : manifest?.lines.name) ?? id,
      tracks: shown?.tracks ?? (now ? undefined : manifest?.lines.tracks) ?? null,
      version: (now ? shown?.version : manifest?.version) ?? null,
      state,
      pending: coreOnly ? null : pendingOf(module, on, changes),
      from: kept?.beside ? { kind: "beside", folder: kept.folder } : { kind: "checkout" },
      needs: coreOnly ? [] : needsOf(module, changes),
    };
  });
  rows.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  // Every problem that is no one module's counts as broken, whatever its kind.
  const needs = rows.flatMap((row) => row.needs);
  const attention: ModulesAttention = problems.length > 0 || needs.some((n) => n.kind !== "changed") ? "broken" : needs.length > 0 ? "restart" : "none";
  return {
    sdk,
    started: new Date(record.startedAt).toISOString(),
    coreOnly: coreOnly ? { since: coreOnly.since, why: coreOnly.why, says: CORE_ONLY_WORDS.says, todo: CORE_ONLY_WORDS.todo } : null,
    attention,
    problems,
    modules: rows,
  };
}
