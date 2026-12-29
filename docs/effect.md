# Writing Effect here

The archive is TypeScript and [Effect](https://effect.website) (`effect`, 4.x, pinned in package.json).
Use Effect for server orchestration, cross-operation resource ownership, background work, cancellation, retries, timeouts, bounded concurrency, shared effectful services, and HTTP/MCP request composition. Keep pure logic and synchronous node:sqlite domain code plain. Self-contained native helpers with a complete, tested cleanup/error contract may stay plain; their caller supplies any wider scheduling and interruption policy. Lift plain APIs once at that boundary and compose inside an existing cohesive Effect service. Convert a working operation only for a named policy, testability or complexity benefit, not to change notation or remove an import.

That rule is permanent: it is where the move to Effect (docs/effect-migration.md) ended, by the captain's call of 10 November 2026, and docs/effect-conformance.md holds every file of the server and the modules against it.
The examples are the live bridges' lock (`server/connectors/liveLock.ts`) and its test (`server/connectors/liveLock.test.ts`), the WhatsApp copy's retry (`modules/friend-map/connectors/whatsapp-db/macCalls.ts`), the sync runner (`server/connectors/sync.ts`: a restart ladder, a child process in a scope, commands answered through a `Deferred`), the agents' conversations' sync (`modules/ai-usage/server/conversations.ts`, over `server/connectors/settled.ts`: a watcher's changes as a Stream, gathered as they settle), the server's Layer (`server/serverLayer.ts`: every resource it opens, in order), the NAS backup (`server/archive/nasBackup.ts`: a lock and processes in a scope, hosts tried in turn) and the routes (`modules/friend-map/server/http.ts`, `server/viewer/http.ts`: a program per request, its errors in its type, the page's change stream a Stream).
Effect's own guide for agents is `node_modules/effect/CLAUDE.md`: it matches the installed version, so read it rather than the web, whose examples are often Effect 3.

## Which side of the rule

Every piece of server and module code is on one side, by what it is responsible for, not by how old it is or what it imports.

**Effect** holds:

- **Orchestration and the edges:** the server's Layer and runtime (`server/serverLayer.ts`, `server/main.ts`), a command's edge (`runMain`), a connector's process (`server/connectors/runtime.ts`), a module's `work`.
- **What is held across operations:** a resource that outlives the call that opened it and serves several (the open archive, Codex's process, the live bridges' lock, a watcher, a connector's process). It is an `acquireRelease` in a scope.
- **Background work, cancellation, retries and schedules, timeouts around operations, bounded concurrency:** a fiber, interruption, a `Schedule`, `Effect.timeout`, `Effect.forEach` with `concurrency`.
- **Shared effectful services:** a `Context.Service` provided by a Layer (see "Services and Layers").
- **Request composition:** each HTTP route (`Route`), each edit a table's owner makes (`TableEditor`), each MCP tool's `run` (`server/mcp/tool.ts`). See "Why routes and editors are Effects".
- **The steps of one Effect program:** a check that can fail as an outcome, or a leaf read, used only by one Effect program or service and written as an Effect with its failure a tagged error in its type: voice-journal's `readMemoIndex`, rituals' `validated` (its Effect SQL service), the guard's `loadPolicies`, exercise's `readPlayback`. They are that program's own code, so they compose with it directly. A step a plain caller also needs is written plain, and its Effect callers lift it.

**Plain TypeScript** holds:

- **Pure logic:** a function that computes from its arguments, cannot fail but by a bug, and does not wait (parsers, the query language, the people rules, formatting, scoring). Always plain: Effect adds nothing to it.
- **Synchronous node:sqlite domain code:** the archive's rules and stores, an editor's write path, a command's queries. Plain, its expected failures thrown (a route error where a route answers it); a transaction stays a synchronous callback that rolls back by throwing, since an Effect returned inside it would not run.
- **Self-contained native helpers:** a function, or a handle object, over Node's own APIs (files, a zip, a child process it waits for, `fetch`) whose cleanup/error contract is complete and tested:
  - *complete:* everything it opens is let go before it returns or throws, in a `finally` of the call that opened it; a handle object (`ZipFile`, `IphoneBackup`) is closed in its caller's `finally`; an opener (`openArchive`, `openCore`) hands what it opened to its caller, who owns it from then. A deadline on the one native call or child it waits for (`AbortSignal.timeout`, `spawnSync`'s `timeout`, `sqlQuery`'s kill at its limit) is part of that call, cleared when it ends.
  - *tested:* its tests run it through success and a failure, directly or through the connector, route or command that uses it.
  - Its caller supplies any wider policy: an importer runs in the host's child process, which Effect holds with its time limit; a route lifts it with `Effect.promise` or `Effect.tryPromise`.
  - Anything that keeps a resource past the call that opened it, waits on a timer between operations, retries, or runs in the background is not self-contained: it is Effect.
- **A command's main** whose resources end with it, tested as a native helper is: it closes its handles in a `finally` (`server/archive/command.ts`, `server/check-data.ts`), or, as a process that only hands on to another, passes its signals on and exits as that one does (friend map's `modules/friend-map/commandWords.ts`'s `handOn`). One that must let something go when a signal stops it (a lock, a copy in the archive's folder, a child process the signal does not reach) runs its program with `runMain` instead.
- **Types, constants and the wire contract** (friend map's `modules/friend-map/contract.ts`, a module's `wire.ts`).

**Outside the rule:** the pages (`viewer/`, a module's `viewer/`, `viewer.tsx` and `page/`, the demo) are React and plain TypeScript; shell and Swift files are what they are.

**Utilities, not a side:** `Schema`, `Result`, `Data.TaggedError` and a `Context.Service` declaration are independent utilities. A plain file may use them (rituals' `src/applicability.ts`, `server/errors.ts`) without its callers becoming Effect, and using one is no reason to convert the code around it.

New code follows the same rule. Existing code that fits it stays as it is; convert a working operation only for a named policy, testability or complexity benefit (a timeout it now needs, a test that wants `TestClock`, a ladder of hand-kept timers), never to change notation or remove an import.

## Why routes and editors are Effects

A **route** (`Route<E, R>`, `server/jsonApi.ts`) is an Effect even when all it does is call a synchronous rule. A request composes what is Effect's: the services it yields (`AiService`, `ViewerDb`, `OpenArchive`, a module's optional services), reading a body and the same-site check with their errors in their types, a stream ended when the page goes, and the one place (`serve`) where those errors become statuses. Every route is served, tested (`server/fixtures/routes.ts`) and mapped the same way, and its `E` lists the statuses it answers. The rule it calls stays plain; `answering` lifts what the rule throws, once, for the whole route.

A **table's editor** (`TableEditor`, `server/edits/editor.ts`) is an Effect contract because the core's one edit route hands every edit to its table's owner, and the owners differ: friend map and exercise write synchronously through node:sqlite, while rituals asks ritualctl (`modules/rituals/server/edits.ts`), an effectful request. One contract has to hold both, so it is the effectful one. The synchronous owners pay one `Effect.sync` per method around their plain write path (`modules/friend-map/server/tableEdits.ts`), and their rules stay plain. An MCP tool's `run` is an Effect for the same reasons as a route.

## A plain rule and its Effect adapter

The rule is plain: synchronous, node:sqlite, and it throws what a caller may answer (made-up names; `modules/friend-map/server/people.ts` is written this way):

```ts
export function renamePerson(db: Db, id: number, name: string): void {
  if (!name.trim()) throw new InvalidInputError("a name cannot be empty");
  const { changes } = db.prepare("UPDATE person SET name = ? WHERE id = ?").run(name.trim(), id);
  if (changes === 0) throw new NotFoundError(`no person ${id}`);
}
```

The route composes it, and lifts its two errors once, at the boundary:

```ts
export const renameRoute = (db: Db): Route<NotFoundError | InvalidInputError | ForbiddenError, never> => (req, res) =>
  Effect.gen(function* () {
    yield* fromOwnPage(req);
    const { id, name } = (yield* readJson(req)) as { id: number; name: string };
    renamePerson(db, id, name);
    sendJson(res, 200, { ok: true });
  }).pipe(answering(NotFoundError, InvalidInputError));
```

The CLI calls `renamePerson` as it is, with no Effect at all. There is no Effect copy of the rule: one plain rule, and the route is its one adapter.

## Generators

Write Effect code as `Effect.gen(function* () { ... })`, with `yield*` where async code would `await`.
A function that returns an Effect is `Effect.fn("name")(function* (...) { ... })` when it is worth a trace span, and `Effect.fnUntraced` otherwise.
Add retries, timeouts and error handling with `.pipe(...)` after the generator, not inside it.

Plain statements inside a generator are fine for work that cannot fail and does not wait (calling a callback, building a value).
Anything that can throw goes through `Effect.try` (in a route, a plain rule's route errors are lifted by `answering` instead; see "Routes"), and anything that returns a promise through `Effect.tryPromise` (or `Effect.promise` when a rejection is a bug, never an outcome).

## Errors

Inside Effect code, an expected failure is a tagged error, returned with `return yield* new SomeError({...})`, never thrown:

```ts
export class LiveLockError extends Data.TaggedError("LiveLockError")<{ readonly message: string }> {}
```

- Name it for what happened (`CopiesDiffer`, `LiveLockError`), and give it the fields a caller needs to decide or say what to do. A `message` field becomes the error's message.
- Handle it by tag: `Effect.catchTag("LiveLockError", ...)`. What nothing handles stays in the type, so the compiler lists what can go wrong.
- A thrown error, or a rejection from `Effect.promise`, is a defect: a bug, not an outcome. Defects are not retried.
- Use `Schema.TaggedError` instead once an error crosses a wire (an HTTP answer, a connector's stdout) and must be encoded.
- The routes' errors (`server/errors.ts`: `NotFoundError`, `InvalidInputError`, `UnavailableError`, `ForbiddenError`) are tagged errors made from their message alone (`new NotFoundError("no person 7")`), since the archive's rules, which stay plain, throw them. A subclass (`QueryError`, `UndoConflictError`) keeps its parent's tag, and so its status.

## Services and Layers

A shared resource (the archive's database, settings, the AI service, a clock) is a service, declared once and provided by a Layer:

```ts
export class Archive extends Context.Service<Archive, { readonly db: Db }>()("life-archive/Archive") {
  static readonly layer = (file: string) =>
    Layer.effect(Archive, Effect.acquireRelease(Effect.sync(() => ({ db: openArchive(file) })), ({ db }) => Effect.sync(() => db.close())));
}
```

- Code that needs it says so in its type (`Effect<A, E, Archive>`) and gets it with `yield* Archive`; a test provides a different Layer.
- In Effect code, time comes from Effect's `Clock` (`Clock.currentTimeMillis`, `Clock.monotonicTimeNanos`, `Effect.sleep`), never `Date.now()`, `performance.now()` or `setTimeout`, so a test can move it with `TestClock`.
- A wait for a time of day, or one long enough that the machine may sleep through it (a 06:00 backstop, a retry minutes on), is `sleepUntil` or `sleepFor` (`server/sleepUntil.ts`, in the SDK), never one `Effect.sleep`: its timers stop while a Mac sleeps, so one long sleep ends as much later as the machine slept. They sleep a minute at most at a time and read `Clock.currentTimeMillis` after each.
- The server's services are `ServerSettings` and `LoadedModules` (`server/serverLayer.ts`), `OpenArchive` (`server/archive/index.ts`: the archive, or why it could not be opened), `AiService` (`server/ai.ts`) and `ViewerDb` (`server/viewer/connection.ts`), beside which the services the modules offer one another, each declared in its offerer's `services.ts` with the SDK's `serviceKey` (`server/modules/serviceKey.ts`; health's `RunsByHand`, exercise's `Exercise`), are those a module provides and another asks for optionally (`Effect.serviceOption`; `docs/modules.md`). The routes yield them (see "Routes"); code outside the server is still handed what it needs as arguments, as `makeLiveLock(db, ...)` is.
- A service whose resource is opened and closed gives a scoped opener (`OpenArchive.open`, `ViewerDb.open`: an `acquireRelease`), and the Layer that provides it decides what else happens around it (a log line, which folder).
- A service's implementation may be plain (`Maps` in `modules/exercise/server/maps/tiles.ts`: a service tag over a plain file store); the tag is what callers compose with.

## Retries and schedules

A retry, a backoff ladder or a loop that looks again later is a `Schedule`, never a counter and a `setTimeout`:

```ts
copyTwice.pipe(Effect.retry({ schedule: Schedule.spaced(pauseMs), times: attempts - 1 }))
lock.take.pipe(Effect.repeat({ schedule: Schedule.spaced(checkEveryMs), while: (waiting) => waiting !== null }))
```

- `Effect.retry` runs the effect once, then again on each typed failure while the schedule allows: `times: 2` is three tries in all. A retry that changes what it asks (the query writer sends the error back to the model) changes it in `tapError`, before the retry (`modules/friend-map/server/queryWriter.ts`).
- Effect 4 has no `Effect.orElse`: trying one thing, then another, is `Effect.catch(() => next)` (the NAS hosts in `reachNas`).
- `Effect.repeat` does the same on success, for polling and heartbeats.
- A ladder of growing waits (10 s, 1 min, 5 min, then every 30 min) is one shared schedule, `restartLadder` in `server/schedules.ts`; a run that went well before it stopped starts it over. Its owner steps it (`Schedule.toStep`) when it must record and say the wait before it sleeps, as the sync runner does.
- A backoff that is only a lookup of failures stored in the archive (the history import's `backoffDelay` in `server/connectors/host.ts`), with nothing in the process waiting on it, is plain: a Schedule used as a lookup table would be Effect in name only.

## Resources and Scope

Anything Effect code holds across operations (a database, a child process, a watcher, a lock, a temporary folder) is opened with `Effect.acquireRelease`, so it is closed however its scope ends: success, failure or interruption.

- A long-running loop is a fiber (`Effect.forkScoped` in Effect code). Stopping it is interrupting it, which runs its finalizers; there are no timers to clear.
- Interruption stops a fiber at its next wait. Work that must finish once begun is made `Effect.uninterruptible`.
- A promise does not stop when its fiber is interrupted: `Effect.tryPromise` lets it run on, unwatched. A step that must finish is `Effect.uninterruptible(Effect.tryPromise(...))` (`whole` in `server/connectors/contract.ts`); one that may be cut short takes the `AbortSignal` `tryPromise` hands it (the Matrix bridge's long poll).
- A child process is held with `spawnScoped` (`server/childProcess.ts`): closing its scope sends SIGTERM, then SIGKILL after 5 s, and waits for it. To keep what a process writes as it stops, read it in a fiber of its own and stop the process in a release that then waits for that fiber (the sync runner's `run`). A process with its own way to stop is held with `acquireRelease` around `watch` and `stopProcess(running, graceMs)` (Codex: its stdin closed first, 3 s of grace).
- What must happen when a process exits, whoever stopped it (failing the questions waiting on it), is a listener on the process, not a fiber in its scope: closing the scope interrupts its fibers before it stops the process.
- `Deferred.doneUnsafe` runs a fiber waiting on it on at once, inside the call: change the state that fiber will read before completing the Deferred, never after (`CodexService.end` in `server/codex.ts`).
- A plain native helper's resources are not in a scope: they live inside one call and are let go in its `finally` (see "Which side of the rule"). Lifting the helper into Effect does not change that; an Effect caller that interrupts it leaves the promise to finish, and its `finally` with it.

## At the boundary

Plain code runs Effect code only at an edge. The general edges are `server/effectRuntime.ts`'s:

- `runPromise(program)` runs a program to its end and resolves or rejects as an async function would, with the error itself, never wrapped.
- `runBackground(program)` starts a long-running program and returns its fiber; `runPromise(Fiber.interrupt(fiber))` stops it. A defect that ends it is thrown again outside, so it is never lost.
- `runMain(program)` is a command's edge (`server/nas-backup.ts`): it runs the program to its end, and SIGINT or SIGTERM interrupt it, so what it holds is let go (a process stopped, a lock, a file deleted) before the signal ends the process.
- A program run there needs nothing (its requirements are `never`); give it what it needs first.
- `ConnectorHost.startLive` and `stopLive` (`server/connectors/host.ts`), `SyncRunner.start` and `stop` (`server/connectors/sync.ts`) and `CodexService.start` and `stop` (`server/codex.ts`) show the shape: a plain class owns the fiber, and its plain callers see no change.

The other edges each run Effect directly for a reason `effectRuntime.ts`'s functions do not cover, and are the only places that may:

- A request, run with its Layer's services: `serve` (`server/jsonApi.ts`) and the MCP door (`server/mcp/http.ts`), with `Effect.runPromiseWith`.
- A connector's process, `server/connectors/runtime.ts` (below).
- A command that reports its program's own failure (a JSON line, an exit code) reads the program's `Exit` with `Effect.runPromiseExit`: rituals' `runCli` (`modules/rituals/src/cli.ts`). Such a command holds nothing a signal would need let go; one that does uses `runMain`.
- A plain synchronous caller of a program that never waits runs it with `Effect.runSync`: `readRitualsNow` (`modules/rituals/server/view.ts`), since rituals reads its store with node:sqlite in this thread.

The server's edge is `server/main.ts`: it builds one `ManagedRuntime` from the server's Layer (`server/serverLayer.ts`), and SIGINT or SIGTERM dispose it, which closes every layer in the reverse of the order they were built. Each layer's resources are `acquireRelease`s in its scope; `Layer.provideMerge` chains the layers, so one is built only after those below it in the chain.
The routes run with the services of the Layer that serves them (`handler` in `server/jsonApi.ts`), not on the `ManagedRuntime` itself, which refuses to run anything once its disposal has begun: a request that comes while the live connectors stop is still answered, and the server ends its connections before the archive is closed.
The fibers that `runBackground` starts are not run on that runtime: a `ManagedRuntime` interrupts the fibers it ran, all at once, before it closes its Layer, and refuses to run anything once its disposal has begun. They stay owned by their plain classes, which the server's Layer stops in order.
The server keeps its SIGINT and SIGTERM listeners for the whole run (`process.on`, not `once`): Vite loads signal-exit, which sends a signal again to a process left with no other listener for it, and would end the server while it stops.
A connector's process is an edge of its own, `server/connectors/runtime.ts`: it runs the connector's history (a promise, or an Effect) or sync (an Effect), and interrupts sync on SIGTERM, SIGINT or its stdin ending.
Effect code never calls `Effect.runPromise` or `runSync` itself: it composes, and the edge runs (for a route, `serve`).

## Routes

Each route is an Effect program per request, a `Route<E, R>` (`server/jsonApi.ts`): it yields the services it reads (`AiService`, `ViewerDb`, `OpenArchive`, a module's), and `E` lists the route errors it answers.

```ts
export const archiveRoute = (archive: Archive): Route<RouteError, AiService> => (req, res) =>
  Effect.gen(function* () {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname.startsWith(CONTENT_PREFIX)) yield* contentRoute(archive, url, req, res);
    else yield* structureRoute(archive, url, req, res);
  }).pipe(answering(NotFoundError, InvalidInputError, UnavailableError, ForbiddenError));
```

- `serve(context, route)` turns it into node:http's handler, and is the one place a route error becomes its status (`STATUS` in `server/errors.ts`: 404, 400, 409, 403, with `{error: message}`); anything else is a bug, logged and answered 500. The server's Layer makes each handler with `handler(route)`, which runs it with the Layer's own services; a test serves it with a context of its own (`server/fixtures/routes.ts`).
- The archive's rules stay plain and throw route errors. `answering(...)` lifts the ones it names, thrown inside the program (or a promise's rejection with one, through `Effect.promise`), into its error channel; one it does not name stays a defect, answered 500. A route's own checks fail with `return yield* new InvalidInputError("...")`, never throw.
- Reading a body (`readJson`) and the same-site check (`fromOwnPage`) are Effects with their errors in their type; sending (`sendJson`) is a plain write.
- A route that keeps answering (the page's change stream, `/api/archive/events`) is a Stream written to the response, ended with `Stream.interruptWhen` once the response closes (the page gone, or the server ending its connections as it stops).
- node:http and the door's routing (`server/archive/server.ts`) stay as they are: Effect's `HttpRouter` and `HttpApi` are in `effect/unstable/http`. The Host guard (`server/allowedHosts.ts`) is plain: it only compares names.

## Testing

Tests of Effect code use `@effect/vitest`:

```ts
import { describe, expect, it } from "@effect/vitest";

it.effect("waits until staleAfterMs from when it first saw the heartbeat", () =>
  Effect.gen(function* () {
    expect(yield* lock.take).toMatchObject({ id: "elsewhere" });
    yield* TestClock.adjust(120_000);
    expect(yield* lock.take).toBeNull();
  }));
```

- `it.effect` runs on `TestClock`: time stands still until `TestClock.adjust` moves it, so a test of a two-minute wait takes no time and never flakes. `it.live` uses the real clock.
- Fork a loop under test with `Effect.forkChild(program, { startImmediately: true })`, as `runBackground` starts it, and interrupt it at the end.
- `Effect.flip` turns an expected failure into the value, to check its tag and fields.
- A test may drive real files and processes under `TestClock`: file work done synchronously runs in step with the clock (as the copies' lock in `modules/ai-usage/server/sessionCopies.ts` does), while a real process needs real time to answer, given with `Effect.promise(() => new Promise((resolve) => setTimeout(resolve, ms)))` (`server/childProcess.test.ts`).
- Tests of plain code that calls Effect code through the boundary stay as they are.
- A plain native helper's tests run it through success and a failure, directly or through what uses it: those tests are what let it stay plain (`server/files.test.ts`, `modules/friend-map/server/page/mePhoto.test.ts`).
