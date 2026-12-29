// The AI usage page's words and numbers (UsageView.tsx and its parts), plain so they are tested on their own, written as
// T3 Code's Usage page writes them (its packages/shared/src/usageFormat.ts and apps/web/src/components/usage/), since
// the page follows that page's look, the captain's word of 1 December 2026: "I just want our AI usage page to look
// exactly like T three codes ... layout wise and in broad strokes": tokens with three figures, dollars whole from $100,
// shares with one decimal, the providers by T3's names and in its order, the chart's title (its scale is
// usageBreakdowns.ts's, with the rest of the chart's maths).

import { LOCALE } from "life-archive/sdk/wire.ts";
import type { UsageTokens } from "../wire.ts";

/** A provider as the page draws it: its name, and its colour's token (usage.tokens.css). */
interface Provider {
  name: string;
  colour: string;
}

/**
 * The providers in T3's order (its PROVIDER_ORDER), by T3's names, each its own colour, but Antigravity by the name of
 * the models it runs, Gemini (the captain's word, 15 December 2026: "id want Antigravity showing up as Gemini if we
 * can"); then the ones only the archive names: Grok Bot, and the makers of the Pi CLI's models that no tool of T3's
 * runs. T3's ids for them, and the warehouse's.
 */
const PROVIDERS: ReadonlyArray<[string, Provider]> = [
  ["codex", { name: "Codex", colour: "var(--au-codex)" }],
  ["claude", { name: "Claude Code", colour: "var(--au-claude)" }],
  ["grok", { name: "Grok Build", colour: "var(--au-grok)" }],
  ["cursor", { name: "Cursor", colour: "var(--au-cursor)" }],
  ["opencode", { name: "OpenCode", colour: "var(--au-opencode)" }],
  ["antigravity", { name: "Gemini", colour: "var(--au-antigravity)" }],
  ["grok-bot", { name: "Grok Bot", colour: "var(--au-grok-bot)" }],
  ["deepseek", { name: "DeepSeek", colour: "var(--au-deepseek)" }],
  ["local", { name: "Local", colour: "var(--au-local)" }],
  ["other", { name: "Other", colour: "var(--c-series-other)" }],
];

const BY_ID: ReadonlyMap<string, Provider> = new Map(PROVIDERS);

/** A provider's name: T3's, else its id. */
export const providerName = (provider: string): string => BY_ID.get(provider)?.name ?? provider;

/** A provider's colour: its own, else the one every other part takes. */
export const providerColour = (provider: string): string => BY_ID.get(provider)?.colour ?? "var(--c-series-other)";

/** Where a provider stands in T3's order; one it does not know comes after every one it does, by id. */
export function providerRank(provider: string): number {
  const at = PROVIDERS.findIndex(([id]) => id === provider);
  return at >= 0 ? at : PROVIDERS.length;
}

/** The names T3's Limits view gives the providers its limits log names (its driver kinds), and their colours. */
const LIMIT_PROVIDERS: Readonly<Record<string, { name: string; usage: string }>> = {
  codex: { name: "Codex", usage: "codex" },
  claudeAgent: { name: "Claude", usage: "claude" },
  grok: { name: "Grok", usage: "grok" },
  antigravity: { name: "Gemini", usage: "antigravity" },
};

/** A limit's provider by the name T3's Limits view gives it. */
export const limitProviderName = (provider: string): string => LIMIT_PROVIDERS[provider]?.name ?? providerName(provider);

/** A limit's provider's colour: its usage provider's. */
export const limitProviderColour = (provider: string): string => providerColour(LIMIT_PROVIDERS[provider]?.usage ?? provider);

/** Where a limit's provider stands in T3's order. */
export const limitProviderRank = (provider: string): number => providerRank(LIMIT_PROVIDERS[provider]?.usage ?? provider);

/** The four kinds of tokens, as the Tokens by type card lists them (T3's order: what goes in, then what comes out). */
export const TOKEN_KINDS: ReadonlyArray<{ key: keyof UsageTokens; label: string; colour: string }> = [
  { key: "cacheRead", label: "Cache read", colour: "var(--au-type-cache-read)" },
  { key: "cacheWrite", label: "Cache write", colour: "var(--au-type-cache-write)" },
  { key: "input", label: "Uncached", colour: "var(--au-type-uncached)" },
  { key: "output", label: "Output", colour: "var(--au-type-output)" },
];

/** Every token of the four kinds. */
export const tokensOf = (t: UsageTokens): number => t.input + t.cacheRead + t.cacheWrite + t.output;

const TOKEN_UNITS = ["K", "M", "B", "T"] as const;

/** A number with three figures at most, trailing zeros of a whole one dropped: 5.92, 15.5, 216, 1.50, 1. */
function threeFigures(value: number): string {
  const abs = Math.abs(value);
  const digits = abs >= 100 ? 0 : abs >= 10 ? 1 : 2;
  return value.toFixed(digits).replace(/\.0+$/, "");
}

/** A count of tokens as T3 writes it: "950", "12.3K", "5.92B", "216M"; one that rounds to a thousand of its unit in the next ("1M", not "1000K"). */
export function tokensText(n: number): string {
  if (Math.abs(Math.round(n)) < 1000) return String(Math.round(n));
  let scaled = n / 1000;
  let unit = 0;
  while (Math.abs(Number(threeFigures(scaled))) >= 1000 && unit < TOKEN_UNITS.length - 1) {
    scaled /= 1000;
    unit++;
  }
  return `${threeFigures(scaled)}${TOKEN_UNITS[unit]}`;
}

/** Dollars: whole from $100 up, counted after the cents round (as T3's page writes the figures that stand on it), else with cents; "–" for none. */
export function dollarsText(usd: number | null): string {
  if (usd === null) return "–";
  const whole = Math.abs(Math.round(usd * 100)) >= 100 * 100;
  return usd.toLocaleString(LOCALE, { style: "currency", currency: "USD", currencyDisplay: "narrowSymbol", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
}

/**
 * A share as T3 writes it, with one decimal ("71.3%", "0.5%"), or `digits`; never "0%" for a share above none or
 * "100%" for one short of the whole ("<0.1%", ">99.9%"); "0%" of nothing.
 */
export function shareText(part: number, whole: number, digits = 1): string {
  if (whole <= 0) return "0%";
  const pct = (100 * part) / whole;
  const smallest = 10 ** -digits;
  if (pct > 0 && pct < smallest) return `<${smallest.toFixed(digits)}%`;
  if (pct < 100 && pct > 100 - smallest) return `>${(100 - smallest).toFixed(digits)}%`;
  return `${pct.toFixed(digits)}%`;
}

/** The chart's title, T3's: "Daily processed tokens over 30 days", "Daily cost over 6 months". */
export function chartTitle(measure: "tokens" | "cost", days: number): string {
  const period = RANGE_NAMES[days] ?? `${days} ${days === 1 ? "day" : "days"}`;
  return measure === "tokens" ? `Daily processed tokens over ${period}` : `Daily cost over ${period}`;
}

/** The periods by name, as T3's page names them. */
export const RANGE_NAMES: Readonly<Record<number, string>> = { 7: "7 days", 30: "30 days", 90: "90 days", 180: "6 months", 365: "12 months" };

/** The periods as a phone's narrower controls name them; each says its whole name to a screen reader. */
export const RANGE_SHORT: Readonly<Record<number, string>> = { 7: "7D", 30: "30D", 90: "90D", 180: "6M", 365: "12M" };

const DAY_FORMAT = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" });

/** A day (YYYY-MM-DD) as the chart's dates write it: "16 Nov". One formatter for every day: the chart writes a year of them a draw. */
export function dayText(day: string): string {
  return DAY_FORMAT.format(new Date(`${day}T12:00:00`));
}

/** A week, ms. */
export const WEEK_MS = 7 * 86_400_000;

/** A week's dates, from its start to the day before its end: "10 – 16 Nov". */
export function weekText(start: number, end: number): string {
  const day = (ms: number, month: boolean) => new Date(ms).toLocaleDateString(LOCALE, month ? { day: "numeric", month: "short" } : { day: "numeric" });
  const last = end - 1;
  const sameMonth = new Date(start).getMonth() === new Date(last).getMonth();
  return `${day(start, !sameMonth)} – ${day(last, true)}`;
}

/** How long until a time, as T3's limits write it: "5d 16h", "3h 43m", "12m"; "now" when it has come. */
export function untilText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes <= 0) return "now";
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

/** How long ago a time was, as T3's "Updated" line says it: "just now", "2m ago", "3h ago", "2d ago". */
export function agoText(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
