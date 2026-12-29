// Friend map's page half (sdk/viewer.ts): the Friend Map aspect, the console's place for people and anything social,
// and its one view: friend-map's page, whole, in a frame (viewer/FriendMapView.tsx; the core's server serves it under
// /life-archive/pages/friend-map/, the module's page). With one view the page has no tabs of its own, so friend-map's own title and view
// switcher are the top of it (the captain: "Fredmap just becomes one view. I don't like this top nav"). Its tables
// (Messages, Calls, Hangouts, People, Tags; server/tabs/) are shown and edited on the Events page's Tables, never here; Messages
// was a tab of this page until 9 November 2026. A tag renamed in
// Tags keeps its switch in the map's Hide (`saved`: viewer/hide.ts).
// On the Events page, which were the core's until the module took them: its kinds on the calendar (`calendar`:
// Messages, Calls and Hangouts, first to third; their shared half ../calendarKinds.ts, which module.ts declares too,
// drawn by viewer/messagesView.tsx: the Messaged row over the week and the panel of everyone on the day beside its list,
// with that day's chat with each, viewer/DayPeople.tsx); the chat behind a Messages row (`content`, "Show the chat":
// viewer/Chat.tsx); where a person of its own leads, wherever the console shows one by name (`person`: their panel here,
// viewer/person.ts); and the People and Tags tables' icons in Tables (`tableIcons`).
// The core's page finds this file by its place (viewer/modules.ts) and shows the aspect where the captain put it in
// the rail (the registry's RAIL names its key), while the module is on: off, none of it is there.

import { createElement } from "react";
import { defineViewer, moduleSettings } from "life-archive/sdk/viewer.ts";
import { callEvents, CALLS, HANGOUTS } from "./calendarKinds.ts";
import { Chat } from "./viewer/Chat.tsx";
import { FRIEND_MAP_ICON, TAGS_ICON } from "./icons.ts";
import { FriendMapView } from "./viewer/FriendMapView.tsx";
import { followRename } from "./viewer/hide.ts";
import { MESSAGES_VIEW } from "./viewer/messagesView.tsx";
import { FRIEND_MAP_ASPECT, TO_FRIEND_MAP } from "./viewer/person.ts";
import { FRIEND_MAP, type FriendMapViewerSettings } from "./wire.ts";

export { FRIEND_MAP_ASPECT } from "./viewer/person.ts";

/** The Calls kind, its short calls kept off the timeline as the module's settings say (module.ts's `viewerSettings`). */
const CALLS_VIEW = {
  ...CALLS,
  cards: {
    ...CALLS.cards!,
    of: (...[rows, people]: Parameters<typeof callEvents>) => callEvents(rows, people, (moduleSettings(FRIEND_MAP) as FriendMapViewerSettings | undefined)?.hideCallsUpToMinutes),
  },
};

export default defineViewer({
  aspects: [
    {
      key: FRIEND_MAP_ASPECT, label: "Friend Map", icon: FRIEND_MAP_ICON,
      blurb: "friend-map: who you know and how close, from every message, call and hangout, embedded as it runs; the place for people and anything social.",
    },
  ],
  views: [
    {
      key: "friend-map",
      label: "friend-map",
      aspects: [FRIEND_MAP_ASPECT],
      section: "friend-map",
      blurb: "The map views and every person's panel, as friend-map runs: embedded, not rewritten.",
      fill: true,
      component: () => <FriendMapView />,
    },
  ],
  saved: (edit) => followRename(edit),
  calendar: [MESSAGES_VIEW, CALLS_VIEW, HANGOUTS],
  content: [{ kind: "messages", label: "Show the chat", open: ({ id, onClose }) => createElement(Chat, { id, onClose }) }],
  person: TO_FRIEND_MAP,
  // People and Tags have no kind on the calendar to take an icon from: the aspect's own, and a tag.
  tableIcons: { people: FRIEND_MAP_ICON, tags: TAGS_ICON },
});
