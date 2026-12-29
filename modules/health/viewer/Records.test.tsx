// @vitest-environment jsdom
// The Medical record page's Records tab (Records.tsx, Protection.tsx), on made-up records: each kind of record is a
// card of the console's, named by its title, holding the console's table (its columns' names in the header, and on
// each cell after the first for a phone's stacked row); a row's date says which files it was read from; a row read
// only from a transcription carries its tag and its card says which file and why; and axe.

import "life-archive/sdk/testingDom.ts";
import { cleanup, render, screen, within } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, expect, test } from "vitest";
import type { HealthRecords } from "../wire.ts";
import { Records } from "./Records.tsx";

afterEach(cleanup);

const RECORDS: HealthRecords = {
  immunisations: [
    { date: "2026-02-09", against: "Hepatitis A", diseases: [{ name: "Hepatitis A", everyday: null }], vaccine: "Examplehep", sources: ["records/immunisations.pdf"], transcribed: false },
    { date: "2017-03-15", against: "dTpa", diseases: [{ name: "Diphtheria", everyday: null }, { name: "Pertussis", everyday: "whooping cough" }], vaccine: "Samplevax Trio", sources: ["by-hand/portal.md"], transcribed: true },
  ],
  protection: [
    { disease: { name: "Hepatitis A", everyday: null }, latest: { date: "2026-02-09", vaccine: "Examplehep" }, doses: 1, span: { kind: "course", until: "2026-08-09", doses: 1, of: 2 }, handbook: { says: "Two doses at least 6 months apart.", url: "https://example.org/handbook/hepatitis-a" } },
    { disease: { name: "Yellow fever", everyday: null }, latest: { date: "2016-08-01", vaccine: "Sampleyellow" }, doses: 1, span: { kind: "lasting", label: "lifelong" }, handbook: null },
  ],
  medicines: [{ date: "2025-04-23", record: "dispensed", medicine: "Examplecillin 500 mg", brand: "Samplemox", directions: "One capsule three times a day", supply: "20 capsules", sources: ["records/medicines.pdf"], transcribed: false }],
  services: [],
  pbs: [],
  treatments: [],
  transcriptions: [{ file: "by-hand/portal.md", why: "the portal prints no history." }],
};

test("each kind of record is a card holding the console's table; a transcribed row is tagged and its card says why", async () => {
  const { container } = render(<Records records={RECORDS} today="2026-12-09" />);
  // A card a kind, each named by its title, with its count beside it; a kind with no records has none.
  expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["What I'm protected against", "Immunisations", "Medicines prescribed and dispensed"]);
  expect([...container.querySelectorAll(".card")].map((card) => [card.className, card.querySelector(".card__aside")!.textContent])).toEqual([
    ["card card--flush", "2"],
    ["card card--flush", "2"],
    ["card card--flush", "1"],
  ]);

  const given = screen.getByRole("table", { name: "Immunisations, newest first" });
  const [head, first, second] = within(given).getAllByRole("row");
  expect(within(head).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Given", "Against", "Vaccine"]);
  // A combined vaccine's diseases, each by its everyday name too; the cells after the date carry their columns' names.
  expect(within(second).getAllByRole("cell").map((cell) => [cell.getAttribute("data-label"), cell.textContent])).toEqual([
    [null, "15 Mar 2017Transcribed"],
    ["Against", "Diphtheria, Pertussis (whooping cough)"],
    ["Vaccine", "Samplevax Trio"],
  ]);
  // The date says which files the row was read from, to a pointer resting on it.
  expect(within(first).getByText("9 Feb 2026").getAttribute("title")).toBe("records/immunisations.pdf");
  // Only the card with a transcribed row says which file that was, and why.
  const notes = [...container.querySelectorAll(".card")].map((card) => card.querySelector(".records__note")?.textContent ?? null);
  expect(notes[1]).toContain("only from portal.md: the portal prints no history. Every other row was read from the platform's own print.");
  expect(notes[2]).toBeNull();

  // What he is protected against: the disease, its latest dose with the vaccine under it, and how fresh it is in words.
  const fresh = screen.getByRole("table", { name: "What the immunisations protect against, and how fresh each is" });
  const lifelong = within(fresh).getAllByRole("row")[2];
  expect(within(lifelong).getAllByRole("cell").map((cell) => cell.getAttribute("data-label"))).toEqual([null, "Latest dose", "How fresh"]);
  expect(within(lifelong).getAllByRole("cell")[1].textContent).toBe("1 Aug 2016Sampleyellow");
  expect(within(lifelong).getByRole("img").getAttribute("aria-label")).toContain("ifelong");

  const medicines = screen.getByRole("table", { name: "Medicines prescribed and dispensed, newest first" });
  expect(within(medicines).getAllByRole("row")[1].textContent).toBe("23 Apr 2025DispensedExamplecillin 500 mgSamplemoxOne capsule three times a day20 capsules");

  const found = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  expect(found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
});

test("with no records at all, it says where they are transcribed", () => {
  render(<Records records={{ ...RECORDS, immunisations: [], protection: [], medicines: [] }} today="2026-12-09" />);
  expect(screen.getByText(/No immunisations, medicines or Medicare records yet/)).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
