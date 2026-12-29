// What the balance checker keeps between its runs, on the Mac: the budget (budget.ts), the cards of merchants it told
// firstmate it cannot check, and an outcome the vault did not take yet. One JSON file in the archive's folder, written
// whole each time, `modules/gift-cards/balance-check/state.json`. It holds no number and no PIN.

import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { atomicWrite, isMissingFile } from "life-archive/sdk/server.ts";
import { GIFT_CARDS } from "../../wire.ts";
import { type BudgetState, EMPTY_BUDGET } from "./budget.ts";
import type { OutcomeBody } from "./vault.ts";

/** The checker's launchd agent's label; its launcher is named after it (the SDK's launcherPath). */
export const LAUNCHD_LABEL = "local.life-archive-gift-card-balance";

export const STATE_FOLDER = join("modules", GIFT_CARDS, "balance-check");

export interface CheckerState extends BudgetState {
  /** Outcomes the vault could not be told, sent again at the next run with the same client_id, which the vault counts once. */
  pending: Array<{ readonly cardId: string; readonly body: OutcomeBody }>;
}

export const EMPTY_STATE: CheckerState = { ...EMPTY_BUDGET, pending: [] };

export const stateFile = (dataDir: string) => join(dataDir, STATE_FOLDER, "state.json");

export async function readState(dataDir: string): Promise<CheckerState> {
  try {
    return { ...EMPTY_STATE, ...(JSON.parse(await readFile(stateFile(dataDir), "utf8")) as Partial<CheckerState>) };
  } catch (error) {
    if (isMissingFile(error)) return { ...EMPTY_STATE };
    throw new Error(`the balance checker's state (${stateFile(dataDir)}) cannot be read: ${(error as Error).message}`);
  }
}

export async function writeState(dataDir: string, state: CheckerState): Promise<void> {
  await mkdir(dirname(stateFile(dataDir)), { recursive: true, mode: 0o700 });
  await atomicWrite(stateFile(dataDir), `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}
