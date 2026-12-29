// What the Events page's Sources tab and the archive's server say to each other (GET /life-archive/api/sources,
// server/sources/http.ts): a row for each connector the archive has, saying what it is, how it syncs, how often, when it
// last synced well, whether its last attempt failed and since when, how much it has brought, what of it still waits for
// its module's own work, and whether it is overdue.
// Every value is read from where the archive records it (the connectors' manifests and settings, their run records in
// the archive, the launchd agents installed on this Mac, the export hosts' schedules); none is kept in the page. Metadata
// only: no message, no secret.

import { API_BASE } from "./wire.ts";

export const SOURCES_API = `${API_BASE}/sources`;

/**
 * How a source syncs: live in the archive's server, by a scheduled job on this Mac (launchd), by an export host's
 * rounds (this Mac's or the site host's, which ask the platform for an export and import it when it comes), or
 * by hand from an export.
 */
export const SYNC_WAYS = ["server", "job", "exports", "by-hand"] as const;
export type SyncWay = (typeof SYNC_WAYS)[number];

/** Each way's name on the page, in SYNC_WAYS's order. */
export const SYNC_WAY_NAMES: Record<SyncWay, string> = {
  server: "Live in the server",
  job: "Scheduled job on this computer",
  exports: "Export rounds",
  "by-hand": "Imported by hand",
};

/**
 * How often it syncs: every so many milliseconds; at a time each day or week (launchd's calendar, the archive's clock on
 * this Mac); as files change or messages come (live, no interval); on demand (by hand); or off (a job not installed, a
 * connector switched off, an export host's daily round not on), with why.
 */
export type Cadence =
  | { kind: "every"; ms: number }
  | { kind: "daily"; hour: number; minute: number }
  | { kind: "weekly"; weekday: number; hour: number; minute: number }
  | { kind: "files-change" }
  | { kind: "messages-come" }
  | { kind: "on-demand" }
  | { kind: "off"; why: string };

export interface SourceRow {
  /** The connector's id. */
  connector: string;
  /** The module whose connector it is (its id: every connector is a module's); none from a server older than the page. */
  module?: string;
  /** What it is, in a few words (its manifest's label). */
  label: string;
  /** Its manifest's description: what it reads, at length. */
  description: string;
  /** The platform or origin its manifest names; null where its manifest does not load. */
  platform: string | null;
  way: SyncWay;
  /** What runs it: the server, the launchd agent's label, an export host's rounds' label; null by hand. */
  runner: string | null;
  /** A word more on how, where there is one ("calls only; the rest by hand from an iPhone backup"). */
  note: string | null;
  cadence: Cadence;
  /** How long after its last good sync it counts as overdue; null when it has no schedule to be late against. */
  overdueAfterMs: number | null;
  /** When it last synced well: its last import that finished well, its job's last run that found nothing new, or its live sync's last good batch. */
  lastOkAt: number | null;
  /** Its last attempt failed: since when (the first failure after its last good sync), and why in a line. */
  failing: { since: number; error: string | null } | null;
  /** Its live sync's state while the server runs it ("connected", "waiting"...), and since when; null for the rest. */
  live: { state: string; detail: string | null; since: number } | null;
  /** Whether it is switched on in its settings (data/connectors/<id>.json). */
  enabled: boolean;
  /** What it has brought into the archive, as its module says: how many of each kind of thing, in the order the module gives them. */
  brought: Brought[];
  /** What of what it brought still waits for its module's own work (a module's `waitingWork`); none, or left out, and there is nothing to say. */
  waitingWork?: Waiting[];
  /** Its last good sync is older than overdueAfterMs. */
  overdue: boolean;
}

/**
 * How many of one kind of thing a source brought (a module's `brought`, sdk/server.ts's ModuleConnectors), with its
 * module's words for one and for many of it (its `broughtNouns`: "message", "messages"), or null where it has none.
 */
export interface Brought {
  kind: string;
  count: number;
  words: { one: string; many: string } | null;
}

/** How many of one thing still wait for its module's own work, with the module's words for one and for many of it. */
export interface Waiting {
  count: number;
  words: { one: string; many: string };
}

export interface SourcesAnswer {
  /** When it was read, ms. */
  at: number;
  rows: SourceRow[];
}
