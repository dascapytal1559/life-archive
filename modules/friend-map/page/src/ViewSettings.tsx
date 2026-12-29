// The open view's settings (viewSettings.ts), in a section of the menu at
// the top left (ViewSwitcher.tsx) set apart by a line above and below, under
// "<view> settings": first, on a page that shows names, the name choice
// (NamesSetting, NamesMenu.tsx), with a dot beside the title while No name
// except… is on, then the view's own, each group of them set apart by a line
// (the name choice in the first); nothing for a page with none. A choice between a few is
// the seam's Segmented (docs/skins.md): a row of segments in a track, the one on filled, one Tab stop with the
// arrows moving along it and choosing as they go; a theme colour is the same row of its presets, each with its
// swatch, then Custom in the same track but outside the group (the platform's colour input, whose swatch opens the
// colour picker); a range is a slider with its value beside it, a percentage
// unless the setting says. In the switcher the heading is a button that folds the
// section away or opens it, closed to start and kept per browser, one choice
// for every view; in a demo's settings menu (SettingsMenu.tsx), which is there
// for them, it is a plain heading and the settings are always shown (`folds`).

import { type CSSProperties, type ReactNode, useId } from "react";
import { Segmented } from "life-archive/sdk/page.ts";
import { demoMode } from "./demoMode.ts";
import { keptSetting, useStore } from "./keptSetting.ts";
import { useNameStyle } from "./names.ts";
import { NamesSetting } from "./NamesMenu.tsx";
import { groupsOf, type Choice, type ColourSetting, type SliderSetting, type ToggleSetting, type ViewSetting } from "./viewSettings.ts";

export const SETTINGS_OPEN_KEY = "friend-map.viewSettings.open";
/** Whether the settings section is open, for every view alike; closed until opened. */
export const settingsOpenStore = keptSetting(SETTINGS_OPEN_KEY, false, (kept) => kept === "true");

/** The part a choice's group is drawn by (viewSwitcher.css): a track of segments. */
const TOGGLE = "view-switcher-toggle";

export function ViewSettings({ slug, title, names = false, demo = demoMode, folds = true }: {
  slug: string;
  title: string;
  /** Whether the page shows names, so its settings open with the name choice. */
  names?: boolean;
  demo?: boolean;
  /** Whether the heading folds the settings away (the switcher's); false, they are always shown under a plain heading. */
  folds?: boolean;
}) {
  const groups = groupsOf(slug);
  const kept = useStore(settingsOpenStore);
  const open = !folds || kept;
  const style = useNameStyle();
  const id = useId();
  if (groups.length === 0 && !names) return null;
  const heading = (
    <>
      {title} settings
      {names && style === "except" && <span className="view-switcher__dot" role="img" aria-label="No name except… is on" title="No name except… is on" />}
    </>
  );
  return (
    <section className="view-switcher__settings" aria-label={`${title} settings`}>
      {folds ? (
        <button type="button" className="view-switcher__group view-switcher__fold" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => settingsOpenStore.set(!open)}>
          <span className="view-switcher__caret" aria-hidden />
          {heading}
        </button>
      ) : (
        <span className="view-switcher__group">{heading}</span>
      )}
      {open && (
        <div className="view-switcher__setting-list" id={id}>
          {(groups.length > 0 ? groups : [[]]).map((group, i) => (
            <div key={i} className="view-switcher__setting-group">
              {i === 0 && names && <NamesSetting demo={demo} />}
              {group.map((setting) => <Setting key={setting.label} setting={setting} />)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Setting({ setting }: { setting: ViewSetting }) {
  return (
    <div className="view-switcher__setting" data-wrap={(setting.kind === "toggle" && setting.wrap) || undefined}>
      {/* Seen; the control is named by the same words (a Segmented by its label, a slider by aria-label). */}
      <span className="view-switcher__label">{setting.label}</span>
      {setting.kind === "toggle" ? <Toggle setting={setting} /> : setting.kind === "colour" ? <Colour setting={setting} /> : <Slider setting={setting} />}
    </div>
  );
}

/** The segments of a setting's choices, keyed by their place (a choice's value may be a number or a boolean). */
function segmentsOf<C extends Choice<unknown>>(choices: readonly C[], face: (choice: C) => ReactNode = (choice) => choice.title) {
  return choices.map((choice, i) => ({ key: String(i), label: face(choice), title: choice.about }));
}

/** The key of the choice holding `value` ("" for none: a custom colour). */
const keyOf = (choices: readonly Choice<unknown>[], value: unknown): string => {
  const at = choices.findIndex((choice) => Object.is(choice.value, value));
  return at < 0 ? "" : String(at);
};

/**
 * A choice between a few as one row of segments, the one on filled: the seam's Segmented, one Tab stop. Name format
 * (NamesMenu.tsx) draws its own with it; the setting's `wrap` is its row's (`data-wrap` on the setting around it).
 */
export function Toggle({ setting }: { setting: ToggleSetting<unknown> }) {
  const value = useStore(setting.store);
  return (
    <Segmented
      label={setting.label}
      part={TOGGLE}
      segments={segmentsOf(setting.choices)}
      chosen={keyOf(setting.choices, value)}
      onChoose={(key) => setting.store.set(setting.choices[Number(key)]!.value)}
    />
  );
}

function Colour({ setting }: { setting: ColourSetting<string> }) {
  const value = useStore(setting.store);
  const last = useStore(setting.custom);
  const custom = !setting.presets.some((preset) => preset.value === value);
  const pick = (colour: string) => {
    setting.custom.set(colour as typeof last);
    setting.store.set(colour as typeof last);
  };
  return (
    // The track holds the presets' group and Custom beside it; the group takes a share of the row for each preset, as
    // each preset and Custom shared it equally when they were one row of buttons.
    <div className="view-switcher__track" style={{ "--presets": setting.presets.length } as CSSProperties}>
      <Segmented
        label={setting.label}
        part={TOGGLE}
        segments={segmentsOf(setting.presets, (preset) => (
          <>
            <span className="view-switcher__swatch" style={{ background: preset.swatch }} aria-hidden />
            {preset.title}
          </>
        ))}
        chosen={keyOf(setting.presets, value)}
        onChoose={(key) => setting.store.set(setting.presets[Number(key)]!.value)}
      />
      {/* Custom: a click puts the last custom colour back and opens the picker on it; each colour picked is taken at once. */}
      <label className="view-switcher__custom" data-on={custom || undefined} title="Any colour: the whole look is worked out from it" onClick={() => !custom && setting.store.set(last)}>
        <input type="color" aria-label={`Custom ${setting.label.toLowerCase()}${custom ? ", chosen" : ""}`} value={custom ? value : last} onChange={(event) => pick(event.target.value)} />
        Custom
      </label>
    </div>
  );
}

function Slider({ setting }: { setting: SliderSetting }) {
  const value = useStore(setting.store);
  const shown = setting.format ? setting.format(value) : `${Math.round(((value - setting.min) / (setting.max - setting.min)) * 100)}%`;
  return (
    <label className="view-switcher__slider">
      <input
        type="range"
        min={setting.min}
        max={setting.max}
        step={setting.step}
        value={value}
        aria-label={setting.label}
        aria-valuetext={shown}
        onChange={(event) => setting.store.set(Number(event.target.value))}
      />
      <output>{shown}</output>
    </label>
  );
}
