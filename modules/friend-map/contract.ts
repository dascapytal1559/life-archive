// The data contract, version 2: what the friend map module serves friend-map's page (modules/friend-map/page/), under
// /api/archive, and the shapes of every answer and every write. The backend says which parts it serves in its handshake
// (GET /api/archive/contract, a Contract), and each capability lights up part of the app (CAPABILITIES, ROUTES); only
// `map` is required. A shape here is what the page works with, every field filled; on the wire a backend may leave out
// the fields the page's src/contract/schema.ts marks optional, and the page fills them in.
//
// Days and months (YYYY-MM-DD, YYYY-MM) and times of day (HH:MM) are local: in the time zone the handshake names, and
// written in its locale. "You" is the owner of the map.
//
// Two paths, kept apart on purpose:
//   /api/archive/...          structure: people, accounts, counts, dates.
//                             Never message text.
//   /api/archive/content/...  content: timelines, with message text, and
//                             attachment files.
// so a stricter policy can later be put on the content path alone.

// It imports nothing but its own part on calls (contractCalls.ts, re-exported here whole) and the core's shapes and
// rules it passes on as they are (a connector's status, a changeset, a tag as written, through sdk/wire.ts; each where
// it is passed on): it is the contract between friend-map's page and the archive, the friend map module's own (the
// core's src/archive.ts until the module took it home). Both halves of the module import it, the server half from here
// and the page through its own src/archive.ts, so there is one copy; the page is served it by name (module.ts's
// page.reads).

import type { CallAnswer, PersonCall } from "./contractCalls.ts";
import type { LiveState } from "life-archive/sdk/wire.ts";

export * from "./contractCalls.ts";

/**
 * The contract's version, semver: a minor version adds an optional route, field or capability; a major one removes,
 * renames or changes the meaning of anything. The page refuses a backend of another major version.
 */
export const CONTRACT_VERSION = "2.1.0";

/** What a backend serves, and what each part lights up in the app. Only `map` is required. */
export const CAPABILITIES = {
  map: "Required. The map views (the Spider web, Orbits, Orbits 3D, Circles, the City, the frozen views), Methodology, the find box, Names, the person panel's header and its Events chart",
  query: "The Query bar's answers from the backend; without it the page runs the query language itself, over GET /people",
  "query.sql": "Extension: SQL in the Query bar (a query starting SELECT or WITH)",
  "query.generate": "Extension: the Query bar's Generate, a query written by a model from what you say",
  panel: "The person panel's group chats, calls and hangouts",
  content: "The person panel's messages, and attachment files",
  table: "Everyone's calls, locations and tags: GET /calls, /locations and /tags",
  river: "The Time river: GET /message-apps, with /catch-ups and /calls (under `panel` and `table` below), which it reads too",
  events: "Live reload: the page draws again when people or messages change",
  identity: "The People list's merge proposals",
  changes: "The change log (the Changes panel)",
  drafts: "Extension: the person panel's draft box",
  send: "Extension: the person panel's composer, which sends a message",
  "map-facts": "Extension: the counts the static demo's shape is worked out from (npm run demo-shape)",
  "edit.people": "Adding people and changing their names, tags, note, reach-out, location and identicon",
  "edit.tags": "Making, renaming, moving and deleting tags",
  "edit.identity": "Joining two people into one, taking an account off someone, answering merge proposals",
  "edit.hangouts": "Adding, changing and deleting hangouts",
  "edit.calls": "Logging calls, and their lengths, notes and answers",
  "edit.groups": "Unlinking someone from a group chat, archiving a group chat's untouched people",
  "edit.undo": "Every change's Undo chip",
  scores: "friend-map's own scoring: the friend map module scores the person panel's Events chart with the page's code (page/scoring.ts), and adds this to the handshake",
} as const;

export type Capability = keyof typeof CAPABILITIES;

/** The handshake (GET /api/archive/contract): the contract version a backend serves, its capabilities, and its time zone. */
export interface Contract {
  /** CONTRACT_VERSION as the backend was written for it, "1.0.0". */
  version: string;
  /** What it serves; a name the page does not know is passed over. */
  capabilities: string[];
  /** The IANA time zone its days and months are in, "Europe/Berlin". */
  timeZone: string;
  /** The BCP 47 locale its numbers and dates are written in, "de-DE" (1.3.0); without it, the browser's. */
  locale?: string;
  /**
   * Where its change stream (`events`) starts for what is read after this handshake (2.1.0): the page opens the stream
   * with it (`/events?since=`), so a change that lands after the handshake, before the stream opens, is still heard.
   * Opaque; without it, the stream tells of changes from when it opens.
   */
  since?: string;
}

/** One route of the contract, under /api/archive: what it is for, what it takes and what it answers (a type below). */
export interface Route {
  capability: Capability;
  method: "GET" | "POST" | "PUT" | "DELETE";
  /** With :id, :name and the like for its parts. */
  path: string;
  /** Its query, if it takes one. */
  query?: string;
  /** What it is sent, a type below. */
  body?: string;
  /** What it answers, a type below; "events" for a stream of server-sent events, "file" for a file's bytes. */
  answer: string;
}

/** Every route of the contract, by capability; a route several capabilities read is under the first. */
export const ROUTES: readonly Route[] = [
  { capability: "map", method: "GET", path: "/contract", answer: "Contract" },
  { capability: "map", method: "GET", path: "/relationships", query: "q=<query>&reveal=archive (with `query` only)", answer: "RelationshipsReport" },
  { capability: "map", method: "GET", path: "/people", query: "query=<words>&tag=<tag> (both optional)", answer: "PeopleListing" },
  { capability: "map", method: "GET", path: "/people/:id", answer: "PersonSummary" },
  { capability: "query", method: "GET", path: "/query", query: "q=<query>&hide=<tag> (hide repeated, optional)", answer: "QueryResult" },
  { capability: "query.generate", method: "POST", path: "/query/generate", body: "{ query: string; transcript: string }", answer: "GeneratedQuery" },
  { capability: "panel", method: "GET", path: "/people/:id/groups", answer: "PersonGroup[]" },
  { capability: "panel", method: "GET", path: "/groups/:id", answer: "GroupChat" },
  { capability: "panel", method: "GET", path: "/people/:id/calls", query: "account=<account id> (optional)", answer: "PersonCall[]" },
  { capability: "panel", method: "GET", path: "/catch-ups", query: "person=<person id> (optional)", answer: "CatchUp[]" },
  { capability: "panel", method: "GET", path: "/calls/:id", answer: "LoggedCall" },
  { capability: "content", method: "GET", path: "/content/people/:id/timeline", query: "before=&after=&limit=&count=1&groups=1&marketplace=1&account= (all optional)", answer: "TimelinePage" },
  { capability: "content", method: "GET", path: "/content/conversations/:id/messages", query: "before=&after=&limit=&count=1 (all optional)", answer: "TimelinePage" },
  { capability: "content", method: "GET", path: "/content/attachments/:id", answer: "file" },
  { capability: "table", method: "GET", path: "/calls", answer: "ListedCall[]" },
  { capability: "table", method: "GET", path: "/locations", answer: "LocationInfo[]" },
  { capability: "table", method: "GET", path: "/tags", answer: "TagInfo[]" },
  { capability: "river", method: "GET", path: "/message-apps", answer: "MessageApps[]" },
  { capability: "events", method: "GET", path: "/events", query: "since=<the handshake's since> (optional)", answer: "events" },
  { capability: "identity", method: "GET", path: "/merge-proposals", answer: "MergeProposal[]" },
  { capability: "changes", method: "GET", path: "/changes", query: "limit=<n> (optional)", answer: "ChangesetInfo[]" },
  { capability: "changes", method: "GET", path: "/changes/:id", answer: "ChangesetInfo" },
  { capability: "drafts", method: "GET", path: "/people/:id/drafts", answer: "Draft[]" },
  { capability: "drafts", method: "POST", path: "/people/:id/drafts", body: "{ text: string }", answer: "Draft | null" },
  { capability: "drafts", method: "PUT", path: "/drafts/:id", body: "{ text: string }", answer: "Draft | null" },
  { capability: "send", method: "GET", path: "/people/:id/send-targets", answer: "SendTarget[]" },
  { capability: "send", method: "POST", path: "/content/conversations/:id/send", body: "{ text: string }", answer: "SendResult" },
  { capability: "map-facts", method: "GET", path: "/map-facts", answer: "MapFacts" },
  { capability: "edit.people", method: "POST", path: "/people", body: "NewPerson", answer: "PersonAdded" },
  { capability: "edit.people", method: "PUT", path: "/people/:id/names", body: "{ names: string[] }", answer: "PersonSaved" },
  { capability: "edit.people", method: "PUT", path: "/people/:id/tags", body: "{ tags: string[] }", answer: "TagsSaved" },
  { capability: "edit.people", method: "PUT", path: "/people/:id/note", body: "{ note: string }", answer: "PersonSummary" },
  { capability: "edit.people", method: "PUT", path: "/people/:id/should-reach-out", body: "{ shouldReachOut: boolean }", answer: "PersonSummary" },
  { capability: "edit.people", method: "PUT", path: "/people/:id/location", body: "{ location: string | null }", answer: "PersonSaved" },
  { capability: "edit.people", method: "PUT", path: "/people/:id/identicon", body: "{ seed: string; hue: number | null }", answer: "PersonSaved" },
  { capability: "edit.tags", method: "POST", path: "/tags", body: "{ name: string }", answer: "TagsChanged" },
  { capability: "edit.tags", method: "PUT", path: "/tags/:name", body: "{ name: string }", answer: "TagsChanged" },
  { capability: "edit.tags", method: "PUT", path: "/tags/:name/position", body: "{ position: number }", answer: "TagsChanged" },
  { capability: "edit.tags", method: "DELETE", path: "/tags/:name", answer: "TagsChanged" },
  { capability: "edit.identity", method: "POST", path: "/people/:id/merge", body: "{ with: number }", answer: "PersonSummary" },
  { capability: "edit.identity", method: "POST", path: "/people/:id/accounts/:accountId/detach", answer: "PersonSummary" },
  { capability: "edit.identity", method: "POST", path: "/merge-proposals/:id/confirm", answer: "PersonSummary" },
  { capability: "edit.identity", method: "POST", path: "/merge-proposals/:id/reject", answer: "null" },
  { capability: "edit.hangouts", method: "POST", path: "/catch-ups", body: "CatchUpInput", answer: "CatchUpSaved" },
  { capability: "edit.hangouts", method: "PUT", path: "/catch-ups/:id", body: "CatchUpInput", answer: "CatchUpSaved" },
  { capability: "edit.hangouts", method: "DELETE", path: "/catch-ups/:id", answer: "CatchUpSaved" },
  { capability: "edit.hangouts", method: "POST", path: "/catch-ups/:id/call", body: "ManualCallInput", answer: "ManualCallSaved" },
  { capability: "edit.calls", method: "POST", path: "/calls", body: "ManualCallInput", answer: "ManualCallSaved" },
  { capability: "edit.calls", method: "PUT", path: "/calls/:id", body: "ManualCallInput", answer: "ManualCallSaved" },
  { capability: "edit.calls", method: "DELETE", path: "/calls/:id", answer: "ManualCallSaved" },
  { capability: "edit.calls", method: "POST", path: "/calls/:id/catch-up", body: "CatchUpInput", answer: "CatchUpSaved" },
  { capability: "edit.calls", method: "PUT", path: "/messages/:id/call-length", body: "{ minutes: number | null }", answer: "CallLengthSaved" },
  { capability: "edit.calls", method: "PUT", path: "/call-notes", body: "{ call: CallRef; note: string }", answer: "CallNoteSaved" },
  { capability: "edit.calls", method: "PUT", path: "/call-answered", body: "{ call: CallRef; answered: CallAnswer }", answer: "CallAnsweredSaved" },
  { capability: "edit.groups", method: "PUT", path: "/people/:id/groups/:groupId/unlinked", body: "{ unlinked: boolean }", answer: "GroupUnlinkSaved" },
  { capability: "edit.groups", method: "POST", path: "/groups/:id/archive-untouched", body: "{ people: number[] }", answer: "ArchivedUntouched" },
  { capability: "edit.undo", method: "POST", path: "/changes/:id/undo", body: "{}", answer: "ChangesetInfo" },
  { capability: "scores", method: "GET", path: "/people/:id/activity", query: "<closeness settings> (each optional)", answer: "PersonActivity" },
];

/** Routes a capability reads besides its own in ROUTES, which ROUTES lists under another. */
export const ALSO_READS: Partial<Record<Capability, readonly string[]>> = {
  table: ["/catch-ups"],
  river: ["/catch-ups", "/calls"],
};

/** Tagging someone this archives them: off the map and every map view (the Table still lists them), whatever the automatic rules say. */
export const ARCHIVE_TAG = "archive";

/** Tagging someone this keeps them out of the automatic archive rules (the "archive" tag still wins). */
export const KEEP_TAG = "keep";

/**
 * Tagging someone this says you live with them: infinitely close, ranked above everyone else whatever their
 * closeness score (closenessRanks in src/demos/closeness.ts), and placed right next to the sun on Orbits.
 */
export const LIVE_TOGETHER_TAG = "live-together";

/**
 * Tagging someone this picks them for the name choice No name except… (src/names.ts): with it on, the page names
 * nobody but those with this tag. Kept with them in the archive, so a pick goes through the change log like any tag.
 */
export const SHOW_NAME_TAG = "show-name";

/** The tags that are always there: they can be moved, but not renamed, deleted or merged into. */
export const BUILT_IN_TAGS: readonly string[] = [ARCHIVE_TAG, KEEP_TAG, LIVE_TOGETHER_TAG, SHOW_NAME_TAG];

/** Whether someone with these tags lives with you (LIVE_TOGETHER_TAG). */
export function livesTogether(person: { tags: readonly string[] }): boolean {
  return person.tags.includes(LIVE_TOGETHER_TAG);
}

/**
 * The old name for the rules' archive, from when it was shown apart from the
 * yours. There is one archive now (tagsWithRule), but this is still
 * refused as a tag, and a browser's remembered Hide choice for it folds into
 * "archive" (hideChoices.ts).
 */
export const SYSTEM_ARCHIVE_TAG = "system-archive";

// A tag as the archive writes it is the core's rule (every tagged thing's alike): passed on here as it is.
export { writtenTag } from "life-archive/sdk/wire.ts";

/** Archived by a rule rather than by your "archive" tag. */
export function archivedByRule(person: { archived: ArchiveReason | null }): boolean {
  return person.archived !== null && person.archived !== "you";
}

/**
 * Their tags as the views show them: with "archive" last when the rules archive
 * them, so there is one archive whoever archived them. It is never stored for
 * the rules' archive (their `archived` says which it was).
 */
export function tagsWithRule(person: { tags: string[]; archived: ArchiveReason | null }): string[] {
  return archivedByRule(person) ? [...person.tags, ARCHIVE_TAG] : person.tags;
}

/**
 * Fields there were once, and what each became (Met and Lives became Location, schema migration 27), so asking for one
 * says where to look instead.
 */
export const FORMER_FIELDS: Readonly<Record<string, "location">> = { met: "location", lives: "location" };

/** One location (GET /api/archive/locations), with how many people are at it. */
export interface LocationInfo {
  name: string;
  count: number;
}

/** Where a person is (person.location, see server/archive/locations.ts). */
export interface PersonLocation {
  /** Where they are, as far as you last knew ("last known location"), e.g. "Brisbane"; null for not said. */
  location: string | null;
}

/**
 * How an import person (an account) came to be linked to its person
 * (see server/archive/people.ts): made for it by an import, joined by a rule,
 * or chosen by you. Rules only ever fill in links you didn't choose.
 */
export type LinkSource = "import" | "captain" | `rule:${string}`;

export interface AccountSummary {
  id: number;
  platform: string;
  displayName: string;
  handle: string | null;
  /** How it is linked to the person it belongs to. */
  link: LinkSource;
  messageCount: number;
  /** Of those, messages in one-to-one chats with this account... */
  directMessageCount: number;
  /** ...and what it sent in group chats. */
  groupMessageCount: number;
  lastMessageAt: number | null;
}

export interface PersonSummary extends PersonLocation {
  id: number;
  name: string;
  /** Other names you know them by, in order: the first is their label (see src/names.ts). */
  aliases: string[];
  /** Their tags ("archive" and "keep" among them), in your tag order. */
  tags: string[];
  /** Your note about them, free text; empty for none. */
  note: string;
  /** The note is as the address book last wrote it (a contact's company and note), so it may write it again. */
  noteFromContacts: boolean;
  /** You should reach out to them (Orbits' glow). */
  shouldReachOut: boolean;
  /** What their identicon is drawn from (identicon.ts). */
  identiconSeed: string;
  /** The hue you picked for their identicon, whole degrees; null for the seed's own. */
  identiconHue: number | null;
  /** You have named, tagged or merged them: kept on the map, and never folded into anyone by the rules. */
  edited: boolean;
  /** You have never changed them by hand (People.untouched in server/archive/people.ts): drawn muted in the people views. */
  untouched: boolean;
  /** Why they are archived (off the map and every view), or null when they are not. */
  archived: ArchiveReason | null;
  /** The automatic rule that fits them, whether or not their tags or file override it. */
  archiveRule: ArchiveRule | null;
  accounts: AccountSummary[];
  messageCount: number;
  /** Of those, messages in one-to-one chats with them... */
  directMessageCount: number;
  /** ...and what they sent in group chats. Marketplace chats count in none of these. */
  groupMessageCount: number;
  /** Messages in Marketplace chats with them, left out of the counts above and of their timeline unless asked for. */
  marketplaceMessageCount: number;
  lastMessageAt: number | null;
  /** Every account is a platform's label for a deleted or unknown account, such as "Facebook user". */
  unknown: boolean;
  /** The last message on each platform, newest first. */
  lastByPlatform: Array<{ platform: string; at: number }>;
  /** How they were joined by name from several people, if they were. */
  joined: Join | null;
}

/** Why people were joined (see server/archive/people.ts): exactly the same name, of two words or more or in Chinese. */
export type JoinRule = "same-name";

export interface Join {
  rule: JoinRule;
  /** The accounts the rules joined to this person; "Not them" takes one away again. */
  accountIds: number[];
}

/** An automatic archive rule (see server/archive/archiving.ts). */
export type ArchiveRule = "unknown" | "no-name" | "marketplace" | "they-only" | "you-only" | "groups-wrote" | "groups-silent" | "no-messages";

/** Why someone is archived: by hand ("you", the "archive" tag), or by a rule. */
export type ArchiveReason = "you" | ArchiveRule;

/** How the page names each reason. */
export const ARCHIVE_REASONS: Record<ArchiveReason, string> = {
  you: "Archived by you",
  unknown: "Deleted or unknown account",
  "no-name": "No name (only a number, email, short code or id)",
  marketplace: "Only Marketplace chats",
  "they-only": "Only they wrote (a request or filtered chat)",
  "you-only": "Only you wrote",
  "groups-wrote": "Wrote only in group chats",
  "groups-silent": "In group chats, never wrote",
  "no-messages": "No messages",
};

export interface PeopleListing {
  people: PersonSummary[];
  /** Your own accounts, as one person; null before any import. */
  me: PersonSummary | null;
  /** Every tag in use, with how many people have it, in your tag order (GET /api/archive/tags lists every tag). */
  tags: Array<{ tag: string; count: number }>;
}

/** One of your tags (GET /api/archive/tags), listed in your order. */
export interface TagInfo {
  name: string;
  /** How many people have it; a tag nobody has is still a tag. */
  count: number;
  /** One of BUILT_IN_TAGS: they can be moved, but not renamed or deleted. */
  builtIn: boolean;
}

/** The platforms of these accounts, most messages first, each once. */
export function platformsOf(accounts: readonly AccountSummary[]): string[] {
  const counts = new Map<string, number>();
  for (const account of accounts) counts.set(account.platform, (counts.get(account.platform) ?? 0) + account.messageCount);
  return [...counts].sort(([a, m], [b, n]) => n - m || a.localeCompare(b)).map(([platform]) => platform);
}

/**
 * What the closeness score is worked out with: every setting but the trend's window (src/settings.ts says what each
 * does). A person's activity is asked for with these.
 */
export interface ClosenessSettings {
  closenessHalfLifeDays: number;
  catchUpHourWorth: number;
  callMinimumMinutes: number;
  messageReciprocity: number;
  groupSharedPart: number;
  tripFullHours: number;
}

export interface MergeEvidence {
  rule: string;
  tier: "high" | "medium" | "low";
  detail: string;
}

export interface MergeProposal {
  id: number;
  tier: "high" | "medium" | "low";
  evidence: MergeEvidence[];
  people: [PersonSummary, PersonSummary];
}

/** Not in the contract: the life archive's own (its CLI and viewer read it), kept here for its copy of this file. */
export interface CoverageReport {
  generatedAt: number;
  platforms: Array<{
    platform: string;
    messageCount: number;
    firstMessageAt: number | null;
    lastMessageAt: number | null;
    /** Whole local days since the last captured message. */
    silentDays: number | null;
    spans: Array<{ from: number; to: number; kind: string }>;
    /** Stretches no source covers, between covered spans. */
    gaps: Array<{ from: number; to: number }>;
    lastImport: { at: number; label: string; kind: string } | null;
    /** Messages per local month, YYYY-MM. */
    months: Array<{ month: string; count: number }>;
  }>;
}

// Not in the contract: a connector's status and a sync connector's live state are the core's (its connector host's),
// passed on here as they are.
export type { ConnectorStatus, LiveState } from "life-archive/sdk/wire.ts";

export interface AttachmentInfo {
  /** Its file is served at /api/archive/content/attachments/<id> (see attachmentUrl in archiveApi.ts). */
  id: number;
  type: string;
  mime: string | null;
  size: number | null;
  /** The source did not have the file. */
  missing: boolean;
  /** Messenger's like sticker (the thumbs-up), in which of its three sizes; null for anything else. */
  like: "small" | "medium" | "large" | null;
}

export interface TimelineMessage {
  id: number;
  platform: string;
  conversation: { id: number; type: "direct" | "group"; title: string | null; marketplace: boolean };
  sentAt: number;
  fromSelf: boolean;
  /** The sender's display name; null for system events. */
  sender: string | null;
  type: string;
  text: string | null;
  unsent: boolean;
  /**
   * A call record's (type "call") length: seconds connected, as its app says (Messenger, Instagram; 0 for one never
   * answered, which Signal says too), else as you gave it (callLengthGiven); null when not known (WeChat,
   * Signal's answered calls, Messenger's phone-app export) and for anything not a call.
   */
  callSeconds: number | null;
  /** The call's length is your own (call_length), so you may change it or take it away. */
  callLengthGiven: boolean;
  /** A call record's note, your own (call_record_note); empty for none and for anything not a call. */
  callNote: string;
  /**
   * Whether a call record was answered, as you said it (the chat's No answer, PUT /call-answered; or Events' Calls table),
   * over what its app says; null when you said nothing, and for anything not a call. A call you said was missed has
   * no length of yours (callSeconds is its app's own). Since contract 1.1.0: a backend before it leaves it out, read
   * as null.
   */
  callAnswer?: CallAnswer | null;
  attachments: AttachmentInfo[];
  reactions: Array<{ emoji: string; actor: string }>;
}

export interface TimelinePage {
  messages: TimelineMessage[];
  /** Pass as `before` for the next, older page; null when there is none, and on a page asked for with `after`. */
  nextBefore: string | null;
  /** Only on a page asked for with `after`: pass as `after` for the next, newer page; null when this one reaches the newest. */
  nextAfter?: string | null;
  /** How many messages there are in all, when asked for (`count`). */
  total?: number;
}

/** Not in the contract: the life archive's own, as CoverageReport. */
export interface SearchHit extends TimelineMessage {
  /** The matching part of the text, with matches between [ and ]. */
  snippet: string;
}

/** Message counts split by who sent them: in one-to-one chats, and in group chats both share. */
export interface MessageCounts {
  directFromMe: number;
  directFromThem: number;
  /**
   * Of directFromMe, those in one-to-one chats whose source holds only your side (conversation.is_self_only:
   * Discord's data package), where what they wrote back is not known. The closeness score assumes as many back.
   */
  directFromMeSelfOnly: number;
  /** What you sent in group chats the person is in. */
  groupFromMe: number;
  /** What the person sent in group chats. */
  groupFromThem: number;
}

/**
 * What one person's events counted for in a month, in closeness points (direct messages' worth) before fading: the
 * terms the score adds up, each month on its own. Messages are split between the sides by who sent them.
 */
export interface MonthPoints {
  month: string;
  /** The month's direct messages (monthDirect in src/demos/closeness.ts), the share they sent, with the replies assumed where only your side is kept. */
  directThem: number;
  /** Of directThem, the replies assumed (directParts' `assumed`, half of it): not messages of theirs, the even exchange the score takes. */
  directThemAssumed: number;
  /** The month's direct messages, the share you sent. */
  directYou: number;
  /** Their messages in group chats you are both in: each × your share there ÷ others (as closenessScores weighs them); where only your side is kept, half the even exchange assumed (selfOnlyGroupPoints). */
  groupThem: number;
  /** Of groupThem, the part assumed where only your side is kept. */
  groupThemAssumed: number;
  /** Your messages in group chats they are in: each × their share there ÷ others; where only your side is kept, the other half of the even exchange assumed. */
  groupYou: number;
  /** Their days of calls (callCatchUps). */
  calls: number;
  /** Their hangouts (catch-ups, hangoutWorths): their share of each. */
  hangouts: number;
}

/** A person's events each month, all time, for the chart in their panel: counts and closeness points only (personActivity in activity.ts). */
export interface PersonActivity {
  /** Messages per local month (YYYY-MM), oldest first, months with none left out; Marketplace chats are left out (as PersonRelationship's). */
  months: Array<MessageCounts & { month: string }>;
  /**
   * What their messages, calls and hangouts counted for in closeness points each month (personMonthPoints), with how
   * long their answered calls ran and how many hangouts they were at; oldest first, months with none of either left out.
   */
  points: Array<MonthPoints & { callSeconds: number; hangoutCount: number }>;
}

/** A group chat a person is in (listed as a member, or wrote there), for their panel: structure and counts only. */
export interface PersonGroup {
  /** The conversation's id. */
  id: number;
  title: string | null;
  platform: string;
  /**
   * How many people are in it, you included: its listed members and anyone who wrote there, as the archive
   * rules count a group's size (a deleted or unknown account counts as one, though it may stand for several).
   */
  people: number;
  fromThem: number;
  fromMe: number;
  /** Its last message, from anyone. */
  lastMessageAt: number | null;
  /** With no title: the first few people in it, as GroupChat lists its members, to name it by (groupName.ts); else empty. */
  namedBy: GroupPerson[];
  /** You unlinked them from it (People.unlinkFromGroup): it connects them to nobody, though they are in it. */
  unlinked: boolean;
}

/** Someone in a group chat, as much as naming them takes (the Names choice goes by name and aliases). */
export interface GroupPerson {
  id: number;
  name: string;
  aliases: string[];
}

/** Someone in an open group chat: what they sent there, and what "Archive untouched" goes by. */
export interface GroupMember extends GroupPerson {
  messages: number;
  /** As PersonSummary's. */
  untouched: boolean;
  /** Archived, by you or the rules. */
  archived: boolean;
}

/**
 * One group chat, for its header in a person's panel: its size as PersonGroup counts it, everyone in it but
 * you (listed members and anyone who wrote there), most messages there first, and what came in and when.
 */
export interface GroupChat {
  id: number;
  title: string | null;
  platform: string;
  people: number;
  members: GroupMember[];
  fromMe: number;
  messageCount: number;
  firstMessageAt: number | null;
  lastMessageAt: number | null;
}

/** One person's side of the relationship in numbers: counts and dates only, never text. */
export interface PersonRelationship extends PersonLocation {
  id: number;
  name: string;
  aliases: string[];
  tags: string[];
  /** Your note about them, free text; empty for none. Orbits' find box finds people by it, as the Table's search does. */
  note: string;
  /** You should reach out to them (Orbits' glow). */
  shouldReachOut: boolean;
  /** What their identicon is drawn from (identicon.ts). */
  identiconSeed: string;
  /** The hue you picked for their identicon, whole degrees; null for the seed's own. */
  identiconHue: number | null;
  /** Every account is a platform's label for a deleted or unknown account, such as "Facebook user". */
  unknown: boolean;
  /** The platforms of their accounts, most messages first. */
  platforms: string[];
  /** Marketplace chats are left out of every count here. */
  totals: MessageCounts;
  /** The first and last message in a direct chat with them, or that they sent in a group. */
  firstMessageAt: number | null;
  lastMessageAt: number | null;
  /** Messages per local month (YYYY-MM), oldest first; months with none are left out. */
  months: Array<MessageCounts & { month: string }>;
  /** Reactions you put on their messages, and they on yours. */
  reactions: { fromMe: number; fromThem: number };
  /** Direct conversations picked up again after RelationshipsReport.gapDays or more of quiet, by who wrote first. */
  openings: { byMe: number; byThem: number };
}

/** A group chat as membership only: who is in it (as person ids), and how busy it is. No title. */
export interface GroupMembership {
  id: number;
  /** Everyone in it but you. */
  memberIds: number[];
  /** Its source holds only your own messages (conversation.is_self_only: Discord's data package), so fromMembers is empty. */
  selfOnly: boolean;
  messageCount: number;
  lastMessageAt: number | null;
  /**
   * Messages per local month (YYYY-MM), oldest first, months with none
   * left out: all of them, yours, and each person's who wrote (by
   * person id, only those who did).
   */
  months: Array<{ month: string; messages: number; fromMe: number; fromMembers: Array<{ id: number; count: number }> }>;
}

/** Someone you unlinked from a group chat: they are in it, but it connects them to nobody. */
export interface GroupUnlink {
  personId: number;
  groupId: number;
}

/** Who of group chat `group`'s members are unlinked from it, by `unlinks`. */
export function unlinkedIds(group: Pick<GroupMembership, "id" | "memberIds">, unlinks: readonly GroupUnlink[]): number[] {
  return group.memberIds.filter((id) => unlinks.some((u) => u.groupId === group.id && u.personId === id));
}

/**
 * Who a group chat connects: its members but those unlinked from it. Everything that goes by who shares group chats
 * (the map's links when holding someone, friend circles) goes by these; closeness does not.
 */
export function connectedIds(group: Pick<GroupMembership, "id" | "memberIds">, unlinks: readonly GroupUnlink[]): number[] {
  const unlinked = unlinkedIds(group, unlinks);
  return unlinked.length === 0 ? group.memberIds : group.memberIds.filter((id) => !unlinked.includes(id));
}

/**
 * A catch-up (catchUps.ts): time you spent with people in person, on a date, for some hours, or over several
 * days (a trip away together, `trip`); a call is never one, but a call (ManualCallInput). Your own record: imports
 * never write one.
 */
export interface CatchUp {
  id: number;
  /** Its local date, YYYY-MM-DD; with a trip, the day it began. */
  day: string;
  /** When it started on that date, local time, 19:30; null when not said (it then sits at the start of its day). Needed with a trip: when it began (when you left, say). */
  time: string | null;
  /** How it ran over several days, when it did (a trip away together); null for one on a single date. */
  trip: Trip | null;
  /**
   * How long it lasted: more than 0, at most HOURS_MOST, to two decimal places. With a trip, its time together in all:
   * every hour from its start to its end outside each day's private window (tripHours in catchUps.ts), more than
   * 0, which the archive works out from them (whatever hours it is given).
   */
  hours: number;
  /** Your note on it, free text; empty for none. */
  note: string;
  /** Everyone at it but you, A to Z, each with how involved they were. */
  people: InvolvedPerson[];
  /** How many more were there, unnamed (a crowd at a wedding): a whole number from 0 to OTHERS_MOST. They take a share of its worth and are no one. */
  others: number;
}

/**
 * How a catch-up over several days ran (catchUps.ts): from its day at its time to `lastDay` at `endTime`, with
 * `privateFrom` to `privateTo` of each day kept private (asleep, time alone; PRIVATE_FROM to PRIVATE_TO unless
 * you say), all times of day in the time zone, of day written 19:30. The window runs across midnight when privateFrom is the
 * later (23:00 to 07:00), and is no time at all when they are the same. Its time together is the rest (tripDayHours).
 */
export interface Trip {
  /** Its last local date, YYYY-MM-DD: after the catch-up's day, no later than today, at most DAYS_MOST days from it (both counted). */
  lastDay: string;
  /** When it ended on lastDay (when you got home, say). */
  endTime: string;
  /** When each day's private window starts. */
  privateFrom: string;
  /** When it ends. */
  privateTo: string;
}

/**
 * Someone at a hangout or on a call, with how involved they were: 0 to 100 (100, INVOLVEMENT_FULL, unless you say), the
 * part of its time that counts for them, in closeness and in their time together (someone at 10 counts a tenth). The
 * hangout or call keeps its whole length; every imported call is at 100.
 */
export interface InvolvedPerson extends GroupPerson {
  involvement: number;
}

/**
 * A catch-up to add, or what one becomes: all of it but its number, with everyone at it by person id, and how involved
 * any of them was by person id (left out: 100 when added, as they were when changed).
 */
export type CatchUpInput = Omit<CatchUp, "id" | "people"> & { personIds: number[]; involvement?: Record<number, number> };

/** "Add person": someone you know offline, added by hand with no accounts; all but the name optional. */
export interface NewPerson {
  name: string;
  location?: string | null;
  tags?: string[];
  note?: string;
  /** Add them even when someone already has that name or alias (`sameName`). */
  anyway?: boolean;
}

/** Someone who already goes by a name being added, so the page can offer them instead. */
export interface SameNamed {
  id: number;
  name: string;
  aliases: string[];
}

/**
 * What "Add person" did: the person and the changeset that added them (to undo); or, when someone already goes by
 * that name and `anyway` was not given, nobody added (person and changeset null) and who they are in `sameName`.
 */
export interface PersonAdded {
  person: PersonSummary | null;
  changeset: number | null;
  sameName: SameNamed[];
}

/** A catch-up added, changed or deleted (null), and the changeset that did it (null when nothing changed), so it can be undone. */
export interface CatchUpSaved {
  catchUp: CatchUp | null;
  changeset: number | null;
}

/** A catch-up as the map's report has it, for the closeness score: when (and how it ran, over several days), how long, and who. */
export type ScoredCatchUp = Pick<CatchUp, "id" | "day" | "time" | "trip" | "hours" | "others"> & {
  personIds: number[];
  /** How involved each one below 100 was, by person id (InvolvedPerson); left out when everyone was at 100. */
  involvement?: Record<number, number>;
};

/**
 * A day's answered calls with one person (the phone's call history), for the closeness score: they count as hours
 * caught up, by how long they add up to (callHours in catchUps.ts).
 */
export interface CallDay {
  personId: number;
  /** The local day the calls started on, YYYY-MM-DD. */
  day: string;
  /** How long the day's answered one-to-one calls with them were connected, in all: a call held twice (one you logged that the phone's call history brings in too) counted once. */
  seconds: number;
  /**
   * The day's answered calls with them and others (logged by you, or an app's in no chat), and those you logged with them
   * below 100 (InvolvedPerson; then `people` may be 1), each its whole length, how many people were on it besides you,
   * unnamed ones too, and their involvement (left out at 100); each counts their share of its time at their involvement
   * (callDaySeconds in catchUps.ts). Left out for none.
   */
  groupCalls?: Array<{ seconds: number; people: number; involvement?: number }>;
}

/** A message you are writing to someone (server/archive/drafts.ts): your scratch space, saved as you type. */
export interface Draft {
  id: number;
  personId: number;
  text: string;
  createdAt: number;
  updatedAt: number;
}

/** A call record given its length by you, or its length taken away: the call as the chat now reads it, and the changeset. */
export interface CallLengthSaved {
  call: Pick<TimelineMessage, "callSeconds" | "callLengthGiven"> & { messageId: number };
  changeset: number | null;
}

/** A page of one chat's or one person's messages between two moments, oldest first (server/content.ts's; the Events calendar's day of chats, server/dayChats.ts). */
export interface DayMessagesPage {
  messages: TimelineMessage[];
  /** Pass as `after` for the next, later page; null when there is none. */
  nextAfter: string | null;
}

/**
 * One person's messages by app and local month (GET /api/archive/message-apps), counted as a map view counts
 * them: one-to-one both ways, and theirs in group chats. Counts only: the Time river's App filter.
 */
export interface MessageApps {
  id: number;
  /** Each app (the platform of the chats) they have messages on, A to Z, its months with any oldest first. */
  apps: Array<{ platform: string; months: Array<{ month: string; messages: number }> }>;
}

export interface RelationshipsReport {
  generatedAt: number;
  /** The quiet stretch, in days, after which a direct message counts as reopening the conversation. */
  gapDays: number;
  /**
   * Everyone on the map, their tags with "archive" for the rules' archive too. Archived people are left out (the
   * Table lists them), but for those the map's Hide shows (GET /relationships?q=&reveal=); `groups` still names
   * them, so a group keeps its real size.
   */
  people: PersonRelationship[];
  /** How many people are archived, in `people` or not. */
  archivedCount: number;
  groups: GroupMembership[];
  /**
   * Everyone you unlinked from a group chat (the person panel's break-link button, People.unlinkFromGroup):
   * still in it, in `groups` (so its size and closeness count them), but it connects them to nobody (connectedIds).
   */
  unlinks: GroupUnlink[];
  /** Every catch-up, oldest first, naming everyone at it (archived people too, as `groups` does). */
  catchUps: ScoredCatchUp[];
  /** Every day with answered calls, per person (archived people too), oldest first. */
  callDays: CallDay[];
}

/**
 * What closeness and activity are worked out from (server/structure.ts's scoreReport, which friend map's scoring,
 * server/page/scoring.ts, scores with src/demos/closeness.ts and src/activity.ts): everyone's messages by month, the group chats, the catch-ups and the calls. From the archive,
 * `people` is everyone with messages, archived people too, and anyone at a catch-up or on a call without any (someone
 * added by hand, say) with no months, and `generatedAt` is when it was read; friend-map scores it as of its own now.
 */
export type ScoreReport = Pick<RelationshipsReport, "generatedAt" | "groups" | "catchUps" | "callDays"> & {
  people: Array<Pick<PersonRelationship, "id" | "months">>;
};

/**
 * What the static demo's shape is worked out from (GET /api/archive/map-facts; server/demo-shape.ts, with the score
 * report for closeness and the hangouts): counts, times and person ids only, never a name, a tag, a title or a message.
 * People are told apart as the app tells them (archiveReason), you left out.
 */
export interface MapFacts {
  /** Everyone the map shows: those with an account, or edited, archived neither by hand nor by the rules. */
  people: MapFactsPerson[];
  archived: {
    byHand: number;
    /** How many each automatic rule archived. */
    byRule: Record<string, number>;
  };
  /** Messages on each platform, all time, system messages aside. */
  platformMessages: Record<string, number>;
  /** How many locations someone is at. */
  locations: number;
  /** Each group chat with people listed in it (Marketplace chats aside): how many, whether it has a title, and how many the map shows. */
  groups: Array<{ size: number; titled: boolean; shown: number }>;
  /** Each group chat with messages (Marketplace chats and system messages aside): how many, how many yours, the first's and the last's time. */
  groupMessages: Array<{ messages: number; mine: number; first: number; last: number }>;
  /** Messages each UTC month (YYYY-MM) with any, oldest first, system messages aside. */
  months: Array<{ month: string; count: number }>;
  /** The calls with the people shown, from every source. */
  calls: Array<{ personId: number; at: number; answered: boolean | null; durationSeconds: number | null }>;
  /** How many people have each tag in the tag table. */
  tagPeople: number[];
}

/** One person the map shows, in MapFacts. */
export interface MapFactsPerson {
  id: number;
  /** One-to-one messages both ways plus theirs in group chats. */
  messages: number;
  /** One-to-one messages you sent them, and they sent you. */
  youDirect: number;
  theyDirect: number;
  lastMessageAt: number | null;
  /** The platforms they have an account on. */
  platforms: string[];
  /** How many tags they have, "archive" and "keep" aside. */
  tags: number;
  /** How many group chats they are in. */
  groups: number;
  located: boolean;
  reachOut: boolean;
  /** What the map's report counts of their messages; null when it has none of them. */
  report: { firstMessageAt: number | null; reactions: { fromMe: number; fromThem: number }; openings: { byMe: number; byThem: number } } | null;
}

/** A chat the person panel's composer can send into (see server/archive/send.ts). */
export interface SendTarget {
  conversationId: number;
  platform: string;
  title: string | null;
  /** The sync connector that sends there, and how it is doing: sending works only while it is "connected". */
  connector: string;
  state: LiveState;
}

/** How a send went. "unconfirmed": handed to the bridge, which did not say in time whether the platform took it. */
export interface SendResult {
  id: number;
  status: "sent" | "failed" | "unconfirmed";
  error: string | null;
  /** The sent message's platform id, when the platform gave one. */
  messageId: string | null;
}

/** A query's answer: the ids of everyone, archived people too, it matches (GET /api/archive/query). */
export interface QueryResult {
  ids: number[];
  /** How many of them Hide shows: those with none of the tags it was given ("archive" counting everyone archived); all of them without. */
  shown: number;
}

/**
 * Whether a query is SQL rather than the query language: its first word, after any SQL comments, is SELECT
 * or WITH, followed by a space or a new line (so the tags select-crew and with-family stay tags). SQL runs read-only
 * over the archive's tables and views (server/archive/sqlQuery.ts); a tag named "select" or "with" is asked for
 * as tag:select.
 */
export function isSqlQuery(text: string): boolean {
  return /^(?:\s|--[^\n]*(?:\n|$)|\/\*(?:[^*]|\*(?!\/))*(?:\*\/|$))*(?:select|with)(?:\s|$)/i.test(text);
}

/**
 * The most people the map draws: a query that would show more after Hide is
 * refused before anything of it loads (useQueryBar's `limit`), as tens of
 * thousands, everyone archived, would freeze the page.
 */
export const SHOWN_LIMIT = 1_000;

/** A query a model wrote from what you said (POST /api/archive/query/generate), checked to run. */
export interface GeneratedQuery {
  query: string;
  /** How many people, archived people too, it matches. */
  count: number;
  /** What the model could not put in the query, in a sentence; empty when nothing. */
  note: string;
}

// The change log's shapes (a changeset, the people it touched and what changed of each) are the core's, every log's
// alike: passed on here as they are.
export type { ChangeSurface, ChangesetInfo, FieldChange, PersonChange } from "life-archive/sdk/wire.ts";

/** What saving someone's tags (PUT /api/archive/people/:id/tags) answers: them after, and the changeset it made (null when it changed nothing). */
export interface TagsSaved {
  person: PersonSummary;
  changeset: number | null;
  /** Tags it added to the tag table, as nobody had made them yet. */
  created: string[];
  /** Tags it deleted, as it took them from the last person who had them. */
  deleted: string[];
}

/**
 * What setting someone's names, location or identicon (PUT /api/archive/people/:id/names, /location, /identicon) answers: them after,
 * and the changeset it made (null when it changed nothing).
 */
export interface PersonSaved {
  person: PersonSummary;
  changeset: number | null;
}

/**
 * What unlinking someone from a group chat, or linking them through it again (PUT
 * /api/archive/people/:id/groups/:groupId/unlinked), answers: whether they are unlinked now, and the changeset it made
 * (null when it changed nothing).
 */
export interface GroupUnlinkSaved {
  unlinked: boolean;
  changeset: number | null;
}

/** What a change to the tag table (POST, PUT or DELETE under /api/archive/tags) answers: every tag after it, and its changeset (null when it changed nothing). */
export interface TagsChanged {
  tags: TagInfo[];
  changeset: number | null;
}

/** What "Archive untouched" in a group chat (POST /api/archive/groups/:id/archive-untouched) did: how many it archived, as one changeset (null when nobody). */
export interface ArchivedUntouched {
  archived: number;
  changeset: number | null;
}
