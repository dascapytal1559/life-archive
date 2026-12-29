// The LLM usage, for the AI usage page (../wire.ts's USAGE_API, the module's viewer/UsageView.tsx; docs/events.md's
// "The AI usage page"): tokens and cost a day and a provider over a range of days, each day by the app that made the
// calls, by T3's labels of where they came from (its device box's phone and computer, typed there or sent by an agent;
// its process box's journal, routines and incidents) and by the kind of work they were (the groups the captain names in
// T3, shared ones spread over the others as T3 spreads them, each opening into its members, the projects and folders in
// it: work.ts) and by the computer they ran on, the providers over the range, T3's notes for the chart
// (warehouse/t3Annotations.ts), and each account's weekly limits, week by week. Read from the module's database alone, answered by its route (http.ts).
//
// Three sources are added up, no call twice:
//
//   - T3's records (llm_t3_usage, warehouse/t3Usage.ts): a session's day is T3's whenever T3 has any of that session
//     that day, a reply copied from another session by that one's id too. T3 places every model call at its own time and
//     prices it.
//   - Infinitary's ledger (llm_infinitary_usage, warehouse/infinitaryUsage.ts): every call of Infinitary's from the
//     ledger's first row to when it was last filed, but one T3 has too.
//   - The LLM warehouse's own count, of what neither app has: each reply's tokens on its day, and, for a session T3 has
//     none of on any day, the tokens of a session whose replies carry none (the Grok CLI's; never Claude Code's, whose
//     every reply says its tokens: one with no such reply of its own repeats the replies of the session it went on
//     from, which count there) and the cost a tool itself wrote down, on the day it began. Infinitary's session files
//     count only outside its ledger's time. A warehouse session is T3's session by the tool's own id (a subagent's, its
//     parent's, as T3 counts it).
//
// A session is one session over the range whichever counted its days; the ledger names none, so Infinitary's are counted
// from their files. A provider's day is T3's when T3 has any of it, the rest added. The Pi CLI's calls go to the row of
// their model's provider. A call of Infinitary's its ledger has no price for is counted at its model's list price, and
// how much of the cost is so estimated is said (listPrices.ts).
//
// Only T3's records carry labels. Infinitary's calls are the computer's. Its tasks' were sent by its first mate, in the
// kind of work their task's folder places them in (infinitaryWork.ts), and are Routines when one of its schedules made
// the task. The first mate's own are credited by the turn they fall in (warehouse/firstMateTurns.ts): typed there when
// the captain's message started it, else sent, in the kinds of work of the tasks it names. Any other count is the
// computer's, typed there, Direct, and Other (no kind of work), as T3 counts usage it has no label for (its
// usageMerge.ts).

import type { DatabaseSync } from "node:sqlite";
import { addDays, dayKey, getMeta, InvalidInputError } from "life-archive/sdk/server.ts";
import {
  OTHER_WORK, UNKNOWN_COMPUTER, USAGE_DEVICE_BANDS, USAGE_PROCESS_BANDS, USAGE_RANGES, type UsageAmount, type UsageAnswer, type UsageDay, type UsageDeviceBand, type UsageLimitAccount, type UsageLimitWeek,
  type UsageApp, type UsageProcessBand, type UsageProvider, type UsageProviderDay, type UsageTokens, type UsageWorkGroup, type UsageWorkMember,
} from "../wire.ts";
import { INFINITARY_FILED_KEY, INFINITARY_HOME, USAGE_IMPORTED_KEY } from "./db.ts";
import { type InfinitaryFolder, infinitaryPlaces, type InfinitaryWork, t3Places, type WorkPlace } from "./infinitaryWork.ts";
import { listPrice } from "./listPrices.ts";
import { FIRST_MATE_HOME } from "./warehouse/firstMateTurns.ts";
import type { InfinitaryFiled } from "./warehouse/infinitaryUsage.ts";
import { annotations } from "./warehouse/t3Annotations.ts";
import { memberHidden, sharedWork, workSettings, type T3WorkGroup } from "./warehouse/t3Work.ts";
import { memberBands, spreadSharedWork } from "./work.ts";

/** The warehouse's origins as T3 names their providers. */
export const PROVIDER_OF_ORIGIN: Readonly<Record<string, string>> = { "claude-code": "claude", codex: "codex", "grok-cli": "grok", pi: "pi", "grok-bot": "grok-bot" };

/** How many weeks of each limit window the page shows. */
export const LIMIT_WEEKS = 12;

/** A week, minutes: the length of a weekly window. */
const WEEK_MINUTES = 7 * 24 * 60;

/** A reset time within this of another is the same reset (Claude's move by a fraction of a second between readings). */
const SAME_RESET_MS = 10 * 60_000;

/** The range asked for: how many days back from today (USAGE_RANGES' second unless said). */
export function readUsageAsk(params: URLSearchParams): { days: number } {
  const text = params.get("days");
  if (text === null) return { days: USAGE_RANGES[1] };
  const days = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  if (!(days >= 1 && days <= 366)) throw new InvalidInputError(`days is a whole number from 1 to 366, not ${JSON.stringify(text)}`);
  return { days };
}

/** A warehouse session (`s`, its event `event`) as T3 names it: the tool's own id, a subagent's its parent's. */
const t3Session = (event: string) =>
  `CASE WHEN json_extract(s.facts, '$.subagent') = 1 AND json_extract(s.facts, '$.parent') IS NOT NULL THEN json_extract(s.facts, '$.parent') ELSE ${event}.native_id END`;

const noTokens = (): UsageTokens => ({ input: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
const add = (into: UsageTokens, more: UsageTokens) => {
  into.input += more.input;
  into.cacheRead += more.cacheRead;
  into.cacheWrite += more.cacheWrite;
  into.output += more.output;
};
const addCost = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : a + b);
/** The warehouse's tokens as T3's: its input counts the cached, T3's does not. */
const asT3 = (input: number, output: number, cacheRead: number, cacheWrite: number): UsageTokens => ({ input: Math.max(0, input - cacheRead - cacheWrite), cacheRead, cacheWrite, output });

/** A label's device band as T3 reads it: one it does not know is the computer's, typed there. */
export function deviceBand(device: string | null, started: string | null): UsageDeviceBand {
  const band = `${device ?? "computer"}${started === "orchestrated" ? "Orchestrated" : "Direct"}`;
  return (USAGE_DEVICE_BANDS as readonly string[]).includes(band) ? (band as UsageDeviceBand) : "computerDirect";
}

/** A label's process band as T3 reads it: one it does not know is Direct. */
export const processBand = (process: string | null): UsageProcessBand => ((USAGE_PROCESS_BANDS as readonly string[]).includes(process ?? "") ? (process as UsageProcessBand) : "other");

/** Adds `tokens` and `cost` to `band` of `split`. */
function addTo<B extends string>(split: Partial<Record<B, UsageAmount>>, band: B, tokens: number, cost: number | null) {
  const amount = (split[band] ??= { tokens: 0, costUsd: 0 });
  amount.tokens += tokens;
  amount.costUsd += cost ?? 0;
}

/** The ledger's providers as the page's rows name them; any other is told by its model. */
const LEDGER_PROVIDER: Readonly<Record<string, string>> = { "anthropic-claude": "claude", "openai-codex": "codex", xai: "grok", "google-antigravity": "antigravity" };

/** The row a model belongs to by its name, which may say its provider first (`openrouter/deepseek/…`). */
function rowOfModel(model: string | null): string {
  const text = (model ?? "").toLowerCase();
  if (text.startsWith("bonsai")) return "local";
  const name = text.slice(text.lastIndexOf("/") + 1);
  if (name.startsWith("deepseek")) return "deepseek";
  if (/^(gpt|codex|o\d)/.test(name)) return "codex";
  if (name.startsWith("grok")) return "grok";
  if (name.startsWith("gemini")) return "antigravity";
  if (name.startsWith("claude")) return "claude";
  return "other";
}

/** The Pi CLI is a shell around other providers' models, so its calls go to the row of the model's own. */
const rowOf = (provider: string, model: string | null): string => (provider === "pi" ? rowOfModel(model) : provider);

/** Which of a cell's sources names it: the first that has any of it. */
const SOURCES: ReadonlyArray<UsageProviderDay["source"]> = ["t3", "infinitary", "archive"];

/** A call, or a day's calls, the archive counts or Infinitary does, which carry none of T3's labels. */
interface Own {
  day: string;
  tokens: number;
  cost: number | null;
  app: UsageApp;
  device: UsageDeviceBand;
  process: UsageProcessBand;
  computer: string;
  place: WorkPlace | null;
}

/** Who a call, or a day's calls, of a session counts to on the labelled cards. */
type Labels = Omit<Own, "day" | "tokens" | "cost">;

/** The usage over the `days` days to `today` (see the top). */
export function usageAnswer(core: DatabaseSync, { days, today = dayKey(Date.now()), now = Date.now(), infinitaryWork }: { days: number; today?: string; now?: number; infinitaryWork?: InfinitaryWork }): UsageAnswer {
  const from = addDays(today, -(days - 1));
  const to = today;
  const cells = new Map<string, UsageProviderDay>();
  const addCell = (day: string, provider: string, source: UsageProviderDay["source"], tokens: UsageTokens, cost: number | null) => {
    const key = `${day} ${provider}`;
    const cell = cells.get(key) ?? { provider, source, tokens: noTokens(), costUsd: null };
    if (SOURCES.indexOf(source) < SOURCES.indexOf(cell.source)) cell.source = source;
    add(cell.tokens, tokens);
    cell.costUsd = addCost(cell.costUsd, cost);
    cells.set(key, cell);
  };
  const total = (t: UsageTokens) => t.input + t.cacheRead + t.cacheWrite + t.output;
  const sessions = new Map<string, Set<string>>();
  const sessionsOf = (provider: string) => sessions.get(provider) ?? sessions.set(provider, new Set()).get(provider)!;

  // T3's records, a day, a provider and a model at a time.
  for (const row of core
    .prepare(
      `SELECT day, provider, model, sum(input) AS input, sum(cache_read) AS cacheRead, sum(cache_write) AS cacheWrite, sum(output) AS output, sum(cost_usd) AS cost
       FROM llm_t3_usage WHERE day >= ? AND day <= ? GROUP BY day, provider, model`,
    )
    .all(from, to) as unknown as Array<UsageTokens & { day: string; provider: string; model: string | null; cost: number | null }>) {
    addCell(row.day, rowOf(row.provider, row.model), "t3", row, row.cost);
  }
  const covered = new Set<string>();
  const coveredSessions = new Set<string>();
  for (const row of core.prepare("SELECT DISTINCT day, provider, model, session FROM llm_t3_usage WHERE day >= ? AND day <= ?").all(from, to) as Array<{ day: string; provider: string; model: string | null; session: string }>) {
    sessionsOf(rowOf(row.provider, row.model)).add(row.session);
    covered.add(`${row.day} ${row.provider} ${row.session}`);
    coveredSessions.add(`${row.provider} ${row.session}`);
  }

  // Infinitary's ledger counts its calls from its first row to when it was last filed, and its session files the rest.
  const filedText = getMeta(core, INFINITARY_FILED_KEY);
  const filed = filedText === null ? null : (JSON.parse(filedText) as InfinitaryFiled);
  const ledgerFrom = (core.prepare("SELECT min(at) AS at FROM llm_infinitary_usage").get() as { at: number | null }).at;
  const ledger = filed && ledgerFrom !== null ? { first: ledgerFrom, last: filed.filedAt } : { first: Number.MAX_SAFE_INTEGER, last: -1 };
  const inLedger = (at: number) => at >= ledger.first && at <= ledger.last;
  // A session is Infinitary's by its account, or by running in Infinitary's data folder on the terminal's own login.
  // With no folder to name, a line break matches no path.
  const under = filed ? `${filed.data}/` : "\n";
  const infinitary = "(coalesce(json_extract(s.facts, '$.account'), '') LIKE 'infinitary%' OR instr(s.project, :under) = 1)";

  const settings = workSettings(core);
  const places = infinitaryPlaces(settings, infinitaryWork);
  const computers = computersOf(core);
  const folders = new Map(
    (core.prepare("SELECT dir, folder, repo FROM llm_infinitary_place").all() as Array<{ dir: string; folder: string; repo: string | null }>).map((p) => [p.dir, p]),
  );
  const own: Own[] = [];
  const countOwn = (day: string, tokens: UsageTokens, cost: number | null, by: Labels) => {
    own.push({ day, tokens: total(tokens), cost, ...by });
  };
  /** How a session in `project` counts on the labelled cards: Infinitary's by where it ran, any other as T3 counts usage it has no label for. */
  const sessionLabels = (isInfinitary: boolean, project: string, session: string): Labels => {
    const by = { process: "other", computer: computers.ofSession(session) } as const;
    if (!isInfinitary) return { ...by, app: "elsewhere", device: "computerDirect", place: null };
    if (filed && project === `${filed.data}/${FIRST_MATE_HOME}`) return { ...by, app: "infinitary", device: "computerDirect", place: places(null) };
    return { ...by, app: "infinitary", device: "computerOrchestrated", place: places(folders.get(project) ?? { folder: project, repo: null }) };
  };

  // The warehouse's own count, of each session only on the days T3 has nothing of it.
  const archive = (day: string, raw: string, model: string | null, session: string, tokens: UsageTokens, cost: number | null, labels: Labels, madeIn: string | null = null) => {
    if (covered.has(`${day} ${raw} ${session}`) || covered.has(`${day} ${raw} ${madeIn}`)) return;
    const provider = rowOf(raw, model);
    addCell(day, provider, "archive", tokens, cost);
    countOwn(day, tokens, cost, labels);
    sessionsOf(provider).add(session);
  };
  const providerOf = (origin: string) => PROVIDER_OF_ORIGIN[origin] ?? origin;
  for (const row of core
    .prepare(
      `SELECT e.day, se.origin, t.model, ${t3Session("se")} AS session, json_extract(t.facts, '$.madeIn') AS madeIn, s.project, ${infinitary} AS isInfinitary,
         (e.at >= :first AND e.at <= :last) AS inLedger, sum(coalesce(t.input_tokens, 0)) AS input, sum(coalesce(t.output_tokens, 0)) AS output,
         sum(coalesce(t.cache_read_tokens, 0)) AS cacheRead, sum(coalesce(t.cache_write_tokens, 0)) AS cacheWrite
       FROM event e
       JOIN llm_turn t ON e.detail = 'llm_turn' AND t.id = e.detail_id AND t.role = 'reply'
       JOIN llm_session s ON s.id = t.session_id
       JOIN event se ON se.detail = 'llm_session' AND se.detail_id = t.session_id
       WHERE e.kind = 'llm_reply' AND e.day >= :from AND e.day <= :to AND (t.input_tokens IS NOT NULL OR t.output_tokens IS NOT NULL)
       GROUP BY e.day, se.origin, t.session_id, madeIn, t.model, inLedger`,
    )
    .all({ from, to, under, ...ledger }) as Array<{ day: string; origin: string; model: string | null; session: string; madeIn: string | null; project: string; isInfinitary: number; inLedger: number; input: number; output: number; cacheRead: number; cacheWrite: number }>) {
    const raw = providerOf(row.origin);
    // The ledger has these calls, but no sessions: the file still counts one.
    if (row.isInfinitary && row.inLedger) sessionsOf(rowOf(raw, row.model)).add(row.session);
    else archive(row.day, raw, row.model, row.session, asT3(row.input, row.output, row.cacheRead, row.cacheWrite), null, sessionLabels(!!row.isInfinitary, row.project, row.session), row.madeIn);
  }

  // A session's replies by model: all their tokens, and those the ledger does not have.
  // CROSS JOIN starts from the session's turns: left to itself SQLite walks every turn's event, once a session.
  const replies = core.prepare(
    `SELECT t.model, sum(coalesce(t.input_tokens, 0) + coalesce(t.output_tokens, 0)) AS tokens,
       sum(CASE WHEN :isInfinitary AND e.at >= :first AND e.at <= :last THEN 0 ELSE coalesce(t.input_tokens, 0) + coalesce(t.output_tokens, 0) END) AS kept
     FROM llm_turn t CROSS JOIN event e ON e.detail = 'llm_turn' AND e.detail_id = t.id
     WHERE t.session_id = :id AND t.role = 'reply' GROUP BY t.model`,
  );
  for (const row of core
    .prepare(
      `SELECT e.day, e.at, e.origin, s.id, s.model, s.project, ${t3Session("e")} AS session, ${infinitary} AS isInfinitary, s.cost_usd AS cost,
         coalesce(s.input_tokens, 0) AS input, coalesce(s.output_tokens, 0) AS output, coalesce(s.cache_read_tokens, 0) AS cacheRead, coalesce(s.cache_write_tokens, 0) AS cacheWrite,
         e.origin = 'claude-code' OR EXISTS (SELECT 1 FROM llm_turn x WHERE x.session_id = s.id AND x.role = 'reply' AND (x.input_tokens IS NOT NULL OR x.output_tokens IS NOT NULL)) AS byReply
       FROM event e JOIN llm_session s ON e.detail = 'llm_session' AND s.id = e.detail_id
       WHERE e.kind = 'llm_session' AND e.day >= :from AND e.day <= :to AND (s.cost_usd IS NOT NULL OR s.input_tokens IS NOT NULL OR s.output_tokens IS NOT NULL)`,
    )
    .all({ from, to, under }) as Array<{ day: string; at: number; origin: string; id: number; model: string | null; project: string; session: string; isInfinitary: number; cost: number | null; input: number; output: number; cacheRead: number; cacheWrite: number; byReply: number }>) {
    const raw = providerOf(row.origin);
    if (coveredSessions.has(`${raw} ${row.session}`)) continue;
    // A tool says one cost for a whole session: a model's part of it, and the ledger's, are told by the tokens.
    const split = raw === "pi" || row.isInfinitary ? (replies.all({ id: row.id, isInfinitary: row.isInfinitary, ...ledger }) as Array<{ model: string | null; tokens: number; kept: number }>) : [];
    const all = split.reduce((sum, part) => sum + part.tokens, 0);
    const whole = { model: row.model, share: row.isInfinitary && inLedger(row.at) ? 0 : 1 };
    const parts = all > 0 ? split.map((part) => ({ model: part.model, share: part.kept / all })) : [whole];
    const tokens = row.byReply ? noTokens() : asT3(row.input, row.output, row.cacheRead, row.cacheWrite);
    for (const { model, share } of parts) {
      if (share === 0) sessionsOf(rowOf(raw, model)).add(row.session);
      else archive(row.day, raw, model, row.session, share === 1 ? tokens : noTokens(), row.cost === null ? null : row.cost * share, sessionLabels(!!row.isInfinitary, row.project, row.session));
    }
  }

  // Infinitary's ledger. A task's calls were sent by the first mate. The first mate's own are the turn's they fall in
  // (warehouse/firstMateTurns.ts): typed there when the captain's message started it, and gone evenly to the tasks it
  // names, wherever each of them counts. One in no turn on file is taken as his, and as no task's.
  const turnAt = firstMateTurns(core);
  const taskPlaces = new Map(
    (core.prepare("SELECT id, folder, repo FROM llm_infinitary_task WHERE folder IS NOT NULL").all() as unknown as Array<InfinitaryFolder & { id: string }>).map(({ id, folder, repo }) => [id, places({ folder, repo })]),
  );
  const estimated = { tokens: 0, costUsd: 0 };
  for (const row of core
    .prepare(
      `SELECT u.at, u.day, u.task, u.provider, u.model, u.input, u.cache_read AS cacheRead, u.cache_write AS cacheWrite, u.output, u.cost_usd AS cost, u.account,
         u.folder, u.repo, coalesce(t.scheduled, 0) AS scheduled
       FROM llm_infinitary_usage u LEFT JOIN llm_infinitary_task t ON t.id = u.task WHERE u.t3 = 0 AND u.day >= ? AND u.day <= ? AND u.at <= ?`,
    )
    .all(from, to, ledger.last) as unknown as Array<UsageTokens & { at: number; day: string; task: string; provider: string | null; model: string | null; cost: number | null; account: string | null; folder: string | null; repo: string | null; scheduled: number }>) {
    const cost = row.cost ?? listPrice(row.model, row);
    if (row.cost === null && cost !== null) {
      estimated.tokens += total(row);
      estimated.costUsd += cost;
    }
    addCell(row.day, LEDGER_PROVIDER[row.provider ?? ""] ?? rowOfModel(row.model), "infinitary", row, cost);
    const by = { app: "infinitary", process: row.scheduled ? "routines" : "other", computer: computers.ofAccount(row.account) } as const;
    if (row.task !== "firstmate") {
      countOwn(row.day, row, cost, { ...by, device: "computerOrchestrated", place: row.folder === null ? null : places({ folder: row.folder, repo: row.repo }) });
      continue;
    }
    const turn = turnAt(row.at);
    const device = turn === null || turn.captain ? "computerDirect" : "computerOrchestrated";
    const named = turn?.tasks.flatMap((task) => taskPlaces.get(task) ?? []) ?? [];
    if (named.length === 0) countOwn(row.day, row, cost, { ...by, device, place: places(null) });
    // Whole tokens, the first of them taking what does not divide, so the parts add up to the call.
    const each = Math.floor(total(row) / named.length);
    named.forEach((place, i) => own.push({ ...by, day: row.day, device, place, tokens: i === 0 ? total(row) - each * (named.length - 1) : each, cost: cost === null ? null : cost / named.length }));
  }

  // The days, every one of the range, and the providers over them, the most tokens first.
  const byProvider = new Map<string, UsageProvider>();
  const dayList: UsageDay[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) dayList.push({ day, providers: [], apps: {}, devices: {}, processes: {}, computers: {}, work: {}, members: {} });
  const dayAt = new Map(dayList.map((d) => [d.day, d]));
  for (const [k, cell] of cells) {
    if (total(cell.tokens) === 0 && cell.costUsd === null) continue;
    dayAt.get(k.slice(0, 10))?.providers.push(cell);
    const p = byProvider.get(cell.provider) ?? { provider: cell.provider, tokens: noTokens(), costUsd: null, sessions: 0, t3Days: 0, archiveDays: 0 };
    add(p.tokens, cell.tokens);
    p.costUsd = addCost(p.costUsd, cell.costUsd);
    if (cell.source === "t3") p.t3Days++;
    else if (cell.source === "archive") p.archiveDays++;
    byProvider.set(cell.provider, p);
  }
  const providers = [...byProvider.values()].sort((a, b) => total(b.tokens) - total(a.tokens) || a.provider.localeCompare(b.provider));
  for (const p of providers) p.sessions = sessionsOf(p.provider).size;
  for (const d of dayList) d.providers.sort((a, b) => providers.findIndex((p) => p.provider === a.provider) - providers.findIndex((p) => p.provider === b.provider));

  // Each day by app and by T3's labels.
  for (const row of core
    .prepare(
      `SELECT u.day, o.device, o.started, json_extract(o.label, '$.process') AS process, sum(u.input + u.cache_read + u.cache_write + u.output) AS tokens, sum(u.cost_usd) AS cost
       FROM llm_t3_usage u LEFT JOIN llm_t3_origin o ON o.id = u.origin WHERE u.day >= ? AND u.day <= ? GROUP BY 1, 2, 3, 4`,
    )
    .all(from, to) as Array<{ day: string; device: string | null; started: string | null; process: string | null; tokens: number; cost: number | null }>) {
    const d = dayAt.get(row.day);
    if (!d) continue;
    addTo(d.apps, "t3", row.tokens, row.cost);
    addTo(d.devices, deviceBand(row.device, row.started), row.tokens, row.cost);
    addTo(d.processes, processBand(row.process), row.tokens, row.cost);
  }
  const work = new Map<string, Map<string, UsageAmount>>(dayList.map((d) => [d.day, new Map()]));
  const addAmount = (into: Map<string, UsageAmount>, key: string, tokens: number, cost: number | null) => {
    const amount = into.get(key) ?? { tokens: 0, costUsd: 0 };
    amount.tokens += tokens;
    amount.costUsd += cost ?? 0;
    into.set(key, amount);
  };
  const addWork = (day: string, group: string, tokens: number, cost: number | null) => {
    const amounts = work.get(day);
    if (amounts) addAmount(amounts, group, tokens, cost);
  };
  /** Each group's members placed here, which T3's records do not name there. */
  const placed = new Map<string, Placed>();
  const addPlaced = (day: string, place: WorkPlace, tokens: number, cost: number | null) => {
    const group = placed.get(place.group) ?? { members: new Map(), days: new Map() };
    placed.set(place.group, group);
    group.members.set(place.key, place);
    const amounts = group.days.get(day) ?? new Map<string, UsageAmount>();
    group.days.set(day, amounts);
    addAmount(amounts, place.key, tokens, cost);
  };
  const t3Place = t3Places(settings, infinitaryWork);
  /** Where the archive's settings move a T3 record of `member` from the kind of work T3 gave it. */
  const movedTo = (work: string | null, member: string | null) => {
    const place = t3Place(member);
    return place === null || place.group === work ? null : place;
  };
  for (const row of core
    .prepare("SELECT day, work, member, sum(input + cache_read + cache_write + output) AS tokens, sum(cost_usd) AS cost FROM llm_t3_usage WHERE day >= ? AND day <= ? GROUP BY 1, 2, 3")
    .all(from, to) as Array<{ day: string; work: string | null; member: string | null; tokens: number; cost: number | null }>) {
    const moved = movedTo(row.work, row.member);
    addWork(row.day, moved?.group ?? row.work ?? OTHER_WORK, row.tokens, row.cost);
    if (moved && dayAt.has(row.day)) addPlaced(row.day, moved, row.tokens, row.cost);
  }
  for (const row of core
    .prepare("SELECT day, session, sum(input + cache_read + cache_write + output) AS tokens, sum(cost_usd) AS cost FROM llm_t3_usage WHERE day >= ? AND day <= ? GROUP BY 1, 2")
    .all(from, to) as Array<{ day: string; session: string; tokens: number; cost: number | null }>) {
    const d = dayAt.get(row.day);
    if (d) addTo(d.computers, computers.ofSession(row.session), row.tokens, row.cost);
  }
  for (const { day, tokens, cost, app, device, process, computer, place } of own) {
    const d = dayAt.get(day);
    if (!d || (tokens === 0 && cost === null)) continue;
    addTo(d.apps, app, tokens, cost);
    addTo(d.devices, device, tokens, cost);
    addTo(d.processes, process, tokens, cost);
    addTo(d.computers, computer, tokens, cost);
    addWork(day, place?.group ?? OTHER_WORK, tokens, cost);
    if (place) addPlaced(day, place, tokens, cost);
  }
  // The kinds of work as T3's settings name them, then any a record names that they no longer do, shared ones spread.
  const named = new Set(settings.groups.map((g) => g.name));
  const others = new Set<string>();
  for (const amounts of work.values()) for (const group of amounts.keys()) if (group !== OTHER_WORK && !named.has(group)) others.add(group);
  const shared = new Set(sharedWork(settings, OTHER_WORK));
  const spread = spreadSharedWork(work, shared);
  for (const [day, amounts] of spread) {
    const d = dayAt.get(day)!;
    for (const [group, amount] of amounts) if (amount.tokens > 0 || amount.costUsd > 0) d.work[group] = amount;
  }
  const opened = new Map(settings.groups.filter((g) => g.opens).map((g) => [g.name, openGroup(core, g, from, to, spread, (member) => movedTo(g.name, member) !== null, placed.get(g.name))]));
  for (const [group, { days }] of opened) {
    for (const [day, rows] of days) {
      const kept = [...rows].filter(([, a]) => a.tokens > 0 || a.costUsd > 0);
      if (kept.length > 0) dayAt.get(day)!.members[group] = Object.fromEntries(kept);
    }
  }
  const workGroups: UsageWorkGroup[] = [
    ...settings.groups.map(({ name, colour }) => ({ name, colour, members: opened.get(name)?.members ?? [] })),
    ...[...others].sort().map((name) => ({ name, colour: null, members: [] })),
  ];
  const t3 = core.prepare("SELECT count(*) AS records, min(day) AS firstDay, max(day) AS lastDay FROM llm_t3_usage").get() as { records: number; firstDay: string | null; lastDay: string | null };
  const imported = core.prepare("SELECT value FROM meta WHERE key = ?").get(USAGE_IMPORTED_KEY) as { value: string } | undefined;
  return {
    from, to, days: dayList, providers,
    limits: weeklyLimits(core, now),
    workGroups,
    annotations: annotations(core),
    spread: spreadAmount(work, shared),
    computers: computersByUse(dayList),
    estimated: estimated.tokens > 0 ? estimated : null,
    t3: { importedAt: imported ? Number(imported.value) : null, ...t3 },
    infinitaryFiledAt: filed?.filedAt ?? null,
  };
}

/** The computers `days` ran on, the most tokens first, those no record names last. */
function computersByUse(days: readonly UsageDay[]): string[] {
  const tokens = new Map<string, number>();
  for (const day of days) for (const [name, amount] of Object.entries(day.computers)) tokens.set(name, (tokens.get(name) ?? 0) + amount.tokens);
  return [...tokens.keys()].sort((a, b) => Number(a === UNKNOWN_COMPUTER) - Number(b === UNKNOWN_COMPUTER) || tokens.get(b)! - tokens.get(a)! || a.localeCompare(b));
}

/**
 * The computer a call ran on, by name. An Infinitary call's is its account's (warehouse/infinitaryRecords.ts), and any
 * other's its session's in the index, by the machine's host name: "Riley's Mac mini" is Rileys-Mac-mini there, so one
 * that matches takes Infinitary's name for it. What neither says ran on the computer Infinitary's first mate lives on.
 */
function computersOf(core: DatabaseSync): { ofAccount: (account: string | null) => string; ofSession: (session: string) => string } {
  const names = new Map((core.prepare("SELECT id, name FROM llm_infinitary_computer").all() as Array<{ id: string; name: string }>).map((c) => [c.id, c.name]));
  const home = names.get(INFINITARY_HOME) ?? UNKNOWN_COMPUTER;
  const accounts = new Map((core.prepare("SELECT account, computer FROM llm_infinitary_account").all() as Array<{ account: string; computer: string }>).map((a) => [a.account, names.get(a.computer) ?? home]));
  const plain = (name: string) => name.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  const byHost = new Map([...names.values()].map((name) => [plain(name), name]));
  const sessions = new Map(
    (core.prepare("SELECT e.native_id AS session, d.name FROM event e JOIN device d ON d.id = e.device_id WHERE e.kind = 'llm_session' AND d.kind = 'computer'").all() as Array<{ session: string; name: string }>)
      .map(({ session, name }) => [session, byHost.get(plain(name)) ?? name]),
  );
  return { ofAccount: (account) => accounts.get(account ?? "") ?? home, ofSession: (session) => sessions.get(session) ?? home };
}

/** How long after a first mate's turn ended a call may still be booked to it: compacting its session is, once the turn is over. Longer after, the turn it belongs to is not on file. */
const TURN_BOOKED_MS = 60 * 60_000;

/** The first mate's turn a call at a time was made in: the latest begun by then, as it answers one at a time; null when none on file is near. */
function firstMateTurns(core: DatabaseSync): (at: number) => { captain: boolean; tasks: string[] } | null {
  const turns = core.prepare("SELECT at, end_at AS endAt, captain, tasks FROM llm_infinitary_turn ORDER BY at, id").all() as Array<{ at: number; endAt: number; captain: number; tasks: string }>;
  return (at) => {
    let [low, high] = [0, turns.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (turns[middle]!.at <= at) low = middle + 1;
      else high = middle;
    }
    const turn = turns[low - 1];
    return turn && at <= turn.endAt + TURN_BOOKED_MS ? { captain: turn.captain === 1, tasks: JSON.parse(turn.tasks) as string[] } : null;
  };
}

/** What `shared` had to give over the range, when there was a group to give it to. */
function spreadAmount(days: ReadonlyMap<string, ReadonlyMap<string, UsageAmount>>, shared: ReadonlySet<string>): UsageAnswer["spread"] {
  const amount = { tokens: 0, costUsd: 0 };
  const from = new Set<string>();
  let receivers = false;
  for (const amounts of days.values()) {
    for (const [group, a] of amounts) {
      if (!shared.has(group)) receivers ||= group !== OTHER_WORK && (a.tokens > 0 || a.costUsd > 0);
      else if (a.tokens > 0 || a.costUsd > 0) {
        from.add(group);
        amount.tokens += a.tokens;
        amount.costUsd += a.costUsd;
      }
    }
  }
  return receivers && from.size > 0 ? { from: [...shared].filter((group) => from.has(group)), ...amount } : null;
}

/**
 * Each account's weekly windows (T3's limits log, llm_t3_limit), their last LIMIT_WEEKS weeks (see UsageLimitWeek): a
 * window a week long, or one that names no length but is weekly; a longer or shorter one is no week, and left out.
 */
export function weeklyLimits(core: DatabaseSync, now = Date.now()): UsageLimitAccount[] {
  const rows = core
    .prepare(
      `SELECT at, provider, instance, account, window, label, used_percent AS used, resets_at AS resetsAt
       FROM llm_t3_limit WHERE coalesce(window_minutes = ${WEEK_MINUTES}, kind = 'weekly') AND at >= ? ORDER BY provider, instance, account, window, at`,
    )
    .all(now - (LIMIT_WEEKS + 1) * WEEK_MINUTES * 60_000) as Array<{ at: number; provider: string; instance: string; account: string; window: string; label: string | null; used: number; resetsAt: number | null }>;
  const accounts = new Map<string, UsageLimitAccount>();
  let week: UsageLimitWeek | null = null;
  let windowKey = "";
  for (const row of rows) {
    const accountKey = `${row.provider}\u0000${row.instance}\u0000${row.account}`;
    const account = accounts.get(accountKey) ?? accounts.set(accountKey, { provider: row.provider, instance: row.instance, account: row.account, windows: [], lastAt: 0 }).get(accountKey)!;
    account.lastAt = Math.max(account.lastAt, row.at);
    if (`${accountKey}\u0000${row.window}` !== windowKey) {
      windowKey = `${accountKey}\u0000${row.window}`;
      account.windows.push({ window: row.window, label: row.label ?? row.window, weeks: [] });
      week = null;
    }
    const window = account.windows.at(-1)!;
    if (row.label) window.label = row.label;
    // A reading with no reset time belongs to the week it falls in, when there is one.
    if (row.resetsAt === null && !(week && row.at < week.end)) continue;
    if (row.resetsAt !== null && !(week && Math.abs(week.end - row.resetsAt) <= SAME_RESET_MS)) {
      // A new reset time is a new week: the old one ended early (a reset used) or on time.
      if (week && row.at < week.end) week.end = row.at;
      week = { start: row.resetsAt - WEEK_MINUTES * 60_000, end: row.resetsAt, peak: 0, points: [] };
      window.weeks.push(week);
    }
    week!.points.push([row.at - week!.start, row.used]);
    week!.peak = Math.max(week!.peak, row.used);
  }
  for (const account of accounts.values()) for (const window of account.windows) window.weeks = window.weeks.slice(-LIMIT_WEEKS);
  return [...accounts.values()];
}

/** The members of a group that the usage with none of T3's labels was placed in, and their amounts a day. */
interface Placed {
  members: Map<string, WorkPlace>;
  days: Map<string, Map<string, UsageAmount>>;
}

/**
 * A kind of work that opens, opened into its members' rows over the range (work.ts's memberBands), as T3's Usage page
 * opens it: its members as T3 last named them (llm_t3_member), those of one name one row under the first one's key
 * (projects before folders, each by key), hidden only when every member under it is, coloured by the first colour he
 * gave one of them; the rows with usage in the range alone. Calls T3 placed in no member (before its export named
 * them) count to the group and go to its rows as shared usage does, and those of a member `moved` to another group are
 * that one's.
 */
function openGroup(
  core: DatabaseSync, group: T3WorkGroup, from: string, to: string, spread: ReadonlyMap<string, ReadonlyMap<string, UsageAmount>>, moved: (member: string) => boolean, placed?: Placed,
): { members: UsageWorkMember[]; days: Map<string, Map<string, UsageAmount>> } {
  const t3Members = (core.prepare("SELECT key, name FROM llm_t3_member WHERE work = ?").all(group.name) as Array<{ key: string; name: string }>).filter(({ key }) => !moved(key));
  const added = [...(placed?.members.values() ?? [])].filter((member) => !t3Members.some((known) => known.key === member.key));
  const known = [...t3Members, ...added].sort(
    (a, b) => Number(a.key.startsWith("folder:")) - Number(b.key.startsWith("folder:")) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0),
  );
  const byName = new Map<string, Array<{ key: string; name: string }>>();
  for (const member of known) byName.set(member.name, [...(byName.get(member.name) ?? []), member]);
  const keyOf = new Map([...byName.values()].flatMap((same) => same.map((member) => [member.key, same[0]!.key] as const)));
  const own = new Map<string, Map<string, UsageAmount>>();
  for (const row of core
    .prepare("SELECT day, member, sum(input + cache_read + cache_write + output) AS tokens, sum(cost_usd) AS cost FROM llm_t3_usage WHERE work = ? AND member IS NOT NULL AND day >= ? AND day <= ? GROUP BY 1, 2")
    .all(group.name, from, to) as Array<{ day: string; member: string; tokens: number; cost: number | null }>) {
    const key = keyOf.get(row.member);
    if (key === undefined) continue;
    const amounts = own.get(row.day) ?? new Map<string, UsageAmount>();
    const amount = amounts.get(key) ?? { tokens: 0, costUsd: 0 };
    amount.tokens += row.tokens;
    amount.costUsd += row.cost ?? 0;
    amounts.set(key, amount);
    own.set(row.day, amounts);
  }
  for (const [day, rows] of placed?.days ?? []) {
    const amounts = own.get(day) ?? new Map<string, UsageAmount>();
    own.set(day, amounts);
    for (const [member, more] of rows) {
      const key = keyOf.get(member)!;
      const amount = amounts.get(key) ?? { tokens: 0, costUsd: 0 };
      amounts.set(key, { tokens: amount.tokens + more.tokens, costUsd: amount.costUsd + more.costUsd });
    }
  }
  const target = new Map([...spread].flatMap(([day, amounts]) => (amounts.has(group.name) ? [[day, amounts.get(group.name)!] as const] : [])));
  const days = memberBands(target, own);
  const used = new Set([...days.values()].flatMap((rows) => [...rows].filter(([, a]) => a.tokens > 0 || a.costUsd > 0).map(([key]) => key)));
  const members = [...byName.values()]
    .filter((same) => used.has(same[0]!.key))
    .map((same) => ({
      key: same[0]!.key,
      name: same[0]!.name,
      colour: same.map((member) => group.memberColours[member.key]).find((colour) => colour !== undefined) ?? null,
      hidden: same.every((member) => !placed?.members.get(member.key)?.shown && memberHidden(group, member.key)),
    }));
  return { members, days };
}
