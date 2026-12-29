// A recipe belongs to the registry's automatic merchants and shapes what it types from a card's number and PIN.

import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { RECIPES, recipeFor, shapeSecrets } from "./recipes.ts";

const registry = JSON.parse(readFileSync(new URL("../../vault/merchants.json", import.meta.url), "utf8")) as Array<{
  id: string; check: string; page: string; number: { digits: number[]; take: string }; pin: { digits: number[] };
}>;

it("has a recipe for every merchant the registry marks automatic, and none for any other", () => {
  const auto = registry.filter((row) => row.check === "auto").map((row) => row.id).sort();
  expect(RECIPES.flatMap((recipe) => recipe.merchants).sort()).toEqual(auto);
  for (const row of registry) expect(recipeFor(row.id) !== undefined, row.id).toBe(row.check === "auto");
});

it("agrees with the registry on each automatic merchant's page and the digits its boxes take", () => {
  for (const row of registry.filter((one) => one.check === "auto")) {
    const recipe = recipeFor(row.id)!;
    expect(`${recipe.origin}${recipe.path}`, row.id).toBe(row.page);
    expect([row.number.digits, row.number.take, row.pin.digits], row.id).toEqual([[recipe.numberDigits, recipe.numberDigits], "last", [recipe.pinDigits, recipe.pinDigits]]);
  }
});

it("types the last 17 digits of a longer number and a 4-digit PIN, and says why a card cannot be asked", () => {
  const coles = recipeFor("coles")!;
  // 6280 0001 2345 9104 3217 is 20 digits: the box takes the last 17.
  expect(shapeSecrets(coles, { card_number: "6280 0001 2345 9104 3217", pin: " 5501 " })).toEqual({ number: "00001234591043217", pin: "5501" });
  expect(shapeSecrets(coles, { card_number: "62800001234591043", pin: "5501" })).toEqual({ number: "62800001234591043", pin: "5501" });
  expect(shapeSecrets(coles, { card_number: "1234", pin: "5501" })).toHaveProperty("problem");
  expect(shapeSecrets(coles, { card_number: "62800001234591043", pin: "55012" })).toHaveProperty("problem");
  expect(shapeSecrets(coles, { card_number: null, pin: null })).toHaveProperty("problem");
});
