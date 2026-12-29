// The static demo's module switches (docs/demo.md's "Switching modules"): the demo holds the modules it was built with,
// and its visitor switches each on and off, as an archive's owner switches his (docs/modules.md's "Switches"). The
// console follows as it follows any archive's: the demo's backend (backend.ts) answers the settings, the tables, the
// sources and the Modules page as a server with exactly those modules on would (switchedSettings and the rest, below),
// so the rail, the pages, the calendar and Events' Tables leave out a module switched off, and not one view knows.
//
// Every module starts on. The visitor's own ticks (the gear's Modules, console/Settings.tsx) are kept in this browser
// alone, and each reloads the page, as a switch in an archive waits for its server's restart: the console reads which
// modules are on once, as it opens. Nothing is sent anywhere; a browser that keeps nothing finds every module on each
// time.

import type { ModulesAnswer } from "../modulesWire.ts";
import type { SourcesAnswer } from "../sourcesWire.ts";
import type { KindsAnswer, PageSettings } from "../wire.ts";

/** Where the visitor's ticks are kept in this browser. */
export const SWITCHES_KEY = "life-archive:demo-modules";

/** A module the demo holds, as the gear's Modules lists it: its id, its name, and whether it is on now. */
export interface DemoSwitch {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
}

/** This browser's storage, or null where it keeps nothing (blocked, a private window). */
function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The visitor's own ticks, by module id: on or off where they ticked one, nothing where they left it on. */
export function visitorTicks(kept: Storage | null = storage()): Record<string, boolean> {
  try {
    const read: unknown = JSON.parse(kept?.getItem(SWITCHES_KEY) ?? "{}");
    if (read === null || typeof read !== "object" || Array.isArray(read)) return {};
    return Object.fromEntries(Object.entries(read).filter((entry): entry is [string, boolean] => typeof entry[1] === "boolean"));
  } catch {
    return {};
  }
}

/** Keeps the visitor's tick of each module of `ids` (all on, or all off) in this browser: only those off are kept, as each starts on. */
export function keepTicks(ids: readonly string[], on: boolean, kept: Storage | null = storage()): void {
  const ticks = visitorTicks(kept);
  for (const id of ids) {
    if (on) delete ticks[id];
    else ticks[id] = false;
  }
  try {
    if (Object.keys(ticks).length === 0) kept?.removeItem(SWITCHES_KEY);
    else kept?.setItem(SWITCHES_KEY, JSON.stringify(ticks));
  } catch {
    // Kept nowhere: the page goes on with every module on.
  }
}

/** The modules on now, of those the demo holds (`held`): each as the visitor ticked it, else on. */
export function onNow(held: readonly string[], ticks: Readonly<Record<string, boolean>> = visitorTicks()): Set<string> {
  return new Set(held.filter((id) => ticks[id] ?? true));
}

/** The modules the demo holds: those on in the settings its server recorded (the build records with every one on). */
export const heldIn = (recorded: PageSettings): string[] => Object.keys(recorded.modules).filter((id) => recorded.modules[id] === true);

/** The settings as a server with exactly `on` of the modules on would answer them: the others switched off, and nothing of theirs told. */
export function switchedSettings(recorded: PageSettings, on: ReadonlySet<string>): PageSettings {
  const only = <T>(record: Readonly<Record<string, T>> | undefined) => record && Object.fromEntries(Object.entries(record).filter(([id]) => on.has(id)));
  return {
    ...recorded,
    modules: Object.fromEntries(Object.entries(recorded.modules).map(([id, was]) => [id, was && on.has(id)])),
    moduleSettings: only(recorded.moduleSettings) ?? {},
    ...(recorded.moduleNames ? { moduleNames: only(recorded.moduleNames) } : {}),
    ...(recorded.claimOrder ? { claimOrder: recorded.claimOrder.filter((id) => on.has(id)) } : {}),
  };
}

/** The tables as such a server lists them: none of a module switched off. */
export const switchedKinds = (recorded: KindsAnswer, on: ReadonlySet<string>, held: readonly string[]): KindsAnswer => ({
  ...recorded,
  kinds: recorded.kinds.filter((kind) => kind.module === undefined || !held.includes(kind.module) || on.has(kind.module)),
});

/** The sources as such a server lists them: no connector of a module switched off. */
export const switchedSources = (recorded: SourcesAnswer, on: ReadonlySet<string>, held: readonly string[]): SourcesAnswer => ({
  ...recorded,
  rows: recorded.rows.filter((row) => row.module === undefined || !held.includes(row.module) || on.has(row.module)),
});

/**
 * The Modules page's answer in the demo: the modules it holds, each on or off as switched now, nothing waiting on a
 * restart (a tick has reloaded the page), nothing needing the owner of one switched off, and what needs him worked out
 * again from those left, as the server does; the modules this demo does not hold are not listed, as they are not in it.
 */
export function switchedModules(recorded: ModulesAnswer, on: ReadonlySet<string>, held: readonly string[]): ModulesAnswer {
  const modules = recorded.modules
    .filter((row) => held.includes(row.id))
    .map((row) => ({ ...row, state: on.has(row.id) ? ("on" as const) : ("off" as const), pending: null, needs: on.has(row.id) ? row.needs : [] }));
  const needs = modules.flatMap((row) => row.needs);
  const attention = recorded.problems.length > 0 || needs.some((n) => n.kind !== "changed") ? "broken" : needs.length > 0 ? "restart" : "none";
  return { ...recorded, attention, modules };
}

/** The modules the demo holds, by name, each on or off now: what the gear's Modules ticks. */
export function switchesOf(recorded: PageSettings, on: ReadonlySet<string>): DemoSwitch[] {
  return heldIn(recorded)
    .map((id) => ({ id, name: recorded.moduleNames?.[id] ?? id, on: on.has(id) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

let told: readonly DemoSwitch[] = [];

/** The switches the demo's backend worked out as it answered the settings (keepSwitches): none outside the demo. */
export const demoSwitches = (): readonly DemoSwitch[] => told;

/** Kept by the demo's backend as it answers the settings, before the console loads. */
export function keepSwitches(switches: readonly DemoSwitch[]): void {
  told = switches;
}

/**
 * The visitor switched the modules `ids` on or off (one module's tick, or every module at once): kept in this browser,
 * and the page opened again, once, with them so.
 */
export function switchModules(ids: readonly string[], on: boolean): void {
  keepTicks(ids, on);
  globalThis.location.reload();
}
