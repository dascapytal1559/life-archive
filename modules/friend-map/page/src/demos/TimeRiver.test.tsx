// @vitest-environment jsdom
// The Time river's Show (ShowKinds): the seam's Toolbar under the page's parts, one Tab stop, the arrows along it, each
// kind a toggle saying whether it is on, the last one on disabled yet still a stop (its press doing nothing), what each
// press makes of the measure, and axe.

import "life-archive/sdk/testingDom.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import type { Measure } from "./timeRiver.ts";
import { ShowKinds } from "./TimeRiver.tsx";

function setup(first: Measure = "messages") {
  const measured = vi.fn<(measure: Measure) => void>();
  function Page() {
    const [measure, setMeasure] = useState<Measure>(first);
    return (
      <>
        <button type="button">Before</button>
        <ShowKinds measure={measure} onMeasure={(next) => (measured(next), setMeasure(next))} />
        <button type="button">After</button>
      </>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), measured, container: view.container };
}

const focused = () => document.activeElement?.textContent;
const kind = (name: string) => screen.getByRole("button", { name });
const on = () => screen.getAllByRole("button", { pressed: true }).map((button) => button.textContent);
const disabled = () => screen.getAllByRole("button").filter((button) => button.getAttribute("aria-disabled") === "true").map((button) => button.textContent);

test("a toolbar named Show under the page's part, each kind a toggle under the page's", () => {
  setup("together");
  const bar = screen.getByRole("toolbar", { name: "Show" });
  expect(bar.getAttribute("data-part")).toBe("time-river-kinds");
  expect(screen.getAllByRole("button").filter((b) => bar.contains(b)).map((b) => b.getAttribute("data-part"))).toEqual(["time-river-kind", "time-river-kind", "time-river-kind"]);
  expect(on()).toEqual(["Calls", "Hangouts"]);
  expect(kind("Messages").getAttribute("aria-pressed")).toBe("false");
  // The "+" between Calls and Hangouts is drawn, not read.
  expect(bar.textContent).toBe("MessagesCalls+Hangouts");
  expect(screen.queryByText("+")?.getAttribute("aria-hidden")).toBe("true");
});

test("is one Tab stop, the arrows moving along it and wrapping, Home and End to its ends", async () => {
  const { user } = setup("together");
  await user.tab();
  await user.tab();
  expect(focused()).toBe("Messages");
  await user.tab();
  expect(focused()).toBe("After");
  await user.tab({ shift: true });
  expect(focused()).toBe("Messages");
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe("Calls");
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe("Hangouts");
  await user.keyboard("{Home}");
  expect(focused()).toBe("Messages");
  await user.keyboard("{End}");
  expect(focused()).toBe("Hangouts");
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe("Messages");
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toBe("Hangouts");
});

test("the last one on is disabled, says why in its title, stays a stop the arrows reach and its press does nothing", async () => {
  const { user, measured } = setup("messages");
  expect(disabled()).toEqual(["Messages"]);
  expect(kind("Messages").getAttribute("title")).toMatch(/\(at least one stays on\)$/);
  expect(kind("Calls").getAttribute("title")).not.toMatch(/stays on/);
  await user.tab();
  await user.tab();
  // Tab enters on the first that can act (UI SDK's toolbar); the arrows still reach the one that cannot.
  expect(focused()).toBe("Calls");
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toBe("Messages");
  await user.keyboard("{Enter}");
  await user.keyboard(" ");
  await user.click(kind("Messages"));
  expect(measured).not.toHaveBeenCalled();
  expect(on()).toEqual(["Messages"]);
  expect(focused()).toBe("Messages");
});

test("Calls and Hangouts go on together and off apart; Messages turns them off, either of them Messages", async () => {
  const { user, measured } = setup("messages");
  await user.tab();
  await user.tab();
  expect(focused()).toBe("Calls");
  await user.keyboard("{Enter}");
  expect(on()).toEqual(["Calls"]);
  expect(disabled()).toEqual(["Calls"]);
  expect(focused()).toBe("Calls");
  await user.keyboard("{ArrowRight} ");
  expect(on()).toEqual(["Calls", "Hangouts"]);
  expect(disabled()).toEqual([]);
  await user.keyboard(" ");
  expect(on()).toEqual(["Calls"]);
  await user.click(kind("Messages"));
  expect(on()).toEqual(["Messages"]);
  expect(measured.mock.calls.map(([measure]) => measure)).toEqual(["calls", "together", "calls", "messages"]);
});

test("axe finds nothing wrong, with a kind disabled and with none", async () => {
  const { container } = setup("messages");
  expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
  await userEvent.setup().click(kind("Calls"));
  await userEvent.setup().click(kind("Hangouts"));
  expect(disabled()).toEqual([]);
  expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
});
