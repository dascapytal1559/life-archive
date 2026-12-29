// @vitest-environment jsdom
// Add's drawer (AddRow.tsx): the focus on its first field as it opens, and kept where the owner put it while the page
// that holds it draws again (the Calendar draws itself every minute, with a new onClose each time); what its fields
// start as, a time that may be left out starting empty.

import "./ui/testing/setup.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test } from "vitest";
import { AddRow, addValues, startValues } from "./AddRow.tsx";
import type { EditField } from "./editWire.ts";
import type { KindSpec } from "./wire.ts";

const HANGOUTS: KindSpec = {
  kind: "hangouts",
  label: "Hangouts",
  noun: ["hangout", "hangouts"],
  columns: [{ key: "where", label: "Where", kind: "text", width: 120 }],
  filters: [],
  measures: [],
  sort: "where",
  splits: [],
  edits: [],
  own: {
    add: [
      { key: "where", label: "Where", input: "text" },
      { key: "note", label: "Note", input: "note" },
    ],
    deletes: "hangouts you logged",
  },
};

test("opens on its first field, and keeps the focus where it is as its page draws it again", async () => {
  const user = userEvent.setup();
  const view = render(<AddRow spec={HANGOUTS} onClose={() => {}} onAdded={() => {}} />);
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /Where/ }));
  const note = screen.getByRole("textbox", { name: /Note/ });
  await user.click(note);
  await user.keyboard("half way");
  view.rerender(<AddRow spec={HANGOUTS} onClose={() => {}} onAdded={() => {}} />);
  expect(document.activeElement).toBe(note);
});

test("starts a time on the day it was opened on, and leaves empty a time that may be left out", () => {
  const fields: EditField[] = [
    { key: "when", label: "When", input: "datetime", dateOnly: true },
    { key: "at", label: "At", input: "datetime" },
    { key: "ends", label: "Ended", input: "datetime", clearable: true },
    { key: "until", label: "Until", input: "datetime", dateOnly: true, clearable: true },
  ];
  const typed = startValues(fields, Date.parse("2026-11-03T15:30:00+11:00"), "2026-11-02");
  expect(typed).toEqual({ when: "2026-11-02", at: "2026-11-02T15:30", ends: "", until: "" });
  // Left empty, it is sent as none, for the table's owner to take as no end.
  expect(addValues(fields, typed)).toEqual({ when: "2026-11-02", at: "2026-11-02T15:30", ends: null, until: null });
});
