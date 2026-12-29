// @vitest-environment jsdom
// The Modules page (ModulesView.tsx) on made-up answers of the server's shape (modulesWire.ts), one for each state the
// owner's board showed: all fine; one broken; several at once (broken, a claim refused, work stopped, switched off since
// the start); a start without modules; a Detail opened; a read that failed; a page half
// that failed, or was left out, in this browser; what is no one module's (the settings unread); and a module kept in a folder of its own. The modules are made up (Garden, Pond, Orchard and their neighbours, on
// example.org); and axe on the busiest.

import "../ui/testing/setup.ts";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dateText, timeText } from "../format.ts";
import { pageHalfOutcomes, type PageHalfOutcome } from "../modules.ts";
import type { ModuleRow, ModulesAnswer } from "../modulesWire.ts";
import { PAGE_FAILED_SAYS, PAGE_FAILED_TODO } from "./joined.ts";
import { ModulesView } from "./ModulesView.tsx";

vi.mock("../modules.ts", () => ({ pageHalfOutcomes: vi.fn(() => ({})) }));
const halves = vi.mocked(pageHalfOutcomes);

const STOPPED = "2026-11-19T07:41:00.000Z";
const SDK_REASON = "/Users/you/life-archive/modules/garden/package.json says it runs on SDK ^2.0.0, and this life archive's SDK is 1.5.0: update the life archive";

const row = (over: Partial<ModuleRow> & Pick<ModuleRow, "id" | "name">): ModuleRow => ({
  tracks: `A made-up line for ${over.id}.`,
  version: "0.0.0",
  state: "on",
  pending: null,
  from: { kind: "checkout" },
  needs: [],
  ...over,
});

/** The modules that ship with a made-up archive: three on, one off. */
const SHIPPED: ModuleRow[] = [
  row({ id: "almanac", name: "Almanac" }),
  row({ id: "lantern", name: "Lantern" }),
  row({ id: "meadow", name: "Meadow" }),
  row({ id: "weather", name: "Weather", state: "off" }),
];

const GARDEN = row({
  id: "garden",
  name: "Garden",
  tracks: "The beds of a garden: what was sown where and when, what came up, and what was picked.",
  version: "0.3.0",
  state: "broken",
  needs: [{ kind: "broken", says: "It was written for a newer version of life archive.", todo: "Update life archive.", detail: SDK_REASON }],
});

const answer = (over: Partial<ModulesAnswer> = {}): ModulesAnswer => ({
  sdk: "1.5.0",
  started: "2026-11-19T08:00:00.000Z",
  coreOnly: null,
  attention: "none",
  problems: [],
  modules: SHIPPED,
  ...over,
});

const FINE = answer();
const BROKEN = answer({ attention: "broken", modules: [GARDEN, ...SHIPPED] });
const BUSY = answer({
  attention: "broken",
  modules: [
    GARDEN,
    row({
      id: "pond",
      name: "Pond",
      version: "1.2.0",
      state: "broken",
      needs: [{ kind: "broken", says: "It asks for something another module already has: the address /api/archive, which Almanac holds.", todo: "Switch one of the two off, or update the module." }],
    }),
    row({
      id: "lantern",
      name: "Lantern",
      needs: [{ kind: "stopped", says: "It is on, but its background work has stopped.", todo: "Restart the server.", detail: "lantern's background work stopped after its third failure in a row: database is locked", at: STOPPED }],
    }),
    row({ id: "meadow", name: "Meadow", pending: "off after a restart", needs: [{ kind: "changed", says: "Switched off since the server started.", todo: "Restart the server to apply." }] }),
    row({ id: "almanac", name: "Almanac" }),
    row({ id: "weather", name: "Weather", state: "off" }),
  ],
});
const CORE_ONLY = answer({
  coreOnly: {
    since: "2026-11-18T21:30:00.000Z",
    why: "trying a start without them",
    says: "The server was started without modules.",
    todo: "Nothing is wrong with them: they were not loaded. To bring them back, run npm run modules -- core-only off, then restart.",
  },
  modules: SHIPPED.map((one) => ({ ...one, state: "not-loaded" as const })),
});

let served: () => Response;
const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const asked = vi.fn(async (_url: string, _init?: RequestInit) => served());

beforeEach(() => {
  halves.mockReturnValue({});
  vi.stubGlobal("fetch", asked);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)));
const check = async (container: HTMLElement) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`);

async function open(body: ModulesAnswer) {
  served = json(body);
  const view = render(<ModulesView />, { reactStrictMode: false });
  await screen.findByRole("table", { name: "Modules" });
  return { user: userEvent.setup(), container: view.container };
}

/** Each KPI's label, value and note, as read. */
const kpis = () =>
  within(screen.getByRole("list", { name: "Modules" }))
    .getAllByRole("listitem")
    .map((kpi) => ({ text: [...kpi.children].map((part) => part.textContent).join(" | "), tone: kpi.className }));
/** Each row of the table named `name`, as its cells' words. */
const rowsOf = (name: string) =>
  within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .slice(1)
    .map((tr) => within(tr).getAllByRole("cell").map((cell) => cell.textContent));
const rowElements = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("row").slice(1);

test("all fine: the KPIs, every module on then off, no card of attention, and the quiet line", async () => {
  const { container } = await open(FINE);
  expect(asked.mock.calls[0][0]).toBe("/life-archive/api/modules");
  expect(kpis()).toEqual([
    { text: "On | 3 | running now", tone: "kpi kpi--text" },
    { text: "Off | 1 | Weather", tone: "kpi kpi--text" },
    { text: "Needs attention | 0 | nothing", tone: "kpi kpi--muted" },
  ]);
  expect(screen.queryByRole("table", { name: "Needs attention" })).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(rowsOf("Modules")).toEqual([
    ["Almanacalmanac", "A made-up line for almanac.", "On", "0.0.0", "With life archive"],
    ["Lanternlantern", "A made-up line for lantern.", "On", "0.0.0", "With life archive"],
    ["Meadowmeadow", "A made-up line for meadow.", "On", "0.0.0", "With life archive"],
    ["Weatherweather", "A made-up line for weather.", "Off", "0.0.0", "With life archive"],
  ]);
  expect(within(rowElements("Modules")[0]).getByText("On").className).toBe("c-status c-status--in");
  expect(within(rowElements("Modules")[3]).getByText("Off").className).toBe("c-status c-status--muted");
  expect(container.querySelector(".modules__foot")!.textContent).toBe("For a module of your own, ask your agent or run npm run modules.");
  // On a phone the version and where its code is are left out, as Sources leaves out what it brought.
  const [, , , version, from] = within(rowElements("Modules")[0]).getAllByRole("cell");
  expect([version.className, from.className]).toEqual(["c-table__cell c-table__cell--phone-hide", "c-table__cell c-table__cell--phone-hide"]);
});

test("one broken: it is first, red, in plain words with what to do and its Detail closed; the KPI says it in the alert tone", async () => {
  await open(BROKEN);
  expect(kpis()[2]).toEqual({ text: "Needs attention | 1 | Garden", tone: "kpi kpi--out" });
  expect(rowsOf("Needs attention")).toEqual([["Gardengarden", "It was written for a newer version of life archive.Detail", "Update life archive."]]);
  const [attention] = rowElements("Needs attention");
  expect(attention.className).toBe("c-table__row c-table__row--out");
  expect(within(attention).getByRole("button", { name: "Detail" }).getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText(SDK_REASON)).toBeNull();
  expect(screen.getByRole("table", { name: "Needs attention" }).closest(".card")!.querySelector(".card__aside")!.textContent).toBe("1");
  // In the list it comes first, its word Broken; its row is not tinted there (the card above says it).
  const [first] = rowElements("Modules");
  expect(first.className).toBe("c-table__row");
  expect(rowsOf("Modules")[0]).toEqual(["Gardengarden", GARDEN.tracks, "Broken", "0.3.0", "With life archive"]);
  expect(within(first).getByText("Broken").className).toBe("c-status c-status--out");
});

test("a Detail opened: the technical reason in place, under the plain sentence, closed again by the same press", async () => {
  const { user } = await open(BROKEN);
  const detail = screen.getByRole("button", { name: "Detail" });
  await user.click(detail);
  expect(detail.getAttribute("aria-expanded")).toBe("true");
  const reason = screen.getByText(SDK_REASON);
  expect(reason.tagName).toBe("CODE");
  expect(reason.className).toBe("modules__reason");
  expect(rowElements("Needs attention")[0].contains(reason)).toBe(true);
  await user.click(detail);
  expect(screen.queryByText(SDK_REASON)).toBeNull();
});

test("several at once: red rows first, the restart waiting amber, the notes under the states", async () => {
  const { container } = await open(BUSY);
  expect(kpis()).toEqual([
    { text: "On | 3 | Meadow off after a restart", tone: "kpi kpi--text" },
    { text: "Off | 1 | Weather", tone: "kpi kpi--text" },
    { text: "Needs attention | 4 | Garden, Pond, Lantern, Meadow", tone: "kpi kpi--out" },
  ]);
  expect(rowsOf("Needs attention").map(([name, said, todo]) => [name, said, todo])).toEqual([
    ["Gardengarden", "It was written for a newer version of life archive.Detail", "Update life archive."],
    ["Pondpond", "It asks for something another module already has: the address /api/archive, which Almanac holds.", "Switch one of the two off, or update the module."],
    ["Lanternlantern", `It is on, but its background work has stopped.${dateText(Date.parse(STOPPED))}, ${timeText(Date.parse(STOPPED))}Detail`, "Restart the server."],
    ["Meadowmeadow", "Switched off since the server started.", "Restart the server to apply."],
  ]);
  expect(rowElements("Needs attention").map((tr) => tr.className)).toEqual([
    "c-table__row c-table__row--out",
    "c-table__row c-table__row--out",
    "c-table__row c-table__row--out",
    "c-table__row c-table__row--mild",
  ]);
  // A claim refused has no Detail: its sentence is the plain words.
  expect(within(rowElements("Needs attention")[1]).queryByRole("button")).toBeNull();
  expect(rowsOf("Modules").map(([name, , state]) => [name, state])).toEqual([
    ["Gardengarden", "Broken"],
    ["Pondpond", "Broken"],
    ["Lanternlantern", "Onwork stopped"],
    ["Meadowmeadow", "Onoff after a restart"],
    ["Almanacalmanac", "On"],
    ["Weatherweather", "Off"],
  ]);
  expect(within(rowElements("Modules")[3]).getByText("off after a restart").className).toBe("modules__note c-status c-status--mild");
  expect(within(rowElements("Modules")[2]).getByText("work stopped").className).toBe("modules__note c-status c-status--out");
  expect(await check(container)).toEqual([]);
});

test("only a restart waiting: the KPI in the mild tone, the one row amber", async () => {
  await open(answer({ attention: "restart", modules: [row({ id: "meadow", name: "Meadow", pending: "off after a restart", needs: [{ kind: "changed", says: "Switched off since the server started.", todo: "Restart the server to apply." }] })] }));
  expect(kpis()[2]).toEqual({ text: "Needs attention | 1 | Meadow", tone: "kpi kpi--mild" });
  expect(rowElements("Needs attention")[0].className).toBe("c-table__row c-table__row--mild");
});

test("a start without modules: the server's words across the top, why beneath, every module not loaded, On nought and none loaded", async () => {
  await open(CORE_ONLY);
  const banner = screen.getByRole("status");
  expect(banner.querySelector("strong")!.textContent).toBe("The server was started without modules.");
  expect(banner.textContent).toBe(
    "The server was started without modules. Nothing is wrong with them: they were not loaded. To bring them back, run npm run modules -- core-only off, then restart." +
      `Asked for on ${dateText(Date.parse("2026-11-18T21:30:00.000Z"))}: trying a start without them`,
  );
  expect(banner.querySelector(".modules__why")!.textContent).toBe(`Asked for on ${dateText(Date.parse("2026-11-18T21:30:00.000Z"))}: trying a start without them`);
  expect(kpis()).toEqual([
    { text: "On | 0 | 4 switched on, none loaded", tone: "kpi kpi--muted" },
    { text: "Off | 0 | none", tone: "kpi kpi--muted" },
    { text: "Needs attention | 0 | nothing", tone: "kpi kpi--muted" },
  ]);
  expect(rowsOf("Modules").map(([, , state]) => state)).toEqual(["Not loaded", "Not loaded", "Not loaded", "Not loaded"]);
  expect(screen.queryByRole("table", { name: "Needs attention" })).toBeNull();
  // No reason given: the server's words alone.
  cleanup();
  await open({ ...CORE_ONLY, coreOnly: { ...CORE_ONLY.coreOnly!, why: null } });
  expect(screen.getByRole("status").querySelector(".modules__why")).toBeNull();
});

test("work that stopped says when, in the archive's zone, beside what happened", async () => {
  await open(BUSY);
  const at = within(rowElements("Needs attention")[2]).getByText(`${dateText(Date.parse(STOPPED))}, ${timeText(Date.parse(STOPPED))}`);
  expect(at.tagName).toBe("TIME");
  expect(at.getAttribute("datetime")).toBe(STOPPED);
});

test("what is no one module's: first under Needs attention, red, as the archive's, its Detail, counted in the KPI", async () => {
  const unread = { kind: "broken" as const, says: "The settings could not be read.", todo: "Ask your agent to look at them.", detail: "settings.json: Unexpected token } in JSON at position 41" };
  const { user } = await open({ ...BROKEN, problems: [unread] });
  expect(rowsOf("Needs attention")).toEqual([
    ["This archive", `${unread.says}Detail`, unread.todo],
    ["Gardengarden", "It was written for a newer version of life archive.Detail", "Update life archive."],
  ]);
  expect(rowElements("Needs attention")[0].className).toBe("c-table__row c-table__row--out");
  expect(kpis()[2]).toEqual({ text: "Needs attention | 2 | This archive, Garden", tone: "kpi kpi--out" });
  await user.click(within(rowElements("Needs attention")[0]).getByRole("button", { name: "Detail" }));
  expect(screen.getByText(unread.detail).className).toBe("modules__reason");
  // Alone, with every module fine, it is still red.
  cleanup();
  await open({ ...FINE, problems: [unread] });
  expect(kpis()[2]).toEqual({ text: "Needs attention | 1 | This archive", tone: "kpi kpi--out" });
});

test("a read that failed: the console's failed page, with why; the browser's console has it too", async () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  served = json({ error: "the archive's folder could not be read" }, 500);
  render(<ModulesView />, { reactStrictMode: false });
  expect(await screen.findByRole("heading", { name: "The list of modules could not be shown" })).toBeTruthy();
  expect(screen.getByText("the archive's folder could not be read")).toBeTruthy();
  expect(said).toHaveBeenCalled();
});

test("a read again on coming back into view; one that fails then keeps what was read and says it could not refresh", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  await open(FINE);
  expect(asked).toHaveBeenCalledTimes(1);
  served = () => {
    throw new Error("Failed to fetch");
  };
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  await settle();
  expect(asked).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Could not refresh: Failed to fetch")).toBeTruthy();
  expect(screen.getByRole("table", { name: "Modules" })).toBeTruthy();
});

test("an answer that is not the list (a page served with a 200) is the console's failed page, not a broken view", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  served = () => new Response("<!doctype html><title>Sign in</title>", { status: 200, headers: { "content-type": "text/html" } });
  render(<ModulesView />, { reactStrictMode: false });
  expect(await screen.findByRole("heading", { name: "The list of modules could not be shown" })).toBeTruthy();
  expect(screen.getByText("the answer was not the list of modules")).toBeTruthy();
});

test("a read made earlier that lands after a later one is dropped: the page shows the latest", async () => {
  let landEarlier: (res: Response) => void = () => {};
  served = json(FINE);
  const later = asked.getMockImplementation()!;
  asked.mockImplementationOnce(() => new Promise<Response>((resolve) => (landEarlier = resolve)));
  render(<ModulesView />, { reactStrictMode: false });
  asked.mockImplementation(later);
  await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  await screen.findByRole("table", { name: "Modules" });
  expect(screen.queryByRole("table", { name: "Needs attention" })).toBeNull();
  await act(async () => landEarlier(json(BROKEN)()));
  await settle();
  expect(asked).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("table", { name: "Needs attention" })).toBeNull();
});

test("a page half that failed in this browser: under Needs attention in the same shape, its message the Detail, counted once", async () => {
  halves.mockReturnValue({ almanac: { state: "failed", message: "Failed to fetch dynamically imported module: /modules/almanac/viewer.tsx" }, lantern: { state: "loaded" } } satisfies Record<string, PageHalfOutcome>);
  const { user } = await open(FINE);
  expect(kpis()[2]).toEqual({ text: "Needs attention | 1 | Almanac", tone: "kpi kpi--out" });
  expect(rowsOf("Needs attention")).toEqual([["Almanacalmanac", `${PAGE_FAILED_SAYS}Detail`, PAGE_FAILED_TODO]]);
  await user.click(screen.getByRole("button", { name: "Detail" }));
  expect(screen.getByText("Failed to fetch dynamically imported module: /modules/almanac/viewer.tsx").className).toBe("modules__reason");
  expect(rowsOf("Modules")[0].slice(0, 3)).toEqual(["Almanacalmanac", "A made-up line for almanac.", "Onpage not shown"]);
});

test("a page half left out for a claim: its sentence is what happened; not said again for a module the server says is broken", async () => {
  const sentence = "Lantern's page is not shown: it claims the page almanac, which Almanac holds.";
  halves.mockReturnValue({ lantern: { state: "refused", sentence, refusal: "module" }, garden: { state: "failed", message: "never loaded" } });
  await open(BROKEN);
  expect(rowsOf("Needs attention")).toEqual([
    ["Gardengarden", "It was written for a newer version of life archive.Detail", "Update life archive."],
    ["Lanternlantern", sentence, "Switch one of the two off, or update the module."],
  ]);
  expect(kpis()[2].text).toBe("Needs attention | 2 | Garden, Lantern");
});

test("a page half left out with no second module to switch off: what the life archive holds, or what its viewer.tsx declares", async () => {
  const core = "Lantern's page is not shown: it claims the page events, which the life archive holds.";
  const declares = "Almanac's page is not shown: the console cannot take what its viewer.tsx declares (view almanac-lost: no aspect nowhere).";
  halves.mockReturnValue({ lantern: { state: "refused", sentence: core, refusal: "core" }, almanac: { state: "refused", sentence: declares, refusal: "declares" } });
  await open(FINE);
  expect(rowsOf("Needs attention")).toEqual([
    ["Almanacalmanac", declares, "Update or fix the module."],
    ["Lanternlantern", core, "Switch it off, or update the module."],
  ]);
});

test("a module whose name is its id (it states none) is named once", async () => {
  await open({ ...FINE, modules: [row({ id: "quarry", name: "quarry" })] });
  expect(rowsOf("Modules")[0][0]).toBe("quarry");
});

test("one kept in a folder of its own says so in a few words, the folder's path its note; what a module keeps is whole on its title", async () => {
  const orchard = row({ id: "orchard", name: "Orchard", from: { kind: "beside", folder: "/made-up/checkouts/orchard" } });
  const { user } = await open({ ...FINE, modules: [orchard, GARDEN] });
  // One in the life archive's own modules has no note to open.
  expect(within(rowElements("Modules")[0]).queryByRole("button")).toBeNull();
  // A folder's path is the note on the words (the seam's Tip): hidden until they are pointed at, focused or tapped.
  const from = within(rowElements("Modules")[1]).getAllByRole("cell")[4];
  const words = within(from).getByRole("button", { name: "A folder of its own" });
  const note = screen.getByText("/made-up/checkouts/orchard");
  expect([words.className, note.dataset.part, note.className, note.hidden]).toEqual(["modules__folder", "tip", "modules__path", true]);
  expect(from.textContent!.replace(note.textContent!, "")).toBe("A folder of its own");
  await user.click(words);
  await settle();
  expect(note.hidden).toBe(false);
  const keeps = within(rowElements("Modules")[0]).getByText(GARDEN.tracks!);
  expect([keeps.className, keeps.getAttribute("title")]).toEqual(["modules__keeps", GARDEN.tracks]);
});
