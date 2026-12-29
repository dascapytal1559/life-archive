// The agents' door as the server builds it (serverLayer.ts's Http): the core's part (start_here and calendar_day) and
// each running module's (what its `agents` answered as it was composed, server/modules/compose.ts, which held each
// tool's name to the rule, snake_case, the module's id first and its kind said (tool.ts's toolKindProblem), and
// granted it as a claim, so no two hold one name and none is the core's: modules/claims.ts), in the modules' order; and what is installed but not running, read from the
// record of the server's start at each call (offParts), so a module that broke after the door was built is said there
// too, and every module switched on and not loaded when the server was started without modules (`coreOnly`).

import type { Context } from "effect";
import type { Archive } from "../archive/index.ts";
import { TIME_ZONE, LOCALE } from "../../src/time.ts";
import { calendarDayOf, DAY_RUNS } from "../../src/calendarDay.ts";
import type { ComposedModule } from "../modules/compose.ts";
import type { Modules } from "../modules/loader.ts";
import type { CoreOnly, StartRecord } from "../modules/record.ts";
import { registryOf } from "../modules/registry.ts";
import type { Tab } from "../viewer/tab.ts";
import { calendarDayTool, listed } from "./calendarDay.ts";
import type { CalendarKind } from "../../viewer/console/calendar/kind.ts";
import { calendarKinds } from "../../viewer/console/calendar/kinds.ts";
import { McpKeys } from "./keys.ts";
import type { GuideOff } from "./guide.ts";
import { startHereTool, type Door, type DoorPart } from "./http.ts";
import { CORE_TOOLS, type AgentTool } from "./tool.ts";

/**
 * What the core's part says it holds: the calendar alone, which the modules that are on push their days into, naming
 * among them what each of the calendar's kinds `kinds` (those modules') says it adds (kind.ts's `adds`), in their order.
 */
export function coreAbout(kinds: readonly CalendarKind[]): string {
  const adds = kinds.flatMap((kind) => (kind.adds ? [kind.adds] : []));
  const among = adds.length > 0 ? `, every day's ${listed(adds)} among them` : kinds.length === 0 ? ", and none that is on adds anything yet" : "";
  return `The archive's own calendar, as the Events calendar shows it: what each module that is on adds to it${among}. Days run ${DAY_RUNS}, in the archive's time zone.`;
}

/** Each running module's part: what it holds, and its tools, each name its own (compose.ts granted it). */
export function moduleParts(modules: readonly ComposedModule[]): DoorPart[] {
  return modules.flatMap(({ id, answers: { agents } }) => (agents ? [{ id, about: agents.about, tools: agents.tools }] : []));
}

/**
 * The modules installed but not running, for start_here: those switched off, each that can be added with its registry
 * entry (one switched off whose package.json could not be read among them: it is off, whatever is wrong with it), then
 * the broken, each with where it stopped and why, then those not loaded in a start without modules, none of which could
 * be added: it is installed already.
 */
export function offParts({ off, broken, notLoaded = [] }: Pick<Modules, "off" | "broken"> & Partial<Pick<StartRecord, "notLoaded">>): GuideOff[] {
  const { addable } = registryOf(off);
  return [
    ...off.map((m) => ({ id: m.id, entry: addable.find((p) => p.id === m.id) ?? null })),
    ...broken.map((m) => ({ id: m.id, entry: null, stage: m.stage, problem: m.problem })),
    ...notLoaded.map((m) => ({ id: m.id, entry: null, notLoaded: true as const })),
  ];
}

const clockWords = new Intl.DateTimeFormat(LOCALE, { timeZone: TIME_ZONE, dateStyle: "full", timeStyle: "short" });

/**
 * The door over the archive (or why it is not open), the running modules, the viewer's tables and the server's
 * services; `off`, what is installed but not running, asked afresh at each call (the record of the start's, which a
 * module that breaks later is added to); and `coreOnly`, set when the server was started without modules.
 */
export function buildDoor({ archive, modules, off, coreOnly = null, tabs, owner, context }: {
  archive: Archive | Error;
  modules: readonly ComposedModule[];
  off: () => readonly GuideOff[];
  coreOnly?: CoreOnly | null;
  tabs: readonly Tab[];
  owner: string | null;
  context: Context.Context<never>;
}): Door {
  const keys = archive instanceof Error ? archive : new McpKeys(archive.coreDb);
  // The calendar's kinds the day tool reads a day by: each loaded module's (sdk/server.ts's `calendar`; the core declares
  // none), in their `order`, so its answer's keys come as the Events calendar's chips do, each reading only its own
  // module's day rows.
  const kinds = calendarKinds(modules.map((module) => ({ module: module.id, kinds: module.definition.calendar ?? [] })));
  const core: DoorPart = { id: CORE_TOOLS, about: coreAbout(kinds), tools: [startHereTool(() => door), calendarDayTool(tabs, kinds, new Set(modules.map((module) => module.id))) as AgentTool] };
  const door: Door = {
    keys: () => keys,
    contentLog: () => (archive instanceof Error ? archive : archive.contentLog),
    parts: [core, ...moduleParts(modules)],
    // Read at each call (http.ts reads `door.off` as start_here is asked), never kept from when the door was built.
    get off() {
      return off();
    },
    coreOnly,
    owner,
    timeZone: TIME_ZONE,
    clock: (ms) => ({ now: clockWords.format(ms), today: calendarDayOf(ms) }),
    context,
  };
  return door;
}
