// @vitest-environment jsdom
// The seam's feel on every control docs/skins.md names (its "feel"): a pointer's main button going down on a control is
// its press (feelPress), and what the control then does is its choice (feel "choose"): a segment chosen, a toolbar
// button acting, a menu's choice (once it applies) and tick, the confirmation's deed, a sortable set put in another
// order. A control that cannot act now answers nothing. The sound and the haptic are feel.ts's (feel.test.tsx); here
// only what each control asks of it, since jsdom's events are never a person's own and feel.ts answers none of them.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { feel, feelPress } from "./feel.ts";
import { Confirm } from "./confirm.tsx";
import { Menu } from "./menu.tsx";
import { Popover } from "./popover.tsx";
import { Segmented } from "./segmented.tsx";
import { Sortable, SortableItem } from "./sortable.tsx";
import { Toolbar, ToolbarButton } from "./toolbar.tsx";

vi.mock("./feel.ts", async (actual) => ({ ...(await actual<typeof import("./feel.ts")>()), feel: vi.fn(), feelPress: vi.fn() }));

const pressed = vi.mocked(feelPress);
const felt = vi.mocked(feel);
const chosen = () => felt.mock.calls.filter(([kind]) => kind === "choose").length;

beforeEach(() => {
  pressed.mockClear();
  felt.mockClear();
});

/** Two frames: what a popup schedules as it opens and closes. */
const frames = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

test("a segment: pressed, then chosen; an arrow chooses too; one that cannot be chosen answers nothing", async () => {
  function Page() {
    const [at, setAt] = useState("day");
    return (
      <Segmented
        label="Span"
        chosen={at}
        onChoose={setAt}
        segments={[
          { key: "day", label: "Day" },
          { key: "week", label: "Week" },
          { key: "year", label: "Year", disabled: true },
        ]}
      />
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("radio", { name: "Week" }));
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(1);
  await user.keyboard("{ArrowLeft}");
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(2);
  await user.click(screen.getByRole("radio", { name: "Year" }));
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(2);
});

test("a toolbar button: pressed, then its act; a disabled one answers nothing", async () => {
  const onPress = vi.fn();
  render(
    <Toolbar label="Pages">
      <ToolbarButton onPress={onPress}>Next</ToolbarButton>
      <ToolbarButton disabled onPress={() => {}}>
        Last
      </ToolbarButton>
    </Toolbar>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(1);
  await user.click(screen.getByRole("button", { name: "Last" }));
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(1);
});

test("a menu: its button pressed; a choice answered once it applies, a tick too", async () => {
  const onChoose = vi.fn();
  const onTick = vi.fn();
  render(
    <Menu
      label="Settings"
      button={<svg />}
      groups={[
        { label: "Look", chosen: "light", choices: [{ key: "light", label: "Light" }, { key: "dark", label: "Dark" }], onChoose },
        { label: "Calls", ticks: [{ key: "missed", label: "Missed calls" }], ticked: [], onTick },
      ]}
    />,
  );
  const user = userEvent.setup();
  const gear = screen.getByRole("button", { name: "Settings" });
  await user.click(gear);
  expect(pressed).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("menuitemcheckbox", { name: "Missed calls" }));
  expect(onTick).toHaveBeenCalledWith("missed", true);
  expect(pressed).toHaveBeenCalledTimes(2);
  expect(chosen()).toBe(1);
  await user.click(screen.getByRole("menuitemradio", { name: "Dark" }));
  expect(onChoose).toHaveBeenCalledWith("dark");
  expect(pressed).toHaveBeenCalledTimes(3);
  expect(chosen()).toBe(2);
  // After the choice applied, so a choice of sound is heard at the level chosen.
  expect(onChoose.mock.invocationCallOrder[0]).toBeLessThan(felt.mock.invocationCallOrder.at(-1)!);
});

test("a popover's button: pressed; a disabled one answers nothing", async () => {
  const { unmount } = render(
    <Popover label="Hide by tag" buttonLabel="Hide" button={<svg />}>
      <button type="button">Select all</button>
    </Popover>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Hide" }));
  expect(pressed).toHaveBeenCalledTimes(1);
  await frames();
  unmount();
  render(
    <Popover label="Hide by tag" buttonLabel="Hide" button={<svg />} disabled>
      <button type="button">Select all</button>
    </Popover>,
  );
  await user.click(screen.getByRole("button", { name: "Hide" }));
  expect(pressed).toHaveBeenCalledTimes(1);
});

test("a confirmation: each of its buttons pressed, and its deed answered as it runs", async () => {
  const onConfirm = vi.fn();
  function Page() {
    const [asking, setAsking] = useState(true);
    return <Confirm open={asking} title="Delete Morning run?" text="It cannot be undone." confirm="Delete for good" onConfirm={onConfirm} onClose={() => setAsking(false)} />;
  }
  render(<Page />);
  await frames();
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Delete for good" }));
  await frames();
  expect(onConfirm).toHaveBeenCalledTimes(1);
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(1);
});

test("a sortable set: an item pressed; each change of its order answered, by a key; a press its page prevents answers nothing", async () => {
  function Page() {
    const [order, setOrder] = useState(["Ada", "Bea", "Cleo"]);
    return (
      <Sortable as="span" aria-label="Names" orientation="rows" order={order} onOrder={setOrder}>
        {(keys) =>
          keys.map((key) => (
            <SortableItem key={key} item={key} label={key} as="span">
              {key}
              <span data-testid={`remove-${key}`} aria-hidden="true" onPointerDown={(event) => event.preventDefault()}>
                ×
              </span>
            </SortableItem>
          ))
        }
      </Sortable>
    );
  }
  render(<Page />);
  const user = userEvent.setup();
  await user.pointer({ keys: "[MouseLeft]", target: screen.getByRole("button", { name: /^Ada/ }) });
  expect(pressed).toHaveBeenCalledTimes(1);
  await user.pointer({ keys: "[MouseLeft]", target: screen.getByTestId("remove-Bea") });
  expect(pressed).toHaveBeenCalledTimes(1);
  screen.getByRole("button", { name: /^Ada/ }).focus();
  await user.keyboard("{Alt>}{ArrowRight}{/Alt}");
  expect(chosen()).toBe(1);
});
