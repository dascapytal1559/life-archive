// The AI usage module's live route in the static demo (demo.ts) answers the AI usage page as the server does: the same
// code runs on both sides, so what is held here is the page's SQLite (sql.js, through sdk/demo.ts's DemoDatabase)
// giving usageAnswer what node:sqlite gives it, over the module's made-up warehouse and T3 records, for each range, and
// refusing a range the server refuses.

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import initSqlJs, { type SqlJsStatic } from "sql.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { DemoDatabase, type DemoContext } from "life-archive/sdk/demo.ts";
import demo from "./demo.ts";
import { writeCrowdT3Usage } from "./fixtures/crowdT3Usage.ts";
import { writeCrowdWarehouse } from "./fixtures/crowdWarehouse.ts";
import { openAiUsage } from "./server/db.ts";
import { usageAnswer } from "./server/usage.ts";
import type { UsageAnswer } from "./wire.ts";

let root: string;
let SQL: SqlJsStatic;

const database = () => join(root, "ai-usage.sqlite");

/** The page's side: the module's database in sql.js, as the demo opens it. */
function pageContext(): DemoContext {
  const sync = new DemoDatabase(new SQL.Database(readFileSync(database()))).sync;
  return { database: async () => ({ sync }) as DemoDatabase, recorded: async () => null };
}

/** What the demo's live routes answer for `path`: its JSON, or the tag of the error it throws. */
async function answer(path: string): Promise<unknown> {
  const url = new URL(path, "http://demo.invalid");
  const route = (demo.routes ?? []).find((r) => r.matches(url));
  if (!route) throw new Error(`no live route for ${path}`);
  try {
    return await route.answer(url, pageContext());
  } catch (error) {
    return { thrown: (error as { _tag?: string })._tag ?? String(error) };
  }
}

const NOW = Date.parse("2026-12-05T01:00:00Z");

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  root = mkdtempSync(join(tmpdir(), "life-archive-ai-usage-demo-test-"));
  // The made-up records end now, as the demo's do, since the route reads its range back from today.
  const db = openAiUsage(database());
  writeCrowdWarehouse(db, NOW);
  writeCrowdT3Usage(db, NOW);
  db.close();
  SQL = await initSqlJs();
});

afterAll(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

describe("the AI usage module's demo", () => {
  it("answers the AI usage page as the server's usage does", async () => {
    const server = new DatabaseSync(database(), { readOnly: true });
    try {
      for (const days of [7, 30, 366]) {
        const theirs = usageAnswer(server, { days });
        expect(theirs.days.some((day) => day.providers.length > 0), `${days} days`).toBe(true);
        expect((await answer(`/life-archive/api/usage?days=${days}`)) as UsageAnswer).toEqual(theirs);
      }
    } finally {
      server.close();
    }
    expect(await answer("/life-archive/api/usage?days=0")).toEqual({ thrown: "InvalidInputError" });
  }, 120_000);
});
