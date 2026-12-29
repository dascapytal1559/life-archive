// The journal's made-up weeks for the crowd (npm run testing-data -- --crowd, and so the static demo): six weeks of
// days written by hand in Obsidian before the made-up voice journal's day (voiceJournal.ts), about four days in seven,
// some short, some long, with the headings, lists, tasks, quotes and links a journal has. Every word is made up here,
// from the small pools below, and the people in it are the crowd's first names (server/fixtures/madeUpNames.ts). A
// pattern, not chance, so every crowd made the same day has the same days.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { addDays, LOCALE } from "life-archive/sdk/server.ts";

/** How many days back the made-up weeks reach, before the voice journal's day. */
export const CROWD_JOURNAL_DAYS = 42;

const OPENERS = [
  "Slept badly, woke at five and gave up on it by six.",
  "A slow start. Coffee on the balcony while the street woke up.",
  "Rain all morning, so the run moved to the evening.",
  "Good sleep for once, and the morning went easily.",
  "Woke before the alarm and felt ready for the day.",
  "A grey day that never quite decided to rain.",
  "Busy from the first minute; no time to think until lunch.",
  "Quiet day at home, mostly reading and tidying.",
];

const MIDDLES = [
  "Lunch with {a} at the noodle place near the station; we talked about the move for an hour.",
  "Long call with {a} about the trip in the autumn. The dates still do not line up.",
  "Walked to the market with {a} and {b}, bought too many tomatoes again.",
  "The run along the river was easy for the first half and hard for the second.",
  "Spent the afternoon fixing the bike's brakes. Took three tries and one video.",
  "{a} came over for dinner. Made the lentil soup, which went better than last time.",
  "Climbing with {a} in the evening; finally finished the orange route.",
  "Finished the book about the lighthouse keeper. The ending was quieter than I expected.",
  "Wrote for two hours in the morning, which is the most in weeks.",
  "Met {a} and {b} at the park for a picnic until the wind came up.",
  "Helped {a} carry boxes up four flights of stairs. My legs know about it.",
  "Cooked a big batch of curry for the week and froze half.",
];

const CLOSERS = [
  "Early night.",
  "Tomorrow: the dentist, then the long run.",
  "Grateful for an easy day.",
  "Too much screen time tonight. Phone goes in the other room tomorrow.",
  "Felt tired but good.",
  "Still thinking about what {a} said about taking a break.",
];

const LISTS = [
  ["Book the bike in for a service", "Reply to {a} about the weekend", "Buy coffee beans"],
  ["Stretch after every run", "Call home on Sunday", "Water the plants"],
  ["Return the library book", "Plan the trip with {a}", "Sort the photos from the holiday"],
];

const QUOTES = ["The easy runs make the hard ones possible.", "Small steps, every day.", "Rest is part of the training."];

/** The crowd's first names the journal mentions. */
const FRIENDS = ["Ada", "Bruno", "Cleo", "Dev", "Esme", "Felix", "Gia", "Hugo", "Iris", "Jonah", "Kira", "Leo"];

const pick = <T>(pool: readonly T[], n: number): T => pool[n % pool.length]!;

/** A made-up day `back` days before the voice journal's, as written in Obsidian, or null for a day with nothing written. */
export function crowdDay(day: string, back: number): string | null {
  // Four days in seven, never two blank days in a row.
  if ([2, 4, 6].includes(back % 7)) return null;
  const a = pick(FRIENDS, back * 7);
  const b = pick(FRIENDS, back * 7 + 3);
  const fill = (line: string) => line.replaceAll("{a}", a).replaceAll("{b}", b);
  const weekday = new Date(`${day}T12:00:00Z`).toLocaleDateString(LOCALE, { weekday: "long", timeZone: "UTC" });
  const lines = [`# ${weekday} ${day}`, "", pick(OPENERS, back), ""];
  if (back % 3 === 0) lines.push("## The day", "");
  lines.push(fill(pick(MIDDLES, back * 5)), "");
  if (back % 2 === 0) lines.push(fill(pick(MIDDLES, back * 5 + 7)), "");
  if (back % 4 === 1) lines.push("## To do", "", ...pick(LISTS, back).map((item, i) => `- [${(back + i) % 3 === 0 ? "x" : " "}] ${fill(item)}`), "");
  if (back % 9 === 4) lines.push(`> ${pick(QUOTES, back)}`, "");
  if (back % 5 === 2) lines.push(`Same as [[${addDays(day, -1)}]], more or less.`, "");
  lines.push(fill(pick(CLOSERS, back)), "");
  return lines.join("\n");
}

/** Writes the made-up weeks into the vault's Journals/ at `journals`, the days before `voiceDay`, but `skip` (days already written). */
export async function writeCrowdJournal(journals: string, voiceDay: string, skip: readonly string[]): Promise<void> {
  await mkdir(journals, { recursive: true });
  for (let back = 1; back <= CROWD_JOURNAL_DAYS; back++) {
    const day = addDays(voiceDay, -back);
    const text = skip.includes(day) ? null : crowdDay(day, back);
    if (text !== null) await writeFile(join(journals, `${day}.md`), text);
  }
}
