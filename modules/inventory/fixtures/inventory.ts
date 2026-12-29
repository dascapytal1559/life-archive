// The inventory's made-up items and taste notes, for the testing data (npm run testing-data) and the tests: nobody's
// things, made-up brands, and words nobody said, told over the last weeks; the made-up pictures of two of them, the
// rice cooker and the frying pan, drawn as pictures/*.svg and made PNGs by sharp (so the Inventory page shows tiles
// with pictures, and the hatchback with none a tile waiting for one); and a made-up car that is someone else's; and a made-up desk, a setup of seven things (a
// laptop docked, a screen, a pair of speakers and a keyboard on the dock, a mouse on the laptop by Bluetooth, a mic),
// each placed and drawn arranged, so the Setups tab draws a whole desk, and the rest under it as Miscellaneous's tiles.

import { readFile } from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import { keepPicture } from "../server/pictures.ts";
import { Inventory, NO_SETUP, type NewItem } from "../server/store.ts";
import type { Place } from "../wire.ts";

const DAY_MS = 86_400_000;

/** The made-up pictures, beside this file. */
export const MADE_UP_PICTURES = {
  riceCooker: new URL("./pictures/rice-cooker.png", import.meta.url),
  fryingPan: new URL("./pictures/frying-pan.png", import.meta.url),
} as const;

/** Where the made-up pictures say they came from: a made-up maker's address (example.com is kept for examples). */
export const madeUpPictureUrl = (name: string): string => `https://example.com/made-up/${name}.png`;

/**
 * Writes the made-up inventory into `db`, told on the days before `now`, and gives two of its items their made-up
 * pictures, kept in the archive's folder `folder`.
 */
export async function writeMadeUpInventory(db: DatabaseSync, folder: string, now = Date.now()): Promise<void> {
  const inventory = new Inventory(db);
  const told = (daysAgo: number) => ({ by: "testing-data", now, toldAt: now - daysAgo * DAY_MS });
  const [cooker, pan] = inventory.add(
    [
      { what: "rice cooker", brand: "Examplecraft", model: "R5 induction", domain: "kitchen", status: "owned", owner: null, ...NO_SETUP, words: "the made-up rice cooker, it never burns the bottom" },
      { what: "frying pan", brand: "Samplewares", model: "carbon steel 28 cm", domain: "kitchen", status: "owned", owner: null, ...NO_SETUP, words: "my everyday pan" },
      { what: "chef's knife", brand: null, model: null, domain: "kitchen", status: "wanted", owner: null, ...NO_SETUP, words: "something better than the supermarket one" },
    ],
    ["buy once, buy well for anything I use every day"],
    told(12),
  ).items;
  inventory.add([{ what: "hatchback", brand: "Fictimotors", model: "2015 sport", domain: "car", status: "owned", owner: null, ...NO_SETUP, words: null }], [], told(5));
  const [bike] = inventory.add([{ what: "road bike", brand: "Velosample", model: null, domain: "outdoors", status: "owned", owner: null, ...NO_SETUP, words: "a made-up bike, too small for me" }], [], told(20)).items;
  inventory.update(bike!.id, { what: "road bike", brand: "Velosample", model: null, domain: "outdoors", status: "gone", owner: null, ...NO_SETUP }, "sold it, made-up words", { ...told(2), why: null });
  writeMadeUpDesk(inventory, told(3));
  inventory.add([{ what: "small hatchback", brand: "Samplemotive", model: "2022 city", domain: "car", status: "owned", owner: "Mira", ...NO_SETUP, words: "a made-up car, hers, not mine" }], [], told(4));
  for (const [item, file, name] of [[cooker!, MADE_UP_PICTURES.riceCooker, "rice-cooker"], [pan!, MADE_UP_PICTURES.fryingPan, "frying-pan"]] as const) {
    const kept = await keepPicture(folder, await readFile(file), name);
    inventory.setPicture(item.id, { ...kept, source: { url: madeUpPictureUrl(name) }, setAt: now, setBy: "testing-data" });
  }
}

/** A made-up tech thing to file, in no setup yet. */
const tech = (what: string, brand: string, model: string): NewItem => ({ what, brand, model, domain: "tech", status: "owned", owner: null, ...NO_SETUP, words: null });

/** Where a made-up thing stands, with its shape (`tall`, none of them having a picture). */
const at = (across: number, back: number, wide: number, tall: number, up?: number): Place[] => [{ across, back, wide, ...(up === undefined ? {} : { up }), tall }];

/**
 * Files the made-up desk with `filing`: its seven things, then the setup that joins them, as an agent would from one
 * message (inventory_setup), each placed where a usual desk has it, seen from the chair.
 */
function writeMadeUpDesk(inventory: Inventory, filing: { by: string; now: number; toldAt: number }): void {
  const [laptop, dock, screen, speakers, keyboard, mouse, mic] = inventory.add(
    [
      tech("laptop", "Samplebyte", "14 M2"),
      tech("docking station", "Fictiport", "D9"),
      tech("screen", "Examplevision", "32 4K"),
      tech("studio speakers (pair)", "Sampletone", "S5"),
      tech("keyboard", "Fictikeys", "K75"),
      tech("mouse", "Samplebyte", "glide"),
      tech("microphone", "Examplecraft", "M1 cardioid"),
    ],
    [],
    filing,
  ).items.map((item) => item.id) as [number, number, number, number, number, number, number];
  inventory.setSetup(
    "desk",
    [
      { item: laptop, into: null, via: null, at: at(0.92, 0.5, 0.14, 0.75) },
      { item: dock, into: laptop, via: "Thunderbolt 4", at: at(0.64, 0.36, 0.1, 0.5) },
      { item: screen, into: dock, via: "DisplayPort", at: at(0.5, 0.1, 0.38, 0.5625, 0.18) },
      { item: speakers, into: dock, via: "3.5 mm audio", at: [...at(0.19, 0.1, 0.1, 1.333), ...at(0.8, 0.1, 0.1, 1.333)] },
      { item: keyboard, into: dock, via: "USB", at: at(0.45, 0.8, 0.3, 0.2) },
      { item: mouse, into: laptop, via: "Bluetooth", at: at(0.7, 0.82, 0.055, 0.5) },
      { item: mic, into: dock, via: "USB", at: at(0.07, 0.46, 0.065, 1.5) },
    ],
    "my made-up desk: the laptop on the dock, and everything else on the dock but the mouse",
    { ...filing, why: null },
    { view: "arranged" },
  );
}
