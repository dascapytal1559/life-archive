// The seam's button (docs/skins.md): a page's own button, its look the page's, on UI SDK's Button, with the seam's feel
// said once here, so every button answers a press the same way: it sinks a little and eases back (button.css, over the
// skin's calm feel tokens), it is heard when sound is on, and a phone that vibrates gives its haptic with what the
// press did (feel.ts). Its props are this project's own, so another library can stand behind it and no page changes.
//
// A press gives it the focus in every browser, Safari too, which gives a pressed button none of its own: so the focus
// comes back to it when what it opened closes (pressFocus.ts, which a Tip's thing uses too).
//
// The everyday register alone: a button never bounces. A reward is the owner's to name (docs/skins.md, "Feel"), and a
// control that gets one is given it where it is drawn, by his word, never here by default.

import { Button as UiButton } from "@ui-sdk/react/button";
import { type AriaAttributes, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import { feel, feelPress } from "./feel.ts";
import type { DataAttributes } from "./toolbar.tsx";
import { usePressFocus } from "./pressFocus.ts";
import { touchOf, type Touch } from "./touch.ts";
import { atWorkOf } from "./atWork.ts";
import "./button.css";

/** The few states a page's button may say beside its name, as ARIA says them: what it opens, what it is busy with. */
export type ButtonAria = Pick<AriaAttributes, "aria-expanded" | "aria-controls" | "aria-haspopup" | "aria-current" | "aria-busy" | "aria-keyshortcuts" | "aria-describedby">;

export type ButtonProps = {
  /** Its part name, in place of "button": what the seam's sheet and a test know it by. */
  part?: string;
  /** Its name when its content is no name (an icon, a ✕): what a screen reader says. */
  label?: string;
  /** Its tooltip, which a screen reader says as its description. */
  title?: string;
  /** Whether a toggle is on; left out, it is a plain button. */
  pressed?: boolean;
  /** What it does in a form: `submit` sends it (the form's own submit then acts). A plain button by default. */
  type?: "button" | "submit";
  /** A press (a click, Enter or Space): the event, for a page that asks where it was. Nothing when disabled. */
  onPress?: (event: MouseEvent<HTMLButtonElement>) => void;
  /** It cannot act now: a press does nothing, and it leaves the tab order, unless `focusableWhenDisabled`. */
  disabled?: boolean;
  /** Disabled, it stays in the tab order (aria-disabled), so the focus is never dropped by its becoming so. */
  focusableWhenDisabled?: boolean;
  /**
   * At work on what its press asked for, a slow wait (slow.ts): its words and icon hidden in place, its width held, a
   * ring turning where they were (atWork.css), and aria-busy. It can still be pressed.
   */
  atWork?: boolean;
  tabIndex?: number;
  autoFocus?: boolean;
  /** `"rare"` for a rare action, whose touch area is the small one (touch.ts's Touch); a common action says nothing. */
  touch?: Touch;
  /** The page's look for it, over the seam's (which is its press alone). */
  className?: string;
  style?: CSSProperties;
  ref?: Ref<HTMLButtonElement>;
  /** What it shows; none for a button that is all look (a ritual's dot), named by `label`. */
  children?: ReactNode;
} & ButtonAria &
  DataAttributes;

/** Reports an error as the browser reports one a handler threw: to the window's `error` listeners and the console. */
const report = (error: unknown) =>
  typeof globalThis.reportError === "function"
    ? globalThis.reportError(error)
    : queueMicrotask(() => {
        throw error;
      });

/**
 * A button. Everything a page's button was, with the seam's press, sound and haptic:
 *
 *   <Button className="drawer__undo" onPress={undo}>Undo</Button>
 *   <Button part="close" className="pb__close" label="Close the playback" onPress={close}>✕</Button>
 *
 * A press that throws still reaches the page's error reporting as a plain button's did (UI SDK would otherwise keep
 * it as the button's own state, which nothing here reads).
 */
export function Button({ part = "button", label, title, pressed, type = "button", onPress, disabled, focusableWhenDisabled, atWork, touch, className, style, ref, children, ...rest }: ButtonProps): ReactNode {
  const press = usePressFocus();
  return (
    <UiButton
      {...rest}
      {...touchOf(touch)}
      ref={ref}
      type={type}
      data-part={part}
      className={className}
      style={style}
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      disabled={disabled}
      focusableWhenDisabled={focusableWhenDisabled}
      {...atWorkOf(atWork)}
      onPointerDown={(event) => {
        press.pointerDown(event);
        if (!disabled) feelPress(event);
      }}
      onMouseDown={press.mouseDown}
      onClick={(event) => {
        const button = event as MouseEvent<HTMLButtonElement>;
        press.click(button);
        try {
          onPress?.(button);
        } catch (error) {
          report(error);
          return;
        }
        feel("choose", button.nativeEvent);
      }}
    >
      {children}
    </UiButton>
  );
}
