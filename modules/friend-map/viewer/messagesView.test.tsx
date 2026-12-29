// @vitest-environment jsdom
// The Messaged row over the Events calendar's week (messagesView.tsx), as the calendar's tests held it while it was the
// core's: whom he messaged a day as a face each, the most messages first, the first five and "+N", each a button to a
// screen reader and a stop of the week around it (none a Tab stop of its own); a face leading where friend map says
// its people lead, "+N" saying who and opening the day; friend map's hidden left out until shown; and a face only
// shown where nothing says where its person leads. Where the calendar places the row is the core's tests'.

import "life-archive/sdk/testingDom.ts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import type { DayRow } from "life-archive/sdk/calendar.ts";
import { Stop, Stops, type PersonLink, type WeekCellAt } from "life-archive/sdk/viewer.ts";
import { MESSAGES_VIEW } from "./messagesView.tsx";

const DAY = "2026-03-10";
const PEOPLE: Record<number, string> = { 1: "Ada Sample", 2: "Bruno Placeholder", 3: "Cleo Example", 4: "Dev Testington", 5: "Esme Fictional", 6: "Felix Demo", 7: "Gia Madeup" };
/** Whom he messaged that day, as friend map pushes it: Ada most. */
const ROWS: DayRow[] = [1, 2, 3, 4, 5, 6, 7].map((id) => ({ module: "friend-map", kind: "messaged", people: [id], summary: { messages: 20 - id } }));

/** The row's cell on DAY, in a set of stops as the week's (Tab landing on the day's head), given where friend map's people lead. */
function cell(link: PersonLink | undefined, extra: Partial<WeekCellAt> = {}) {
  const openDay = vi.fn();
  const at: WeekCellAt = { day: DAY, loading: false, rows: ROWS, names: { "friend-map": PEOPLE }, hidden: {}, showHidden: false, cards: [], personLink: () => link, openDay, ...extra };
  render(
    <Stops aria-label="The week" current={`${DAY}:head`}>
      <Stop stop={`${DAY}:head`}>Tuesday</Stop>
      <div>{MESSAGES_VIEW.weekRow!.cell(at)}</div>
    </Stops>,
  );
  return { openDay, user: userEvent.setup() };
}

test("is the Messaged row, 30 px (as tall as AI usage's), over the week's lanes", () => {
  expect(MESSAGES_VIEW.weekRow).toMatchObject({ title: "Whom you messaged each day", height: 30 });
});

test("its faces are buttons to a screen reader, each opening its person; +N says who and opens the day", async () => {
  const opened: number[] = [];
  const { openDay, user } = cell({ open: (id) => opened.push(id), title: (name) => `Open ${name} in Friend Map` });
  const faces = screen.getByRole("group", { name: "Whom you messaged" });
  expect(within(faces).queryAllByRole("listitem")).toHaveLength(0);
  const buttons = within(faces).getAllByRole("button");
  expect(buttons.map((button) => button.textContent)).toEqual(["AS", "BP", "CE", "DT", "EF", "+2"]);
  expect(buttons[0].getAttribute("aria-label")).toBe("Ada Sample, 19 messages. Open in Friend Map.");
  expect(buttons[0].getAttribute("title")).toBe("Ada Sample · 19 messages · open in Friend Map");
  const more = within(faces).getByRole("button", { name: "2 more: Felix Demo, Gia Madeup. Open the day." });
  expect(more.getAttribute("title")).toBe("Felix Demo, Gia Madeup · open the day");
  // All of them stops of the week: none a Tab stop of its own.
  expect(buttons.every((button) => button.tabIndex === -1)).toBe(true);
  await user.click(buttons[1]);
  expect(opened).toEqual([2]);
  await user.click(more);
  expect(openDay).toHaveBeenCalledOnce();
});

test("leaves out whom friend map hides until they are shown", () => {
  cell(undefined, { hidden: { "friend-map": new Set([1, 2]) } });
  expect(screen.queryByTitle(/^Ada Sample/)).toBeNull();
  expect(screen.getAllByTitle(/^Cleo Example/)).toHaveLength(1);
});

test("with no word of where friend map's people lead, a face is only shown, nothing to press", () => {
  cell(undefined);
  const faces = screen.getByRole("group", { name: "Whom you messaged" });
  expect(within(faces).getAllByRole("button").map((button) => button.textContent)).toEqual(["+2"]);
  expect(faces.textContent).toBe("ASBPCEDTEF+2");
});

test("draws nothing while the week is read, nor for a day he messaged nobody", () => {
  expect(MESSAGES_VIEW.weekRow!.cell({ day: DAY, loading: true, rows: ROWS, names: {}, hidden: {}, showHidden: false, cards: [], personLink: () => undefined, openDay: () => {} })).toBeNull();
  render(<Stops aria-label="The week">{MESSAGES_VIEW.weekRow!.cell({ day: DAY, loading: false, rows: [], names: {}, hidden: {}, showHidden: false, cards: [], personLink: () => undefined, openDay: () => {} })}</Stops>);
  expect(screen.queryByRole("group", { name: "Whom you messaged" })).toBeNull();
});
