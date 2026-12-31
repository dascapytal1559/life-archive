// How hard a site may be asked : at most one check a minute and six an hour per site, one automatic
// check per card a day, and a 24 hour rest after a block or two system errors. Pure: the state and the clock come in, a
// decision goes out, and nothing here sleeps, reads a file or contacts anything.

export const SPACING_MS = 60_000;
export const PER_HOUR = 6;
const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
/** How long a block, or the second system error in a row, rests a site. */
export const PAUSE_MS = DAY_MS;
export const ERRORS_TO_PAUSE = 2;
/** A person who pressed Check now this recently is asked to solve a puzzle, on their phone or in the browser's window. */
export const ASKED_RECENTLY_MS = 15 * 60_000;

export interface SiteState {
  /** When each check on the site began, within the last hour (milliseconds). */
  attempts: number[];
  pausedUntil: number | null;
  /** System errors in a row. */
  errors: number;
}

export interface BudgetState {
  sites: Record<string, SiteState>;
  /** When each card was last checked by the checker (milliseconds), for the one-a-day rule. */
  cards: Record<string, number>;
  /** Cards of merchants the checker cannot check, which firstmate was told of. */
  noted: string[];
}

export const EMPTY_BUDGET: BudgetState = { sites: {}, cards: {}, noted: [] };

/** A card the vault says is due. */
export interface Due {
  readonly id: string;
  readonly merchant: string;
  readonly merchantId: string | null;
  /** Check now was pressed for it. */
  readonly asked: boolean;
  readonly askedAt: string | null;
}

export type Verdict = { readonly can: true } | { readonly can: false; readonly why: string };

const site = (state: BudgetState, name: string): SiteState => state.sites[name] ?? { attempts: [], pausedUntil: null, errors: 0 };

/** Whether `name` may be asked at `now`, and when not, why. */
export function siteVerdict(state: BudgetState, name: string, now: number): Verdict {
  const one = site(state, name);
  if (one.pausedUntil !== null && now < one.pausedUntil) return { can: false, why: `${name} is resting until ${new Date(one.pausedUntil).toISOString()}` };
  const recent = one.attempts.filter((at) => now - at < HOUR_MS);
  if (recent.some((at) => now - at < SPACING_MS)) return { can: false, why: `${name} was asked less than a minute ago` };
  if (recent.length >= PER_HOUR) return { can: false, why: `${name} has been asked ${PER_HOUR} times this hour` };
  return { can: true };
}

/** Whether a card may be checked at `now`: Check now is exempt from the daily rule, never from the site's. */
export function cardVerdict(state: BudgetState, card: Due, siteName: string, now: number): Verdict {
  const site_ = siteVerdict(state, siteName, now);
  if (!site_.can) return site_;
  const last = state.cards[card.id];
  if (!card.asked && last !== undefined && now - last < DAY_MS) return { can: false, why: `card ${card.id} was checked in the last day` };
  return { can: true };
}

/** A check begins: counted against the site and the card before the site is touched, so one that crashes still counts. */
export function began<S extends BudgetState>(state: S, siteName: string, cardId: string, now: number): S {
  const one = site(state, siteName);
  return {
    ...state,
    sites: { ...state.sites, [siteName]: { ...one, attempts: [...one.attempts.filter((at) => now - at < HOUR_MS), now] } },
    cards: { ...state.cards, [cardId]: now },
  };
}

/** A check ended as `outcome`: a block rests the site, as do system errors in a row; any other answer ends the run of errors. */
export function ended<S extends BudgetState>(state: S, siteName: string, outcome: string, now: number): S {
  const one = site(state, siteName);
  const errors = outcome === "error" ? one.errors + 1 : 0;
  const rest = outcome === "blocked" || errors >= ERRORS_TO_PAUSE;
  return { ...state, sites: { ...state.sites, [siteName]: { ...one, errors: rest ? 0 : errors, pausedUntil: rest ? now + PAUSE_MS : one.pausedUntil } } };
}

/** Whether a person pressed Check now within ASKED_RECENTLY_MS: the only one who may be called to solve a puzzle. */
export const askedRecently = (card: Pick<Due, "asked" | "askedAt">, now: number): boolean =>
  card.asked && card.askedAt !== null && now - Date.parse(card.askedAt) < ASKED_RECENTLY_MS;
