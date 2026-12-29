// The zone line, drawn from a made-up split: zones in order, each as wide as its share, an empty zone left out; a split
// logged in Rituals is drawn alike but labelled his estimate, not counted from heart rate. And the heart rate chart's
// zones, from made-up limits: each zone's band, the zone a heart rate is in, and each number of the scale set level with
// its zone's line; with no zones, a scale of round heart rates (Chart.test.ts has the scales' arithmetic).

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Zone } from "../wire.ts";
import { HeartRateChart, ZoneLine, zoneBands, zoneOf } from "./Drawings.tsx";

const zone = (n: number, share: number): Zone => ({ zone: n, share, time: share > 0 ? `${share} min` : null, from: null });
const SPLIT = [zone(3, 40), zone(1, 20), zone(2, 40), zone(4, 0)];
const draw = (logged?: boolean) => renderToStaticMarkup(createElement(ZoneLine, { zones: SPLIT, logged }));

describe("ZoneLine", () => {
  it("draws the zones in order, each as wide as its share, leaving out an empty one", () => {
    const html = draw();
    expect([...html.matchAll(/zone--(\d)/g)].map((m) => m[1])).toEqual(["1", "2", "3"]);
    expect([...html.matchAll(/flex-grow:(\d+)/g)].map((m) => m[1])).toEqual(["20", "40", "40"]);
    expect(html).toContain('aria-label="Time in zones: ');
    expect(html).not.toContain("logged");
  });

  it("draws a logged split the same way, labelled his estimate", () => {
    const html = draw(true);
    expect([...html.matchAll(/zone--(\d)/g)].map((m) => m[1])).toEqual(["1", "2", "3"]);
    expect(html).toContain("as you logged it in Rituals (your estimate, not counted from heart rate)");
  });
});

/** Made-up zones as the archive counts them: zone 1 open below, zones 2 to 5 from 120, 140, 150 and 160 bpm. */
const LIMITS: Zone[] = [null, 120, 140, 150, 160].map((from, i) => ({ zone: i + 1, share: 20, time: "1:00", from }));

describe("the heart rate chart's zones", () => {
  it("bands each zone from its limit to the next's, zone 1 open below and zone 5 above", () => {
    expect(zoneBands(LIMITS)).toEqual([
      { zone: 1, from: null, to: 120 },
      { zone: 2, from: 120, to: 140 },
      { zone: 3, from: 140, to: 150 },
      { zone: 4, from: 150, to: 160 },
      { zone: 5, from: 160, to: null },
    ]);
  });

  it("puts a heart rate in the zone whose band holds it, a limit in the zone it starts", () => {
    const bands = zoneBands(LIMITS);
    expect([90, 119, 120, 145, 160, 190].map((bpm) => zoneOf(bands, bpm))).toEqual([1, 1, 2, 3, 5, 5]);
    // Zones with a lower limit to the first (Polar's own): under it, no zone.
    expect(zoneOf(zoneBands(LIMITS.map((z) => ({ ...z, from: z.from ?? 100 }))), 95)).toBeNull();
  });

  it("sets each number of the scale level with its zone's line, and reaches the top zone's band", () => {
    const series: Array<[number, number]> = [[0, 100], [600, 130], [1200, 145]];
    const html = renderToStaticMarkup(createElement(HeartRateChart, { series, average: 125, zones: LIMITS }));
    // The plot runs from 90 (under the lowest, 100) to 170 (over zone 5's 160): each limit's number sits where its line does;
    // the times every five minutes, 20:00 at the plot's end a line without its number.
    const tops = Object.fromEntries([...html.matchAll(/<span style="top:([\d.]+)%">(\d+)<\/span>/g)].map((m) => [m[2], Number(m[1])]));
    expect(tops).toEqual({ 120: 62.5, 140: 37.5, 150: 25, 160: 12.5 });
    expect([...html.matchAll(/ex-chart__band zone--(\d)/g)].map((m) => m[1])).toEqual(["1", "2", "3", "4", "5"]);
    expect([...html.matchAll(/<span style="left:([\d.]+)%"[^>]*>([\d:]+)<\/span>/g)].map((m) => m[2])).toEqual(["0:00", "5:00", "10:00", "15:00"]);
  });

  it("with no zones, scales round heart rates, each number level with its line, and draws no band", () => {
    const series: Array<[number, number]> = [[0, 101], [600, 133], [1200, 158]];
    const html = renderToStaticMarkup(createElement(HeartRateChart, { series, average: 130 }));
    // 96 to 163 on steps of 20: 80 to 180, six marks; each number at its line's height.
    const tops = Object.fromEntries([...html.matchAll(/<span style="top:([\d.]+)%">(\d+)<\/span>/g)].map((m) => [m[2], Number(m[1])]));
    expect(tops).toEqual({ 80: 100, 100: 80, 120: 60, 140: 40, 160: 20, 180: 0 });
    expect(html).not.toContain("ex-chart__band");
  });
});
