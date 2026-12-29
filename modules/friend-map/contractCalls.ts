// The contract's calls (contract.ts, of which this is a part, re-exported from it whole): a person's calls, the
// Calls table's, a call you log yourself and what changes one. One copy, as the rest of the contract is.

import type { GroupPerson } from "./contract.ts";

/**
 * A call with someone whose length is known, for their panel: when, how long, which way, and over what. From the
 * phone's call history, another app's call with several people made in no chat (a WhatsApp three-way call), another
 * app's call record in a one-to-one chat (Messenger, Instagram, or any you gave a length), or one you
 * logged yourself (Add event's Call: `manual`).
 */
export interface PersonCall {
  /**
   * The call in no chat (call.id: the phone's, or one row of an app's with several people); for another app's in a
   * chat, its call record (message.id), as messageId says; for one logged, manual_call.id.
   */
  id: number;
  /**
   * "phone" for the phone's call history (phone and FaceTime calls), else the app ("messenger", "instagram",
   * "whatsapp"); for one logged, its account's platform, or on no account the app you said it was on (a ManualCallApp).
   */
  platform: string;
  /** Another app's call record, which is a message in the chat as well (so the chat has it already); else null. */
  messageId: number | null;
  /** You logged it yourself (manual_call): it says neither which way nor over what service. */
  manual: boolean;
  /**
   * The account the call was with (one of the person's: on platform "phone", the app's in the chat, or the one you
   * logged it on); null for one logged on no account.
   */
  accountId: number | null;
  /** When it started, ms since the epoch. */
  at: number;
  /** How long it was connected; 0 for one never answered. */
  durationSeconds: number;
  /** Null for one logged. */
  direction: "incoming" | "outgoing" | null;
  /** Connected: picked up when it came in, or answered at the other end (or by voicemail) when it went out. One logged was. */
  answered: boolean;
  /**
   * Over what: the phone's "phone", "facetime-audio" or "facetime-video"; an app's in no chat "voice" or "video"; null
   * for another app's in a chat and one logged.
   */
  service: "phone" | "facetime-audio" | "facetime-video" | "voice" | "video" | null;
  /**
   * For a call with several people (one logged, or an app's in no chat), its call group, which every row of it shares:
   * for one logged, the number of its first logged call; for an app's, minus its first row's number (call.id), so the
   * two never meet. Else null.
   */
  group: number | null;
  /**
   * How many people were on it, you aside: 1, or for one with several, how many (each counts a share of its
   * time), its unnamed `others` among them.
   */
  people: number;
  /** How many of them its source could not name (an app's call in no chat with people it knows no account of), or you did not (one you logged); else 0. */
  others: number;
  /** Your note on it (CallRef says where it is kept); empty for none. */
  note: string;
  /** How involved they were on it (InvolvedPerson): one you logged as you said, every imported one 100. */
  involvement: number;
  /** One you logged with no time: `at` is its date's midnight, and it is on its day with no time. Left out otherwise. */
  untimed?: boolean;
}

/**
 * Which call a note or a length is for, whatever its source: a call in no chat (`call`: call.id, any row of it, the
 * phone's or an app's with several people), another app's call record in a chat (`record`: message.id), or one
 * you logged (`logged`: manual_call.id, any of its group).
 */
export type CallRef = { kind: "call" | "record" | "logged"; id: number };

/**
 * One call as listCalls lists them (GET /api/archive/calls; calls.ts listCalls): every call with anyone, from every
 * source, as one row however many were on it, newest first. Its note is your own, content as a hangout's note is.
 */
export interface ListedCall {
  /** Which call it is, for its note and length (and a logged call's id, to change it). */
  ref: CallRef;
  /** When it started, ms since the epoch. */
  at: number;
  /** As PersonCall's: "phone" for the phone's call history, else the app; one logged, its account's platform or app. */
  platform: string;
  /** As PersonCall's: over what, for a call in no chat; null for a call record and one logged. */
  service: PersonCall["service"];
  /**
   * Where it comes from: the phone's call history (`history`), an app's calls list (`app`: a WhatsApp three-way call),
   * a call record in a one-to-one chat (`record`), or you (`logged`).
   */
  source: "history" | "app" | "record" | "logged";
  /** Null for one logged. */
  direction: PersonCall["direction"];
  /**
   * Connected, as PersonCall's; null when not known (its source says neither how long nor whether, a WeChat call
   * compressed). Your answer when you set one (answeredSet), else its source's.
   */
  answered: boolean | null;
  /** Whether `answered` is yours (call_answered), not its source's; never for one logged. */
  answeredSet: boolean;
  /** What its source says, whatever you set: as `answered`. One logged was answered. */
  sourceAnswered: boolean | null;
  /** How long it was connected (0 for one never answered); null when not known. */
  durationSeconds: number | null;
  /** Time from the call notice to its end, when the source supplies it. */
  elapsedSeconds?: number;
  /**
   * Whose its length is: its source's (`source`), yours for a call record that had none (`given`,
   * call_length), or one you logged (`logged`); null when not known.
   */
  length: "source" | "given" | "logged" | null;
  /** Whether you may set or change its length here: a call record in a one-to-one chat without its app's, and one logged. */
  lengthEditable: boolean;
  /** Everyone on it its source names, by person id (never you), each once. */
  people: number[];
  /** How many more were on it, whom its source could not name. */
  others: number;
  note: string;
  /** How involved anyone on it below 100 was, by person id (InvolvedPerson); left out when everyone was at 100. */
  involvement?: Record<number, number>;
}

/** Whether an imported call was answered, as you set it (Events' Calls table, the chat's No answer; null in `answered`: not known). */
export type CallAnswer = "answered" | "missed" | "unknown";

/**
 * An imported call's answer set (PUT /api/archive/call-answered): whether it was answered now (null: not known), whether
 * that is yours (false once set back to what its source says), and the changeset that did it (null when
 * nothing changed).
 */
export interface CallAnsweredSaved {
  call: CallRef;
  answered: boolean | null;
  answeredSet: boolean;
  changeset: number | null;
}

/** A call's note set or taken away (empty), and the changeset that did it (null when nothing changed). */
export interface CallNoteSaved {
  call: CallRef;
  note: string;
  changeset: number | null;
}

/** The apps a call you log on no account may be on (manual_call.app), for someone with no account on that app that carries calls. */
export const MANUAL_CALL_APPS = ["phone", "facetime", "whatsapp", "messenger", "instagram", "signal", "telegram", "wechat", "discord", "other"] as const;
export type ManualCallApp = (typeof MANUAL_CALL_APPS)[number];

/**
 * A call you log yourself (Add event's Call), with one or more people: who was on it, each on one of their
 * accounts, the local date and time it started (no later than today), and how long it lasted in whole minutes.
 */
export interface ManualCallInput {
  /** Everyone on it, each once: a group call has several, kept as one logged call each (a call group). */
  people: CallPersonInput[];
  /** YYYY-MM-DD. */
  day: string;
  /** HH:MM, local time. */
  time: string;
  minutes: number;
  /** A note, if you like: one for the whole call; empty for none. */
  note: string;
}

/** Someone on a call you log, and what it was on with them. */
export interface CallPersonInput {
  personId: number;
  /**
   * One of their accounts that carries calls (CALL_PLATFORMS in calls.ts): the call is on its platform, and goes with
   * it when it moves to someone else. Null for someone with none on the app it was on (`app`; someone you met on Discord
   * with no Discord account in the archive yet), whatever accounts they have elsewhere.
   */
  accountId: number | null;
  /** On no account (accountId null), the app; else null. */
  app: ManualCallApp | null;
  /** How involved they were (InvolvedPerson), 0 to 100; left out: 100 when put on it, as they were when changed. */
  involvement?: number;
}

/** A call you logged, as Add event's Call changes it: when, how long, and everyone on it. */
export interface LoggedCall {
  /** When it started, ms since the epoch. */
  at: number;
  /** Logged with no time: `at` is its date's midnight, and it is on its day with no time. Left out otherwise. */
  untimed?: boolean;
  durationSeconds: number;
  note: string;
  /** Everyone on it, in the order they were added (a person once even if two of theirs were since merged). */
  people: LoggedCallPerson[];
}

/** Someone on a logged call: their logged call of it, and the account it was on with them. */
export interface LoggedCallPerson {
  /** Their logged call (manual_call.id), which their chat shows. */
  callId: number;
  person: GroupPerson;
  /** The account it was on; null for none. */
  accountId: number | null;
  /** Its account's platform, or on no account the app (a ManualCallApp). */
  platform: string;
  /** How involved they were on it (InvolvedPerson). */
  involvement: number;
}

/** A logged call added, changed or deleted (null), as the person's calls list it, and the changeset that did it. */
export interface ManualCallSaved {
  call: PersonCall | null;
  changeset: number | null;
}
