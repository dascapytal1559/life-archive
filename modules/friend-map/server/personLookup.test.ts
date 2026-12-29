// Who a name names (personLookup.ts), on made-up people: a platform narrows the exact matches before the map's
// preference for those on it, and an archived person is named only when no one on the map matches the name at all.

import { describe, expect, it } from "vitest";
import type { PersonSummary } from "../contract.ts";
import { lookupPerson } from "./personLookup.ts";
import type { ArchiveStructure } from "./structure.ts";

const person = (id: number, name: string, archived: boolean, platforms: string[] = []): PersonSummary =>
  ({ id, name, aliases: [], archived: archived ? "you" : null, accounts: platforms.map((platform) => ({ platform, displayName: name, handle: null })) }) as unknown as PersonSummary;

const structureOf = (people: PersonSummary[]): ArchiveStructure =>
  ({ getPerson: (id: number) => people.find((p) => p.id === id) ?? null, listPeople: () => ({ people }) }) as unknown as ArchiveStructure;

const on = (platform: string) => (account: PersonSummary["accounts"][number]) => account.platform === platform;

describe("lookupPerson", () => {
  it("names the one person on the map an exact name matches, over an archived namesake", () => {
    const lookup = lookupPerson(structureOf([person(1, "Mia Sample", true), person(2, "Mia Sample", false)]), "mia sample");
    expect(lookup.found?.id).toBe(2);
  });

  it("names an archived person only when no one on the map matches the name at all", () => {
    expect(lookupPerson(structureOf([person(1, "Mia", true)]), "Mia").found?.id).toBe(1);
    const withLivePartial = lookupPerson(structureOf([person(1, "Mia", true), person(2, "Mia Sample", false)]), "Mia");
    expect(withLivePartial).toMatchObject({ found: null, why: "ambiguous" });
    expect(withLivePartial.candidates.map((p) => p.id)).toEqual([1, 2]);
  });

  it("narrows by the platform before preferring those on the map, and names no one when they disagree", () => {
    const people = [person(1, "Sam Other", true, ["discord"]), person(2, "Sam Other", false)];
    expect(lookupPerson(structureOf(people), "Sam Other", on("discord"))).toMatchObject({ found: null, why: "ambiguous" });
    expect(lookupPerson(structureOf(people), "Sam Other").found?.id).toBe(2);
    const bothLive = [person(3, "Ada Example", false, ["messenger"]), person(4, "Ada Example", false, ["discord"])];
    expect(lookupPerson(structureOf(bothLive), "Ada Example", on("discord")).found?.id).toBe(4);
    expect(lookupPerson(structureOf(bothLive), "Ada Example", on("signal"))).toMatchObject({ found: null, why: "ambiguous" });
  });
});
