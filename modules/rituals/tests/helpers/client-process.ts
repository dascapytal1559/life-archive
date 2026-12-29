// One client's turn in a process of its own: no hidden in-memory handover state (used by agent-handover.test.ts).
// argv: root actions-json, each action `[name, request]`; it prints their answers in order, a refused one as `{ refused }`.
import { Effect, Exit } from "effect";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe } from "../../src/errors.ts";
import { call, enqueue, replay } from "../../src/localClient.ts";

const [root, turn] = process.argv.slice(2) as [string, string];
const answers: unknown[] = [];
for (const [action, request] of JSON.parse(turn) as Array<[string, unknown?]>) {
  const program = action === "replay" ? replay(root) : action === "enqueue" ? enqueue(request, root) : call(request, root);
  const exit = await Effect.runPromiseExit(program.pipe(Effect.provide(NodeServices.layer)));
  answers.push(Exit.isSuccess(exit) ? exit.value : { refused: describe((exit.cause as any).reasons?.[0]?.error ?? exit.cause) });
}
process.stdout.write(JSON.stringify(answers));
