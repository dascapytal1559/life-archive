// Infinitary's made-up ledger for the testing data (npm run testing-data), so the AI usage page's App card has its
// three parts: a week of calls on Claude, OpenAI's and Google's models, Google's with no price, filed as the night files
// Infinitary's (../server/warehouse/infinitaryUsage.ts). They come from three made-up tasks, one in no project and one
// a schedule made, and from the first mate, in a turn the owner's message started and one a report did each day; and
// they ran on two made-up computers. Seeded, apart from T3's made-up records, and laid out back from the moment they
// are written.

import { dayKey, setMeta, transaction, type Db } from "life-archive/sdk/server.ts";
import { INFINITARY_FILED_KEY, INFINITARY_HOME } from "../server/db.ts";

const DAY = 86_400_000;
const HOUR = 3_600_000;
const EVERY = 90_000;

const DATA = "/home/sample/.config/infinitary";

/** The made-up tasks, each with the account its calls ran on. */
const TASKS = {
  "made-up-task": { key: "CON-1", folder: "/home/sample/Projects/conductor", repo: "conductor", scheduled: 0, account: "made-up-home" },
  "made-up-scratch": { key: "SCR-1", folder: `${DATA}/default-workspace`, repo: null, scheduled: 0, account: "made-up-home" },
  "made-up-check": { key: "GAR-1", folder: "/home/sample/Projects/garden", repo: "garden", scheduled: 1, account: "made-up-remote" },
} as const;
type MadeUpTask = keyof typeof TASKS;

/** Writes the made-up ledger into `core`; gives how many calls. */
export function writeCrowdInfinitaryUsage(core: Db, end = Date.now()): number {
  let seed = 20261215;
  const random = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  let calls = 0;
  transaction(core, () => {
    const insert = core.prepare(
      "INSERT INTO llm_infinitary_usage (at, id, day, task, provider, model, input, cache_read, cache_write, output, cost_usd, folder, repo, account) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const call = (at: number, task: MadeUpTask | "firstmate", provider: string, model: string) => {
      const [input, cacheRead, cacheWrite, output] = [Math.floor(random() * 40), Math.floor(60_000 + random() * 120_000), Math.floor(random() * 6_000), Math.floor(200 + random() * 1_500)];
      const of = task === "firstmate" ? { folder: null, repo: null, account: "made-up-home" } : TASKS[task];
      const cost = provider === "google-antigravity" ? null : (cacheRead + cacheWrite * 10 + output * 40) / 1e6;
      insert.run(at, ++calls, dayKey(at), task, provider, model, input, cacheRead, cacheWrite, output, cost, of.folder, of.repo, of.account);
    };
    const turn = core.prepare("INSERT INTO llm_infinitary_turn (id, at, end_at, captain, tasks) VALUES (?, ?, ?, ?, ?)");
    for (let day = 6; day >= 0; day--) {
      const morning = end - day * DAY - 9 * HOUR;
      for (let n = 20 + Math.floor(random() * 20); n > 0; n--) call(morning + n * EVERY, n % 6 === 0 ? "made-up-scratch" : "made-up-task", "anthropic-claude", "claude-opus-5-5");
      for (let n = 4 + Math.floor(random() * 6); n > 0; n--) call(morning + HOUR + n * EVERY, "firstmate", "anthropic-claude", "claude-sonnet-5-5");
      if (day % 2 === 0) for (let n = 8; n > 0; n--) call(morning + 2 * HOUR + n * EVERY, "made-up-check", "openai-codex", "gpt-6.3-astra");
      if (day % 3 === 0) for (let n = 5; n > 0; n--) call(morning + 3 * HOUR + n * EVERY, "made-up-task", "google-antigravity", "gemini-4-neon");
      turn.run(`made-up-ask-${day}`, morning + HOUR, morning + HOUR + 3 * EVERY, 1, JSON.stringify(["made-up-task"]));
      turn.run(`made-up-report-${day}`, morning + HOUR + 3 * EVERY + 1, morning + HOUR + 9 * EVERY, 0, JSON.stringify(["made-up-check", "made-up-task"]));
    }
    const task = core.prepare("INSERT INTO llm_infinitary_task (id, key, folder, repo, scheduled) VALUES (?, ?, ?, ?, ?)");
    for (const [id, { key, folder, repo, scheduled }] of Object.entries(TASKS)) task.run(id, key, folder, repo, scheduled);
    const computer = core.prepare("INSERT INTO llm_infinitary_computer (id, name) VALUES (?, ?)");
    computer.run(INFINITARY_HOME, "iMac");
    computer.run("made-up-mini", "Mac mini");
    const account = core.prepare("INSERT INTO llm_infinitary_account (account, computer) VALUES (?, ?)");
    account.run("made-up-home", INFINITARY_HOME);
    account.run("made-up-remote", "made-up-mini");
    setMeta(core, INFINITARY_FILED_KEY, JSON.stringify({ data: DATA, filedAt: end }));
  });
  return calls;
}
