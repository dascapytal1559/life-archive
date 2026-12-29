// Friend map's page half (viewer.tsx), as the core's page reads it: its aspect and its one view, the Messages tab's old
// address moved to the Events page's Tables; and on the Events page what was the core's until the module took it: its
// three kinds on the calendar, the same declarations as its server half's, Messages with its row over the week and the
// panel beside the day; what draws the Messages table's rows' content, "Show the chat", in the drawer's words of
// before; where a person of its own leads; the People table's icon; and the page's tab icon, the same drawing as its
// mark. Where the core places them is the core's tests' (viewer/console/calendar/, viewer/RowDrawer.test.tsx,
// viewer/console/EventsSection.test.ts), and the module switched off loads none of it (viewer/modules.ts).

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CALLS, HANGOUTS, MESSAGES } from "./calendarKinds.ts";
import { FRIEND_MAP_ICON, TAGS_ICON } from "./icons.ts";
import friendMap from "./module.ts";
import viewer from "./viewer.tsx";
import { TO_FRIEND_MAP } from "./viewer/person.ts";

describe("friend map's page half", () => {
  it("has the Friend Map aspect and its one view", () => {
    expect(viewer.aspects.map((aspect) => [aspect.key, aspect.label, aspect.icon])).toEqual([["friend-map", "Friend Map", FRIEND_MAP_ICON]]);
    expect(viewer.views.map((view) => [view.key, view.section, view.aspects, view.fill])).toEqual([["friend-map", "friend-map", ["friend-map"], true]]);
  });

  it("declares Messages, Calls and Hangouts as its server half does, first to third, Messages with its row and its panel", () => {
    expect(viewer.calendar!.map((kind) => kind.kind)).toEqual(["messages", "calls", "hangouts"]);
    const [messages, calls, hangouts] = viewer.calendar!;
    expect({ ...messages, weekRow: undefined, dayPanel: undefined }).toEqual({ ...MESSAGES, weekRow: undefined, dayPanel: undefined });
    // Its cards made with the settings the server told the page.
    expect({ ...calls, cards: { ...calls!.cards, of: undefined } }).toEqual({ ...CALLS, cards: { ...CALLS.cards, of: undefined } });
    expect(hangouts).toBe(HANGOUTS);
    expect(friendMap.calendar).toEqual([MESSAGES, CALLS, HANGOUTS]);
    expect(messages!.weekRow).toMatchObject({ title: "Whom you messaged each day", height: 30 });
    expect(messages!.dayPanel!.label).toBe("Everyone on the day");
  });

  it("draws the chat behind its Messages table's rows, in the drawer's words of before", () => {
    expect(viewer.content?.map(({ kind, label }) => [kind, label])).toEqual([["messages", "Show the chat"]]);
  });

  it("says where a person of its own leads, and its People table's icon", () => {
    expect(viewer.person).toBe(TO_FRIEND_MAP);
    expect(viewer.tableIcons).toEqual({ people: FRIEND_MAP_ICON, tags: TAGS_ICON });
  });

  it("draws the page's tab icon as its mark in the console, one drawing", () => {
    const tabIcon = readFileSync(new URL("./page/src/icon/favicon.svg", import.meta.url), "utf8");
    expect(FRIEND_MAP_ICON).toHaveProperty("path");
    expect([...tabIcon.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1])).toEqual([(FRIEND_MAP_ICON as { readonly path: string }).path]);
  });
});
