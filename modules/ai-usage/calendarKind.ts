// The AI usage kind (once Agents) on the Events calendar, the half both of the module's halves read (sdk/calendar.ts; docs/console.md's
// "The calendar's kinds are a list"): his AI usage, the tokens the AI processed on a calendar day (and, kept for the hover and the day tool, the prompts he
// sent it, one way, never its replies (the module's day rows, `agent_messages`: `{ tokens, prompts, clicks }`,
// server/calendar.ts's agentDayRows; the week row says "2.54B tokens", or "6 prompts" on a day with no tokens counted,
// while chips, a month's days and the year sum tokens alone), a summary a day and never at
// a time ("show Hangouts and Calls as events in a day in their appropriate time as opposed to messages and agents where
// we're just showing a summary"). Its cards are the LLM table's sessions, never drawn: the calendar does not read them
// (load.ts's loadSpan), the agents' door's calendar_day lists them, and a card's drawer opened from the calendar's address
// (open=llm:<id>) reads its own row. Fourth among the kinds (`order`), where it stood while it was the core's.
// module.ts declares it (`calendar`, what calendar_day says a day by), and viewer.tsx with what draws it
// (viewer/agentsView.tsx, its row over the week, and its look, viewer/agents.css).

import { cardOf, rowsOfKind, secondsCell, summaryNumber, textCell, type CalendarEvent, type CalendarKind, type DayRow, type Row } from "life-archive/sdk/calendar.ts";
import { AI_USAGE_ICON } from "./icons.ts";

/** The kind of the day rows of his AI usage (`summary: { tokens, prompts, clicks }`), as server/calendar.ts pushes them. */
export const AGENT_MESSAGES = "agent_messages";

/** The AI usage of a day, of its rows: every token the AI processed, the prompts he sent it (never its replies), and the buttons he pressed on Infinitary's cards (no messages). */
export function agentUsageOf(rows: readonly DayRow[]): { tokens: number; prompts: number; clicks: number } {
  const days = rowsOfKind(rows, AGENT_MESSAGES);
  const sum = (key: string) => days.reduce((total, row) => total + summaryNumber(row, key), 0);
  return { tokens: sum("tokens"), prompts: sum("prompts"), clicks: sum("clicks") };
}

const UNITS = ["", "K", "M", "B", "T"];

/** "2.54B", "76.1M", "634M", "12.3K", "999": a token count in three figures, as the AI usage page's compact figures are. */
export function compactTokens(n: number): string {
  let unit = 0;
  let value = Math.abs(n);
  while (value >= 1000 && unit < UNITS.length - 1) {
    value /= 1000;
    unit++;
  }
  // The places are picked by where the value rounds to, so 9,999 is "10.0K", not "10.00K".
  const figures = (v: number) => (unit === 0 ? String(Math.round(v)) : v >= 99.95 ? v.toFixed(0) : v >= 9.995 ? v.toFixed(1) : v.toFixed(2));
  // 999.6K is 1.00M, not "1000K".
  if (unit > 0 && unit < UNITS.length - 1 && Number(figures(value)) >= 1000) {
    value /= 1000;
    unit++;
  }
  return `${n < 0 ? "-" : ""}${figures(value)}${UNITS[unit]}`;
}

const prompted = (n: number) => `${n.toLocaleString("en")} ${n === 1 ? "prompt" : "prompts"}`;

/** "2.54B tokens", "1 token", "6 prompts", "": the tokens the AI processed on a day, in words, and the prompts he sent only where no tokens were counted (the captain chose both: tokens alone for the row, and prompts on the days that would otherwise look idle). Clicks alone say nothing here: they are in the day tool. */
export function agentsText(rows: readonly DayRow[]): string {
  const { tokens, prompts } = agentUsageOf(rows);
  if (tokens > 0) return `${compactTokens(tokens)} ${tokens === 1 ? "token" : "tokens"}`;
  return prompts > 0 ? prompted(prompts) : "";
}

/** What a day's AI usage says whole, for its hover: "2,540,000,000 tokens, 194 prompts, 165 card button clicks (not prompts)". */
export function agentsTitle(rows: readonly DayRow[]): string {
  const { tokens, prompts, clicks } = agentUsageOf(rows);
  const parts = [
    ...(tokens > 0 ? [`${tokens.toLocaleString("en")} tokens (input, cache reads, cache writes and output)`] : []),
    ...(prompts > 0 ? [`${prompted(prompts)} you sent`] : []),
    ...(clicks > 0 ? [`${clicks.toLocaleString("en")} card ${clicks === 1 ? "button click" : "button clicks"} (not prompts)`] : []),
  ];
  return parts.join(", ");
}

/** Every agent session (the LLM tab's) as a card (a prompt or reply is a turn of one, not a card): its project, its model, its length. */
export function llmEvents(rows: readonly Row[]): CalendarEvent[] {
  return rows
    .filter((row) => row.cells.kind === "Session")
    .map((row) => {
      const at = Number(row.cells.when);
      return cardOf(AGENTS.kind, row, at, secondsCell(row.cells.length), null, textCell(row.cells.project) ?? "Agent session", [textCell(row.cells.model), textCell(row.cells.how)]);
    });
}

/** The agents: its chip toggles his sessions and his AI usage row; it counts the tokens. */
export const AGENTS: CalendarKind = {
  kind: "llm",
  label: "AI usage",
  one: "session",
  many: "sessions",
  icon: AI_USAGE_ICON,
  // Between the core's Hangouts (3) and Workouts (5), as when it was the core's.
  order: 4,
  // The LLM tab's sessions alone, never its prompts and replies.
  cards: { of: (rows) => llmEvents(rows), choices: () => ({ kind: ["llm_session"] }), shown: "none" },
  // Chips, a month's days and the year sum tokens alone, so a day of prompts with no tokens counted adds nothing to them, though the week row says its prompts.
  total: { label: "AI tokens", one: "token", many: "tokens", of: (rows) => agentUsageOf(rows).tokens, format: compactTokens },
  say: (rows) => ({ aiUsage: { ...agentUsageOf(rows), text: agentsText(rows) } }),
  says: "the owner's AI usage: the tokens the AI processed (input, cache reads, cache writes and output), the prompts he sent it (his messages to agents, never their replies) and the buttons he pressed on Infinitary's cards (not prompts)",
  listedAs: "agent session",
  adds: "conversations with agents",
};
