// A request to ritualctl answered in the test's own process: the same `submit` bin/ritualctl's program calls for one,
// on the store of the archive kept at `folder`, its answer and its refusal as server/agents.ts's `ritualctl` gives
// them. Each process of ritualctl's is a new Node, half a second on a quiet machine and several on a busy one, so a
// test that sends dozens in a row can reach its time limit there. Requests sent at once need ritualctl's own processes
// still: two writers in one thread would wait on each other's lock.

import { existsSync } from "node:fs";
import { Effect } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { ToolRefused } from "life-archive/sdk/server.ts";
import type { ritualctl } from "../../server/agents.ts";
import { ritualsRoot } from "../../server/view.ts";
import { dumps } from "../../src/encoding.ts";
import { describe } from "../../src/errors.ts";
import { submit } from "../../src/localClient.ts";

export const ritualctlHere = (folder: string, request: unknown): Effect.Effect<unknown, ToolRefused> =>
  submit(JSON.parse(JSON.stringify(request)), ritualsRoot(folder)).pipe(
    Effect.map((answer) => JSON.parse(dumps(answer)) as unknown),
    Effect.mapError((error) => new ToolRefused({ message: `ritualctl refused: ${describe(error)}` })),
    Effect.provide(NodeServices.layer),
  );

/** ritualctlHere for a store that is there; one that is not yet is made by `own`, server/agents.ts's `ritualctl`, at its first habit. */
export const ritualctlOnceMade = (own: typeof ritualctl): typeof ritualctl => (folder, request) =>
  existsSync(ritualsRoot(folder)) ? ritualctlHere(folder, request) : own(folder, request);
