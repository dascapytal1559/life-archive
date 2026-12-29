// The made-up module's service (module.ts's `services`), declared as a module declares one it offers the others: its
// shape and its tag, made by its key with the SDK's serviceKey, so another module's tag of that key is the same service
// (docs/modules.md, "The seams"). The core's tests ask for it as an asker would (server/modules/loader.test.ts), and
// find it while the garden is on and nothing while it is off. Nobody's: the plants and the days are made up.

import { serviceKey, type Effect } from "../../../sdk/server.ts";

/** A pick of the made-up garden: the plant, the day (YYYY-MM-DD) and how much, in grams. */
export interface Picked {
  plant: string;
  day: string;
  grams: number;
}

/** What the made-up garden has picked, which it offers the other modules. */
export class GardenHarvest extends serviceKey<GardenHarvest, {
  /** Every pick, oldest first. */
  readonly picked: Effect.Effect<readonly Picked[]>;
}>()("life-archive/GardenHarvest") {}

/** The made-up picks the garden offers. */
export const MADE_UP_HARVEST: readonly Picked[] = [
  { plant: "basil", day: "2026-11-11", grams: 30 },
  { plant: "lemon tree", day: "2026-11-12", grams: 450 },
];
