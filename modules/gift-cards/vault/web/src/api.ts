import type { NumberRule } from "./barcodeChoice.ts";

export type Status = "active" | "used" | "archived";

export type Card = {
  id: string;
  merchant: string;
  kind: string;
  currency: string;
  initial_cents: number | null;
  balance_cents: number | null;
  expires_at: string | null;
  expired: boolean;
  status: Status;
  redeem_where: "in-store" | "online" | "both";
  card_last4: string | null;
  barcode_format: "code128" | "ean13" | "qr" | "pdf417" | "none";
  owner_scope: string;
  source: string | null;
  notes: string | null;
  added_by: string;
  added_at: string;
  version: number;
  has_card_number: boolean;
  has_pin: boolean;
  has_claim_url: boolean;
  /** Written by the balance checker. */
  checked_at?: string | null;
  check_state?: CheckState | null;
  check_asked_at?: string | null;
  check_words?: string | null;
};

export type CheckState = "asked" | "ok" | "rejected" | "needs-you" | "blocked" | "site-changed" | "error";

export type Merchant = {
  id: string;
  names: string[];
  check: "auto" | "possible" | "by-hand";
  reason: string;
  page: string | null;
  /** The merchant's own website's host, where its logo is looked for. */
  site: string | null;
  /** How a card with no file of its own gets a barcode drawn from its number; absent for most merchants. */
  barcode?: NumberRule;
};

/** Each card's merchant name, made plain (format.ts), with its logo's SHA-256; a merchant with none is absent. */
export type Logos = Record<string, string>;

export type Transaction = {
  type: "spend" | "adjustment" | "mark_used" | "reopen" | "check";
  delta_cents: number | null;
  after_cents: number | null;
  note: string | null;
  by: string;
  via: "web" | "agent" | "checker";
  at: string;
};

export type Attachment = { id: number; sha256: string; name: string; type: string; size: number; added_by: string };
export type CardDetail = Card & { transactions: Transaction[]; attachments: Attachment[] };
export type Secrets = { card_number: string | null; pin: string | null; claim_url: string | null };
export type Me = { name: string; members: string[] };
export type Activity = {
  at: string;
  by: string;
  via: "web" | "agent" | "checker";
  card_id: string;
  merchant: string;
  currency: string;
  what: string;
  delta_cents: number | null;
  note: string | null;
};

export const BASE = import.meta.env.BASE_URL;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`${BASE}api/${path}`, { cache: "no-store", ...init });
  } catch {
    throw new Error("The vault cannot be reached. Is Tailscale on?");
  }
  const body = await reply.json().catch(() => null);
  if (!reply.ok) throw new Error(body?.error ?? `The vault answered ${reply.status}.`);
  return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  me: () => call<Me>("whoami"),
  cards: () => call<{ cards: Card[] }>("cards").then((body) => body.cards),
  card: (id: string) => call<{ card: CardDetail }>(`cards/${id}`).then((body) => body.card),
  merchants: () => call<{ merchants: Merchant[] }>("merchants").then((body) => body.merchants),
  // A vault that cannot say (one older than its logos, say) leaves every merchant its initial, not an empty square.
  logos: () => call<{ logos: Logos }>("logos").then((body) => body.logos, (): Logos => ({})),
  logoUrl: (sha256: string) => `${BASE}api/logos/${sha256}`,
  check: (id: string) => call(`cards/${id}/check`, json("POST", {})),
  activity: () => call<{ activity: Activity[] }>("activity").then((body) => body.activity),
  add: (fields: object) => call<{ card: Card }>("cards", json("POST", fields)).then((body) => body.card),
  edit: (id: string, fields: object) => call<{ card: Card }>(`cards/${id}`, json("PATCH", fields)),
  remove: (id: string, expected_version: number) => call(`cards/${id}`, json("DELETE", { expected_version })),
  reveal: (id: string, purpose: "reveal" | "copy") => call<Secrets>(`cards/${id}/reveal`, json("POST", { purpose })),
  transact: (id: string, body: object) => call<{ card: Card }>(`cards/${id}/transactions`, json("POST", body)),
  attach: (id: string, file: File) =>
    call(`cards/${id}/attachments?name=${encodeURIComponent(file.name)}`, { method: "POST", body: file }),
  detach: (id: string, attachment: number) => call(`cards/${id}/attachments/${attachment}`, { method: "DELETE" }),
  fileUrl: (sha256: string) => `${BASE}api/files/${sha256}`,
};
