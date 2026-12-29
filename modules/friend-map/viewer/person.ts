// Where a person of friend map's leads, wherever the console shows one by name (viewer.tsx's `person`: the Events
// calendar's card drawers, the week's faces of whom he messaged, the day's People): their panel in Friend Map, the
// aspect's address naming them (?person=, by the archive's person id), whose frame opens friend-map at their panel
// (frame.ts's atPerson). The captain: "when I click on a person's name, it defaults to friend map with that person
// selected". Back returns to where it was opened.

import { consolePath, openAddress, type PersonLink } from "life-archive/sdk/viewer.ts";

/** The Friend Map aspect's key. */
export const FRIEND_MAP_ASPECT = "friend-map";

/** Someone in Friend Map, by the archive's person id: the Friend Map aspect's address naming them. */
export function friendMapAddress(person: number): string {
  return `${consolePath(FRIEND_MAP_ASPECT)}?${new URLSearchParams({ person: String(person) })}`;
}

/** Someone's panel in Friend Map, a step Back returns from, in the words a name's title says it in. */
export const TO_FRIEND_MAP: PersonLink = {
  open: (person) => openAddress(friendMapAddress(person)),
  title: (name) => `Open ${name} in Friend Map`,
};
