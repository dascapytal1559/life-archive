// @vitest-environment jsdom
// Whom No name except… names (NamesMenu.tsx's NamedPicker) on the seam's ChipsPicker: the chips and the box's names,
// someone picked from the list by the arrows and Enter and named (one call each, the chip at once), a chip's ✕ and
// Backspace stopping naming them, the focus kept in the box after each, a failed call putting the chips back, the
// notes under it, and axe. Made-up people only, under StrictMode (sdk/testingDom.ts).

import "life-archive/sdk/testingDom.ts";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { NamedPicker, type NamedPerson } from "./NamesMenu.tsx";

const person = (id: number, name: string, aliases: string[] = [], archived: NamedPerson["archived"] = null): NamedPerson => ({ id, name, aliases, tags: [], archived });
const ADA = person(1, "Ada Sample", ["Addy"]);
const BRUNO = person(2, "Bruno Placeholder");
const CLEO = person(3, "Cleo Example", [], "you");
const DEV = person(4, "Dev Testington");
const ESME = person(5, "Esme Example");
const FELIX = person(6, "Felix Example");
const EVERYONE = [ADA, BRUNO, CLEO, DEV, ESME, FELIX];

/** The picker as the page holds it: what is typed kept, `onName` answering as `answer` says. */
function setup(picked: NamedPerson[] | null, answer: (person: NamedPerson, shown: boolean) => NamedPerson | undefined = (p, shown) => ({ ...p, tags: shown ? ["show-name"] : [] })) {
  const onName = vi.fn(async (p: NamedPerson, shown: boolean) => answer(p, shown));
  function Page() {
    const [query, setQuery] = useState("");
    return <NamedPicker picked={picked} everyone={query.trim() ? EVERYONE : undefined} query={query} onQuery={setQuery} onName={onName} />;
  }
  render(<Page />);
  return { user: userEvent.setup(), onName };
}

const box = () => screen.getByRole("combobox", { name: "Named: type a name" });
const chips = () => [...document.querySelectorAll('[data-part="chip"]')].map((chip) => chip.firstChild?.textContent);
const options = () => screen.queryAllByRole("option").map((option) => option.textContent);
const violations = async () =>
  (await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

test("everyone named is a chip, with a ✕ named for them, and the line on their connections under the box", async () => {
  setup([ADA, BRUNO]);
  expect(chips()).toEqual(["Ada Sample", "Bruno Placeholder"]);
  expect(screen.getByRole("button", { name: "Take Ada Sample off" })).toBeTruthy();
  expect(box().getAttribute("placeholder")).toBe("Type a name");
  expect(screen.getByText("and everyone they share a group chat with")).toBeTruthy();
  expect(await violations()).toEqual([]);
});

test("the notes: loading, and nobody yet", () => {
  const { unmount } = render(<NamedPicker picked={null} everyone={undefined} query="" onQuery={() => {}} onName={async () => undefined} />);
  expect(screen.getByText("Loading…")).toBeTruthy();
  unmount();
  render(<NamedPicker picked={[]} everyone={undefined} query="ad" onQuery={() => {}} onName={async () => undefined} />);
  expect(screen.getByText("Nobody yet: everyone is unnamed")).toBeTruthy();
  expect(screen.getByText("Loading everyone…")).toBeTruthy();
});

test("typing offers whoever goes by it, not those named, each with their aliases, an archived one last and said so; the arrows and Enter name one", async () => {
  const { user, onName } = setup([FELIX]);
  await user.click(box());
  // Letter by letter: one letter finds nobody (joinCandidates wants two), so the list is asked to open with nothing to show.
  await user.keyboard("ex");
  await waitFor(() => expect(options()).toEqual(["Esme Example", "Cleo Example, archived"]));
  await user.clear(box());
  await user.keyboard("add");
  await waitFor(() => expect(options()).toEqual(["Ada Sample / Addy"]));
  await user.keyboard("{ArrowDown}{Enter}");
  expect(chips()).toEqual(["Felix Example", "Ada Sample"]);
  await waitFor(() => expect(onName).toHaveBeenCalledExactlyOnceWith(ADA, true));
  expect(document.activeElement).toBe(box());
  expect(box()).toHaveProperty("value", "");
});

test("a chip's ✕ stops naming them, and Backspace in the empty box the last; the focus stays in the box", async () => {
  const { user, onName } = setup([ADA, BRUNO, DEV]);
  await user.click(screen.getByRole("button", { name: "Take Bruno Placeholder off" }));
  expect(chips()).toEqual(["Ada Sample", "Dev Testington"]);
  await waitFor(() => expect(onName).toHaveBeenLastCalledWith(BRUNO, false));
  await user.click(box());
  await user.keyboard("{Backspace}");
  expect(chips()).toEqual(["Ada Sample"]);
  await waitFor(() => expect(onName).toHaveBeenLastCalledWith(DEV, false));
  expect(onName).toHaveBeenCalledTimes(2);
  expect(document.activeElement).toBe(box());
});

test("a second change to the same person starts from what the first gave back", async () => {
  const { user, onName } = setup([]);
  await user.click(box());
  await user.keyboard("dev");
  await waitFor(() => expect(options()).toEqual(["Dev Testington"]));
  await user.keyboard("{ArrowDown}{Enter}");
  await waitFor(() => expect(onName).toHaveBeenCalledTimes(1));
  await user.click(within(document.querySelector('[data-part="chips"]') as HTMLElement).getByRole("button", { name: `Take ${DEV.name} off` }));
  await waitFor(() => expect(onName).toHaveBeenCalledTimes(2));
  expect(onName.mock.calls[1]).toEqual([{ ...DEV, tags: ["show-name"] }, false]);
});

test("a change that fails puts the chips back as loaded", async () => {
  const { user, onName } = setup([ADA], () => undefined);
  await user.click(screen.getByRole("button", { name: "Take Ada Sample off" }));
  await waitFor(() => expect(onName).toHaveBeenCalledOnce());
  await waitFor(() => expect(chips()).toEqual(["Ada Sample"]));
});

test("once the list is loaded again, a change starts from the person as loaded, not as an older change gave them back", async () => {
  const onName = vi.fn(async (p: NamedPerson, shown: boolean) => ({ ...p, tags: shown ? ["show-name"] : [] }));
  const props = { everyone: undefined, query: "", onQuery: () => {}, onName };
  const { rerender } = render(<NamedPicker picked={[ADA]} {...props} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Take Ada Sample off" }));
  await waitFor(() => expect(onName).toHaveBeenCalledOnce());
  // Named again elsewhere, and tagged there too: the list loaded again holds her so.
  const tagged = { ...ADA, tags: ["show-name", "climbing"] };
  rerender(<NamedPicker picked={[tagged]} {...props} />);
  await user.click(screen.getByRole("button", { name: "Take Ada Sample off" }));
  await waitFor(() => expect(onName).toHaveBeenCalledTimes(2));
  expect(onName.mock.calls[1]).toEqual([tagged, false]);
});
