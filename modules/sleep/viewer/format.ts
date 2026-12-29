// How the Sleep page writes what it shows: a night's day ("28 Nov 2026", "Fri 28 Nov") and a month
// ("Nov 2026"), a time of night on a twelve-hour clock, counted in minutes from noon so a night's times run in order
// across midnight, a length of time one way everywhere ("7 h 5 min"), shares and numbers. The arithmetic is
// summary.ts's; this only says it.

import { LOCALE, TIME_ZONE } from "life-archive/sdk/viewer.ts";
import { durationText } from "life-archive/sdk/wire.ts";
import type { ActivityInSleep } from "../wire.ts";
import type { Reading } from "./summary.ts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const parts = (day: string) => day.split("-").map(Number) as [number, number, number];

/** "2026-03-10" as "10 Mar 2026". */
export function dayText(day: string): string {
  const [y, m, d] = parts(day);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** "2026-03-10" as "Tue 10 Mar": a night in the chart of the nights. */
export function weekdayText(day: string): string {
  const [y, m, d] = parts(day);
  return `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${d} ${MONTHS[m - 1]}`;
}

/** "2026-03" or "2026-03-10" as "Mar 2026". */
export function monthText(month: string): string {
  const [y, m] = parts(month);
  return `${MONTHS[m - 1]} ${y}`;
}

const clock = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const DAY_MINUTES = 24 * 60;

/** Minutes since noon by the archive's clock of the instant `ms`: 0 at noon, 720 at midnight, 1,439 at 11:59 the next morning. */
export function minutesFromNoon(ms: number): number {
  const [hour, minute] = clock.format(ms).split(":").map(Number);
  return (hour * 60 + minute - 12 * 60 + DAY_MINUTES) % DAY_MINUTES;
}

/** A clock time from minutes since noon: "11:40 pm", "7:05 am". */
export function clockText(fromNoon: number): string {
  const minutes = (Math.round(fromNoon) + 12 * 60) % DAY_MINUTES;
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

/** An hour on the chart's scale from minutes since noon, short: "10 pm", "midnight", "6 am", "noon". */
export function hourText(fromNoon: number): string {
  const hour = Math.floor((((Math.round(fromNoon) + 12 * 60) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES / 60);
  if (hour === 0) return "midnight";
  if (hour === 12) return "noon";
  return `${hour % 12} ${hour < 12 ? "am" : "pm"}`;
}

/** A time of night as minutes since noon, or a dash for none. */
export const clockOrDash = (fromNoon: number | null): string => (fromNoon === null ? "—" : clockText(fromNoon));

/** A night's time as the table says it: its clock time, or a dash when the night has none. */
export const nightTime = (ms: number | null): string => (ms === null ? "—" : clockText(minutesFromNoon(ms)));

/** What one flagged night was flagged for (each kind of it, at least one) and between when: "2 messages and 8 prompts in sleep, 5:08 to 5:28 am". */
export function inSleepText(activity: readonly ActivityInSleep[]): string {
  const counts = activity.map(({ kind, times }) => `${times.length.toLocaleString(LOCALE)} ${kind}${times.length === 1 ? "" : "s"}`);
  const said = counts.length < 3 ? counts.join(" and ") : `${counts.slice(0, -1).join(", ")} and ${counts.at(-1)}`;
  const times = activity.flatMap((one) => one.times);
  const [from, to] = [nightTime(Math.min(...times.map(([start]) => start))), nightTime(Math.max(...times.map(([, end]) => end)))];
  if (from === to) return `${said} in sleep, ${from}`;
  // The half of the day once, where both times share it.
  return `${said} in sleep, ${from.slice(-3) === to.slice(-3) ? from.slice(0, -3) : from} to ${to}`;
}

/**
 * A length in seconds to the minute, in the console's one way to write a length (the core's durationText: a figure, a
 * space, its unit), the same in a KPI, a chart's note and a table: "7 h 5 min", "48 min", "7 h"; none is a dash.
 */
export function hoursText(seconds: number | null): string {
  if (seconds === null) return "—";
  const minutes = Math.round(seconds / 60);
  return minutes < 60 ? `${minutes} min` : durationText(minutes * 60);
}

/** A number as the table says it, to `places` decimals; none is a dash. */
export const numberText = (value: number | null, places = 0): string =>
  value === null ? "—" : value.toLocaleString(LOCALE, { minimumFractionDigits: places, maximumFractionDigits: places });

/** A heart rate or HRV as a table says it: a whole number, starred when it is the tracker's own figure (NightlyNote.tsx says what the star means); none is a dash. */
export const readingText = (reading: Reading | null): string => (reading === null ? "—" : `${numberText(reading.value)}${reading.nightly ? "*" : ""}`);

/** A share from 0 to 1 as a whole percent: "91%"; none is a dash. */
export const shareText = (share: number | null): string => (share === null ? "—" : `${Math.round(share * 100)}%`);
