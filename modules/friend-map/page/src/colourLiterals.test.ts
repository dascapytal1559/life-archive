// The colours friend-map's page writes in code, file by file, held so they cannot go back up: the page's whole look is
// its skin (friendMap.tokens.css), and a view that paints in code takes its colours from there (demos/drawnColours.ts).
// A colour literal is a hex colour (#rgb, #rgba, #rrggbb, #rrggbbaa) or the start of rgb(, rgba(, hsl(, hsla( or oklch(
// in a string or a template, read from the code's syntax tree, so a comment, a function named rgb() and a regular
// expression are not one. Colours written as numbers (a shader's vec3, a float array) are not seen here.
//
// Each file that keeps any is listed with its number and why. A file over its number fails; a file under it asks for the
// number to be lowered; a file not listed may write none.

import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;

/** What each file that keeps colour literals keeps, and why. */
const KEPT: Record<string, { count: number; why: string }> = {
  "demos/orbitsTheme.ts": { count: 2, why: "data: Orbits' theme setting's orange preset (and default) and its first custom colour offered" },
  "demos/themeColour.ts": { count: 1, why: "a rule: rgba(), the drawn views' one way to fade a #rrggbb" },
  "demos/webColour.ts": { count: 2, why: "data: the Spider web's colour setting's Amber swatch (held to Amber's strands, --fm-web-strand, by webTheme.test.ts) and its first custom colour offered" },
};

const COLOUR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?|oklch)\(/gi;

/** The colour literals in a file's code: in its strings, its JSX attributes' strings and its templates' text. */
function colourLiterals(code: string, lang: "ts" | "tsx"): string[] {
  const found: string[] = [];
  const visit = (node: unknown): void => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const { type, value } = node as { type?: string; value?: unknown };
    if (type === "Literal" && typeof value === "string") found.push(...(value.match(COLOUR) ?? []));
    if (type === "TemplateElement") found.push(...((value as { raw: string }).raw.match(COLOUR) ?? []));
    for (const [key, child] of Object.entries(node)) if (key !== "parent") visit(child);
  };
  visit(parseAst(code, { lang }));
  return found;
}

/** Every code file of the page's but its tests, by path from page/src/. */
function sources(dir = SRC): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [relative(SRC, path)] : [];
  });
}

describe("the colour literals friend-map's page writes in code", () => {
  it("counts a colour in a string, an attribute or a template, and nothing in a comment, a call or a pattern", () => {
    const code = [
      `// "#ffffff" in a comment, and rgb( too`,
      `/* "rgba(0, 0, 0, 0)" */`,
      `const a = "#ffb347", b = 'rgba(57, 216, 255, 0.07)';`,
      "const c = `rgba(${r}, ${g}, ${b}, 1)`, d = `vec3(0.07, 0.62, 1.0)`;",
      `const e = rgb(hex), f = /^#?([0-9a-f]{6})$/i, g = "#define", h = "#1", i = "oklch(0.8 0.1 200)";`,
      `const j = <circle fill="#fff" stroke={k} />;`,
    ].join("\n");
    expect(colourLiterals(code, "tsx")).toEqual(["#ffb347", "rgba(", "rgba(", "oklch(", "#fff"]);
  });

  it("holds each file to its number, and a file not listed to none", () => {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const file of sources()) {
      const count = colourLiterals(readFileSync(join(SRC, file), "utf8"), file.endsWith(".tsx") ? "tsx" : "ts").length;
      const kept = KEPT[file];
      if (kept) seen.add(file);
      const allowed = kept?.count ?? 0;
      if (count > allowed) {
        problems.push(`${file} writes ${count} colour literals, over its ${allowed}: take the colour from the skin (friendMap.tokens.css, read through demos/drawnColours.ts)`);
      } else if (count < allowed) {
        problems.push(`${file} writes ${count} colour literals, fewer than its ${allowed}: lower it in colourLiterals.test.ts${count === 0 ? " (take it off the list)" : ""}`);
      }
    }
    for (const file of Object.keys(KEPT)) if (!seen.has(file)) problems.push(`${file} is listed but is not a code file of the page's: take it off the list`);
    expect(problems).toEqual([]);
  });
});
