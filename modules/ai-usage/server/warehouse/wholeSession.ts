import type { SessionFile } from "./sources.ts";
import { addTokens, NO_TOKENS, type WarehouseSession, type WarehouseTurn } from "./types.ts";

export interface Part {
  file: SessionFile;
  session: WarehouseSession;
}

// The named file, its byte count and its account belong together. Prefer the computer that ran the session to
// the desktop app's local copy. Break ties by the tool's path, not by which copy happened to change today.
function byFile(a: Part, b: Part): number {
  return Number(!!a.file.source.computer) - Number(!!b.file.source.computer) || (a.file.path < b.file.path ? -1 : a.file.path > b.file.path ? 1 : 0);
}

/** One reading of a session across its files, before a repeated turn is left with the session that first brought it. */
export function wholeSession(parts: Part[]): Part {
  if (parts.length === 1) return parts[0]!;
  const ordered = parts.toSorted(byFile);
  const named = ordered.at(-1)!;
  const files = ordered.map((p) => p.session);
  const byEnd = files.toSorted((a, b) => a.event.endedAt - b.event.endedAt || a.event.bytes - b.event.bytes);
  const unique = new Map<string, WarehouseTurn>();
  for (const file of files) {
    for (const turn of file.turns) {
      // One snapshot can stop part way through a reply the other has whole.
      const old = unique.get(turn.id);
      if (old && (old.endAt ?? old.at) > (turn.endAt ?? turn.at)) continue;
      unique.set(turn.id, turn);
    }
  }
  const turns = [...unique.values()];
  // Claude counts by message (including calls outside any visible reply); Codex's running total can reset even
  // within a rollout, so count its distinct replies. Grok reports only a cumulative session total, never per reply.
  const messages = new Map(byEnd.flatMap((s) => [...(s.messages ?? [])]));
  const usage = messages.size ? [...messages.values()] : turns.flatMap((t) => t.tokens ?? []);
  const tokens = usage.length ? usage.reduce(addTokens, NO_TOKENS) : byEnd.findLast((s) => s.tokens)?.tokens;
  const costUsd = named.session.origin === "pi" && messages.size
    ? [...messages.values()].reduce((sum, m) => sum + (m.costUsd ?? 0), 0)
    : byEnd.findLast((s) => s.costUsd !== undefined)?.costUsd;
  return {
    file: named.file,
    session: {
      ...named.session,
      event: {
        ...named.session.event,
        startedAt: Math.min(...files.map((s) => s.event.startedAt)),
        endedAt: byEnd.at(-1)!.event.endedAt,
      },
      turns, tokens, costUsd,
      images: turns.reduce((n, t) => n + (t.images ?? 0), 0),
      toolCalls: turns.reduce((n, t) => n + (t.toolCalls ?? 0), 0),
    },
  };
}
