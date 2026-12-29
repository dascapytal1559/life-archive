// Which website a merchant the registry lacks gets its logo from. Intent: the owner's ask for each card's company logo;
// a wrong company's logo misleads where its initial does not. Wikidata's answers are as it gave them on 22 December
// 2026, cut to the fields read: "Kathmandu" is a city, a district and the outdoor retailer; "Ultimate" a fighting
// league and a game, and no business.

import { expect, it } from "vitest";
import { officialSite } from "./logos.ts";

const site = (...urls: string[]) => urls.map((value) => ({ mainsnak: { datavalue: { value } } }));
const item = (id: string) => [{ mainsnak: { datavalue: { value: { id } } } }];

const SEARCH: Record<string, string[]> = {
  Kathmandu: ["Q3037", "Q797472", "Q1736294"],
  Ultimate: ["Q186471", "Q54093632"],
};
const ENTITIES = {
  Q3037: { labels: { en: { value: "Kathmandu" } }, claims: { P17: item("Q837"), P856: site("https://kathmandu.gov.np/") } },
  Q797472: { labels: { en: { value: "Kathmandu District" } }, aliases: { en: [{ value: "Kathmandu" }] }, claims: { P17: item("Q837"), P856: site("http://www.ddcktm.gov.np") } },
  Q1736294: {
    labels: { en: { value: "Kathmandu" } },
    aliases: { en: [{ value: "KATHMANDU HOLDINGS LIMITED" }] },
    claims: { P452: item("Q126793"), P856: site("https://www.kathmandu.co.nz/", "https://www.kathmandu.com.au") },
  },
  Q186471: { labels: { en: { value: "Ultimate Fighting Championship" } }, aliases: { en: [{ value: "UFC" }] }, claims: { P17: item("Q30"), P856: site("https://ufc.com") } },
  Q54093632: {
    labels: { en: { value: "Super Smash Bros. Ultimate" } },
    aliases: { en: [{ value: "Smash Ultimate" }, { value: "Ultimate" }] },
    claims: { P856: site("https://www.smashbros.com") },
  },
};

const wikidata = (async (input: string | URL | Request) => {
  const asked = new URL(String(input)).searchParams;
  const body = asked.get("action") === "wbsearchentities"
    ? { search: SEARCH[asked.get("search")!].map((id) => ({ id })) }
    : { entities: Object.fromEntries(asked.get("ids")!.split("|").map((id) => [id, ENTITIES[id as keyof typeof ENTITIES]])) };
  return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
}) as typeof fetch;

it("takes the business of the name, at its Australian site, over a city of the same name", async () => {
  expect(await officialSite("Kathmandu", wikidata)).toBe("kathmandu.com.au");
});

it("finds no site when nothing of the name is a business, so the card keeps its initial", async () => {
  expect(await officialSite("Ultimate", wikidata)).toBeNull();
});
