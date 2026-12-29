// One pass of the checker (pass.ts) against a stand-in vault and browser: what it asks the vault, what it reveals only
// when it is going to type, what it tells the vault and the notifier, and what stays on disk. Numbers are made up.

import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Layer } from "effect";
import { Notifier } from "life-archive/sdk/server.ts";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as check from "./check.ts";
import type { Outcome } from "./check.ts";
import { HOLD_WAIT_SECONDS, pass, type PassOptions } from "./pass.ts";
import { stateFile } from "./state.ts";
import type { DueCard, OtherCard, OutcomeBody } from "./vault.ts";

const NUMBER = "6280000012345910432";
const PIN = "5501";
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "balance-pass-"));
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const COLES_CARD: DueCard = { id: "c1", merchant: "Coles", merchant_id: "coles", asked: false, check_asked_at: null, checked_at: null, last4: "4321" };
const NOW = Date.parse("2026-12-18T09:00:00Z");

function world(over: { cards?: DueCard[]; others?: OtherCard[]; reportFailures?: number; outcome?: Outcome; secrets?: { card_number: string | null; pin: string | null }; takeFails?: boolean } = {}) {
  const seen = { reveals: 0, reports: [] as OutcomeBody[], notes: [] as string[], drives: 0, logs: [] as string[], taken: 0 };
  let failures = over.reportFailures ?? 0;
  const notifier = Layer.succeed(Notifier, { note: (id: string, text: string) => Effect.sync(() => void seen.notes.push(`${id}: ${text}`)) } as never);
  const options = (more: Partial<PassOptions> = {}): PassOptions => ({
    dataDir: dir,
    vault: {
      merchants: async () => [],
      checks: async () => ({ checks: over.cards ?? [COLES_CARD], others: over.others ?? [] }),
      reveal: async () => {
        seen.reveals++;
        return over.secrets ?? { card_number: NUMBER, pin: PIN };
      },
      report: async (_id, body) => {
        if (failures > 0) {
          failures--;
          throw new Error("the vault is not reachable");
        }
        seen.reports.push(body);
      },
    },
    now: () => NOW,
    log: (line) => void seen.logs.push(line),
    port: 4657,
    take: over.takeFails ? Effect.fail({ message: "the export browser is held" }) : Effect.sync(() => void seen.taken++),
    drive: async () => {
      seen.drives++;
      return {} as never;
    },
    tools: () => ({ checked: over.outcome ?? { outcome: "ok", balanceCents: 4250, words: "Balance read." } }) as never,
    newId: () => "run-1",
    ...more,
  });
  return { seen, notifier, options };
}

// checkCard has its own tests (check.test.ts); here it answers what the world says, so a pass is judged on what surrounds a check.
vi.spyOn(check, "checkCard").mockImplementation(async (_recipe, _typed, tools) => (tools as unknown as { checked: Outcome }).checked);

const run = (w: ReturnType<typeof world>, more?: Partial<PassOptions>) => Effect.runPromise(pass(w.options(more)).pipe(Effect.provide(w.notifier)));

it("checks the due card, tells the vault once with the run's id, and keeps the budget without any number or PIN", async () => {
  const w = world();
  expect(await run(w)).toMatchObject({ checked: { card: "c1", outcome: "ok" } });
  expect(w.seen.reports).toEqual([{ client_id: "run-1", outcome: "ok", balance_cents: 4250, words: "Balance read." }]);
  const kept = await readFile(stateFile(dir), "utf8");
  expect(kept).not.toContain(NUMBER.slice(-8));
  expect(kept).not.toContain(PIN);
  expect(w.seen.logs.join("\n")).not.toContain(PIN);
});

it("does not take the browser or reveal anything when no card is due", async () => {
  const idle = world({ cards: [] });
  expect(await run(idle)).toEqual({ did: "nothing is due" });
  expect(idle.seen).toMatchObject({ reveals: 0, taken: 0, drives: 0 });
});

it("reveals nothing when the export browser cannot be taken, and checks nothing", async () => {
  const w = world({ takeFails: true });
  expect((await run(w)).did).toContain("waits");
  expect(w.seen).toMatchObject({ reveals: 0, drives: 0 });
  expect(HOLD_WAIT_SECONDS).toBe(120);
});

it("refuses a malformed PIN as rejected without driving the browser", async () => {
  const w = world({ secrets: { card_number: NUMBER, pin: "12" } });
  expect(await run(w)).toMatchObject({ checked: { outcome: "rejected" } });
  expect(w.seen.drives).toBe(0);
  expect(JSON.stringify(w.seen.reports)).not.toContain(NUMBER);
});

it("keeps an outcome the vault would not take and sends it at the next run, once", async () => {
  const w = world({ reportFailures: 3 });
  await run(w);
  expect(w.seen.reports).toEqual([]);
  expect(JSON.parse(await readFile(stateFile(dir), "utf8")).pending).toHaveLength(1);
  const later = world({ cards: [] });
  await run(later);
  expect(later.seen.reports.map((body) => body.client_id)).toEqual(["run-1"]);
  expect(JSON.parse(await readFile(stateFile(dir), "utf8")).pending).toEqual([]);
});

it("tells firstmate once about a card of a merchant it cannot check, and once a day about a puzzle", async () => {
  const other: OtherCard = { id: "c9", merchant: "Bunnings", merchant_check: "possible" };
  const byHand: OtherCard = { id: "c8", merchant: "Apple", merchant_check: "by-hand" };
  const w = world({ cards: [], others: [other, byHand] });
  await run(w);
  await run(w);
  expect(w.seen.notes).toHaveLength(1);
  expect(w.seen.notes[0]).toContain("c9");
  const puzzle = world({ outcome: { outcome: "needs-you", words: "A puzzle." } });
  await run(puzzle);
  expect(puzzle.seen.notes).toHaveLength(1);
  expect(puzzle.seen.notes[0]).toContain("needs you");
});

it("spaces checks: a second pass a moment after the first checks nothing", async () => {
  const w = world();
  await run(w);
  expect((await run(w)).did).toContain("nothing to check now");
  expect(w.seen.reveals).toBe(1);
});
