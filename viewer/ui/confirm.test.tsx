// @vitest-environment jsdom
// The seam's confirmation: an alert dialog named by its title and described by its text, the focus starting on
// Cancel and kept among its two buttons, Escape and Cancel asking to close and a press behind not, the page behind
// inert; the deed run once, its button saying it is at work while a Promise it returned is pending (nothing closing
// it then), what went wrong said and the question kept on a rejection, closed once it is done; the focus back on what
// opened it, or where the page says when that is gone (closed, or taken off the page while open); and axe.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { Confirm } from "./confirm.tsx";
import { Stop, Stops } from "./stops.tsx";

/** Two frames: the dialog takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

/** Whether an element is inert, by its own or an ancestor's. */
const inert = (element: Element): boolean => {
  for (let at: Element | null = element; at; at = at.parentElement) if ((at as HTMLElement).inert === true || at.hasAttribute("inert")) return true;
  return false;
};

/** A Promise the test settles by hand. */
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((yes, no) => ((resolve = yes), (reject = no)));
  return { promise, resolve, reject };
}

const alert = () => screen.queryByRole("alertdialog");
const button = (name: string) => screen.getByRole("button", { name });

/**
 * A page whose "Delete Morning run" asks before deleting. `deed` is what the deed does; `gone` takes the opener off the
 * page once the deed is done (the page replaced by the feed), and `unmount` takes the question with it while it is open.
 */
function setup({ deed = () => {}, gone = false, unmount = false, failure }: { deed?: () => unknown; gone?: boolean; unmount?: boolean; failure?: (error: Error) => string } = {}) {
  const onConfirm = vi.fn(deed);
  const onClose = vi.fn();
  function Page() {
    const [asking, setAsking] = useState(false);
    const [done, setDone] = useState(false);
    return (
      <main>
        {done && gone ? null : (
          <button type="button" onClick={() => setAsking(true)}>
            Delete Morning run
          </button>
        )}
        <button type="button">The feed</button>
        {done && unmount ? null : (
          <Confirm
            open={asking}
            title="Delete Morning run?"
            text={
              <>
                <p>Morning run, 3 Nov, 5.2 km</p>
                <p>Every copy of it goes for good. It cannot be undone.</p>
              </>
            }
            confirm="Delete for good"
            working="Deleting…"
            failure={failure}
            onConfirm={async () => {
              // Taken off the page while open: the page moves on at once, the deed still running.
              if (unmount) setDone(true);
              await onConfirm();
              setDone(true);
            }}
            onClose={() => (onClose(), setAsking(false))}
            // A query, not a get: after the test, its cleanup takes the page off with the question still open, and the
            // focus back a frame on must find nothing rather than throw.
            focusAfter={() => screen.queryByRole("button", { name: "The feed" })}
          >
            <p>Polar Flow still has it.</p>
          </Confirm>
        )}
      </main>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), onConfirm, onClose, container: view.container };
}

/** Opens the question from its button, by the keyboard, and lets it settle. */
async function open(user: ReturnType<typeof userEvent.setup>) {
  button("Delete Morning run").focus();
  await user.keyboard("{Enter}");
  await settled();
}

test("an alert dialog named by its title, described by its text, its parts named, the page inert behind it", async () => {
  const { user } = setup();
  expect(alert()).toBeNull();
  await open(user);
  const dialog = screen.getByRole("alertdialog", { name: "Delete Morning run?" });
  expect(dialog.getAttribute("aria-modal")).toBe("true");
  expect(dialog.getAttribute("data-part")).toBe("confirm");
  expect(dialog.hasAttribute("data-confirm")).toBe(true);
  const described = document.getElementById(dialog.getAttribute("aria-describedby")!)!;
  expect(described.getAttribute("data-part")).toBe("confirm-text");
  expect(described.textContent).toBe("Morning run, 3 Nov, 5.2 km" + "Every copy of it goes for good. It cannot be undone.");
  expect(dialog.querySelector('[data-part="confirm-title"]')!.tagName).toBe("H2");
  expect(button("Cancel").getAttribute("data-part")).toBe("confirm-cancel");
  expect(button("Delete for good").getAttribute("data-part")).toBe("confirm-do");
  expect(button("Cancel").parentElement!.getAttribute("data-part")).toBe("confirm-actions");
  expect(screen.getByText("Polar Flow still has it.").closest('[data-part="confirm"]')).toBe(dialog);
  expect(document.querySelectorAll('[data-part="dialog-scrim"]')).toHaveLength(1);
  expect(inert(button("The feed"))).toBe(true);
  expect(screen.queryByRole("alert")).toBeNull();
});

test("the focus starts on Cancel, and Tab and Shift+Tab stay between its two buttons", async () => {
  const { user, onConfirm } = setup();
  await open(user);
  expect(document.activeElement).toBe(button("Cancel"));
  await user.tab();
  expect(document.activeElement).toBe(button("Delete for good"));
  await user.tab();
  expect(document.activeElement).toBe(button("Cancel"));
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(button("Delete for good"));
  expect(onConfirm).not.toHaveBeenCalled();
});

test.each([
  ["Escape", "{Escape}"],
  ["Cancel by Enter", "{Enter}"],
])("%s asks to close, doing nothing, and the focus goes back to what opened it", async (_, keys) => {
  const { user, onConfirm, onClose } = setup();
  await open(user);
  await user.keyboard(keys);
  await settled();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onConfirm).not.toHaveBeenCalled();
  expect(alert()).toBeNull();
  expect(document.activeElement).toBe(button("Delete Morning run"));
});

test("a press on the dimmed page does nothing", async () => {
  const { user, onClose } = setup();
  await open(user);
  await user.click(document.querySelector<HTMLElement>('[data-part="dialog-scrim"]')!);
  await settled();
  expect(onClose).not.toHaveBeenCalled();
  expect(alert()).not.toBeNull();
});

test("the deed, done at once: run once, then closed, the focus back on what opened it", async () => {
  const { user, onConfirm, onClose } = setup();
  await open(user);
  await user.click(button("Delete for good"));
  await settled();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(alert()).toBeNull();
  expect(document.activeElement).toBe(button("Delete Morning run"));
});

test("while the deed runs its button says so, busy and disabled but focused, Cancel disabled; nothing closes it, nor runs it twice; done, it closes", async () => {
  const work = deferred();
  const { user, onConfirm, onClose } = setup({ deed: () => work.promise });
  await open(user);
  await user.keyboard("{Tab}{Enter}");
  const doing = button("Deleting…");
  expect(doing.getAttribute("data-part")).toBe("confirm-do");
  expect(doing.getAttribute("aria-busy")).toBe("true");
  expect(doing.getAttribute("aria-disabled")).toBe("true");
  expect(doing.hasAttribute("data-pending")).toBe(true);
  expect(document.activeElement).toBe(doing);
  expect(button("Cancel").getAttribute("aria-disabled")).toBe("true");
  await user.keyboard("{Enter}");
  await user.click(doing);
  await user.keyboard("{Escape}");
  await user.click(button("Cancel"));
  await settled();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
  expect(alert()).not.toBeNull();
  await act(async () => work.resolve());
  await settled();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(alert()).toBeNull();
  expect(document.activeElement).toBe(button("Delete Morning run"));
});

test("a deed that fails: what went wrong is said in it as an alert, the question stays, and another try clears it", async () => {
  let attempt = 0;
  const { user, onConfirm, onClose } = setup({
    deed: () => (attempt++ === 0 ? Promise.reject(new Error("the server is down")) : Promise.resolve()),
    failure: (error) => `Not deleted: ${error.message}`,
  });
  await open(user);
  await user.click(button("Delete for good"));
  await settled();
  expect(screen.getByRole("alert").textContent).toBe("Not deleted: the server is down");
  expect(screen.getByRole("alert").getAttribute("data-part")).toBe("confirm-failed");
  expect(alert()).not.toBeNull();
  expect(onClose).not.toHaveBeenCalled();
  // At rest again: its own words, and both buttons usable.
  expect(button("Delete for good").hasAttribute("aria-disabled")).toBe(false);
  expect(button("Cancel").hasAttribute("aria-disabled")).toBe(false);
  await user.click(button("Delete for good"));
  await settled();
  expect(onConfirm).toHaveBeenCalledTimes(2);
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(alert()).toBeNull();
});

test("a failure said by its message unless the page says otherwise; closed and opened again, it is gone", async () => {
  const { user } = setup({ deed: () => Promise.reject(new Error("the server is down")) });
  await open(user);
  await user.click(button("Delete for good"));
  await settled();
  expect(screen.getByRole("alert").textContent).toBe("the server is down");
  await user.click(button("Cancel"));
  await settled();
  await open(user);
  expect(screen.queryByRole("alert")).toBeNull();
});

test.each([
  ["closed", false],
  ["taken off the page while open", true],
])("when what opened it is gone, the focus goes where the page says (%s)", async (_, unmount) => {
  const { user, onClose } = setup({ gone: true, unmount, deed: unmount ? () => new Promise(() => {}) : undefined });
  await open(user);
  await user.click(button("Delete for good"));
  await settled();
  expect(alert()).toBeNull();
  expect(screen.queryByRole("button", { name: "Delete Morning run" })).toBeNull();
  expect(onClose).toHaveBeenCalledTimes(unmount ? 0 : 1);
  expect(document.activeElement).toBe(button("The feed"));
});

test("a page names its panel and gives it a look of its own; Cancel's words its own too", async () => {
  render(<Confirm open title="Delete the tag?" text="It leaves every item." confirm="Delete" cancel="Keep it" part="tag-delete" className="tags__confirm" onConfirm={() => {}} onClose={() => {}} />);
  await settled();
  const dialog = screen.getByRole("alertdialog", { name: "Delete the tag?" });
  expect(dialog.getAttribute("data-part")).toBe("tag-delete");
  expect(dialog.className).toBe("tags__confirm");
  expect(dialog.hasAttribute("data-confirm")).toBe(true);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Keep it" }));
});

test("axe finds nothing wrong, closed, open and failed", async () => {
  const { user, container } = setup({ deed: () => Promise.reject(new Error("the server is down")) });
  const check = async () =>
    (await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);
  expect(container.isConnected).toBe(true);
  expect(await check()).toEqual([]);
  await open(user);
  expect(await check()).toEqual([]);
  await user.click(button("Delete for good"));
  await settled();
  expect(await check()).toEqual([]);
});

test("when a Stop that opened Confirm is redrawn under the same key, focus returns to it; when removed, focusAfter wins", async () => {
  let setState!: (next: { items: string[]; gen: number }) => void;
  function Page() {
    const [state, set] = useState({ items: ["a", "b"], gen: 0 });
    const [asking, setAsking] = useState(false);
    setState = set;
    return (
      <main>
        <Stops aria-label="Items">
          {state.items.map((key) => (
            <Stop key={`${state.gen}-${key}`} stop={key} onClick={() => setAsking(true)}>
              Item {key}
            </Stop>
          ))}
        </Stops>
        <button type="button">The feed</button>
        <Confirm
          open={asking}
          title="Delete item?"
          text={<p>Confirm?</p>}
          confirm="Delete"
          onConfirm={() => {}}
          onClose={() => setAsking(false)}
          focusAfter={() => screen.queryByRole("button", { name: "The feed" })}
        />
      </main>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  const itemA = button("Item a");
  itemA.focus();
  await user.keyboard("{Enter}");
  await settled();
  act(() => setState({ items: ["a", "b"], gen: 1 }));
  expect(itemA.isConnected).toBe(false);
  await user.keyboard("{Escape}");
  await settled();
  expect(document.activeElement).toBe(button("Item a"));

  // Now remove "a" while open: Confirm's explicit focusAfter ("The feed") wins over neighbour ("Item b").
  await user.keyboard("{Enter}");
  await settled();
  act(() => setState({ items: ["b"], gen: 2 }));
  await user.keyboard("{Escape}");
  await settled();
  expect(document.activeElement).toBe(button("The feed"));
});
