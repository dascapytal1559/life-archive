// The stops' tools at the archive's MCP door (walksTools.ts lists them with the walks' others; docs/agents.md), so he can
// name a stop from his phone, where the archive's page only reads, by telling an agent (Albert):
//
//   location_history_stop_places  facts  the places one stop of a walk could have been at, from the open places list
//   location_history_stop_name    write  his word on where it was: a name, no place with one, or his word taken back
//
// The same as what he picks in the walk's drawer at a desk (../viewer/Stops.tsx), which shows it at once.

import type { DatabaseSync } from "node:sqlite";
import { defineTool, Effect, isoAt, Schema, ToolRefused, type AgentTool } from "life-archive/sdk/server.ts";
import { STOP_NAME_MAX } from "../wire.ts";
import { choicesAt, stopNameOf, type NamedStop, type Naming } from "./stopNames.ts";
import { When, whenOf } from "./when.ts";
import { refusing } from "./refusing.ts";
import { nameStop, stopOf } from "./writer.ts";

/** A stop as an agent is told of it. */
export const toldStop = (stop: NamedStop) => ({ start: isoAt(stop.from), end: isoAt(stop.to), minutes: Math.round((stop.to - stop.from) / 60_000), named: stop.named, namedBy: stop.by });

/** When the stop asked about began, ms. */
const beganAt = (stop: string): Effect.Effect<number, ToolRefused> => {
  const from = whenOf(stop, "from");
  return from === null ? Effect.fail(new ToolRefused({ message: `stop is the start of one of the walk's stops, as location_history_walks gives it, not ${JSON.stringify(stop)}` })) : Effect.succeed(from);
};

const STOP_INPUT = {
  record: Schema.String.annotate({ description: "The walk, `walk-from-…`." }),
  stop: When("The stop, by its `start` as location_history_walks gives it"),
};

/** The stops' tools, over the module's database `db`. */
export function stopTools(db: DatabaseSync): AgentTool[] {
  return [
    defineTool({
      name: "location_history_stop_places",
      title: "Where a stop on a walk could have been",
      description: [
        "The places one stop of the owner's walk (location_history_walks) could have been at, for when he asks or says where he stopped: up to a dozen of the open places list kept on his Mac, no service asked, a market or mall it may be in first, then the nearest; each its `name`, `what` it is and how many `meters` off.",
        "None when his phone kept no place for that stop. Offer them to him, never pick for him; his answer goes in with location_history_stop_name.",
      ].join(" "),
      access: "facts",
      input: STOP_INPUT,
      scope: ({ record, stop }) => ({ record, stop }),
      run: ({ record, stop: asked }) =>
        Effect.gen(function* () {
          const { stop } = yield* stopOf(db, record.trim().toLowerCase(), yield* beganAt(asked));
          return { record, stop: toldStop(stop), around: yield* choicesAt(stop) };
        }).pipe(refusing),
    }),
    defineTool({
      name: "location_history_stop_name",
      title: "Where he stopped on a walk",
      description: [
        "Keeps the owner's word on where one stop of a walk was, only on his word: `as` is `place` with its `name` (one location_history_stop_places gave, or his own words for it), `nowhere` (no place with a name, so it is told as a stop), or `unsaid` (his word taken back).",
        "Every other stop of his at the same spot, before and after, takes the name he gave, so he says it once for a place. It names the stop on his walk alone and fills no entry's Where.",
        "Answers the stop as it is now, and `undo`, the call that puts it back.",
      ].join(" "),
      access: "write",
      input: {
        ...STOP_INPUT,
        as: Schema.Literals(["place", "nowhere", "unsaid"]).annotate({ description: "place (with name), nowhere, or unsaid." }),
        name: Schema.optionalKey(Schema.String.annotate({ description: `The place's name, with as place: at most ${STOP_NAME_MAX} characters.` })),
      },
      // Kept in the call log in place of the arguments: never the place's name.
      scope: ({ record, stop, as }) => ({ op: "location_history_stop_name", record, stop, as }),
      run: ({ record: asked, stop: at, as, name }) =>
        Effect.gen(function* () {
          const word: Naming | null = as === "unsaid" ? null : as === "nowhere" ? { name: null } : stopNameOf(name);
          if (as === "place" && word === null) return yield* new ToolRefused({ message: `give the place's name, at most ${STOP_NAME_MAX} characters` });
          if (as !== "place" && name !== undefined) return yield* new ToolRefused({ message: "a name goes with as place" });
          const record = asked.trim().toLowerCase();
          const { before, stop } = yield* nameStop(db, record, yield* beganAt(at), word);
          const back = before === null ? { as: "unsaid" } : before.name === null ? { as: "nowhere" } : { as: "place", name: before.name };
          return { record, stop: toldStop(stop), undo: `location_history_stop_name with ${JSON.stringify({ record, stop: isoAt(stop.from), ...back })}` };
        }).pipe(refusing),
    }),
  ];
}
