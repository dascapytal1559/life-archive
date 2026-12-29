import { describe, expect, it } from "vitest";
import type { HealthTest, Status } from "../wire.ts";
import { SYSTEMS, testOf } from "../server/catalogue.ts";
import { ALLERGY, BLOOD_PRESSURE, BODY, HEALTH_TABS, LIPIDS, SAMPLE, testsOn } from "./tabs.ts";

const test = (key: string, system: string): HealthTest => ({
  key,
  name: key,
  unit: null,
  system,
  kind: "number",
  status: "in",
  margin: 0.5,
  points: [],
  bands: [],
  rungs: [],
  scale: null,
  authority: null,
  noAuthority: null,
  screen: null,
  treatment: null,
});

const TESTS = [
  test("ldl", "Heart and cholesterol"),
  test("lpa", "Heart and cholesterol"),
  test("crp", "Heart and cholesterol"),
  test("bp-systolic", "Heart and cholesterol"),
  test("body-fat", "Body"),
  test("ige-cat", "Allergy"),
  test("ferritin", "Iron and vitamins"),
  test("haemolysis-index", "The sample"),
];

const tab = (label: string) => HEALTH_TABS.find((t) => t.label === label)!;
const held = (label: string) => TESTS.filter(tab(label).holds).map((t) => t.key);

describe("the Medical record page's tabs", () => {
  it("Sources holds only the sample's quality, and only it shows how results are judged", () => {
    expect(held("Sources")).toEqual(["haemolysis-index"]);
    expect(SAMPLE).toBe(SYSTEMS.sample);
    expect(HEALTH_TABS.filter((t) => t.sources).map((t) => t.label)).toEqual(["Sources"]);
    expect(tab("Sources").fitness).toBe(null);
  });

  it("All holds every result and the physical assessment", () => {
    expect(held("All")).toEqual(TESTS.map((t) => t.key).filter((k) => k !== "haemolysis-index"));
    expect(tab("All").fitness).toBe("last");
  });

  it("Cholesterol holds the lipids alone, not the rest of the heart system", () => {
    expect(held("Cholesterol")).toEqual(["ldl", "lpa"]);
    expect(tab("Cholesterol").fitness).toBe(null);
  });

  it("Physical holds the body scan and blood pressure, with heart rate and the physical assessment first", () => {
    expect(held("Physical")).toEqual(["bp-systolic", "body-fat"]);
    expect(tab("Physical").fitness).toBe("first");
  });

  it("Allergies holds the allergy system", () => {
    expect(held("Allergies")).toEqual(["ige-cat"]);
  });

  it("Records holds no result: its records are drawn in their place, and only it draws them", () => {
    expect(held("Records")).toEqual([]);
    expect(HEALTH_TABS.filter((t) => t.records).map((t) => t.label)).toEqual(["Records"]);
  });

  it("names only tests and systems the catalogue has", () => {
    for (const key of [...LIPIDS, ...BLOOD_PRESSURE]) expect(testOf(key), key).toBeDefined();
    expect(Object.values(SYSTEMS)).toEqual(expect.arrayContaining([BODY, ALLERGY]));
  });
});

// The owner's word: no allergy test counts as out on All, whichever lab or clinic it came from. Made-up results.
describe("an allergy test past its range", () => {
  const at = (key: string, system: string, status: Status): HealthTest => ({
    ...test(key, system),
    status,
    points: [
      {
        date: "2026-02-18", age: 50, value: 2.4, qualifier: null, text: null, unit: null, printed: key, status, limits: null, by: "guide", labRange: null, lab: "Sample Pathology",
        sources: ["a made-up report p1"], alsoAs: [], note: null, uncertain: null, immunotherapy: null, filed: null,
      },
    ],
  });
  // As the server orders them: a blood test through a lab, skin pricks by a clinic, one of them under treatment.
  const page = (cat: Status) => [
    at("ige-cat", ALLERGY, "far"), at("ldl", "Heart and cholesterol", "out"), at("spt-cat", ALLERGY, "out"), at("spt-dog", ALLERGY, "mild"),
    at("sodium", "Kidneys, salts and minerals", "in"), at("spt-birch", ALLERGY, cat), at("albumin", "Liver and proteins", "unjudged"),
  ];
  const statuses = (label: string, tests: HealthTest[]) => testsOn(tab(label), tests).map((t) => [t.key, t.status]);

  it("is never out on All: it is listed with its results as not judged, and one under treatment stays so", () => {
    const shown = testsOn(tab("All"), page("treated"));
    expect(shown.map((t) => [t.key, t.status])).toEqual([
      ["ldl", "out"], ["sodium", "in"], ["spt-birch", "treated"], ["albumin", "unjudged"], ["ige-cat", "unjudged"], ["spt-cat", "unjudged"], ["spt-dog", "unjudged"],
    ]);
    const cat = shown.find((t) => t.key === "ige-cat")!;
    expect(cat.points).toEqual([expect.objectContaining({ value: 2.4, status: "unjudged" })]);
    expect(cat.noAuthority).toMatch(/Allergies tab judges it/);
  });

  it("is not out on All once the treatment that answered it is gone", () => {
    expect(statuses("All", page("out")).filter(([, status]) => status === "out")).toEqual([["ldl", "out"]]);
  });

  it("is still out on Allergies", () => {
    expect(statuses("Allergies", page("treated"))).toEqual([["ige-cat", "far"], ["spt-cat", "out"], ["spt-dog", "mild"], ["spt-birch", "treated"]]);
  });
});
