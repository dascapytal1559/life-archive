// start_here's text (guide.ts) and the door's list of what is installed and not running (door.ts's offParts) when the
// server was started without modules: said first, since when and why, every module installed listed as not loaded, and
// none of them under "What could be added", "Switched off here" or "What could not be loaded", whatever the registry
// says of it; and in a start with modules, how one that could be added is added, and by whom. On made-up modules; the rest of the guide is held by mcp.test.ts.

import { describe, expect, it } from "vitest";
import { StartRecord } from "../modules/record.ts";
import { offParts } from "./door.ts";
import { guideText, type GuideFacts } from "./guide.ts";

const facts = (given: Partial<GuideFacts>): GuideFacts => ({ owner: null, timeZone: "UTC", now: "now", today: "2026-11-19", agent: "tester", grants: [], parts: [], off: [], ...given });

const found = (id: string) => ({ id, folder: `/made-up/modules/${id}`, mark: "ready" as const, lines: { name: id, tracks: "Made up.", suggestWhen: ["try it"], needs: [] }, pages: [] });

describe("start_here in a start without modules", () => {
  it("says so first, since when and why, and lists every module installed as not loaded, and as nothing else", () => {
    const record = new StartRecord({ on: [], off: [], broken: [], notLoaded: [found("pond"), found("shed")], coreOnly: { since: "2026-11-19T08:00:00.000Z", why: "the shed\nends the server" } }, 0);
    const off = offParts(record);
    expect(off).toEqual([{ id: "pond", entry: null, notLoaded: true }, { id: "shed", entry: null, notLoaded: true }]);
    const guide = guideText(facts({ off, coreOnly: record.coreOnly }));
    expect(guide).toContain(
      "\n## Started without modules\n\nThe archive's server was started without modules, as its owner asked (`npm run modules -- core-only on`) since 2026-11-19T08:00:00.000Z, because: the shed ends the server. Every module switched on here is installed and not loaded, so nothing of any is offered: `pond`, `shed`.",
    );
    expect(guide.indexOf("## Started without modules")).toBeLessThan(guide.indexOf("## You"));
    expect(guide).toContain("ends this with `npm run modules -- core-only off` and restarts the server.");
    for (const heading of ["## What could be added", "Switched off here", "## What could not be loaded"]) expect(guide).not.toContain(heading);
  });

  it("never offers to add one not loaded, even one the registry could add", () => {
    const entry = { id: "pond", name: "Pond", mark: "ready" as const, repository: "modules/pond/", tracks: "What lives in the pond.", suggestWhen: ["keep a pond"], needs: [] };
    const guide = guideText(facts({ off: [{ id: "pond", entry, notLoaded: true }], coreOnly: { since: "2026-11-19T08:00:00.000Z", why: null } }));
    expect(guide).not.toContain("## What could be added");
    expect(guide).toContain("since 2026-11-19T08:00:00.000Z. Every module switched on here");
  });

  it("says nothing of it in a start with modules, where one switched off can be added", () => {
    const guide = guideText(facts({ off: offParts(new StartRecord({ on: [], off: [found("pond")], broken: [] }, 0)), coreOnly: null }));
    expect(guide).not.toContain("Started without modules");
    expect(guide).toContain("## What could be added");
    expect(guide).toContain("- **pond** (`pond`): Made up.");
    // How one is added, and by whom: never from the door; in the checkout, one command, after its README is shown.
    expect(guide).toContain("never add one from here.");
    expect(guide).toContain("there it is one command, `npm run modules -- on <id>`, after showing them the module's README (what it holds, what it needs), then a restart of the archive's server.");
  });
});

describe("start_here's rule for photos", () => {
  it("names no module's tool: a module's own part says which of its tools shows a picture, so none is named that is not offered", () => {
    const guide = guideText(facts({}));
    expect(guide).toContain("\n- **The pictures of the owner's camera roll** (their Photos library) are shown only that way, small and by id.");
    for (const name of ["photos_facts", "photos_pictures_content", "entry_photos_read"]) expect(guide).not.toContain(name);
    expect(guide).toContain("A photo they sent an agent, attached to a day or an entry, that agent alone may see again");
  });
});

describe("start_here's core rules", () => {
  it("name no tool: a module that is off offers none, so the core's rules (its time rule among them) name none of a module's", () => {
    const rules = guideText(facts({})).split("## The rules")[1]!.split("## What it holds")[0]!;
    // A tool's name is lower-case words joined by underscores (location_history_range, rituals_help).
    expect(rules.match(/\b[a-z]+(?:_[a-z]+)+\b/g)).toBeNull();
  });
});
