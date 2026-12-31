// One pass of the balance checker (README.md): the cards the vault says are due, one of them chosen within the budget
// (budget.ts), the export browser taken (waiting at most two minutes for its hold), the number and PIN revealed into
// memory and typed (check.ts), the outcome told to the vault, and the state kept. At most one card a pass, so the
// minute between two checks on a site is the pass's own spacing. A secret lives in two local variables for the length of
// one check and is in no log, no note, no state file and no outcome.

import { join } from "node:path";
import { Cause, type Scope } from "effect";
import { dayKey, Effect, Notifier, type PageDriver, takeLock } from "life-archive/sdk/server.ts";
import { askedRecently, began, cardVerdict, ended } from "./budget.ts";
import { type CheckTools, checkCard, type Outcome } from "./check.ts";
import { type Recipe, recipeFor, shapeSecrets } from "./recipes.ts";
import { type CheckerState, readState, STATE_FOLDER, writeState } from "./state.ts";
import type { DueCard, OutcomeBody, Vault } from "./vault.ts";

/** How long a pass waits for the export browser's hold, which an export round or an agent's session may have. */
export const HOLD_WAIT_SECONDS = 120;

export interface PassOptions {
  readonly dataDir: string;
  /** The vault as the checks read it; its logos are the round's own (logos.ts). */
  readonly vault: Omit<Vault, "wantedLogos" | "keepLogo">;
  readonly now: () => number;
  readonly log: (line: string) => void;
  /** A check run by hand on this card: due or not, exempt from the daily rule. */
  readonly card?: string;
  /** The browser's DevTools port, and the browser taken for the pass's scope (takeExportBrowser, with its hold wait). */
  readonly port: number;
  readonly take: Effect.Effect<unknown, { readonly message: string }, Scope.Scope>;
  readonly drive: (port: number) => Promise<PageDriver>;
  readonly tools: (recipe: Recipe, page: PageDriver, personIsHere: boolean) => CheckTools;
  readonly newId: () => string;
}

export interface PassResult {
  /** What was done, in a sentence for the log. */
  readonly did: string;
  /** The checked card's id and outcome, when one was. */
  readonly checked?: { readonly card: string; readonly outcome: Outcome["outcome"] };
}

/** What each outcome that needs a person says to firstmate. Fixed words: nothing a page said, no number. */
const TELL: Partial<Record<Outcome["outcome"], string>> = {
  "needs-you": "needs you: the site asked for a puzzle only a person can solve. Press Check now on the card, and solve it from the note on your phone or in the window on the Mac.",
  rejected: "was refused: the number or PIN did not suit the site. It is not tried again until you edit them on the card.",
  "site-changed": "was not checked: the site's page is not the one the checker knows. Its recipe needs a look.",
};

const note = (id: string, text: string) => Effect.flatMap(Notifier, (notifier) => notifier.note(id, text)).pipe(Effect.catch(() => Effect.void));

/** `work`'s answer, or the failure as a value, so a failed step is decided on where it happened. */
const attempt = async <T>(work: () => Promise<T>): Promise<{ readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: Error }> => {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    return { ok: false, error: error as Error };
  }
};

const bodyOf = (id: string, outcome: Outcome): OutcomeBody => ({
  client_id: id,
  outcome: outcome.outcome,
  words: outcome.words,
  ...(outcome.outcome === "ok" ? { balance_cents: outcome.balanceCents, ...(outcome.expires ? { expires_at: outcome.expires } : {}) } : {}),
});

/** Outcomes the vault was not told, sent again with their own client_ids, which the vault counts once. */
async function resend(options: PassOptions, state: CheckerState): Promise<CheckerState> {
  const left: CheckerState["pending"] = [];
  for (const item of state.pending) if (!(await attempt(() => options.vault.report(item.cardId, item.body))).ok) left.push(item);
  return { ...state, pending: left };
}

/** The vault told, three tries with the same client_id; the outcome kept for the next pass when it still cannot be reached. */
async function tell(options: PassOptions, state: CheckerState, cardId: string, body: OutcomeBody): Promise<CheckerState> {
  for (let tries = 0; tries < 3; tries++) if ((await attempt(() => options.vault.report(cardId, body))).ok) return state;
  options.log(`ERROR the vault could not be told the outcome of ${cardId}: it is kept and sent at the next run`);
  return { ...state, pending: [...state.pending, { cardId, body }] };
}

export const pass = (options: PassOptions): Effect.Effect<PassResult, never, Notifier> =>
  Effect.scoped(
    Effect.gen(function* () {
      const lock = yield* takeLock(join(options.dataDir, STATE_FOLDER));
      if (lock === null) return { did: "another run holds the lock" };
      let state = yield* Effect.promise(async () => resend(options, await readState(options.dataDir)));
      const keep = () => Effect.promise(() => writeState(options.dataDir, state));
      const found = yield* Effect.promise(() => attempt(() => options.vault.checks(options.card)));
      if (!found.ok) {
        yield* keep();
        return { did: `the vault could not be read: ${found.error.message}` };
      }
      const { checks, others } = found.value;
      const now = options.now();
      for (const other of others) {
        // A by-hand merchant is by hand for good: only a merchant a recipe could be built for, or one the registry lacks, is told.
        if (other.merchant_check === "by-hand" || state.noted.includes(other.id)) continue;
        const kind = other.merchant_check === "unknown" ? "is not in the registry of merchants" : "may be checkable once a recipe for it is built";
        yield* note(`gift-card-balance-merchant-${other.id}`, `Gift card ${other.id} (${other.merchant}) ${kind}. Its balance is by hand until then.`);
        state = { ...state, noted: [...state.noted, other.id] };
      }

      // A person asked first; then the order the vault gave.
      const why: string[] = [];
      let chosen: { card: DueCard; recipe: Recipe } | null = null;
      for (const card of [...checks].sort((a, b) => Number(b.asked) - Number(a.asked))) {
        const recipe = recipeFor(card.merchant_id);
        if (!recipe) {
          why.push(`no recipe for ${card.merchant}`);
          continue;
        }
        const due = { id: card.id, merchant: card.merchant, merchantId: card.merchant_id, asked: card.asked || options.card !== undefined, askedAt: card.check_asked_at };
        const verdict = cardVerdict(state, due, recipe.site, now);
        if (verdict.can) {
          chosen = { card, recipe };
          break;
        }
        why.push(verdict.why);
      }
      if (!chosen) {
        yield* keep();
        return { did: why.length > 0 ? `nothing to check now: ${[...new Set(why)].join("; ")}` : "nothing is due" };
      }
      const { card, recipe } = chosen;

      const taken = yield* options.take.pipe(Effect.result);
      if (taken._tag === "Failure") {
        yield* keep();
        return { did: `${card.id} waits: ${taken.failure.message}` };
      }
      const revealed = yield* Effect.promise(() => attempt(() => options.vault.reveal(card.id)));
      if (!revealed.ok) {
        yield* keep();
        return { did: `${card.id} waits: ${revealed.error.message}` };
      }
      const shaped = shapeSecrets(recipe, revealed.value);
      const clientId = options.newId();
      let outcome: Outcome;
      if ("problem" in shaped) {
        outcome = { outcome: "rejected", words: shaped.problem };
      } else {
        // Counted before the site is touched, so a check that crashes still counts against its budget.
        state = began(state, recipe.site, card.id, now);
        yield* keep();
        const personIsHere = askedRecently({ asked: card.asked, askedAt: card.check_asked_at }, now);
        outcome = yield* Effect.promise(async () => {
          const page = await attempt(() => options.drive(options.port));
          if (!page.ok) return { outcome: "error", words: "The export browser could not be driven." } as Outcome;
          return checkCard(recipe, shaped, options.tools(recipe, page.value, personIsHere));
        });
        state = ended(state, recipe.site, outcome.outcome, now);
      }
      options.log(`${card.id} ${card.merchant}: ${outcome.outcome} (${outcome.words})`);
      state = yield* Effect.promise(() => tell(options, state, card.id, bodyOf(clientId, outcome)));
      yield* keep();
      const told = TELL[outcome.outcome];
      if (told) yield* note(`gift-card-balance-${card.id}-${outcome.outcome}-${dayKey(now)}`, `Gift card ${card.id} (${card.merchant}) ${told}`);
      return { did: `${card.id} checked: ${outcome.outcome}`, checked: { card: card.id, outcome: outcome.outcome } };
    }),
  ).pipe(
    Effect.catchCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Effect.succeed({ did: `ERROR ${(Cause.squash(cause) as Error).message.slice(0, 200)}` }))),
  );
