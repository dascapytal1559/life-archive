// @vitest-environment jsdom
// Add an aspiring friend (AddAspiring.tsx), in the view switcher's panel as Demos.tsx puts it there: the fold and its
// form's names; the Name box taking the focus as the fold opens; Cancel folding the form away with the focus on the
// fold; Add (and Open, for someone already going by that name) closing the whole panel with the focus back on the
// title and the person's panel asked for; Add and Add anyway keeping the focus while an Add is sent; and axe.
// The archive is a stub (addPerson); made-up people only, under StrictMode (sdk/testingDom.ts).

import "life-archive/sdk/testingDom.ts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, expect, test, vi } from "vitest";
import type { NewPerson, PersonAdded } from "../archive.ts";
import { ViewSwitcher } from "../ViewSwitcher.tsx";
import { AddAspiring } from "./AddAspiring.tsx";
import { useSidePanel } from "./page.tsx";

const sent = vi.hoisted(() => ({ addPerson: vi.fn<(person: NewPerson) => Promise<PersonAdded>>() }));
vi.mock("../changeChip.ts", async (actual) => ({ ...(await actual<object>()), addPerson: sent.addPerson }));
vi.mock("../PersonParts.tsx", () => ({
  change: async <T,>(work: () => Promise<T>) => {
    try {
      return await work();
    } catch {
      return undefined;
    }
  },
  Name: ({ text }: { text: string }) => <>{text}</>,
}));
afterEach(() => sent.addPerson.mockReset());

const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

function setup() {
  const opened = vi.fn<(person: number) => void>();
  render(
    <ViewSwitcher
      current="web"
      crumb="Friend map"
      more={(close) => (
        <AddAspiring
          onOpen={(person) => {
            close();
            opened(person);
          }}
        />
      )}
    />,
  );
  return { user: userEvent.setup(), opened };
}

const title = () => screen.getByRole("button", { name: "Spider web" });
const panel = () => screen.queryByRole("dialog", { name: "Views" });
const fold = () => screen.getByRole("button", { name: "Add an aspiring friend" });
const name = () => screen.getByRole("textbox", { name: "Name" });
const focused = () => document.activeElement;
const added = (id: number): PersonAdded => ({ person: { id } as PersonAdded["person"], changeset: 9, sameName: [] }) as unknown as PersonAdded;

async function openForm(user: ReturnType<typeof userEvent.setup>) {
  await user.click(title());
  await frames();
  await user.click(fold());
}

test("the fold opens the form, the Name box taking the focus; Cancel folds it away, the focus on the fold", async () => {
  const { user } = setup();
  await openForm(user);
  expect(fold().getAttribute("aria-expanded")).toBe("true");
  expect(focused()).toBe(name());
  expect(screen.getByRole("button", { name: "Add" }).hasAttribute("disabled")).toBe(true);
  expect((await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } })).violations).toEqual([]);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await frames();
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  expect(fold().getAttribute("aria-expanded")).toBe("false");
  expect(focused()).toBe(fold());
  expect(panel()).not.toBeNull();
});

test("Cancel by the keyboard hands the focus to the fold too", async () => {
  const { user } = setup();
  await openForm(user);
  await user.keyboard("Kira Fictional");
  await user.tab();
  await user.tab();
  expect(focused()).toBe(screen.getByRole("button", { name: "Cancel" }));
  await user.keyboard("{Enter}");
  await frames();
  expect(focused()).toBe(fold());
});

test("Enter adds them: one changeset, the whole panel closed, the focus back on the title, their panel asked for", async () => {
  const { user, opened } = setup();
  sent.addPerson.mockResolvedValue(added(41));
  await openForm(user);
  await user.keyboard("Kira Fictional");
  await user.tab();
  await user.keyboard("Hello there");
  await user.click(screen.getByRole("button", { name: "Add" }));
  await waitFor(() => expect(opened).toHaveBeenCalledExactlyOnceWith(41));
  expect(sent.addPerson).toHaveBeenCalledExactlyOnceWith({ name: "Kira Fictional", tags: ["aspiring"], note: "Hello there" });
  expect(panel()).toBeNull();
  await frames();
  expect(focused()).toBe(title());
});

/** The switcher and the person panel as Demos.tsx wires them: an add opens the panel through useSidePanel. */
function WithPanel() {
  const side = useSidePanel(false);
  return (
    <>
      <ViewSwitcher current="web" crumb="Friend map" more={(close) => <AddAspiring onOpen={(person) => { close(); side.setPanel({ person }); }} />} />
      {side.panel && (
        <aside className="side-panel" aria-label="Kira Fictional">
          <button type="button" onClick={side.close}>
            Close
          </button>
        </aside>
      )}
    </>
  );
}

test("the panel an add opens, closed by its own ✕, hands the focus back to the title, not to the form that has gone", async () => {
  render(<WithPanel />);
  const user = userEvent.setup();
  sent.addPerson.mockResolvedValue(added(41));
  await openForm(user);
  await user.keyboard("Kira Fictional{Enter}");
  const close = await screen.findByRole("button", { name: "Close" });
  await frames();
  expect(focused()).toBe(title());
  await user.click(close);
  await frames();
  expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
  expect(focused()).toBe(title());
});

test("someone going by that name already: Open them, or Add anyway, which keeps the focus while it is sent", async () => {
  const { user, opened } = setup();
  let finish: (done: PersonAdded) => void = () => {};
  sent.addPerson.mockResolvedValueOnce({ person: null, changeset: null, sameName: [{ id: 7, name: "Kira Fictional", aliases: [] }] } as unknown as PersonAdded);
  sent.addPerson.mockImplementationOnce(() => new Promise((done) => (finish = done)));
  await openForm(user);
  await user.keyboard("Kira Fictional{Enter}");
  const question = await screen.findByRole("alert");
  expect(within(question).getByText("Someone already goes by this name:")).toBeTruthy();
  const anyway = within(question).getByRole("button", { name: "Add anyway" });
  anyway.focus();
  await user.keyboard("{Enter}");
  // While it is sent: said to be unavailable, still holding the focus, and a second press sends nothing.
  expect(anyway.getAttribute("aria-disabled")).toBe("true");
  expect(focused()).toBe(anyway);
  await user.keyboard("{Enter}");
  expect(sent.addPerson).toHaveBeenCalledTimes(2);
  expect(sent.addPerson).toHaveBeenLastCalledWith({ name: "Kira Fictional", tags: ["aspiring"], anyway: true });
  await act(async () => finish(added(42)));
  await waitFor(() => expect(opened).toHaveBeenCalledExactlyOnceWith(42));
  expect(panel()).toBeNull();
  await frames();
  expect(focused()).toBe(title());
});

test("Open for someone already going by that name closes the panel and asks for theirs", async () => {
  const { user, opened } = setup();
  sent.addPerson.mockResolvedValueOnce({ person: null, changeset: null, sameName: [{ id: 7, name: "Kira Fictional", aliases: [] }] } as unknown as PersonAdded);
  await openForm(user);
  await user.keyboard("Kira Fictional{Enter}");
  await user.click(await screen.findByRole("button", { name: /^Open/ }));
  expect(opened).toHaveBeenCalledExactlyOnceWith(7);
  expect(panel()).toBeNull();
  await frames();
  expect(focused()).toBe(title());
});
