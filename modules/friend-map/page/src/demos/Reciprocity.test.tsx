// @vitest-environment jsdom
// Reciprocity's Weigh by (WeighBy): the seam's Segmented under the page's part, one Tab stop on the weigh chosen, the
// arrows moving and choosing and wrapping, a press choosing, its names for a screen reader, and axe.

import "life-archive/sdk/testingDom.ts";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { useState } from "react";
import { expect, test, vi } from "vitest";
import { WeighBy, type Weigh } from "./Reciprocity.tsx";

function setup(first: Weigh = "both") {
  const weighed = vi.fn<(weigh: Weigh) => void>();
  function Page() {
    const [weigh, setWeigh] = useState<Weigh>(first);
    return (
      <>
        <button type="button">Before</button>
        <WeighBy weigh={weigh} onWeigh={(next) => (weighed(next), setWeigh(next))} />
        <button type="button">After</button>
      </>
    );
  }
  const view = render(<Page />);
  return { user: userEvent.setup(), weighed, container: view.container };
}

const focused = () => document.activeElement?.textContent;
const checked = () => screen.getAllByRole("radio").filter((radio) => radio.getAttribute("aria-checked") === "true").map((radio) => radio.textContent);

test("a named radio group under the page's part, each weigh a radio, the chosen one checked", () => {
  setup("messages");
  const group = screen.getByRole("radiogroup", { name: "Weigh by" });
  expect(group.getAttribute("data-part")).toBe("recip-weigh");
  expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Both", "Messages", "Reaching out"]);
  expect(screen.getAllByRole("radio").every((radio) => radio.getAttribute("data-part") === "segment")).toBe(true);
  expect(checked()).toEqual(["Messages"]);
  expect(screen.getByRole("radio", { name: "Messages" }).hasAttribute("data-checked")).toBe(true);
});

test("is one Tab stop, on the weigh chosen", async () => {
  const { user } = setup("openings");
  await user.tab();
  expect(focused()).toBe("Before");
  await user.tab();
  expect(focused()).toBe("Reaching out");
  await user.tab();
  expect(focused()).toBe("After");
  await user.tab({ shift: true });
  expect(focused()).toBe("Reaching out");
});

test("the arrows move and choose at once, wrapping at the ends", async () => {
  const { user, weighed } = setup("both");
  await user.tab();
  await user.tab();
  await user.keyboard("{ArrowRight}");
  expect(focused()).toBe("Messages");
  expect(checked()).toEqual(["Messages"]);
  await user.keyboard("{ArrowRight}{ArrowRight}");
  expect(focused()).toBe("Both");
  expect(checked()).toEqual(["Both"]);
  await user.keyboard("{ArrowLeft}");
  expect(focused()).toBe("Reaching out");
  expect(weighed.mock.calls.map(([weigh]) => weigh)).toEqual(["messages", "openings", "both", "openings"]);
});

test("a press chooses, and the one chosen pressed again says nothing", async () => {
  const { user, weighed } = setup("both");
  await user.click(screen.getByRole("radio", { name: "Reaching out" }));
  expect(checked()).toEqual(["Reaching out"]);
  await user.click(screen.getByRole("radio", { name: "Reaching out" }));
  expect(weighed.mock.calls).toEqual([["openings"]]);
});

test("axe finds nothing wrong", async () => {
  const { container } = setup();
  expect((await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id)).toEqual([]);
});
