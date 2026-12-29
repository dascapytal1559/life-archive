// modules/friend-map/docs/platforms.md's rows (platformsDoc.ts), held to friend map's connectors' manifests; the core's docs.test.ts holds
// the document to what it writes.

import { describe, expect, it } from "vitest";
import { MANIFESTS } from "../connectors/connectors.ts";
import { platformRows } from "./platformsDoc.ts";
import { isPlatform } from "../events.ts";

describe("modules/friend-map/docs/platforms.md", () => {
  it("modules/friend-map/docs/platforms.md has a row for each chat platform's connectors, live first, and none for an event source", () => {
    const rows = platformRows();
    expect(rows.flatMap((row) => row.sources.map((s) => s.connector)).sort()).toEqual(MANIFESTS.filter((m) => isPlatform(m.platform)).map((m) => m.id).sort());
    const whatsapp = rows.find((row) => row.platform === "whatsapp")!.sources;
    expect(whatsapp.map(({ connector, way, renew }) => ({ connector, way, renew }))).toEqual([
      { connector: "matrix-whatsapp", way: "live", renew: "live" },
      // Its calls the phone's call history keeps, from an encrypted backup (in the order of the connectors' folders).
      { connector: "call-history-whatsapp", way: "iphone-backup", renew: "whole" },
      { connector: "whatsapp-db", way: "iphone-backup", renew: "whole" },
    ]);
    const sources = new Map(rows.flatMap((row) => row.sources.map((s) => [s.connector, s])));
    expect(sources.get("facebook-dyi")).toMatchObject({ way: "platform", renew: "since" });
    expect(sources.get("call-history")).toMatchObject({ way: "mac", messages: false, encrypted: null });
    expect(sources.get("discord-call-cache")).toMatchObject({ messages: false });
    expect(sources.get("discord-package")).toMatchObject({ messages: true });
    expect(sources.get("call-history-discord")).toMatchObject({ way: "iphone-backup", messages: false, encrypted: null });
  });
});
