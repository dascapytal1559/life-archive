// Friend map's own kinds of event: what its connectors (connectors/) write of a chat platform's history, each with
// its check, which the core's host runs on every event of the kind one of them writes (module.ts declares them as its
// connectors' `kinds`, sdk/server.ts's ModuleConnectors), and the writer applies to the archive (server/write.ts).
// Accounts are referred to by `key`, the strongest identity the platform offers: a WhatsApp JID (`keyKind: "id"`), or a
// Messenger display name (`keyKind: "name"`) when the export has nothing better. Conversations and messages are
// referred to by their platform ids (or synthetic ids, see `idKind`). Calls in no chat (`call`: the phone's call
// history, and an app's call with several people made in no group chat) are kept apart from messages: each names the
// accounts of the people on it, and no conversation. Beside them, the one command a live connector of friend map's
// answers, `send`, with its check; the platforms its connectors read; and what a chat connector's manifest says beyond
// the core's (ChatManifest: its calls, and the chats it cannot read).
//
// They were the core's (server/connectors/contract.ts), and moved here word for word: the same fields, the same checks
// in the same order, the same words in each refusal, which reach the import's log (events.test.ts holds them). A check
// is written with the core's field checkers the SDK hands on, each naming the field wrong and never quoting its value,
// since values can be message content. A connector imports this file's types (`import type`), and the bridge its
// commands' check, which runs in its own process.

import {
  bool, type CommandChecks, type ConnectorEvent, type ConnectorManifest, count, type EventCheck, type HandedEvent, type InPlaceMedia, oneOf, optional,
  type StoredMedia, text, time,
} from "life-archive/sdk/server.ts";

export const PLATFORMS = ["messenger", "instagram", "whatsapp", "imessage", "telegram", "x", "signal", "discord", "wechat", "phone"] as const;
export type Platform = (typeof PLATFORMS)[number];

export function isPlatform(origin: string): origin is Platform {
  return (PLATFORMS as readonly string[]).includes(origin);
}

/**
 * A chat connector's manifest: the core's (sdk/connector.ts's ConnectorManifest), its platform one of friend map's, and
 * what friend map's document of platforms says of it (server/platformsDoc.ts): what its source says of calls, and the
 * end-to-end-encrypted chats it reads and cannot. The core passes the two on untouched and reads neither.
 */
export interface ChatManifest extends ConnectorManifest {
  platform: Platform;
  /** What its source says of calls. */
  calls: CallsInSource;
  /** True for a connector that brings calls alone, no message (the phone's call history, Apple's calls and each app's, Discord desktop's cached calls). */
  callsOnly?: true;
  /**
   * How it treats end-to-end-encrypted chats, in a few words: which it reads and which it
   * cannot. Null where the source holds no chats (the phone's calls).
   */
  encrypted: string | null;
}

export interface CallsInSource {
  /**
   * Whether its call records say how long each call was connected: "all"; "some", the rest being calls of no known
   * length, which the captain can give one (Add length, in a one-to-one chat); "none"; or null when it brings no
   * call records at all.
   */
  lengths: "all" | "some" | "none" | null;
  /** How, in a few words. */
  how: string;
}

export const MESSAGE_TYPES = [
  "text", "media", "link", "sticker", "call", "location", "contact", "system", "other",
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const ATTACHMENT_TYPES = ["image", "video", "audio", "gif", "sticker", "file"] as const;
export type AttachmentType = (typeof ATTACHMENT_TYPES)[number];

export interface AccountEvent {
  kind: "account";
  key: string;
  keyKind: "id" | "name";
  displayName: string;
  /**
   * Where the connector found the name, when it can say, as a short word of its
   * own: "addressBook", "chat", "pushName", "member", "export", "phone",
   * "email", "handle", "settings", or "none" (a placeholder such as "WhatsApp user").
   */
  nameSource?: string;
  /** Phone number in E.164 (`+61...`), email or username. */
  handle?: string;
  isSelf?: boolean;
  /** Only for adding the account when the archive has none; one it has is left as it is (see MessageEvent.fallback). */
  fallback?: boolean;
}

export interface ConversationEvent {
  kind: "conversation";
  id: string;
  type: "direct" | "group";
  title?: string;
  /** Account keys, the captain's own included. */
  members: string[];
  /** A chat about something for sale on Facebook Marketplace; the archive leaves these out of counts and timelines by default. */
  marketplace?: boolean;
  /**
   * The source holds only the captain's own messages in this chat (Discord's
   * data package), so whether anyone else wrote in it is not known: the archive
   * rules never read their silence in it as one-sided (see server/archiving.ts).
   */
  selfOnly?: boolean;
  /** Only for adding the chat when the archive has none: one it has keeps its kind and title, and gains any members named. */
  fallback?: boolean;
}

export interface MessageEvent {
  kind: "message";
  id: string;
  /** "synthetic" when the platform gives messages no id and the connector derived one from the content. */
  idKind: "platform" | "synthetic";
  conversation: string;
  /** Account key; null only for system events that no person sent. */
  sender: string | null;
  isFromSelf: boolean;
  /** Milliseconds since the epoch. */
  sentAt: number;
  type: MessageType;
  text?: string;
  /** Retracted by its sender; carries no text. */
  unsent?: boolean;
  editedAt?: number;
  /** Platform id of the message this one replies to. */
  replyTo?: string;
  /**
   * A call record's (type "call") length, when the source says how long the call was connected: whole seconds, 0
   * for one never answered. Absent when the source does not say (and for anything not a call).
   */
  callSeconds?: number;
  /**
   * A lesser record that only stands in for the message's own, which this source lacks (a WhatsApp call only the
   * Calls tab lists, whose own record is in a chat): it adds the message when the archive has none, and changes one
   * it has only by giving a call record a length it had none of.
   */
  fallback?: boolean;
  /** The original record, so a better mapping can be replayed later without the source. */
  raw: unknown;
}

export interface ReactionEvent {
  kind: "reaction";
  message: string;
  actor: string;
  emoji: string;
  addedAt?: number;
}

export interface AttachmentEvent {
  kind: "attachment";
  message: string;
  /** Position among the message's attachments; with the message it identifies the attachment. */
  ordinal: number;
  type: AttachmentType;
  filename?: string;
  mime?: string;
  platformAttachmentId?: string;
  /**
   * The file a live bridge stored straight into the media warehouse (../mediaStore.ts's keepDownloaded), its path from
   * there: <xx>/<sha256>. Absent when the source did not have the file, or it is read from an export.
   */
  stored?: StoredMedia;
  /**
   * The file where it lies in an unpacked export (keepInPlace), hashed there, never with stored. The archive copies it
   * into the media warehouse before it writes the attachment's row (mediaIntake.ts), checked against this hash.
   */
  inPlace?: InPlaceMedia;
}

/** Over what a call was: a phone call or FaceTime, from the phone's call history, or an app's voice or video call. */
export const CALL_SERVICES = ["phone", "facetime-audio", "facetime-video", "voice", "video"] as const;
export type CallService = (typeof CALL_SERVICES)[number];

/**
 * A call in no chat: one with one other party, from a phone's call history, or an app's call with several people
 * made in no group chat (a WhatsApp three-way call): when, how long, which way, whether it was answered, over what,
 * and who was on it. Kept apart from messages: it has no conversation and no content.
 */
export interface CallEvent {
  kind: "call";
  /** The source's own id for the call, so a newer copy of the history adds only new calls. */
  id: string;
  /** The other party's account key; on a call with several people, the first of them the source names. */
  with: string;
  /** On a call with several people, the rest of those the source names, each by account key, once (never `with`). */
  alsoWith?: string[];
  /** How many more were on it whom the source cannot name (it knows no account of theirs): counted, never named. */
  others?: number;
  /** When it started, in milliseconds since the epoch. */
  at: number;
  /**
   * How long it was connected, in whole seconds; 0 for one never answered. Absent when the source does not say (one
   * answered on another of the captain's devices, which alone knows).
   */
  durationSeconds?: number;
  direction: "incoming" | "outgoing";
  /** Connected: picked up when it came in, or answered at the other end (which a voicemail is too) when it went out. */
  answered: boolean;
  service: CallService;
  /**
   * A copy of an app's call as the phone's call history keeps it (connectors/call-history/apps.ts), under the phone's id
   * for it: the app's own record of the call (a call message, a call in no chat), under the app's id, is the same call,
   * and the archive keeps it once (server/callCopies.ts).
   */
  copy?: boolean;
  /** The original record, without its binary fields. */
  raw: unknown;
}

/** What the source claims to cover, so gaps can be computed. No conversation means the whole platform. */
export interface CoverageEvent {
  kind: "coverage";
  conversation?: string;
  from: number;
  to: number;
}

/** A message's text changed after it was sent: live sources see an edit as an event of its own. */
export interface EditEvent {
  kind: "edit";
  message: string;
  text: string;
  editedAt: number;
}

/** Friend map's own kinds of event, which its connectors write and its writer applies (module.ts's `kinds`). */
/** A private call notice backed by actual attendance. Its end measures elapsed time from the notice. */
export interface ChatCallEvent {
  kind: "chat-call";
  id: string;
  conversation: string;
  initiator: string;
  participants: string[];
  at: number;
  endedAt?: number;
  chatType?: ConversationEvent["type"];
}

/**
 * A time the captain was connected to voice on Discord, in a server's voice channel or a chat's call, as his own app
 * logged it: when and where, and nothing of who else was there. Often the same call as a notice or a call history's
 * (server/voiceSessions.ts).
 */
export interface VoiceSessionEvent {
  kind: "voice-session";
  /** The same each time the log is read. */
  id: string;
  /** What the app was connected to: the server's id, or the chat's own. */
  connection: string;
  /** The channel's (or chat's) id, and what it is, when the log says. */
  channel?: string;
  chatType?: ConversationEvent["type"] | "server";
  at: number;
  endedAt: number;
}

export type FriendMapEvent = AccountEvent | ConversationEvent | MessageEvent | ReactionEvent | AttachmentEvent | EditEvent | CallEvent | ChatCallEvent | VoiceSessionEvent | CoverageEvent;

/** What its writer is handed of an import (sdk/server.ts's ModuleConnectors' `apply`, server/write.ts): its own events and the envelope's tallies. */
export type ImportedEvent = HandedEvent<FriendMapEvent>;

/** What one of its connectors writes: its own events and every kind of the envelope's, a live connector's among them. */
export type EmittedEvent = ConnectorEvent<FriendMapEvent>;

/**
 * What the host asks of a live connector of friend map's, one per line on its stdin: send `text` to a chat. `request`
 * is the host's id for it, echoed in the command's `send-result`.
 */
export interface SendCommand {
  command: "send";
  request: string;
  /** The conversation's platform id, as the connector gave it. */
  conversation: string;
  text: string;
}

/**
 * A send command's check, as a kind's is written (what is wrong, naming fields, or null), after the envelope's own of
 * its `request`; the core's runtime puts `(send)` before it.
 */
export const checkSend: EventCheck = (c) => text(c, "conversation") ?? text(c, "text");

/** The commands a live connector of friend map's answers (the bridge's `commands`), each with its check. */
export const BRIDGE_COMMANDS: CommandChecks<SendCommand> = { send: checkSend };

/** Each of friend map's kinds with its check: module.ts's `kinds`. */
export const FRIEND_MAP_KINDS: { readonly [K in FriendMapEvent["kind"]]: EventCheck } = {
  account: (e) =>
    text(e, "key") ?? oneOf(e, "keyKind", ["id", "name"]) ?? text(e, "displayName", { empty: true }) ??
    optional(e, "nameSource", text) ?? optional(e, "handle", text) ?? optional(e, "isSelf", bool) ?? optional(e, "fallback", bool),
  conversation: (e) =>
    text(e, "id") ?? oneOf(e, "type", ["direct", "group"]) ?? optional(e, "title", (e, k) => text(e, k, { empty: true })) ??
    (Array.isArray(e.members) && e.members.every((m) => typeof m === "string" && m !== "")
      ? null
      : "members must be a list of account keys") ?? optional(e, "marketplace", bool) ?? optional(e, "selfOnly", bool) ??
    optional(e, "fallback", bool),
  message: (e) =>
    text(e, "id") ?? oneOf(e, "idKind", ["platform", "synthetic"]) ?? text(e, "conversation") ??
    (e.sender === null ? null : text(e, "sender")) ?? bool(e, "isFromSelf") ?? time(e, "sentAt") ??
    oneOf(e, "type", MESSAGE_TYPES) ?? optional(e, "text", (e, k) => text(e, k, { empty: true })) ??
    optional(e, "unsent", bool) ?? optional(e, "editedAt", time) ?? optional(e, "replyTo", text) ??
    optional(e, "callSeconds", count) ?? optional(e, "fallback", bool) ?? ("raw" in e ? null : "raw is missing"),
  reaction: (e) => text(e, "message") ?? text(e, "actor") ?? text(e, "emoji") ?? optional(e, "addedAt", time),
  attachment: (e) =>
    text(e, "message") ?? count(e, "ordinal") ?? oneOf(e, "type", ATTACHMENT_TYPES) ??
    optional(e, "filename", text) ?? optional(e, "mime", text) ?? optional(e, "platformAttachmentId", text) ??
    optional(e, "stored", (e, k) => {
      const stored = e[k];
      if (!isObject(stored)) return `${k} must be an object`;
      if (typeof stored.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(stored.sha256)) return `${k}.sha256 must be a sha256 hex digest`;
      if (typeof stored.path !== "string" || stored.path.startsWith("/") || stored.path.split("/").includes("..")) {
        return `${k}.path must be a path inside the media folder`;
      }
      return count(stored, "size");
    }) ??
    optional(e, "inPlace", (e, k) => {
      const file = e[k];
      if (!isObject(file)) return `${k} must be an object`;
      if (e.stored !== undefined) return `an attachment is stored or in place, not both`;
      if (typeof file.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(file.sha256)) return `${k}.sha256 must be a sha256 hex digest`;
      if (typeof file.path !== "string" || !file.path.startsWith("/")) return `${k}.path must be an absolute path`;
      return count(file, "size");
    }),
  call: (e) =>
    text(e, "id") ?? text(e, "with") ??
    optional(e, "alsoWith", (e, k) => {
      const keys = e[k];
      if (!Array.isArray(keys) || !keys.every((key) => typeof key === "string" && key !== "")) return `${k} must be a list of account keys`;
      return new Set([e.with, ...keys]).size === keys.length + 1 ? null : `${k} must name each account once, and not with's`;
    }) ??
    optional(e, "others", count) ?? time(e, "at") ?? optional(e, "durationSeconds", count) ??
    oneOf(e, "direction", ["incoming", "outgoing"]) ?? bool(e, "answered") ?? oneOf(e, "service", CALL_SERVICES) ??
    optional(e, "copy", bool) ?? ("raw" in e ? null : "raw is missing"),
  "chat-call": (e) =>
    text(e, "id") ?? text(e, "conversation") ?? text(e, "initiator") ?? time(e, "at") ??
    (Array.isArray(e.participants) && e.participants.every((key) => typeof key === "string" && key !== "") &&
      new Set(e.participants).size === e.participants.length ? null : "participants must name each account once") ??
    optional(e, "endedAt", time) ??
    (e.endedAt !== undefined && (e.endedAt as number) < (e.at as number) ? "endedAt must not be before at" : null) ??
    optional(e, "chatType", (event, key) => oneOf(event, key, ["direct", "group"])),
  "voice-session": (e) =>
    text(e, "id") ?? text(e, "connection") ?? optional(e, "channel", text) ??
    optional(e, "chatType", (event, key) => oneOf(event, key, ["direct", "group", "server"])) ?? time(e, "at") ?? time(e, "endedAt") ??
    ((e.endedAt as number) < (e.at as number) ? "endedAt must not be before at" : null),
  coverage: (e) =>
    optional(e, "conversation", text) ?? time(e, "from") ?? time(e, "to") ??
    ((e.from as number) <= (e.to as number) ? null : "from must not be after to"),
  edit: (e) => text(e, "message") ?? text(e, "text", { empty: true }) ?? time(e, "editedAt"),
};

/** A JSON object: not null, and not a list. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
