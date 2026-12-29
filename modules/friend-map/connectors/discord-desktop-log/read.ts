// Discord desktop's own log (logs/renderer_js.log in its application data, and renderer_js.old.log, the one before it),
// read where it lies for one thing: when this Mac was connected to voice, from when to when, and in which channel. The
// rest of the log (addresses, other people's ids) is passed over: a line counts only when it is one of these:
//
//   [2026-10-12 14:54:09.412] [info]  [RTCConnection(<id>, default)] RTC connection state: ... => RTC_CONNECTED
//   [...] [RTCConnection(<id>, default)] RTC connection state: RTC_CONNECTED => ...      the connection dropped
//   [...] [RTCConnection(<id>, default)] Updating channel: <channel>(<Discord's channel type>)
//   [...] [RTCConnection(<id>, default)] Destroy RTCConnection                           he left
//   [...] [RTCControlSocket(default)] Heartbeat ACK received                             still there (every few seconds)
//
// `<id>` is the server's id in a server's channel, and the chat's own in a call in a chat. A stream he watches or shows
// has a connection of its own (`(<id>, stream)`), which is not his being in the channel. The times are this Mac's own
// clock's, with no zone, so a session is read in the zone the Mac is in when it is imported: every 15 minutes, so the
// one it was in. A session's id is therefore its connection and its start as the log writes it, the same in any zone.
//
// One connection at a time, as Discord has it. A drop that comes back within JOIN_MS is one session; a log that goes
// quiet (the Mac asleep, Discord quit or crashed) ends it at its last sign of life; one still on, or ended too lately
// to know it is not coming back, is left for a later import; and one too short to be anything is left out. A session
// whose log named no channel is of the kind the same connection's others are.

import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Connector, HistoryOptions } from "life-archive/sdk/connector.ts";
import type { FriendMapEvent, VoiceSessionEvent } from "../../events.ts";
import { manifest } from "./manifest.ts";

export const discordDesktopLog: Connector<FriendMapEvent> = { manifest, history: readDiscordDesktopLog };

/** The log before, then the log now: Discord moves one to the other as it starts. */
const LOGS = ["renderer_js.old.log", "renderer_js.log"];
/** A connection lost and back within this is one session. */
const JOIN_MS = 2 * 60_000;
/** With no sign of life for this long, a session ended at the last one. */
const QUIET_MS = 5 * 60_000;
/** A session shorter than this is a slip. */
const SHORTEST_MS = 10_000;

const LINE = /^\[(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d\.\d{3})\] \[\w+\]\s+\[RTC(?:Connection\((\d{1,20}), default\)|ControlSocket\(default\))\] (.*)$/;
const CHANNEL = /^Updating channel: (\d{1,20})\((\d+)\)/;
const STATE = "RTC connection state: ";
/** Discord's channel types: 1 a direct chat, 3 a group chat; any other a server's. */
const CHAT_TYPES: Record<string, VoiceSessionEvent["chatType"]> = { "1": "direct", "3": "group" };

export interface VoiceSessions {
  /** Each that has ended for good, oldest first. */
  ended: Omit<VoiceSessionEvent, "kind">[];
  /** Those still on, or only just ended. */
  open: number;
  short: number;
}

/** Every voice session the logs folder `folder` holds, as it stood at `now`. */
export async function voiceSessions(folder: string, now = Date.now()): Promise<VoiceSessions> {
  const files = LOGS.map((name) => join(folder, name)).filter((file) => existsSync(file));
  if (files.length === 0) throw new Error("there is no Discord desktop log in that folder");
  type Session = VoiceSessionEvent & { down: boolean };
  const sessions: Session[] = [];
  let on: Session | null = null;
  let channel: { connection: string; id: string; type: string } | null = null;
  let lines = 0;
  let states = 0;
  const put = (session: Session, { id, type }: { id: string; type: string }) => {
    session.channel = id;
    session.chatType = CHAT_TYPES[type] ?? "server";
  };
  const start = (connection: string, stamp: string, at: number): void => {
    on = { kind: "voice-session", id: `${connection}:${stamp}`, connection, at, endedAt: at, down: false };
    if (channel?.connection === connection) put(on, channel);
    sessions.push(on);
  };
  for (const file of files) {
    for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity })) {
      const found = LINE.exec(line);
      if (!found) continue;
      const [, day, time, connection, said] = found;
      const stamp = `${day}T${time}`;
      const at = new Date(stamp).getTime();
      const last = on as Session | null;
      if (last && at - last.endedAt > QUIET_MS) on = null;
      const here = on as Session | null;
      if (connection === undefined) {
        if (here && !here.down && said === "Heartbeat ACK received") here.endedAt = at;
        continue;
      }
      lines++;
      const same = here?.connection === connection ? here : null;
      const moved = CHANNEL.exec(said);
      if (moved) {
        channel = { connection, id: moved[1], type: moved[2] };
        if (!same) continue;
        if (same.channel === undefined || same.channel === moved[1]) put(same, channel);
        else if (!same.down) {
          same.endedAt = at;
          start(connection, stamp, at);
        }
      } else if (said.startsWith(STATE)) {
        states++;
        if (said.endsWith("=> RTC_CONNECTED")) {
          if (same && (!same.down || at - same.endedAt <= JOIN_MS)) Object.assign(same, { down: false, endedAt: at });
          else start(connection, stamp, at);
        } else if (same && said.startsWith(`${STATE}RTC_CONNECTED `)) Object.assign(same, { down: true, endedAt: at });
      } else if (same && said === "Destroy RTCConnection") {
        if (!same.down) same.endedAt = at;
        on = null;
      }
    }
  }
  if (lines > 0 && states === 0) throw new Error("Discord's log no longer says when a voice connection changes as it did, so no session can be read from it");
  const joined: Session[] = [];
  for (const session of sessions) {
    const before = joined.at(-1);
    const sameChannel = before && (before.channel === session.channel || before.channel === undefined || session.channel === undefined);
    if (before && sameChannel && before.connection === session.connection && session.at - before.endedAt <= JOIN_MS) {
      before.endedAt = session.endedAt;
      if (before.channel === undefined && session.channel !== undefined) Object.assign(before, { channel: session.channel, chatType: session.chatType });
    } else joined.push(session);
  }
  // A connection is to the same server or chat each time: one whose log said no channel is known by the others.
  const kinds = new Map(joined.flatMap((session) => (session.chatType === undefined ? [] : [[session.connection, session.chatType] as const])));
  for (const session of joined) if (session.chatType === undefined && kinds.has(session.connection)) session.chatType = kinds.get(session.connection);
  const stillOn = on as Session | null;
  // Each has ended for good: `on` is the last of `sessions`, so it is in the last of `joined`.
  const over = (session: Session) => now - session.endedAt > (stillOn && session === joined.at(-1) ? QUIET_MS : JOIN_MS);
  const done = joined.filter(over);
  const long = done.filter((session) => session.endedAt - session.at >= SHORTEST_MS);
  return {
    ended: long.map(({ kind: _kind, down: _down, ...session }) => session),
    open: joined.length - done.length,
    short: done.length - long.length,
  };
}

/** The logs folder of Discord desktop on this Mac, under `home`. */
export const discordLogs = (home: string) => join(home, "Library", "Application Support", "discord", "logs");

async function readDiscordDesktopLog({ sources, emit }: HistoryOptions<FriendMapEvent>): Promise<void> {
  const [folder] = sources;
  if (sources.length !== 1 || folder === undefined) throw new Error("name Discord desktop's one logs folder");
  const { ended, open, short } = await voiceSessions(folder);
  for (const session of ended) await emit({ kind: "voice-session", ...session });
  if (open > 0) await emit({ kind: "tally", name: "voice sessions left for later, still on or only just over", count: open });
  if (short > 0) await emit({ kind: "tally", name: "voice sessions left out, under ten seconds", count: short });
}
