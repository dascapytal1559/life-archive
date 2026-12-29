// The seam's disclosure (docs/skins.md): a few words that open what they name in place, under them, and close it again
// (the Modules page's "Detail", holding a broken module's technical reason), on UI SDK's Collapsible, which follows
// the APG's disclosure pattern: the toggle is a button saying whether it is open (aria-expanded) and naming what it
// opens (aria-controls); Enter, Space or a press opens and closes it, the focus staying on the toggle; Tab goes on into
// what it opened; closed, what it held leaves the page, so Tab skips it, and the focus inside it goes back to the toggle.
// Not a Tip (a note that shows while the pointer rests, for a few words) nor a Popover (a panel over the page): what it
// opens takes its room in the page and stays open until it is closed, so a long reason can be read, selected and copied.
//
//   <Disclosure label="Detail" className="modules__detail"><code>{reason}</code></Disclosure>
//
// Parts: the whole (`disclosure`), its toggle (`disclosure-toggle`, a button) with the mark before its words
// (`disclosure-mark`, a chevron pointing at the words closed and down open), and what it opens (`disclosure-panel`).
// The open state is on each as `data-open` (or `data-closed`). The look is disclosure.css's, over the skin's tokens: a
// toggle as quiet as a line's small print, the panel plain; a page's class on the whole draws the rest. The toggle
// answers a press with the seam's feel, as a button does. Its props are this project's own, so another library can
// stand behind it and no page changes.

import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type { MouseEvent, ReactNode } from "react";
import { feel, feelPress } from "./feel.ts";
import { touchOf, type Touch } from "./touch.ts";
import "./disclosure.css";

interface DisclosureProps {
  /** What the toggle says, which names it and what it opens ("Detail"). */
  label: ReactNode;
  /** What it opens: shown in place, under the toggle, while it is open. */
  children: ReactNode;
  /** Open as it is first drawn (left out: closed). The page need not hold its state. */
  defaultOpen?: boolean;
  /** Open as the page holds it; with `onOpenChange`, the page's. */
  open?: boolean;
  /** Told when a press opens or closes it. */
  onOpenChange?: (open: boolean) => void;
  /** The whole's look, the page's, over the seam's. */
  className?: string;
  /** `"rare"` for a fold of upkeep or small print, whose line's touch area is the small one (touch.ts's Touch); one that unfolds what he came for says nothing. */
  touch?: Touch;
}

/** A few words opening what they name in place, under them. See the file's top. */
export function Disclosure({ label, children, defaultOpen, open, onOpenChange, className, touch }: DisclosureProps): ReactNode {
  return (
    <Collapsible data-part="disclosure" className={className} defaultOpen={defaultOpen} open={open} onOpenChange={onOpenChange && ((next: boolean) => onOpenChange(next))}>
      <CollapsibleTrigger data-part="disclosure-toggle" {...touchOf(touch)} onPointerDown={feelPress} onClick={(event: MouseEvent<HTMLButtonElement>) => feel("choose", event.nativeEvent)}>
        <span data-part="disclosure-mark" aria-hidden="true" />
        {label}
      </CollapsibleTrigger>
      <CollapsiblePanel data-part="disclosure-panel">{children}</CollapsiblePanel>
    </Collapsible>
  );
}
