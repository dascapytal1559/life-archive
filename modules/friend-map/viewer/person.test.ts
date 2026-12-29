// A person's name or face on the console's pages opens them in Friend Map (person.ts, viewer.tsx's `person`): the
// Friend Map aspect at ?person=<id>, in the words a name's title says it in. The other half, the aspect's frame passing
// the person on to friend-map's page, which opens their panel, is frame.test.ts's.

import { describe, expect, it } from "vitest";
import { consolePath } from "life-archive/sdk/viewer.ts";
import viewer from "../viewer.tsx";
import { FRIEND_MAP_ASPECT, friendMapAddress, TO_FRIEND_MAP } from "./person.ts";

describe("where a person of friend map's leads", () => {
  it("is the Friend Map aspect naming them by the archive's person id", () => {
    expect(friendMapAddress(7)).toBe(`${consolePath(FRIEND_MAP_ASPECT)}?person=7`);
    expect(friendMapAddress(7)).toBe("/life-archive/friend-map?person=7");
    expect(new URLSearchParams(new URL(friendMapAddress(12), "http://127.0.0.1:4650").search).get("person")).toBe("12");
  });

  it("is what the module's page half says of its people, in the words the calendar's drawer said", () => {
    expect(viewer.person).toBe(TO_FRIEND_MAP);
    const name = "Ada Sample";
    expect(TO_FRIEND_MAP.title(name)).toBe(`Open ${name} in Friend Map`);
    expect(viewer.aspects[0]!.key).toBe(FRIEND_MAP_ASPECT);
  });
});
