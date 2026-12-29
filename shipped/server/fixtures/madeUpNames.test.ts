// The testing data's people, which friend map keeps (its fixtures/data/people.json), held to the made-up pools: each
// one's name, aliases and accounts' names made up. How the pools are kept, and every quoted name in the tests, fixtures
// and testing data held to them, is the core's server/fixtures/madeUpNames.test.ts's.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FIRST_NAMES, GROUP_TITLES, isMadeUpName, NICKNAMES } from "../../../server/fixtures/madeUpNames.ts";
import { makeCrowd } from "../../../modules/friend-map/fixtures/crowd.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

describe("made-up names", () => {
  it("hold every group chat the crowd titles to the declared group titles", () => {
    const declared = new Set(GROUP_TITLES.map((title) => title.toLocaleLowerCase("en")));
    const titles = makeCrowd(Date.parse("2026-01-01T00:00:00Z")).events.flatMap((event) => (event.kind === "conversation" && event.type === "group" ? [event.title ?? ""] : []));
    expect(titles.length).toBeGreaterThan(0);
    expect(titles.filter((title) => !declared.has(title.toLocaleLowerCase("en")))).toEqual([]);
  });

  // Friend map keeps the testing data's people.
  const PEOPLE = `${ROOT}modules/friend-map/fixtures/data/people.json`;
  it("hold the testing data's people: their names, aliases and the accounts' names", () => {
    const people = JSON.parse(readFileSync(PEOPLE, "utf8")) as Array<{ name: string; aliases?: string[]; accounts?: Array<{ key: string }> }>;
    // An alias may be a made-up name, a made-up first name alone or a made-up nickname; an account's key that reads as a name, a made-up name.
    const madeUpAlias = (alias: string) => isMadeUpName(alias) || FIRST_NAMES.includes(alias) || NICKNAMES.includes(alias);
    for (const person of people) {
      expect(isMadeUpName(person.name), person.name).toBe(true);
      for (const alias of person.aliases ?? []) expect(madeUpAlias(alias), `${person.name}'s alias ${alias}`).toBe(true);
      for (const { key } of person.accounts ?? []) if (/^\p{L}+(?: \p{L}+)+$/u.test(key)) expect(isMadeUpName(key), `${person.name}'s account ${key}`).toBe(true);
    }
  });
});
