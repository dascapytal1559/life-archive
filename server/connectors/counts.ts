// What one import (or one live run, its batches added up) did, as the host records it in its ledger's `source` row
// (connectors/host.ts, sync.ts) and the import commands say it (archive/cli.ts). The core counts what every import has:
// its module's events by kind, and the connector's own tallies. A module counts more of its own beside them (friend
// map's chats, accounts, messages and calls, and the spans of history a source covered), typed by it (ImportCounts<Own>):
// the record keeps every count as the module's `apply` answered it, and what an import says of its own counts is the
// module's to say (sdk/server.ts's ModuleConnectors' `countsSaid`), between the core's lines for its events and for
// its tallies.

/**
 * What an import did to a module's events, by kind, in the module's own word for it (the AI usage module's sessions,
 * prompts and replies; exercise's `workout`; a kind a module declares for its own connectors, as the made-up garden's
 * `rain-reading`), which the import commands say as they are, with no word of the core's about what it is.
 */
export type EventCounts = Partial<Record<string, { added: number; updated: number; unchanged: number }>>;

/** What every import counts, whatever its module's. */
interface EveryImport {
  /** Its module's events, by kind (EventCounts). */
  events: EventCounts;
  /** Counts the connector kept itself, such as skipped records by reason. */
  tallies: Record<string, number>;
}

/**
 * What an import did: what every import counts, and `Own`, what its module counts of its own beside it (friend map's
 * chats), numbers or groups of numbers, kept in the import's record as they are. With no `Own`, the core's alone.
 */
export type ImportCounts<Own extends object = Record<never, never>> = Own & EveryImport;

/** An import's counts before it has counted anything: the core's; a module with counts of its own adds its own to them. */
export function emptyCounts(): ImportCounts {
  return { events: {}, tallies: {} };
}

/**
 * Two counts of one connector added up (a live run's batches, sync.ts): every number at any depth added, whatever its
 * module counts, and a group or a number only one of them has kept as it is. A value that is neither (which no count
 * is) is the later one's. `a`'s keys come first, in their order, then those only `b` has.
 */
export function addCounts<C extends object>(a: C, b: C): C {
  return addedUp(a, b) as C;
}

function addedUp(a: unknown, b: unknown): unknown {
  if (typeof a === "number" && typeof b === "number") return a + b;
  if (!isGroup(a) || !isGroup(b)) return b === undefined ? copied(a) : copied(b);
  const sum: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) sum[key] = key in a ? addedUp(a[key], b[key]) : copied(b[key]);
  return sum;
}

const isGroup = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A count as it is, its groups copied, so a sum never shares a group with a batch's counts. */
function copied(value: unknown): unknown {
  return isGroup(value) ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, copied(inner)])) : value;
}

/**
 * What an import says of its counts, a line each: its events by kind, then what its module says of its own counts
 * (`own`, its `countsSaid`), then the connector's tallies.
 */
export function countsLines<C extends ImportCounts>(counts: C, own?: (counts: C) => readonly string[]): string[] {
  return [
    ...Object.entries(counts.events).flatMap(([kind, n]) => (n ? [`Events, ${kind}: ${n.added} new, ${n.updated} changed, ${n.unchanged} already had.`] : [])),
    ...(own?.(counts) ?? []),
    ...Object.entries(counts.tallies).map(([name, count]) => `  ${name}: ${count}`),
  ];
}
