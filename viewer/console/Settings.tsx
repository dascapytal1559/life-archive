// The rail's settings: a gear at the rail's foot opening a small panel above it (the seam's Popover), the one place the
// console's settings are kept (the captain: "use this settings as a sort of place to hold all of our settings"). A row
// each, its name then its control: the look (Automatic, the device's; Light; Dark) and the sound a press makes (Off, or
// one of three volumes), each a segmented control of icons, every choice showing and the current one filled, one press
// to change it ("compact these two settings"); then the events (eventLook.ts): the least room between two events, a
// slider from 0 to 16 px, the calendar following it as it is dragged. Each applies at once
// and the panel stays open; Escape, the gear or a press beside it closes it, the focus back on the gear. The look is
// the console's to keep (theme.ts); the sound is the seam's feel (../ui/feel.ts), off everywhere until chosen here; the
// events' look is the console's (eventLook.ts); each is kept on this device. In the static demo, a last row, Modules:
// a menu of each module the demo holds, ticked while on, a tick switching it (../demo/switches.ts); above them, All
// modules, ticked while every one is on, its tick switching every module on (from some or none on) or off (from all).

import { useState, type ReactNode } from "react";
import { feelSettings, setFeel, type FeelSettings } from "../ui/feel.ts";
import { Menu } from "../ui/menu.tsx";
import { Popover } from "../ui/popover.tsx";
import { Segmented, type Segment } from "../ui/segmented.tsx";
import { Slider } from "../ui/slider.tsx";
import type { DemoSwitch } from "../demo/switches.ts";
import { EVENT_GAP, type EventLook } from "./eventLook.ts";
import { Icon, type IconName } from "./icons.tsx";
import { THEME_CHOICES, type ThemeChoice } from "./theme.ts";
import "./settings.css";

/** A choice drawn as its icon alone, named and titled by its word. */
const iconSegment = ({ key, label, icon }: { key: string; label: string; icon: IconName }): Segment => ({ key, label: <Icon name={icon} />, name: label, title: label });

const LOOKS = THEME_CHOICES.map(iconSegment);

/** The choices of sound, quietest first: off, and three volumes (each a share of feel.ts's quiet ceiling). */
export const SOUND_CHOICES: readonly { key: string; label: string; icon: IconName; volume: number }[] = [
  { key: "off", label: "Off", icon: "mute", volume: 0 },
  { key: "quiet", label: "Quiet", icon: "quiet", volume: 0.25 },
  { key: "normal", label: "Normal", icon: "sound", volume: 0.5 },
  { key: "loud", label: "Loud", icon: "loud", volume: 1 },
];

const SOUNDS = SOUND_CHOICES.map(iconSegment);

/** The choice the settings are nearest: off while sound is, else the volume nearest theirs. */
export function soundChoice({ sound, volume }: Pick<FeelSettings, "sound" | "volume">): string {
  if (!sound || volume === 0) return "off";
  const on = SOUND_CHOICES.filter((choice) => choice.volume > 0);
  return on.reduce((nearest, choice) => (Math.abs(choice.volume - volume) < Math.abs(nearest.volume - volume) ? choice : nearest)).key;
}

/** The demo's modules, to switch from the panel: each it holds, and what a tick does (none outside the demo). */
export interface ModuleSwitches {
  readonly switches: readonly DemoSwitch[];
  /** The modules `ids` switched on or off: one module's tick, or every module's at once (All modules). */
  readonly onSwitch: (ids: readonly string[], on: boolean) => void;
}

/** The key of All modules' tick, in a group of its own, apart from the modules' keys. */
const ALL = "all";

interface Props {
  choice: ThemeChoice;
  onChoose: (choice: ThemeChoice) => void;
  events: EventLook;
  modules?: ModuleSwitches;
}

/** A row of the panel: its name, then its control. */
function Row({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="settings__row">
      <span className="settings__name" aria-hidden="true">
        {name}
      </span>
      {children}
    </div>
  );
}

export function Settings({ choice, onChoose, events, modules }: Props) {
  const [sound, setSound] = useState(() => soundChoice(feelSettings()));
  const chooseSound = (key: string) => {
    const next = SOUND_CHOICES.find((option) => option.key === key);
    if (!next) return;
    // Off keeps the volume it had, for when it is turned on again.
    setSound(soundChoice(next.volume === 0 ? setFeel({ sound: false }) : setFeel({ sound: true, volume: next.volume })));
  };
  const chooseLook = (key: string) => {
    const look = THEME_CHOICES.find((option) => option.key === key);
    if (look) onChoose(look.key);
  };
  return (
    <Popover label="Settings" part="settings-button" button={<Icon name="settings" />} buttonLabel="Settings" title="Settings" side="top" align="end" panelClassName="settings">
      <Row name="Look">
        <Segmented label="Look" part="settings-choice" segments={LOOKS} chosen={choice} onChoose={chooseLook} />
      </Row>
      <Row name="Sound">
        <Segmented label="Sound" part="settings-choice" segments={SOUNDS} chosen={sound} onChoose={chooseSound} />
      </Row>
      <Row name="Event spacing">
        <Slider label="Event spacing" value={events.gap} min={EVENT_GAP.min} max={EVENT_GAP.max} step={EVENT_GAP.step} unit="px" onChange={events.setGap} />
      </Row>
      {modules && modules.switches.length > 0 && (
        <Row name="Modules">
          <ModulesMenu {...modules} />
        </Row>
      )}
    </Popover>
  );
}

/** The demo's modules: a menu of each by name, ticked while on, under All modules, ticked while every one is. */
function ModulesMenu({ switches, onSwitch }: ModuleSwitches) {
  const on = switches.filter((module) => module.on).length;
  const ids = switches.map(({ id }) => id);
  return (
    <Menu
      label="Modules"
      part="settings-modules"
      button={
        <>
          <span>
            {on} of {switches.length} on
          </span>
          <Icon name="chevron" />
        </>
      }
      side="top"
      align="end"
      check={<Icon name="check" />}
      groups={[
        // Unticked while any is off, so its tick turns every one on; ticked, its untick turns every one off.
        { ticks: [{ key: ALL, label: "All modules" }], ticked: on === switches.length ? [ALL] : [], onTick: (_, all) => onSwitch(ids, all) },
        { label: "Modules", ticks: switches.map(({ id, name }) => ({ key: id, label: name })), ticked: switches.filter((module) => module.on).map(({ id }) => id), onTick: (id, ticked) => onSwitch([id], ticked) },
      ]}
    />
  );
}
