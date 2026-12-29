// The AI usage module's tools at the archive's MCP door (module.ts's `agents`; docs/agents.md): looking back over what
// was said in the owner's conversations with agents (lookBack.ts), both reads of the open-to-public tier, so every key has them:
//
//   ai_usage_transcripts_search   the turns whose words match a topic's, best first, each with the turn it answers or that answers it
//   ai_usage_transcripts_read     a turn whole, with a few turns around it, each with when it was said
//
// Each read of words is kept in the trail of content reads with the agent and its `why` when given (a record, never a
// gate: his transcripts are his own writing, open to public and held back, which any key reads directly); the call log
// keeps the call.

import { Effect } from "effect";
import { defineTool, type ModuleAgents, type ModuleLive, Schema, ToolRefused, UnavailableError } from "life-archive/sdk/server.ts";
import { LookBackRefused, lookBackRead, lookBackSearch } from "./lookBack.ts";
import { AROUND_DEFAULT, AROUND_MOST, ownFolders, SEARCH_DEFAULT, SEARCH_MOST } from "./search.ts";

const Whole = Schema.Number.check(Schema.isInt(), Schema.isGreaterThanOrEqualTo(0));
const WHY = Schema.optionalKey(Schema.String.annotate({ description: "What the owner asked that made you look back, in his words, if you like: kept with the read in the archive's trail of reads." }));

/** A look back's answer, or its refusal as the agent is told it. */
const answer = <T>(look: () => T) =>
  Effect.try({
    try: look,
    catch: (error) => (error instanceof LookBackRefused ? new ToolRefused({ message: error.message }) : new UnavailableError(`the archive's word index could not be read: ${(error as Error).message}`)),
  });

export function transcriptsAgents({ folder, contentLog, own = ownFolders }: { folder: string; contentLog: ModuleLive["contentLog"]; own?: (agent: string) => readonly string[] }): ModuleAgents {
  return {
    about:
      "Every conversation the owner has had with AI agents on this computer, kept word for word (Claude Code, Codex, Grok, Pi, Grok Bot), and his calls with Infinitary's first mate: what he asked and what each agent answered, never a tool's output, nor an exchange that read his messages with other people. Look back over it before saying something was not kept: ai_usage_transcripts_search with the topic's own words, then ai_usage_transcripts_read the turn that answers it, and answer from its words with when it was said.",
    tools: [
      defineTool({
        name: "ai_usage_transcripts_search",
        title: "Search what was said",
        description: `Finds the turns (a prompt of the owner's, or an agent's reply) whose words match a topic's, best first: each with its number (\`turn\`), when it was said, its session and folder, the turn it answers or that answers it (of a call with Infinitary's first mate, in place of that: \`call\`, its id, when it began and, if it was deleted in Infinitary since, when that was found, and \`who\` said the words, the captain or the first mate's voice), and its words around what matched [in brackets]. Words match any-of and by their stems ("cot" finds "cots"), so give the topic's own words ("cot", "car seat"), not the whole question. Searches your own conversations (the folders named yours) unless \`all\`, and leaves out what was said from the asking moment on (your latest prompt when it came in the last 15 minutes: the question you are answering), so it never finds the question itself. Then read the turn that answers with ai_usage_transcripts_read. Read-only.`,
        access: "facts",
        input: {
          words: Schema.String.annotate({ description: "The topic's own words: cot, the car seat options. Words such as what, our and again are left out." }),
          all: Schema.optionalKey(Schema.Boolean.annotate({ description: "Search every agent's conversations, not only yours." })),
          before: Schema.optionalKey(Schema.String.annotate({ description: "Leave out what was said at or after this moment (2026-11-30T16:12:00+11:00, or 2026-11-30 16:12 on the archive's clocks); the asking moment unless said." })),
          limit: Schema.optionalKey(Whole.annotate({ description: `How many turns to answer, at most ${SEARCH_MOST} (${SEARCH_DEFAULT} unless said).` })),
          why: WHY,
        },
        run: (input, call) => answer(() => lookBackSearch(folder, contentLog, { surface: "mcp", who: call.agent, own: own(call.agent) }, input)),
      }),
      defineTool({
        name: "ai_usage_transcripts_read",
        title: "Read what was said",
        description: `A turn whole (its number from ai_usage_transcripts_search), with the turns either side of it in its conversation (${AROUND_DEFAULT} unless said; those cut to their first few thousand characters, \`cut\` saying how long they are), each with its role (prompt: the owner's; reply: the agent's; on a call, \`who\` said it too) and when it was said, on the archive's clocks. Answer from its words, and say when it was said. Read-only.`,
        access: "facts",
        input: {
          turn: Whole.annotate({ description: "The turn's number, from ai_usage_transcripts_search." }),
          around: Schema.optionalKey(Whole.annotate({ description: `How many turns either side, at most ${AROUND_MOST}.` })),
          why: WHY,
        },
        run: (input, call) => answer(() => lookBackRead(folder, contentLog, { surface: "mcp", who: call.agent }, input)),
      }),
    ],
  };
}
