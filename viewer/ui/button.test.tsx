// @vitest-environment jsdom
// The seam's button: a page's own button (its class, its data-*, its states), with the seam's feel: pressed and then its
// act answered, by the pointer and by a key; the focus its own on a click, in Safari too; nothing answered when it cannot act; a submit's form sent; a throw in a
// press still reported, not kept; its ref the page's; and its part named for the seam's sheet.

import "./testing/setup.ts";
import "./testing/strict.ts";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import { createRef, useState } from "react";
import { flushSync } from "react-dom";
import { beforeEach, expect, test, vi } from "vitest";
import { Button } from "./button.tsx";
import { feel, feelPress } from "./feel.ts";

vi.mock("./feel.ts", async (actual) => ({ ...(await actual<typeof import("./feel.ts")>()), feel: vi.fn(), feelPress: vi.fn() }));

const pressed = vi.mocked(feelPress);
const felt = vi.mocked(feel);
const chosen = () => felt.mock.calls.filter(([kind]) => kind === "choose").length;

beforeEach(() => {
  pressed.mockClear();
  felt.mockClear();
});

test("a page's button: its class, data-*, name, tooltip and states as the page gives them, and the seam's part", () => {
  render(
    <Button className="drawer__undo" data-tag="ai" label="Close the playback" title="Close" pressed aria-expanded={false} aria-controls="panel" onPress={() => {}}>
      ✕
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Close the playback" });
  expect(button.tagName).toBe("BUTTON");
  expect(button.getAttribute("type")).toBe("button");
  expect(button.className).toBe("drawer__undo");
  expect(button.getAttribute("data-tag")).toBe("ai");
  expect(button.getAttribute("data-part")).toBe("button");
  expect(button.getAttribute("data-slot")).toBe("button");
  expect(button.getAttribute("title")).toBe("Close");
  expect(button.getAttribute("aria-pressed")).toBe("true");
  expect(button.getAttribute("aria-expanded")).toBe("false");
  expect(button.getAttribute("aria-controls")).toBe("panel");
});

test("a press: pressed as the pointer goes down, then its act and the act answered; Enter and Space act without a press", async () => {
  const targets: unknown[] = [];
  const onPress = vi.fn((event: React.MouseEvent<HTMLButtonElement>) => void targets.push(event.currentTarget));
  render(<Button onPress={onPress}>Undo</Button>);
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: "Undo" });
  await user.click(button);
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(targets).toEqual([button]);
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(1);
  // The act first, then its sound, so a press that changes the sound is heard as it now is.
  expect(onPress.mock.invocationCallOrder[0]).toBeLessThan(felt.mock.invocationCallOrder[0]);
  await user.keyboard("{Enter}");
  await user.keyboard(" ");
  expect(onPress).toHaveBeenCalledTimes(3);
  expect(pressed).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(3);
});

test("a click gives it the focus where the browser gives a pressed button none (Safari), so what it opens can give it back", () => {
  render(
    <>
      <button type="button">Before</button>
      <Button onPress={() => {}}>Jump to</Button>
    </>,
  );
  const before = screen.getByRole("button", { name: "Before" });
  const button = screen.getByRole("button", { name: "Jump to" });
  before.focus();
  // A pointer's click alone, with no focus as the pointer goes down: what Safari does.
  fireEvent.click(button, { detail: 1 });
  expect(document.activeElement).toBe(button);
});

test("a page that keeps the focus in its text box by preventing the pointer's going down keeps it there", () => {
  const onPress = vi.fn();
  render(
    <>
      <input aria-label="Name" />
      <span onPointerDown={(event) => event.preventDefault()}>
        <Button onPress={onPress}>Ada</Button>
      </span>
      <span onMouseDown={(event) => event.preventDefault()}>
        <Button onPress={onPress}>Bruno</Button>
      </span>
    </>,
  );
  const box = screen.getByRole("textbox", { name: "Name" });
  for (const name of ["Ada", "Bruno"]) {
    box.focus();
    const button = screen.getByRole("button", { name });
    fireEvent.pointerDown(button);
    fireEvent.mouseDown(button);
    fireEvent.click(button, { detail: 1 });
    expect(document.activeElement).toBe(box);
  }
  expect(onPress).toHaveBeenCalledTimes(2);
});

test("the focus is taken before the press acts, so what the press focuses keeps it", () => {
  const Opener = () => {
    const [open, setOpen] = useState(false);
    return (
      <>
        <Button onPress={() => flushSync(() => setOpen(true))}>+ Add call</Button>
        {open ? <input aria-label="When" ref={(input) => input?.focus()} /> : null}
      </>
    );
  };
  render(<Opener />);
  fireEvent.click(screen.getByRole("button", { name: "+ Add call" }), { detail: 1 });
  expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "When" }));
});

test("Enter in a form's text box clicks its submit with no pointer: the focus stays in the box", async () => {
  const onSubmit = vi.fn((event: React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <input aria-label="Add a tag" />
      <Button type="submit">Add</Button>
    </form>,
  );
  const box = screen.getByRole("textbox", { name: "Add a tag" });
  await userEvent.setup().type(box, "tide{Enter}");
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(document.activeElement).toBe(box);
});

test("disabled: no act and nothing answered, and out of the tab order", async () => {
  const onPress = vi.fn();
  render(
    <>
      <button type="button">Before</button>
      <Button disabled onPress={onPress}>
        Save
      </Button>
    </>,
  );
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: "Save" });
  expect(button.hasAttribute("disabled")).toBe(true);
  await user.click(button);
  expect(onPress).not.toHaveBeenCalled();
  expect(pressed).not.toHaveBeenCalled();
  expect(felt).not.toHaveBeenCalled();
  await user.tab();
  await user.tab();
  expect(document.activeElement).not.toBe(button);
});

test("disabled but focusable: aria-disabled, still a tab stop, and a press does nothing", async () => {
  const onPress = vi.fn();
  render(
    <Button disabled focusableWhenDisabled onPress={onPress}>
      Next
    </Button>,
  );
  const user = userEvent.setup();
  const button = screen.getByRole("button", { name: "Next" });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(button.hasAttribute("disabled")).toBe(false);
  await user.tab();
  expect(document.activeElement).toBe(button);
  await user.click(button);
  await user.keyboard("{Enter}");
  expect(onPress).not.toHaveBeenCalled();
  expect(chosen()).toBe(0);
});

test("a submit sends its form, and is answered", async () => {
  const onSubmit = vi.fn((event: SubmitEvent | React.FormEvent) => event.preventDefault());
  render(
    <form onSubmit={onSubmit}>
      <Button type="submit">Add</Button>
    </form>,
  );
  await userEvent.setup().click(screen.getByRole("button", { name: "Add" }));
  expect(onSubmit).toHaveBeenCalledTimes(1);
  expect(chosen()).toBe(1);
});

test("a press that throws is reported as a plain button's would be, and not answered", async () => {
  const thrown: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    thrown.push(event.error);
    event.preventDefault();
  };
  window.addEventListener("error", onError);
  const failure = new Error("could not undo");
  render(
    <Button
      onPress={() => {
        throw failure;
      }}
    >
      Undo
    </Button>,
  );
  screen.getByRole("button", { name: "Undo" }).click();
  await new Promise((done) => setTimeout(done, 0));
  window.removeEventListener("error", onError);
  expect(thrown).toEqual([failure]);
  expect(chosen()).toBe(0);
});

test("the page's ref reaches the button", () => {
  const ref = createRef<HTMLButtonElement>();
  render(
    <Button ref={ref} onPress={() => {}}>
      Play
    </Button>,
  );
  expect(ref.current).toBe(screen.getByRole("button", { name: "Play" }));
});

test("no accessibility violations", async () => {
  const { container } = render(
    <>
      <Button onPress={() => {}}>Undo</Button>
      <Button label="Close" onPress={() => {}}>
        ✕
      </Button>
      <Button disabled focusableWhenDisabled onPress={() => {}}>
        Next
      </Button>
    </>,
  );
  expect((await axe.run(container)).violations).toEqual([]);
});
