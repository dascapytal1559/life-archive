// Friend map's own kinds of event (events.ts), as the core's host checks what one of its connectors writes
// (validateEvent, given friend map's kinds): for made-up events of each kind, good ones (each word of each of its lists
// among them) passed, and one bad in each way a check can refuse, refused in its words; and its send command, as a live
// connector of its checks what the host asks of it (validateCommand, given the bridge's commands). The words reach an
// import's log and a send's answer; they are those the core's contract said of these kinds and of `send` before they
// moved here. Nobody's: the events are made up.

import { describe, expect, it } from "vitest";
import { validateCommand, validateEvent } from "life-archive/sdk/testing.ts";
import { ATTACHMENT_TYPES, BRIDGE_COMMANDS, CALL_SERVICES, FRIEND_MAP_KINDS, MESSAGE_TYPES, type FriendMapEvent } from "./events.ts";

type Event = Record<string, unknown>;

const SHA = "a".repeat(64);
const AT = Date.parse("2026-03-06T08:00:00Z");

/** Each kind's good events: the fewest fields, every field, and each word of each of its lists. */
const GOOD: { readonly [K in FriendMapEvent["kind"]]: Event[] } = {
  account: [
    { kind: "account", key: "Ada Sample", keyKind: "name", displayName: "" },
    { kind: "account", key: "+61491570006", keyKind: "id", displayName: "Ada Sample", nameSource: "addressBook", handle: "+61491570006", isSelf: false, fallback: true },
  ],
  conversation: [
    { kind: "conversation", id: "c1", type: "direct", members: [] },
    { kind: "conversation", id: "c2", type: "group", title: "", members: ["Riley Self", "Ada Sample"], marketplace: true, selfOnly: false, fallback: true },
  ],
  message: [
    { kind: "message", id: "m1", idKind: "platform", conversation: "c1", sender: null, isFromSelf: false, sentAt: AT, type: "system", raw: null },
    {
      kind: "message", id: "m2", idKind: "synthetic", conversation: "c1", sender: "Ada Sample", isFromSelf: true, sentAt: 0, type: "call",
      text: "", unsent: false, editedAt: AT, replyTo: "m1", callSeconds: 0, fallback: true, raw: { made: "up" },
    },
    ...MESSAGE_TYPES.map((type) => ({ kind: "message", id: `m-${type}`, idKind: "platform", conversation: "c1", sender: "Ada Sample", isFromSelf: false, sentAt: AT, type, text: "made-up words", raw: {} })),
  ],
  reaction: [
    { kind: "reaction", message: "m1", actor: "Ada Sample", emoji: "+" },
    { kind: "reaction", message: "m1", actor: "Ada Sample", emoji: "+", addedAt: AT },
  ],
  attachment: [
    { kind: "attachment", message: "m1", ordinal: 0, type: "file" },
    { kind: "attachment", message: "m1", ordinal: 1, type: "image", filename: "a.jpg", mime: "image/jpeg", platformAttachmentId: "p1", stored: { sha256: SHA, size: 0, path: "whatsapp/live/aa/a.jpg" } },
    { kind: "attachment", message: "m1", ordinal: 2, type: "video", inPlace: { sha256: SHA, size: 12, path: "/made/up/export/a.mp4" } },
    ...ATTACHMENT_TYPES.map((type, ordinal) => ({ kind: "attachment", message: "m2", ordinal, type })),
  ],
  call: [
    { kind: "call", id: "k1", with: "Ada Sample", at: AT, direction: "incoming", answered: false, service: "phone", raw: null },
    { kind: "call", id: "k2", with: "Ada Sample", alsoWith: ["Bruno Example"], others: 2, at: AT, durationSeconds: 0, direction: "outgoing", answered: true, service: "video", raw: {} },
    ...CALL_SERVICES.map((service) => ({ kind: "call", id: `k-${service}`, with: "Ada Sample", at: AT, direction: "incoming", answered: true, service, raw: {} })),
  ],
  "chat-call": [
    { kind: "chat-call", id: "100", conversation: "200", initiator: "300", at: AT, participants: ["300", "400"] },
    { kind: "chat-call", id: "100", conversation: "200", initiator: "300", at: AT, endedAt: AT + 1000, chatType: "group", participants: ["300", "400"] },
  ],
  "voice-session": [
    { kind: "voice-session", id: "500:2026-03-06T10:00:00.000", connection: "500", at: AT, endedAt: AT },
    { kind: "voice-session", id: "500:2026-03-06T10:00:00.000", connection: "500", channel: "600", chatType: "server", at: AT, endedAt: AT + 1000 },
  ],
  coverage: [
    { kind: "coverage", from: AT, to: AT },
    { kind: "coverage", conversation: "c1", from: 0, to: AT },
  ],
  edit: [
    { kind: "edit", message: "m1", text: "", editedAt: AT },
    { kind: "edit", message: "m1", text: "made-up words", editedAt: 0 },
  ],
};

/** Each kind's bad events, each with its refusal: one of its good ones, with one field wrong in each way its check can refuse. */
const BAD: { readonly [K in FriendMapEvent["kind"]]: ReadonlyArray<readonly [Event, string]> } = (() => {
  const wrong = (good: Event, change: Event, without: string[] = []): Event => {
    const event: Event = { ...good, ...change };
    for (const key of without) delete event[key];
    return event;
  };
  const [account, conversation, message, reaction, attachment, call, coverage, edit] = [
    GOOD.account[1]!, GOOD.conversation[1]!, GOOD.message[1]!, GOOD.reaction[1]!, GOOD.attachment[0]!, GOOD.call[1]!, GOOD.coverage[1]!, GOOD.edit[1]!,
  ];
  return {
    account: [
      [wrong(account, {}, ["key"]), "(account) key must be a non-empty string"],
      [wrong(account, { key: "" }), "(account) key must be a non-empty string"],
      [wrong(account, { keyKind: "handle" }), "(account) keyKind must be one of id, name"],
      [wrong(account, { displayName: 5 }), "(account) displayName must be a string"],
      [wrong(account, { nameSource: "" }), "(account) nameSource must be a non-empty string"],
      [wrong(account, { handle: 5 }), "(account) handle must be a non-empty string"],
      [wrong(account, { isSelf: "yes" }), "(account) isSelf must be true or false"],
      [wrong(account, { fallback: 1 }), "(account) fallback must be true or false"],
    ],
    conversation: [
      [wrong(conversation, {}, ["id"]), "(conversation) id must be a non-empty string"],
      [wrong(conversation, { type: "channel" }), "(conversation) type must be one of direct, group"],
      [wrong(conversation, { title: 5 }), "(conversation) title must be a string"],
      [wrong(conversation, { members: "Ada Sample" }), "(conversation) members must be a list of account keys"],
      [wrong(conversation, { members: ["Ada Sample", ""] }), "(conversation) members must be a list of account keys"],
      [wrong(conversation, { members: [5] }), "(conversation) members must be a list of account keys"],
      [wrong(conversation, {}, ["members"]), "(conversation) members must be a list of account keys"],
      [wrong(conversation, { marketplace: "yes" }), "(conversation) marketplace must be true or false"],
      [wrong(conversation, { selfOnly: 1 }), "(conversation) selfOnly must be true or false"],
      [wrong(conversation, { fallback: null }), "(conversation) fallback must be true or false"],
    ],
    message: [
      [wrong(message, { id: "" }), "(message) id must be a non-empty string"],
      [wrong(message, { idKind: "derived" }), "(message) idKind must be one of platform, synthetic"],
      [wrong(message, {}, ["conversation"]), "(message) conversation must be a non-empty string"],
      [wrong(message, { sender: 5 }), "(message) sender must be a non-empty string"],
      [wrong(message, { sender: "" }), "(message) sender must be a non-empty string"],
      [wrong(message, {}, ["sender"]), "(message) sender must be a non-empty string"],
      [wrong(message, { isFromSelf: "no" }), "(message) isFromSelf must be true or false"],
      [wrong(message, { sentAt: 1.5 }), "(message) sentAt must be milliseconds since the epoch"],
      [wrong(message, { sentAt: "2026-03-06" }), "(message) sentAt must be milliseconds since the epoch"],
      [wrong(message, { type: "poll" }), "(message) type must be one of text, media, link, sticker, call, location, contact, system, other"],
      [wrong(message, { text: 5 }), "(message) text must be a string"],
      [wrong(message, { unsent: 1 }), "(message) unsent must be true or false"],
      [wrong(message, { editedAt: Number.MAX_VALUE }), "(message) editedAt must be milliseconds since the epoch"],
      [wrong(message, { replyTo: "" }), "(message) replyTo must be a non-empty string"],
      [wrong(message, { callSeconds: -1 }), "(message) callSeconds must be a whole number"],
      [wrong(message, { callSeconds: 2.5 }), "(message) callSeconds must be a whole number"],
      [wrong(message, { fallback: "yes" }), "(message) fallback must be true or false"],
      [wrong(message, {}, ["raw"]), "(message) raw is missing"],
    ],
    reaction: [
      [wrong(reaction, {}, ["message"]), "(reaction) message must be a non-empty string"],
      [wrong(reaction, { actor: "" }), "(reaction) actor must be a non-empty string"],
      [wrong(reaction, { emoji: "" }), "(reaction) emoji must be a non-empty string"],
      [wrong(reaction, { emoji: 5 }), "(reaction) emoji must be a non-empty string"],
      [wrong(reaction, { addedAt: 1.5 }), "(reaction) addedAt must be milliseconds since the epoch"],
    ],
    attachment: [
      [wrong(attachment, { message: "" }), "(attachment) message must be a non-empty string"],
      [wrong(attachment, { ordinal: -1 }), "(attachment) ordinal must be a whole number"],
      [wrong(attachment, {}, ["ordinal"]), "(attachment) ordinal must be a whole number"],
      [wrong(attachment, { type: "pdf" }), "(attachment) type must be one of image, video, audio, gif, sticker, file"],
      [wrong(attachment, { filename: "" }), "(attachment) filename must be a non-empty string"],
      [wrong(attachment, { mime: 5 }), "(attachment) mime must be a non-empty string"],
      [wrong(attachment, { platformAttachmentId: "" }), "(attachment) platformAttachmentId must be a non-empty string"],
      [wrong(attachment, { stored: [] }), "(attachment) stored must be an object"],
      [wrong(attachment, { stored: "whatsapp/live/aa/a.jpg" }), "(attachment) stored must be an object"],
      [wrong(attachment, { stored: { sha256: "ABC", size: 0, path: "a.jpg" } }), "(attachment) stored.sha256 must be a sha256 hex digest"],
      [wrong(attachment, { stored: { sha256: SHA, size: 0, path: "/made/up/a.jpg" } }), "(attachment) stored.path must be a path inside the media folder"],
      [wrong(attachment, { stored: { sha256: SHA, size: 0, path: "whatsapp/../a.jpg" } }), "(attachment) stored.path must be a path inside the media folder"],
      [wrong(attachment, { stored: { sha256: SHA, size: 0 } }), "(attachment) stored.path must be a path inside the media folder"],
      [wrong(attachment, { stored: { sha256: SHA, path: "a.jpg" } }), "(attachment) size must be a whole number"],
      [wrong(attachment, { inPlace: null }), "(attachment) inPlace must be an object"],
      [wrong(attachment, { inPlace: { sha256: SHA, size: 0, path: "/made/up/a.jpg" }, stored: { sha256: SHA, size: 0, path: "a.jpg" } }), "(attachment) an attachment is stored or in place, not both"],
      [wrong(attachment, { inPlace: { sha256: SHA.toUpperCase(), size: 0, path: "/made/up/a.jpg" } }), "(attachment) inPlace.sha256 must be a sha256 hex digest"],
      [wrong(attachment, { inPlace: { sha256: SHA, size: 0, path: "made/up/a.jpg" } }), "(attachment) inPlace.path must be an absolute path"],
      [wrong(attachment, { inPlace: { sha256: SHA, size: -1, path: "/made/up/a.jpg" } }), "(attachment) size must be a whole number"],
    ],
    call: [
      [wrong(call, {}, ["id"]), "(call) id must be a non-empty string"],
      [wrong(call, { with: "" }), "(call) with must be a non-empty string"],
      [wrong(call, { alsoWith: "Bruno Example" }), "(call) alsoWith must be a list of account keys"],
      [wrong(call, { alsoWith: ["Bruno Example", ""] }), "(call) alsoWith must be a list of account keys"],
      [wrong(call, { alsoWith: ["Ada Sample"] }), "(call) alsoWith must name each account once, and not with's"],
      [wrong(call, { alsoWith: ["Bruno Example", "Bruno Example"] }), "(call) alsoWith must name each account once, and not with's"],
      [wrong(call, { others: -1 }), "(call) others must be a whole number"],
      [wrong(call, {}, ["at"]), "(call) at must be milliseconds since the epoch"],
      [wrong(call, { durationSeconds: 1.5 }), "(call) durationSeconds must be a whole number"],
      [wrong(call, { direction: "missed" }), "(call) direction must be one of incoming, outgoing"],
      [wrong(call, { answered: "yes" }), "(call) answered must be true or false"],
      [wrong(call, { service: "carrier-pigeon" }), "(call) service must be one of phone, facetime-audio, facetime-video, voice, video"],
      [wrong(call, {}, ["raw"]), "(call) raw is missing"],
    ],
    "chat-call": [
      [wrong(GOOD["chat-call"][0], { endedAt: AT - 1 }), "(chat-call) endedAt must not be before at"],
      [wrong(GOOD["chat-call"][0], { participants: ["300", "300"] }), "(chat-call) participants must name each account once"],
    ],
    "voice-session": [
      [wrong(GOOD["voice-session"][0], { endedAt: AT - 1 }), "(voice-session) endedAt must not be before at"],
      [wrong(GOOD["voice-session"][0], { chatType: "stage" }), "(voice-session) chatType must be one of direct, group, server"],
    ],
    coverage: [
      [wrong(coverage, { conversation: "" }), "(coverage) conversation must be a non-empty string"],
      [wrong(coverage, {}, ["from"]), "(coverage) from must be milliseconds since the epoch"],
      [wrong(coverage, { to: "2026-03-06" }), "(coverage) to must be milliseconds since the epoch"],
      [wrong(coverage, { from: AT, to: 0 }), "(coverage) from must not be after to"],
    ],
    edit: [
      [wrong(edit, {}, ["message"]), "(edit) message must be a non-empty string"],
      [wrong(edit, { text: 5 }), "(edit) text must be a string"],
      [wrong(edit, { editedAt: null }), "(edit) editedAt must be milliseconds since the epoch"],
    ],
  };
})();

describe("friend map's own kinds of event", () => {
  it("are the kinds its connectors write, each with its check", () => {
    expect(Object.keys(FRIEND_MAP_KINDS).sort()).toEqual(Object.keys(GOOD).sort());
  });

  it("pass each good event, and refuse each bad one in its words", () => {
    for (const kind of Object.keys(GOOD) as Array<FriendMapEvent["kind"]>) {
      for (const event of GOOD[kind]) expect(validateEvent(event, FRIEND_MAP_KINDS), JSON.stringify(event)).toEqual({ event });
      for (const [event, words] of BAD[kind]) expect(validateEvent(event, FRIEND_MAP_KINDS), JSON.stringify(event)).toEqual({ error: words });
    }
  });

  it("are another module's connector's to write as no kind at all", () => {
    expect(validateEvent(GOOD.message[0]!)).toEqual({ error: "has an unknown kind" });
  });
});

describe("the send command", () => {
  const send = { command: "send", request: "r1", conversation: "c1", text: "made-up words" };

  it("is the one command a live connector of friend map's answers", () => {
    expect(Object.keys(BRIDGE_COMMANDS)).toEqual(["send"]);
    expect(validateCommand(send, BRIDGE_COMMANDS)).toEqual({ command: send });
  });

  it("is refused in its words, naming the field wrong and never quoting a value", () => {
    const refused: Array<[Event, string]> = [
      [{ ...send, text: "" }, "(send) text must be a non-empty string"],
      [{ ...send, text: 5 }, "(send) text must be a non-empty string"],
      [{ ...send, request: undefined }, "(send) request must be a non-empty string"],
      [{ ...send, conversation: "" }, "(send) conversation must be a non-empty string"],
      [{ ...send, command: "typing" }, "has an unknown command"],
    ];
    for (const [command, words] of refused) {
      const result = validateCommand(command, BRIDGE_COMMANDS);
      expect(result, JSON.stringify(command)).toEqual({ error: words });
      expect(JSON.stringify(result)).not.toContain("made-up words");
    }
  });
});
