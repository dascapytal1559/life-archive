// What a site's page says after the button was pressed, read for a balance, an expiry or a refusal; and the same words
// with every card number taken out, for whoever reads them. Nothing here touches a page or a secret's source: text in,
// words out.

export type Answer =
  | { readonly kind: "balance"; readonly cents: number; readonly expires: string | null }
  | { readonly kind: "refused" }
  | { readonly kind: "blocked" }
  | { readonly kind: "unread" };

/** The lines `after` has that `before` did not: the form's own words, which say nothing of the answer, are left out. */
export function freshLines(before: string, after: string): string {
  const known = new Set(before.split("\n").map((line) => line.trim()));
  return after.split("\n").map((line) => line.trim()).filter((line) => line !== "" && !known.has(line)).join("\n");
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A day in `20/01/2029`, `20 Jan 2029`, `20 January 2029` or `2029-01-20` as YYYY-MM-DD, or null. Day first, as Australian pages write. */
export function dayIn(text: string): string | null {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text);
  const slash = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/.exec(text);
  const worded = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*,?\s+(\d{4})\b/.exec(text);
  let parts: [number, number, number] | null = null;
  if (iso) parts = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (slash) parts = [Number(slash[3]), Number(slash[2]), Number(slash[1])];
  else if (worded && MONTHS.includes(worded[2]!.toLowerCase())) parts = [Number(worded[3]), MONTHS.indexOf(worded[2]!.toLowerCase()) + 1, Number(worded[1])];
  if (!parts) return null;
  const [year, month, day] = parts;
  const real = new Date(Date.UTC(year, month - 1, day));
  if (real.getUTCFullYear() !== year || real.getUTCMonth() !== month - 1 || real.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Whole cents from "$1,250.5" or "25": read from the digits, never through floating point. */
export function centsOf(money: string): number | null {
  const match = /^\$?\s*(\d{1,6}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?$/.exec(money.trim());
  return match ? Number(match[1]!.replaceAll(",", "")) * 100 + Number((match[2] ?? "").padEnd(2, "0")) : null;
}

const BLOCKED = /access denied|you don't have permission|request blocked|unusual (?:traffic|activity)|temporarily blocked|too many (?:requests|attempts)/i;
const REFUSED = /(?:invalid|incorrect|wrong)\s+(?:card|pin|number|details)|(?:card|pin|number|details)[^\n.]{0,40}(?:invalid|incorrect|not (?:valid|recogni[sz]ed|found|correct)|does(?:n't| not) match)|could not (?:find|verify|locate)|unable to (?:find|verify|locate)/i;
const BALANCE = /balance[^$\d]{0,40}\$\s*(\d[\d,]*(?:\.\d{1,2})?)/i;
const EXPIRY = /expir(?:y|es|ation)[^\d\n]{0,30}([^\n]{0,40})/i;

/** What the lines the press made new say. "unread" while they hold none of it: the caller waits, or gives the page up. */
export function readAnswer(fresh: string): Answer {
  const text = fresh.replace(/\s+/g, " ");
  if (BLOCKED.test(text)) return { kind: "blocked" };
  const balance = BALANCE.exec(text);
  const cents = balance ? centsOf(balance[1]!) : null;
  if (cents !== null) {
    const expiry = EXPIRY.exec(fresh);
    return { kind: "balance", cents, expires: expiry ? dayIn(expiry[1]!) : null };
  }
  if (REFUSED.test(text)) return { kind: "refused" };
  return { kind: "unread" };
}

/** `text` with every run of four or more digits taken out, and the card's own digits wherever they stand. */
export function withoutDigits(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const secret of secrets) if (secret.length > 0) out = out.split(secret).join("…");
  return out.replace(/\d[\d\s-]{2,}\d/g, (run) => (run.replace(/\D/g, "").length >= 4 ? "…" : run));
}
