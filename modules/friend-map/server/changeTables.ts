// What friend map's change log logs (changeLog.ts; the core's Changes, sdk/server.ts, over the archive): each table
// that holds what the captain decides of people, tags, accounts, group chats, hangouts and calls, with its key and the
// columns kept. The rules, imports and live sync write these tables too, outside any changeset, so they are never
// logged; how a changeset of them is said is changeWords.ts's.

import type { TableSpec } from "life-archive/sdk/server.ts";

/** The tables a changeset of friend map's logs, with each one's key and the columns kept. */
export const FRIEND_MAP_LOG_TABLES: Readonly<Record<string, TableSpec>> = {
  person: {
    key: ["id"],
    columns: ["name", "name_source", "aliases_json", "is_self", "edited_at", "created_at", "note", "address_book_note", "should_reach_out", "identicon_seed", "identicon_hue", "location"],
    loose: ["edited_at"],
  },
  tag: { key: ["id"], columns: ["name", "sort_order", "built_in", "created_at"], loose: [] },
  person_tag: { key: ["person_id", "tag_id"], columns: ["added_at"], loose: ["added_at"] },
  // An account linked to someone, or one the captain added by hand (handAccounts.ts), whole so an undo
  // of an undo makes it again; what an import may change of it since (its name, handle, when seen) never refuses one.
  import_person: {
    key: ["id"],
    columns: ["person_id", "link_source", "linked_at", "platform", "key", "key_kind", "display_name", "name_source", "handle", "is_self", "first_seen_at", "last_seen_at"],
    loose: ["linked_at", "key_kind", "display_name", "name_source", "handle", "is_self", "first_seen_at", "last_seen_at"],
  },
  // A group chat dropped or brought back (People.dropGroup).
  conversation: { key: ["id"], columns: ["dropped_at"], loose: [], updateOnly: true },
  // Someone taken out of a group chat or put back (People.removeFromGroup).
  conversation_member: { key: ["conversation_id", "account_id"], columns: ["removed_at"], loose: [], updateOnly: true },
  // Someone unlinked from a group chat, or linked through it again (People.unlinkFromGroup).
  group_unlink: { key: ["person_id", "conversation_id"], columns: ["unlinked_at"], loose: ["unlinked_at"] },
  // A catch-up added, changed or deleted (People.addCatchUp), and who was at it.
  // Rows logged before migration 61 also say by_call (1 for one by call), which an undo never puts back (their summaries,
  // written when they were made, still say "by call").
  catch_up: { key: ["id"], columns: ["day", "time", "hours", "note", "others", "trip_last_day", "trip_end_time", "trip_private_from", "trip_private_to", "time_basis", "time_source", "created_at"], loose: [] },
  catch_up_person: { key: ["catch_up_id", "person_id"], columns: ["involvement"], loose: [] },
  // Two calls that were one, merged (doubleCalls.ts): the row that went and the one that took its length, whole, and the
  // id the call is also kept under. The only edit of the calls themselves: imports write them outside any changeset.
  call: {
    key: ["id"],
    columns: ["platform", "platform_call_id", "import_person_id", "at", "duration_seconds", "direction", "answered", "service", "others", "message_id", "elapsed_ended_at", "first_source_id", "last_source_id", "raw_json"],
    loose: ["last_source_id"],
  },
  call_copy: { key: ["platform", "copy_id"], columns: ["platform_call_id", "source_id"], loose: [] },
  // A call's length given or taken away (calls.ts, setCallLength).
  call_length: { key: ["message_id"], columns: ["seconds", "set_at"], loose: ["set_at"] },
  // A call the captain logged, changed or deleted (People.addCall): one row for each person on it.
  manual_call: { key: ["id"], columns: ["call_group", "person_id", "account_id", "at", "duration_seconds", "app", "note", "others", "involvement", "time_basis", "time_source", "untimed", "day", "created_at"], loose: [] },
  // A note given to an imported call, changed or taken away (calls.ts, setCallNote): a call record, or one in no chat.
  call_note: { key: ["id"], columns: ["message_id", "platform", "platform_call_id", "note", "set_at"], loose: ["set_at"] },
  // Whether an imported call was answered, as the captain says, set or set back (calls.ts, setCallAnswered).
  call_answered: { key: ["id"], columns: ["message_id", "platform", "platform_call_id", "answered", "set_at"], loose: ["set_at"] },
  // A draft moved by a merge or deleted with its person. Drafts are saved as the captain types (drafts.ts), outside any
  // changeset, so an undo puts one back where it can.
  draft: { key: ["id"], columns: ["person_id", "text", "created_at", "updated_at"], loose: ["updated_at"], lenient: true },
  // A pair said to be different people, or taken back; the rest of a proposal is worked out again by the rules.
  merge_proposal: {
    key: ["id"],
    columns: ["left_key", "right_key", "rule", "tier", "evidence_json", "status", "created_at", "decided_at"],
    loose: [],
    lenient: true,
  },
};
