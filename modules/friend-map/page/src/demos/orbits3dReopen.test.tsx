// @vitest-environment jsdom
// Orbits 3D opened again with its camera kept tilted (Orbits3D.tsx, keptCamera): the names are in the scene from the
// first frame, so its first frames draw everyone, each as a sphere or as the name standing in for one. It drew neither
// (no name, and no sphere for whoever is named) until the camera moved, as the names were made ready only once the sky
// was there, and the sky was made after them. Drawn in jsdom on a made-up sky of three, with a stand-in for the WebGL
// sky that keeps each frame it is given, and a names atlas that only says where each name is.

import { installSkin, OnSkin } from "../../../testing/drawn.tsx";
import { render } from "@testing-library/react";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { provideApp, type AppApi } from "../appApi.ts";
import { DEFAULT_SETTINGS } from "../settings.ts";
import type { DemoModel, DemoPerson } from "./model.ts";
import type { NameLook } from "./orbits3dNames.ts";
import type { Sprite } from "./orbits3dGl.ts";

const sky = vi.hoisted(() => ({ frames: [] as Sprite[][] }));
vi.mock("./orbits3dGl.ts", async (original) => {
  const gl = await original<typeof import("./orbits3dGl.ts")>();
  class StandInSky {
    static on() {
      return new StandInSky();
    }
    photoShown = false;
    faces() {}
    photo() {}
    names() {}
    draw(sprites: readonly Sprite[]) {
      sky.frames.push([...sprites]);
    }
    dispose() {}
  }
  return { ...gl, SkyGl: StandInSky };
});
vi.mock("./orbits3dNames.ts", async (original) => {
  const names = await original<typeof import("./orbits3dNames.ts")>();
  class StandInAtlas {
    build(looks: NameLook[]) {
      return { canvas: {}, slots: new Map(looks.map((look) => [names.nameKey(look), { uv: [0, 0, 1, 1], wide: 20, tall: 8 }])) };
    }
  }
  return { ...names, NameAtlas: StandInAtlas };
});

const { Orbits3DMap, keptCamera } = await import("./Orbits3D.tsx");
const { HOLLOW, NAME, SPHERE } = await import("./orbits3dGl.ts");

const person = (id: number, name: string, closeness: number): DemoPerson => ({
  id, name, aliases: [], tags: [], note: "", shouldReachOut: false, identiconSeed: name, identiconHue: null, location: null, unknown: false,
  total: 100 * closeness, direct: 100 * closeness, directFromMe: 50 * closeness, directFromThem: 50 * closeness, groupFromMe: 0, groupFromThem: 0,
  myShare: 0.5, openingsByMe: 1, openingsByThem: 1, reactionsFromMe: 0, reactionsFromThem: 0, firstAt: Date.now() - 4e9, lastAt: Date.now() - 1e8,
  series: [40 * closeness, 60 * closeness], seriesMe: [20 * closeness, 30 * closeness], seriesThem: [20 * closeness, 30 * closeness],
  closeness: [closeness, closeness], rank: [4 - closeness, 4 - closeness], community: -1,
} as unknown as DemoPerson);
const PEOPLE = [person(1, "Ada Sample", 3), person(2, "Bruno Example", 2), person(3, "Cleo Standin", 1)];
const MODEL = { now: Date.now(), months: ["2026-01", "2026-02"], people: PEOPLE, groups: [], links: [], settings: DEFAULT_SETTINGS, archivedCount: 0, hideEntries: [], hiddenCount: 0 } as unknown as DemoModel;

provideApp({ mePhoto: async () => null } as unknown as AppApi);

let remove: () => void = () => {};
beforeAll(() => {
  remove = installSkin();
  // Reduced motion: everyone is in place from the first frame, with no entrance to wait for.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(prefers-reduced-motion: reduce)",
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterAll(() => {
  remove();
  vi.unstubAllGlobals();
});

test("opened again while tilted, the first frames draw everyone, as a sphere or as their name", () => {
  // Left tilted well past where the names move into the scene, as switching views and back keeps it.
  keptCamera.current = { bearing: 0.4, tilt: 0.9 };
  render(
    <OnSkin>
      <Orbits3DMap model={MODEL} width={800} height={600} inset={60} hover={() => {}} open={() => {}} />
    </OnSkin>,
  );
  const frame = sky.frames.at(-1)!;
  const drawn = (modes: number[]) => frame.filter((sprite) => modes.includes(sprite.mode)).length;
  // Some are named (as the names fit), and everyone is there: those named by their name alone, the rest as spheres.
  expect(drawn([NAME])).toBeGreaterThan(0);
  expect(drawn([NAME, SPHERE, HOLLOW])).toBe(PEOPLE.length);
});
