// The options `npm run archive` parses, the core's and the modules' as one (commandOptions.ts): an option several name
// alike is one option, and one named two ways stops the command, saying who declared it how.

import { describe, expect, it } from "vitest";
import { mergedOptions } from "./commandOptions.ts";

describe("the archive's command options", () => {
  it("takes the core's and each module's as one, an option several declare alike once", () => {
    const merged = mergedOptions(
      { json: { type: "boolean" }, help: { type: "boolean", short: "h" } },
      [
        { id: "garden", options: { day: { type: "string" }, json: { type: "boolean" } } },
        { id: "notebook", options: { day: { type: "string" }, tag: { type: "string", multiple: true } } },
        { id: "quiet" },
      ],
    );
    expect(merged).toEqual({ json: { type: "boolean" }, help: { type: "boolean", short: "h" }, day: { type: "string" }, tag: { type: "string", multiple: true } });
  });

  it("refuses an option declared two ways, naming each", () => {
    expect(() => mergedOptions({ last: { type: "string" } }, [{ id: "garden", options: { last: { type: "boolean" } } }])).toThrow(
      "the archive's commands declare an option two ways, so none can be read: --last is a string to the core, and a boolean to the garden module",
    );
    expect(() => mergedOptions({}, [{ id: "garden", options: { tag: { type: "string" } } }, { id: "notebook", options: { tag: { type: "string", multiple: true } } }])).toThrow(
      "--tag is a string to the garden module, and a string, several to the notebook module",
    );
  });
});
