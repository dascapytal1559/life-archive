// @vitest-environment jsdom
// Tags and Changes (InspirationsTags.tsx), with the module's routes mocked as a small server of their own, under
// StrictMode: no press drops the focus on nothing. ↑ and ↓ keep it as the row moves, and stay stops at the ends that
// cannot act; a rename or a merge hands it to the name of the tag it became, Save what it covers to what it covers;
// Delete… asks first (the seam's confirmation: Keep it gives the focus back, a failure is said in it), and a tag
// deleted hands the focus to the next tag's name, else the one before, else New tag; an Undo hands it to its change;
// a tag's one row and the line an edit opens under it; and axe.

import "../testing/viewerDom.ts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import type { ChangesetInfo } from "life-archive/sdk/wire.ts";
import type { InspirationTagsAnswer } from "../wire.ts";
import { focused, noViolations, settle } from "../testing/viewerDom.ts";
import { tagsAnswer } from "../testing/viewerItems.ts";
import { addTag, changeTag, deleteTag, fetchChanges } from "./api.ts";
import { ChangesList, TagManager } from "./InspirationsTags.tsx";

vi.mock("./api.ts", () => ({ addTag: vi.fn(), changeTag: vi.fn(), deleteTag: vi.fn(), fetchChanges: vi.fn() }));

/** The vocabulary as the server keeps it now. */
let kept: InspirationTagsAnswer;
let changeset = 10;
const saved = () => ({ tags: kept, changeset: ++changeset });

beforeEach(() => {
  kept = tagsAnswer(["kites", "lanterns", "tide"]);
  changeset = 10;
  vi.mocked(changeTag).mockImplementation(async (name, change) => {
    const tags = [...kept.tags];
    const at = tags.findIndex((tag) => tag.name === name);
    const [tag] = tags.splice(at, 1);
    if (change.position !== undefined) tags.splice(change.position, 0, tag);
    else if (change.description !== undefined) tags.splice(at, 0, { ...tag, description: change.description });
    else if (change.name !== undefined) {
      const onto = tags.find((other) => other.name === change.name);
      if (onto) onto.count += tag.count;
      else tags.splice(at, 0, { ...tag, name: change.name });
    }
    kept = { ...kept, tags };
    return saved();
  });
  vi.mocked(deleteTag).mockImplementation(async (name) => {
    kept = { ...kept, tags: kept.tags.filter((tag) => tag.name !== name) };
    return saved();
  });
  vi.mocked(addTag).mockImplementation(async (name, description) => {
    kept = { ...kept, tags: [...kept.tags, { name, description, count: 0 }] };
    return saved();
  });
});
afterEach(() => vi.clearAllMocks());

const onDone = vi.fn();
/** The tag manager as the page draws it: each edit's notice asks the server again, a moment later. */
function Manager() {
  const [tags, setTags] = useState(kept);
  return (
    <TagManager
      tags={tags}
      onDone={(notice) => {
        onDone(notice);
        setTimeout(() => setTags(kept), 5);
      }}
    />
  );
}
function manage() {
  render(<Manager />);
  return userEvent.setup();
}
const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string) => screen.getByRole("textbox", { name });

/** As a browser does and jsdom does not: an element moved on the page loses the focus it holds. Undone by its return. */
function blurOnMove(): () => void {
  const spies = (["insertBefore", "appendChild"] as const).map((method) => {
    const original = Node.prototype[method] as (this: Node, ...args: Node[]) => Node;
    return vi.spyOn(Node.prototype, method).mockImplementation(function (this: Node, ...args: Node[]) {
      const active = document.activeElement;
      if (args[0].isConnected && active instanceof HTMLElement && args[0].contains(active)) active.blur();
      return original.apply(this, args);
    } as never);
  });
  return () => spies.forEach((spy) => spy.mockRestore());
}

test("a tag is one row: its name, what it covers, its count, its moves and Delete…; an edit opens a line under it with what it offers", async () => {
  const user = manage();
  const row = field("Name of lanterns").closest("li")!;
  const parts = () => [...row.children].map((part) => part.className.split(" ").at(-1));
  expect(parts()).toEqual(["insp__tag-name", "insp__tag-about", "insp__tag-items", "insp__moves", "insp__tag-delete"]);
  // The keys go along the row as it reads: the two fields, the two moves, Delete….
  field("Name of lanterns").focus();
  for (const next of [field("What lanterns covers"), button("Move lanterns up"), button("Move lanterns down"), within(row).getByRole("button", { name: "Delete…" })]) {
    await user.tab();
    expect(document.activeElement).toBe(next);
  }
  await user.type(field("What lanterns covers"), "lit");
  expect(parts()).toEqual(["insp__tag-name", "insp__tag-about", "insp__tag-items", "insp__moves", "insp__tag-delete", "insp__tag-pending"]);
  await user.click(within(row).getByRole("button", { name: "Save what it covers" }));
  await waitFor(() => expect(parts()).toHaveLength(5));
  await noViolations();
});

test("↑ and ↓: the focus stays on the arrow pressed as its row moves (the browser taking it off what it moves), an end's arrow a stop that cannot act", async () => {
  onTestFinished(blurOnMove());
  const user = manage();
  expect(button("Move kites up").getAttribute("aria-disabled")).toBe("true");
  expect(button("Move tide down").getAttribute("aria-disabled")).toBe("true");
  await user.click(button("Move kites up"));
  expect(changeTag).not.toHaveBeenCalled();
  await user.click(button("Move kites down"));
  await settle();
  expect(kept.tags.map((tag) => tag.name)).toEqual(["lanterns", "kites", "tide"]);
  expect(focused()).toBe("Move kites down");
  await user.keyboard("{Enter}");
  await settle();
  expect(kept.tags.map((tag) => tag.name)).toEqual(["lanterns", "tide", "kites"]);
  expect(focused()).toBe("Move kites down");
  expect(button("Move kites down").getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Enter}");
  await settle();
  expect(changeTag).toHaveBeenCalledTimes(2);
  expect(focused()).toBe("Move kites down");
  await user.click(button("Move tide up"));
  await settle();
  expect(kept.tags.map((tag) => tag.name)).toEqual(["tide", "lanterns", "kites"]);
  expect(focused()).toBe("Move tide up");
  expect(onDone).toHaveBeenLastCalledWith({ text: "Moved tide.", changeset: 13 });
  await noViolations();
});

test("a rename hands the focus to the tag's new name, a merge to the name of the tag it joined, a description saved to what it covers", async () => {
  const user = manage();
  await user.clear(field("Name of kites"));
  await user.type(field("Name of kites"), "kite");
  await user.click(button("Rename to kite"));
  await settle();
  expect(screen.queryByRole("textbox", { name: "Name of kites" })).toBeNull();
  expect(document.activeElement).toBe(field("Name of kite"));
  await user.clear(field("Name of tide"));
  await user.type(field("Name of tide"), "lanterns");
  await user.click(button("Merge into lanterns"));
  await settle();
  expect(kept.tags.map((tag) => tag.name)).toEqual(["kite", "lanterns"]);
  expect(document.activeElement).toBe(field("Name of lanterns"));
  await user.type(field("What lanterns covers"), "paper lights");
  await user.click(button("Save what it covers"));
  await settle();
  expect(screen.queryByRole("button", { name: "Save what it covers" })).toBeNull();
  expect(document.activeElement).toBe(field("What lanterns covers"));
});

test("Delete… asks first: Keep it gives the focus back; a failure is said in the question; a tag deleted hands the focus to the next tag's name", async () => {
  const user = manage();
  await user.click(screen.getAllByRole("button", { name: "Delete…" })[1]);
  const asking = await screen.findByRole("alertdialog", { name: "Delete lanterns?" });
  expect(asking.textContent).toContain("It comes off 2 items, and out of your tags. Changes can undo it.");
  await settle();
  expect(focused()).toBe("Keep it");
  await noViolations();
  await user.click(within(asking).getByRole("button", { name: "Keep it" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await settle();
  expect(document.activeElement).toBe(screen.getAllByRole("button", { name: "Delete…" })[1]);
  expect(deleteTag).not.toHaveBeenCalled();
  // A failure: said in the question, which stays open.
  vi.mocked(deleteTag).mockRejectedValueOnce(new Error("the archive is busy"));
  await user.keyboard("{Enter}");
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete from 2 items" }));
  expect((await screen.findByRole("alert")).textContent).toBe("the archive is busy");
  // Again, and done: the next tag's name.
  await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Delete from 2 items" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await settle();
  expect(kept.tags.map((tag) => tag.name)).toEqual(["kites", "tide"]);
  expect(onDone).toHaveBeenLastCalledWith({ text: "Deleted lanterns.", changeset: 11 });
  expect(focused()).toBe("Name of tide");
  // The last: the one before; none left: New tag.
  await user.click(screen.getAllByRole("button", { name: "Delete…" })[1]);
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete from 3 items" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await settle();
  expect(document.activeElement).toBe(field("Name of kites"));
  await user.click(button("Delete…"));
  await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete from 1 item" }));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  await settle();
  expect(document.activeElement).toBe(field("New tag"));
});

test("Changes: an Undo, replaced by what undid it, hands the focus to its change", async () => {
  const change = (id: number, more: Partial<ChangesetInfo> = {}): ChangesetInfo => ({
    id,
    at: Date.UTC(2026, 10, 1),
    surface: "app",
    action: "tags",
    description: null,
    backup: null,
    undoes: null,
    undoneBy: null,
    people: [],
    peopleCount: 0,
    other: [`tag ${id}`],
    ...more,
  });
  let changes = [change(8), change(7)];
  vi.mocked(fetchChanges).mockImplementation(async () => changes);
  function Changes() {
    const [version, setVersion] = useState(0);
    return (
      <ChangesList
        version={version}
        onUndo={async (id) => {
          changes = [change(9, { undoes: id }), ...changes.map((c) => (c.id === id ? { ...c, undoneBy: 9 } : c))];
          setVersion((v) => v + 1);
        }}
      />
    );
  }
  render(<Changes />);
  const user = userEvent.setup();
  const undos = await screen.findAllByRole("button", { name: "Undo" });
  await user.click(undos[1]);
  await settle();
  expect(screen.getByText("undone by #9")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Redo" })).toBeTruthy();
  expect((document.activeElement as HTMLElement).dataset.change).toBe("7");
  await noViolations();
});

test("a new tag the archive refuses keeps what was typed, the refusal said; one it adds clears the form", async () => {
  const user = manage();
  vi.mocked(addTag).mockRejectedValueOnce(new Error("the archive is busy"));
  await user.type(field("New tag"), "harbours");
  await user.type(field("What it covers"), "boats at rest");
  await user.click(button("Add"));
  expect((await screen.findByText("the archive is busy")).textContent).toBe("the archive is busy");
  expect((field("New tag") as HTMLInputElement).value).toBe("harbours");
  expect((field("What it covers") as HTMLInputElement).value).toBe("boats at rest");
  expect(onDone).not.toHaveBeenCalled();
  await user.click(button("Add"));
  await waitFor(() => expect((field("New tag") as HTMLInputElement).value).toBe(""));
  expect((field("What it covers") as HTMLInputElement).value).toBe("");
  expect(onDone).toHaveBeenLastCalledWith({ text: "Added harbours.", changeset: 11 });
});
