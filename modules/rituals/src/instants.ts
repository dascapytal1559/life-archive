// Dates and instants the way the Python store handled them, without a datetime library.
//
// An `Micros` is an integer count of microseconds since the Unix epoch, always UTC.
// Calendar days are ISO strings ("2026-10-08"). Local time, the store's zone's (TIMEZONE), comes from Intl, which uses
// Node's bundled ICU time zone data, so no tzif file is shipped. Parsing follows Python 3.9's
// datetime.fromisoformat grammar exactly, because that is what accepted every stored timestamp.
import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Clock, Effect, Result } from "effect";
import { HOME, ROOT } from "./root.ts";

/**
 * The settings.json of the life archive the store is in, when it is one's: a store's root is `modules/rituals/` of the
 * archive's folder (README.md), so the file is two folders up. None for a store kept beside the code.
 */
export const archiveSettingsFile = (root: string = ROOT): string | undefined =>
  root !== HOME && basename(root) === "rituals" && basename(dirname(root)) === "modules" ? join(root, "..", "..", "settings.json") : undefined;

/** The archive's own zone, its settings.json's timeZone, or undefined when the store is in no archive or it names none. */
const archiveZone = (): string | undefined => {
  const file = archiveSettingsFile();
  if (!file) return undefined;
  try {
    const zone = (JSON.parse(readFileSync(file, "utf8")) as { timeZone?: unknown }).timeZone;
    return typeof zone === "string" && zone.trim() ? zone.trim() : undefined;
  } catch {
    return undefined;
  }
};

/** The zone named for the store: RITUAL_TIME_ZONE in the environment, else the archive's (archiveZone). */
const namedZone = process.env.RITUAL_TIME_ZONE || archiveZone();

/**
 * The one IANA zone the store's days and instants are reckoned in: RITUAL_TIME_ZONE in the environment, else the life
 * archive's own, its settings.json's timeZone, so the calendar's days and rituals' agree, else this machine's, with a
 * warning as the code loads, since a machine that changes zone (travelling) moves the 06:00 close. A store keeps the
 * zone its days were reckoned in: a different one later moves every day's bounds.
 */
export const TIMEZONE = new Intl.DateTimeFormat("en", {
  timeZone: namedZone || Intl.DateTimeFormat().resolvedOptions().timeZone,
}).resolvedOptions().timeZone;

if (!namedZone) {
  const where = archiveSettingsFile() ?? "the archive's settings.json (the store is in no life archive)";
  console.warn(`rituals: no time zone named (RITUAL_TIME_ZONE, or timeZone in ${where}), so the store's days are this machine's, ${TIMEZONE}, which move when it changes zone`);
}

/** The place the zone is named for, for words a person reads: "Melbourne" for Australia/Melbourne. */
export const ZONE_PLACE = TIMEZONE.split("/").at(-1)!.replaceAll("_", " ");

export type Micros = number;

export const MICROS_PER_SECOND = 1_000_000;
export const MICROS_PER_DAY = 86_400 * MICROS_PER_SECOND;

export const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const MONTHS_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const DAYS_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
export const DAYS_LONG = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// Proleptic Gregorian calendar arithmetic (Howard Hinnant's algorithms), days since 1970-01-01.
export const daysFromCivil = (year: number, month: number, day: number): number => {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
};

export const civilFromDays = (days: number): { year: number; month: number; day: number } => {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp + (mp < 10 ? 3 : -9);
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
};

const daysInMonth = (year: number, month: number): number => {
  if (month === 2) return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
};

const pad = (value: number, width: number): string => String(value).padStart(width, "0");

export const isoDate = (days: number): string => {
  const { year, month, day } = civilFromDays(days);
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
};

const checkCalendar = (year: number, month: number, day: number): string | null => {
  if (year < 1 || year > 9999) return `year ${year} is out of range`;
  if (month < 1 || month > 12) return "month must be in 1..12";
  if (day < 1 || day > daysInMonth(year, month)) return "day is out of range for month";
  return null;
};

/** Python 3.9 date.fromisoformat: exactly YYYY-MM-DD, then range checks. */
export const parseDate = (text: string): Result.Result<string, string> => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return Result.fail(`Invalid isoformat string: '${text}'`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const problem = checkCalendar(year, month, day);
  return problem === null ? Result.succeed(text) : Result.fail(problem);
};

/** Days since the epoch for a valid ISO date string. */
export const dateToDays = (date: string): number => {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return daysFromCivil(year, month, day);
};

export const addDays = (date: string, days: number): string => isoDate(dateToDays(date) + days);

/**
 * The earliest last day a habit or temporary item can be stopped on when it is stopped on logical date `today`: the day
 * before, so today is no longer asked. Only today leaves its scope, and only while it has no answer (each caller refuses
 * an end that would leave a recorded answer out); every closed day stays as it was.
 */
export const earliestStop = (today: string): string => addDays(today, -1);

/** Python date.weekday(): Monday is 0. 1970-01-01 was a Thursday. */
export const weekday = (date: string): number => (((dateToDays(date) + 3) % 7) + 7) % 7;

export const weekStart = (date: string): string => addDays(date, -weekday(date));

/** A Monday-to-Sunday week's labels: "Sep 28 – Oct 4" and "Week of Monday 28 September – Sunday 4 October 2026". */
export const weekLabels = (start: string): { week_end: string; display: string; full: string } => {
  const first = civilFromDays(dateToDays(start));
  const last = civilFromDays(dateToDays(start) + 6);
  const display =
    `${MONTHS_SHORT[first.month - 1]} ${first.day} – ` +
    (last.month === first.month ? String(last.day) : `${MONTHS_SHORT[last.month - 1]} ${last.day}`);
  const opening =
    `${DAYS_LONG[0]} ${first.day} ${MONTHS_LONG[first.month - 1]}` + (last.year === first.year ? "" : ` ${first.year}`);
  const full = `Week of ${opening} – ${DAYS_LONG[6]} ${last.day} ${MONTHS_LONG[last.month - 1]} ${last.year}`;
  return { week_end: addDays(start, 6), display, full };
};

export interface ParsedDateTime {
  readonly micros: Micros;
  /** Seconds east of UTC, or null when the text had no offset (Python: naive). */
  readonly offsetSeconds: number | null;
}

const timedeltaRepr = (seconds: number): string => {
  const days = Math.floor(seconds / 86_400);
  const rest = seconds - days * 86_400;
  const parts: Array<string> = [];
  if (days !== 0) parts.push(`days=${days}`);
  if (rest !== 0) parts.push(`seconds=${rest}`);
  return parts.length > 0 ? `datetime.timedelta(${parts.join(", ")})` : "datetime.timedelta(0)";
};

const TIME_PATTERN =
  /^(\d{2})(?::(\d{2})(?::(\d{2})(?:\.(\d{3}|\d{6}))?)?)?(?:([+-])(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{6}))?)?)?$/;

/**
 * Python 3.9 datetime.fromisoformat: a date, optionally one separator character and a time with
 * 3- or 6-digit fractions, optionally an offset of the form +HH:MM[:SS[.ffffff]].
 */
export const parseDateTime = (text: string): Result.Result<ParsedDateTime, string> => {
  const invalid = Result.fail(`Invalid isoformat string: '${text}'`);
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (!dateMatch) return invalid;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  let hour = 0;
  let minute = 0;
  let second = 0;
  let micro = 0;
  let offsetSeconds: number | null = null;
  if (text.length > 10) {
    if (text.length < 13) return invalid;
    const timeMatch = TIME_PATTERN.exec(text.slice(11));
    if (!timeMatch) return invalid;
    hour = Number(timeMatch[1]);
    minute = Number(timeMatch[2] ?? 0);
    second = Number(timeMatch[3] ?? 0);
    micro = timeMatch[4] === undefined ? 0 : Number(timeMatch[4].padEnd(6, "0"));
    if (timeMatch[5] !== undefined) {
      const magnitude = Number(timeMatch[6]) * 3600 + Number(timeMatch[7]) * 60 + Number(timeMatch[8] ?? 0);
      if (timeMatch[9] !== undefined && Number(timeMatch[9]) !== 0) return invalid;
      if (magnitude >= 86_400) {
        return Result.fail(
          "offset must be a timedelta strictly between -timedelta(hours=24) and timedelta(hours=24), not " +
            timedeltaRepr(timeMatch[5] === "-" ? -magnitude : magnitude) +
            ".",
        );
      }
      offsetSeconds = timeMatch[5] === "-" ? -magnitude : magnitude;
    }
  }
  const calendarProblem = checkCalendar(year, month, day);
  if (calendarProblem !== null) return Result.fail(calendarProblem);
  if (hour > 23) return Result.fail("hour must be in 0..23");
  if (minute > 59) return Result.fail("minute must be in 0..59");
  if (second > 59) return Result.fail("second must be in 0..59");
  const localMicros =
    (daysFromCivil(year, month, day) * 86_400 + hour * 3600 + minute * 60 + second) * MICROS_PER_SECOND + micro;
  return Result.succeed({
    micros: localMicros - (offsetSeconds ?? 0) * MICROS_PER_SECOND,
    offsetSeconds,
  });
};

export interface Parts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly micro: number;
  readonly offsetSeconds: number;
  readonly date: string;
  readonly days: number;
}

/** Calendar fields of an instant shifted by an offset (0 for UTC). */
export const partsAt = (micros: Micros, offsetSeconds: number): Parts => {
  const shifted = micros + offsetSeconds * MICROS_PER_SECOND;
  const days = Math.floor(shifted / MICROS_PER_DAY);
  const ofDay = shifted - days * MICROS_PER_DAY;
  const seconds = Math.floor(ofDay / MICROS_PER_SECOND);
  const { year, month, day } = civilFromDays(days);
  return {
    year,
    month,
    day,
    hour: Math.floor(seconds / 3600),
    minute: Math.floor((seconds % 3600) / 60),
    second: seconds % 60,
    micro: ofDay - seconds * MICROS_PER_SECOND,
    offsetSeconds,
    date: isoDate(days),
    days,
  };
};

const localFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: TIMEZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
// Each English locale names only its own region's zones ("AEDT" in en-AU, "EST" in en-US) and writes any other as
// "GMT+11": the first that names this zone is the one Python's strftime('%Z') printed.
const abbreviationFormatters = ["en-US", "en-GB", "en-AU", "en-CA", "en-NZ", "en-IN", "en-ZA"].map(
  (locale) => new Intl.DateTimeFormat(locale, { timeZone: TIMEZONE, timeZoneName: "short" }),
);

/** The store's zone's offset from UTC at an instant, in seconds (36000 in Melbourne's winter, 39600 in its summer). */
export const localOffset = (micros: Micros): number => {
  const ms = Math.floor(micros / 1000);
  const fields: Record<string, number> = {};
  for (const part of localFormatter.formatToParts(new Date(ms))) {
    if (part.type !== "literal") fields[part.type] = Number(part.value);
  }
  const localSeconds =
    daysFromCivil(fields.year as number, fields.month as number, fields.day as number) * 86_400 +
    (fields.hour as number) * 3600 +
    (fields.minute as number) * 60 +
    (fields.second as number);
  return localSeconds - Math.floor(ms / 1000);
};

/** The zone's abbreviation at an instant ("AEST" or "AEDT" in Melbourne), what Python's strftime('%Z') printed. */
export const localAbbreviation = (micros: Micros): string => {
  const names = abbreviationFormatters.map(
    (format) => format.formatToParts(new Date(Math.floor(micros / 1000))).find((p) => p.type === "timeZoneName")?.value ?? "",
  );
  return names.find((name) => name !== "" && !/^(GMT|UTC)[+-]/.test(name)) ?? names[0];
};

export const localParts = (micros: Micros): Parts => partsAt(micros, localOffset(micros));

/**
 * The UTC instant of a wall-clock time in the store's zone, on the hour unless a minute is given (midnight and
 * DAY_START_HOUR fall in no DST gap in Melbourne, nor in most zones, which change their clocks in the small hours).
 */
export const fromLocal = (date: string, hour: number, minute = 0): { micros: Micros; offsetSeconds: number } => {
  const wall = (dateToDays(date) * 86_400 + hour * 3600 + minute * 60) * MICROS_PER_SECOND;
  // The offset at the wall time read as UTC is within a day of the right one; read again where that lands.
  let offset = localOffset(wall);
  let micros = wall - offset * MICROS_PER_SECOND;
  const check = localOffset(micros);
  if (check !== offset) {
    offset = check;
    micros = wall - offset * MICROS_PER_SECOND;
  }
  return { micros, offsetSeconds: offset };
};

/**
 * The local hour a ritual day starts while its morning's sleep is not in (settledClose). 00:00–05:59 still belongs to
 * the previous day, so an after-midnight report counts for the evening before; from 06:00 it is the new day. The
 * previous day closes at this hour too.
 */
export const DAY_START_HOUR = 6;
/** DAY_START_HOUR as a wall clock, "06:00", for messages. */
export const DAY_START_CLOCK = `${pad(DAY_START_HOUR, 2)}:00`;

/** The hour a ritual day's evening may still be dated to, the next morning, while that morning's sleep is not in (habitEvents.ts's checkInstant). */
export const MORNING_ENDS_HOUR = 12;

/**
 * The life archive's file of when each day closed where a night settled it (its server/calendar/dayCloses.ts writes
 * it, `day-closes.json` in the archive's folder, two folders up from a store's root as archiveSettingsFile says): the
 * captain's "it's a tentative 6 a.m. until a sleep tells us otherwise" (24 December 2026). None for a store in no archive.
 */
export const archiveClosesFile = (root: string = ROOT): string | undefined => {
  const settings = archiveSettingsFile(root);
  return settings === undefined ? undefined : join(dirname(settings), "day-closes.json");
};

/** The file the closes are read from, its last look (ms), its modification time then, and the closes it held by day. */
let closes: { file: string | undefined; lookedAt: number; changed: number | null; byDay: ReadonlyMap<string, Micros> } = {
  file: archiveClosesFile(),
  lookedAt: -Infinity,
  changed: null,
  byDay: new Map(),
};

/**
 * Reads the days' closes from `file` from now on (archiveClosesFile's, for the store's own root, until this is called):
 * the server's rituals module names its archive's, whose store is not its process's root. Undefined for none.
 */
export const followDayClosesFile = (file: string | undefined): void => {
  closes = { file, lookedAt: -Infinity, changed: null, byDay: new Map() };
};

/** The settled closes by day, read again when the file changed, looked at at most once a second. */
const settledCloses = (): ReadonlyMap<string, Micros> => {
  const now = Date.now();
  if (closes.file === undefined || now - closes.lookedAt < 1000) return closes.byDay;
  closes.lookedAt = now;
  let changed: number | null;
  try {
    changed = statSync(closes.file).mtimeMs;
  } catch {
    changed = null;
  }
  if (changed === closes.changed) return closes.byDay;
  closes.changed = changed;
  const byDay = new Map<string, Micros>();
  try {
    const kept = changed === null ? null : (JSON.parse(readFileSync(closes.file, "utf8")) as { format?: unknown; closes?: unknown });
    if (kept?.format === 1 && Array.isArray(kept.closes)) {
      for (const close of kept.closes as Array<{ day?: unknown; at?: unknown }>) {
        if (typeof close?.day === "string" && typeof close.at === "number" && Number.isFinite(close.at)) byDay.set(close.day, close.at * 1000);
      }
    }
  } catch {
    // A file that does not read leaves every day tentative until it is written again.
  }
  closes.byDay = byDay;
  return byDay;
};

/** When ritual date `day` closes where its morning's sleep settled it, or null while it is tentative (DAY_START_HOUR the next morning). */
export const settledClose = (day: string): Micros | null => settledCloses().get(day) ?? null;

/**
 * The instant a ritual date opens, which is the day before's close: where that morning's sleep settled it (when he fell
 * asleep, if he was still up at DAY_START_HOUR; when he woke, if before), else DAY_START_HOUR on that day, local time.
 */
export const ritualDayStart = (day: string): { micros: Micros; offsetSeconds: number } => {
  const settled = settledClose(addDays(day, -1));
  return settled === null ? fromLocal(day, DAY_START_HOUR) : { micros: settled, offsetSeconds: localOffset(settled) };
};

/**
 * The logical ritual date of an instant: the date whose span (ritualDayStart to the next one's) holds it, which is its
 * local date, or the day before when it is before DAY_START_HOUR, unless that morning's sleep moved the close.
 */
export const ritualDate = (micros: Micros): string => {
  const local = localParts(micros);
  const base = addDays(local.date, local.hour < DAY_START_HOUR ? -1 : 0);
  // A close lies between midnight and noon, so an instant is at most one date from the one DAY_START_HOUR gives.
  if (micros >= ritualDayStart(addDays(base, 1)).micros) return addDays(base, 1);
  if (micros < ritualDayStart(base).micros) return addDays(base, -1);
  return base;
};

const offsetText = (offsetSeconds: number): string => {
  const sign = offsetSeconds < 0 ? "-" : "+";
  const magnitude = Math.abs(offsetSeconds);
  const hours = Math.floor(magnitude / 3600);
  const minutes = Math.floor((magnitude % 3600) / 60);
  const seconds = magnitude % 60;
  return `${sign}${pad(hours, 2)}:${pad(minutes, 2)}` + (seconds !== 0 ? `:${pad(seconds, 2)}` : "");
};

/** Python datetime.isoformat(): microseconds only when nonzero, offset as +HH:MM. */
export const isoformat = (micros: Micros, offsetSeconds: number): string => {
  const p = partsAt(micros, offsetSeconds);
  const fraction = p.micro !== 0 ? "." + pad(p.micro, 6) : "";
  return `${p.date}T${pad(p.hour, 2)}:${pad(p.minute, 2)}:${pad(p.second, 2)}${fraction}${offsetText(offsetSeconds)}`;
};

export const isoformatUtc = (micros: Micros): string => isoformat(micros, 0);

export const isoformatLocal = (micros: Micros): string => isoformat(micros, localOffset(micros));

/** Whole-second UTC instant with a Z suffix: the stored form of every timestamp. */
export const instantZ = (micros: Micros): string => {
  const p = partsAt(micros, 0);
  return `${p.date}T${pad(p.hour, 2)}:${pad(p.minute, 2)}:${pad(p.second, 2)}Z`;
};

/** Python ritual.now(): microsecond UTC stamp with a Z suffix. */
export const stampZ = (micros: Micros): string => {
  const p = partsAt(micros, 0);
  return `${p.date}T${pad(p.hour, 2)}:${pad(p.minute, 2)}:${pad(p.second, 2)}.${pad(p.micro, 6)}Z`;
};

/** strftime('%Y%m%dT%H%M%S') in UTC, optionally with '%f'. */
export const compactStamp = (micros: Micros, withMicros = false): string => {
  const p = partsAt(micros, 0);
  return (
    `${pad(p.year, 4)}${pad(p.month, 2)}${pad(p.day, 2)}T${pad(p.hour, 2)}${pad(p.minute, 2)}${pad(p.second, 2)}` +
    (withMicros ? pad(p.micro, 6) : "")
  );
};

/** strftime('%d %b %Y · %H:%M:%S %Z') in local time, the dashboard's "Updated" stamp. */
export const updatedDisplay = (micros: Micros): string => {
  const p = localParts(micros);
  return `${pad(p.day, 2)} ${MONTHS_SHORT[p.month - 1]} ${p.year} · ${pad(p.hour, 2)}:${pad(p.minute, 2)}:${pad(p.second, 2)} ${localAbbreviation(micros)}`;
};

export const hhmm = (p: Parts): string => `${pad(p.hour, 2)}:${pad(p.minute, 2)}`;

/** A message receipt instant as source_text labels it: "Received at 2026-10-03T12:00:00Z". */
export const RECEIPT_STAMP =
  /\breceived(?:\s+at)?\s*:?\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))/gi;

/** The current instant from the Effect clock. */
export const nowMicros: Effect.Effect<Micros> = Effect.map(Clock.currentTimeMillis, (ms) => ms * 1000);
