import { describe, expect, it } from "vitest";
import { isLand } from "./land.ts";
import { allOutlines } from "./outlines.ts";
import { BORDER, COAST, fillDots, globeDots, GLOBE_RADIUS, LAND, lineDots, onGlobe, SEA } from "./globe.ts";
import { colour, globe, guideCount, hsl, ownTime, rings, SHAPE_DOTS, towersOf, type LayoutInput } from "./layouts.ts";

const at = (positions: Float32Array, i: number) => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!] as const;
const input = (photos: Array<{ taken: string; zone?: number | null; lat?: number; lon?: number; place?: string; rgb?: [number, number, number] }>, colours = true): LayoutInput => ({
  taken: photos.map((p) => Date.parse(p.taken)),
  zone: photos.map((p) => p.zone ?? null),
  lat: photos.map((p) => p.lat ?? null),
  lon: photos.map((p) => p.lon ?? null),
  placeName: photos.map((p) => p.place ?? null),
  colours: colours ? Uint8Array.from(photos.flatMap((p) => p.rgb ?? [128, 128, 128])) : null,
});

describe("the land", () => {
  it("knows land from sea to the nearest degree", () => {
    expect(isLand(23, 10)).toBe(true); // the Sahara
    expect(isLand(-25, 134)).toBe(true); // the middle of Australia
    expect(isLand(0, -140)).toBe(false); // the Pacific
    expect(isLand(40, -40)).toBe(false); // the Atlantic
  });
  it("fills the land with some thousands of dots and dots the sea more thinly, the same every time", () => {
    const { land, sea } = fillDots();
    expect(land.length).toBeGreaterThan(8000);
    expect(land.length).toBeLessThan(16000);
    expect(land.every(([lat, lon]) => isLand(lat, lon))).toBe(true);
    expect(sea.some(([lat, lon]) => isLand(lat, lon))).toBe(false);
    expect(sea.length).toBeLessThan(land.length);
  });
  it("draws the coasts and the borders between countries, and no line along the 180th meridian", () => {
    const outlines = allOutlines();
    expect(outlines.some((outline) => outline.border)).toBe(true);
    expect(outlines.some((outline) => !outline.border)).toBe(true);
    const { coast, border } = lineDots(), lines = [...coast, ...border];
    expect(coast.length).toBeGreaterThan(2000);
    expect(border.length).toBeGreaterThan(2000);
    // A border dot between France and Germany is found near the Rhine (about 48.5°N, 7.6°E).
    expect(border.some(([lat, lon]) => Math.abs(lat - 48.5) < 0.6 && Math.abs(lon - 7.7) < 0.6)).toBe(true);
    // The dots along a line are about as far apart as asked, and none lies on the cut at the 180th meridian but where land meets it.
    expect(lines.filter(([, lon]) => Math.abs(lon) > 179.95).length).toBeLessThan(20);
  });
  it("keeps the land, the lines and the sea as one list, the guide dots of every arrangement", () => {
    const dots = globeDots(), { land, sea } = fillDots(), count = (kind: number) => dots.kind.filter((k) => k === kind).length;
    expect(guideCount()).toBe(dots.lat.length);
    expect(count(LAND)).toBe(land.length);
    expect(count(SEA)).toBe(sea.length);
    expect(count(COAST)).toBe(lineDots().coast.length);
    expect(count(BORDER)).toBe(lineDots().border.length);
  });
});

describe("rings", () => {
  it("reads a photo's day by its camera's own clock", () => {
    // 11 pm on New Year's Eve in a place 13 hours ahead is still the old year there, though the new one in UTC terms it is not yet either way.
    expect(ownTime(Date.parse("2024-12-31T12:00:00Z"), 780).year).toBe(2025);
    expect(ownTime(Date.parse("2024-12-31T12:00:00Z"), null).year).toBe(2024);
  });
  it("puts the same day of every year on one spoke, older years nearer the middle, and stacks a busy day", () => {
    const layout = rings(input([
      { taken: "2020-04-01T12:00:00Z" }, { taken: "2023-04-01T12:00:00Z" },
      ...Array.from({ length: 7 }, () => ({ taken: "2024-10-01T12:00:00Z" })),
    ]));
    expect(layout.positions).toHaveLength((9 + guideCount()) * 3);
    const [a, b] = [at(layout.positions, 0), at(layout.positions, 1)];
    const angle = (p: readonly number[]) => Math.atan2(p[0]!, -p[2]!), far = (p: readonly number[]) => Math.hypot(p[0]!, p[2]!);
    expect(angle(a)).toBeCloseTo(angle(b), 1);
    expect(far(a)).toBeLessThan(far(b));
    // Seven photos of one day: three storeys.
    const heights = Array.from({ length: 7 }, (_, k) => Math.round(at(layout.positions, 2 + k)[1] / 0.0072));
    expect(heights).toEqual([0, 0, 0, 1, 1, 1, 2]);
    expect(layout.labels.some((label) => label.text === "2020")).toBe(true);
  });
  it("draws nothing odd of an empty library", () => {
    expect(rings(input([])).positions).toHaveLength(guideCount() * 3);
  });
});

describe("the globe", () => {
  const length = (p: readonly number[]) => Math.hypot(p[0]!, p[1]!, p[2]!);
  it("gathers photos near each other into one tower and keeps far ones apart", () => {
    const { towers, unplaced } = towersOf([-41.29, -41.2, 35.68, null], [174.78, 174.9, 139.69, null]);
    expect(towers.map((tower) => tower.photos)).toEqual([[0, 1], [2]]);
    expect(unplaced).toEqual([3]);
  });
  it("stands a tower's photos on its place, newest further out, puts the unplaced in orbit, and names the tower", () => {
    const layout = globe(input([
      { taken: "2020-01-01T00:00:00Z", lat: -41.29, lon: 174.78, place: "Wellington" },
      { taken: "2021-01-01T00:00:00Z", lat: -41.29, lon: 174.78, place: "Wellington" },
      { taken: "2022-01-01T00:00:00Z" },
    ]));
    const [first, second, loose] = [at(layout.positions, 0), at(layout.positions, 1), at(layout.positions, 2)];
    const ground = onGlobe(-41.25, 174.75, 1), along = (p: readonly number[]) => (p[0]! * ground[0] + p[1]! * ground[1] + p[2]! * ground[2]) / length(p);
    expect(along(first)).toBeGreaterThan(0.999);
    expect(length(first)).toBeGreaterThan(GLOBE_RADIUS);
    expect(length(second)).toBeGreaterThan(length(first));
    expect(length(loose)).toBeGreaterThan(1);
    expect(layout.labels.filter((label) => label.big).map((label) => label.text)).toEqual(["Wellington", "No location"]);
    expect(layout.labels[0]!.small).toBe("2");
    expect(layout.labels.some((label) => label.text === "AUSTRALIA")).toBe(true);
    // The guide dots lie on the globe, and it hides what is behind it.
    expect(length(at(layout.positions, 3))).toBeCloseTo(GLOBE_RADIUS, 4);
    expect(layout.solid).toBe(GLOBE_RADIUS);
  });
  it("rests facing where most photos were taken", () => {
    const layout = globe(input(Array.from({ length: 5 }, () => ({ taken: "2020-01-01T00:00:00Z", lat: 35.68, lon: 139.69 }))));
    expect(layout.camera.yaw).toBeCloseTo((139.69 * Math.PI) / 180, 1);
    expect(layout.camera.pitch).toBeGreaterThan(0);
  });
  it("lays Rings' and Colour's extra guide dots on their first few thousand, so their shapes look as before", () => {
    const layout = rings(input([])), first = at(layout.positions, 5), again = at(layout.positions, 5 + SHAPE_DOTS);
    expect(guideCount()).toBeGreaterThan(SHAPE_DOTS);
    expect(again).toEqual(first);
  });
});

describe("colour", () => {
  it("turns a colour into hue, strength and lightness", () => {
    expect(hsl(1, 0, 0)).toEqual([0, 1, 0.5]);
    expect(hsl(0.5, 0.5, 0.5)).toEqual([0, 0, 0.5]);
    expect(hsl(0, 0, 1)[0]).toBeCloseTo(2 / 3, 5);
  });
  it("stands greys up the middle, light above dark, and strong colours outside", () => {
    const layout = colour(input([
      { taken: "2020-01-01T00:00:00Z", rgb: [250, 250, 250] }, { taken: "2020-01-02T00:00:00Z", rgb: [10, 10, 10] }, { taken: "2020-01-03T00:00:00Z", rgb: [230, 20, 20] },
    ]));
    const far = (p: readonly number[]) => Math.hypot(p[0]!, p[2]!), [white, black, red] = [at(layout.positions, 0), at(layout.positions, 1), at(layout.positions, 2)];
    expect(far(white)).toBeLessThan(0.06);
    expect(white[1]).toBeGreaterThan(black[1]);
    expect(far(red)).toBeGreaterThan(0.6);
  });
});
