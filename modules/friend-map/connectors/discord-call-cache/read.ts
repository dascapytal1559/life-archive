import { opendir } from "node:fs/promises";
import { join } from "node:path";
import type { Connector, HistoryOptions } from "life-archive/sdk/connector.ts";
import type { FriendMapEvent, ChatCallEvent } from "../../events.ts";
import { readCacheEntry } from "./cacheEntry.ts";
import { manifest } from "./manifest.ts";

export const discordCallCache: Connector<FriendMapEvent> = { manifest, history: readDiscordCallCache };

const id = (value: unknown): value is string => typeof value === "string" && /^\d{1,20}$/.test(value);
const object = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
const timestamp = (value: unknown): number =>
  typeof value === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;

function readNotice(value: unknown, channel: string): ChatCallEvent | null {
  const message = object(value);
  if (!message || message.type !== 3 || message.channel_id !== channel || message.guild_id || !id(message.id)) return null;
  const call = object(message.call);
  const initiator = object(message.author)?.id;
  const at = timestamp(message.timestamp);
  if (!id(initiator) || !Number.isFinite(at) || at < 0 || !Array.isArray(call?.participants) || !call.participants.every(id)) return null;
  const end = timestamp(call.ended_timestamp);
  return {
    kind: "chat-call", id: message.id, conversation: channel, initiator, at,
    participants: [...new Set(call.participants)].sort(),
    ...(end >= at ? { endedAt: end } : {}),
  };
}

export async function readDiscordCallCache({ sources, emit }: HistoryOptions<FriendMapEvent>): Promise<void> {
  const [folder] = sources;
  if (sources.length !== 1 || folder === undefined) throw new Error("name one Discord desktop Cache/Cache_Data folder");
  const calls = new Map<string, { call: ChatCallEvent; modifiedAt: number }>();
  const types = new Map<string, { type: number; modifiedAt: number }>();
  let unreadable = 0;
  let histories = 0;
  for await (const entry of await opendir(folder)) {
    if (!entry.isFile() || !/^[0-9a-f]{16}_0$/.test(entry.name)) continue;
    const cached = await readCacheEntry(join(folder, entry.name)).catch(() => {
      unreadable++;
      return null;
    });
    if (!cached) continue;
    const history = /^channels\/(\d+)\/messages(?:\/\d+)?$/.exec(cached.endpoint);
    const records: unknown[] = Array.isArray(cached.payload) ? cached.payload : [cached.payload];
    if (history) {
      histories++;
      for (const item of records) {
        const call = readNotice(item, history[1]);
        if (!call) continue;
        const held = calls.get(call.id);
        if (held && held.call.conversation !== call.conversation) continue;
        // An ended copy can supply a duration even when another response was taken while it was ringing.
        const end = call.endedAt ?? -1;
        const heldEnd = held?.call.endedAt ?? -1;
        if (!held || end > heldEnd || (end === heldEnd && cached.modifiedAt > held.modifiedAt)) {
          calls.set(call.id, { call, modifiedAt: cached.modifiedAt });
        }
      }
    } else {
      for (const item of records) {
        const channel = object(item);
        if (id(channel?.id) && typeof channel.type === "number" && (types.get(channel.id)?.modifiedAt ?? -1) < cached.modifiedAt) {
          types.set(channel.id, { type: channel.type, modifiedAt: cached.modifiedAt });
        }
      }
    }
  }
  if (histories === 0) throw new Error("no readable Discord message history was found in that cache folder");
  for (const { call } of calls.values()) {
    const type = types.get(call.conversation)?.type;
    if (type !== undefined && type !== 1 && type !== 3) continue;
    await emit({ ...call, ...(type === 1 || type === 3 ? { chatType: type === 1 ? "direct" : "group" } : {}) });
  }
  if (unreadable) await emit({ kind: "tally", name: "unreadable cache entries", count: unreadable });
}
