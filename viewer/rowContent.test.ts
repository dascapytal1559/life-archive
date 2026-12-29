// What draws the content behind a table's rows (rowContent.ts): each loaded module's, in the modules' order (friend
// map's chat and the AI usage module's session behind their own tables among them: each module's own test's), none of
// the core's own and none for a table nobody draws, and a table's one owner: a second declaration for it left out and
// said once on the console's error log, naming the module.

import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import type { ViewerDefinition } from "../sdk/viewer.ts";
import type { ModuleViewer } from "./modules.ts";
import { contentByKind, rowContentOf, type RowContent } from "./rowContent.ts";

const modules = vi.hoisted(() => ({ loaded: [] as ModuleViewer[] }));
vi.mock("./modules.ts", () => ({ moduleViewers: () => modules.loaded }));

const drawing = (kind: string, label: string): RowContent => ({ kind, label, open: () => null });
const declaring = (id: string, content: ViewerDefinition["content"]): ModuleViewer => ({ id, viewer: { aspects: [], views: [], content } });

let said: MockInstance<typeof console.error>;
beforeEach(() => {
  said = vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  modules.loaded = [];
  said.mockRestore();
});

describe("what is behind a table's rows", () => {
  it("is nothing with no module loaded: the core draws none of its own", () => {
    // The Messages table's chat is friend map's, the LLM table's session the AI usage module's (their viewer.tsx's `content`).
    expect(rowContentOf("messages")).toBeUndefined();
    expect(rowContentOf("llm")).toBeUndefined();
    expect(contentByKind([]).size).toBe(0);
  });

  it("is a loaded module's for a table of its own, and none for a table nobody draws", () => {
    const tastings = drawing("tastings", "Show the tasting notes");
    modules.loaded = [declaring("cellar", [tastings]), { id: "broken", failed: "its viewer.tsx did not load" }, declaring("garden", undefined)];
    expect(rowContentOf("tastings")).toBe(tastings);
    expect(rowContentOf("calls")).toBeUndefined();
    expect([...contentByKind(modules.loaded).keys()]).toEqual(["tastings"]);
    expect(said).not.toHaveBeenCalled();
  });

  it("keeps a table's first owner, a module before the next, and says each second once, naming its module", () => {
    const first = drawing("tastings", "Show the tasting notes");
    const thread = drawing("letters", "Show the thread");
    modules.loaded = [
      declaring("cellar", [first, thread]),
      declaring("garden", [drawing("tastings", "Show the garden's notes"), drawing("letters", "Show the garden's letters")]),
    ];
    expect(rowContentOf("tastings")).toBe(first);
    expect(rowContentOf("letters")).toBe(thread);
    expect(said.mock.calls.map(([words]) => words)).toEqual([
      "The garden module's page declares what draws the tastings table's rows, which the cellar module draws already; a table has one owner, so its is left out.",
      "The garden module's page declares what draws the letters table's rows, which the cellar module draws already; a table has one owner, so its is left out.",
    ]);
  });

  it("reads the modules as it is asked, so modules loaded after this file loaded are heard", () => {
    expect(rowContentOf("tastings")).toBeUndefined();
    modules.loaded = [declaring("cellar", [drawing("tastings", "Show the tasting notes")])];
    expect(rowContentOf("tastings")?.label).toBe("Show the tasting notes");
  });
});
