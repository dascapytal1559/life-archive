// T3 Code's made-up usage and limits for the testing data (npm run testing-data), so the AI usage page has something to
// show: three weeks of T3's records (Claude Code most days, Codex and Grok now and then, from a phone or a computer,
// labelled by process as T3 labels them: a day's first Claude session filing the journal every other day and its second
// on an incident once a week, Codex's routines, the rest Direct; and by kind of work, from T3's made-up settings below:
// a day's first Claude session Writing, its second Coordination (shared, so spread over the others), the rest of
// Claude's and Codex's Tooling, Grok's in none, each in a member of its group (MADE_UP_MEMBERS: Tooling's two projects
// named Lantern are one row, its scripts folder hidden, Harbor in its own colour; the oldest three days in none, as a
// T3 from before its export named members gives them); and two made-up notes for the chart, a week and a fortnight back),
// filed as the nightly import files an export, and five weeks of limit readings for two made-up accounts, hourly, each
// week climbing to its own height. With --crowd, the LLM warehouse's made-up sessions go back further, so the days
// before T3's records show the archive's own count. Seeded, so their shape is the same every time; but they are laid
// out back from the moment they are written (`end`, now unless given), on the archive's days (dayKey), so their dates
// and the day each falls on are not. They go into the module's database as the night files them.

import { dayKey, setMeta, transaction, type Db } from "life-archive/sdk/server.ts";
import { ANNOTATIONS_KEY, WORK_SETTINGS_KEY } from "../server/db.ts";
import { fileUsage, type T3UsageRecord } from "../server/warehouse/t3Usage.ts";
import type { T3WorkSettings } from "../server/warehouse/t3Work.ts";

/** T3's made-up kinds of work, as the night keeps them from T3's settings: Coordination shared, Other not. */
export const MADE_UP_WORK: T3WorkSettings = {
  groups: [
    { name: "Tooling", colour: null, shared: false, opens: true, shown: null, hidden: ["folder:~/work/scripts"], memberColours: { "project-harbor": "#2f9e8f" }, isDefault: true, projectIds: ["project-lantern", "project-lantern-web", "project-harbor"], folders: [] },
    { name: "Writing", colour: null, shared: false, opens: true, shown: ["project-essays", "folder:~/notes/letters"], hidden: [], memberColours: {}, isDefault: false, projectIds: ["project-essays"], folders: [] },
    { name: "Coordination", colour: null, shared: true, opens: false, shown: null, hidden: [], memberColours: {}, isDefault: false, projectIds: [], folders: [] },
  ],
  shareOther: false,
  projects: [
    { id: "project-lantern", name: "Lantern", folder: "/home/sample/Projects/lantern" },
    { id: "project-harbor", name: "Harbor", folder: "/home/sample/Projects/harbor" },
    { id: "project-essays", name: "Essays", folder: "/home/sample/Projects/essays" },
    { id: "project-home", name: "sample", folder: "/home/sample" },
  ],
};

/** The made-up members of the groups that open, as T3's export names them. */
export const MADE_UP_MEMBERS = {
  Tooling: [
    { key: "project-lantern", name: "Lantern" },
    { key: "project-lantern-web", name: "Lantern" },
    { key: "project-harbor", name: "Harbor" },
    { key: "folder:~/work/scripts", name: "scripts" },
  ],
  Writing: [
    { key: "project-essays", name: "Essays" },
    { key: "folder:~/notes/letters", name: "letters" },
  ],
} as const;

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** The made-up accounts the limits are read for: never a real one. */
export const MADE_UP_ACCOUNTS = { claude: "riley@example.com", codex: "riley.codex@example.com" } as const;

/** Writes the made-up records and readings into `core`; gives how many of each. */
export function writeCrowdT3Usage(core: Db, end = Date.now()): { records: number; readings: number } {
  const random = mulberry(20261117);
  const records: T3UsageRecord[] = [];
  const firstDay = 20;
  for (let day = firstDay; day >= 0; day--) {
    const morning = end - day * DAY - 10 * HOUR;
    // T3 from before its export named members gives none.
    const memberOf = (work: string | null, pick: number) => {
      const members = work === "Tooling" || work === "Writing" ? MADE_UP_MEMBERS[work] : null;
      return members === null || day >= firstDay - 2 ? null : members[pick % members.length]!;
    };
    const call = (provider: string, model: string, session: string, at: number, scale: number, costPerM: number, process = "other", work: string | null = null, pick = 0) => {
      const tokens = { input: Math.floor(random() * 40), cacheRead: Math.floor(scale * (60_000 + random() * 120_000)), cacheWrite: Math.floor(scale * random() * 6_000), output: Math.floor(scale * (200 + random() * 1_500)) };
      const phone = random() < 0.35;
      records.push({
        at, provider, model, session, ...tokens,
        costUsd: ((tokens.cacheRead + tokens.cacheWrite * 10 + tokens.output * 40) / 1e6) * costPerM,
        origin: { device: phone ? "phone" : "computer", started: random() < 0.7 ? "orchestrated" : "direct", via: "agent", basis: "stamp", reason: "inherited", process },
        // T3 closes a day a day or two after it.
        final: day >= 2,
        work,
        member: memberOf(work, pick),
      });
    };
    for (let s = 2 + Math.floor(random() * 5); s > 0; s--) {
      const session = `made-up-claude-${day}-${s}`;
      for (let c = 20 + Math.floor(random() * 60); c > 0; c--) call("claude", random() < 0.8 ? "claude-opus-5-5" : "claude-sonnet-5-5", session, morning + s * HOUR + c * 60_000, 1, 0.5, s === 1 && day % 2 === 0 ? "journal" : s === 2 && day % 7 === 3 ? "incident" : "other", s === 1 ? "Writing" : s === 2 ? "Coordination" : "Tooling", day + s);
    }
    if (random() < 0.4) for (let c = 10 + Math.floor(random() * 20); c > 0; c--) call("codex", "gpt-5.5-codex", `made-up-codex-${day}`, morning + 5 * HOUR + c * 90_000, 0.8, 0.3, "routines", "Tooling", 2);
    if (random() < 0.3) for (let c = 5 + Math.floor(random() * 10); c > 0; c--) call("grok", "grok-code-fast", `made-up-grok-${day}`, morning + 7 * HOUR + c * 120_000, 0.5, 0.6);
    // The Pi CLI's calls name their provider before the model, which is how the page tells whose they were.
    if (day % 3 === 0) for (let c = 8 + Math.floor(random() * 10); c > 0; c--) call("pi", day % 6 === 0 ? "openai-codex/gpt-6.3-astra" : "xai/grok-4.7", `made-up-pi-${day}`, morning + 8 * HOUR + c * 100_000, 0.7, 0.4, "other", "Tooling", 2);
    if (day % 4 === 1) for (let c = 6 + Math.floor(random() * 10); c > 0; c--) call("antigravity", "gemini-4-neon", `made-up-antigravity-${day}`, morning + 9 * HOUR + c * 110_000, 0.6, 0.4, "other", "Writing", 0);
  }
  const window = { since: dayKey(end - firstDay * DAY - 12 * HOUR), until: dayKey(end) };
  fileUsage(core, records, window, { now: end });
  setMeta(core, WORK_SETTINGS_KEY, JSON.stringify(MADE_UP_WORK));
  setMeta(core, ANNOTATIONS_KEY, JSON.stringify([{ date: dayKey(end - 14 * DAY), label: "New routine" }, { date: dayKey(end - 7 * DAY), label: "Faster model +", logo: "t3" }]));

  // Five weeks of readings, a week each account's own, hourly, the last week still going.
  const insert = core.prepare(
    `INSERT OR IGNORE INTO llm_t3_limit (at, provider, instance, account, window, kind, label, used_percent, resets_at, window_minutes)
     VALUES (?, ?, ?, ?, ?, 'weekly', ?, ?, ?, 10080)`,
  );
  let readings = 0;
  const week = 7 * DAY;
  const accounts = [
    { provider: "claudeAgent", instance: "claude", account: MADE_UP_ACCOUNTS.claude, windows: [["seven_day", "Weekly"], ["seven_day_fable", "Weekly · Fable"]], resetAt: end + 2 * DAY + 3 * HOUR, peaks: [62, 88, 100, 74, 0] },
    { provider: "codex", instance: "codex", account: MADE_UP_ACCOUNTS.codex, windows: [["primary", "Weekly"]], resetAt: end + 4 * DAY + 11 * HOUR, peaks: [18, 35, 27, 51, 0] },
  ];
  transaction(core, () => {
    for (const a of accounts) {
      for (let w = 0; w < a.peaks.length; w++) {
        const resets = a.resetAt - (a.peaks.length - 1 - w) * week;
        const start = resets - week;
        // The week still going climbs at the pace of the one before it.
        const peak = a.peaks[w] || a.peaks[w - 1]!;
        let used = 0;
        for (let at = start + HOUR; at < Math.min(resets, end); at += HOUR) {
          // Use only climbs within a week, in bursts through the day, until the week's height (a full week stays at 100).
          const awake = new Date(at).getHours() >= 8;
          if (awake && random() < 0.5) used = Math.min(peak, 100, used + Math.ceil(random() * (peak / 25)));
          for (const [window, label] of a.windows) {
            const scaled = window === "seven_day_fable" ? Math.min(100, Math.round(used * 0.7)) : used;
            readings += Number(insert.run(at, a.provider, a.instance, a.account, window, label, scaled, resets).changes);
          }
        }
      }
    }
  });
  return { records: records.length, readings };
}

/** A small seeded random number generator (as crowd.ts's). */
function mulberry(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
