// A made-up Discord desktop log (connectors/discord-desktop-log/read.ts), in the real lines' shape: voice connections
// opened, dropped and left, the channel each was in, a stream beside one, heartbeats, and lines of other kinds about
// that the reader passes over. Every id and address is invented.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Made-up ids: a server, its voice channel, and a direct chat (a direct chat's connection is its own id). */
export const DISCORD_LOG_IDS = { server: "1300000000000000001", channel: "1300000000000000002", dm: "1300000000000000003" };

/** A log line at `at` as the app writes it: its own clock's local time, with no zone. */
export function logLine(at: number, source: string, said: string): string {
  const d = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${String(d.getMilliseconds()).padStart(3, "0")}`;
  return `[${stamp}] [info]  [${source}] ${said}`;
}

const connection = (id: string, kind = "default") => `RTCConnection(${id}, ${kind})`;
const SOCKET = "RTCControlSocket(default)";

/** The lines of joining `id` at `at`: the state's steps, with lines of other kinds between. */
export function joined(at: number, id: string, channel?: { id: string; type: number }): string[] {
  return [
    ...(channel ? [logLine(at - 500, connection(id), `Updating channel: ${channel.id}(${channel.type})`)] : []),
    logLine(at - 300, connection(id), "RTC connection state: CONNECTING => AUTHENTICATING"),
    logLine(at - 200, connection(id), "RTC connected to media server: 192.0.2.10:50000"),
    logLine(at, connection(id), "RTC connection state: RTC_CONNECTING => RTC_CONNECTED"),
    logLine(at + 10, connection(id), "RTC media connection state change: RTC_CONNECTING => RTC_CONNECTED"),
  ];
}

/** A heartbeat answered every `everyMs` from `from` to `to`. */
export function heartbeats(from: number, to: number, everyMs = 13_750): string[] {
  const lines: string[] = [];
  for (let at = from; at <= to; at += everyMs) lines.push(logLine(at, SOCKET, "Sending heartbeat with last received sequence 1"), logLine(at + 40, SOCKET, "Heartbeat ACK received"));
  return lines;
}

/** Leaving `id` at `at`: the app destroys the connection, and writes its last steps after. */
export function left(at: number, id: string): string[] {
  return [
    logLine(at, connection(id), "Destroy RTCConnection"),
    logLine(at + 5, connection(id), "RTC connection state: RTC_CONNECTED => RTC_DISCONNECTED"),
    logLine(at + 6, SOCKET, "CLOSE"),
  ];
}

/** A drop and its reconnect `afterMs` later. */
export function dropped(at: number, id: string, afterMs: number): string[] {
  return [
    logLine(at, connection(id), "RTC connection state: RTC_CONNECTED => RTC_DISCONNECTED"),
    logLine(at + afterMs, connection(id), "RTC connection state: RTC_CONNECTING => RTC_CONNECTED"),
  ];
}

/** A stream he watches in `id`: a connection of its own, which is not his being in voice. */
export function stream(at: number, id: string): string[] {
  return [logLine(at, connection(id, "stream"), "RTC connection state: RTC_CONNECTING => RTC_CONNECTED"), logLine(at + 60_000, connection(id, "stream"), "Destroy RTCConnection")];
}

/** Writes the lines, in time order, as the log before (`old`) and the log now into Discord's logs folder `folder`. */
export async function writeDiscordLog(folder: string, old: string[], now: string[]): Promise<void> {
  await mkdir(folder, { recursive: true });
  const text = (lines: string[]) => `${lines.toSorted().join("\n")}\n`;
  if (old.length > 0) await writeFile(join(folder, "renderer_js.old.log"), text(old));
  await writeFile(join(folder, "renderer_js.log"), text(now));
}
