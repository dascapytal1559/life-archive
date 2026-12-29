// The record of the server's start (serverLayer.ts's RunningModules): made once the modules are composed and their
// services built, and kept for the server's life, it says for every installed module how the server left it, running,
// switched off, broken (and for one broken, where it stopped and why: installed.ts's BrokenStage) or not loaded (every
// one, when the server was started without modules: `coreOnly`), and what has
// happened to it since: its work stopped (running.ts), with when and why. The agents' door reads it at each call
// (mcp/door.ts's offParts), so a module that broke after the modules were first listed is said there too, and the
// Modules page's route reads it. Plain: a list kept in memory, which only the server writes.

import type { BrokenModule, BrokenStage, FoundModule, InstalledModule } from "./installed.ts";

/** A module's work that stopped while the server ran (running.ts): when, how, and why in words. */
export interface WorkStopped {
  /** When it stopped, in ms. */
  readonly at: number;
  /** It failed (an error it gave), died (a defect: a throw, a bug), or simply ended. */
  readonly how: "failed" | "died" | "ended";
  /** What it failed or died with; for one that ended, that it did. */
  readonly why: string;
}

/** One installed module as the server left it, and what happened to it since. */
export type StartEntry =
  | { readonly id: string; readonly state: "on"; readonly stopped: readonly WorkStopped[] }
  | { readonly id: string; readonly state: "off" }
  | { readonly id: string; readonly state: "broken"; readonly stage: BrokenStage; readonly problem: string; readonly says?: string }
  | { readonly id: string; readonly state: "not-loaded" };

/** A start without modules, asked for with the module manager (server/manager/coreOnly.ts): since when, and why, when that was said. */
export interface CoreOnly {
  readonly since: string;
  readonly why: string | null;
}

/** Every installed module as the server started it, and what happened to each since. */
export class StartRecord {
  /** When the server's modules were composed, in ms. */
  readonly startedAt: number;
  /** The modules switched off, as found (one whose package.json could not be read among them, switched off by name). */
  readonly off: ReadonlyArray<FoundModule | BrokenModule>;
  /** The modules broken, at whichever step, in ids' order. */
  readonly broken: readonly BrokenModule[];
  /** The modules installed and not loaded, as found: every one switched on, in a start without modules; none otherwise. */
  readonly notLoaded: ReadonlyArray<FoundModule | BrokenModule>;
  /** Set when the server was started without modules. */
  readonly coreOnly: CoreOnly | null;
  /**
   * Every installed module as it was found as the server started, before anything of it was judged: what its manifest
   * said then (its version among it), which is how a change since is told (listAnswer.ts). Left out by a caller that
   * does not keep it: then a running module's version is not compared.
   */
  readonly found?: ReadonlyArray<FoundModule | BrokenModule>;
  private readonly running: ReadonlyMap<string, WorkStopped[]>;

  constructor(
    { on, off, broken, notLoaded = [], coreOnly = null, found }: {
      on: readonly InstalledModule[];
      off: ReadonlyArray<FoundModule | BrokenModule>;
      broken: readonly BrokenModule[];
      notLoaded?: ReadonlyArray<FoundModule | BrokenModule>;
      coreOnly?: CoreOnly | null;
      found?: ReadonlyArray<FoundModule | BrokenModule>;
    },
    startedAt: number,
  ) {
    this.startedAt = startedAt;
    this.off = off;
    this.broken = [...broken].sort((a, b) => a.id.localeCompare(b.id));
    this.notLoaded = notLoaded;
    this.coreOnly = coreOnly;
    if (found !== undefined) this.found = found;
    this.running = new Map(on.map((m) => [m.id, []]));
  }

  /** Every installed module, in ids' order. */
  entries(): StartEntry[] {
    const entries: StartEntry[] = [
      ...[...this.running].map(([id, stopped]): StartEntry => ({ id, state: "on", stopped: [...stopped] })),
      ...this.off.map((m): StartEntry => ({ id: m.id, state: "off" })),
      ...this.broken.map((m): StartEntry => ({ id: m.id, state: "broken", stage: m.stage, problem: m.problem, ...(m.says ? { says: m.says } : {}) })),
      ...this.notLoaded.map((m): StartEntry => ({ id: m.id, state: "not-loaded" })),
    ];
    return entries.sort((a, b) => a.id.localeCompare(b.id));
  }

  /** The ids of the modules running. */
  on(): string[] {
    return [...this.running.keys()];
  }

  /** Notes that the running module `id`'s work stopped; one not running is no business of this record's. */
  workStopped(id: string, stopped: WorkStopped): void {
    this.running.get(id)?.push(stopped);
  }
}
