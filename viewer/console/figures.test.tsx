// @vitest-environment jsdom
// How the console writes a value (figures.tsx): which of its characters are a figure's digits and which are words,
// that the parts joined are the text again, and what is drawn for each: digits in the number face, the rest left to
// the text face, and at display size each unit small beside its digits. And the blocks that write through it: a
// KPI's value, a card's aside, a fact's value and a table's figures.

import "../ui/testing/setup.ts";
import { render } from "@testing-library/react";
import { expect, test } from "vitest";
import { Card, Facts, Kpi, Table } from "./blocks.tsx";
import { figureParts, Figures } from "./figures.tsx";

/** A node's parts as the eye has them: each element child as "class:text", each run of plain text as it is. */
const drawn = (node: Element) => [...node.childNodes].map((child) => (child instanceof Element ? `${child.className}:${child.textContent}` : child.textContent));

const runs = (text: string) =>
  figureParts(text)
    .filter((part) => part.digits)
    .map((part) => part.text);

test("a figure is its digits and the marks between two of them; a unit, a word and a mark after it are not", () => {
  expect(runs("7 h 53 min")).toEqual(["7", "53"]);
  expect(runs("2:42 am")).toEqual(["2:42"]);
  expect(runs("1,234.5 km")).toEqual(["1,234.5"]);
  expect(runs("2026-11-16")).toEqual(["2026-11-16"]);
  expect(runs("3/5 nights")).toEqual(["3/5"]);
  expect(runs("91% of 40")).toEqual(["91%", "40"]);
  expect(runs("9 Dec 2026, 1:52 am")).toEqual(["9", "2026", "1:52"]);
  expect(runs("5:55 /km")).toEqual(["5:55"]);
  expect(runs("1 Nov 1994.")).toEqual(["1", "1994"]);
  expect(runs("just now")).toEqual([]);
});

test("the parts joined are the text, whatever it holds", () => {
  for (const text of ["7 h 53 min", "A man born 1 Nov 1994", "", "never", "12", " 3 · 54 min 59 s ", "–", "10–12 reps"]) {
    expect(figureParts(text).map((part) => part.text).join("")).toBe(text);
  }
  expect(figureParts("")).toEqual([]);
  expect(figureParts("never")).toEqual([{ text: "never", digits: false }]);
  expect(figureParts("12")).toEqual([{ text: "12", digits: true }]);
});

test("a value's digits are in the number face and its words in the face of what holds it", () => {
  const { container } = render(
    <p>
      <Figures>Updated 9 Dec 2026, 1:52 am</Figures>
    </p>,
  );
  const line = container.querySelector("p")!;
  expect(line.textContent).toBe("Updated 9 Dec 2026, 1:52 am");
  expect(drawn(line)).toEqual(["Updated ", "c-num:9", " Dec ", "c-num:2026", ", ", "c-num:1:52", " am"]);
});

test("a number is a figure, words alone are left whole, and anything else is drawn as it was given", () => {
  const { container } = render(
    <ul>
      <li>
        <Figures>{1280}</Figures>
      </li>
      <li>
        <Figures>just now</Figures>
      </li>
      <li>
        <Figures>
          <em>a page's own</em>
        </Figures>
      </li>
      <li>
        <Figures>{null}</Figures>
      </li>
    </ul>,
  );
  const [number, words, own, none] = [...container.querySelectorAll("li")];
  expect(drawn(number)).toEqual(["c-num:1280"]);
  expect(drawn(words)).toEqual(["just now"]);
  expect(own.innerHTML).toBe("<em>a page's own</em>");
  expect(none.innerHTML).toBe("");
});

test("at display size each unit is small beside its digits, the text as it was, and words alone stay at the figure's size", () => {
  const { container } = render(
    <ul>
      <li>
        <Figures display>6 h 30 min</Figures>
      </li>
      <li>
        <Figures display>5:55 /km</Figures>
      </li>
      <li>
        <Figures display>never</Figures>
      </li>
    </ul>,
  );
  const [length, pace, words] = [...container.querySelectorAll("li")];
  expect(length.textContent).toBe("6 h 30 min");
  expect(drawn(length)).toEqual(["c-num:6", "c-unit: h ", "c-num:30", "c-unit: min"]);
  expect([...length.querySelectorAll(".c-unit")].every((unit) => unit.tagName === "SMALL")).toBe(true);
  expect(drawn(pace)).toEqual(["c-num:5:55", "c-unit: /km"]);
  expect(drawn(words)).toEqual(["never"]);
});

test("the blocks write their values through it: a KPI's at display size, an aside's, a fact's and a table's figures", () => {
  const { container } = render(
    <>
      <Kpi label="Asleep" value="7 h 5 min" />
      <Kpi label="Last synced" value="just now" />
      <Card title="By sport" aside="31 in all">
        <Facts
          facts={[
            { key: "Running", value: "14 · 69.37 km" },
            { key: "Status", value: "Connected" },
          ]}
        />
      </Card>
      <Table
        label="Nights"
        columns={[{ label: "Night" }, { label: "Asleep", mono: true }, { label: "Note" }]}
        rows={[{ key: "a", cells: ["Monday", "7 h 5 min", "woke at 3"] }]}
      />
    </>,
  );
  const [asleep, synced] = [...container.querySelectorAll(".kpi__value")];
  expect(drawn(asleep)).toEqual(["c-num:7", "c-unit: h ", "c-num:5", "c-unit: min"]);
  expect(drawn(synced)).toEqual(["just now"]);
  expect(drawn(container.querySelector(".card__aside")!)).toEqual(["c-num:31", " in all"]);
  const [running, status] = [...container.querySelectorAll(".facts__value")];
  expect(drawn(running)).toEqual(["c-num:14", " · ", "c-num:69.37", " km"]);
  expect(drawn(status)).toEqual(["Connected"]);
  const [, figure, note] = [...container.querySelectorAll(".c-table__row .c-table__cell")];
  expect(drawn(figure.querySelector(".c-table__value")!)).toEqual(["c-num:7", " h ", "c-num:5", " min"]);
  expect(note.querySelector(".c-num")).toBeNull();
  expect(note.textContent).toBe("woke at 3");
});
