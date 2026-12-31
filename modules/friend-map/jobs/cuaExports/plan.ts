// What a host's export rounds are asked to do each day, and what they said they did (docs/data.md's "Exports on this
// Mac"; docs/site-host.md's "Rounds"; modules/friend-map/docs/import-runbook.md, "Computer-use help"). A round works in a
// browser on its host; the collector, on the Mac, plans its rounds and takes what they download into the archive
// (round.ts).
//
// A round reports each thing that happened as one line of events.jsonl in its round folder: a request made, an export
// downloaded, a stop for the captain. This file reads those lines, refusing anything that is not exactly one of the
// shapes below, since the round reads web pages and what a page says could be in them. It plans the next round from
// them and from how far the archive's imports reach, and words the notes firstmate is sent from their checked fields
// alone: no text the round wrote is ever passed on.
//
// Pure: no files, no processes, no clock.

import { addDays, dayKey, type ExportBrowserStopSite, isDay } from "life-archive/sdk/server.ts";

export type PlatformId = "instagram" | "facebook" | "messenger" | "discord";

/** Meta's sites, each by its own name: an export page of one may ask for its sign-in or its code at another. */
const META: readonly ExportBrowserStopSite[] = [
  { name: "Facebook", origins: ["https://www.facebook.com"], domains: ["facebook.com"] },
  { name: "Instagram", origins: ["https://www.instagram.com"], domains: ["instagram.com"] },
  { name: "Messenger", origins: ["https://www.messenger.com"], domains: ["messenger.com"] },
  { name: "Meta", origins: ["https://www.meta.com"], domains: ["meta.com"] },
];

export interface ExportPlatform {
  id: PlatformId;
  /** What the notes call it. */
  label: string;
  /** The sites a stop of its may be asked at: the captain is told of it by the one the tab is at, and of none at any other. */
  sites: readonly ExportBrowserStopSite[];
  /** The connector that imports its export. */
  connector: string;
  /** Its folder in platform-exports/. */
  folder: string;
  /** How often to ask for an export. */
  everyDays: number;
  /** Whether its export takes a date range (Messenger's encrypted chats and Discord's are the whole of them each time). */
  takesDates: boolean;
  /**
   * How a requested export arrives: ready later on the same page (Meta's), by an emailed link (Discord's), or made
   * while the page waits, so the round downloads it at once (Messenger's encrypted chats).
   */
  delivery: "page" | "email" | "direct";
  /** Whether it comes as zips holding media, which the import reads only unpacked. */
  unpack: boolean;
  /** The names its downloads may have; a downloaded event naming anything else is refused. */
  files: RegExp;
}

export const EXPORT_PLATFORMS: readonly ExportPlatform[] = [
  { id: "instagram", label: "Instagram messages", sites: META, connector: "instagram-dyi", folder: "instagram", everyDays: 7, takesDates: true, delivery: "page", unpack: true, files: /^instagram-[A-Za-z0-9._-]+\.zip$/ },
  { id: "facebook", label: "Facebook Messenger", sites: META, connector: "facebook-dyi", folder: "messenger", everyDays: 7, takesDates: true, delivery: "page", unpack: true, files: /^facebook-[A-Za-z0-9._-]+\.zip$/ },
  // Each is the whole of the encrypted chats (easily a GB zipped, and as much again unpacked), so monthly: weekly
  // would keep four times as many whole copies, and nothing is lost by waiting, as Facebook's weekly export
  // has every chat that is not encrypted.
  { id: "messenger", label: "Messenger's encrypted chats", sites: META, connector: "messenger-export", folder: "messenger", everyDays: 30, takesDates: false, delivery: "direct", unpack: true, files: /^messages(-[0-9]+)?\.zip$/ },
  // Discord allows one request each 30 days.
  { id: "discord", label: "Discord", sites: [{ name: "Discord", origins: ["https://discord.com"], domains: ["discord.com"] }], connector: "discord-package", folder: "discord", everyDays: 30, takesDates: false, delivery: "email", unpack: false, files: /^package(-[0-9]+)?\.zip$/ },
];

export const platform = (id: PlatformId): ExportPlatform => EXPORT_PLATFORMS.find((p) => p.id === id)!;

/** Days a request starts before the day the archive's imports reach, so nothing on that day is missed. */
export const OVERLAP_DAYS = 1;
/**
 * A request's range ends the day before today: a round's browser may keep a time zone up to a day behind the archive's
 * (the site host's, say), and Meta's date picker will not save a range ending after its own today (a range to the
 * archive's today, while the browser's is still the day before, shows "Save disabled"). Early in the archive's day, the
 * browser's today can still be the archive's yesterday.
 */
export const END_DAYS_BEFORE = 1;
/** A request not downloaded after this many days is taken to have lapsed, and asked for again. */
export const LAPSE_DAYS = 30;

/** Why a round stopped for the captain. */
export const STOPS = ["sign-in", "password", "code", "approval", "pin", "identity-check", "download-link", "browser-open", "other"] as const;
export type Stop = (typeof STOPS)[number];
/** The stops the captain finishes on the page the round stopped at, or by a tap in the platform's app while it waits there. */
export const PAGE_STOPS = ["sign-in", "code", "approval", "identity-check", "other"] as const satisfies readonly Stop[];

export const isPageStop = (stop: string): stop is (typeof PAGE_STOPS)[number] => PAGE_STOPS.some((one) => one === stop);

/** reentered: Meta asked for the password again, the bridge typed the vault's login, and the round went on. */
export const EVENT_KINDS = ["requested", "pending", "downloaded", "lapsed", "needs-user", "reentered", "unavailable", "failed", "round"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export interface DownloadedFile {
  name: string;
  bytes: number;
  sha256: string;
}

/** One line of events.jsonl, checked. */
export interface ExportEvent {
  id: string;
  /** When, as an ISO instant. */
  at: string;
  kind: EventKind;
  /** Every kind's but round's, which says a round ended (the rounds' heartbeat). */
  platform?: PlatformId;
  /** requested: the range asked for (none for Discord, or All time). */
  from?: string;
  to?: string;
  /** downloaded: the day the export was made, which names its folder; the files, in the host's downloads. */
  day?: string;
  files?: DownloadedFile[];
  /** needs-user: why. */
  stop?: Stop;
  /** needs-user: the round's bridge asked the captain for it itself. */
  asked?: true;
  /** needs-user: how that ended, in an event of its own (macExports/bridge.ts's askOwner): without what the site wanted. */
  unfinished?: true;
  /** unavailable: the first day a request is allowed again. */
  until?: string;
  /** What the round said, kept in the log for `status` and never sent on. */
  detail?: string;
  /**
   * The round it was written in: the plan's `round` when it was written, which the round's bridge adds to each event,
   * so a round is finished by its own round event only (round.ts). None in events from before rounds had ids.
   */
  round?: string;
}

export interface ParsedEvents {
  events: ExportEvent[];
  /** Lines that were not an event, each with its line number and why. */
  refused: Array<{ line: number; why: string }>;
}

const ID = /^[A-Za-z0-9-]{8,64}$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** The events in events.jsonl, in the order written, each checked; a line that is not one is refused, never guessed at. */
export function parseEvents(text: string): ParsedEvents {
  const events: ExportEvent[] = [];
  const refused: ParsedEvents["refused"] = [];
  const ids = new Set<string>();
  text.split("\n").forEach((raw, index) => {
    if (!raw.trim()) return;
    const line = index + 1;
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      refused.push({ line, why: "not JSON" });
      return;
    }
    const checked = checkEvent(value);
    if (typeof checked === "string") refused.push({ line, why: checked });
    else if (ids.has(checked.id)) refused.push({ line, why: `a second event ${checked.id}` });
    else {
      ids.add(checked.id);
      events.push(checked);
    }
  });
  return { events, refused };
}

function checkEvent(value: unknown): ExportEvent | string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return "not an object";
  const v = value as Record<string, unknown>;
  if (typeof v.id !== "string" || !ID.test(v.id)) return "no id";
  if (typeof v.at !== "string" || Number.isNaN(Date.parse(v.at))) return "no time";
  if (!EVENT_KINDS.includes(v.kind as EventKind)) return `kind ${JSON.stringify(v.kind)} is not one of ${EVENT_KINDS.join(", ")}`;
  const event: ExportEvent = { id: v.id, at: new Date(Date.parse(v.at)).toISOString(), kind: v.kind as EventKind };
  if (event.kind !== "round") {
    if (!EXPORT_PLATFORMS.some((p) => p.id === v.platform)) return `platform ${JSON.stringify(v.platform)} is not one of ${EXPORT_PLATFORMS.map((p) => p.id).join(", ")}`;
    event.platform = v.platform as PlatformId;
  }
  const day = (key: "from" | "to" | "day" | "until"): string | undefined | false => {
    if (v[key] === undefined || v[key] === null || v[key] === "") return undefined;
    return typeof v[key] === "string" && isDay(v[key]) ? v[key] : false;
  };
  for (const key of ["from", "to", "day", "until"] as const) {
    const found = day(key);
    if (found === false) return `${key} is not a day (YYYY-MM-DD)`;
    if (found) event[key] = found;
  }
  if (typeof v.detail === "string" && v.detail.trim()) event.detail = v.detail.trim().slice(0, 500);
  if (v.round !== undefined) {
    if (typeof v.round !== "string" || !ID.test(v.round)) return "round is not a round's id";
    event.round = v.round;
  }
  if (event.kind === "needs-user") {
    if (!STOPS.includes(v.stop as Stop)) return `stop ${JSON.stringify(v.stop)} is not one of ${STOPS.join(", ")}`;
    event.stop = v.stop as Stop;
    if (v.asked === true) event.asked = true;
    if (v.unfinished === true) event.unfinished = true;
  }
  if (event.kind === "unavailable" && !event.until) return "an unavailable event needs until";
  if (event.kind === "downloaded") {
    if (!Array.isArray(v.files) || v.files.length === 0) return "a downloaded event needs its files";
    const pattern = platform(event.platform!).files;
    const files: DownloadedFile[] = [];
    for (const file of v.files as unknown[]) {
      const f = (typeof file === "object" && file !== null ? file : {}) as Record<string, unknown>;
      if (typeof f.name !== "string" || !pattern.test(f.name)) return `${JSON.stringify(f.name)} is not a ${event.platform} export's name`;
      if (typeof f.bytes !== "number" || !Number.isSafeInteger(f.bytes) || f.bytes <= 0) return `${f.name} has no size`;
      if (typeof f.sha256 !== "string" || !SHA256.test(f.sha256)) return `${f.name} has no sha256`;
      if (files.some((other) => other.name === f.name)) return `${f.name} is named twice`;
      files.push({ name: f.name, bytes: f.bytes, sha256: f.sha256 });
    }
    event.files = files;
  }
  return event;
}

/** One thing the next round is to do. */
export interface PlanTask {
  platform: PlatformId;
  /**
   * request: ask for a new export (from `from`, or All time when null, to `to`, the day before today (END_DAYS_BEFORE);
   * Messenger's and Discord's take no dates),
   * and for Messenger's encrypted chats, download it as soon as it is made.
   * check: look for the export of the request made on `requested` (for `from` to `to`), and download it when it is ready.
   */
  do: "request" | "check";
  /**
   * A Discord request that ticks Activity beside Messages: once, until one made from ACTIVITY_ONCE_FROM arrives, so its
   * voice sessions can be held up against the Mac's log's (connectors/discord-desktop-log).
   */
  activity?: true;
  from?: string | null;
  to?: string;
  requested?: string;
}

export interface ExportPlan {
  /** The day the plan is for, on this Mac (local). */
  today: string;
  tasks: PlanTask[];
  /** The platforms with nothing to do today, and the first day they will have. */
  next: Array<{ platform: PlatformId; on: string }>;
  /** The id of the round the plan is for (the latest started), which the round's bridge adds to each event it writes. */
  round?: string;
}

/**
 * The day the captain asked for Discord's Activity once, on the next request (12 December 2026: "we might as well try to
 * see if request activity gives us what we want"): Discord's requests from it tick Activity too, until one of them
 * is downloaded.
 */
export const ACTIVITY_ONCE_FROM = "2026-12-12";

/** The request `events` hold for `id` whose export is still awaited on `today`: not downloaded, lapsed or older than LAPSE_DAYS; null when there is none. */
export function pendingRequest(events: readonly ExportEvent[], id: PlatformId, today: string): ExportEvent | null {
  const own = events.filter((e) => e.platform === id).sort((a, b) => a.at.localeCompare(b.at));
  const last = own.findLast((e) => e.kind === "requested");
  if (!last || today >= addDays(dayKey(Date.parse(last.at)), LAPSE_DAYS)) return null;
  return own.slice(own.indexOf(last) + 1).some((e) => e.kind === "downloaded" || e.kind === "lapsed") ? null : last;
}

/**
 * The next round's tasks, from the events so far and how far each connector's imports reach (`coversTo`, by connector,
 * from import-status). A platform with a request not yet downloaded is checked, never asked again until it lapses; one
 * without is asked for when its cadence has come round and no `until` from the platform stands in the way.
 */
export function exportPlan(events: ExportEvent[], coversTo: Record<string, number | null>, today: string): ExportPlan {
  const plan: ExportPlan = { today, tasks: [], next: [] };
  for (const p of EXPORT_PLATFORMS) {
    const own = events.filter((e) => e.platform === p.id).sort((a, b) => a.at.localeCompare(b.at));
    const lastRequest = own.findLast((e) => e.kind === "requested");
    const requestedOn = lastRequest ? dayKey(Date.parse(lastRequest.at)) : null;
    const after = lastRequest ? own.slice(own.indexOf(lastRequest) + 1) : [];
    const downloaded = after.some((e) => e.kind === "downloaded");
    const pending = pendingRequest(events, p.id, today);
    if (pending) {
      plan.tasks.push({
        platform: p.id, do: "check", requested: requestedOn!,
        ...(pending.from ? { from: pending.from } : {}), ...(pending.to ? { to: pending.to } : {}),
      });
      continue;
    }
    const until = own.filter((e) => e.kind === "unavailable").map((e) => e.until!).sort().at(-1);
    // The cadence runs from a request that was downloaded; one that lapsed is asked again at once.
    const due = [downloaded ? addDays(requestedOn!, p.everyDays) : null, until ?? null].filter((d): d is string => d !== null).sort().at(-1);
    if (due && today < due) {
      plan.next.push({ platform: p.id, on: due });
      continue;
    }
    const reach = coversTo[p.connector];
    const to = addDays(today, -END_DAYS_BEFORE);
    // Never a range of one day or less, which Meta may not take: an archive that reaches today still asks for two.
    const from = reach === null || reach === undefined ? null : [addDays(dayKey(reach), -OVERLAP_DAYS), addDays(to, -1)].sort()[0];
    const asked = own.findIndex((e) => e.kind === "requested" && dayKey(Date.parse(e.at)) >= ACTIVITY_ONCE_FROM);
    const activity = p.id === "discord" && today >= ACTIVITY_ONCE_FROM && (asked < 0 || !own.slice(asked).some((e) => e.kind === "downloaded"));
    plan.tasks.push(p.takesDates ? { platform: p.id, do: "request", from, to } : { platform: p.id, do: "request", ...(activity ? { activity: true as const } : {}) });
  }
  return plan;
}

/**
 * Where a platform's exports are made: the site host's signed-in set (docs/site-host.md), or the Mac itself, in its own
 * export browser (docs/data.md's "Exports on this Mac").
 */
export const EXPORT_HOSTS = ["site-host", "mac"] as const;
export type ExportHost = (typeof EXPORT_HOSTS)[number];

/**
 * Which host makes each platform's exports (one host a platform, so no platform is ever asked for twice), and which
 * platforms the site host also asks for in shadow of their own host: the same range the owner's latest request asked
 * for, collected beside the archive and never imported, to prove the two exports equal before a platform moves.
 */
export interface Hosting {
  readonly hosts: Readonly<Record<PlatformId, ExportHost>>;
  readonly shadow: readonly PlatformId[];
}

/** Every platform on this Mac, nothing shadowed: the hosting an archive whose settings name none has. */
export const ALL_ON_MAC: Hosting = { hosts: { instagram: "mac", facebook: "mac", messenger: "mac", discord: "mac" }, shadow: [] };

/** Whether `host` shadows `platform`: the site host, for a platform shadowed and owned by another. */
export const shadows = (host: ExportHost, hosting: Hosting, platform: PlatformId): boolean => host === "site-host" && hosting.hosts[platform] !== host && hosting.shadow.includes(platform);

/**
 * The shadow's task for `platform`, from the owner's events and the shadowing host's own: the owner's latest request
 * asked again, its range as it was, until the shadow has asked it; then its check, as exportPlan checks, until the
 * shadow's download, lapse or LAPSE_DAYS; then nothing, until the owner asks again.
 */
export function shadowTask(platformId: PlatformId, ownerEvents: ExportEvent[], ownEvents: ExportEvent[], today: string): PlanTask | null {
  const p = platform(platformId);
  const theirs = ownerEvents.filter((e) => e.platform === platformId && e.kind === "requested").sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  if (!theirs) return null;
  const own = ownEvents.filter((e) => e.platform === platformId).sort((a, b) => a.at.localeCompare(b.at));
  const asked = own.findLast((e) => e.kind === "requested" && e.at >= theirs.at);
  if (!asked) return p.takesDates ? { platform: platformId, do: "request", from: theirs.from ?? null, to: theirs.to } : { platform: platformId, do: "request" };
  const after = own.slice(own.indexOf(asked) + 1);
  const requestedOn = dayKey(Date.parse(asked.at));
  if (after.some((e) => e.kind === "downloaded" || e.kind === "lapsed") || today >= addDays(requestedOn, LAPSE_DAYS)) return null;
  return { platform: platformId, do: "check", requested: requestedOn, ...(asked.from ? { from: asked.from } : {}), ...(asked.to ? { to: asked.to } : {}) };
}

/**
 * `host`'s plan: exportPlan's from its own events, kept to the platforms it owns, and, on the site host, each shadowed
 * platform's shadow task from `ownerEvents` (the owning host's events).
 */
export function hostPlan(host: ExportHost, hosting: Hosting, events: ExportEvent[], ownerEvents: ExportEvent[], coversTo: Record<string, number | null>, today: string): ExportPlan {
  const full = exportPlan(events, coversTo, today);
  const owned = (id: PlatformId) => hosting.hosts[id] === host;
  const shadowed = EXPORT_PLATFORMS.filter((p) => shadows(host, hosting, p.id)).flatMap((p) => {
    const task = shadowTask(p.id, ownerEvents, events, today);
    return task ? [task] : [];
  });
  return { ...full, tasks: [...full.tasks.filter((t) => owned(t.platform)), ...shadowed], next: full.next.filter((n) => owned(n.platform)) };
}

const STOP_WORDS: Record<Stop, string> = {
  "sign-in": "to be signed in",
  password: "the password typed again (it was not filled for him: no saved login for that page, or its fill was refused or not approved)",
  code: "a code the platform sent",
  approval: "a tap in the platform's own app",
  pin: "the PIN (or code) for Messenger's secure storage of encrypted chats, typed in the export browser's Messenger",
  "identity-check": "an identity check",
  "download-link": "the download link from its email opened in the Export browser",
  "browser-open": "the export browser quit (its Chrome > Quit), since a round cannot use its profile while it is open by hand",
  other: "something only the captain can do",
};

/**
 * The stops a host with the vault (the site host's, this Mac's) answers itself, with the vault's logins: Meta's
 * password box and Messenger's PIN. One is never the captain's to type: when the bridge does not type it, firstmate
 * mends the login's rule and asks him only for the vault's save-login.
 */
export const VAULT_STOPS: readonly Stop[] = ["password", "pin"];

/** What every note starts with, so firstmate knows it from the captain's own. */
export const NOTE_HEAD = "[life-archive exports, automated]";

/** A host as the notes name it: where the round ran, where the captain clears a stop, and the commands that look and start again. */
export interface NotePlace {
  /** "the site host" */
  readonly name: string;
  /** Where the captain does what only he can: "in the signed-in browser's view (`ssh <alias> view on`)". */
  readonly screen: string;
  /** The commands, in the life archive: its status and its nudge. */
  readonly status: string;
  readonly nudge: string;
  /** Why its rounds may have gone silent, for the note that says they have: "their Codex may be signed out (...), or the host is down". */
  readonly silent: string;
  /** Whether its collector fetches an emailed export itself (macExports/emailedPackage.ts), so nobody is asked to open the link unless it could not. */
  readonly fetchesEmailed?: boolean;
}

/** What the captain does with an emailed export's link where the collector does not fetch it, or could not. */
export const openedByHand = (place: NotePlace): string => `the captain opens it ${place.screen}, and the next round takes the package`;

/**
 * The note firstmate is sent for an event of the rounds on `place`, or null for one it need not hear about (a check
 * that found the export still being prepared, a round's end) or hears of otherwise (a download, in the note on its
 * import; a stop the round asked the captain for itself, which may be over by the time this is read: only that it ended
 * unfinished is told, and asks nothing).
 * Made from the event's checked fields alone, never from its `detail`.
 */
export function noteFor(event: ExportEvent, place: NotePlace): string | null {
  if (event.kind === "round" || event.kind === "pending" || event.kind === "downloaded") return null;
  const p = platform(event.platform!);
  // An export made while the page waits is downloaded in the same round: firstmate hears of it when it is imported.
  if (event.kind === "requested" && p.delivery === "direct") return null;
  const head = `${NOTE_HEAD} ${p.label}:`;
  switch (event.kind) {
    case "requested":
      return p.delivery === "page"
        ? `${head} export requested on ${place.name} (Messages, ${event.from ?? "all time"} to ${event.to ?? "today"}). It is checked each day and downloaded when it is ready.`
        : `${head} data package requested on ${place.name} (Messages). ${p.label} emails a download link in a few days (up to 30): ${place.fetchesEmailed ? "the collector fetches the package from that email itself, and a note says so if it cannot" : openedByHand(place)}.`;
    case "lapsed":
      return `${head} the last export request lapsed before it was downloaded; the next round asks again.`;
    case "needs-user":
      if (VAULT_STOPS.includes(event.stop!)) {
        return `${head} the export round on ${place.name} stopped at a ${event.stop === "pin" ? "PIN" : "password"} box the vault's login was not typed into (the bridge refused that page, or the round was handed none). ` +
          `It is not the captain's to type: firstmate reads \`${place.status}\` and the vault's trail (\`npm run site-host -- login-log\`), widens the login's rule to that page when it is one the login is for, ` +
          `and asks him only for the vault's \`npm run site-host -- save-login <site>\`; then \`${place.nudge}\` starts the round again.`;
      }
      if (event.unfinished) return `${head} the export round on ${place.name} needed something only the captain can give, and did not get it. Nothing is asked of them now: the next daily round tries again by itself.`;
      if (event.asked) return null;
      return `${head} the export round on ${place.name} stopped for the captain: it needs ${STOP_WORDS[event.stop!]}. ` +
        `The captain does it ${place.screen}, where the round left the page (it waits 45 minutes); then \`${place.nudge}\` in the life archive starts the round again (else the next daily round does).`;
    case "reentered":
      return `${head} Meta asked for the password again on ${place.name}; the bridge typed the saved one and the round went on. Nothing for the captain to do.`;
    case "unavailable":
      return `${head} the platform allows no new request until ${event.until}; the plan waits until then.`;
    case "failed":
      return `${head} the export round on ${place.name} failed (\`${place.status}\` in the life archive shows what it said); the next round tries again.`;
  }
}

/** Days a Signal Desktop left unopened stays linked: Signal unlinks it after this many. */
export const SIGNAL_UNLINK_DAYS = 45;
/** Days before that unlink the captain hears first, so he has a week to open Signal Desktop and export. */
export const SIGNAL_REMIND_LEAD_DAYS = 7;
/** Days Signal's imports may fall behind before the first reminder: a week before the unlink. */
export const SIGNAL_REMIND_FROM_DAYS = SIGNAL_UNLINK_DAYS - SIGNAL_REMIND_LEAD_DAYS;
/** Days between reminders once they have begun, while Signal is still not imported. */
export const SIGNAL_REMIND_EVERY_DAYS = 3;

/**
 * A reminder that Signal's export is due, or null. Signal is not exported by a round: its Desktop app's export asks
 * the OS for the captain's presence (his Mac password), so it is his to do by hand, and the schedule only reminds him. Signal is kept infrequent on purpose: most of his Signal messages disappear, so there is
 * little to gain by exporting often. What sets the pace is Signal unlinking a desktop left unused for 45 days (an
 * export opens it, so the imports' age stands for that), so the first reminder comes a week before then, once Signal's
 * imports reach back 38 days, and again every 3 days while it is still not imported (days 38, 41, 44, and on). Its id
 * names the day the imports reach and the reminder's own day (38, 41, ...), so each is sent once and an import starts
 * the count again.
 */
export function signalReminder(coversTo: Record<string, number | null>, today: string): { id: string; text: string } | null {
  const reach = coversTo["signal-export"];
  if (reach === null || reach === undefined) return null;
  const day = dayKey(reach);
  const behind = Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);
  if (behind < SIGNAL_REMIND_FROM_DAYS) return null;
  const dueAt = behind - ((behind - SIGNAL_REMIND_FROM_DAYS) % SIGNAL_REMIND_EVERY_DAYS);
  return {
    id: `exports-signal-due-${day}-day-${dueAt}`,
    text: `${NOTE_HEAD} Signal: the archive's Signal reaches ${day}, ${behind} days ago, and its export is done by hand on the captain's Mac, not by a round: ` +
      `Signal Desktop > Settings > Chats > Export chat history (with his Mac password), saved into ~/Downloads, then imported as modules/friend-map/docs/import-runbook.md's signal-export says. ` +
      `Signal is kept infrequent because most of his messages there disappear, so this reminder waits until a week before Signal unlinks a desktop left unused for ${SIGNAL_UNLINK_DAYS} days; ` +
      `opening Signal Desktop to export also keeps it linked.`,
  };
}

export function megabytes(bytes: number): string {
  return bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
