// Accounts the captain adds by hand: `npm run archive -- person account-add` and the agents' friend_map_account_add
// (cli/people.ts, agents.ts), so a call he had with someone on an app whose account no import has brought yet (a
// friend met on Discord, before a Discord export) is logged on the exact person and their account there, as every
// logged call is (callLogging.ts). Added only on his word, one changeset, which `changes undo` takes back.
//
// It is an import person like any other (one account on one platform, linked to the person by the captain, so the
// rules never move it), with what he gave as its handle and its name a stand-in (name_source "none"), so the first
// import that brings the same account gives it its own name. A phone number (phone, iMessage) is kept under the key
// the phone's own imports use, its E.164 form, so the call history's calls with that number land on this account;
// any other platform's imports key by an id he does not know, so a hand-added one is kept under a key of its own
// (captain:<handle>), and the account an import brings later is joined to the person by the rules or by him. Only a
// platform that carries calls (CALL_PLATFORMS) takes one: that is what they are for.

import { type Db, InvalidInputError, NotFoundError, transaction } from "life-archive/sdk/server.ts";
import { CALL_PLATFORMS, callPlatformName } from "../calls.ts";
import { isPhone, normalizeHandle } from "./names.ts";
import { callPlatform } from "./callLogging.ts";
import type { People } from "./people.ts";

/** An account as given: whose (a person number), on which platform (as named: discord, FaceTime, WhatsApp), and its handle (a number, an email or a username). */
export interface HandAccountInput {
  personId: number;
  platform: string;
  handle: string;
}

/** The account platform `name` names (FaceTime's is iMessage's), refusing one that carries no calls. */
export function accountPlatform(name: string, said = "platform"): string {
  const key = callPlatform(name);
  const platform = key === "facetime" ? "imessage" : key;
  if (platform === null || !CALL_PLATFORMS.includes(platform)) {
    throw new InvalidInputError(`${said} ${name} is not a platform an account is added on: one of ${CALL_PLATFORMS.join(", ")} (facetime for imessage)`);
  }
  return platform;
}

/** The key and handle a hand-added account on `platform` is kept under, from the handle as given. */
function keyed(platform: string, given: string): { key: string; handle: string } {
  const handle = normalizeHandle(given);
  if (handle === "") throw new InvalidInputError("give the account's handle: a phone number, an email or a username");
  if (platform === "phone" && !isPhone(handle)) throw new InvalidInputError(`a phone account is a phone number (+61 491 570 006), not ${given.trim()}`);
  if (platform === "imessage" && !isPhone(handle) && !handle.includes("@")) throw new InvalidInputError(`an iMessage account is a phone number or an email, not ${given.trim()}`);
  return platform === "phone" || platform === "imessage" ? { key: handle, handle } : { key: `captain:${handle.toLowerCase()}`, handle };
}

/**
 * Adds an account on `input.platform` with `input.handle` to person `input.personId`, linked by the captain (People's
 * link: they are marked edited, and the rules worked out again for them). Refuses the captain himself, and an account
 * already here (the same key, or the same handle on that platform), naming whose it is, so it is linked (`person
 * link`) rather than made twice. Returns its number.
 */
export function addAccount(db: Db, people: People, input: HandAccountInput): number {
  const person = db.prepare("SELECT id, is_self FROM person WHERE id = ?").get(input.personId) as { id: number; is_self: number } | undefined;
  if (!Number.isSafeInteger(input.personId) || !person) throw new NotFoundError(`no person ${input.personId}`);
  if (person.is_self) throw new InvalidInputError("that is you: your own accounts come from the imports");
  const platform = accountPlatform(input.platform);
  const { key, handle } = keyed(platform, input.handle);
  const here = db
    .prepare(
      `SELECT a.id, a.person_id, p.name FROM import_person a LEFT JOIN person p ON p.id = a.person_id
       WHERE a.platform = ? AND (a.key = ? OR lower(a.handle) = lower(?)) ORDER BY a.id LIMIT 1`,
    )
    .get(platform, key, handle) as { id: number; person_id: number | null; name: string | null } | undefined;
  if (here) {
    const whose = here.person_id === input.personId ? "theirs already" : here.person_id === null ? "nobody's" : `${here.name} (#${here.person_id})'s`;
    throw new InvalidInputError(
      `that ${callPlatformName(platform)} account is here already: account ${here.id}, ${whose}` +
        (here.person_id === input.personId ? "" : `; if it is theirs, link it instead (npm run archive -- person link ${here.id} ${input.personId})`),
    );
  }
  return transaction(db, () => {
    const id = Number(db
      .prepare("INSERT INTO import_person (platform, key, key_kind, display_name, name_source, handle) VALUES (?, ?, 'id', ?, 'none', ?)")
      .run(platform, key, handle, handle).lastInsertRowid);
    people.link(id, input.personId);
    return id;
  });
}
