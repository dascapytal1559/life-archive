import type { Card, Merchant } from "./api.ts";

export function money(cents: number | null, currency: string): string {
  if (cents === null) return "Balance unknown";
  return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(cents / 100);
}

/** Typed money as whole cents, read from its digits so no floating point touches it. Null if it is not money. */
export function parseCents(text: string): number | null {
  const match = /^\$?\s*(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim().replaceAll(",", ""));
  return match ? Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

export function day(text: string): string {
  return new Date(`${text.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

export function moment(text: string): string {
  return new Date(text).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

export function daysLeft(expires: string): number {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Math.round((new Date(`${expires}T12:00:00`).getTime() - today.getTime()) / 86_400_000);
}

export function expiry(card: Card): { label: string; tone: "out" | "mild" | "" } {
  if (card.expires_at === null) return { label: "No expiry", tone: "" };
  const days = daysLeft(card.expires_at);
  if (days < 0) return { label: `Expired ${day(card.expires_at)}`, tone: "out" };
  if (days <= 30) return { label: days === 0 ? "Expires today" : `${days} days left`, tone: "out" };
  if (days <= 90) return { label: `${days} days left`, tone: "mild" };
  return { label: `Expires ${day(card.expires_at)}`, tone: "" };
}

export const live = (card: Card) => card.status === "active" && !card.expired;

export function newId(): string {
  return crypto.randomUUID();
}

/** A merchant's name with case, spaces and punctuation left out, as the vault matches names. */
export const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The registry's row for a typed merchant name, ignoring case, spaces and punctuation. */
export function findMerchant(registry: Merchant[], name: string): Merchant | undefined {
  const wanted = plain(name);
  return wanted === "" ? undefined : registry.find((row) => row.names.some((known) => plain(known) === wanted));
}

/** The host a merchant's page is on, for "Checked on <site>". */
export function site(page: string | null): string {
  return page === null ? "" : new URL(page).hostname.replace(/^www\./, "");
}
