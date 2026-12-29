// The made-up module (docs/modules.md's "Tests, fixtures and documents"): a made-up garden that the core's
// tests install in place of the real modules (server/fixtures/garden.ts), so the core's tests pass with none of them
// present (npm run core-alone). It is written as any module is, against the SDK alone, and declares a little of
// everything a module may: its database and its rows in the calendar (garden.ts), a connector that keeps copies and
// runs live (its rain gauge, rain.ts) and writes a kind of event of the garden's own, which it declares with its check
// and keeps (readings.ts), the Garden table, its route and a path outside MODULES_API (a mount), a service it offers
// the other modules (its harvest, services.ts), its tools at the agents' MCP door, a command of `npm run archive`, a
// store it keeps itself for the NAS backup, a file it kept outside its folder before (a move), its made-up data, and its
// lines of the privacy policy. Nothing in it is anyone's.

import { Clock, dayKey, defineModule, defineTool, Effect, fromOwnPage, Layer, moduleApi, NotFoundError, Schema, sendJson, settings, ToolRefused, type ModuleLive, type ModuleStore } from "../../../sdk/server.ts";
import { GARDEN, GARDEN_DATABASE, GARDEN_KIND, GARDEN_TAB, Garden, gardenEvents, MADE_UP_WATERINGS, wateringRow } from "./garden.ts";
import { GARDEN_CONNECTORS } from "./readings.ts";
import { GardenHarvest, MADE_UP_HARVEST } from "./services.ts";

/** The garden's routes, under MODULES_API. */
export const GARDEN_API = moduleApi(GARDEN);

/** A path outside MODULES_API its route answers too, as friend map's contract is answered at /api/archive. */
export const GARDEN_MOUNT = "/life-archive/api/garden";

/** The store it keeps itself in its folder, in rollback-journal mode, as rituals keeps its own: the NAS backup sends a checked copy. */
export const GARDEN_STORE = "data/seeds.sqlite3";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A watering as the tools answer it: its facts, whether it has a note, never the note. */
const facts = (watering: { id: number; plant: string; day: string; time: string | null; litres: number | null; note: string }) => ({
  watering: watering.id, plant: watering.plant, day: watering.day, time: watering.time, litres: watering.litres, note: watering.note !== "",
});

function gardenAgents({ db, calendar }: ModuleStore & ModuleLive) {
  const garden = new Garden(db);
  return {
    about: "A made-up garden: each plant watered, when and how much, with the owner's note on it.",
    tools: [
      defineTool({
        name: "garden_status",
        title: "The garden's waterings, counted",
        description: "How many times each plant was watered, never a note.",
        access: "facts",
        input: {},
        run: () =>
          Effect.sync(() => {
            const plants: Record<string, number> = {};
            for (const { plant } of garden.all()) plants[plant] = (plants[plant] ?? 0) + 1;
            return { plants };
          }),
      }),
      defineTool({
        name: "garden_read",
        title: "A day's waterings, whole",
        description: "A day's waterings with their notes, the owner's words; refused for a day with none.",
        access: "facts",
        input: { day: Schema.String.check(Schema.isPattern(DAY)) },
        run: ({ day }) =>
          Effect.suspend(() => {
            const waterings = garden.all(day);
            if (waterings.length === 0) return Effect.fail(new ToolRefused({ message: `nothing was watered on ${day}` }));
            return Effect.succeed({ waterings: waterings.map((w) => ({ ...facts(w), note: w.note })) });
          }),
      }),
      defineTool({
        name: "garden_water",
        title: "Keep a watering",
        description: "Keeps that a plant was watered on a day (today or before), at a time if said, with a note. Answers its facts, never the note.",
        access: "write",
        input: {
          plant: Schema.String.check(Schema.isMinLength(1)),
          day: Schema.String.check(Schema.isPattern(DAY)),
          time: Schema.optionalKey(Schema.String),
          litres: Schema.optionalKey(Schema.Number),
          note: Schema.optionalKey(Schema.String),
        },
        scope: ({ day }) => ({ op: "garden_water", day }),
        run: (input, call) =>
          Effect.gen(function* () {
            const now = yield* Clock.currentTimeMillis;
            if (input.day > dayKey(now)) return yield* new ToolRefused({ message: `nothing kept: ${input.day} is after today` });
            const watering = garden.water({ plant: input.plant, day: input.day, time: input.time ?? null, litres: input.litres ?? null, note: input.note ?? "", wateredBy: call.agent });
            calendar.push([wateringRow(watering)]);
            return facts(watering);
          }),
      }),
    ],
  };
}

export default defineModule({
  id: GARDEN,
  database: GARDEN_DATABASE,
  events: ({ db }) => gardenEvents(db),
  connectors: GARDEN_CONNECTORS,
  tabs: [GARDEN_TAB],
  calendar: [GARDEN_KIND],
  mounts: [GARDEN_MOUNT],
  routes: ({ db, contentLog }) => (req, res) =>
    Effect.gen(function* () {
      const garden = new Garden(db);
      const { pathname } = new URL(req.url ?? "/", "http://localhost");
      if (pathname === GARDEN_API || pathname === GARDEN_MOUNT) return sendJson(res, 200, { waterings: garden.all().length });
      const note = /^\/waterings\/(\d+)\/note$/.exec(pathname.slice(GARDEN_API.length));
      if (!note || req.method !== "GET") return yield* new NotFoundError(`no route ${req.method} ${pathname}`);
      yield* fromOwnPage(req);
      const watering = garden.get(Number(note[1]));
      if (!watering || watering.note === "") return yield* new NotFoundError(`watering ${note[1]} has no note`);
      contentLog.record({ surface: "viewer", reader: null, what: "garden-note", scope: { watering: watering.id } });
      return sendJson(res, 200, { title: watering.plant, subtitle: watering.day, text: watering.note });
    }),
  services: () => Layer.succeed(GardenHarvest, { picked: Effect.succeed(MADE_UP_HARVEST) }),
  agents: gardenAgents,
  commands: {
    names: ["garden"],
    help: { structure: "garden zone                  the time zone the made-up garden reckons its days in" },
    run: async (_command, args) => {
      if (args[0] !== "zone") throw new Error("garden takes zone");
      console.log(`The garden reckons its days in ${settings().timeZone}.`);
    },
  },
  backup: { databases: [GARDEN_STORE], exclude: ["data/backups"] },
  fixtures: {
    what: "a few made-up waterings of a made-up garden",
    write: async (_dataDir, { db }) => {
      const garden = new Garden(db);
      for (const watering of MADE_UP_WATERINGS) garden.water(watering);
    },
  },
  privacy: {
    heldBack: ["the made-up garden's notes on its waterings (the garden module: `modules/garden/garden.sqlite`'s `watering.note`): the owner's words"],
    guards: ["the made-up garden's tools and calendar rows carry a watering's facts and whether it has a note, never the note, which `garden_read` alone answers"],
    open: [
      "the made-up garden's waterings but their notes: each plant, its day and time, how much and who watered it",
      "the made-up garden's rain readings (`rain_reading`): when, how many millimetres, at which bed",
    ],
  },
});
