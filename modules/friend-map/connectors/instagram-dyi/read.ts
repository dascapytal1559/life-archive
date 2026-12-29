// Reads Instagram's "Download your information" export of messages (Accounts
// Center, Messages, JSON): Meta's download format, read by metaDyi.ts,
// with Instagram's folders. Inbox chats and message requests are read
// (a request the captain never answered is a chat only they wrote in, which
// the archive rules archive); reported_conversations.json, which lists chats
// reported, holds no messages and is not read.
//
// Its export repeats each reaction to one of the captain's messages as a text from the reactor naming no message (a
// reaction notice, see ../reactionNotices.ts): one that repeats a reaction of the arrays is dropped, one with none to
// pair with is kept as a system line.
//
// Media are read from the unpacked files: the export is unpacked into
// data/platform-exports/instagram/<export date>/ and imported as that folder, and the
// import copies each attached file into the media warehouse.

import type { Connector, HistoryOptions } from "life-archive/sdk/connector.ts";
import type { FriendMapEvent } from "../../events.ts";
import { readMetaDyi, type MetaDyiFlavour } from "../metaDyi.ts";
import { manifest } from "./manifest.ts";

export const INSTAGRAM: MetaDyiFlavour = {
  connector: manifest.id,
  platform: "instagram",
  activityFolder: "your_instagram_activity",
  folders: ["inbox", "message_requests"],
  marketplace: false,
  reactionNotices: true,
};

export const instagramDyi: Connector<FriendMapEvent> = { manifest, history: readInstagramDyi };

export function readInstagramDyi(options: HistoryOptions<FriendMapEvent>): Promise<void> {
  return readMetaDyi(INSTAGRAM, options);
}
