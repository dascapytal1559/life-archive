// @vitest-environment jsdom
// The console's rail and tabs wired onto the seam's links, briefly (the links themselves are viewer/ui/links.test.tsx's):
// the rail lists the aspects in the order kept on this device with the page shown marked; a click opens a page in place;
// Option+↓ goes through to the kept order and the archive's copy; on a phone nothing moves and no grip shows; a page
// of several views draws its tabs, its out-links after them, and none for a page of one; the phone's page button opens
// the list of pages as a dialog and gets the focus back as it closes; the browser's colour round the page is the
// skin's page token at the console's root, following the look and the skin, under StrictMode. The rail's second group,
// Modules at its foot: never sortable and never in the order kept, walked by the arrows with his pages as one list, its
// dot in each tone with the words a screen reader says, on a phone's page button and in its list too; and Jump to
// listing it after his pages. The whole console is not
// drawn here: it would draw the Events calendar and ask the server for it. Made-up aspects and views throughout.

import "../ui/testing/setup.ts";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, useRef, useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installTokens } from "../skin/testing/tokens.ts";
import type { ModulesAttention } from "../modulesWire.ts";
import { jumpPages, PageList, RailPages, Tabs, useRailOrder, useThemeColor } from "./Console.tsx";
import { jumpEntries } from "./Jump.tsx";
import type { Theme } from "./theme.ts";
import { ORDER_KEY } from "./order.ts";
import type { Aspect, View } from "./registry.ts";

const aspect = (key: string, label: string, links?: Aspect["links"]): Aspect => ({ key, label, blurb: `${label}, in a line`, icon: "events", links });
const view = (key: string, label: string, under: string, section = key): View => ({ key, label, aspects: [under], section, blurb: `The ${label} view`, component: () => null });

const MAP = { label: "Map", blurb: "The map, elsewhere", href: () => "https://example.org/map" };
const BASE = [aspect("events", "Events"), aspect("garden", "Garden"), aspect("orchard", "Orchard", () => [MAP])];
const VIEWS = [view("calendar", "Calendar", "events"), view("tables", "Tables", "events"), view("beds", "Beds", "garden"), view("trees", "Trees", "orchard")];

/** The rail as the console draws it: the order kept on this device, changed through `arrange`. */
function Rail({ desk, onGo }: { desk: boolean; onGo: (path: string) => void }) {
  const [aspects, arrange] = useRailOrder(BASE);
  return <RailPages aspects={aspects} views={VIEWS} current="garden" desk={desk} onGo={onGo} onOrder={arrange} />;
}

const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null)));
beforeEach(() => {
  vi.stubGlobal("fetch", send);
  localStorage.setItem(ORDER_KEY, JSON.stringify(["orchard", "events", "garden"]));
});
afterEach(() => {
  vi.unstubAllGlobals();
  send.mockClear();
  localStorage.clear();
});

const names = () => screen.getAllByRole("link").map((link) => link.textContent);
const sent = () => send.mock.calls.map(([, init]) => JSON.parse(String(init?.body)));

test("the rail lists the aspects in the order kept on this device, the page shown marked, and a click opens one in place", () => {
  const onGo = vi.fn<(path: string) => void>();
  const { container } = render(<Rail desk onGo={onGo} />);
  expect(container.querySelector('[data-part="rail-pages"]')).not.toBeNull();
  expect(names()).toEqual(["Orchard", "Events", "Garden"]);
  const garden = screen.getByRole("link", { name: "Garden" });
  expect(garden.getAttribute("aria-current")).toBe("page");
  expect(garden.getAttribute("href")).toBe("/life-archive/garden");
  expect(garden.getAttribute("title")).toBe("Garden, in a line");
  expect(garden.querySelector(".console__item-name")?.textContent).toBe("Garden");
  expect(garden.querySelector(".console__grip")).not.toBeNull();
  // The kept order is sent to the archive's copy as the console opens.
  expect(sent()).toEqual([{ order: ["orchard", "events", "garden"] }]);
  fireEvent.click(screen.getByRole("link", { name: "Events" }));
  expect(onGo.mock.calls).toEqual([["/life-archive/events"]]);
});

test("Option+↓ on a desk moves the aspect a place, keeps the new order on this device and sends it", async () => {
  const user = userEvent.setup();
  render(<Rail desk onGo={() => {}} />);
  send.mockClear();
  await user.tab();
  expect(document.activeElement?.textContent).toBe("Garden");
  await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
  expect(names()).toEqual(["Orchard", "Garden", "Events"]);
  expect(localStorage.getItem(ORDER_KEY)).toBe(JSON.stringify(["orchard", "garden", "events"]));
  expect(sent()).toEqual([{ order: ["orchard", "garden", "events"] }]);
  expect(document.activeElement?.textContent).toBe("Garden");
});

test("the registry's own order keeps nothing", async () => {
  localStorage.setItem(ORDER_KEY, JSON.stringify(["garden", "events", "orchard"]));
  const user = userEvent.setup();
  render(<Rail desk onGo={() => {}} />);
  send.mockClear();
  await user.tab();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  expect(names()).toEqual(["Events", "Garden", "Orchard"]);
  expect(localStorage.getItem(ORDER_KEY)).toBeNull();
  expect(sent()).toEqual([{ order: null }]);
});

test("another tab of the browser changing the order is followed", () => {
  render(<Rail desk onGo={() => {}} />);
  const order = JSON.stringify(["garden", "orchard", "events"]);
  fireEvent(window, new StorageEvent("storage", { key: ORDER_KEY, newValue: order }));
  expect(names()).toEqual(["Garden", "Orchard", "Events"]);
});

test("on a phone the order is only shown: nothing moves and no grip shows", async () => {
  const user = userEvent.setup();
  render(<Rail desk={false} onGo={() => {}} />);
  send.mockClear();
  await user.tab();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  expect(names()).toEqual(["Orchard", "Events", "Garden"]);
  expect(send).not.toHaveBeenCalled();
  expect(document.querySelector(".console__grip")).toBeNull();
  expect(screen.getByRole("link", { name: "Garden" }).hasAttribute("aria-keyshortcuts")).toBe(false);
});

test("a page of several views draws its tabs in a named strip, the view shown marked, its out-links after them", async () => {
  const onGo = vi.fn<(path: string) => void>();
  const user = userEvent.setup();
  const events = BASE[0];
  const { rerender } = render(<Tabs aspect={events} view={VIEWS[1]} views={VIEWS} onGo={onGo} />);
  const strip = screen.getByRole("navigation", { name: "Events' views" });
  expect(strip.querySelector('[data-part="tabs"]')?.getAttribute("data-orientation")).toBe("horizontal");
  expect(names()).toEqual(["Calendar", "Tables"]);
  expect(screen.getByRole("link", { name: "Tables" }).getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("link", { name: "Tables" }).getAttribute("href")).toBe("/life-archive/events/tables");
  await user.tab();
  expect(document.activeElement?.textContent).toBe("Tables");
  await user.keyboard("{ArrowRight}");
  expect(document.activeElement?.textContent).toBe("Calendar");
  await user.keyboard("{Enter}");
  expect(onGo.mock.calls).toEqual([["/life-archive/events"]]);

  const orchard = BASE[2];
  rerender(<Tabs aspect={orchard} view={VIEWS[3]} views={VIEWS} onGo={onGo} />);
  const out = screen.getByRole("link", { name: /^Map\s*\(opens in a new tab\)$/ });
  expect(out.getAttribute("target")).toBe("_blank");
  expect(out.getAttribute("href")).toBe("https://example.org/map");
  expect(out.getAttribute("title")).toBe("The map, elsewhere");
  expect(fireEvent.click(out)).toBe(true);
  expect(onGo).toHaveBeenCalledTimes(1);
  // A page of one view has none.
  rerender(<Tabs aspect={BASE[1]} view={VIEWS[2]} views={VIEWS} onGo={onGo} />);
  expect(screen.queryByRole("navigation")).toBeNull();
});

/** The phone's page button and its list, as the console holds them: open or not, the rail's pages inside. */
function Listed({ onGo }: { onGo: (path: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <PageList aspect={BASE[1]} open={open} onOpen={setOpen}>
      <RailPages aspects={BASE} views={VIEWS} current="garden" desk={false} onGo={(path) => (setOpen(false), onGo(path))} onOrder={() => undefined} />
    </PageList>
  );
}

/** Two frames: the list takes the focus, and gives it back, once the page has settled. */
const settled = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

test("the phone's page button opens the list of pages as a dialog, the focus on the page shown; Escape closes it, the focus back on the button", async () => {
  const user = userEvent.setup();
  render(<Listed onGo={() => undefined} />);
  const button = screen.getByRole("button", { name: "Page: Garden. Every page" });
  expect(button.getAttribute("aria-haspopup")).toBe("dialog");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("dialog")).toBeNull();
  button.focus();
  await user.keyboard("{Enter}");
  await settled();
  const list = screen.getByRole("dialog", { name: "Pages" });
  expect(list.getAttribute("data-part")).toBe("pages");
  expect(list.getAttribute("aria-modal")).toBe("true");
  expect(button.getAttribute("aria-expanded")).toBe("true");
  expect(list.querySelector('nav[aria-label="Aspects"]')).not.toBeNull();
  expect(document.activeElement?.textContent).toBe("Garden");
  await user.keyboard("{ArrowDown}");
  expect(document.activeElement?.textContent).toBe("Orchard");
  await user.keyboard("{Escape}");
  await settled();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(button);
});

test("a page opened from the phone's list closes the list", async () => {
  const onGo = vi.fn<(path: string) => void>();
  const user = userEvent.setup();
  render(<Listed onGo={onGo} />);
  await user.click(screen.getByRole("button", { name: "Page: Garden. Every page" }));
  await settled();
  await user.click(screen.getByRole("link", { name: "Events" }));
  await settled();
  expect(onGo.mock.calls).toEqual([["/life-archive/events"]]);
  expect(screen.queryByRole("dialog")).toBeNull();
});

/** The archive's own page, at the rail's foot, and its view. */
const MODULES = aspect("modules", "Modules");
const WITH_MODULES = [...VIEWS, view("modules-all", "Modules", "modules", "all")];

/** The rail with both groups, as the console draws it: his pages in the order kept, then Modules, with its dot's tone. */
function TwoGroups({ desk, attention = "none", current = "garden" }: { desk: boolean; attention?: ModulesAttention; current?: string }) {
  const [aspects, arrange] = useRailOrder(BASE);
  return <RailPages aspects={aspects} archive={[MODULES]} marks={{ modules: attention }} views={WITH_MODULES} current={current} desk={desk} onGo={() => undefined} onOrder={arrange} />;
}

test("the rail draws two groups: his pages, sortable, then Modules apart from them, which never moves and is never kept in his order", async () => {
  const user = userEvent.setup();
  const { container } = render(<TwoGroups desk />);
  const life = container.querySelector('[data-part="rail-pages"]')!;
  const archive = container.querySelector('[data-part="rail-archive"]')!;
  expect([...life.querySelectorAll('[data-part="link"]')].map((link) => link.textContent)).toEqual(["Orchard", "Events", "Garden"]);
  expect([...archive.querySelectorAll('[data-part="link"]')].map((link) => link.textContent)).toEqual(["Modules"]);
  expect(life.compareDocumentPosition(archive) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const modules = screen.getByRole("link", { name: "Modules" });
  expect(modules.getAttribute("href")).toBe("/life-archive/modules");
  // Not sortable: no grip, no keys to move it, and Option+↑ moves nothing.
  expect(modules.querySelector(".console__grip")).toBeNull();
  expect(modules.hasAttribute("aria-keyshortcuts")).toBe(false);
  expect(screen.getByRole("link", { name: "Garden" }).hasAttribute("aria-keyshortcuts")).toBe(true);
  send.mockClear();
  modules.focus();
  await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
  expect(names()).toEqual(["Orchard", "Events", "Garden", "Modules"]);
  expect(send).not.toHaveBeenCalled();
  // His last page moved down a place stays above Modules, and the order kept and sent never holds it.
  screen.getByRole("link", { name: "Garden" }).focus();
  await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
  expect(names()).toEqual(["Orchard", "Events", "Garden", "Modules"]);
  await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
  expect(names()).toEqual(["Orchard", "Garden", "Events", "Modules"]);
  expect(localStorage.getItem(ORDER_KEY)).toBe(JSON.stringify(["orchard", "garden", "events"]));
  expect(sent()).toEqual([{ order: ["orchard", "garden", "events"] }]);
});

test("the keyboard walks both groups as one list: ↓ from his last page to Modules and round, ↑ back, Home and End to the ends", async () => {
  const user = userEvent.setup();
  render(<TwoGroups desk />);
  const focused = () => document.activeElement?.textContent;
  await user.tab();
  expect(focused()).toBe("Garden");
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe("Modules");
  await user.keyboard("{ArrowDown}");
  expect(focused()).toBe("Orchard");
  await user.keyboard("{ArrowUp}");
  expect(focused()).toBe("Modules");
  await user.keyboard("{ArrowUp}");
  expect(focused()).toBe("Garden");
  await user.keyboard("{ArrowUp}");
  expect(focused()).toBe("Events");
  await user.keyboard("{End}");
  expect(focused()).toBe("Modules");
  await user.keyboard("{Home}");
  expect(focused()).toBe("Orchard");
  // A page picked up with Space is carried by the arrows, never handed on to Modules.
  await user.keyboard("{End}{ArrowUp}[Space]{ArrowDown}");
  expect(focused()).toBe("Garden");
  await user.keyboard("[Space]");
  expect(names()).toEqual(["Orchard", "Events", "Garden", "Modules"]);
});

test("the dot on Modules: red when something is broken, amber when a restart is waiting, none otherwise, each said in the entry's name", () => {
  const { container, rerender } = render(<TwoGroups desk attention="broken" />);
  const dot = () => container.querySelector(".console__dot");
  expect(screen.getByRole("link", { name: "Modules, something needs attention" })).toBeTruthy();
  expect(dot()?.className).toBe("console__dot console__dot--broken");
  expect(dot()?.getAttribute("aria-hidden")).toBe("true");
  rerender(<TwoGroups desk attention="restart" />);
  expect(screen.getByRole("link", { name: "Modules, a restart is waiting" })).toBeTruthy();
  expect(dot()?.className).toBe("console__dot console__dot--restart");
  rerender(<TwoGroups desk attention="none" />);
  expect(screen.getByRole("link", { name: "Modules" })).toBeTruthy();
  expect(dot()).toBeNull();
  // The Modules page shown: marked as any page is.
  rerender(<TwoGroups desk attention="broken" current="modules" />);
  expect(screen.getByRole("link", { name: "Modules, something needs attention" }).getAttribute("aria-current")).toBe("page");
});

test("on a phone the dot is on the page button's corner, whatever page it names, and on Modules at the foot of the list", async () => {
  const user = userEvent.setup();
  function PhoneList({ attention }: { attention: ModulesAttention }) {
    const [open, setOpen] = useState(false);
    return (
      <PageList aspect={BASE[1]} mark={{ attention, label: "Modules" }} open={open} onOpen={setOpen}>
        <RailPages aspects={BASE} archive={[MODULES]} marks={{ modules: attention }} views={WITH_MODULES} current="garden" desk={false} onGo={() => undefined} onOrder={() => undefined} />
      </PageList>
    );
  }
  const { rerender } = render(<PhoneList attention="restart" />);
  const button = screen.getByRole("button", { name: "Page: Garden. Every page. Modules, a restart is waiting" });
  expect(button.querySelector(".console__dot")?.className).toBe("console__dot console__dot--restart console__dot--corner");
  rerender(<PhoneList attention="broken" />);
  expect(screen.getByRole("button", { name: "Page: Garden. Every page. Modules, something needs attention" }).querySelector(".console__dot--broken")).not.toBeNull();
  await user.click(button);
  await settled();
  const list = screen.getByRole("dialog", { name: "Pages" });
  const modules = within(list).getByRole("link", { name: "Modules, something needs attention" });
  expect(modules.closest('[data-part="rail-archive"]')).not.toBeNull();
  expect(modules.querySelector(".console__dot--broken")).not.toBeNull();
  rerender(<PhoneList attention="none" />);
  expect(screen.getByRole("button", { name: "Page: Garden. Every page" }).querySelector(".console__dot")).toBeNull();
});

test("Jump to lists Modules after his pages, as the rail does", () => {
  const pages = jumpPages([...BASE, MODULES], WITH_MODULES);
  expect(jumpEntries(pages, [], "Events · Tables").map((entry) => [entry.label, entry.detail, entry.path])).toEqual([
    ["Events", "Aspect", "/life-archive/events"],
    ["Calendar", "Events", "/life-archive/events"],
    ["Tables", "Events", "/life-archive/events/tables"],
    ["Garden", "Aspect", "/life-archive/garden"],
    ["Orchard", "Aspect", "/life-archive/orchard"],
    ["Modules", "Aspect", "/life-archive/modules"],
  ]);
});

test("the browser's colour round the page is the skin's page token at the console's root, following the look and the skin, and goes back as the console closes", async () => {
  const removeTokens = installTokens();
  // The page's own, for the moment before the console loads (index.html).
  const metas = [
    Object.assign(document.createElement("meta"), { name: "theme-color", content: "#ffffff" }),
    Object.assign(document.createElement("meta"), { name: "theme-color", content: "#000000" }),
    Object.assign(document.createElement("meta"), { name: "color-scheme", content: "light dark" }),
  ];
  document.head.append(...metas);
  const shown = () => metas.map((meta) => meta.content);
  function Shell({ theme }: { theme: Theme }) {
    const root = useRef<HTMLDivElement>(null);
    useThemeColor(root, theme);
    return <div ref={root} className="console" data-skin="console" data-theme={theme} />;
  }
  const drawn = render(
    <StrictMode>
      <Shell theme="light" />
    </StrictMode>,
  );
  expect(shown()).toEqual(["#ffffff", "#ffffff", "light"]);
  drawn.rerender(
    <StrictMode>
      <Shell theme="dark" />
    </StrictMode>,
  );
  await act(() => Promise.resolve());
  expect(shown()).toEqual(["#000000", "#000000", "dark"]);
  // Another skin, set on the root from outside React.
  const skin = Object.assign(document.createElement("style"), { textContent: `[data-skin="probe"] { --c-page: #123456 }` });
  document.head.append(skin);
  drawn.container.querySelector<HTMLElement>(".console")!.dataset.skin = "probe";
  await act(() => Promise.resolve());
  expect(shown()).toEqual(["#123456", "#123456", "dark"]);
  drawn.unmount();
  expect(shown()).toEqual(["#ffffff", "#000000", "light dark"]);
  for (const element of [...metas, skin]) element.remove();
  removeTokens();
});
