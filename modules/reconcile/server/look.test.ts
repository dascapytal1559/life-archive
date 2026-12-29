// The look at his photos on this machine (look.ts, models.ts), with stand-ins for SigLIP2 and Gemma: no model runs here
// and no picture is anyone's. SigLIP2 sorts every photo; Gemma is started only for those it took for a meal, says
// whether each is one and its dish, and scores it only against the meals it may be of by its time; a photo Gemma finds
// no meal in is the nearest other kind; models that are missing leave the look undone with what is missing, and are never
// replaced by anything else. And how the models' answers are read, and where this machine's models are found.

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { Effect, wallClock } from "life-archive/sdk/server.ts";
import { localLook, type LookPhoto } from "./look.ts";
import { findLlamaServer, findProjector, lookSetup, ModelsMissing, readLook, readScore, readSorted, scorePrompt, type LookModels, type Sorted } from "./models.ts";

const DAY = "2026-03-14";
const photo = (n: number, time: string): LookPhoto => ({ uuid: `MADE-UP-${n}`, taken: wallClock(DAY, time), picture: { data: new Uint8Array([n]), type: "image/jpeg" } });

/** Stand-in models: SigLIP2 sorts each picture as `sorted` says by its byte; Gemma looks as `meal` says, and scores 9 a food that names its dish, else 2. */
function standInModels(sorted: Record<number, Sorted>, meal: Record<number, string | null>, missing: string | null = null) {
  const seen = { sorted: [] as number[], started: 0, looked: [] as number[], scored: [] as Array<[number, string]> };
  const models: LookModels = {
    missing,
    sort: (pictures) => Effect.sync(() => pictures.map((picture) => (seen.sorted.push(picture.data[0]!), sorted[picture.data[0]!]!))),
    looker: Effect.sync(() => {
      seen.started++;
      return {
        look: (picture) => Effect.sync(() => {
          seen.looked.push(picture.data[0]!);
          const dish = meal[picture.data[0]!] ?? null;
          return dish === null ? { meal: false, dish: "" } : { meal: true, dish };
        }),
        score: (picture, _meal, food) => Effect.sync(() => {
          seen.scored.push([picture.data[0]!, food]);
          return food.includes(meal[picture.data[0]!] ?? "\u0000") ? 9 : 2;
        }),
      };
    }),
  };
  return { models, seen };
}

describe("the look on this machine", () => {
  const meals = [
    { meal: "lunch" as const, food: "made-up noodle soup", time: null },
    { meal: "dinner" as const, food: "made-up miso salmon", time: null },
  ];

  it("sorts every photo, asks Gemma of those SigLIP2 took for a meal, and scores each only against the meals it may be of by its time", async () => {
    const { models, seen } = standInModels(
      { 1: { kind: "meal", notMeal: "other" }, 2: { kind: "receipt", notMeal: "receipt" }, 3: { kind: "meal", notMeal: "place" }, 4: { kind: "workout", notMeal: "workout" } },
      { 1: "made-up noodle soup", 3: null },
    );
    const looks = await Effect.runPromise(localLook(() => models)(DAY, [photo(1, "12:40"), photo(2, "13:00"), photo(3, "19:10"), photo(4, "07:00")], meals));
    expect(looks.get("MADE-UP-1")).toEqual({ kind: "meal", dish: "made-up noodle soup", scores: new Map([[0, 9]]) });
    expect(looks.get("MADE-UP-2")).toEqual({ kind: "receipt", dish: "", scores: new Map() });
    // Gemma found no meal in it: the nearest other kind SigLIP2 saw.
    expect(looks.get("MADE-UP-3")).toEqual({ kind: "place", dish: "", scores: new Map() });
    expect(looks.get("MADE-UP-4")).toEqual({ kind: "workout", dish: "", scores: new Map() });
    expect(seen).toEqual({ sorted: [1, 2, 3, 4], started: 1, looked: [1, 3], scored: [[1, "made-up noodle soup"]] });
  });

  it("starts no Gemma when SigLIP2 saw no meal, and runs nothing for no photo", async () => {
    const { models, seen } = standInModels({ 2: { kind: "people", notMeal: "people" } }, {});
    expect((await Effect.runPromise(localLook(() => models)(DAY, [photo(2, "12:00")], meals))).get("MADE-UP-2")).toMatchObject({ kind: "people" });
    expect(await Effect.runPromise(localLook(() => models)(DAY, [], meals))).toEqual(new Map());
    expect(seen).toMatchObject({ sorted: [2], started: 0 });
  });

  it("fails with what is missing when the models are not on this machine, looking at nothing, but not when there is nothing to look at", async () => {
    const { models, seen } = standInModels({ 1: { kind: "meal", notMeal: "other" } }, { 1: "made-up soup" }, "SigLIP2 is not in its folder (/made-up)");
    const look = localLook(() => models);
    const failed = await Effect.runPromise(Effect.flip(look(DAY, [photo(1, "12:00")], meals)));
    expect(failed).toBeInstanceOf(ModelsMissing);
    expect(failed.message).toBe("SigLIP2 is not in its folder (/made-up)");
    expect(seen).toMatchObject({ sorted: [], started: 0 });
    expect(await Effect.runPromise(look(DAY, [], meals))).toEqual(new Map());
  });
});

describe("the models' answers", () => {
  it("reads a look's meal and dish, a score in 0 to 10, and SigLIP2's kinds one a picture, and takes an answer it cannot read, such as one cut off, for no answer", () => {
    expect(readLook('{"meal": true, "dish": "  lemon   chicken "}')).toEqual({ meal: true, dish: "lemon chicken" });
    expect(readLook('{"meal": false, "dish": "a made-up receipt"}')).toEqual({ meal: false, dish: "" });
    expect(readLook('```json\n{"meal": false}\n```')).toEqual({ meal: false, dish: "" });
    expect([readLook('{"meal": "yes"}'), readLook("not json"), readLook('{"meal": true, "dish": "lemon chi')]).toEqual([null, null, null]);
    expect([readScore('{"score": 8, "why": "x"}'), readScore('{"score": "7"}'), readScore('{"score": 14}'), readScore("nothing"), readScore('{"score": null}')]).toEqual([8, 7, 10, null, null]);
    expect(readSorted('{"kinds": [["meal", "place"], ["receipt", "receipt"]]}', 2)).toEqual([{ kind: "meal", notMeal: "place" }, { kind: "receipt", notMeal: "receipt" }]);
    expect(readSorted('{"kinds": [["meal", "place"]]}', 2)).toBeNull();
    expect(readSorted('{"kinds": [["spaceship", "place"]]}', 1)).toBeNull();
    expect(readSorted('{"kinds": [["meal", "meal"]]}', 1)).toBeNull();
    expect(scorePrompt("dinner", 'a "made-up" salmon')).toContain("\"a 'made-up' salmon\"");
  });
});

describe("finding this machine's models", () => {
  const folder = mkdtempSync(join(tmpdir(), "reconcile-models-"));
  afterAll(() => rmSync(folder, { recursive: true, force: true }));
  const home = join(folder, "home");
  const cache = join(home, ".cache", "life-archive");
  const place = (path: string) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, "");
  };
  place(join(cache, "photo-meals", "venv", "bin", "python"));
  place(join(cache, "models", "siglip2-so400m-patch14-384", "config.json"));
  place(join(cache, "models", "gemma4-12b", "gemma-4-12B-it-Q4_0.gguf"));
  place(join(cache, "models", "gemma4-12b", "mmproj-gemma-4-12B-it-Q8_0.gguf"));
  place(join(cache, "models", "gemma4-12b", "mmproj-other-Q8_0.gguf"));
  place(join(cache, "llama.cpp", "llama-b12284", "llama-server"));
  place(join(cache, "llama.cpp", "llama-b12835", "llama-server"));
  // A checkout with no .env.local: nothing is named but what the environment names here.
  const root = join(folder, "checkout");
  mkdirSync(root);

  it("takes each where it is kept by default, the newest llama.cpp and the projector most like the model", () => {
    const setup = lookSetup({ env: {}, root, home });
    expect(setup).toMatchObject({
      missing: null,
      python: join(cache, "photo-meals", "venv", "bin", "python"),
      siglip: join(cache, "models", "siglip2-so400m-patch14-384"),
      model: join(cache, "models", "gemma4-12b", "gemma-4-12B-it-Q4_0.gguf"),
      projector: join(cache, "models", "gemma4-12b", "mmproj-gemma-4-12B-it-Q8_0.gguf"),
      server: join(cache, "llama.cpp", "llama-b12835", "llama-server"),
    });
    expect(findLlamaServer(join(cache, "llama.cpp", "llama-b12284", "llama-server"))).toBe(join(cache, "llama.cpp", "llama-b12284", "llama-server"));
    expect(findProjector(join(folder, "nowhere", "model.gguf"))).toBeNull();
  });

  it("says what is missing, and which setting names another place", () => {
    expect(lookSetup({ env: { PHOTO_LOOK_PYTHON: join(folder, "none") }, root, home }).missing).toMatch(/SigLIP2's Python is not on this machine .*PHOTO_LOOK_PYTHON/);
    expect(lookSetup({ env: { PHOTO_LOOK_SIGLIP: join(cache, "models", "gemma4-12b") }, root, home }).missing).toMatch(/SigLIP2 is not in its folder/);
    expect(lookSetup({ env: { LIFE_ARCHIVE_MODELS: join(folder, "elsewhere") }, root, home }).missing).toMatch(/SigLIP2 is not in its folder .*elsewhere/);
    expect(lookSetup({ env: { PHOTO_LOOK_MODEL: join(folder, "none.gguf") }, root, home }).missing).toMatch(/Gemma is not on this machine/);
    expect(lookSetup({ env: { LLAMA_CPP_HOME: join(folder, "none") }, root, home }).missing).toMatch(/llama-server is not on this machine/);
  });
});
