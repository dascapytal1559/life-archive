// calendar_day's description and the door's word of what the calendar holds (calendarDay.ts, door.ts's coreAbout) with
// the modules this repository ships: with every one on, word for word what the door said while the sentences were the
// core's (but the AI usage's, which since it counts tokens and prompts names those), and with the base alone its own.
// How they are made of the kinds' own phrases is the core's server/mcp/calendarDay.test.ts's, on made-up kinds.

import { describe, expect, it } from "vitest";
import { dayToolDescription } from "../../../server/mcp/calendarDay.ts";
import { coreAbout } from "../../../server/mcp/door.ts";
import { firstPartyModules, installedModules } from "../../../server/modules/installed.ts";
import { loadModules } from "../../../server/modules/loader.ts";
import { calendarKinds } from "../../../viewer/console/calendar/kinds.ts";

/** The description as every description begins and ends, around what it says a day holds. */
const described = (holds: string) => `One day of the calendar, 06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier, in the archive's time zone, as the Events calendar shows it: ${holds}. Each row of a table carries its \`entry\` (its module, origin and native_id in the calendar), which a tool that attaches something to an entry (photos of it, say) takes as it is, and its \`where\` once he has said where it happened (its place's name, area and Google Maps link). Facts only: no message text.`;

/** The door's word of the calendar, around what it names among what the modules add. */
const about = (among: string) => `The archive's own calendar, as the Events calendar shows it: what each module that is on adds to it${among}. Days run 06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier, in the archive's time zone.`;

describe("calendar_day's description and the door's word of the calendar", () => {
  it(`say with every module this repository ships on what they said while they were the core's, word for word (the AI usage's own words now), and with the base alone its own`, async () => {
    const shipped = new Set(firstPartyModules());
    const loaded = (await loadModules({ all: true })).on.filter((module) => shipped.has(module.id));
    expect(loaded.map((module) => module.id).toSorted()).toEqual([...shipped].toSorted());
    const kindsOn = (modules: typeof loaded) => calendarKinds(modules.map((module) => ({ module: module.id, kinds: module.definition.calendar ?? [] })));
    const every = kindsOn(loaded);
    expect(dayToolDescription(every)).toBe(
      "One day of the calendar, 06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier, in the archive's time zone, as the Events calendar shows it: how many messages and with whom, the owner's AI usage: the tokens the AI processed (input, cache reads, cache writes and output), the prompts he sent it (his messages to agents, never their replies) and the buttons he pressed on Infinitary's cards (not prompts), how the day's rituals went (done, not done, not reported yet), and each call, hangout, agent session, workout, walk his phone is not sure of (not confirmed yet), plan on his calendar (confirmed by two sources, unproven from when the archive began showing them, or, asked for, his whole Google calendar), night's sleep or nap (when he got into bed, fell asleep, woke and got out of bed, and how long he slept), habit done, logbook entry (the one-off things he logged by hand), coffee he had, meal he had, film watched, book read, audiobook sitting and purchase (what his agent bought with his approval on Link), with its time and the people in it by name. Each row of a table carries its `entry` (its module, origin and native_id in the calendar), which a tool that attaches something to an entry (photos of it, say) takes as it is, and its `where` once he has said where it happened (its place's name, area and Google Maps link). Facts only: no message text.",
    );
    expect(coreAbout(every)).toBe(
      "The archive's own calendar, as the Events calendar shows it: what each module that is on adds to it, every day's messages (how many, with whom), calls, hangouts, conversations with agents, workouts, walks his phone is not sure of (for him to confirm), the plans on his calendars confirmed by a second source, and those not yet confirmed from when it began showing them, each night's sleep and each nap (in bed, asleep, woke, out of bed) and rituals among them. Days run 06:00 to 06:00 until the night's sleep after the day is in, then to when the owner fell asleep, if still up at 06:00, or woke, if earlier, in the archive's time zone.",
    );
    const base = new Set(installedModules().flatMap((module) => ("mark" in module && module.mark === "base" ? [module.id] : [])));
    const baseKinds = kindsOn(loaded.filter((module) => base.has(module.id)));
    expect(dayToolDescription(baseKinds)).toBe(described("each logbook entry (the one-off things he logged by hand), coffee he had and meal he had, with its time and the people in it by name"));
    expect(coreAbout(baseKinds)).toBe(about(""));
  });
});
