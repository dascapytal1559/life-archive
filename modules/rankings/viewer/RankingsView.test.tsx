// @vitest-environment jsdom
// The Rankings page (RankingsView.tsx, Board.tsx, Editor.tsx) on a made-up Fish board, its routes stood in for by a
// server of the test's own: the rankings side by side, tier by tier, each item's torn mark and note, and what each has
// not ranked yet; on a desk, a tier chosen in a ranking's editor kept and drawn, two choices made before the first is
// answered written in order and the second keeping the first, even across the editor closed and opened again, what an
// item may be torn with following a choice still unanswered, a note still unanswered shown and kept in an editor opened
// again, a choice refused after it was opened again said there and its row put back, Escape in a note putting back the one still being
// written, an item added while a choice is unanswered written after
// it and drawn over its answer, the sheet closed when Back opens another board, and a ranking begun by a name opening its
// editor, titled as typed, or the editor of the ranking of that name whatever its case; on a phone, the board to read
// and nothing that writes; and axe.

// What jsdom lacks for the seam's controls, and React's StrictMode, as the page is drawn: the SDK's start of a test.
import "life-archive/sdk/testingDom.ts";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { foldName, ITEMS_URL, PLACE_URL, RANKINGS_API, RANKINGS_URL, type BoardShown, type PlaceBody, type RankingsAnswer } from "../wire.ts";
import { RankingsView } from "./RankingsView.tsx";

const FISH: BoardShown = {
  key: "fish",
  name: "Fish",
  tiers: ["S", "A", "B", "C", "D", "E"],
  items: [
    { id: 1, name: "Salmon" },
    { id: 2, name: "Cod" },
    { id: 3, name: "Eel" },
  ],
  rankings: [
    {
      ranker: { id: 1, name: null },
      day: "2026-12-04",
      places: [
        { item: 1, tier: "S", between: null, note: null },
        { item: 2, tier: "A", between: "B", note: "with lemon" },
      ],
    },
    {
      ranker: { id: 2, name: "Mira" },
      day: "2026-12-07",
      places: [
        { item: 2, tier: "S", between: null, note: null },
        { item: 3, tier: "E", between: null, note: null },
      ],
    },
  ],
};

/** The boards as the test's server keeps them, each write applied to them, and what was written. */
let kept: RankingsAnswer;
let written: { url: string; body: unknown }[];
/** While set, the server holds its answers until the test lets them go. */
let held: Promise<void> | null;
/** While set, the server answers a write as it comes, but its answer reaches the page only when the test lets it go. */
let late: Promise<void> | null;
/** While set, the server refuses each write with these words, keeping nothing. */
let refused: string | null;

/** The module's routes as the server answers them (../server/http.ts), on `kept`. */
async function route(url: string, init?: RequestInit): Promise<Response> {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  if (init?.method !== "POST") return json(kept);
  const body = JSON.parse(String(init.body)) as Record<string, unknown>;
  written.push({ url, body });
  const arrives = late;
  if (held) await held;
  if (refused !== null) return new Response(JSON.stringify({ error: refused }), { status: 400, headers: { "content-type": "application/json" } });
  const fish = kept.boards[0]!;
  if (url === PLACE_URL) {
    const { ranker, item, tier, between, note } = body as unknown as PlaceBody;
    const rankings = fish.rankings.map((ranking) =>
      ranking.ranker.id !== ranker ? ranking : { ...ranking, places: [...ranking.places.filter((place) => place.item !== item), ...(tier === null ? [] : [{ item, tier, between, note }])] },
    );
    kept = { boards: [{ ...fish, rankings }, ...kept.boards.slice(1)] };
  }
  if (url === ITEMS_URL) kept = { boards: [{ ...fish, items: [...fish.items, { id: Math.max(...fish.items.map((item) => item.id)) + 1, name: String(body.name) }] }, ...kept.boards.slice(1)] };
  const begun = fish.rankings.some((ranking) => ranking.ranker.name !== null && foldName(ranking.ranker.name) === foldName(String(body.name)));
  if (url === RANKINGS_URL && !begun) kept = { boards: [{ ...fish, rankings: [...fish.rankings, { ranker: { id: 3, name: String(body.name) }, day: "2026-12-09", places: [] }] }, ...kept.boards.slice(1)] };
  const answer = json(kept);
  if (arrives) await arrives;
  return answer;
}

/** Whether the window is a phone's (the console's break, useNarrow's query). */
function onPhone(phone: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: phone && query === "(max-width: 899px)", media: query, addEventListener() {}, removeEventListener() {} }));
}

beforeEach(() => {
  kept = { boards: [FISH] };
  written = [];
  held = null;
  late = null;
  refused = null;
  history.replaceState(null, "", "/life-archive/rankings");
  vi.stubGlobal("fetch", vi.fn(route));
  onPhone(false);
});
afterEach(() => (cleanup(), vi.unstubAllGlobals()));

async function page() {
  // Inside a main, as the console draws a view.
  render(
    <main>
      <RankingsView />
    </main>,
  );
  await screen.findByRole("heading", { name: "Fish" });
  return userEvent.setup();
}

/** What a ranking holds in a tier ("not ranked yet" for what it has not placed), each item as its words read. */
const cell = (name: string) => within(screen.getByRole("list", { name })).queryAllByRole("listitem").map((item) => item.textContent);

async function noViolations() {
  const result = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
  expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test("draws the rankings side by side, tier by tier: each item torn between two tiers as A/B, its note, and what each has not ranked yet", async () => {
  await page();
  expect(fetch).toHaveBeenCalledWith(RANKINGS_API, expect.anything());
  expect(screen.getByRole("list", { name: "Fish, You and Mira side by side" })).toBeTruthy();
  expect([cell("You, tier S"), cell("Mira, tier S")]).toEqual([["Salmon"], ["Cod"]]);
  expect(cell("You, tier A")).toEqual(["CodA/Bwith lemon"]);
  expect(screen.getByTitle("Torn between A and B in your ranking").textContent).toBe("A/B");
  expect([cell("You, tier E: none"), cell("Mira, tier E")]).toEqual([[], ["Eel"]]);
  expect([cell("You, not ranked yet"), cell("Mira, not ranked yet")]).toEqual([["Eel"], ["Salmon"]]);
  expect(screen.getAllByRole("img").map((mark) => mark.getAttribute("aria-label"))).toEqual(["Tier S", "Tier A", "Tier B", "Tier C", "Tier D", "Tier E"]);
  await noViolations();
});

test("on a desk, a tier chosen in a ranking's editor is kept and drawn, and what it was torn with is offered", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit Mira's ranking$/ }));
  const sheet = screen.getByRole("dialog", { name: "Mira's ranking of Fish" });
  await user.click(within(within(sheet).getByRole("radiogroup", { name: "Salmon: its tier" })).getByRole("radio", { name: "A" }));
  expect(written).toEqual([{ url: PLACE_URL, body: { board: "fish", ranker: 2, item: 1, tier: "A", between: null, note: null } }]);
  expect(await screen.findByRole("list", { name: "Mira, tier A" })).toBeTruthy();
  expect(cell("Mira, tier A")).toEqual(["Salmon"]);
  expect(cell("Mira, not ranked yet")).toEqual([]);
  const torn = within(sheet).getByRole("radiogroup", { name: "Salmon: torn with" });
  expect(within(torn).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Only A", "or S", "or B"]);
  await noViolations();
});

test("on a desk, a second choice made before the first is answered is written after it, keeping what the first kept", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  const sheet = screen.getByRole("dialog", { name: "Your ranking of Fish" });
  let answer!: () => void;
  held = new Promise((resolve) => (answer = resolve));
  await user.type(within(sheet).getByRole("textbox", { name: "A note on Salmon" }), "pricey");
  await user.click(within(within(sheet).getByRole("radiogroup", { name: "Salmon: torn with" })).getByRole("radio", { name: "or A" }));
  expect(written.map((one) => one.body)).toEqual([{ board: "fish", ranker: 1, item: 1, tier: "S", between: null, note: "pricey" }]);
  held = null;
  answer();
  await vi.waitFor(() => expect(written).toHaveLength(2));
  expect(written[1]).toEqual({ url: PLACE_URL, body: { board: "fish", ranker: 1, item: 1, tier: "S", between: "A", note: "pricey" } });
  await vi.waitFor(() => expect(cell("You, tier S")).toEqual(["SalmonS/Apricey"]));
});

test("on a desk, a choice made in an editor closed and opened again before an earlier one is answered is written after it, keeping it", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  let answer!: () => void;
  held = new Promise((resolve) => (answer = resolve));
  await user.click(within(within(screen.getByRole("dialog", { name: "Your ranking of Fish" })).getByRole("radiogroup", { name: "Salmon: its tier" })).getByRole("radio", { name: "A" }));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  const sheet = screen.getByRole("dialog", { name: "Your ranking of Fish" });
  expect(within(within(sheet).getByRole("radiogroup", { name: "Salmon: its tier" })).getByRole("radio", { checked: true }).textContent).toBe("A");
  await user.type(within(sheet).getByRole("textbox", { name: "A note on Salmon" }), "pricey");
  await user.tab();
  expect(written.map((one) => one.body)).toEqual([{ board: "fish", ranker: 1, item: 1, tier: "A", between: null, note: null }]);
  held = null;
  answer();
  await vi.waitFor(() => expect(written).toHaveLength(2));
  expect(written[1]).toEqual({ url: PLACE_URL, body: { board: "fish", ranker: 1, item: 1, tier: "A", between: null, note: "pricey" } });
  await vi.waitFor(() => expect(cell("You, tier A")).toEqual(["CodA/Bwith lemon", "Salmonpricey"]));
});

test("on a desk, a note still being written is shown in an editor closed and opened again, and passing through it keeps it", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  let answer!: () => void;
  held = new Promise((resolve) => (answer = resolve));
  await user.type(within(screen.getByRole("dialog", { name: "Your ranking of Fish" })).getByRole("textbox", { name: "A note on Salmon" }), "pricey");
  await user.tab();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  const note = within(screen.getByRole("dialog", { name: "Your ranking of Fish" })).getByRole("textbox", { name: "A note on Salmon" }) as HTMLInputElement;
  expect(note.value).toBe("pricey");
  await user.click(note);
  await user.tab();
  held = null;
  answer();
  await vi.waitFor(() => expect(cell("You, tier S")).toEqual(["Salmonpricey"]));
  await act(() => new Promise((settled) => setTimeout(settled, 20)));
  expect(written.map((one) => one.body)).toEqual([{ board: "fish", ranker: 1, item: 1, tier: "S", between: null, note: "pricey" }]);
});

test("on a desk, a choice refused after its editor was closed and opened again says so there, and the row goes back to what was kept", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  let answer!: () => void;
  held = new Promise((resolve) => (answer = resolve));
  await user.click(within(within(screen.getByRole("dialog", { name: "Your ranking of Fish" })).getByRole("radiogroup", { name: "Salmon: its tier" })).getByRole("radio", { name: "A" }));
  await user.keyboard("{Escape}");
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  const sheet = screen.getByRole("dialog", { name: "Your ranking of Fish" });
  const salmon = () => within(within(sheet).getByRole("radiogroup", { name: "Salmon: its tier" })).getByRole("radio", { checked: true }).textContent;
  expect(salmon()).toBe("A");
  refused = "the board is being moved";
  held = null;
  answer();
  expect((await within(sheet).findByRole("alert")).textContent).toBe("Salmon was not kept: the board is being moved");
  expect(salmon()).toBe("S");
  expect(cell("You, tier S")).toEqual(["Salmon"]);
});

test("on a desk, what an item may be torn with follows the tier chosen while that choice is unanswered", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  const sheet = screen.getByRole("dialog", { name: "Your ranking of Fish" });
  let answer!: () => void;
  held = new Promise((resolve) => (answer = resolve));
  await user.click(within(within(sheet).getByRole("radiogroup", { name: "Cod: its tier" })).getByRole("radio", { name: "C" }));
  const torn = within(sheet).getByRole("radiogroup", { name: "Cod: torn with" });
  expect(within(torn).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Only C", "or B", "or D"]);
  held = null;
  answer();
  await vi.waitFor(() => expect(cell("You, tier C")).toEqual(["Codwith lemon"]));
});

test("on a desk, Escape in a note puts back the note still being written, not the one answered before it", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  const sheet = screen.getByRole("dialog", { name: "Your ranking of Fish" });
  let answer!: () => void;
  held = new Promise((resolve) => (answer = resolve));
  const noteOnSalmon = () => within(sheet).getByRole("textbox", { name: "A note on Salmon" }) as HTMLInputElement;
  await user.type(noteOnSalmon(), "pricey");
  await user.tab();
  expect(written.map((one) => one.body)).toEqual([{ board: "fish", ranker: 1, item: 1, tier: "S", between: null, note: "pricey" }]);
  const note = noteOnSalmon();
  await user.type(note, " and dry{Escape}");
  expect(note.value).toBe("pricey");
  expect(screen.getByRole("dialog", { name: "Your ranking of Fish" })).toBeTruthy();
  await user.tab();
  held = null;
  answer();
  await vi.waitFor(() => expect(cell("You, tier S")).toEqual(["Salmonpricey"]));
  expect(written).toHaveLength(1);
});

test("on a desk, an item added while a choice is unanswered is written after it, and the choice's older answer does not draw over it", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit your ranking$/ }));
  const sheet = screen.getByRole("dialog", { name: "Your ranking of Fish" });
  let arrive!: () => void;
  late = new Promise((resolve) => (arrive = resolve));
  await user.click(within(within(sheet).getByRole("radiogroup", { name: "Eel: its tier" })).getByRole("radio", { name: "B" }));
  late = null;
  await user.type(within(sheet).getByRole("textbox", { name: "Add an item to Fish" }), "Ève{Enter}");
  expect(written.map((one) => one.url)).toEqual([PLACE_URL]);
  arrive();
  await vi.waitFor(() => expect(written.map((one) => one.url)).toEqual([PLACE_URL, ITEMS_URL]));
  await vi.waitFor(() => expect(cell("You, not ranked yet")).toEqual(["Ève"]));
  await act(() => new Promise((settled) => setTimeout(settled, 20)));
  expect(cell("You, tier B")).toEqual(["Eel"]);
  expect(cell("You, not ranked yet")).toEqual(["Ève"]);
});

test("on a desk, Back to another board closes the sheet opened on the first", async () => {
  const films: BoardShown = { ...FISH, key: "films", name: "Films", items: [{ id: 4, name: "Mira's film" }], rankings: [{ ...FISH.rankings[1]!, places: [] }] };
  kept = { boards: [FISH, films] };
  const user = await page();
  await user.click(screen.getByRole("button", { name: /^Edit Mira's ranking$/ }));
  expect(screen.getByRole("dialog", { name: "Mira's ranking of Fish" })).toBeTruthy();
  history.pushState(null, "", "/life-archive/rankings?board=films");
  act(() => void dispatchEvent(new PopStateEvent("popstate")));
  expect(await screen.findByRole("heading", { name: "Films" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("on a desk, a ranking begun by a name goes beside the others and opens its editor", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: "Add a ranking" }));
  await user.type(within(screen.getByRole("dialog", { name: "A ranking of Fish" })).getByRole("textbox", { name: "Whose ranking it is" }), "Wren{Enter}");
  expect(written).toEqual([{ url: RANKINGS_URL, body: { board: "fish", name: "Wren" } }]);
  expect(await screen.findByRole("dialog", { name: "Wren's ranking of Fish" })).toBeTruthy();
  expect(cell("Wren, not ranked yet")).toEqual(["Salmon", "Cod", "Eel"]);
});

test("on a desk, the editor of a ranking whose name begins with a small letter is titled as it was typed", async () => {
  const user = await page();
  await user.click(screen.getByRole("button", { name: "Add a ranking" }));
  await user.type(within(screen.getByRole("dialog", { name: "A ranking of Fish" })).getByRole("textbox", { name: "Whose ranking it is" }), "yuki{Enter}");
  expect(await screen.findByRole("dialog", { name: "yuki's ranking of Fish" })).toBeTruthy();
});

test("on a desk, a ranking begun by the name of one there already, whatever its case or how its accents were typed, opens that one's editor", async () => {
  kept = { boards: [{ ...FISH, rankings: [...FISH.rankings, { ranker: { id: 4, name: "Émile" }, day: "2026-12-08", places: [] }] }] };
  const user = await page();
  await user.click(screen.getByRole("button", { name: "Add a ranking" }));
  await user.type(within(screen.getByRole("dialog", { name: "A ranking of Fish" })).getByRole("textbox", { name: "Whose ranking it is" }), "e\u0301mile{Enter}");
  expect(written).toEqual([{ url: RANKINGS_URL, body: { board: "fish", name: "e\u0301mile" } }]);
  expect(await screen.findByRole("dialog", { name: "Émile's ranking of Fish" })).toBeTruthy();
});

test("on a phone the board is there to read, with nothing that writes", async () => {
  onPhone(true);
  await page();
  expect(cell("Mira, tier S")).toEqual(["Cod"]);
  expect(screen.queryAllByRole("button")).toEqual([]);
  await noViolations();
});
