// @vitest-environment jsdom
// The People panel's own controls: the list's filters as one toolbar stop (the arrows along them, the one shown
// pressed), its rows as one stop (↑↓, Home and End, Tab back onto the one last opened), its search named apart from the
// map's; a proposal answered or "Show all" handing the focus on; the panel named for whoever is in it, taking the focus
// when a press inside it puts someone there and never when the page opens it from outside, its ✕ the page's closing;
// and axe. Made-up people only; the archive is a stub answering what each test gives it.

import "life-archive/sdk/testingDom.ts";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { provideApp, type AppApi } from "./appApi.ts";
import type { AccountSummary, MergeProposal, PeopleListing, PersonSummary } from "./archive.ts";
import { provideArchive, type ArchiveApi } from "./archiveApi.ts";
import { PeopleList, PeoplePanel, PersonView, Review } from "./PeoplePanel.tsx";

/** Someone made up, with whatever the test sets over a quiet default. */
function person(id: number, name: string, over: Partial<PersonSummary> = {}): PersonSummary {
  return {
    id, name, aliases: [], tags: [], note: "", noteFromContacts: false, shouldReachOut: false, identiconSeed: `seed-${id}`,
    identiconHue: null, edited: false, untouched: false, archived: null, archiveRule: null, accounts: [], messageCount: 3,
    directMessageCount: 3, groupMessageCount: 0, marketplaceMessageCount: 0, lastMessageAt: null, unknown: false,
    lastByPlatform: [], joined: null, location: null, ...over,
  };
}

const ADA = person(1, "Ada Sample");
const BRUNO = person(2, "Bruno Placeholder", { directMessageCount: 0, groupMessageCount: 4 });
const CLEO = person(3, "Cleo Example", { tags: ["school"] });
const LISTING: PeopleListing = { people: [ADA, BRUNO, CLEO], me: null, tags: [{ tag: "school", count: 1 }] };

/** An archive answering `answers`, and waiting for ever on anything else. */
function provide(answers: Partial<ArchiveApi>) {
  provideArchive(new Proxy({} as ArchiveApi, { get: (_t, key: string) => answers[key as keyof ArchiveApi] ?? (() => new Promise(() => {})) }));
}

const focusedName = () => document.activeElement?.textContent ?? null;
const axeRun = async (container: HTMLElement) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

test("the list: the search, the filters and the rows are a Tab stop each; the filters' arrows, the pressed one, and the rows' keys", async () => {
  const user = userEvent.setup();
  const opened = vi.fn<(id: number) => void>();
  render(
    <>
      <button type="button">Before</button>
      <PeopleList listing={LISTING} onOpen={opened} />
      <button type="button">After</button>
    </>,
  );
  const filters = screen.getByRole("toolbar", { name: "Show" });
  const chip = (name: RegExp) => within(filters).getByRole("button", { name });
  expect(screen.getByRole("searchbox", { name: "Find a person in People" })).toBeTruthy();
  expect(chip(/^Everyone/).getAttribute("aria-pressed")).toBe("true");
  expect(chip(/^Chats with me/).getAttribute("aria-pressed")).toBe("false");

  screen.getByRole("button", { name: "Before" }).focus();
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  await user.tab();
  expect(document.activeElement).toBe(chip(/^Everyone/));
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement).toBe(chip(/^Chats with me/));
  await user.keyboard("{Enter}");
  expect(chip(/^Chats with me/).getAttribute("aria-pressed")).toBe("true");
  expect(chip(/^Everyone/).getAttribute("aria-pressed")).toBe("false");
  // Bruno only writes in groups: no longer listed.
  expect(screen.queryByRole("button", { name: /^Bruno/ })).toBeNull();
  await user.keyboard("{ArrowLeft}{Enter}");
  expect(chip(/^Everyone/).getAttribute("aria-pressed")).toBe("true");

  await user.tab();
  expect(focusedName()).toMatch(/^Ada/);
  await user.keyboard("{ArrowDown}");
  expect(focusedName()).toMatch(/^Bruno/);
  await user.keyboard("{End}");
  expect(focusedName()).toMatch(/^Cleo/);
  await user.keyboard("{Home}");
  expect(focusedName()).toMatch(/^Ada/);
  await user.keyboard("{ArrowDown}{Enter}");
  expect(opened).toHaveBeenLastCalledWith(BRUNO.id);
  // One stop for every row: Tab leaves them.
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "After" }));
  await user.tab({ shift: true });
  expect(focusedName()).toMatch(/^Bruno/);
});

test("the list: Tab lands on the row of the one last opened, while listed", async () => {
  const user = userEvent.setup();
  render(
    <>
      <button type="button">Before</button>
      <PeopleList listing={LISTING} onOpen={() => {}} current={CLEO.id} />
    </>,
  );
  screen.getByRole("searchbox").focus();
  await user.tab();
  await user.tab();
  expect(focusedName()).toMatch(/^Cleo/);
});

test("the list: axe finds nothing wrong", async () => {
  const { container } = render(<PeopleList listing={LISTING} onOpen={() => {}} />);
  expect(await axeRun(container)).toEqual([]);
});

/** Review as the panel draws it: the proposals the archive holds, each answer taking its proposal away once saved. */
function Proposals({ first }: { first: MergeProposal[] }) {
  const [proposals, setProposals] = useState(first);
  const answered = async (id: number) => {
    setProposals((now) => now.filter((p) => p.id !== id));
  };
  provide({ confirm: answered as unknown as ArchiveApi["confirm"], reject: answered as unknown as ArchiveApi["reject"] });
  return (
    <>
      <input aria-label="Search stand-in" />
      <Review proposals={proposals} onOpen={() => {}} onEmpty={() => screen.getByRole("textbox", { name: "Search stand-in" })} />
    </>
  );
}

const proposal = (id: number, a: PersonSummary, b: PersonSummary): MergeProposal => ({
  id, tier: "medium", evidence: [{ rule: "name-one-word", tier: "medium", detail: "" }], people: [a, b],
});

test("a proposal answered hands the focus to the one now in its place, then to the one before, then to the search", async () => {
  const user = userEvent.setup();
  render(<Proposals first={[proposal(1, ADA, BRUNO), proposal(2, CLEO, person(4, "Dev Testington")), proposal(3, person(5, "Esme Fictional"), person(6, "Felix Demo"))]} />);
  const proposals = () => screen.getAllByRole("article");
  // The second's "Different people": the third takes its place.
  await user.click(within(proposals()[1]).getByRole("button", { name: "Different people" }));
  await waitFor(() => expect(proposals()).toHaveLength(2));
  await waitFor(() => expect(focusedName()).toMatch(/^Esme/));
  // The last's "Same person": the one before it.
  await user.click(within(proposals()[1]).getByRole("button", { name: "Same person" }));
  await waitFor(() => expect(focusedName()).toMatch(/^Ada/));
  await user.click(within(proposals()[0]).getByRole("button", { name: "Same person" }));
  await waitFor(() => expect(screen.queryByRole("region", { name: "People to review" })).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Search stand-in" })));
});

test("Show all hands the focus to the first proposal it shows", async () => {
  const user = userEvent.setup();
  const many = [1, 2, 3, 4, 5].map((n) => proposal(n, person(n * 10, `Gia Madeup${n}`), person(n * 10 + 1, `Hugo Notreal${n}`)));
  render(<Proposals first={many} />);
  await user.click(screen.getByRole("button", { name: "Show all 5" }));
  expect(screen.getAllByRole("article")).toHaveLength(5);
  await waitFor(() => expect(focusedName()).toMatch(/^Gia Madeup4/));
});

test("proposals: axe finds nothing wrong", async () => {
  const { container } = render(<Proposals first={[proposal(1, ADA, BRUNO)]} />);
  expect(await axeRun(container)).toEqual([]);
});

/** The panel as a page holds it: opened from the page's own button (the map, Find) or from inside, closed by its ✕. */
function Page({ onClose }: { onClose: () => void }) {
  const [openId, setOpenId] = useState<number | null>(null);
  return (
    <>
      <button type="button" onClick={() => setOpenId(CLEO.id)}>Open from the map</button>
      <button type="button" onClick={() => setOpenId(null)}>People</button>
      <PeoplePanel
        openId={openId}
        onOpen={setOpenId}
        onClose={onClose}
        preview={(id) => LISTING.people.find((p) => p.id === id)}
      />
    </>
  );
}

function providePanel() {
  provide({
    people: async () => LISTING,
    proposals: async () => [],
    tags: async () => [],
    locations: async () => [],
  });
}

test("opened from outside, the panel is named for its person and the focus stays where it was", async () => {
  providePanel();
  const user = userEvent.setup();
  render(<Page onClose={() => {}} />);
  expect(screen.getByRole("complementary", { name: "People" })).toBeTruthy();
  const map = screen.getByRole("button", { name: "Open from the map" });
  await user.click(map);
  const panel = await screen.findByRole("complementary", { name: /^Cleo/ });
  await act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  expect(document.activeElement).toBe(map);
  // Never a Tab stop of its own.
  expect(panel.tabIndex).toBe(-1);
});

test("a row pressed puts its person in the panel and the focus on the panel; the list again lands Tab on their row", async () => {
  providePanel();
  const user = userEvent.setup();
  render(<Page onClose={() => {}} />);
  await user.click(await screen.findByRole("button", { name: /^Bruno/ }));
  const panel = await screen.findByRole("complementary", { name: /^Bruno/ });
  await waitFor(() => expect(document.activeElement).toBe(panel));
  await user.click(screen.getByRole("button", { name: "People" }));
  await screen.findByRole("button", { name: /^Ada/ });
  screen.getByRole("toolbar", { name: "Show" }).querySelector("button")!.focus();
  await user.tab();
  expect(focusedName()).toMatch(/^Bruno/);
});

test("its ✕ is the page's closing, told once", async () => {
  providePanel();
  const user = userEvent.setup();
  const closed = vi.fn();
  render(<Page onClose={closed} />);
  await user.click(screen.getByRole("button", { name: "Close" }));
  expect(closed).toHaveBeenCalledTimes(1);
});

test("a group chat opened from its row takes the focus to its way back; the way back puts it on that row again", async () => {
  const group = { id: 40, title: "Book club", platform: "whatsapp", people: 3, fromThem: 2, fromMe: 1, lastMessageAt: null, namedBy: [], unlinked: false };
  provide({
    groups: async () => [group],
    group: async () => ({ ...group, members: [], messageCount: 3, firstMessageAt: null }),
  });
  // friend-map's own server (the chart's scores): never answering, so the chart draws as loading.
  provideApp(new Proxy({} as AppApi, { get: () => () => new Promise(() => {}) }));
  const user = userEvent.setup();
  render(<PersonView person={ADA} tagNames={[]} locations={[]} onMerged={() => {}} onOpenPerson={() => {}} />);
  await user.click(await screen.findByRole("button", { name: /Group chats/ }));
  await user.click(screen.getByRole("button", { name: /Book club/ }));
  const back = await screen.findByRole("button", { name: /^← / });
  await waitFor(() => expect(document.activeElement).toBe(back));
  await user.keyboard("{Enter}");
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: /Book club/ })));
});

test("an account's chat opened from its open button takes the focus to its way back; the way back puts it on that button again", async () => {
  const ACCOUNT: AccountSummary = { id: 10, platform: "messenger", displayName: "Ada S", handle: null, link: "import", messageCount: 3, directMessageCount: 3, groupMessageCount: 0, lastMessageAt: null };
  const TWO = { ...ACCOUNT, id: 11, displayName: "Ada Sample" };
  provide({});
  provideApp(new Proxy({} as AppApi, { get: () => () => new Promise(() => {}) }));
  const user = userEvent.setup();
  render(<PersonView person={{ ...ADA, accounts: [ACCOUNT, TWO] }} tagNames={[]} locations={[]} onMerged={() => {}} onOpenPerson={() => {}} />);
  await user.click(screen.getByRole("button", { name: /Accounts/ }));
  const second = screen.getAllByRole("button", { name: "Open this account's messages" })[1];
  await user.click(second);
  expect(second.getAttribute("aria-pressed")).toBe("true");
  const back = await screen.findByRole("button", { name: /^← / });
  back.focus();
  await user.keyboard("{Enter}");
  await waitFor(() => expect(document.activeElement).toBe(second));
  expect(second.getAttribute("aria-pressed")).toBe("false");
});

test("the panel: axe finds nothing wrong, at the list and at a person, under the page's own heading", async () => {
  provide({
    people: async () => LISTING,
    proposals: async () => [],
    tags: async () => [],
    locations: async () => [],
    person: async (id: number) => LISTING.people.find((p) => p.id === id)!,
  });
  // friend-map's own server (the chart's scores): never answering, so the chart draws as loading.
  provideApp(new Proxy({} as AppApi, { get: () => () => new Promise(() => {}) }));
  const user = userEvent.setup();
  // The page's own heading (the view switcher's h1) above the panel, as on the page, so the panel's headings follow it.
  const { container } = render(<><h1>Friend Map</h1><Page onClose={() => {}} /></>);
  await screen.findByRole("button", { name: /^Ada/ });
  expect(await axeRun(container)).toEqual([]);
  await user.click(screen.getByRole("button", { name: "Open from the map" }));
  await screen.findByRole("complementary", { name: /^Cleo/ });
  // Loaded, with their Events under them.
  await screen.findByRole("heading", { name: /^Events/ });
  expect(await axeRun(container)).toEqual([]);
});
