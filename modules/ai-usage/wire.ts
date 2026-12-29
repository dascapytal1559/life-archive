// What the AI usage module's page half (its own page, and its parts of the Events page) and its server half
// (server/http.ts) say to each other, at the two addresses the core had for them before the module, which are the
// module's mounts (module.ts): the LLM usage the AI usage page draws, and a session's pages, read only as the captain
// asks for them from an LLM row's drawer ("Show the conversation"), each page kept in the trail of content reads before
// it is answered. Both halves import this file, and it imports the core through sdk/wire.ts alone, so it stays
// importable by both.
//
//   GET USAGE_API?days=                          -> UsageAnswer   (the AI usage page: viewer/UsageView.tsx; server/usage.ts)
//   GET SESSIONS_API/:event/session?offset=      -> SessionPage   (logged: event-content; viewer/Session.tsx)

import { API_BASE, CONTENT_API } from "life-archive/sdk/wire.ts";

/** Where the page asks for the LLM usage (server/usage.ts): USAGE_API?days= (how many days back from today, 1 to 366; USAGE_RANGES the page offers). */
export const USAGE_API = `${API_BASE}/usage`;

/** The ranges the AI usage page offers, in days. */
export const USAGE_RANGES = [7, 30, 90, 180, 365] as const;

/**
 * Where a session's pages are asked, and under it: under the address every row's content is read at (the core's
 * CONTENT_API), for the LLM table, where the core answered them before the module.
 */
export const SESSIONS_API = `${CONTENT_API}/llm`;

/** A page of the session event `event` is in: around it at first (`offset` null), or from `offset`. */
export const sessionUrl = (event: number, offset: number | null): string => `${SESSIONS_API}/${event}/session${offset === null ? "" : `?offset=${offset}`}`;

/** A turn's words, or a tool call in a reply: its name and what it was given (cut at 2000 characters). */
export type TurnPart = { type: "text"; text: string } | { type: "tool"; name: string; input: string };

export interface SessionTurn {
  event: number;
  role: "prompt" | "reply";
  at: number;
  model: string | null;
  /** Pictures in a prompt, by count only. */
  images: number;
  parts: TurnPart[];
}

/**
 * A page of the LLM session an event is in, its turns in order (GET SESSIONS_API/:event/session?offset=): at its start
 * for a session, or around the turn for a prompt or reply, each read kept in the trail of content reads.
 */
export interface SessionPage {
  /** Its app by name (Claude Code) and its project's folder. */
  session: { event: number; project: string; app: string };
  /** How many turns the session has, of which `turns` are those from `offset`. */
  total: number;
  offset: number;
  turns: SessionTurn[];
  /** The turn it was opened at, on the first page. */
  focus: number | null;
}

/** Tokens of the four kinds, as T3 counts them: input is the uncached input. */
export interface UsageTokens {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/**
 * One provider's day: T3's records of the sessions T3 has that day, Infinitary's ledger of its own calls, and the
 * archive's own count of the rest. `source` is the first of those that has any of it.
 */
export interface UsageProviderDay {
  provider: string;
  source: "t3" | "infinitary" | "archive";
  tokens: UsageTokens;
  /** T3's and Infinitary's prices for their records, a call of Infinitary's with none at its list price (UsageAnswer's `estimated`); the archive's has only what the tools themselves say (null when none does). */
  costUsd: number | null;
}

/** The bands T3's device box splits usage by: phone or computer, each typed there (direct) or sent by an agent (orchestrated). */
export const USAGE_DEVICE_BANDS = ["phoneOrchestrated", "phoneDirect", "computerDirect", "computerOrchestrated"] as const;
export type UsageDeviceBand = (typeof USAGE_DEVICE_BANDS)[number];

/** The bands T3's process box splits usage by: filing voice journals, upkeep, production incidents, and the rest (Direct). */
export const USAGE_PROCESS_BANDS = ["journal", "routines", "incident", "other"] as const;
export type UsageProcessBand = (typeof USAGE_PROCESS_BANDS)[number];

/** Some of a day's usage: its tokens, every kind together, and their price (0 where none is known). */
export interface UsageAmount {
  tokens: number;
  costUsd: number;
}

/** Usage T3 counts to no kind of work (Other), as a key of UsageDay's `work`: T3's own key for it. */
export const OTHER_WORK = "";

/** Usage no record says the computer of, as a key of UsageDay's `computers`. */
export const UNKNOWN_COMPUTER = "";

/** The app a call was made by: T3 Code (what it records), Infinitary, or neither. */
export const USAGE_APPS = ["t3", "infinitary", "elsewhere"] as const;
export type UsageApp = (typeof USAGE_APPS)[number];

/**
 * A kind of work as the captain named it in T3 (server/warehouse/t3Work.ts): its colour (`#rrggbb`) when he gave it
 * one, and the members it opens into (none: it opens into nothing), those with usage in the range.
 */
export interface UsageWorkGroup {
  name: string;
  colour: string | null;
  members: UsageWorkMember[];
}

/** A row of a kind of work's members, as T3's Usage page shows them: the projects and folders in it of one name. */
export interface UsageWorkMember {
  /** T3's key for its first member: a project's id, or `folder:` and the folder entry as written. */
  key: string;
  name: string;
  /** The first colour he gave one of its members (`#rrggbb`), or null for the group's shade for its place. */
  colour: string | null;
  /** It counts to its group, in the group's bar, but gets no row of its own. */
  hidden: boolean;
}

/** A dated note the captain keeps for T3's Usage chart, and the archive's (server/warehouse/t3Annotations.ts). */
export interface UsageAnnotation {
  /** The day it marks, YYYY-MM-DD. */
  date: string;
  label: string;
  /** T3's logo after the label. */
  logo?: "t3";
}

export interface UsageDay {
  day: string;
  providers: UsageProviderDay[];
  apps: Partial<Record<UsageApp, UsageAmount>>;
  /**
   * The day by T3's device labels; usage with none (the archive's own count among it) is the computer's, typed there, as
   * T3 counts it. Infinitary's is typed there only in a turn of its first mate's that the captain's message started.
   */
  devices: Partial<Record<UsageDeviceBand, UsageAmount>>;
  /** The day by T3's process labels, an Infinitary task its schedule made among the routines; usage with none is Direct ("other"), as T3 counts it. */
  processes: Partial<Record<UsageProcessBand, UsageAmount>>;
  /** The day by the computer it ran on, by name (UNKNOWN_COMPUTER where no record says). */
  computers: Record<string, UsageAmount>;
  /**
   * The day by T3's kinds of work, by name (OTHER_WORK for none: usage T3 counted to none, and the archive's own
   * count), the shared ones spread over the others as T3 spreads them (server/work.ts).
   */
  work: Record<string, UsageAmount>;
  /**
   * The day by the members of each kind of work that opens (by its name, then the member row's key), its amount in
   * `work` gone over them as T3's Usage page opens it (server/work.ts's memberBands).
   */
  members: Record<string, Record<string, UsageAmount>>;
}

/** One provider over the range. */
export interface UsageProvider {
  provider: string;
  tokens: UsageTokens;
  costUsd: number | null;
  sessions: number;
  /** How many of the range's days it came from T3's records, and how many from the archive's own count. */
  t3Days: number;
  archiveDays: number;
}

/** One week of a limit window: when it ran, its readings (ms into the week, percent used), and the highest. */
export interface UsageLimitWeek {
  start: number;
  end: number;
  peak: number;
  points: Array<[number, number]>;
}

/** A weekly limit window of one account, its weeks oldest first. */
export interface UsageLimitWindow {
  window: string;
  label: string;
  weeks: UsageLimitWeek[];
}

/** An account's weekly limits, as T3 read them (T3's limits log). */
export interface UsageLimitAccount {
  provider: string;
  /** The provider instance or limit source it was read for. */
  instance: string;
  /** The account as T3 names it (an email), or '' when it named none. */
  account: string;
  windows: UsageLimitWindow[];
  /** Its latest reading, ms. */
  lastAt: number;
}

export interface UsageAnswer {
  /** The range, both days included. */
  from: string;
  to: string;
  days: UsageDay[];
  providers: UsageProvider[];
  limits: UsageLimitAccount[];
  /** T3's kinds of work in its settings' order (a group's colour is its place, unless it has its own), then any others a record names. */
  workGroups: UsageWorkGroup[];
  /** Every note for the chart, oldest first, whether or not the range holds its day (the page offers its switch when there are any). */
  annotations: UsageAnnotation[];
  /** The shared kinds of work spread over the others in the range's `work` (by name, Other's key among them), and how much; null when none was. */
  spread: ({ from: string[] } & UsageAmount) | null;
  /** The computers the range's usage ran on, by name, the most tokens first (UNKNOWN_COMPUTER last). */
  computers: string[];
  /** The part of the range's cost that is an estimate: calls Infinitary's ledger has no price for, at their model's list price (server/listPrices.ts); null when there is none. */
  estimated: UsageAmount | null;
  t3: { importedAt: number | null; records: number; firstDay: string | null; lastDay: string | null };
  /** When Infinitary's ledger was last filed; null when it never was. */
  infinitaryFiledAt: number | null;
}
