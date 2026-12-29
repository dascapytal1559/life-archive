// The composed modules as the server runs them (serverLayer.ts; compose.ts calls their hooks): the services each offers,
// built, and the work each does, run. Both are Effect's (docs/effect.md: what is held across operations, background
// work), and both are one module's at a time, so one module's failure is that module's alone:
//
//   services  each module's Layer built in a scope of its own under the server's, so one that fails as it is built
//             (after its `services` answered it) lets go of what it had built and breaks that module, at "hooks",
//             while the server's Layer and every other module's services stand; each key a module's Layer offers is
//             a claim (claims.ts), granted in the order claims are granted, so a second module offering a service
//             another offers already is refused whole, at "claims", rather than the last one winning; what they offer
//             is one Context, provided below the routes and the work
//   work      each module's work in a fiber of the server's scope, interrupted as the server stops, which says
//             nothing; watched, so work that fails, dies or simply ends is said in the log with the module's id and
//             why, and noted in the record of the start (record.ts) with when. The module stays on and nothing restarts
//             it: a retry is the module's own policy, written into its work.

import { Cause, Clock, Context, Effect, Exit, Layer, Scope } from "effect";
import { claimOrder, Claims, type Claim } from "./claims.ts";
import { namesOf, refusedAt, type Claiming, type ComposedModule } from "./compose.ts";
import type { BrokenModule } from "./installed.ts";
import type { StartRecord, WorkStopped } from "./record.ts";
import { modulePaths } from "./store.ts";

/** What a cause says, in one line: the error's or the defect's message, else Effect's own words for it. */
export function causeWords(cause: Cause.Cause<unknown>): string {
  const squashed = Cause.squash(cause);
  return (squashed instanceof Error ? squashed.message : typeof squashed === "string" ? squashed : Cause.pretty(cause)).replace(/\s+/g, " ").trim();
}

/** The modules' services, built: the Context of all they offer, the modules whose services stood, and those broken as theirs were built. */
export interface BuiltServices {
  readonly services: Context.Context<never>;
  readonly on: readonly ComposedModule[];
  readonly broken: readonly BrokenModule[];
}

/**
 * Builds each of `modules`' services (compose.ts's `services` answer), in the order claims are granted (claimOrder;
 * the lists answered in the modules' own order), each in a scope of its own forked from this one, so what one built
 * lives as long as the server and is let go as it stops. One that fails as it is built has its own scope closed at once
 * and is broken at "hooks"; one that offers a service another holds (each key it offers, a claim through `claims`) has
 * it closed too and is refused at "claims". A module that broke lets go of its claims. One that offers none stands as it is.
 */
export const buildModuleServices = (modules: readonly ComposedModule[], { claims = new Claims() }: Claiming = {}): Effect.Effect<BuiltServices, never, Scope.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const nameOf = namesOf(modules);
    const offered = new Map<string, Context.Context<never>>();
    const refused = new Map<string, BrokenModule>();
    for (const module of claimOrder(modules)) {
      const layer = module.answers.services;
      if (!layer) continue;
      const itsScope = yield* Scope.fork(scope);
      const built = yield* Effect.exit(Layer.buildWithScope(layer, itsScope));
      if (Exit.isFailure(built)) {
        yield* Scope.close(itsScope, built);
        refused.set(module.id, { id: module.id, folder: module.folder, stage: "hooks", problem: `its services failed as they were built: ${causeWords(built.cause)}`, paths: modulePaths(module.definition) });
        claims.release(module.id);
        continue;
      }
      // What the module's Layer offers, without the memo map Effect adds to every Context a Layer is built into, which is
      // the server's own to keep, never a module's to offer.
      const own = Context.omit(Layer.CurrentMemoMap)(built.value);
      const keys = [...own.mapUnsafe.keys()].map((name): Claim => ({ kind: "service", name }));
      const refusal = claims.grant(module.id, keys);
      if (refusal) {
        yield* Scope.close(itsScope, Exit.void);
        refused.set(module.id, refusedAt(module, refusal, nameOf));
        claims.release(module.id);
        continue;
      }
      offered.set(module.id, own as Context.Context<never>);
    }
    const on = modules.filter((m) => !refused.has(m.id));
    const services = on.reduce((all, m) => (offered.has(m.id) ? Context.merge(all, offered.get(m.id)!) : all), Context.empty() as Context.Context<never>);
    return { services, on, broken: modules.flatMap((m) => (refused.has(m.id) ? [refused.get(m.id)!] : [])) };
  });

/** How a module's work ended, said: null when it was interrupted (the server stopping), which is no stop to say. */
export function stoppedBy(exit: Exit.Exit<void, unknown>, at: number): WorkStopped | null {
  if (Exit.isSuccess(exit)) return { at, how: "ended", why: "it ended" };
  if (Cause.hasInterruptsOnly(exit.cause)) return null;
  return { at, how: Cause.hasFails(exit.cause) ? "failed" : "died", why: causeWords(exit.cause) };
}

/**
 * Runs each of `modules`' work (compose.ts's `work` answer), each in a fiber of this scope, interrupted as the scope
 * closes. Each is watched: when it fails, dies or ends, `log` says so in one line naming the module, and `record`
 * keeps when and why. Its failure is kept there, not thrown on: the fiber ends quietly, and nothing restarts it.
 */
export const runModuleWork = (modules: readonly ComposedModule[], record: StartRecord, log: (line: string) => void): Effect.Effect<void, never, Scope.Scope> =>
  Effect.forEach(
    modules.flatMap((m) => (m.answers.work ? [{ id: m.id, work: m.answers.work }] : [])),
    ({ id, work }) =>
      Effect.forkScoped(
        work.pipe(
          Effect.exit,
          Effect.flatMap((exit) =>
            Effect.map(Clock.currentTimeMillis, (at) => {
              const stopped = stoppedBy(exit, at);
              if (!stopped) return;
              record.workStopped(id, stopped);
              // Work that ends had no more to do (a one-shot at start, a watch with nothing to watch): said, and no stop.
              log(stopped.how === "ended"
                ? `[modules] the ${id} module's work ended: it had no more to do`
                : `[modules] the ${id} module's work stopped: it ${stopped.how}: ${stopped.why}; the module stays on, and its work runs again when the server restarts`);
            }),
          ),
        ),
      ),
    { discard: true },
  );
