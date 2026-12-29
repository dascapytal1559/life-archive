// @vitest-environment jsdom
// The rail's settings: the gear opening a panel of a row each; the three looks as icons with the current one chosen,
// a choice reported as its look with the panel staying open; the sound a press makes, off or one of three volumes,
// starting off on every device, kept on this device; the spacing between events, a slider, each step reported; and in
// the static demo its modules, a menu of each ticked while on, a tick reported as its switch, and All modules over them,
// ticked while every one is on, a tick reported as every switch at once (made-up modules).

import "../ui/testing/setup.ts";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { FEEL_KEY, feelSettings, resetFeel } from "../ui/feel.ts";
import type { EventLook } from "./eventLook.ts";
import { Settings, soundChoice, type ModuleSwitches } from "./Settings.tsx";
import type { ThemeChoice } from "./theme.ts";

const gear = () => screen.getByRole("button", { name: "Settings" });
const group = (name: string) => screen.getByRole("radiogroup", { name });
const radios = (name: string) => within(group(name)).getAllByRole("radio");
const checked = (name: string) => radios(name).filter((radio) => radio.getAttribute("aria-checked") === "true").map((radio) => radio.getAttribute("aria-label") ?? radio.textContent);

/** Says what the device's main pointer is: a desk's mouse (it hovers, and is fine) or a phone's finger. */
const device = (kind: "desk" | "phone") =>
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: kind === "desk" && query.includes("hover: hover"), media: query, addEventListener() {}, removeEventListener() {} }));

function setup({ choice = "auto", modules }: { choice?: ThemeChoice; modules?: ModuleSwitches } = {}) {
  const onChoose = vi.fn<(choice: ThemeChoice) => void>();
  const events: EventLook = { gap: 4, setGap: vi.fn() };
  const view = render(<Settings choice={choice} onChoose={onChoose} events={events} modules={modules} />);
  return { user: userEvent.setup(), onChoose, events, ...view };
}

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  resetFeel();
});

test("the gear is the settings button, by its part, drawing the gear icon, and opens the panel", async () => {
  const { user } = setup();
  expect(gear().getAttribute("data-part")).toBe("settings-button");
  expect(gear().getAttribute("title")).toBe("Settings");
  expect(gear().querySelector("svg.icon")).not.toBeNull();
  await user.click(gear());
  expect(screen.getByRole("dialog", { name: "Settings" })).not.toBeNull();
});

test("Look is the three looks as icons, each named, the current one chosen", async () => {
  const { user } = setup({ choice: "light" });
  await user.click(gear());
  expect(radios("Look").map((radio) => radio.getAttribute("aria-label"))).toEqual(["Automatic", "Light", "Dark"]);
  expect(checked("Look")).toEqual(["Light"]);
  expect(radios("Look").every((radio) => radio.querySelector("svg.icon") !== null)).toBe(true);
});

test("choosing Dark reports dark, once, and the panel stays open", async () => {
  const { user, onChoose } = setup();
  await user.click(gear());
  await user.click(screen.getByRole("radio", { name: "Dark" }));
  expect(onChoose).toHaveBeenCalledExactlyOnceWith("dark");
  expect(screen.getByRole("dialog", { name: "Settings" })).not.toBeNull();
});

test("Sound is its four choices as icons: at a desk, where sound starts off, Off is chosen", async () => {
  device("desk");
  const { user } = setup();
  await user.click(gear());
  expect(radios("Sound").map((radio) => radio.getAttribute("aria-label"))).toEqual(["Off", "Quiet", "Normal", "Loud"]);
  expect(checked("Sound")).toEqual(["Off"]);
});

test("on a phone too, sound starts off and Off is chosen", async () => {
  device("phone");
  const { user } = setup();
  await user.click(gear());
  expect(checked("Sound")).toEqual(["Off"]);
});

test("choosing Loud turns the sound on at that volume and keeps it on this device", async () => {
  device("phone");
  const { user } = setup();
  await user.click(gear());
  await user.click(screen.getByRole("radio", { name: "Loud" }));
  expect(feelSettings()).toMatchObject({ sound: true, volume: 1 });
  expect(JSON.parse(localStorage.getItem(FEEL_KEY)!)).toMatchObject({ sound: true, volume: 1 });
  expect(checked("Sound")).toEqual(["Loud"]);
});

test("choosing Off turns the sound off and keeps the volume it had", async () => {
  device("desk");
  const { user } = setup();
  await user.click(gear());
  await user.click(screen.getByRole("radio", { name: "Quiet" }));
  await user.click(screen.getByRole("radio", { name: "Off" }));
  expect(feelSettings()).toMatchObject({ sound: false, volume: 0.25 });
  expect(checked("Sound")).toEqual(["Off"]);
});

test("the choice shown is the one nearest the volume kept, and Off while sound is off", () => {
  expect(soundChoice({ sound: false, volume: 1 })).toBe("off");
  expect(soundChoice({ sound: true, volume: 0 })).toBe("off");
  expect(soundChoice({ sound: true, volume: 0.3 })).toBe("quiet");
  expect(soundChoice({ sound: true, volume: 0.5 })).toBe("normal");
  expect(soundChoice({ sound: true, volume: 0.9 })).toBe("loud");
});

test("Event spacing is a slider from 0 to 16 px at its value, each step reported", async () => {
  const { user, events } = setup();
  await user.click(gear());
  const slider = screen.getByRole("slider", { name: "Event spacing" });
  expect(slider.getAttribute("aria-valuetext")).toBe("4 px");
  slider.focus();
  await user.keyboard("{ArrowRight}");
  expect(events.setGap).toHaveBeenCalledExactlyOnceWith(5);
});

test("in the demo, Modules is a menu of each module it holds, ticked while on, a tick reported as its switch; outside it, none", async () => {
  const onSwitch = vi.fn<(ids: readonly string[], on: boolean) => void>();
  const switches = [
    { id: "beehive", name: "Beehive", on: false },
    { id: "garden", name: "Garden", on: true },
  ];
  const { user, unmount } = setup({ modules: { switches, onSwitch } });
  await user.click(gear());
  await user.click(screen.getByRole("button", { name: "Modules" }));
  const items = within(screen.getByRole("group", { name: "Modules" })).getAllByRole("menuitemcheckbox");
  expect(items.map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([
    ["Beehive", "false"],
    ["Garden", "true"],
  ]);
  await user.click(items[0]!);
  await user.click(items[1]!);
  expect(onSwitch.mock.calls).toEqual([
    [["beehive"], true],
    [["garden"], false],
  ]);
  unmount();
  const again = setup();
  await again.user.click(gear());
  expect(screen.queryByRole("button", { name: "Modules" })).toBeNull();
});

test("in the demo, All modules is ticked while every module is on: its tick switches every one on, its untick every one off", async () => {
  const onSwitch = vi.fn<(ids: readonly string[], on: boolean) => void>();
  const all = () => screen.getByRole("menuitemcheckbox", { name: "All modules" });
  const some = setup({ modules: { switches: [{ id: "beehive", name: "Beehive", on: false }, { id: "garden", name: "Garden", on: true }], onSwitch } });
  await some.user.click(gear());
  await some.user.click(screen.getByRole("button", { name: "Modules" }));
  // Apart from the modules' own group, so it is never read as one of them.
  expect(within(screen.getByRole("group", { name: "Modules" })).queryByRole("menuitemcheckbox", { name: "All modules" })).toBeNull();
  expect(all().getAttribute("aria-checked")).toBe("false");
  await some.user.click(all());
  some.unmount();
  for (const on of [false, true]) {
    const every = setup({ modules: { switches: [{ id: "beehive", name: "Beehive", on }, { id: "garden", name: "Garden", on }], onSwitch } });
    await every.user.click(gear());
    await every.user.click(screen.getByRole("button", { name: "Modules" }));
    expect(all().getAttribute("aria-checked")).toBe(String(on));
    await every.user.click(all());
    every.unmount();
  }
  expect(onSwitch.mock.calls).toEqual([
    [["beehive", "garden"], true],
    [["beehive", "garden"], true],
    [["beehive", "garden"], false],
  ]);
});
