// What the module refuses, as a tool at the archive's MCP door says it.

import { Effect, ToolRefused, type NotFoundError, type UnavailableError } from "life-archive/sdk/server.ts";

/** `effect`, with a refusal of the module's own made the tool's. */
export const refusing = <A>(effect: Effect.Effect<A, ToolRefused | NotFoundError | UnavailableError>): Effect.Effect<A, ToolRefused> =>
  effect.pipe(
    Effect.catchTag("NotFoundError", (error) => Effect.fail(new ToolRefused({ message: error.message }))),
    Effect.catchTag("UnavailableError", (error) => Effect.fail(new ToolRefused({ message: error.message }))),
  );
