// The seam's toolbar (docs/skins.md): a row of controls with one tab stop, the arrow keys moving along it, on UI SDK's
// Toolbar. Its props are this project's own, so another library can stand behind it and no page changes. A control of
// the seam that can sit in a toolbar (a pick list, a menu's button) finds it through useInToolbar and joins its stops
// by itself.

import { createToolbarController, Toolbar as UiToolbar, ToolbarButton as UiToolbarButton, ToolbarInput, type ToolbarController } from "@ui-sdk/react/toolbar";
import { createContext, use, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { feel, feelPress } from "./feel.ts";
import { touchOf, type Touch } from "./touch.ts";
import "./toolbar.css";

/** A handle on a toolbar, for the page to put the focus back on it (after a button in it removed itself). */
export interface ToolbarHandle {
  focus(): void;
}

/** A handle for one toolbar, kept for the component's life; give it to that toolbar's `handle`. */
export function useToolbar(): ToolbarHandle {
  const [controller] = useState(createToolbarController);
  return controller;
}

/** What a control inside a toolbar may ask of it. */
export interface InToolbar {
  /**
   * Puts the focus on the toolbar's first or last stop, from `from`, one of them. A pick list's button asks it for Home
   * and End: UI SDK gives those keys to a select's button (to open its list, as a select-only combobox does), not to
   * the toolbar around it.
   */
  toEnd(from: HTMLElement, end: "first" | "last"): void;
}

const IN_TOOLBAR: InToolbar = {
  toEnd(from, end) {
    const root = from.closest('[data-slot="toolbar"]');
    // A stop is an item the toolbar roves over: each has the toolbar's data-orientation and a tabindex of its own.
    const stops = [...(root?.querySelectorAll<HTMLElement>("[data-orientation][tabindex]") ?? [])].filter((stop) => stop.closest('[data-slot="toolbar"]') === root);
    (end === "first" ? stops[0] : stops.at(-1))?.focus();
  },
};

const InToolbarContext = createContext<InToolbar | null>(null);

/** The toolbar this is inside, for a control that joins its stops (a pick list's button); null outside one. */
export const useInToolbar = (): InToolbar | null => use(InToolbarContext);

/** A toolbar: one tab stop, the arrow keys moving along its stops, Home and End to its ends. */
export function Toolbar({ label, part = "toolbar", handle, children }: { label: string; part?: string; handle?: ToolbarHandle; children: ReactNode }): ReactNode {
  return (
    // A handle is only ever useToolbar's, which is the library's controller.
    <UiToolbar data-part={part} aria-label={label} controller={handle as ToolbarController | undefined}>
      <InToolbarContext value={IN_TOOLBAR}>{children}</InToolbarContext>
    </UiToolbar>
  );
}

/** A page's own `data-*` attributes on a part (a variant, a state the page keeps: `data-preview`), passed on as they are. */
export type DataAttributes = { [name: `data-${string}`]: string | number | boolean | undefined };

/**
 * A button among a toolbar's stops. With `pressed` it is a toggle button (a kind chip: pressed means on), its name
 * staying the same whichever it is; `title` is its tooltip, which a screen reader says as its description (what a
 * press does, a count). A page's chip may carry the page's class, `data-*` attributes and `style` (a colour of its
 * own), and hear the pointer come and go (a preview elsewhere on the page). `disabled`: it cannot act now, and stays a
 * stop all the same (aria-disabled, its press doing nothing), so the arrows still reach it and the focus is never
 * dropped by its being disabled.
 *
 *   <ToolbarButton part="tag" className="insp__tag" data-ai={tag.ai || undefined} pressed={on} onPress={() => toggle(tag)}>
 */
export function ToolbarButton({
  part = "toolbar-button",
  label,
  pressed,
  title,
  onPress,
  touch,
  className,
  style,
  onPointerEnter,
  onPointerLeave,
  disabled,
  children,
  ...data
}: {
  part?: string;
  label?: string;
  /** Whether the toggle is on; left out, the button is a plain one. */
  pressed?: boolean;
  title?: string;
  onPress: () => void;
  /** `"rare"` for a rare action, whose touch area is the small one (touch.ts's Touch); a common action says nothing. */
  touch?: Touch;
  /** The page's look for it, over the seam's. */
  className?: string;
  style?: CSSProperties;
  /** The pointer coming onto it, and leaving it: the pointer's alone (a preview); a press is onPress. */
  onPointerEnter?: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerLeave?: (event: PointerEvent<HTMLButtonElement>) => void;
  /** It cannot act now: still a stop, aria-disabled, a press doing nothing. */
  disabled?: boolean;
  children: ReactNode;
} & DataAttributes): ReactNode {
  return (
    <UiToolbarButton
      {...data}
      {...touchOf(touch)}
      type="button"
      data-part={part}
      className={className}
      style={style}
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      disabled={disabled}
      onPointerDown={disabled ? undefined : feelPress}
      onClick={(event) => {
        onPress();
        feel("choose", event.nativeEvent);
      }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
    >
      {children}
    </UiToolbarButton>
  );
}

/** A text field among a toolbar's stops: a search field, `filled` while it holds text. */
export function ToolbarField({
  part = "toolbar-field",
  label,
  placeholder,
  value,
  onInput,
  onEnter,
  filled,
  name,
}: {
  part?: string;
  label: string;
  placeholder?: string;
  value: string;
  onInput: (text: string) => void;
  onEnter?: () => void;
  filled?: boolean;
  name?: string;
}): ReactNode {
  return (
    <ToolbarInput
      data-part={part}
      data-filled={filled ? "" : undefined}
      type="search"
      name={name}
      placeholder={placeholder}
      aria-label={label}
      value={value}
      onChange={(event) => onInput(event.target.value)}
      onKeyDown={(event) => event.key === "Enter" && onEnter?.()}
    />
  );
}
