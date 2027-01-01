// The archive's write API: applies a connector's validated events for one
// source (one import). Every write is an idempotent upsert keyed on platform
// ids, so importing the same source again changes nothing, and an overlapping
// newer export only adds what is new.
//
// One platform can reach the archive through more than one connector (Messenger
// through its phone export and through Facebook's "Download your information"),
// and each gives the same message a different id. So a message whose id the
// archive has not seen is first matched against messages a *different*
// connector brought in: the same platform, the same sender account (accounts
// are shared: a Messenger name is one account whichever connector saw it; two
// unknown "Facebook user" senders count as the same) and the same millisecond.
// A match is kept once: the new id is recorded as an alias of the message
// already there (message_alias), so importing either source again finds it,
// reactions add to it, and its attachments stay those the first source gave.
// Messages from the same connector are never matched this way, because a
// connector's own ids already tell its records apart (photos sent in one
// millisecond are separate records in the phone export).
//
// A call is one call whichever table holds it: a call record (a message of
// type "call") and a call in no chat (the call table, for an app's call with
// several people) with the same id on the same platform are the same call,
// which two copies of WhatsApp's history can disagree about (one names several
// people on it, the other one). So a call already kept in either is never
// added again in the other: the newer record can only give it a length it had
// none of. The phone's copy of an app's call (CallEvent.copy) and the app's own
// record of it are one call too, matched by when, which way and with whom (callCopies.ts). So are the Mac's record of
// an Apple call and the iPhone's, where the two give it an id each (doubleCalls.ts).
//
// An account's name is the one its newest source gives, except that a
// stand-in (a placeholder such as "WhatsApp user", or only a number) never
// replaces a name a source found: live WhatsApp, which may know someone only
// by their number, leaves them the name the address book gave an import.
//
// It is handed friend map's own kinds of event and the envelope's tallies
// alone: the host hands no module another's events.
//
// The caller wraps a whole import in one transaction (see connectors/host.ts),
// so a failed import leaves the archive as it was. That transaction holds the
// lock the live bridges wait 10 s at most for, and the Mac's Messages are read
// whole every 15 minutes, so before it the host asks of each event whether the
// archive already holds it (chatsHeld), and applies only the rest.

import { type AppliedSource, calendarDayOf, type Db, EventOrderError, type ImportCounts, mediaTypeOf } from "life-archive/sdk/server.ts";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { holdsSync, mediaFolder } from "../mediaStore.ts";
import type { AccountEvent, AttachmentEvent, CallEvent, ChatCallEvent, ConversationEvent, CoverageEvent, EditEvent, ImportedEvent, MessageEvent, ReactionEvent, VoiceSessionEvent } from "../events.ts";
import { adoptCopy, type AppRecord, type CallMoment, type CopySighting, giveCallLength, giveLength, keepCopy } from "./callCopies.ts";
import { discordOwner, writeChatCall } from "./chatCalls.ts";
import { type ChatCounts, emptyChatCounts } from "./counts.ts";
import { APPLE_CALLS, giveMissingLength, hasCopy, keepUnder, keptUnder, twinOf } from "./doubleCalls.ts";
import { rankOfSource } from "./fileRanks.ts";
import { keepVoiceSession, matchVoiceSessions, sessionsKept } from "./voiceSessions.ts";
import { isNumberName, isPlaceholderName, nameKey } from "./names.ts";

const ACCOUNT_ID = "SELECT id FROM import_person WHERE platform = ? AND key = ?";
const CONVERSATION_ID = "SELECT id FROM conversation WHERE platform = ? AND platform_conversation_id = ?";
const MESSAGE_ID = "SELECT id FROM message WHERE platform = ? AND platform_message_id = ?";

/** A message as the archive has it: what a record of it that comes again is compared with. */
interface StoredMessage {
  id: number;
  type: string;
  text: string | null;
  unsent: number;
  edited_at: number | null;
  call_seconds: number | null;
}

/**
 * What an import touched that the calendar (server/calendar/) is pushed afresh after its transaction commits: the
 * calendar days whose messages it added or changed, and whether a call (a record, a call in no chat, or a length) came
 * or changed.
 */
export interface Touched {
  days: string[];
  calls: boolean;
}

export class ImportSession {
  readonly counts = emptyChatCounts();
  private readonly db: Db;
  private readonly platform: string;
  private readonly sourceId: number;
  private readonly sourceKind: string;
  private readonly connector: string | null;
  private discordSelf: string | null | undefined;
  /** When this source was read: when its import people were last seen. */
  private readonly seenAt: number;
  /** The archive's folder, whose warehouse holds the files its rows name; none for a dry run, which keeps no file. */
  private readonly dataDir: string | undefined;
  /** How current this import is, for an attachment two imports give different files (fileRanks.ts). */
  private readonly fileRank: string;
  /** The contents already known to have their `media` row, this session. */
  private readonly inWarehouse = new Set<string>();
  private readonly accounts = new Map<string, number>();
  private readonly conversations = new Map<string, number>();
  private readonly messages = new Map<string, number>();
  private readonly seenMessages = new Set<string>();
  /** This source's ids for messages that belong to another connector's record (see the top of this file). */
  private readonly aliased = new Set<string>();
  /** The messages some event is about that `holds` said no to: what that event makes of them is not here yet to compare a later one with. */
  private readonly unheld = new Set<string>();
  /** The calendar days whose messages this import added or changed, and whether a call came or changed (see Touched). */
  private readonly touchedDays = new Set<string>();
  private touchedCalls = false;

  /**
   * `seenAt` is when the events were read, if not when the source started (a live source's batches).
   * `dataDir` is the archive's folder, whose warehouse must hold every file a new `media` row names; without it (a dry
   * run's copy, a test of the rows alone) no file is looked for.
   */
  constructor(db: Db, platform: string, sourceId: number, sourceKind: string, { seenAt, dataDir }: { seenAt?: number; dataDir?: string } = {}) {
    this.db = db;
    this.platform = platform;
    this.sourceId = sourceId;
    this.sourceKind = sourceKind;
    const source = db.prepare("SELECT connector, label, started_at FROM source WHERE id = ?").get(sourceId) as
      { connector: string; label: string; started_at: number } | undefined;
    this.connector = source?.connector ?? null;
    this.seenAt = seenAt ?? source?.started_at ?? Date.now();
    this.dataDir = dataDir;
    this.fileRank = rankOfSource(sourceKind, source?.label ?? "", this.seenAt);
  }

  apply(event: ImportedEvent): void {
    switch (event.kind) {
      case "account": return this.account(event);
      case "conversation": return this.conversation(event);
      case "message": return this.message(event);
      case "reaction": return this.reaction(event);
      case "attachment": return this.attachment(event);
      case "edit": return this.edit(event);
      case "call": return this.call(event);
      case "chat-call": return this.chatCall(event);
      case "voice-session": return this.voiceSession(event);
      case "coverage": return this.coverage(event);
      case "tally":
        this.counts.tallies[event.name] = (this.counts.tallies[event.name] ?? 0) + event.count;
        return;
    }
  }

  /**
   * Whether the archive already holds this event whole, so that applying it would change nothing; asked of an import's
   * events in order, before its transaction, by a session that applies none. What it holds it counts as `apply` would.
   * Only messages, reactions and attachments are looked up: they are nearly all of a source that is read again, and
   * the others write at each import (when an account was last seen, what the import covers).
   */
  holds(event: ImportedEvent): boolean {
    const held = event.kind === "message" ? this.holdsMessage(event)
      : event.kind === "reaction" ? !this.unheld.has(event.message) && this.holdsReaction(event)
      : event.kind === "attachment" ? !this.unheld.has(event.message) && this.holdsAttachment(event)
      : false;
    if (held) return true;
    if (event.kind === "message" || event.kind === "call" || event.kind === "chat-call") this.unheld.add(event.id);
    else if (event.kind === "reaction" || event.kind === "attachment" || event.kind === "edit") this.unheld.add(event.message);
    return false;
  }

  /**
   * After the last event: a Discord import's voice sessions matched again to the calls they are (voiceSessions.ts),
   * as any of its records may be one; the lengths that gives calls are counted as calls changed, and of the sessions
   * this import brought, only those that are no call already here as calls new.
   */
  finish(): void {
    if (this.platform !== "discord") return;
    const lengths = matchVoiceSessions(this.db, this.platform, this.sourceId);
    this.counts.calls.updated += lengths;
    if (lengths > 0 || this.counts.conversations.added + this.counts.conversations.updated > 0) this.touchedCalls = true;
    if (this.connector !== "discord-desktop-log") return;
    const { added, merged, logged } = sessionsKept(this.db, this.sourceId);
    this.counts.calls.added = added;
    if (merged > 0) this.counts.tallies["voice sessions that are a call already here"] = merged;
    if (logged > 0) this.counts.tallies["voice sessions that are a call he logged"] = logged;
  }

  /** What this import touched, for the calendar's push after its transaction commits (server/calendar/push.ts). */
  touched(): Touched {
    return { days: [...this.touchedDays].sort(), calls: this.touchedCalls };
  }

  /** A message added or changed at `sentAt`: its calendar day's summaries are pushed afresh; a call record, the calls. */
  private touch(sentAt: number, type: string): void {
    this.touchedDays.add(calendarDayOf(sentAt));
    if (type === "call") this.touchedCalls = true;
  }

  /**
   * An import person: made the first time a source reports it, and brought up
   * to date (name, how it was named, handle, whether it is the captain) each
   * time one does. Which person it is, is left to the rules (people.ts).
   */
  private account(event: AccountEvent): void {
    const existing = this.db
      .prepare("SELECT id, display_name, name_source, handle, key_kind, is_self FROM import_person WHERE platform = ? AND key = ?")
      .get(this.platform, event.key) as
      | { id: number; display_name: string; name_source: string | null; handle: string | null; key_kind: string; is_self: number }
      | undefined;
    const handle = event.handle ?? existing?.handle ?? null;
    const isSelf = event.isSelf ? 1 : (existing?.is_self ?? 0);
    const keep = existing && isStandIn(event.displayName, event.nameSource ?? null) && !isStandIn(existing.display_name, existing.name_source);
    const displayName = keep ? existing.display_name : event.displayName;
    const nameSource = keep ? existing.name_source : (event.nameSource ?? null);
    if (!existing) {
      const { lastInsertRowid } = this.db
        .prepare(
          `INSERT INTO import_person (platform, key, key_kind, display_name, name_source, handle, is_self, first_seen_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(this.platform, event.key, event.keyKind, displayName, nameSource, handle, isSelf, this.seenAt, this.seenAt);
      this.accounts.set(event.key, Number(lastInsertRowid));
      this.counts.accounts.added++;
      return;
    }
    this.accounts.set(event.key, existing.id);
    this.db.prepare("UPDATE import_person SET last_seen_at = max(coalesce(last_seen_at, 0), ?) WHERE id = ?").run(this.seenAt, existing.id);
    if (event.fallback) return;
    if (existing.display_name !== displayName || existing.name_source !== nameSource || existing.handle !== handle
      || existing.is_self !== isSelf || existing.key_kind !== event.keyKind) {
      this.db
        .prepare("UPDATE import_person SET display_name = ?, name_source = ?, handle = ?, is_self = ?, key_kind = ? WHERE id = ?")
        .run(displayName, nameSource, handle, isSelf, event.keyKind, existing.id);
      this.counts.accounts.updated++;
    }
  }

  private conversation(event: ConversationEvent): void {
    const title = event.title ?? null;
    const marketplace = event.marketplace ? 1 : 0;
    const selfOnly = event.selfOnly ? 1 : 0;
    const existing = this.db
      .prepare("SELECT id, type, title, is_marketplace, is_self_only FROM conversation WHERE platform = ? AND platform_conversation_id = ?")
      .get(this.platform, event.id) as { id: number; type: string; title: string | null; is_marketplace: number; is_self_only: number } | undefined;
    let id: number;
    if (!existing) {
      id = Number(
        this.db
          .prepare("INSERT INTO conversation (platform, platform_conversation_id, type, title, is_marketplace, is_self_only) VALUES (?, ?, ?, ?, ?, ?)")
          .run(this.platform, event.id, event.type, title, marketplace, selfOnly).lastInsertRowid,
      );
      this.counts.conversations.added++;
    } else {
      id = existing.id;
      if (!event.fallback && (existing.type !== event.type || existing.title !== title || existing.is_marketplace !== marketplace || existing.is_self_only !== selfOnly)) {
        this.db
          .prepare("UPDATE conversation SET type = ?, title = ?, is_marketplace = ?, is_self_only = ? WHERE id = ?")
          .run(event.type, title, marketplace, selfOnly, id);
        this.counts.conversations.updated++;
      }
    }
    this.conversations.set(event.id, id);
    const addMember = this.db.prepare("INSERT OR IGNORE INTO conversation_member (conversation_id, account_id) VALUES (?, ?)");
    for (const member of event.members) addMember.run(id, this.accountId(member));
  }

  private message(event: MessageEvent): void {
    if (this.seenMessages.has(event.id)) {
      this.counts.messages.duplicates++;
      return;
    }
    this.seenMessages.add(event.id);
    const conversationId = this.conversationId(event.conversation);
    const senderId = event.sender === null ? null : this.accountId(event.sender);
    const unsent = event.unsent ? 1 : 0;
    // A retracted message keeps no text, here or in its original record.
    const text = unsent ? null : (event.text ?? null);
    const raw = JSON.stringify(unsent ? withoutText(event.raw) : event.raw);
    const callSeconds = event.callSeconds ?? null;
    const existing = this.storedMessage(event.id);

    if (!existing && event.type === "call" && this.keptAsCallInNoChat(event)) return;
    if (!existing) {
      const known = this.aliasOf(event.id);
      // Discord's package and cache both have the original message id; sharing a sender and moment does not identify a call.
      const twin = known ?? (this.platform === "discord" && event.idKind === "platform" ? null : this.twinOf(event.sentAt, senderId));
      if (twin !== null) {
        if (known === null) {
          this.db
            .prepare("INSERT INTO message_alias (platform, platform_message_id, message_id, source_id) VALUES (?, ?, ?, ?)")
            .run(this.platform, event.id, twin, this.sourceId);
          this.counts.messages.matched++;
        } else {
          this.counts.messages.unchanged++;
        }
        this.messages.set(event.id, twin);
        this.aliased.add(event.id);
        return;
      }
      const { lastInsertRowid } = this.db
        .prepare(
          `INSERT INTO message (platform, conversation_id, platform_message_id, id_kind, sender_account_id, is_from_self,
             sent_at, type, text, reply_to_platform_id, unsent, edited_at, call_seconds, first_source_id, last_source_id, raw_json)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          this.platform, conversationId, event.id, event.idKind, senderId, event.isFromSelf ? 1 : 0, event.sentAt,
          event.type, text, event.replyTo ?? null, unsent, event.editedAt ?? null, callSeconds, this.sourceId, this.sourceId, raw,
        );
      this.messages.set(event.id, Number(lastInsertRowid));
      this.touch(event.sentAt, event.type);
      this.counts.messages.added++;
      if (unsent) this.counts.messages.unsentAdded++;
      // The phone's copy of this call, kept before it came, gives way to it.
      if (event.type === "call" && !unsent) this.adoptCopyOf({ message: Number(lastInsertRowid) }, { at: event.sentAt, direction: this.isOutgoing(event.isFromSelf, senderId) });
      return;
    }

    this.messages.set(event.id, existing.id);
    if (leavesAsItIs(existing, event)) {
      this.counts.messages.unchanged++;
      return;
    }
    if (event.fallback) {
      this.db.prepare("UPDATE message SET call_seconds = ?, last_source_id = ? WHERE id = ?").run(callSeconds, this.sourceId, existing.id);
      this.touchedCalls = true;
      this.counts.messages.updated++;
      return;
    }
    if (unsent) {
      this.db.prepare("DELETE FROM message_version WHERE message_id = ?").run(existing.id);
      this.db
        .prepare("UPDATE message SET unsent = 1, text = NULL, raw_json = ?, last_source_id = ? WHERE id = ?")
        .run(raw, this.sourceId, existing.id);
      this.touch(event.sentAt, existing.type);
      this.counts.messages.updated++;
      return;
    }
    const editedAt = event.editedAt ?? existing.edited_at;
    const type = typeAfter(existing, event);
    if (existing.text !== text) {
      this.db
        .prepare("INSERT INTO message_version (message_id, text, replaced_at, source_id) VALUES (?, ?, ?, ?)")
        .run(existing.id, existing.text, Date.now(), this.sourceId);
    }
    this.db
      .prepare(
        `UPDATE message SET type = ?, sender_account_id = CASE WHEN type = ? THEN sender_account_id ELSE ? END,
           is_from_self = CASE WHEN type = ? THEN is_from_self ELSE ? END, text = ?, edited_at = ?, call_seconds = ?, raw_json = ?,
           last_source_id = ? WHERE id = ?`,
      )
      .run(type, type, senderId, type, event.isFromSelf ? 1 : 0, text, editedAt, callSeconds, raw, this.sourceId, existing.id);
    this.touch(event.sentAt, type);
    this.counts.messages.updated++;
    // A message now known to be a call: the phone's copy of it, kept before, gives way to it.
    if (type === "call" && existing.type !== "call") this.adoptCopyOf({ message: existing.id }, { at: event.sentAt, direction: this.isOutgoing(event.isFromSelf, senderId) });
  }

  private storedMessage(id: string): StoredMessage | undefined {
    return this.db
      .prepare("SELECT id, type, text, unsent, edited_at, call_seconds FROM message WHERE platform = ? AND platform_message_id = ?")
      .get(this.platform, id) as StoredMessage | undefined;
  }

  /** `holds` of a message: one kept under another connector's id for it is not, as `apply` gives what follows about it to that record. */
  private holdsMessage(event: MessageEvent): boolean {
    if (this.seenMessages.has(event.id)) {
      this.counts.messages.duplicates++;
      return true;
    }
    this.seenMessages.add(event.id);
    const existing = this.unheld.has(event.id) ? undefined : this.storedMessage(event.id);
    if (!existing || !leavesAsItIs(existing, event)) return false;
    // A chat or sender the archive does not know is `apply`'s to refuse, unless this import announced it.
    if (this.find(this.conversations, event.conversation, CONVERSATION_ID) === undefined) return false;
    if (event.sender !== null && this.find(this.accounts, event.sender, ACCOUNT_ID) === undefined) return false;
    this.messages.set(event.id, existing.id);
    this.counts.messages.unchanged++;
    return true;
  }

  /**
   * A new text for a message already announced (in this source or before).
   * The text it replaces is kept in message_version; a retracted message
   * stays retracted, and an edit older than one already applied changes nothing.
   */
  private edit(event: EditEvent): void {
    const id = this.messageId(event.message);
    const existing = this.db.prepare("SELECT text, unsent, edited_at FROM message WHERE id = ?").get(id) as
      { text: string | null; unsent: number; edited_at: number | null };
    if (existing.unsent || existing.text === event.text || (existing.edited_at ?? -Infinity) > event.editedAt) {
      this.counts.messages.unchanged++;
      return;
    }
    this.db
      .prepare("INSERT INTO message_version (message_id, text, replaced_at, source_id) VALUES (?, ?, ?, ?)")
      .run(id, existing.text, Date.now(), this.sourceId);
    this.db
      .prepare("UPDATE message SET text = ?, edited_at = ?, last_source_id = ? WHERE id = ?")
      .run(event.text, event.editedAt, this.sourceId, id);
    this.counts.messages.edited++;
  }

  private aliasOf(id: string): number | null {
    const row = this.db
      .prepare("SELECT message_id FROM message_alias WHERE platform = ? AND platform_message_id = ?")
      .get(this.platform, id) as { message_id: number } | undefined;
    return row?.message_id ?? null;
  }

  /** The message another connector brought in that has this sender and millisecond, if there is one. */
  private twinOf(sentAt: number, senderId: number | null): number | null {
    const candidates = this.db
      .prepare(
        `SELECT m.id, m.sender_account_id AS sender, a.display_name AS name FROM message m
         JOIN source s ON s.id = m.first_source_id LEFT JOIN import_person a ON a.id = m.sender_account_id
         WHERE m.platform = ? AND m.sent_at = ? AND s.connector IS NOT ? ORDER BY m.id`,
      )
      .all(this.platform, sentAt, this.connector) as { id: number; sender: number | null; name: string | null }[];
    if (candidates.length === 0) return null;
    const exact = candidates.find((c) => c.sender === senderId);
    if (exact) return exact.id;
    // Each connector gives an unknown account a key of its own, so "Facebook user" is matched by its label.
    const name = senderId === null ? null
      : (this.db.prepare("SELECT display_name FROM import_person WHERE id = ?").get(senderId) as { display_name: string }).display_name;
    if (name === null || !isPlaceholderName(name)) return null;
    return candidates.find((c) => c.name !== null && isPlaceholderName(c.name) && nameKey(c.name) === nameKey(name))?.id ?? null;
  }

  private reaction(event: ReactionEvent): void {
    const { changes } = this.db
      .prepare("INSERT OR IGNORE INTO reaction (message_id, actor_account_id, emoji, added_at, source_id) VALUES (?, ?, ?, ?, ?)")
      .run(this.messageId(event.message), this.accountId(event.actor), event.emoji, event.addedAt ?? null, this.sourceId);
    this.counts.reactions.added += Number(changes);
  }

  private holdsReaction(event: ReactionEvent): boolean {
    const message = this.find(this.messages, event.message, MESSAGE_ID);
    const actor = this.find(this.accounts, event.actor, ACCOUNT_ID);
    return message !== undefined && actor !== undefined
      && this.db.prepare("SELECT 1 FROM reaction WHERE message_id = ? AND actor_account_id = ? AND emoji = ?").get(message, actor, event.emoji) !== undefined;
  }

  private attachment(event: AttachmentEvent): void {
    const messageId = this.messageId(event.message);
    const file = event.stored ?? event.inPlace;
    if (file) this.counts.attachments.stored++;
    else this.counts.attachments.missing++;
    const guess = mimeOf(event);
    // A message matched to another connector's record keeps the attachments that source gave it; the file, already
    // copied in, is listed in the warehouse so nothing there has no row (it is pointed at by nothing, and reported).
    if (this.aliased.has(event.message)) {
      if (file && this.isHeld(file)) this.mediaRow(event, file, guess);
      return;
    }
    if (file) this.mediaRow(event, file, guess);
    const existing = this.storedAttachment(messageId, event.ordinal);
    const fields = attachmentFields(event, existing);
    const rank = file ? this.fileRank : null;
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO attachment (message_id, ordinal, platform_attachment_id, type, filename, mime, size, sha256, file_rank, source_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(messageId, event.ordinal, ...fields, rank, this.sourceId);
      this.counts.attachments.added++;
      return;
    }
    const change = attachmentChange(existing, fields, rank);
    if (change === "none") return;
    if (change === "rank") {
      this.db.prepare("UPDATE attachment SET file_rank = ?, source_id = ? WHERE id = ?").run(rank, this.sourceId, existing.id);
      return;
    }
    this.db
      .prepare(
        `UPDATE attachment SET platform_attachment_id = ?, type = ?, filename = ?, mime = ?, size = ?, sha256 = ?,
           file_rank = ?, source_id = ? WHERE id = ?`,
      )
      .run(...fields, rank, this.sourceId, existing.id);
    this.counts.attachments.updated++;
  }

  private storedAttachment(messageId: number, ordinal: number): StoredAttachment | undefined {
    return this.db
      .prepare(
        `SELECT id, platform_attachment_id, type, filename, mime, size, sha256, file_rank
         FROM attachment WHERE message_id = ? AND ordinal = ?`,
      )
      .get(messageId, ordinal) as StoredAttachment | undefined;
  }

  private holdsAttachment(event: AttachmentEvent): boolean {
    const file = event.stored ?? event.inPlace;
    const message = this.find(this.messages, event.message, MESSAGE_ID);
    const existing = message === undefined ? undefined : this.storedAttachment(message, event.ordinal);
    if (!existing || attachmentChange(existing, attachmentFields(event, existing), file ? this.fileRank : null) !== "none") return false;
    if (file && !this.hasMediaRow(file.sha256)) return false;
    if (file) this.counts.attachments.stored++;
    else this.counts.attachments.missing++;
    return true;
  }

  private hasMediaRow(sha256: string): boolean {
    return this.db.prepare("SELECT 1 FROM media WHERE sha256 = ?").get(sha256) !== undefined;
  }

  /** Whether the warehouse holds this file; with no warehouse to look in (a dry run), as far as can be told it does. */
  private isHeld(file: { sha256: string; size: number }): boolean {
    return !this.dataDir || holdsSync(mediaFolder(this.dataDir), file.sha256, file.size);
  }

  /**
   * The file's row in the warehouse's index, made the first time the archive sees the content. File first, row second:
   * a row is never made for a file the warehouse does not hold, and the import fails rather than make one.
   */
  private mediaRow(event: AttachmentEvent, file: { sha256: string; size: number }, mime: string | null): void {
    if (this.inWarehouse.has(file.sha256)) return;
    this.inWarehouse.add(file.sha256);
    if (this.hasMediaRow(file.sha256)) return;
    if (!this.isHeld(file)) throw new Error(`the media warehouse does not hold ${file.sha256}, which an attachment names`);
    this.db
      .prepare("INSERT INTO media (sha256, size, mime, first_source_id, origin_path, added_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(file.sha256, file.size, mime, this.sourceId, event.inPlace ? originPath(event.inPlace.path, this.dataDir) : null, Date.now());
  }

  /**
   * Whether a call record is for a call the archive keeps as a call in no chat (see the top of this file), in which
   * case it is that call: it gives the call its length if the call had none, and adds nothing.
   */
  private keptAsCallInNoChat(event: MessageEvent): boolean {
    const rows = this.db.prepare("SELECT duration_seconds FROM call WHERE platform = ? AND platform_call_id = ?").all(this.platform, event.id) as
      Array<{ duration_seconds: number | null }>;
    if (rows.length === 0) return false;
    if (event.callSeconds !== undefined && rows.every((row) => row.duration_seconds === null)) {
      this.db
        .prepare("UPDATE call SET duration_seconds = ?, answered = ?, last_source_id = ? WHERE platform = ? AND platform_call_id = ?")
        .run(event.callSeconds, event.callSeconds > 0 ? 1 : 0, this.sourceId, this.platform, event.id);
      this.touchedCalls = true;
      this.counts.calls.updated++;
    } else {
      this.counts.calls.unchanged++;
    }
    return true;
  }

  /**
   * A call, keyed on the source's own id for it: a newer copy of the history adds only new calls, and brings a
   * changed one up to date (its original record with it; a record that differs only in the copy's own row numbers
   * changes nothing). A call the archive keeps as a call record (a message with its id) is that call, and only gives
   * it a length it had none of (see the top of this file). A call with several people is one row for each account it
   * names, sharing its id, and keeps the people its first source named, with its unnamed others: a copy's list of who
   * was on a call can be wrong (the Mac app's Calls tab often is), so a newer record brings only its time, length,
   * way and service up to date. A call with one person keeps its row's number when the account it is with changes.
   * The phone's copy of an app's call and the app's own record of it are one call, whichever came first (callCopies.ts);
   * so are an Apple call's two records under an id each (doubleCalls.ts), of which one may say no length: importing
   * that one again never takes away the length the other gave.
   */
  private call(event: CallEvent): void {
    const record = this.callRecordOf(event.id);
    if (record) {
      this.countLength(giveLength(this.db, record.id, event.durationSeconds, this.sourceId));
      return;
    }
    const rows = this.db
      .prepare(
        `SELECT id, import_person_id, at, duration_seconds, direction, answered, service, others, first_source_id FROM call
         WHERE platform = ? AND platform_call_id = ? ORDER BY id`,
      )
      .all(this.platform, event.id) as Array<Record<string, number | string | null>>;
    const accounts = [event.with, ...(event.alsoWith ?? [])].map((key) => this.accountId(key));
    if (event.copy && rows.length === 0 && this.keptAsAppsOwn({ ...event, with: accounts })) return;
    if (this.platform === APPLE_CALLS && rows.length === 0 && this.keptUnderAnotherId(event, accounts[0]!)) return;
    const [known] = rows;
    if (this.platform === APPLE_CALLS && known && !event.durationSeconds && Number(known.duration_seconds) > 0 && hasCopy(this.db, event.id)) {
      event = { ...event, durationSeconds: Number(known.duration_seconds) };
    }
    const raw = JSON.stringify(event.raw);
    const insert = this.db.prepare(
      `INSERT INTO call (platform, platform_call_id, import_person_id, at, duration_seconds, direction, answered, service, others,
         raw_json, first_source_id, last_source_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const about = [event.at, event.durationSeconds ?? null, event.direction, event.answered ? 1 : 0, event.service];
    if (rows.length === 0) {
      for (const account of accounts) insert.run(this.platform, event.id, account, ...about, event.others ?? 0, raw, this.sourceId, this.sourceId);
      this.touchedCalls = true;
      this.counts.calls.added++;
      if (!event.copy) this.adoptCopyOf({ call: event.id }, event);
      return;
    }
    const update = this.db.prepare(
      `UPDATE call SET import_person_id = ?, at = ?, duration_seconds = ?, direction = ?, answered = ?, service = ?, others = ?, raw_json = ?,
         last_source_id = ? WHERE id = ?`,
    );
    const same = (row: Record<string, number | string | null>) =>
      [row.at, row.duration_seconds, row.direction, row.answered, row.service].every((value, i) => value === about[i]);
    if (rows.length === 1 && accounts.length === 1) {
      // With one person: its row, whoever it is with now.
      const [row] = rows;
      if (row.import_person_id === accounts[0] && same(row) && row.others === (event.others ?? 0)) {
        this.counts.calls.unchanged++;
        return;
      }
      update.run(accounts[0], ...about, event.others ?? 0, raw, this.sourceId, row.id);
      this.touchedCalls = true;
      this.counts.calls.updated++;
      return;
    }
    // With several: the people on it stay as they are.
    if (rows.every(same)) {
      this.counts.calls.unchanged++;
      return;
    }
    for (const row of rows) update.run(row.import_person_id, ...about, row.others, raw, this.sourceId, row.id);
    this.touchedCalls = true;
    this.counts.calls.updated++;
  }

  /**
   * Whether the phone's copy of an app's call is a call the archive keeps as the app's own record (callCopies.ts): it
   * is then that call, giving it the length it had none of, and adds nothing.
   */
  private keptAsAppsOwn(copy: CopySighting & { durationSeconds?: number }): boolean {
    const record = keepCopy(this.db, this.platform, copy, this.sourceId);
    if (record === null) return false;
    this.countLength("message" in record
      ? giveLength(this.db, record.message, copy.durationSeconds, this.sourceId)
      : giveCallLength(this.db, this.platform, record.call, copy.durationSeconds, this.sourceId));
    this.tally("calls the app's own records hold, kept once");
    return true;
  }

  /**
   * Whether an Apple call under an id not stored is a call stored under another (doubleCalls.ts): its id is then that
   * call's copy's, it gives the call the length it had none of, and adds nothing. One that may be, but that the two
   * records disagree on, is a call of its own, and counted.
   */
  private keptUnderAnotherId(event: CallEvent, account: number): boolean {
    let callId = keptUnder(this.db, event.id);
    if (callId === null) {
      const twin = twinOf(this.db, event, account);
      if (twin?.verdict === "doubtful") this.tally("calls that may be one already here, kept as two");
      if (twin?.verdict !== "same") return false;
      callId = twin.call.callId;
      keepUnder(this.db, event.id, callId, this.sourceId);
      this.tally("calls already here under another id, kept once");
    }
    this.countLength(giveMissingLength(this.db, callId, event.durationSeconds, this.sourceId));
    return true;
  }

  /** The phone's copy of `record`, a new call of the app's own at `call`, kept before it came, gives way to it (callCopies.ts). */
  private adoptCopyOf(record: AppRecord, call: CallMoment): void {
    if (adoptCopy(this.db, this.platform, record, call, this.sourceId)) this.tally("calls the phone's call history kept first, now kept as the app's own record");
  }

  /** Counts a call that came again: updated when it gave a length, unchanged otherwise. */
  private countLength(changed: boolean): void {
    if (changed) {
      this.touchedCalls = true;
      this.counts.calls.updated++;
    } else {
      this.counts.calls.unchanged++;
    }
  }

  private tally(name: string): void {
    this.counts.tallies[name] = (this.counts.tallies[name] ?? 0) + 1;
  }

  /** Which way a call message went: the captain's own, or one from an account of his. */
  private isOutgoing(isFromSelf: boolean, senderId: number | null): "incoming" | "outgoing" {
    if (isFromSelf) return "outgoing";
    const sender = senderId === null ? undefined : (this.db.prepare("SELECT is_self FROM import_person WHERE id = ?").get(senderId) as { is_self: number } | undefined);
    return sender?.is_self ? "outgoing" : "incoming";
  }

  private chatCall(event: ChatCallEvent): void {
    if (this.platform !== "discord" || this.connector !== "discord-call-cache") throw new EventOrderError("a chat call needs the Discord call cache");
    if (this.discordSelf === undefined) this.discordSelf = discordOwner(this.db);
    const self = this.discordSelf;
    if (self === null) throw new EventOrderError("the Discord owner is unknown");
    const peers = event.participants.filter((key) => key !== self);
    if (!event.participants.includes(self) || peers.length === 0) {
      const tally = "call notices without the owner and another participant";
      this.counts.tallies[tally] = (this.counts.tallies[tally] ?? 0) + 1;
      return;
    }
    const known = this.db.prepare(`
      SELECT m.id, m.type, m.unsent, c.platform_conversation_id
      FROM message m JOIN conversation c ON c.id = m.conversation_id
      WHERE m.platform = 'discord' AND m.platform_message_id = ?`).get(event.id) as
      { id: number; type: string; unsent: number; platform_conversation_id: string } | undefined;
    if (known && (known.unsent || known.platform_conversation_id !== event.conversation || !["call", "other"].includes(known.type))) {
      throw new EventOrderError("a cached Discord call conflicts with an existing message");
    }
    const members = [...new Set([...event.participants, event.initiator])];
    for (const key of members) {
      if (key !== self && !this.accounts.has(key)) this.account({ kind: "account", key, keyKind: "id", displayName: key, nameSource: "none", fallback: true });
    }
    // A chat's kind is never guessed: with none from the cache, only a chat the archive already has is joined, and a
    // later import that says it (the package, or the cache again) makes the chat, or corrects its kind.
    const chat = this.db.prepare("SELECT type FROM conversation WHERE platform = 'discord' AND platform_conversation_id = ?").get(event.conversation) as
      { type: string } | undefined;
    const type = event.chatType ?? (chat?.type as ConversationEvent["type"] | undefined);
    if (type !== undefined) {
      this.conversation({ kind: "conversation", id: event.conversation, type, members, selfOnly: true, fallback: true });
      if (chat && chat.type !== type) {
        this.db.prepare("UPDATE conversation SET type = ? WHERE id = ?").run(type, this.conversationId(event.conversation));
        this.counts.conversations.updated++;
      }
    }
    const outgoing = event.initiator === self;
    // Only a notice of his is a message, as Discord's messages here are only his; someone else's call is a call in no
    // chat (chatCalls.ts), as is one of his in a chat whose kind is not known, or one kept in no chat before.
    const inNoChat = this.db.prepare("SELECT 1 FROM call WHERE platform = 'discord' AND platform_call_id = ? AND message_id IS NULL").get(event.id) !== undefined;
    const asMessage = known !== undefined || (outgoing && type !== undefined && !inNoChat);
    if (known === undefined && asMessage) {
      this.message({
        kind: "message", id: event.id, idKind: "platform", conversation: event.conversation, sender: event.initiator,
        isFromSelf: outgoing, sentAt: event.at, type: "call", raw: {},
      });
    } else if (known !== undefined && known.type !== "call") {
      this.db
        .prepare("UPDATE message SET type = 'call', sender_account_id = ?, is_from_self = ?, last_source_id = ? WHERE id = ?")
        .run(this.accountId(event.initiator), outgoing ? 1 : 0, this.sourceId, known.id);
      this.touch(event.at, "call");
      this.counts.messages.updated++;
      this.adoptCopyOf({ message: known.id }, { at: event.at, direction: outgoing ? "outgoing" : "incoming" });
    }
    const messageId = asMessage ? this.messageId(event.id) : null;
    const result = writeChatCall(this.db, this.sourceId, messageId, event, outgoing, peers.map((key) => this.accountId(key)));
    if (messageId !== null) {
      // The length the phone's copy of the call gave its notice (callCopies.ts) is its attendance's too.
      const { call_seconds: seconds } = this.db.prepare("SELECT call_seconds FROM message WHERE id = ?").get(messageId) as { call_seconds: number | null };
      giveLength(this.db, messageId, seconds, this.sourceId);
    } else if (result === "added") {
      this.adoptCopyOf({ call: event.id }, { at: event.at, direction: outgoing ? "outgoing" : "incoming" });
    }
    this.counts.calls[result]++;
    if (result !== "unchanged") this.touchedCalls = true;
  }

  private voiceSession(event: VoiceSessionEvent): void {
    if (this.platform !== "discord" || this.connector !== "discord-desktop-log") throw new EventOrderError("a voice session needs Discord desktop's log");
    const kept = keepVoiceSession(this.db, this.platform, event, this.sourceId);
    if (kept === "added") this.touchedCalls = true;
    else this.counts.calls.unchanged++;
  }

  /** The call record (a message, by its id or an alias of it) a call's id names, if the archive keeps one. */
  private callRecordOf(id: string): { id: number; call_seconds: number | null } | null {
    const byId = this.db.prepare("SELECT id, call_seconds FROM message WHERE platform = ? AND platform_message_id = ?").get(this.platform, id) as
      { id: number; call_seconds: number | null } | undefined;
    if (byId) return byId;
    const alias = this.aliasOf(id);
    return alias === null ? null : (this.db.prepare("SELECT id, call_seconds FROM message WHERE id = ?").get(alias) as { id: number; call_seconds: number | null });
  }

  private coverage(event: CoverageEvent): void {
    const conversationId = event.conversation === undefined ? null : this.conversationId(event.conversation);
    this.db
      .prepare("INSERT INTO coverage_span (platform, conversation_id, source_id, from_ms, to_ms, kind) VALUES (?, ?, ?, ?, ?, ?)")
      .run(this.platform, conversationId, this.sourceId, event.from, event.to, this.sourceKind);
    this.counts.coverageSpans++;
  }

  private accountId(key: string): number {
    return this.lookup(this.accounts, key, ACCOUNT_ID, "an account");
  }

  private conversationId(key: string): number {
    return this.lookup(this.conversations, key, CONVERSATION_ID, "a conversation");
  }

  private messageId(key: string): number {
    return this.lookup(this.messages, key, MESSAGE_ID, "a message");
  }

  private lookup(cache: Map<string, number>, key: string, sql: string, what: string): number {
    const id = this.find(cache, key, sql);
    // The key can be a display name, so the error names only what kind of thing is missing.
    if (id === undefined) throw new EventOrderError(`an event refers to ${what} that no earlier event announced`);
    return id;
  }

  private find(cache: Map<string, number>, key: string, sql: string): number | undefined {
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const row = this.db.prepare(sql).get(this.platform, key) as { id: number } | undefined;
    if (row) cache.set(key, row.id);
    return row?.id;
  }
}

/** Whether a record of a message already here changes nothing of it: `message` counts it unchanged, and `holds` it. */
function leavesAsItIs(existing: StoredMessage, event: MessageEvent): boolean {
  const callSeconds = event.callSeconds ?? null;
  // A lesser record (see MessageEvent.fallback) only gives a call record the length it lacked.
  if (event.fallback) return existing.type !== "call" || existing.call_seconds !== null || callSeconds === null;
  // Once retracted, always retracted: an older source cannot bring the text back.
  if (existing.unsent) return true;
  if (event.unsent) return false;
  // A record of the message from before its latest edit (a live source's walk sees the original) changes nothing.
  if (existing.edited_at !== null && (event.editedAt ?? -Infinity) < existing.edited_at) return true;
  return existing.text === (event.text ?? null) && existing.edited_at === (event.editedAt ?? existing.edited_at)
    && existing.call_seconds === callSeconds && existing.type === typeAfter(existing, event);
}

/**
 * A message an older import could not tell the kind of (as WhatsApp's call records once were) takes the kind a newer
 * one gives it, and its reading of who sent it; a kind once known is never lost to a source that cannot tell.
 */
function typeAfter(existing: StoredMessage, event: MessageEvent): string {
  return existing.type === "other" ? event.type : existing.type;
}

/** An attachment as the archive has it. */
interface StoredAttachment {
  id: number;
  platform_attachment_id: string | null;
  type: string;
  filename: string | null;
  mime: string | null;
  size: number | null;
  sha256: string | null;
  file_rank: string | null;
}

/** An attachment's type as its source says it, else, when it has the file, as the file's name does. */
function mimeOf(event: AttachmentEvent): string | null {
  return event.mime ?? (event.stored || event.inPlace ? mediaTypeOf(event.filename ?? event.inPlace?.path ?? "").mime : undefined) ?? null;
}

/** The columns an attachment's record gives, in `attachmentChange`'s order; one that says no type leaves the one already known. */
function attachmentFields(event: AttachmentEvent, existing: StoredAttachment | undefined): Array<string | number | null> {
  const file = event.stored ?? event.inPlace;
  return [
    event.platformAttachmentId ?? null, event.type, event.filename ?? null, event.mime ?? existing?.mime ?? mimeOf(event),
    file?.size ?? null, file?.sha256 ?? null,
  ];
}

/** What a record giving `fields`, its file ranked `rank` (null with none), changes of an attachment already here. */
function attachmentChange(existing: StoredAttachment, fields: Array<string | number | null>, rank: string | null): "none" | "rank" | "fields" {
  // A file the source lacked before and has now fills the gap; one it has lost since keeps the file already there,
  // and so does one from an earlier export than the file's (fileRanks.ts): the newest export holding a file wins.
  if (existing.sha256 !== null && (rank === null || rank < existing.file_rank!)) return "none";
  const current = [existing.platform_attachment_id, existing.type, existing.filename, existing.mime, existing.size, existing.sha256];
  if (!current.every((value, i) => value === fields[i])) return "fields";
  // The same file from a newer export: the attachment now comes from there, which changes nothing anyone sees.
  return rank !== null && rank > existing.file_rank! ? "rank" : "none";
}

function withoutText(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const { text: _text, ...rest } = raw as Record<string, unknown>;
  return rest;
}

/** Where a file lay in its export: from the archive's folder when it is inside it, else where it was. */
function originPath(path: string, dataDir: string | undefined): string {
  if (!dataDir) return path;
  const inside = relative(resolve(dataDir), resolve(path));
  return inside === "" || inside.startsWith("..") || isAbsolute(inside) ? path : inside.split(sep).join("/");
}

/** A name that only stands in for one: a placeholder, or only a number (see the top of this file). */
function isStandIn(name: string, source: string | null): boolean {
  return source === "none" || source === "number" || isPlaceholderName(name) || isNumberName(name);
}

const sessionOf = (db: Db, source: AppliedSource): ImportSession =>
  new ImportSession(db, source.platform, source.id, source.kind, { seenAt: source.seenAt, dataDir: source.rehearsal ? undefined : source.folder });

/** Which of an import's events the archive `db` already holds (sdk/server.ts's ModuleConnectors' `alreadyHeld`): ImportSession's `holds`. */
export function chatsHeld(db: Db, source: AppliedSource): { holds: (event: ImportedEvent) => boolean; counts: ImportCounts<ChatCounts> } {
  const session = sessionOf(db, source);
  return { holds: (event) => session.holds(event), counts: session.counts };
}

/**
 * Friend map's connectors' imports (sdk/server.ts's ModuleConnectors' `apply`): one import's (or one live batch's)
 * checked events applied to the archive `db` through ImportSession, inside the host's transaction of it; what it
 * touched handed to `after` once that has committed (friendMap.ts's afterApply: the calendar's push, and after a live
 * batch the rules).
 */
export function applyChats(
  events: Iterable<ImportedEvent>,
  db: Db,
  source: AppliedSource,
  after: (touched: Touched, counts: ImportCounts<ChatCounts>, live: boolean) => void,
): { counts: ImportCounts<ChatCounts>; rows: never[]; afterCommit: () => void } {
  const session = sessionOf(db, source);
  for (const event of events) session.apply(event);
  session.finish();
  const touched = session.touched();
  return { counts: session.counts, rows: [], afterCommit: () => after(touched, session.counts, source.kind === "live") };
}
