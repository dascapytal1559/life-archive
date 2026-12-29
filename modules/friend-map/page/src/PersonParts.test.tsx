// @vitest-environment jsdom
// The person panel's fields in PersonParts.tsx, drawn with made-up people over a stub of the page's archive: Tags on the
// seam's ChipsPicker (its names, a tag offered and a new one put on by Enter, a chip's ✕ taking it off with the focus
// kept, the rules' "archive" beside it with no ✕); Should reach out a checkbox and no switch; an account's "Not them"
// handing the focus on; and Join person on the seam's Finder (its matches a list, a pick asking the question with the
// focus on Join, Cancel back to the field, Escape and Join back to "Join person", and no Escape of it reaching the
// person panel). Under StrictMode, as the page draws it.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { type ReactNode, useEffect, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pageKey } from "life-archive/sdk/page.ts";
import type { AccountSummary, PeopleListing, PersonSummary } from "./archive.ts";
import { type ArchiveApi, provideArchive } from "./archiveApi.ts";
import { AccountList, JoinPerson, ReachOutSwitch, TagEditor } from "./PersonParts.tsx";

const account = (id: number, displayName: string, platform = "messenger"): AccountSummary => ({
  id,
  platform,
  displayName,
  handle: null,
  link: "import",
  messageCount: 3,
  directMessageCount: 3,
  groupMessageCount: 0,
  lastMessageAt: null,
});

const person = (id: number, name: string, more: Partial<PersonSummary> = {}): PersonSummary => ({
  id,
  name,
  aliases: [],
  tags: [],
  note: "",
  noteFromContacts: false,
  shouldReachOut: false,
  identiconSeed: name.toLowerCase(),
  identiconHue: null,
  edited: false,
  untouched: false,
  archived: null,
  archiveRule: null,
  accounts: [account(id * 10, name)],
  messageCount: 3,
  directMessageCount: 3,
  groupMessageCount: 0,
  marketplaceMessageCount: 0,
  lastMessageAt: null,
  location: null,
  unknown: false,
  lastByPlatform: [],
  joined: null,
  ...more,
});

const ADA = person(1, "Ada Sample", { tags: ["climbing", "work"] });
const EVERYONE = [ADA, person(2, "Bruno Placeholder"), person(3, "Cleo Example", { aliases: ["Clee"] })];

/** The page's archive, stubbed: each change answers at once, and the person drawn is set to what it answers. */
function stub(redraw: (next: PersonSummary) => void) {
  let people: () => Promise<PeopleListing> = async () => ({ people: EVERYONE, me: null, tags: [] });
  const api = {
    setTags: vi.fn(async (id: number, tags: string[]) => {
      const next = { ...ADA, id, tags };
      redraw(next);
      return { person: next, changeset: null, created: [], deleted: [] };
    }),
    setShouldReachOut: vi.fn(async (id: number, shouldReachOut: boolean) => ({ ...ADA, id, shouldReachOut })),
    detach: vi.fn(async (id: number, accountId: number) => {
      const next = { ...current, accounts: current.accounts.filter((a) => a.id !== accountId) };
      redraw(next);
      return next;
    }),
    join: vi.fn(async (_id: number, into: number) => EVERYONE.find((p) => p.id === into)!),
    people: vi.fn(() => people()),
  };
  let current = ADA;
  provideArchive(api as unknown as ArchiveApi);
  return {
    api,
    holdPeople: () => {
      let release!: () => void;
      people = () => new Promise((resolve) => (release = () => resolve({ people: EVERYONE, me: null, tags: [] })));
      return () => release();
    },
    track: (next: PersonSummary) => (current = next),
  };
}

/** A person's fields between two buttons, drawn again with what the archive answers, as the panel is. */
function setup(draw: (person: PersonSummary) => ReactNode, first: PersonSummary = ADA) {
  let redraw: (next: PersonSummary) => void = () => {};
  const archive = stub((next) => redraw(next));
  archive.track(first);
  function Page() {
    const [shown, setShown] = useState(first);
    useEffect(() => {
      redraw = (next) => {
        archive.track(next);
        setShown(next);
      };
    }, []);
    return (
      <div className="side-panel">
        <button type="button">Before</button>
        {draw(shown)}
        <button type="button">After</button>
      </div>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), ...archive, container: view.container };
}

/** Two frames and a timer: what the library and useRefocus schedule after a change. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 40)));
const chips = () => [...document.querySelectorAll('[data-part="tag-chip"]')].map((chip) => chip.firstChild?.textContent);
const options = () => screen.queryAllByRole("option").map((option) => option.getAttribute("aria-label") ?? option.textContent);

/** The Escapes a page-wide listener on `window` (the person panel's) hears while `run` runs. */
let escapes: string[] = [];
const listen = (event: KeyboardEvent) => {
  if (pageKey(event) === "Escape") escapes.push(event.key);
};
beforeEach(() => {
  escapes = [];
  window.addEventListener("keydown", listen);
});
afterEach(() => window.removeEventListener("keydown", listen));

async function noViolations() {
  const results = await axe.run(document.body, { rules: { "color-contrast": { enabled: false }, region: { enabled: false } } });
  expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
}

// Tags

const TAGS = ["climbing", "cooking", "work", "family"];

test("Tags: the box named for what it adds, each tag a chip with its ✕, the rules' archive beside them with none", async () => {
  setup((p) => <TagEditor person={p} suggestions={TAGS} />, { ...ADA, archived: "no-messages", archiveRule: "no-messages" });
  expect(screen.getByRole("combobox", { name: "Tags: add a tag" })).toBeTruthy();
  expect(chips()).toEqual(["climbing", "work"]);
  expect(screen.getByRole("button", { name: "Take climbing off" })).toBeTruthy();
  const rule = document.querySelector(".tag-chip--archive");
  expect(rule?.textContent).toBe("archive");
  expect(rule?.querySelector("button")).toBeNull();
  await noViolations();
});

test("Tags: what is typed lists the tags holding it, none they have; Enter puts the first on, the focus kept", async () => {
  const { user, api } = setup((p) => <TagEditor person={p} suggestions={TAGS} />);
  await user.click(screen.getByRole("combobox"));
  await user.keyboard("c");
  expect(options()).toEqual(["cooking", "New tag: “c”"]);
  await noViolations();
  await user.keyboard("{Enter}");
  expect(api.setTags).toHaveBeenCalledExactlyOnceWith(1, ["climbing", "work", "cooking"]);
  await settle();
  expect(chips()).toEqual(["climbing", "work", "cooking"]);
  expect(document.activeElement).toBe(screen.getByRole("combobox"));
});

test("Tags: a new one is written as a tag is (lower case, a dash for a space)", async () => {
  const { user, api } = setup((p) => <TagEditor person={p} suggestions={TAGS} />);
  await user.click(screen.getByRole("combobox"));
  await user.keyboard("Night Owl");
  expect(options()).toEqual(["New tag: “night-owl”"]);
  await user.keyboard("{Enter}");
  expect(api.setTags).toHaveBeenCalledExactlyOnceWith(1, ["climbing", "work", "night-owl"]);
});

test("Tags: one they have, typed again, changes nothing", async () => {
  const { user, api } = setup((p) => <TagEditor person={p} suggestions={TAGS} />);
  await user.click(screen.getByRole("combobox"));
  await user.keyboard("Work{Enter}");
  expect(api.setTags).not.toHaveBeenCalled();
});

test("Tags: what is typed and not put on is let go as the focus leaves, by Tab or a press elsewhere: no tag written", async () => {
  const { user, api } = setup((p) => (
    <>
      <TagEditor person={p} suggestions={TAGS} />
      <button type="button">Elsewhere</button>
    </>
  ));
  await user.click(screen.getByRole("combobox"));
  await user.keyboard("picnic{Tab}");
  await user.click(screen.getByRole("combobox"));
  await user.keyboard("cook");
  await user.click(screen.getByRole("button", { name: "Elsewhere" }));
  await settle();
  expect(api.setTags).not.toHaveBeenCalled();
  expect(chips()).toEqual(["climbing", "work"]);
  expect((screen.getByRole("combobox") as HTMLInputElement).value).toBe("");
});

test("Tags: a chip's ✕ takes it off, and the focus stays in the tags, never on nothing", async () => {
  const { user, api } = setup((p) => <TagEditor person={p} suggestions={TAGS} />);
  await user.click(screen.getByRole("button", { name: "Take climbing off" }));
  expect(api.setTags).toHaveBeenCalledExactlyOnceWith(1, ["work"]);
  await settle();
  expect(chips()).toEqual(["work"]);
  expect(document.activeElement).not.toBe(document.body);
  expect(document.querySelector(".tag-editor")?.contains(document.activeElement)).toBe(true);
});

test("Tags: an 'archive' tag of theirs is a chip of the picker's, with its ✕", () => {
  setup((p) => <TagEditor person={p} suggestions={TAGS} />, { ...ADA, tags: ["archive"], archived: "you" });
  expect(chips()).toEqual(["archive"]);
  expect(screen.getByRole("button", { name: "Take archive off" })).toBeTruthy();
  // Its look (panel.css, panel-night-rules.css) is told by its value.
  expect(document.querySelectorAll('[data-part="tag-chip"][data-value="archive"]')).toHaveLength(1);
});

// Should reach out

test("Should reach out is a checkbox, not a switch, and saves as it is ticked", async () => {
  const { user, api } = setup((p) => <ReachOutSwitch person={p} />);
  const box = screen.getByRole("checkbox", { name: "Should reach out" });
  expect(box.getAttribute("role")).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  await user.click(box);
  expect(api.setShouldReachOut).toHaveBeenCalledExactlyOnceWith(1, true);
  await noViolations();
});

// Accounts

const TWO = { ...ADA, accounts: [account(10, "Ada S"), account(11, "Ada Sample", "instagram")] };

test("an account's Not them hands the focus to the account in its place", async () => {
  const { user, api } = setup(
    (p) => (
      <div className="field">
        <button type="button" className="field__toggle">
          Accounts
        </button>
        <AccountList person={p} onOpen={() => {}} />
      </div>
    ),
    TWO,
  );
  const notThem = screen.getAllByRole("button", { name: "Not them: make this account a separate person" });
  await user.click(notThem[0]);
  expect(api.detach).toHaveBeenCalledExactlyOnceWith(1, 10);
  await settle();
  expect(screen.getAllByRole("listitem")).toHaveLength(1);
  // The one left is theirs alone (no Not them): its Open button.
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Open this account's messages" }));
});

test("without a button left in the list, Not them hands the focus to the fold's button", async () => {
  const { user } = setup(
    (p) => (
      <div className="field">
        <button type="button" className="field__toggle">
          Accounts
        </button>
        <AccountList person={p} />
      </div>
    ),
    TWO,
  );
  await user.click(screen.getAllByRole("button", { name: "Not them: make this account a separate person" })[1]);
  await settle();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Accounts" }));
});

// Join person

const join = (onJoined = vi.fn()) => ({ onJoined, ...setup((p) => <JoinPerson person={p} onJoined={onJoined} />) });
const field = () => screen.getByRole("combobox", { name: "Join into another person" });

/** "Join person" pressed, and a name typed: everyone loaded, the matches listed. */
async function typed(user: ReturnType<typeof userEvent.setup>, words = "cle") {
  await user.click(screen.getByRole("button", { name: "Join person" }));
  await user.keyboard(words);
  await waitFor(() => expect(options().length).toBeGreaterThan(0));
}

test("Join person opens a field with the focus in it, its matches a list named by it", async () => {
  const { user } = join();
  await typed(user);
  expect(document.activeElement).toBe(field());
  expect(screen.getByRole("listbox", { name: "Join into another person" })).toBeTruthy();
  expect(options()).toEqual(["Cleo Example / Clee, Messenger: Cleo Example"]);
  // Under the field, right edges lined up (as the list hung before it was the seam's).
  const list = document.querySelector('[data-part="join-person-list"]')!;
  expect([list.getAttribute("data-side"), list.getAttribute("data-align")]).toEqual(["bottom", "end"]);
  await noViolations();
});

test("Join person says it is loading everyone while it does, in words read out", async () => {
  const { user, holdPeople } = join();
  const release = holdPeople();
  await user.click(screen.getByRole("button", { name: "Join person" }));
  await user.keyboard("cle");
  await waitFor(() => expect(document.querySelector('[data-part="join-person-notes"]')?.textContent).toBe("Loading everyone…"));
  const said = document.querySelector('[data-part="join-person-said"]');
  expect(said?.getAttribute("role")).toBe("status");
  await waitFor(() => expect(said?.textContent).toBe("Loading everyone…"), { timeout: 2000 });
  await act(async () => release());
  await waitFor(() => expect(options()).toHaveLength(1));
});

test("Enter on a match asks the question, the focus on Join; Cancel takes it away, the focus back in the field", async () => {
  const { user } = join();
  await typed(user);
  await user.keyboard("{Enter}");
  await settle();
  const question = screen.getByRole("group", { name: "Join Ada Sample into Cleo Example?" });
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Join" }));
  expect(question.contains(document.activeElement)).toBe(true);
  await noViolations();
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await settle();
  expect(screen.queryByRole("group")).toBeNull();
  expect(document.activeElement).toBe(field());
});

test("Join joins them, and the focus goes back to Join person", async () => {
  const { user, api, onJoined } = join();
  await typed(user);
  await user.keyboard("{Enter}");
  await settle();
  await user.keyboard("{Enter}");
  await settle();
  expect(api.join).toHaveBeenCalledExactlyOnceWith(1, 3);
  expect(onJoined).toHaveBeenCalledExactlyOnceWith(EVERYONE[2]);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Join person" }));
});

test("Escape with the matches open closes them alone; again, it closes Join person, the focus on its button; the panel hears neither", async () => {
  const { user } = join();
  await typed(user);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(document.activeElement).toBe(field());
  await user.keyboard("{Escape}");
  await settle();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Join person" }));
  expect(escapes).toEqual([]);
});

test("Escape on the question's buttons closes Join person, not the person panel, the focus on its button", async () => {
  const { user } = join();
  await typed(user);
  await user.keyboard("{Enter}");
  await settle();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Join" }));
  await user.keyboard("{Escape}");
  await settle();
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Join person" }));
  expect(escapes).toEqual([]);
});

test.each([
  ["in the top layer, in place", true],
  ["hung from the page's body, in a browser without the top layer", false],
])("a press on a match asks the question, the list %s", async (_, topLayer) => {
  const { showPopover, hidePopover } = HTMLElement.prototype;
  if (!topLayer) Object.assign(HTMLElement.prototype, { showPopover: undefined, hidePopover: undefined });
  try {
    const { user } = join();
    await typed(user);
    const list = document.querySelector('[data-part="join-person-list"]')!;
    expect(document.querySelector(".join-person--open")!.contains(list)).toBe(topLayer);
    await user.click(screen.getByRole("option"));
    await settle();
    expect(screen.getByRole("group", { name: "Join Ada Sample into Cleo Example?" })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Join" }));
  } finally {
    Object.assign(HTMLElement.prototype, { showPopover, hidePopover });
  }
});

test("a press elsewhere closes Join person", async () => {
  const { user } = join();
  await typed(user);
  await user.click(screen.getByRole("button", { name: "After" }));
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.getByRole("button", { name: "Join person" })).toBeTruthy();
});
