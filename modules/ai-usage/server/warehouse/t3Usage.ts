// T3 Code's usage records, filed in the archive (docs/events.md's "T3's usage and limits"). T3 already reads every
// tool's session files, removes the copies, prices each model call from its price list and labels where it came from;
// rather than work all that out a second time, the archive asks T3 for its records (`t3 usage export`, one JSON line a
// model call, as T3's Usage page counts it) and keeps them in the module's `llm_t3_usage`, for good, as T3 gave them.
//
// Each night's export covers a window of days and is filed record by record, each record the export has taking the
// place of the archive's record of that call, in one transaction, so running it again changes nothing. A record is
// known by its call's id where T3 gives one (`callId`: for Claude the API's message and request id), else by its
// provider, session and time. The id is what keeps a call one row: T3 takes a call's session, and sometimes its time,
// from whichever copy of the transcript it reads first, and a fork, a transcript the tool deleted or a T3 upgrade can
// change which copy that is, so the same call can come out of a later export under another session or time, or on
// another day. A filed record matched by id is replaced wherever it was filed; one without an id (filed before T3 gave
// ids) is matched by provider, session and time and takes its call's id then. A filed record is never dropped: one the
// export no longer has (the tools delete their old sessions, and T3 forgets what it read from them) is kept as filed.
// A record is `final` once T3 has closed its day (its origin label written down); a kept record still open is closed
// with its day, once T3 has closed a day at or after it and on or after the first day T3 closed (in the archive, or in
// the export). The days from that first day onwards are taken again each night until every record in them is final,
// but a record still open OPEN_AT_MOST_DAYS after its day no longer holds the window there (T3 never closes a call it
// found after the call's day was closed); it is kept as filed, and `--since` still reaches it. The days before T3
// began closing days are never final and never change, so they are taken once, the first night, and again only when
// asked (`--since`); until T3 has closed a day, each night takes the days from the last one filed.
//
// T3's command runs the app's own server code, read-only: `T3_CODE_APP` in `.env.local` names the app (a macOS
// `.app`, run as Node with ELECTRON_RUN_AS_NODE, or a `t3` executable), and the T3 home is the folder that holds
// `T3_CODE_STATE`'s `userdata/` (T3's `--base-dir`). With neither set there is nothing to file, and the night says so.

import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { basename, dirname, join } from "node:path";
import { Data, Duration, Effect } from "effect";
import { addDays, dayKey, getMeta, LOCALE, pathSetting, setMeta, spawnScoped, TIME_ZONE, transaction, type Db } from "life-archive/sdk/server.ts";
import { USAGE_IMPORTED_KEY } from "../db.ts";

/** The day a first export starts from: before any T3 usage there is. */
export const FIRST_DAY = "2000-01-01";

export { USAGE_IMPORTED_KEY };

/** One line of T3's export (fork/README.md's "Usage export"), as the archive reads it. */
export interface T3UsageRecord {
  at: number;
  provider: string;
  model: string | null;
  session: string;
  /**
   * T3's id for the model call, the same in every export whichever copy of the transcript T3 read it from; null when
   * T3 gives none (the provider names none, or a T3 from before it printed ids). A record made in code may leave it out.
   */
  callId?: string | null;
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  costUsd: number | null;
  /** T3's origin label, whole; null when T3 had none. */
  origin: Record<string, unknown> | null;
  final: boolean;
  /**
   * The kind of work T3 counts the call to (its export's `group`: a group its settings name, t3Work.ts), null when it
   * counts to none. Its own group, a shared one included: the page spreads shared groups as T3's does (../work.ts).
   * A record made in code may leave it out.
   */
  work?: string | null;
  /**
   * The member of `work` that placed the call (its export's `member`): T3's key for it (a project's id, or `folder:`
   * and the folder entry as written) and its name as T3 names it; null outside a group that opens into members, and
   * for a T3 from before its export named members. Whether it shows is T3's settings' to say (t3Work.ts), not the
   * record's. A record made in code may leave it out.
   */
  member?: T3UsageMember | null;
}

/** A kind of work's member as T3's export names it. */
export interface T3UsageMember {
  key: string;
  name: string;
}

/** The export's `member`, or null when it names none or is not one: a T3 from before it named members has none. */
function readMember(raw: unknown): T3UsageMember | null {
  if (!raw || typeof raw !== "object") return null;
  const { key, name } = raw as Record<string, unknown>;
  return typeof key === "string" && key && typeof name === "string" && name ? { key, name } : null;
}

export class T3UsageError extends Data.TaggedError("T3UsageError")<{ readonly message: string }> {}

const count = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null);

/** A line of the export as a record, or why it is not one. */
export function readUsageLine(line: string): T3UsageRecord | string {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(line) as Record<string, unknown>;
  } catch {
    return "not JSON";
  }
  if (!raw || typeof raw !== "object") return "not an object";
  const at = typeof raw.at === "string" ? Date.parse(raw.at) : Number.NaN;
  if (!Number.isFinite(at)) return "no time";
  if (typeof raw.provider !== "string" || !raw.provider) return "no provider";
  if (typeof raw.sessionId !== "string" || !raw.sessionId) return "no session";
  const tokens = (raw.tokens ?? {}) as Record<string, unknown>;
  const [input, cacheRead, cacheWrite, output] = [tokens.input, tokens.cacheRead, tokens.cacheWrite, tokens.output].map(count);
  if (input === null || cacheRead === null || cacheWrite === null || output === null) return "tokens missing";
  const origin = raw.origin && typeof raw.origin === "object" ? (raw.origin as Record<string, unknown>) : null;
  return {
    at,
    provider: raw.provider,
    model: typeof raw.model === "string" ? raw.model : null,
    session: raw.sessionId,
    callId: typeof raw.callId === "string" && raw.callId ? raw.callId : null,
    input, cacheRead, cacheWrite, output,
    costUsd: typeof raw.costUsd === "number" && Number.isFinite(raw.costUsd) ? raw.costUsd : null,
    origin,
    final: raw.final === true,
    work: typeof raw.group === "string" && raw.group ? raw.group : null,
    member: typeof raw.group === "string" && raw.group ? readMember(raw.member) : null,
  };
}

/** The days to ask T3 for: [since, until], both local days. */
export interface UsageWindow {
  since: string;
  until: string;
}

/**
 * How many days after its day a record still not final holds the nightly window open there. T3 ordinarily closes a
 * call's day one to three nights after it; but a call it finds, or reads from another copy, after its day was closed
 * stays not final for good, and would hold the window at its day for ever, the export taking more days each night and
 * reaching days whose transcripts the tools have deleted (Claude Code's, 30 days after a session last changed). Two
 * weeks is several times the ordinary three nights, rides out a fortnight with T3 not running, and stays well short of
 * those 30 days.
 */
export const OPEN_AT_MOST_DAYS = 14;

/**
 * The window tonight's export takes, to `today`: everything from FIRST_DAY when nothing is filed yet; else from the
 * first day with a record not final, among the days from the first day holding a final one (T3's closing began there;
 * the days before it never close) and within OPEN_AT_MOST_DAYS of today, or from the last day filed when none of those
 * is open or T3 has closed no day yet.
 */
export function usageWindow(db: Db, today: string): UsageWindow {
  const { last, firstFinal } = db.prepare("SELECT max(day) AS last, min(CASE WHEN final = 1 THEN day END) AS firstFinal FROM llm_t3_usage").get() as { last: string | null; firstFinal: string | null };
  if (last === null) return { since: FIRST_DAY, until: today };
  const open = firstFinal === null ? null : (db.prepare("SELECT min(day) AS day FROM llm_t3_usage WHERE final = 0 AND day >= ? AND day >= ?").get(firstFinal, addDays(today, -OPEN_AT_MOST_DAYS)) as { day: string | null }).day;
  const since = open !== null && open < last ? open : last;
  return { since: since < today ? since : today, until: today };
}

export interface FiledUsage {
  window: UsageWindow;
  /** The archive's records the export's took the place of (the same call: by its id, else by provider, session and time). */
  replaced: number;
  added: number;
  final: number;
  /** The days holding records the export no longer has, kept as filed. */
  kept: string[];
  /** The kept days whose records still open are closed, T3 having closed them. */
  closed: string[];
  /** Records outside the window asked for, left out. */
  outside: number;
}

/** A record's call by its provider, session and time: how the export and the archive know a call without an id. */
const callKey = (provider: string, session: string, at: number) => `${provider}\u0000${session}\u0000${at}`;

/** A record's call by T3's id for it. */
const idKey = (provider: string, callId: string) => `${provider}\u0000${callId}`;

/**
 * Files `records` record by record over the window's days, in one transaction (or, with `dryRun`, says what it would).
 * A filed record is an exported record's call when they share the provider and T3's id for the call; failing that,
 * when either has no id, when they share provider, session and time (so an old record without an id takes its call's
 * id the first time its call is exported with one, and two calls with one time but two ids are two). A record matched
 * by id is replaced wherever it was filed, another session, time or day included: a call that moved is moved, never
 * doubled. A filed record the export no longer has is kept; one of them still open is closed once T3 has closed its
 * day: none of the day's exported records open, a day of it or after it closed, and the day not before the first T3
 * closed. An export that lists one call id twice is refused, nothing filed.
 */
export function fileUsage(db: Db, records: readonly T3UsageRecord[], window: UsageWindow, { now = Date.now(), dryRun = false } = {}): FiledUsage {
  const inside = records.filter((r) => {
    const day = dayKey(r.at);
    return day >= window.since && day <= window.until;
  });
  const plan = () => {
    // The exported calls by id, and by provider, session and time: all of them, and those without an id.
    const ids = new Set<string>(), keys = new Set<string>(), keysWithoutId = new Set<string>(), stillOpen = new Set<string>();
    let closedThrough = "", firstClosed: string | null = (db.prepare("SELECT min(day) AS day FROM llm_t3_usage WHERE final = 1").get() as { day: string | null }).day;
    for (const r of inside) {
      const day = dayKey(r.at), key = callKey(r.provider, r.session, r.at);
      keys.add(key);
      if (r.callId) {
        const id = idKey(r.provider, r.callId);
        if (ids.has(id)) throw new Error(`T3's export lists ${r.provider}'s call ${r.callId} twice, so nothing was filed`);
        ids.add(id);
      } else keysWithoutId.add(key);
      if (!r.final) stillOpen.add(day);
      else {
        if (day > closedThrough) closedThrough = day;
        if (firstClosed === null || day < firstClosed) firstClosed = day;
      }
    }
    // A call T3 names by its id is replaced wherever it was filed.
    const replacing = new Set<number>();
    const byId = db.prepare("SELECT id FROM llm_t3_usage WHERE provider = ? AND call_id = ?");
    for (const r of inside) {
      const row = r.callId ? (byId.get(r.provider, r.callId) as { id: number } | undefined) : undefined;
      if (row) replacing.add(row.id);
    }
    const held = db.prepare("SELECT id, day, provider, session, at, final, call_id FROM llm_t3_usage WHERE day >= ? AND day <= ?").all(window.since, window.until) as Array<{ id: number; day: string; provider: string; session: string; at: number; final: number; call_id: string | null }>;
    const kept = new Set<string>(), keptOpen = new Set<string>(), carried = new Map<string, string>();
    for (const row of held) {
      if (replacing.has(row.id)) continue;
      const key = callKey(row.provider, row.session, row.at);
      if ((row.call_id === null ? keys : keysWithoutId).has(key)) {
        replacing.add(row.id);
        if (row.call_id !== null) carried.set(key, row.call_id);
      } else {
        kept.add(row.day);
        if (!row.final) keptOpen.add(row.day);
      }
    }
    const closing = [...keptOpen].filter((day) => firstClosed !== null && day >= firstClosed && day <= closedThrough && !stillOpen.has(day)).sort();
    const result: FiledUsage = {
      window,
      replaced: replacing.size,
      added: inside.length,
      final: inside.filter((r) => r.final).length,
      kept: [...kept].sort(),
      closed: closing,
      outside: records.length - inside.length,
    };
    return { replacing, closing, carried, result };
  };
  if (dryRun) return plan().result;
  return transaction(db, () => {
    const { replacing, closing, carried, result } = plan();
    const drop = db.prepare("DELETE FROM llm_t3_usage WHERE id = ?");
    for (const id of replacing) drop.run(id);
    const close = db.prepare("UPDATE llm_t3_usage SET final = 1 WHERE day = ? AND final = 0");
    for (const day of closing) close.run(day);
    const insert = db.prepare(
      `INSERT INTO llm_t3_usage (at, day, provider, model, session, call_id, input, cache_read, cache_write, output, cost_usd, origin, final, work, member, imported_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    // A member keeps the name the latest export gives it: T3 names every record by its settings as they are now.
    const name = db.prepare("INSERT INTO llm_t3_member (work, key, name) VALUES (?, ?, ?) ON CONFLICT (work, key) DO UPDATE SET name = excluded.name");
    const originId = origins(db);
    for (const r of inside) {
      const key = callKey(r.provider, r.session, r.at);
      const callId = r.callId || carried.get(key) || null;
      if (!r.callId) carried.delete(key);
      insert.run(r.at, dayKey(r.at), r.provider, r.model, r.session, callId, r.input, r.cacheRead, r.cacheWrite, r.output, r.costUsd, r.origin ? originId(r.origin) : null, r.final ? 1 : 0, r.work ?? null, (r.work && r.member?.key) || null, now);
      if (r.work && r.member) name.run(r.work, r.member.key, r.member.name);
    }
    setMeta(db, USAGE_IMPORTED_KEY, String(now));
    return result;
  });
}

/** A label's row in llm_t3_origin, added the first time it is seen: the label's keys sorted, so one label is one row. */
function origins(db: Db): (origin: Record<string, unknown>) => number {
  const known = new Map<string, number>();
  const find = db.prepare("SELECT id FROM llm_t3_origin WHERE label = ?");
  const add = db.prepare("INSERT INTO llm_t3_origin (label, device, started) VALUES (?, ?, ?)");
  return (origin) => {
    const label = JSON.stringify(Object.fromEntries(Object.entries(origin).sort(([a], [b]) => a.localeCompare(b))));
    const kept = known.get(label);
    if (kept !== undefined) return kept;
    const text = (key: string) => (typeof origin[key] === "string" ? (origin[key] as string) : null);
    const id = (find.get(label) as { id: number } | undefined)?.id ?? Number(add.run(label, text("device"), text("started")).lastInsertRowid);
    known.set(label, id);
    return id;
  };
}

/**
 * A day's filed records that may be one call filed twice: records of the same provider, model and all four token
 * counts as another of that day under another session or time. A call that came out of a later export under another
 * session or time before T3 gave call ids was filed again beside its first row, and nothing tells the two apart now
 * but this likeness; two calls can also be alike by chance (small ones more often), so it is a list to look at, not a
 * finding. A set every record of which has T3's id is that many calls, and is not listed.
 */
export interface PossibleDoubles {
  day: string;
  /** The records alike, and how many sets of them (each perhaps one call). */
  records: number;
  sets: number;
  /** Their tokens and T3's price for them (null when none has a price). */
  tokens: number;
  costUsd: number | null;
  /** Of them, the records beyond one call a set (no fewer than its records with an id): what the day counts too many if each set is one call. */
  extra: number;
  extraTokens: number;
  extraCostUsd: number | null;
}

/** Every day's PossibleDoubles, oldest first; none when no records are alike. Reads only. */
export function possibleDoubles(db: Db): PossibleDoubles[] {
  return db.prepare(
    `SELECT day, sum(n) AS records, count(*) AS sets, sum(n * tokens) AS tokens, sum(cost) AS costUsd,
            sum(extra) AS extra, sum(extra * tokens) AS extraTokens, sum(cost * extra / n) AS extraCostUsd
       FROM (SELECT day, count(*) AS n, input + cache_read + cache_write + output AS tokens, sum(cost_usd) AS cost,
                    count(*) - max(count(call_id), 1) AS extra
               FROM llm_t3_usage
              GROUP BY day, provider, model, input, cache_read, cache_write, output
             HAVING count(DISTINCT session || char(0) || at) > 1 AND count(call_id) < count(*))
      GROUP BY day ORDER BY day`,
  ).all() as unknown as PossibleDoubles[];
}

/** A day's PossibleDoubles in a line. */
export function possibleDoublesLine(d: PossibleDoubles, locale = LOCALE): string {
  const n = (value: number) => value.toLocaleString(locale);
  const cost = (usd: number | null) => (usd === null ? "no price" : `$${usd.toFixed(2)}`);
  return `${d.day}: ${n(d.records)} records in ${n(d.sets)} ${d.sets === 1 ? "set" : "sets"} alike but for session or time, ${n(d.tokens)} tokens, ${cost(d.costUsd)}; ${n(d.extra)} beyond one call a set, ${n(d.extraTokens)} tokens, ${cost(d.extraCostUsd)}`;
}

/** When T3's usage was last filed in `db` (ms), or null. */
export const usageImportedAt = (db: Db): number | null => {
  const kept = getMeta(db, USAGE_IMPORTED_KEY);
  return kept === null ? null : Number(kept);
};

/** How T3's command line is run: the program, the arguments before its own, and what its environment adds. */
export interface T3Command {
  program: string;
  args: readonly string[];
  env: Readonly<Record<string, string>>;
  /** T3's home (its --base-dir): the folder holding userdata/. */
  home: string;
}

/**
 * T3's command line as the settings name it (see the top): `app` a macOS .app (its executable run as Node on its
 * server's bin.mjs) or a `t3` executable, `state` T3's statev2.sqlite in its home's userdata/. Null when either is
 * not set.
 */
export function t3Command(app = pathSetting("T3_CODE_APP"), state = pathSetting("T3_CODE_STATE")): T3Command | null {
  if (!app || !state) return null;
  const home = dirname(dirname(state));
  if (app.endsWith(".app")) {
    return {
      program: join(app, "Contents", "MacOS", basename(app, ".app")),
      args: [join(app, "Contents", "Resources", "app.asar", "apps", "server", "dist", "bin.mjs")],
      env: { ELECTRON_RUN_AS_NODE: "1" },
      home,
    };
  }
  return { program: app, args: [], env: {}, home };
}

/** Why there is no T3 to ask, in a line, for when t3Command gives none. */
export const NO_T3 = "T3_CODE_APP and T3_CODE_STATE are not both set in .env.local: nothing to ask T3 for";

/** How long T3's export is given before it is stopped and the night goes on without it. */
export const EXPORT_WITHIN: Duration.Input = "10 minutes";

/**
 * The records T3 exports for `window`, read line by line as they come; a line that is not a record is a problem. An
 * export not done `within` is stopped, and fails.
 */
export const exportUsage = (command: T3Command, window: UsageWindow, within: Duration.Input = EXPORT_WITHIN): Effect.Effect<{ records: T3UsageRecord[]; problems: Record<string, number> }, T3UsageError> =>
  Effect.scoped(
    Effect.gen(function* () {
      const args = [...command.args, "usage", "export", "--base-dir", command.home, "--since", window.since, "--until", window.until, "--time-zone", TIME_ZONE];
      const { child, exited } = yield* spawnScoped(() => spawn(command.program, args, { env: { ...process.env, ...command.env }, stdio: ["ignore", "pipe", "pipe"] }));
      const records: T3UsageRecord[] = [];
      const problems: Record<string, number> = {};
      let stderr = "";
      let failed: Error | null = null;
      child.on("error", (error) => (failed ??= error));
      child.stderr!.on("data", (chunk) => (stderr = (stderr + chunk).slice(-2000)));
      const lines = createInterface({ input: child.stdout!, crlfDelay: Infinity });
      lines.on("line", (line) => {
        if (!line.trim()) return;
        const read = readUsageLine(line);
        if (typeof read === "string") problems[read] = (problems[read] ?? 0) + 1;
        else records.push(read);
      });
      const { code, signal } = yield* exited;
      if (failed) return yield* new T3UsageError({ message: `T3's export could not start: ${(failed as Error).message}` });
      if (code !== 0) return yield* new T3UsageError({ message: `T3's export ${signal ? `was stopped by ${signal}` : `exited ${code}`}${stderr.trim() ? `: ${stderr.trim()}` : ""}` });
      return { records, problems };
    }),
  ).pipe(
    Effect.timeoutOrElse({
      duration: within,
      orElse: () => Effect.fail(new T3UsageError({ message: `T3's export did not finish in ${Duration.format(Duration.fromInputUnsafe(within))}: stopped it, filed nothing` })),
    }),
  );

/** The window's days in a line ("2026-11-16 to 2026-11-17"). */
export const windowText = ({ since, until }: UsageWindow): string => (since === until ? since : `${since} to ${until}`);

const usageError = (error: unknown) => new T3UsageError({ message: (error as Error).message });

/** The night's import: tonight's window (or from `since`) exported and filed. */
export const importUsage = (db: Db, command: T3Command, { since, today = dayKey(Date.now()), dryRun = false }: { since?: string; today?: string; dryRun?: boolean } = {}) =>
  Effect.gen(function* () {
    const window = since ? { since, until: today } : yield* Effect.try({ try: () => usageWindow(db, today), catch: usageError });
    const { records, problems } = yield* exportUsage(command, window);
    const filed = yield* Effect.try({ try: () => fileUsage(db, records, window, { dryRun }), catch: usageError });
    return { ...filed, problems };
  });
