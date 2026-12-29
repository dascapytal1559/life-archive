// The vault as the checker reaches it from the Mac: the same HTTPS address the console frames (GIFT_CARDS_URL), as a
// member of the tailnet. It sends no Origin, which the vault accepts for exactly three writes and only as JSON: the
// reveal for a check, an outcome, and a merchant's logo. What it reads never goes into a log here.

export interface DueCard {
  readonly id: string;
  readonly merchant: string;
  readonly merchant_id: string | null;
  readonly asked: boolean;
  readonly check_asked_at: string | null;
  readonly checked_at: string | null;
  readonly last4: string | null;
}

export interface OtherCard {
  readonly id: string;
  readonly merchant: string;
  readonly merchant_check: "possible" | "by-hand" | "unknown";
}

export interface Checks {
  readonly checks: readonly DueCard[];
  readonly others: readonly OtherCard[];
}

export interface OutcomeBody {
  readonly client_id: string;
  readonly outcome: string;
  readonly balance_cents?: number;
  readonly expires_at?: string;
  readonly words: string;
}

/** The vault's refusal, in its own words (which never hold a secret). */
export class VaultRefused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** A merchant the vault wants a logo for (logos.ts): its key, a name a card gives it, and the registry's word on it. */
export interface WantedLogo {
  readonly key: string;
  readonly name: string;
  readonly registered: boolean;
  /** The merchant's own website's host, from the registry; null when it has none or does not know the merchant. */
  readonly site: string | null;
}

/** A row of the registry of merchants (vault/merchants.json), as far as the checker reads it. */
export interface Merchant {
  readonly id: string;
  readonly names: readonly string[];
  readonly check: "auto" | "possible" | "by-hand";
  readonly page: string | null;
}

export interface Vault {
  readonly merchants: () => Promise<readonly Merchant[]>;
  readonly checks: (only?: string) => Promise<Checks>;
  /** The card's number and PIN, logged by the vault as given to a balance check. */
  readonly reveal: (cardId: string) => Promise<{ readonly card_number: string | null; readonly pin: string | null }>;
  readonly report: (cardId: string, body: OutcomeBody) => Promise<void>;
  readonly wantedLogos: () => Promise<readonly WantedLogo[]>;
  /** A merchant's logo, a PNG in base64, or with none that none was found. */
  readonly keepLogo: (key: string, body: { readonly png?: string; readonly source?: string }) => Promise<void>;
}

const TIMEOUT_MS = 30_000;

/** The vault at `address` (GIFT_CARDS_URL's value). `fetcher` is fetch, unless a test's. */
export function vaultAt(address: string, fetcher: typeof fetch = fetch): Vault {
  const base = new URL(address.endsWith("/") ? address : `${address}/`);
  async function call<T>(path: string, init?: { method: "POST"; body: unknown }): Promise<T> {
    const answer = await fetcher(new URL(path, base), {
      method: init?.method ?? "GET",
      headers: init ? { "Content-Type": "application/json" } : {},
      body: init ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const body = (await answer.json().catch(() => null)) as { error?: string } | null;
    if (!answer.ok) throw new VaultRefused(answer.status, `the vault answered ${answer.status}: ${body?.error ?? "no reason"}`);
    return body as T;
  }
  return {
    merchants: () => call<{ merchants: Merchant[] }>("api/merchants").then((body) => body.merchants),
    checks: (only) => call<Checks>(`api/checks${only ? `?card=${encodeURIComponent(only)}` : ""}`),
    reveal: (cardId) => call(`api/cards/${cardId}/reveal`, { method: "POST", body: { purpose: "check" } }),
    report: async (cardId, body) => {
      await call(`api/cards/${cardId}/checked`, { method: "POST", body });
    },
    wantedLogos: () => call<{ wanted: WantedLogo[] }>("api/logos/wanted").then((body) => body.wanted),
    keepLogo: async (key, body) => {
      await call(`api/logos/${encodeURIComponent(key)}`, { method: "POST", body });
    },
  };
}
