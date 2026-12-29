// The check that no page sets the tab's title as it runs (titleWrites.ts), on made-up code, and on the repository: every
// code file of the core's and of each first-party module's.

import { describe, expect, it } from "vitest";
import { repositoryTitleWrites, titleWritesIn } from "./titleWrites.ts";

describe("where code sets the tab's title", () => {
  it("is document.title, read or written, and the document's <title> asked for by a selector", () => {
    const code = ['document.title = "Pond · Life archive";', "const was = document . title;", 'document.querySelector("title")!.textContent = "x";', "const name = page.title;"].join("\n");
    expect(titleWritesIn(code, "viewer/Pond.tsx")).toEqual(["1: document.title", "2: document.title", "3: querySelector(\"title"]);
  });

  it("is a component's <title> outside an <svg>, which React makes the document's; inside one it is the drawing's own", () => {
    const code = [
      "const Tab = () => <title>Pond</title>;",
      "const Chart = () => (",
      '  <svg viewBox="0 0 2 2">',
      "    <circle r={1}><title>a point</title></circle>",
      "    <svg><title>nested</title></svg>",
      '    <svg aria-hidden="true" />',
      "  </svg>",
      ");",
      "const After = () => <title>Meadow</title>;",
    ].join("\n");
    expect(titleWritesIn(code, "viewer/Chart.tsx")).toEqual(["1: a <title> outside an <svg>", "9: a <title> outside an <svg>"]);
    // An <svg> closed at once is closed, though an attribute of it holds a `>`, in an expression or a quoted value.
    const closed = ["const Icon = () => <svg onClick={() => go()} />;", 'const Mark = () => <svg aria-label="a > b" style={{ width: 2 }} />;', "const Tab = () => <title>Pond</title>;"].join("\n");
    expect(titleWritesIn(closed, "viewer/Icon.tsx")).toEqual(["3: a <title> outside an <svg>"]);
    // However deep an expression's braces go, and whatever its strings hold.
    const deep = [
      "const Icon = () => <svg onClick={() => { if (a) { go({ to: \"b>\" }); } }} />;",
      "const Mark = () => <svg style={{ a: { b: `c>${d}` } }} />;",
      "const Tab = () => <title>Pond</title>;",
      "const Chart = () => <svg data-a={{ b: { c: 1 } }}><title>a point</title></svg>;",
    ].join("\n");
    expect(titleWritesIn(deep, "viewer/Icon.tsx")).toEqual(["3: a <title> outside an <svg>"]);
    // A script with no JSX may hold an html's <title> in a string (a page it answers): that is no component's.
    expect(titleWritesIn('const page = "<title>Life Archive</title>";', "server/page.ts")).toEqual([]);
  });

  it("is never a comment's", () => {
    expect(titleWritesIn("// The tab's title is not document.title's\n/* <title> */ const a = 1;", "viewer/Pond.tsx")).toEqual([]);
  });
});

describe("the repository", () => {
  it("sets the tab's title nowhere: the server writes the archive's one into every page (server/tabTitle.ts)", () => {
    expect(repositoryTitleWrites()).toEqual([]);
  });
});
