// @vitest-environment jsdom
// The draft box's name (DraftBox.tsx): "Draft" alone, while how the saving goes ("Saving…", "Saved") is its status
// line beside it, said as it changes and no part of the box's name; a press on the label still puts the focus in the
// box. The archive is a stand-in that takes the draft and gives it an id.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { expect, test } from "vitest";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { DraftEditor } from "./DraftBox.tsx";

provideArchive({
  addDraft: async (personId: number, text: string) => ({ id: 1, personId, text, updatedAt: 0 }),
  setDraft: async (id: number, text: string) => ({ id, personId: 2, text, updatedAt: 0 }),
} as unknown as ArchiveApi);

test("the box is named Draft alone, its saving said by its status line", async () => {
  render(
    <main>
      <DraftEditor personId={2} draft={null} label="Draft" />
    </main>,
  );
  const user = userEvent.setup();
  const box = screen.getByRole("textbox", { name: "Draft" });
  await user.click(screen.getByText("Draft"));
  expect(document.activeElement).toBe(box);
  await user.keyboard("Made-up words");
  expect(screen.getByRole("status").textContent).toBe(" · Saving…");
  expect(screen.getByRole("textbox", { name: "Draft" })).toBe(box);
  // Leaving the box saves what waits.
  await act(async () => box.blur());
  expect(screen.getByRole("textbox", { name: "Draft" })).toBe(box);
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => v.id)).toEqual([]);
});
