// Which host plans which platform (plan.ts's hostPlan), the site host's shadow of a platform its owner still makes
// (shadowTask), and the settings that say so (hosting.ts): made-up events and settings, never the archive's.

import { describe, expect, it } from "vitest";
import { Schema } from "life-archive/sdk/server.ts";
import { FriendMapSettings, hostingOf } from "./hosting.ts";
import { ALL_ON_MAC, type ExportEvent, type Hosting, hostPlan, shadowTask } from "./plan.ts";

let n = 0;
const event = (fields: Partial<ExportEvent> & Pick<ExportEvent, "kind" | "at">): ExportEvent => ({ id: `made-up-event-${String(++n).padStart(4, "0")}`, ...fields });
const covers = { "instagram-dyi": Date.parse("2026-11-20T12:00:00Z"), "facebook-dyi": Date.parse("2026-11-20T12:00:00Z"), "messenger-export": null, "discord-package": null };
const shadowing: Hosting = { hosts: { instagram: "mac", facebook: "mac", messenger: "mac", discord: "mac" }, shadow: ["instagram"] };

describe("a host's plan", () => {
  it("is the whole plan on this Mac while every platform is the Mac's, and nothing on the site host", () => {
    const mac = hostPlan("mac", ALL_ON_MAC, [], [], covers, "2026-11-26");
    expect(mac.tasks.map((t) => t.platform)).toEqual(["instagram", "facebook", "messenger", "discord"]);
    expect(hostPlan("site-host", ALL_ON_MAC, [], [], covers, "2026-11-26").tasks).toEqual([]);
  });

  it("keeps a platform moved to the site host off the Mac's plan and on the site host's, never on both", () => {
    const moved: Hosting = { ...ALL_ON_MAC, hosts: { ...ALL_ON_MAC.hosts, instagram: "site-host" } };
    expect(hostPlan("mac", moved, [], [], covers, "2026-11-26").tasks.map((t) => t.platform)).toEqual(["facebook", "messenger", "discord"]);
    expect(hostPlan("site-host", moved, [], [], covers, "2026-11-26").tasks).toEqual([{ platform: "instagram", do: "request", from: "2026-11-19", to: "2026-11-25" }]);
  });
});

describe("a shadow", () => {
  const theirs = [event({ kind: "requested", platform: "instagram", at: "2026-11-25T07:10:00Z", from: "2026-11-19", to: "2026-11-25" })];

  it("asks nothing until its owner has asked, then the owner's range as it was", () => {
    expect(shadowTask("instagram", [], [], "2026-11-26")).toBeNull();
    expect(hostPlan("site-host", shadowing, [], theirs, covers, "2026-11-27").tasks).toEqual([{ platform: "instagram", do: "request", from: "2026-11-19", to: "2026-11-25" }]);
  });

  it("checks its own request until it is downloaded, then asks nothing until the owner asks again", () => {
    const asked = [event({ kind: "requested", platform: "instagram", at: "2026-11-25T08:00:00Z", from: "2026-11-19", to: "2026-11-25" })];
    expect(shadowTask("instagram", theirs, asked, "2026-11-26")).toEqual({ platform: "instagram", do: "check", requested: "2026-11-25", from: "2026-11-19", to: "2026-11-25" });
    const got = [...asked, event({ kind: "downloaded", platform: "instagram", at: "2026-11-26T08:00:00Z", files: [] })];
    expect(shadowTask("instagram", theirs, got, "2026-11-27")).toBeNull();
    const again = [...theirs, event({ kind: "requested", platform: "instagram", at: "2026-12-02T07:10:00Z", from: "2026-11-25", to: "2026-12-01" })];
    expect(shadowTask("instagram", again, got, "2026-12-03")).toEqual({ platform: "instagram", do: "request", from: "2026-11-25", to: "2026-12-01" });
  });

  it("is the site host's alone, and only of a platform another host owns", () => {
    // The Mac plans its own platform from its own events alone (none here): the shadow changes nothing of its.
    expect(hostPlan("mac", shadowing, [], theirs, covers, "2026-11-27").tasks.filter((t) => t.platform === "instagram")).toEqual([{ platform: "instagram", do: "request", from: "2026-11-19", to: "2026-11-26" }]);
    const ownedAndShadowed: Hosting = { hosts: { ...shadowing.hosts, instagram: "site-host" }, shadow: ["instagram"] };
    expect(hostPlan("site-host", ownedAndShadowed, [], theirs, covers, "2026-11-27").tasks).toEqual([{ platform: "instagram", do: "request", from: "2026-11-19", to: "2026-11-26" }]);
  });
});

describe("the settings' hosting", () => {
  const decode = (own: unknown) => hostingOf(Schema.decodeUnknownSync(FriendMapSettings)(own, { onExcessProperty: "error" }));

  it("takes the README's example, naming one platform's host: every other platform stays on this Mac", () => {
    expect(decode({ exports: { hosts: { instagram: "site-host" }, shadow: ["facebook"] } })).toEqual({
      hosts: { instagram: "site-host", facebook: "mac", messenger: "mac", discord: "mac" },
      shadow: ["facebook"],
    });
  });

  it("is every platform on this Mac, shadowing none, with no section", () => {
    expect(decode({})).toEqual(ALL_ON_MAC);
  });

  it("refuses a platform or a host it does not know", () => {
    expect(() => decode({ exports: { hosts: { myspace: "mac" } } })).toThrow();
    expect(() => decode({ exports: { hosts: { instagram: "elsewhere" } } })).toThrow();
    // The Cua Space made exports until 8 December 2026; no host is called that any more.
    expect(() => decode({ exports: { hosts: { instagram: "cua" } } })).toThrow();
  });
});
