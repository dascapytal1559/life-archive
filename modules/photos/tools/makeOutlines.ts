// Writes viewer/outlines.ts, the globe's coasts and the borders between countries, from Natural Earth's 1:110m
// countries (public domain) as world-atlas packs them (its countries-110m.json, a TopoJSON file):
//
//   npm pack world-atlas@2.0.2 && tar -xzf world-atlas-2.0.2.tgz
//   node modules/photos/tools/makeOutlines.ts package/countries-110m.json
//
// An arc of the file that one country alone uses is a coast; one that two share is a border. Each is kept as its
// points, a hundredth of a degree apiece, so the page needs no map service and asks nobody where anything is.

import { readFileSync, writeFileSync } from "node:fs";

interface Topology {
  readonly transform: { readonly scale: [number, number]; readonly translate: [number, number] };
  readonly arcs: Array<Array<[number, number]>>;
  readonly objects: { readonly countries: { readonly geometries: ReadonlyArray<{ readonly type: string; readonly arcs: unknown }> } };
}

const source = process.argv[2];
if (!source) throw new Error("give the path of world-atlas's countries-110m.json");
const topology = JSON.parse(readFileSync(source, "utf8")) as Topology;
const { scale, translate } = topology.transform;

// How many countries use each arc (a negative index is the arc run backwards: ~i).
const users = new Array<Set<number>>(topology.arcs.length);
const walk = (arcs: unknown, country: number): void => {
  if (typeof arcs === "number") { const i = arcs < 0 ? ~arcs : arcs; (users[i] ??= new Set()).add(country); }
  else if (Array.isArray(arcs)) for (const inner of arcs) walk(inner, country);
};
topology.objects.countries.geometries.forEach((geometry, country) => walk(geometry.arcs, country));

// Each arc as [border, count, lat, lon, lat, lon, ...], each a whole number of hundredths of a degree.
const values: number[] = [];
let coasts = 0, borders = 0;
topology.arcs.forEach((arc, i) => {
  const used = users[i]?.size ?? 0;
  if (used === 0) return;
  let x = 0, y = 0;
  const points = arc.map(([dx, dy]) => { x += dx; y += dy; return [Math.round((y * scale[1] + translate[1]) * 100), Math.round((x * scale[0] + translate[0]) * 100)] as const; });
  if (used > 1) borders++; else coasts++;
  values.push(used > 1 ? 1 : 0, points.length, ...points.flat());
});
const bytes = Buffer.from(Int16Array.from(values).buffer).toString("base64");
const lines = bytes.match(/.{1,120}/g) ?? [];

const file = `// The globe's coasts and the borders between countries: Natural Earth's 1:110m countries (public domain,
// naturalearthdata.com, as world-atlas packs them), an arc a coast when one country alone has it and a border when two
// share it. Written by tools/makeOutlines.ts (${coasts} coasts, ${borders} borders); do not edit it by hand.

const OUTLINE_BITS = [
${lines.map((line) => `  "${line}",`).join("\n")}
].join("");

export interface Outline {
  /** A border between two countries, else a coast. */
  readonly border: boolean;
  /** Its points, [lat, lon] in degrees. */
  readonly points: ReadonlyArray<readonly [number, number]>;
}

let outlines: Outline[] | null = null;

/** Every coast and border, in the order Natural Earth gives them. */
export function allOutlines(): readonly Outline[] {
  if (outlines) return outlines;
  const raw = Uint8Array.from(atob(OUTLINE_BITS), (c) => c.charCodeAt(0)), values = new Int16Array(raw.buffer);
  const made: Outline[] = [];
  for (let k = 0; k < values.length;) {
    const border = values[k] === 1, count = values[k + 1]!, points: Array<[number, number]> = [];
    for (let p = 0; p < count; p++) points.push([values[k + 2 + p * 2]! / 100, values[k + 3 + p * 2]! / 100]);
    made.push({ border, points });
    k += 2 + count * 2;
  }
  return (outlines = made);
}
`;
writeFileSync(new URL("../viewer/outlines.ts", import.meta.url), file);
console.log(`${coasts} coasts, ${borders} borders, ${values.length * 2} bytes`);
