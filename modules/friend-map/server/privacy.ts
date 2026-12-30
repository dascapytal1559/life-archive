// Friend map's lines of the privacy policy (sdk/server.ts's ModulePrivacy; the core's server/privacy/policy.ts holds
// the tiers, their rules and who may read what, and puts these into them): the chats are sensitive; people's names,
// aliases and accounts are personal; the captain's notes on hangouts and calls, his drafts and his notes for people are
// his own writing, held back from anything public (and read by any agent key directly); the rest of the index is open to
// public. These lines say what each of the module's ways into the chats reads: the commands (`npm run archive --
// timeline`, `search` and `read-messages`, server/commands.ts), the approved-read tool at the agents' door
// (server/agents.ts's friend_map_messages_content), the drawer's conversations and the Events calendar's day of chats
// (server/routes.ts), each keeping its read in the core's trail of content reads first.

import type { ModulePrivacy } from "life-archive/sdk/server.ts";

export const FRIEND_MAP_PRIVACY: ModulePrivacy = {
  sensitive: [
    "message text, earlier texts and original records, and the search index",
    "what anyone reacted with (a reaction's emoji)",
    "photos, videos, voice notes and other files: the media warehouse (`modules/friend-map/media/`, each file named by its hash), the exports they came from, and the kept lists of what left for the NAS, whose paths carry chat names",
  ],
  sensitiveGuards: [
    "`timeline` reads a person's messages, newest first, a page at a time, and `search` the messages across his chats that hold given words, the captain's words for the request given as `--why`",
    "at the agents' MCP door, `friend_map_messages` lists the facts of a person's messages over some days (number, app, chat, sender, time, type, length, files' kinds, who reacted), never a word, an emoji or a file, for every key; and `friend_map_messages_content`, for a key granted `content` (or `content:friend-map`) alone, reads exactly the messages and reactions he named or approved, by number, with the same code as `read-messages`, its `why` his words, kept in the trail with the key's agent before it answers, and reading nothing when any number names nothing",
    "`read-messages` reads exactly the messages he approved, by id: each one's text and the kinds of its files, and, for each `--reaction <message>:<account>` he approved, only the emoji that account reacted with; it refuses a read without `--why` (his approval, in his words) or with any other option, and reads and keeps nothing when any id or pair names nothing in the archive",
    "the only way to a file's bytes is the server's attachment route, which keeps each read in the trail first; the warehouse's checks and an export's move to the NAS stream bytes through a hash and open nothing, and an agent checking them works from hashes and counts, never through that route",
    "another module is given only when the captain sent a message (`SentMessages`, `modules/friend-map/services.ts`: the sleep module's flag on a night), instants alone, never whose chat, which app or a word",
    "the Events calendar's day lists who was messaged and how many, and reads a chat only when he opens it, one at a time, each page kept in the trail as a day read of that person or chat",
  ],
  personal: [
    "people's names and aliases, and their accounts: each chat account's handle, id, phone number or email address, and the titles of real group chats",
  ],
  heldBack: [
    "the captain's notes on hangouts and calls, and his drafts",
    "the captain's notes for people",
  ],
  guards: [
    "the Events tables' drawers read a hangout's or a call's note only when he opens it to edit, each read kept in the trail; the tables, the calendar and the record of edits never hold its words; at the agents' door every key reads his notes and drafts directly (`friend_map_people`: his note for a person and his drafts to them; `friend_map_catch_ups`: his notes on hangouts and calls), and the call log keeps a call's op, never their words",
    "this Mac's exports (`jobs/macExports/emailedPackage.ts`) ask his mail service (mail-axi), with the archive's key, only while a Discord data package is awaited: for the headers of messages about one, and the words of the one that answers the request, looked through for its link and kept nowhere; that service's log keeps each search and read; the link, with which anyone could download the package, is in no log, note or state",
  ],
  open: [
    "people's tags and locations (a city, a state or a country)",
  ],
};
